import { editOutdoorSurfaces } from '../../build/model/OutdoorSurfaces.ts'
import { isOutdoorSurfacePalette, outdoorSurfaceIndex, outdoorSurfaceTypeOf, sameOutdoorSurface, surfaceKey } from '../../sim/outdoorSurfaces.ts'
import { msg } from '../../sim/i18n.ts'
// Roof bays and small stair blocks share the block tool's rectangular gesture
// and equipment's placement verdict.
//
// A thin roof tile (and a stair block) fills a rectangle. A truss bay instead
// runs in a straight line along its own crest axis — the bay's local +x, which
// is what the model pitches its sheets around (`render/models/pieces/RoofModel.ts`
// lays the crest along X and every truss/purlin parallel to it). One drag lays
// bay after bay end to end (and a right-drag sweeps the same line back out),
// so a run stays one straight hall rather than a staggered grid.
import { addEquipment, createModule, nextModuleId, removeModule } from '../../build/model.ts'
import { checkModulePlacements } from '../../build/validation.ts'
import { equipmentRefusalNotice } from '../../sim/placement.ts'
import { rotateLocal, trackCells, trackFacing } from '../../sim/track.ts'
import { TRUSS_ROOF_BAY } from '../../sim/structures.ts'
import type { Module } from '../../sim/types.ts'
import { useStore } from '../store.ts'
import { rectCells, stairBlockLineCellCount, stairBlockLineCells } from './geometry/cells.ts'
import { lineAnchorCount, lineAnchors, lineAxis } from './geometry/linePlacement.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'
import { registerDocumentCache } from '../../sim/documentCaches.ts'

const tileIndexes = new WeakMap<readonly Module[], Map<string, Module>>()
function tileIndex(modules: readonly Module[]): Map<string, Module> {
  let index = tileIndexes.get(modules)
  if (!index) {
    index = new Map()
    for (const module of modules) {
      if (module.type !== 'roof' && !(module.type === 'stair' && module.cfg.block)) continue
      const family = module.type === 'roof' ? 'roof' : 'stair'
      const cells = module.type === 'roof' ? trackCells(module) : [[module.x, module.y]]
      for (const [x, y] of cells) {
        const key = `${family}:${x},${y},${module.z}`
        if (!index.has(key)) index.set(key, module)
      }
    }
    tileIndexes.set(modules, index)
  }
  return index
}

function pieceAt(modules: readonly Module[], x: number, y: number, z: number, type: string): Module | undefined {
  if (isOutdoorSurfacePalette(type)) {
    const held = outdoorSurfaceIndex(modules).tiles.get(surfaceKey(x, y, z))
    return held?.type === outdoorSurfaceTypeOf(type) ? held : undefined
  }
  return tileIndex(modules).get(`${type === 'stair-block' ? 'stair' : 'roof'}:${x},${y},${z}`)
}

function bayStep(type: string, rot: number, width: number): [number, number] {
  const mod = createModule(type, 0, 0, 0, 'roof-step', rot, width)
  if (mod?.type !== 'roof') return [1, 1]
  const w = mod.w ?? 1
  const d = mod.d ?? 1
  return rot % 2 === 0 ? [w, d] : [d, w]
}

/** True for the two truss bays, which run lines rather than filling rectangles. */
function isTrussRun(type: string): boolean {
  return type === 'roof-shell' || type === 'roof-truss' || type === 'roof-tapered' || type === 'roof-canopy'
}

/** Roof models keep their corner anchor in saves; the pointer carries their centre (§9.5). */
function centredModule(type: string, x: number, y: number, z: number, id: string, rot: number, width: number): Module | null {
  const st = useStore.getState()
  const mod = createModule(type, x, y, z, id, rot, width, 'up', 'lane', [], undefined, { storeyHeight: st.station.storeyHeight, sidewalkFlat: st.sidewalkFlat })
  if (mod?.type !== 'roof') return mod
  const [dx, dy] = rotateLocal(rot, ((mod.w ?? 1) - 1) / 2, ((mod.d ?? 1) - 1) / 2)
  return { ...mod, x: Math.floor(x - dx), y: Math.floor(y - dy) }
}

