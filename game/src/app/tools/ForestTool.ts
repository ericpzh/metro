import { msg } from '../../sim/i18n.ts'
import { axisAddress, axisTile, moduleAxisDegrees, orientedModuleAnchor } from '../../sim/blockAxis.ts'
import { planForestTrees } from '../../sim/forestBrush.ts'
import { equipmentRefusalNotice } from '../../sim/placement.ts'
import type { Module } from '../../sim/types.ts'
import { checkModulePlacements } from '../../build/validation.ts'
import { useStore } from '../store.ts'
import { rectCells } from './geometry/cells.ts'
import { isMoved } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

let seedCounter = (Date.now() & 0x7fffffff) || 1
function nextForestSeed(): number {
  seedCounter = ((Math.imul(seedCounter, 1664525) + 1013904223) >>> 0) || 1
  return seedCounter
}

let hoverSeed = 0x51a7b3c9

function treesInRect(
  modules: readonly Module[],
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
  axis = 0,
): Module[] {
  const z = anchor[2]
  const a = axis ? axisAddress(axis, [...anchor], true) : anchor
  const b = axis ? axisAddress(axis, [...target], true) : target
  const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0])
  const minY = Math.min(a[1], b[1]), maxY = Math.max(a[1], b[1])
  const out: Module[] = []
  for (const mod of modules) {
    if (mod.type !== 'tree' || mod.z !== z || moduleAxisDegrees(mod) !== axis) continue
    const [x,y] = axis ? axisAddress(axis, [mod.x,mod.y,z], true) : [mod.x,mod.y]
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) out.push(mod)
  }
  return out
}

function buildForestCandidates(
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
  seed: number,
  takenIds?: ReadonlySet<string>,
  startSuffix = 1,
): Module[] {
  const st = useStore.getState()
  const axis = st.buildAxis
  const a = axis ? axisAddress(axis, [anchor[0], anchor[1], anchor[2]], true) : anchor
  const b = axis ? axisAddress(axis, [target[0], target[1], target[2]], true) : target
  const planned = planForestTrees(a, b, st.forestDensity, seed)
  const mods: Module[] = []
  let suffix = startSuffix
  for (const item of planned) {
    const [wx, wy, wz] = axis ? axisAddress(axis, [item.x, item.y, item.z]) : [item.x, item.y, item.z]
    let id: string
    if (takenIds) {
      while (takenIds.has(`tree-${suffix}`)) suffix++
      id = `tree-${suffix++}`
    } else {
      id = `forest-preview-${wx}-${wy}-${wz}`
    }
    const loc = axis ? orientedModuleAnchor(wx, wy, axis) : { x: wx, y: wy }
    mods.push({
      id,
      type: 'tree',
      ...loc,
      z: wz,
      rot: item.rot,
      cfg: item.variant === 'ash' ? {} : { variant: item.variant },
    })
  }
  return mods
}

/**
 * Rectangular forest area brush (`tree-forest`): drags a rectangle and fills it
 * with a deterministic-per-drag scatter of varied tree species and variable
 * spacing driven by `forestDensity` (`疏` / `中` / `密`). Right-drag removes
 * existing trees inside the rectangle in one undo frame.
 */
export class ForestTool extends ToolController {
  readonly tool = 'module' as const