/**
 * Bay anchors along the truss's own crest axis through `anchor`, from the
 * anchor out to the pointer's projection on that axis — one anchor per whole
 * 4 m bay (`TRUSS_ROOF_BAY`), in either direction. The lateral coordinate is
 * the anchor's, so a sideways wander never staggers the run.
 */
function trussLineCells(anchor: [number, number, number], target: [number, number, number], rot: number): Array<[number, number, number]> {
  const [fx] = trackFacing(rot)
  const alongX = fx !== 0
  const delta = alongX ? target[0] - anchor[0] : target[1] - anchor[1]
  const n = Math.floor(Math.abs(delta) / TRUSS_ROOF_BAY)
  const sign = delta < 0 ? -1 : 1
  const out: Array<[number, number, number]> = []
  for (let k = 0; k <= n; k++) {
    out.push(alongX ? [anchor[0] + sign * k * TRUSS_ROOF_BAY, anchor[1], anchor[2]] : [anchor[0], anchor[1] + sign * k * TRUSS_ROOF_BAY, anchor[2]])
  }
  return out
}

export class TileEquipmentTool extends ToolController {
  readonly tool = 'module' as const

  onDown(info: PointerInfo): void {
    const hit = info.hit
    if (!hit || !this.ctx.scene()) return
    info.preventDefault()
    const st = useStore.getState()
    const pickedId = this.pickModuleAt(info)
    const picked = st.station.modules.find((m) => m.id === pickedId)
    const pickedStair = picked?.type === 'stair' && picked.cfg.block ? picked : undefined
    const pickedRoof = picked?.type === 'roof' ? picked : undefined
    // Truss bays stay on the active storey plane. Thin plates follow the normal
    // block hit, so they can snap to either side of a cell at any visible height.
    const anchor: [number, number, number] = (st.moduleType === 'stair-block' || isOutdoorSurfacePalette(st.moduleType))
      ? pickedStair ? [pickedStair.x, pickedStair.y, pickedStair.z] : hit.cell
      : info.button === 2 && pickedRoof ? [pickedRoof.x, pickedRoof.y, pickedRoof.z]
        : st.moduleType === 'roof' ? hit.roofSnap ? hit.cell : hit.place
          : [hit.cell[0], hit.cell[1], st.activeZ]
    const tileType = info.button === 2
      ? pickedStair ? 'stair-block'
        : pickedRoof?.cfg.variant === 'canopy' ? 'roof-canopy'
        : pickedRoof?.cfg.variant === 'shell' ? 'roof-shell'
          : pickedRoof?.cfg.variant === 'truss' ? 'roof-truss'
            : pickedRoof?.cfg.variant === 'tapered-truss' ? 'roof-tapered' : st.moduleType
      : undefined
    const tileRot = info.button === 2 ? pickedRoof?.rot ?? pickedStair?.rot ?? (st.moduleType === 'stair-block' ? (1 - st.moduleRot + 4) % 4 : st.moduleRot) : undefined
    const tileWidth = info.button === 2 && pickedRoof
      ? pickedRoof.d
      : undefined
    this.ctx.drag.current = {
      active: true, roof: true, button: info.button, mode: info.button === 2 ? 'remove' : 'add',
      anchor, z: anchor[2], shift: false, sx: info.clientX, sy: info.clientY, downTime: performance.now(),
      ...(hit.roofSnap ? { tileSnap: hit.roofSnap } : {}),
      ...(tileType ? { tileType, tileRot: tileRot ?? st.moduleRot, tileWidth: tileWidth ?? st.roofWidth } : {}),
    }
    this.draw([anchor])
    if (isOutdoorSurfacePalette(tileType ?? st.moduleType)) {
      this.ctx.showMeasure(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
    }
  }

  onMove(info: PointerInfo): void {
    const hit = info.hit
    if (!hit) return
    const drag = this.ctx.drag.current
    if (drag?.roof) {
      const st = useStore.getState()
      const scene = this.ctx.scene()
      if (!scene) return
      const type = drag.tileType ?? st.moduleType
      const target = hit && type === 'roof'
        ? [hit.roofSnap ? hit.cell[0] : hit.place[0], hit.roofSnap ? hit.cell[1] : hit.place[1], drag.z] as [number, number, number]
        : hit.cell
      const count = this.cellCount(info)
      const over = drag.mode === 'add' && this.multiPlace.check(count)
      const key = [...drag.anchor, ...target, drag.z, type, drag.tileRot ?? (type === 'stair-block' ? (1 - st.moduleRot + 4) % 4 : st.moduleRot),
        drag.tileWidth ?? st.roofWidth, drag.tileSnap ?? st.roofPlateSnap, st.sidewalkFlat, st.lineSpacing, drag.mode, st.stationEpoch].join(':')
      const dragging = count > 1
      if (over) {
        scene.setCursor(target, false)
        this.multiPlace.deferRefusal(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          this.multiPlace.refuse(this.ctx.scene(), this.cells(info), target)
        })
      } else if (dragging) {
        this.multiPlace.setNotice(false)
        scene.setCursor(target, true)
        const render = () => {
          if (this.ctx.drag.current !== drag) return
          const cells = this.cells(info)
          this.draw(cells)
        }
        if (type.startsWith('roof') && count <= 64) this.multiPlace.scheduleFrame(key, render)
        else this.multiPlace.deferPreview(scene, key, render)
      } else {
        this.multiPlace.setNotice(false)
        this.cancelPreview()
        this.draw(this.cells(info))
      }
      if (isTrussRun(type)) {
        this.ctx.showMeasure(info.clientX, info.clientY, `${count * TRUSS_ROOF_BAY} m`)
        return
      }
      if (isOutdoorSurfacePalette(type) && drag.mode === 'add' && st.lineSpacing > 0) {
        const axis = lineAxis(drag.anchor, target)
        this.ctx.showMeasure(info.clientX, info.clientY, `${Math.abs(target[axis] - drag.anchor[axis]) + 1} m`)
        return
      }
      if (isOutdoorSurfacePalette(type)) {
        const dx = Math.abs(target[0] - drag.anchor[0]) + 1
        const dy = Math.abs(target[1] - drag.anchor[1]) + 1
        this.ctx.showMeasure(info.clientX, info.clientY, msg('length_value_m_width_value_m', dx, dy))
        return
      }
      const [stepX, stepY] = bayStep(st.moduleType, st.moduleRot, st.roofWidth)
      const spanX = Math.floor(Math.abs(target[0] - drag.anchor[0]) / stepX) + 1
      const spanY = Math.floor(Math.abs(target[1] - drag.anchor[1]) / stepY) + 1
      this.ctx.showMeasure(info.clientX, info.clientY, `${spanX * stepX} × ${spanY * stepY} m`)
      return
    }
    const st = useStore.getState()
    const cell: [number, number, number] = (st.moduleType === 'stair-block' || isOutdoorSurfacePalette(st.moduleType))
      ? hit.cell
      : st.moduleType === 'roof' ? hit.roofSnap ? hit.cell : hit.place : [hit.cell[0], hit.cell[1], st.activeZ]
    this.ctx.hover.current = { cell, place: hit.place, solid: hit.solid, ...(hit.roofSnap ? { roofSnap: hit.roofSnap } : {}) }
    this.draw([cell])
  }

  override refreshHover(): void {
    const drag = this.ctx.drag.current
    if (drag?.roof) this.draw(drag.tileCells ?? [drag.anchor])
    else if (this.ctx.hover.current) this.draw([this.ctx.hover.current.cell])
  }

  private cells(info: PointerInfo): Array<[number, number, number]> {
    const drag = this.ctx.drag.current!
    const st = useStore.getState()
    const type = drag.tileType ?? st.moduleType
    // The thin roof is a simple area tile: pointer travel immediately grows its
    // rectangle, while the other tile pieces keep the block tool's long-press guard.
    const rect = isMoved(drag, info) && (type === 'roof' || isOutdoorSurfacePalette(type) || performance.now() - drag.downTime >= LONG_PRESS_MS)
    if (!rect) return [drag.anchor]
    const rot = drag.tileRot ?? (type === 'stair-block' ? (1 - st.moduleRot + 4) % 4 : st.moduleRot)
    const width = drag.tileWidth ?? st.roofWidth
    if (isTrussRun(type)) {
      return trussLineCells(drag.anchor, info.hit?.cell ?? drag.anchor, rot)
    }
    const hit = info.hit
    const target = hit && type === 'roof' ? [hit.roofSnap ? hit.cell[0] : hit.place[0], hit.roofSnap ? hit.cell[1] : hit.place[1], drag.z] as [number, number, number] : hit?.cell ?? drag.anchor
    if (type === 'stair-block') return stairBlockLineCells(drag.anchor, target, drag.z, rot)
    if (isOutdoorSurfacePalette(type) && drag.mode === 'add' && st.lineSpacing > 0) {
      return lineAnchors(drag.anchor, [target[0], target[1], drag.z], 1 + st.lineSpacing)
    }
    const all = rectCells(drag.anchor, target, drag.z, false)
    const [stepX, stepY] = bayStep(type, rot, width)
    // One anchor per whole bay, even after R swaps its world-space axes.
    return all.filter(([x, y]) => Math.abs(x - drag.anchor[0]) % stepX === 0 && Math.abs(y - drag.anchor[1]) % stepY === 0)
  }