  onDown(info: PointerInfo): void {
    const hit = info.hit
    if (!hit || !this.ctx.scene()) return
    info.preventDefault()
    const st = useStore.getState()
    const pickedId = this.pickModuleAt(info)
    const picked = pickedId ? st.station.modules.find((m) => m.id === pickedId) : undefined
    const eraseAxis = picked?.type === 'tree' ? moduleAxisDegrees(picked) : st.buildAxis
    const axis = info.button === 2 ? eraseAxis : st.buildAxis
    const anchor: [number, number, number] = info.button === 2 && picked?.type === 'tree'
      ? [picked.x, picked.y, picked.z]
      : (axis && hit.point ? axisTile(axis, hit.point[0], hit.point[1], hit.cell[2]) : hit.cell)
    const seed = info.button === 2 ? 0 : nextForestSeed()
    hoverSeed = seed || hoverSeed
    this.ctx.drag.current = {
      active: true,
      forest: true,
      eraseAxis,
      forestSeed: seed,
      forestTarget: anchor,
      button: info.button,
      mode: info.button === 2 ? 'remove' : 'add',
      anchor,
      z: anchor[2],
      shift: false,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    this.draw(anchor, anchor, seed, info.button === 2)
  }

  onMove(info: PointerInfo): void {
    const hit = info.hit
    if (!hit) return
    const drag = this.ctx.drag.current
    const st = useStore.getState()
    const scene = this.ctx.scene()
    if (!scene) return
    if (drag?.forest) {
      const axis = drag.mode === 'add' ? st.buildAxis : drag.eraseAxis ?? 0
      const target: [number, number, number] = isMoved(drag, info)
        ? (axis && hit.point ? axisTile(axis, hit.point[0], hit.point[1], drag.z) : [hit.cell[0], hit.cell[1], drag.z])
        : drag.anchor
      drag.forestTarget = target
      const la = axis ? axisAddress(axis, drag.anchor, true) : drag.anchor
      const lb = axis ? axisAddress(axis, target, true) : target
      const spanX = Math.abs(lb[0] - la[0]) + 1
      const spanY = Math.abs(lb[1] - la[1]) + 1
      const count = spanX * spanY
      const seed = drag.forestSeed ?? 1
      const removing = drag.mode === 'remove'
      const over = !removing && this.multiPlace.check(count)
      const key = [...drag.anchor, ...target, drag.z, st.forestDensity, seed, drag.mode, axis, st.stationEpoch].join(':')
      if (over) {
        scene.setCursor(target, false)
        this.multiPlace.deferRefusal(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          const refused = rectCells(la, lb, drag.z, false).map(c => axis ? axisAddress(axis, c) : c)
          this.multiPlace.refuse(this.ctx.scene(), refused, target)
        })
      } else if (count > 1) {
        this.multiPlace.setNotice(false)
        scene.setCursor(target, true)
        this.multiPlace.deferPreview(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          this.draw(drag.anchor, target, seed, removing)
        })
      } else {
        this.multiPlace.setNotice(false)
        this.cancelPreview()
        this.draw(drag.anchor, target, seed, removing)
      }
      this.ctx.showMeasure(info.clientX, info.clientY, `${spanX} × ${spanY} m`)
      return
    }
    const cell: [number, number, number] = st.buildAxis && hit.point ? axisTile(st.buildAxis, hit.point[0], hit.point[1], hit.cell[2]) : hit.cell
    this.ctx.hover.current = { cell, place: hit.place, solid: hit.solid }
    this.draw(cell, cell, hoverSeed, false)
  }

  override refreshHover(): void {
    const drag = this.ctx.drag.current
    if (drag?.forest) {
      this.draw(drag.anchor, drag.forestTarget ?? drag.anchor, drag.forestSeed ?? 1, drag.mode === 'remove')
    } else if (this.ctx.hover.current) {
      this.draw(this.ctx.hover.current.cell, this.ctx.hover.current.cell, hoverSeed, false)
    }
  }

  private draw(
    anchor: readonly [number, number, number],
    target: readonly [number, number, number],
    seed: number,
    removing: boolean,
  ): void {
    const scene = this.ctx.scene()
    if (!scene) return
    const st = useStore.getState()
    scene.setGhost([], 'add')
    scene.setCursor(null)
    if (removing) {
      const trees = treesInRect(st.station.modules, anchor, target, this.ctx.drag.current?.eraseAxis)
      scene.setModulePreview(trees.length ? trees : null, true)
      scene.setCollisionHighlight(null)
      return
    }
    const candidates = buildForestCandidates(anchor, target, seed)
    const check = checkModulePlacements(st.station, candidates.map((module) => ({ id: module.id, module, layer: true })))
    const accepted = candidates.filter((module) => !check.refused.has(module.id))
    if (accepted.length > 0) {
      scene.setModulePreview(accepted, false)
      scene.setCollisionHighlight(null)
    } else {
      scene.setModulePreview(candidates.length ? candidates : null, true)
      scene.setCollisionHighlight(check.colliderIds.length ? check.colliderIds : null)
    }
  }

  onUp(info: PointerInfo): void {
    const drag = this.ctx.drag.current
    if (!drag?.forest) return
    this.cancelPreview()
    const axis = drag.mode === 'add' ? useStore.getState().buildAxis : drag.eraseAxis ?? 0
    const target: [number, number, number] = isMoved(drag, info) && info.hit
      ? (axis && info.hit.point ? axisTile(axis, info.hit.point[0], info.hit.point[1], drag.z) : [info.hit.cell[0], info.hit.cell[1], drag.z])
      : drag.forestTarget ?? drag.anchor
    const a = axis ? axisAddress(axis, drag.anchor, true) : drag.anchor
    const b = axis ? axisAddress(axis, target, true) : target
    const spanX = Math.abs(b[0] - a[0]) + 1
    const spanY = Math.abs(b[1] - a[1]) + 1
    const count = spanX * spanY
    if (drag.mode === 'add' && this.multiPlace.check(count)) {
      this.multiPlace.refuse(this.ctx.scene(), rectCells(a, b, drag.z, false).map(p=>axis ? axisAddress(axis,p) : p), target)
      this.ctx.drag.current = null
      this.ctx.clearMeasure()
      return
    }
    this.multiPlace.setNotice(false)
    const seed = drag.forestSeed ?? 1
    this.ctx.drag.current = null
    this.ctx.clearMeasure()
    const scene = this.ctx.scene()
    scene?.setModulePreview(null)
    scene?.setCollisionHighlight(null)
    scene?.setCursor(null)

    const st = useStore.getState()
    if (drag.mode === 'remove') {
      const victims = treesInRect(st.station.modules, drag.anchor, target, axis)
      if (victims.length === 0) {
        st.setNotice(msg('no_trees_to_remove_here'))
        return
      }
      const victimIds = new Set(victims.map((m) => m.id))
      st.commit({ ...st.station, modules: st.station.modules.filter((m) => !victimIds.has(m.id)) })
      return
    }

    const taken = new Set(st.station.modules.map((m) => m.id))
    const candidates = buildForestCandidates(drag.anchor, target, seed, taken, st.station.modules.length + 1)
    const check = checkModulePlacements(st.station, candidates.map((module) => ({ id: module.id, module, layer: true })))
    const accepted = candidates.filter((module) => !check.refused.has(module.id))
    if (accepted.length > 0) {
      st.commit({ ...st.station, modules: [...st.station.modules, ...accepted] })
      hoverSeed = nextForestSeed()
      return
    }
    const reason = check.refused.values().next().value as Parameters<typeof equipmentRefusalNotice>[0] | undefined
    if (reason) {
      st.setNotice(equipmentRefusalNotice(reason, st.station.modules.filter((m) => check.colliderIds.includes(m.id))))
    } else {
      st.setNotice(msg('cannot_place_forest_here'))
    }
  }
}