  /** Count the generated tile anchors arithmetically before a drag allocates them. */
  private cellCount(info: PointerInfo): number {
    const drag = this.ctx.drag.current!
    const st = useStore.getState()
    const type = drag.tileType ?? st.moduleType
    const rect = isMoved(drag, info) && (type === 'roof' || isOutdoorSurfacePalette(type) || performance.now() - drag.downTime >= LONG_PRESS_MS)
    if (!rect) return 1
    const rot = drag.tileRot ?? (type === 'stair-block' ? (1 - st.moduleRot + 4) % 4 : st.moduleRot)
    const hit = info.hit
    const target = hit && type === 'roof'
      ? [hit.roofSnap ? hit.cell[0] : hit.place[0], hit.roofSnap ? hit.cell[1] : hit.place[1], drag.z] as [number, number, number]
      : hit?.cell ?? drag.anchor
    if (isTrussRun(type)) {
      const [fx] = trackFacing(rot)
      const delta = fx !== 0 ? target[0] - drag.anchor[0] : target[1] - drag.anchor[1]
      return Math.floor(Math.abs(delta) / TRUSS_ROOF_BAY) + 1
    }
    if (type === 'stair-block') return stairBlockLineCellCount(drag.anchor, target, rot)
    if (isOutdoorSurfacePalette(type) && drag.mode === 'add' && st.lineSpacing > 0) {
      return lineAnchorCount(drag.anchor, [target[0], target[1], drag.z], 1 + st.lineSpacing)
    }
    const [stepX, stepY] = bayStep(type, rot, drag.tileWidth ?? st.roofWidth)
    return (Math.floor(Math.abs(target[0] - drag.anchor[0]) / stepX) + 1)
      * (Math.floor(Math.abs(target[1] - drag.anchor[1]) / stepY) + 1)
  }

  private draw(cells: Array<[number, number, number]>): void {
    if (this.ctx.drag.current?.roof) this.ctx.drag.current.tileCells = cells
    const scene = this.ctx.scene()
    if (!scene) return
    const st = useStore.getState()
    const removing = this.ctx.drag.current?.mode === 'remove'
    const type = this.ctx.drag.current?.tileType ?? st.moduleType
    const rot = this.ctx.drag.current?.tileRot ?? (type === 'stair-block' ? (1 - st.moduleRot + 4) % 4 : st.moduleRot)
    const width = this.ctx.drag.current?.tileWidth ?? st.roofWidth
    const snap = this.ctx.drag.current?.tileSnap ?? this.ctx.hover.current?.roofSnap ?? st.roofPlateSnap
    const mods: Module[] = []
    const isThinRoofAdd = !removing && type === 'roof'
    const roofIdx = isThinRoofAdd ? tileIndex(st.station.modules) : null
    const thinRoofCfg = isThinRoofAdd ? { plateSnap: snap } : null
    for (const [x, y, z] of cells) {
      if (removing) {
        const roof = pieceAt(st.station.modules, x, y, z, type)
        if (roof) mods.push(roof)
        continue
      }
      if (isThinRoofAdd) {
        const roof = roofIdx!.get(`roof:${x},${y},${z}`)
        if (roof?.x === x && roof.y === y) continue
        mods.push({ id: `roof-preview-${x}-${y}-${z}`, type: 'roof', x, y, z, rot, w: 1, d: 1, cfg: thinRoofCfg! })
        continue
      }
      const made = centredModule(type, x, y, z, `roof-preview-${x}-${y}-${z}`, rot, type === 'stair-block' ? st.stairBlockHeight : width)
      const mod = made?.type === 'roof' && !made.cfg.variant && type === 'roof'
        ? { ...made, cfg: { ...made.cfg, plateSnap: snap } }
        : made
      if (!mod) continue
      const roof = pieceAt(st.station.modules, mod.x, mod.y, z, type)
      if (roof?.x === mod.x && roof.y === mod.y && (!isOutdoorSurfacePalette(type) || sameOutdoorSurface(roof, mod))) continue
      mods.push(mod)
    }
    const check = type === 'stair-block' ? null : checkModulePlacements(st.station, mods.map((module) => ({ id: module.id, module, layer: true })))
    scene.setGhost([], 'add')
    scene.setModulePreview(mods.length ? mods : null, removing || Boolean(check?.refused.size))
    scene.setCollisionHighlight(removing ? null : check?.colliderIds ?? null)
    scene.setCursor(null)
  }

  onUp(info: PointerInfo): void {
    const drag = this.ctx.drag.current
    if (!drag?.roof) return
    this.cancelPreview()
    const count = this.cellCount(info)
    if (drag.mode === 'add' && this.multiPlace.check(count)) {
      const target = info.hit?.cell ?? drag.anchor
      this.multiPlace.refuse(this.ctx.scene(), this.cells(info), [target[0], target[1], drag.z])
      this.ctx.drag.current = null
      this.ctx.clearMeasure()
      return
    }
    this.multiPlace.setNotice(false)
    const cells = this.cells(info)
    this.ctx.drag.current = null
    this.ctx.clearMeasure()
    const scene = this.ctx.scene()
    scene?.setModulePreview(null)
    scene?.setCollisionHighlight(null)
    scene?.setCursor(null)
    const st = useStore.getState()
    let next = st.station
    let why = ''
    let removed = 0
    const type = drag.tileType ?? st.moduleType
    const rot = drag.tileRot ?? (type === 'stair-block' ? (1 - st.moduleRot + 4) % 4 : st.moduleRot)
    const width = drag.tileWidth ?? st.roofWidth
    const snap = drag.tileSnap ?? st.roofPlateSnap
    if (isOutdoorSurfacePalette(type)) {
      const result = editOutdoorSurfaces(st.station, cells, type, rot, drag.mode === 'remove', st.sidewalkFlat)
      if (result.state !== st.station) st.commit(result.state)
      const reason = result.check.refused.values().next().value
      if (reason) st.setNotice(equipmentRefusalNotice(reason as Parameters<typeof equipmentRefusalNotice>[0], st.station.modules.filter(m => result.check.colliderIds.includes(m.id))))
      else if (result.state === st.station) st.setNotice(msg(drag.mode === 'remove' ? 'no_outdoor_surface_here' : 'outdoor_surface_already_here'))
      return
    }
    // Roof tiles/bays in this gesture occupy disjoint footprints. Validate them
    // against the same immutable document as the preview, then append once:
    // rebuilding collision caches and copying all prior roofs per tile is quadratic.
    if (drag.mode === 'add' && type.startsWith('roof')) {
      const candidates: Module[] = []
      const taken = new Set(st.station.modules.map(module => module.id))
      let suffix = st.station.modules.length + 1
      for (const [x, y, z] of cells) {
        while (taken.has(`roof-${suffix}`)) suffix++
        const made = centredModule(type, x, y, z, `roof-${suffix++}`, rot, width)
        if (made?.type !== 'roof') continue
        const module = !made.cfg.variant && type === 'roof' ? { ...made, cfg: { ...made.cfg, plateSnap: snap } } : made
        const old = pieceAt(st.station.modules, module.x, module.y, z, type)
        if (old?.x === module.x && old.y === module.y) continue
        candidates.push(module)
      }
      const check = checkModulePlacements(st.station, candidates.map(module => ({ id: module.id, module, layer: true })))
      const accepted = candidates.filter(module => !check.refused.has(module.id))
      if (accepted.length) st.commit({ ...st.station, modules: [...st.station.modules, ...accepted] })
      const reason = check.refused.values().next().value
      if (reason) st.setNotice(equipmentRefusalNotice(reason as Parameters<typeof equipmentRefusalNotice>[0], st.station.modules.filter(module => check.colliderIds.includes(module.id))))
      else if (!accepted.length) st.setNotice(msg('cannot_place_a_roof_here_choose_another_location'))
      return
    }
    for (const [x, y, z] of cells) {
      if (drag.mode === 'remove') {
        const roof = pieceAt(next.modules, x, y, z, type)
        if (roof) {
          next = removeModule(next, roof.id)
          removed++
        }
        continue
      }
      const made = centredModule(type, x, y, z, nextModuleId(next.modules, type === 'stair-block' ? 'stair' : 'roof'), rot, type === 'stair-block' ? st.stairBlockHeight : width)
      const mod = made?.type === 'roof' && !made.cfg.variant && type === 'roof'
        ? { ...made, cfg: { ...made.cfg, plateSnap: snap } }
        : made
      if (!mod) continue
      const roof = pieceAt(next.modules, mod.x, mod.y, z, type)
      if (roof?.x === mod.x && roof.y === mod.y) continue
      const check = checkModulePlacements(next, [{ id: mod.id, module: mod, layer: true }])
      if (check.refused.size) {
        // Name the conflict found by release validation.
        const reason = check.refused.values().next().value as Parameters<typeof equipmentRefusalNotice>[0]
        const blockers = check.colliderIds
          .map((id) => next.modules.find((m) => m.id === id))
          .filter((m): m is Module => m !== undefined)
        why ||= equipmentRefusalNotice(reason, blockers)
        continue
      }
      next = addEquipment(next, mod)
    }
    if (next !== st.station) st.commit(next)
    if (why) st.setNotice(why)
    else if (next === st.station) st.setNotice(isOutdoorSurfacePalette(type)
      ? msg(drag.mode === 'remove' ? 'no_outdoor_surface_here' : 'outdoor_surface_already_here')
      : drag.mode === 'remove' && removed === 0 ? msg('no_roof_to_remove_here') : msg('cannot_place_a_roof_here_choose_another_location'))
  }
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) tileIndexes.delete(modules)
})
