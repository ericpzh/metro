import { eraseSelection } from './geometry/erase.ts'
import { moduleAxisDegrees } from '../../sim/blockAxis.ts'
import { editFrame } from './geometry/editFrame.ts'
import { roofTileId } from '../../sim/structures.ts'
import { msg } from '../../sim/i18n.ts'
// The 删除 tool: button-agnostic teardown — tap a block, drag an area of blocks
// (a line with Shift, exactly like the 方块 tool's right-drag), or sweep same-type 设备/装饰 in one
// commit. Moved verbatim from app/Viewport.tsx (GAME-SPEC §9.5). The sweep rule
// itself lives in app/sweep.ts; this file only owns the pointer gesture.

import { removeFloor, removeLiftExtension, removeModule, sameCells } from '../../build/model.ts'
import { moduleFootprint } from '../../sim/placement.ts'
import { parkedVehiclesOnParkingLots } from '../../sim/parkingLot.ts'
import { isOutdoorSurface } from '../../sim/outdoorSurfaces.ts'
import { isLineDeletable } from '../../sim/lineDeletion.ts'
import { liftRises } from '../../sim/lifts.ts'
import type { Module } from '../../sim/types.ts'
import { removeSweptModules, sweepFamily, sweepThrough } from '../sweep.ts'
import { moduleLabel, useStore } from '../store.ts'
import { EquipmentTool } from './EquipmentTool.ts'
import { TactileTool } from './TactileTool.ts'
import { TileEquipmentTool } from './TileEquipmentTool.ts'
import { RoadTool } from './RoadTool.ts'
import { deletionTarget } from './deletionTarget.ts'
import { pendingCells, straightLineCells, verticalDragCellCount } from './geometry/cells.ts'
import type { VerticalFace } from './geometry/cells.ts'
import { dominantFace } from './geometry/faces.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { MAX_BLOCK_DRAG_CELLS } from '../../sim/constants.ts'
import type { RoadFixtureHit } from '../../render/scene/systems/CameraSystem.ts'
import { ToolController } from './ToolController.ts'
import type { AreaDrag, PointerInfo } from './ToolContext.ts'

/** Return an outer extension only; clicking the base or an interior interval keeps whole-shaft teardown. */
function liftExtensionAtPoint(mod: Extract<Module, { type: 'lift' }>, point: readonly number[]): 'bottom' | 'top' | undefined {
  const rises = liftRises(mod)
  if (rises.length < 2 || point.length < 3 || !Number.isFinite(point[2])) return undefined
  const starts: number[] = []
  let z = Math.min(mod.from.z, mod.to.z)
  for (const rise of rises) { starts.push(z); z += rise }
  const baseIndex = starts.findIndex((start, index) => mod.z >= start - 1e-6 && mod.z < start + rises[index]! - 1e-6)
  const hitZ = point[2]!
  let hitIndex = starts.findIndex((start, index) => hitZ >= start - 1e-5 && hitZ < start + rises[index]! - 1e-5)
  // The top cap belongs to the last interval for picking purposes.
  if (hitIndex < 0 && hitZ >= mod.to.z - 1e-5 && hitZ <= mod.to.z + 1e-5) hitIndex = rises.length - 1
  if (baseIndex < 0 || hitIndex < 0) return undefined
  if (hitIndex === 0 && baseIndex !== 0) return 'bottom'
  if (hitIndex === rises.length - 1 && baseIndex !== rises.length - 1) return 'top'
  return undefined
}

function liftExtensionPreview(mod: Extract<Module, { type: 'lift' }>, end: 'bottom' | 'top'): Extract<Module, { type: 'lift' }> {
  const rises = liftRises(mod)
  if (end === 'bottom') {
    const rise = rises[0]!
    return { ...mod, z: mod.from.z, from: { ...mod.from }, to: { ...mod.from, z: mod.from.z + rise }, cfg: { ...mod.cfg, rises: [rise], doors: undefined } }
  }
  const rise = rises[rises.length - 1]!
  return { ...mod, z: mod.to.z - rise, from: { ...mod.to, z: mod.to.z - rise }, to: { ...mod.to }, cfg: { ...mod.cfg, rises: [rise], doors: undefined } }
}

export class DeleteTool extends ToolController {
  readonly tool = 'delete' as const

  /**
   * The piece one press means: the drawn model the ray hit when it stands in the
   * pointed cell, otherwise the piece that cell holds (`deletionTarget`). The
   * same resolution the right-click teardown uses, and it is asked **once** per
   * event — the scene pick is the expensive half of it.
   */
  private deleteTarget(info: PointerInfo): { module: Module | undefined; point?: [number, number, number]; roadFixture?: RoadFixtureHit } {
    const hit = info.hit
    if (!hit) return { module: undefined }
    // Keep the module identity and its actual surface point from one scene pick.
    // The terrain hit alone cannot tell which interval of a tall shaft was aimed at.
    const scene = this.ctx.scene()
    const moduleHit = scene && 'pickModuleHit' in scene
      ? scene.pickModuleHit(info.clientX, info.clientY)
      : null
    const pickedId = scene && 'pickModuleHit' in scene ? moduleHit?.moduleId ?? null : this.pickModuleAt(info)
    const station = useStore.getState().station
    const modules = station.modules
    return {
      module: this.visibleModule(deletionTarget(modules, pickedId, hit.cell, this.facing(), station.levelBase, station.storeyHeight, hit.solid ? hit.normal : undefined)),
      point: moduleHit?.point,
      roadFixture: moduleHit?.roadFixture,
    }
  }

  /** Expand a preview list so deleting a `parking-lot` also highlights every parked car standing on it. */
  private expandDeletePreview(modules: readonly Module[], allModules: readonly Module[]): Module[] {
    const lots = modules.filter((m): m is Extract<Module, { type: 'parking-lot' }> => m.type === 'parking-lot')
    if (lots.length === 0) return [...modules]
    const seen = new Set(modules.map((m) => m.id))
    const extra = parkedVehiclesOnParkingLots(allModules, lots).filter((v) => !seen.has(v.id))
    return extra.length ? [...modules, ...extra] : [...modules]
  }

  /**
   * Arm the delete tool's same-family module sweep on the pointed piece (shared
   * with `EquipmentTool` right-drag on `escalator`, `walkway`, `lift`, and `parked-vehicle`).
   * Pass `emptyFamily` to start a sweep from empty ground that collects matching pieces as the pointer crosses them.
   */
  beginModuleSweep(info: PointerInfo, pickedOverride?: Module, emptyFamily?: string): boolean {
    const scene = this.ctx.scene()
    if (!scene || !info.hit) return false
    if (!pickedOverride && emptyFamily) {
      info.preventDefault()
      this.ctx.drag.current = {
        active: true,
        button: info.button,
        mode: 'remove',
        anchor: [info.hit.cell[0], info.hit.cell[1], info.hit.cell[2]],
        z: info.hit.cell[2],
        shift: true,
        modules: [],
        family: emptyFamily,
        lx: info.clientX,
        ly: info.clientY,
        sx: info.clientX,
        sy: info.clientY,
        downTime: performance.now(),
      }
      scene.setModulePreview(null, true)
      scene.setCollisionHighlight(null)
      scene.setGhost([], 'remove')
      scene.setCursor(null)
      return true
    }
    const resolved = pickedOverride ? { module: pickedOverride, point: undefined } : this.deleteTarget(info)
    const picked = resolved.module
    const point = resolved.point
    if (!picked) return false
    info.preventDefault()
    const family = sweepFamily(picked)
    const liftExtension = picked.type === 'lift' && point ? liftExtensionAtPoint(picked, point) : undefined
    this.ctx.drag.current = {
      active: true,
      button: info.button,
      mode: 'remove',
      anchor: [picked.x, picked.y, picked.z],
      z: picked.z,
      shift: true,
      modules: [picked.id],
      liftExtension,
      family: family ?? undefined,
      lx: info.clientX,
      ly: info.clientY,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    const previewMod = liftExtension && picked.type === 'lift' ? liftExtensionPreview(picked, liftExtension) : picked
    scene.setModulePreview(this.expandDeletePreview([previewMod], useStore.getState().station.modules), true)
    scene.setCollisionHighlight(null)
    scene.setGhost([], 'remove')
    scene.setCursor(null)
    return true
  }

  onDown(info: PointerInfo): void {
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene || !hit) return
    // The delete tool is button-agnostic: press a block and tap (one block) or
    // drag an area (a rectangle of blocks, a line with Shift). It reuses the `drag`
    // ref in remove mode with `shift` following the key, so the release takes the
    // block tool's right-drag path.
    // A drawn module under the pointer is the pending delete instead — the
    // whole piece goes, not the floor block beneath it — except a 围栏 panel,
    // which drags out a line of its own like the 围栏 tool (see below).
    const { module: picked, point, roadFixture } = this.deleteTarget(info)
    if (picked) {
      if (picked.type === 'road') { new RoadTool(this.ctx).beginDelete(info,picked.id,roadFixture); return }
      if (picked.type === 'tactile') { new TactileTool(this.ctx).onDown(info, picked.id); return }
      // 人行道 / 草坪 are tiles too: the delete tool hands them to the tile tool
      // with the *tile's own* finish, exactly as it does for roof and stair blocks
      // — that is the teardown the tile tool's right-drag performs, one
      // `editOutdoorSurfaces` commit for the whole rectangle. Without this the
      // press fell through to the generic module path, which is a ray-resolved
      // single-tile `removeModule`: right-click and B then disagreed about both
      // the target and the run.
      if (isOutdoorSurface(picked)) {
        info.preventDefault()
        const anchor: [number, number, number] = [picked.x, picked.y, picked.z]
        this.ctx.drag.current = {
          active: true, roof: true, deleteTile: true, button: info.button, mode: 'remove', anchor, z: picked.z,
          shift: false, sx: info.clientX, sy: info.clientY, downTime: performance.now(),
          tileType: picked.type, tileRot: picked.rot ?? 0,
          eraseAxis: moduleAxisDegrees(picked),
        }
        new TileEquipmentTool(this.ctx).refreshHover()
        this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
        return
      }
      if (picked.type === 'roof' || (picked.type === 'stair' && picked.cfg.block)) {
        info.preventDefault()
        const stairBlock = picked.type === 'stair'
        const tileType = stairBlock
          ? 'stair-block'
          : roofTileId(picked.cfg.variant)
        const width = picked.type === 'roof' ? (picked.d ?? 1) : 1
        const anchor: [number, number, number] = [picked.x, picked.y, picked.z]
        this.ctx.drag.current = {
          active: true, roof: true, deleteTile: true, button: info.button, mode: 'remove', anchor, z: picked.z,
          shift: false, sx: info.clientX, sy: info.clientY, downTime: performance.now(),
          tileType, tileRot: picked.rot ?? 0, tileWidth: width,
          eraseAxis: moduleAxisDegrees(picked),
        }
        new TileEquipmentTool(this.ctx).refreshHover()
        return
      }
      const divider = picked.type === 'court' && picked.cfg.variant === 'divider'
      const fence = picked.type === 'fence' || divider
      if (!fence && isLineDeletable(picked)) {
        new EquipmentTool(this.ctx).beginDeleteLine(info, hit, picked)
        return
      }
      info.preventDefault()
      // A fence panel is one cell of a run, so the delete tool drags it like
      // the 围栏 tool: press anchors, a drag draws a straight line, and the
      // release lifts every panel on it. Non-line-deletable structures (lifts,
      // escalators, walkways, tracks, rooms, exits, stairs) keep their own
      // teardown or same-type bank sweep here.
      const family = fence ? null : sweepFamily(picked)
      const liftExtension = picked.type === 'lift' && point ? liftExtensionAtPoint(picked, point) : undefined
      this.ctx.drag.current = {
        active: true,
        button: info.button,
        mode: 'remove',
        anchor: [picked.x, picked.y, picked.z],
        z: picked.z,
        shift: true,
        fence: fence || undefined,
        eraseAxis: moduleAxisDegrees(picked),
        tileType: divider ? 'court-divider' : undefined,
        // A piece that may not be swept still rides the same list, so the
        // release has one path: a one-id sweep is the plain bulldoze.
        modules: fence ? undefined : [picked.id],
        liftExtension,
        family: family ?? undefined,
        lx: info.clientX,
        ly: info.clientY,
        sx: info.clientX,
        sy: info.clientY,
        downTime: performance.now(),
      }
      const previewMod = liftExtension && picked.type === 'lift' ? liftExtensionPreview(picked, liftExtension) : picked
      scene.setModulePreview(this.expandDeletePreview([previewMod], useStore.getState().station.modules), true)
      scene.setCollisionHighlight(null)
      scene.setGhost([], 'remove')
      // The equipment model is the delete preview; a cell cursor underneath it
      // makes the floor look like the thing being removed.
      scene.setCursor(null)
      return
    }
    if (!hit.solid) return
    info.preventDefault()
    const hitFace = hit.normal ? dominantFace(hit.normal) : 'top'
    const verticalFace: VerticalFace | undefined =
      hitFace === 'e' || hitFace === 'w' || hitFace === 'n' || hitFace === 's' ? hitFace : undefined
    const verticalPlane = verticalFace
      ? (verticalFace === 'e' || verticalFace === 'w'
          ? (hit.point?.[0] ?? (hit.cell[0] + (verticalFace === 'e' ? 1 : 0)))
          : (hit.point?.[1] ?? (hit.cell[1] + (verticalFace === 'n' ? 1 : 0))))
      : undefined
    this.ctx.drag.current = {
      active: true,
      button: info.button,
      mode: 'remove',
      anchor: hit.cell,
      erasePoint: hit.point,
      z: hit.cell[2],
      shift: info.shiftKey,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
      verticalFace,
      verticalPlane,
      verticalTarget: verticalFace ? hit.cell : undefined,
    }
    eraseSelection(useStore.getState().station,pendingCells([hit.cell], 'remove', this.ctx.solids()),hit.cell,hit.point).preview(scene,hit.cell)
    scene.setCollisionHighlight(null)
    this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
  }

  /**
   * Resolve the target cell on the pressed vertical wall plane: prefer a direct
   * solid hit on the same slice, fall back to ray-plane intersection across gaps
   * or off-wall space, and keep the last valid cell on grazing rays.
   */
  private resolveVerticalTarget(
    d: AreaDrag,
    info: PointerInfo,
  ): [number, number, number] {
    const face = d.verticalFace!
    const fixedX = face === 'e' || face === 'w'
    const axisIndex = fixedX ? 0 : 1
    const anchorCoord = d.anchor[axisIndex]
    const hit = info.hit
    let candidate: [number, number, number] | null = null
    if (hit && editFrame(useStore.getState().station.cells,d.anchor,hit.cell).axis) return hit.cell
    if (hit?.solid && hit.cell[axisIndex] === anchorCoord) {
      candidate = hit.cell
    } else {
      const scene = this.ctx.scene()
      const planeCoord = d.verticalPlane ?? (anchorCoord + (face === 'e' || face === 'n' ? 1 : 0))
      if (scene && 'pickVerticalPlane' in scene && typeof scene.pickVerticalPlane === 'function') {
        candidate = scene.pickVerticalPlane(info.clientX, info.clientY, fixedX ? 'x' : 'y', planeCoord, anchorCoord)
      }
      if (!candidate && hit) {
        candidate = fixedX
          ? [anchorCoord, hit.cell[1], hit.cell[2]]
          : [hit.cell[0], anchorCoord, hit.cell[2]]
      }
    }
    if (candidate && verticalDragCellCount(d.anchor, candidate, face, info.shiftKey) <= MAX_BLOCK_DRAG_CELLS) {
      d.verticalTarget = candidate
      return candidate
    }
    return d.verticalTarget ?? d.anchor
  }

  onMove(info: PointerInfo): void {
    if (this.ctx.drag.current?.road) { new RoadTool(this.ctx).onMove(info); return }
    if (this.ctx.drag.current?.tactile) { new TactileTool(this.ctx).onMove(info); return }
    if (this.ctx.drag.current?.roof) { new TileEquipmentTool(this.ctx).onMove(info); return }
    if (this.ctx.drag.current?.decorLine) { new EquipmentTool(this.ctx).onMove(info); return }
    const scene = this.ctx.scene()
    const hit = info.hit
    const d = this.ctx.drag.current
    if (!scene || (!hit && !(d?.active && d.verticalFace))) return
    const st = useStore.getState()
    if (d?.active) {
      if (d.fence) {
        if (!hit) return
        // Drag a straight, axis-aligned line across the 围栏 run: highlight
        // exactly the panels the release will lift, one red model each.
        const target: [number, number, number] = [hit.cell[0], hit.cell[1], d.z]
        const dragging = isMoved(d, info)
        const line = dragging ? straightLineCells(d.anchor, target, d.z, d.eraseAxis) : [d.anchor]
        const seen = new Set<string>()
        const modules: Module[] = []
        for (const [x, y, z] of line) {
          const mod = st.station.modules.find((m) => moduleAxisDegrees(m)===(d.eraseAxis??0) && (d.tileType === 'court-divider'
            ? m.type === 'court' && m.cfg.variant === 'divider' && m.z === z && moduleFootprint(m).some(([mx,my]) => mx === x && my === y)
            : m.type === 'fence' && m.x === x && m.y === y && m.z === z))
          if (!mod || seen.has(mod.id)) continue
          seen.add(mod.id)
          modules.push(mod)
        }
        scene.setModulePreview(modules, true)
        scene.setCollisionHighlight(null)
        scene.setGhost([], 'remove')
        scene.setCursor(null)
        return
      }
      if (d.modules) {
        // A module delete: the pressed piece stays pending while the button
        // holds, and — for a piece that may be swept — every *matching* piece
        // the pointer passes over joins the list, so the highlight reads as
        // exactly "what this release will bulldoze". A sweep never shrinks: a
        // piece crossed once stays pending even if the pointer leaves it.
        const ids = d.modules
        if (d.family && isMoved(d, info)) {
          sweepThrough(
            ids,
            d.family,
            { x: d.lx ?? d.sx, y: d.ly ?? d.sy },
            { x: info.clientX, y: info.clientY },
            (x, y) => scene.pickModule(x, y),
            st.station.modules,
          )
        }
        d.lx = info.clientX
        d.ly = info.clientY
        const mods = ids
          .map((id) => st.station.modules.find((m) => m.id === id))
          .filter((m): m is Module => m !== undefined)
          .filter((m) => this.visibleModule(m) !== undefined)
        scene.setGhost([], 'remove')
        scene.setCollisionHighlight(null)
        const preview = mods.map((mod, index) => index === 0 && d.liftExtension && mod.type === 'lift'
          ? liftExtensionPreview(mod, d.liftExtension)
          : mod)
        scene.setModulePreview(this.expandDeletePreview(preview, st.station.modules), true)
        scene.setCursor(null)
        return
      }
      // A deliberate press draws the area of blocks the release will remove —
      // a vertical rectangle when started on a wall face, or a horizontal
      // rectangle like the 方块 tool's right-drag (a line with Shift); a quick
      // tap stays one block even if the pointer jitters.
      d.shift = info.shiftKey
      const dragging = performance.now() - d.downTime >= LONG_PRESS_MS && isMoved(d, info)
      if (d.verticalFace) {
        const target = dragging ? this.resolveVerticalTarget(d, info) : d.anchor
        const frame = editFrame(st.station.cells,d.anchor,target)
        const cells = dragging ? frame.vertical(d.verticalFace,info.shiftKey) : [d.anchor]
        const remove = pendingCells(cells, 'remove', this.ctx.solids(), st.station, d.anchor)
        eraseSelection(st.station,remove,d.anchor,d.erasePoint).preview(scene,target)
        const fixedX = d.verticalFace === 'e' || d.verticalFace === 'w'
        const du = dragging ? (fixedX ? frame.dy : frame.dx) : 1
        const dv = dragging ? Math.abs(target[2] - d.anchor[2]) + 1 : 1
        this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_value_m_width_value_m', du, dv))
        return
      }
      if (!hit) return
      const frame = editFrame(st.station.cells,d.anchor,hit.cell)
      const line = dragging ? frame.rectangle(d.z,info.shiftKey) : [d.anchor]
      const remove = pendingCells(line, 'remove', this.ctx.solids(), st.station, d.anchor)
      eraseSelection(st.station,remove,d.anchor,d.erasePoint).preview(scene,dragging ? hit.cell : d.anchor)
      const dx = dragging ? frame.dx : 1
      const dy = dragging ? frame.dy : 1
      this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_value_m_width_value_m', dx, dy))
      return
    }
    if (!hit) return
    // Hover: a drawn module under the pointer is the pending delete, shown as
    // a red ghost of the piece itself; otherwise the block under it. A wall
    // panel or a hung fitting never rings the floor beneath it. The same
    // resolution the press uses, so the ghost is the piece the release removes —
    // a 人行道 tile under a tree's canopy is ghosted, not the tree.
    const { module: picked, point, roadFixture } = this.deleteTarget(info)
    if (picked) {
      if (picked.type === 'road') {
        new RoadTool(this.ctx).previewDelete(info, picked.id, roadFixture)
        return
      }
      scene.setGhost([], 'remove')
      scene.setCollisionHighlight(null)
      const liftExtension = picked.type === 'lift' && point ? liftExtensionAtPoint(picked, point) : undefined
      const previewMod = liftExtension && picked.type === 'lift' ? liftExtensionPreview(picked, liftExtension) : picked
      scene.setModulePreview(this.expandDeletePreview([previewMod], st.station.modules), true)
      scene.setCursor(null)
    } else {
      scene.setModulePreview(null)
      scene.setCollisionHighlight(null)
      eraseSelection(st.station,pendingCells([hit.cell], 'remove', this.ctx.solids()),hit.cell,hit.point).preview(scene,hit.cell,hit.solid)
    }
  }

  onUp(info: PointerInfo): void {
    if (this.ctx.drag.current?.road) { new RoadTool(this.ctx).onUp(info); return }
    if (this.ctx.drag.current?.tactile) { new TactileTool(this.ctx).onUp(info); return }
    if (this.ctx.drag.current?.decorLine) { new EquipmentTool(this.ctx).onUp(info); return }
    // The viewport routes module/fence/plain-block drags here (never a 围栏
    // placement run — that release belongs to the equipment tool). Each branch
    // below is the delete side of the release the press promised.
    const d = this.ctx.drag.current
    if (d?.roof) { new TileEquipmentTool(this.ctx).onUp(info); return }
    this.ctx.drag.current = null
    const scene = this.ctx.scene()
    if (!scene || !d?.active) return
    scene.setGhost([], 'add')
    scene.setModulePreview(null)
    scene.setFencePreview(null)
    scene.setCollisionHighlight(null)
    this.ctx.clearMeasure?.()
    const hit = info.hit
    const rect = performance.now() - d.downTime >= LONG_PRESS_MS && isMoved(d, info)
    const target = hit ? hit.cell : d.anchor
    const st = useStore.getState()
    if (d.modules) {
      // A delete-tool press on a module removes that whole piece, wherever the
      // pointer was released. A sweep that crossed same-type pieces takes them
      // all in one commit, so a single undo puts the run back together.
      const swept = d.modules
        .map((id) => st.station.modules.find((m) => m.id === id))
        .filter((m): m is Module => m !== undefined)
        .filter((m) => this.visibleModule(m) !== undefined)
      if (swept.length === 0) {
        st.setNotice(msg('nothing_to_remove_here'))
        return
      }
      if (swept.length === 1) {
        if (d.liftExtension && swept[0].type === 'lift') {
          st.commit(removeLiftExtension(st.station, swept[0].id, d.liftExtension))
          st.select(null)
          st.setNotice(msg('removed_value', moduleLabel(swept[0])))
          return
        }
        this.removePlacedModule(swept[0])
        return
      }
      st.commit(removeSweptModules(st.station, swept.map((m) => m.id)))
      st.select(null)
      const head = swept[0]
      const label = moduleLabel(head)
      st.setNotice(msg('removed_value_value', swept.length, label))
      return
    }
    if (d.fence) {
      // A 围栏 line drag lifts every panel on it, one cell of the run at a time.
      const line = isMoved(d, info) ? straightLineCells(d.anchor, target, d.z, d.eraseAxis) : [d.anchor]
      const seen = new Set<string>()
      let next = st.station
      let removed = 0
      for (const [x, y, z] of line) {
        const mod = next.modules.find((m) => moduleAxisDegrees(m)===(d.eraseAxis??0) && (d.tileType === 'court-divider'
            ? m.type === 'court' && m.cfg.variant === 'divider' && m.z === z && moduleFootprint(m).some(([mx,my]) => mx === x && my === y)
            : m.type === 'fence' && m.x === x && m.y === y && m.z === z))
        if (!mod || seen.has(mod.id) || !this.visibleModule(mod)) continue
        seen.add(mod.id)
        next = removeModule(next, mod.id)
        removed++
      }
      if (removed > 0) {
        st.commit(next)
        st.select(null)
        st.setNotice(msg('removed_value_fence_sections', removed))
      } else {
        st.setNotice(msg('no_fence_to_remove_here'))
      }
      return
    }
    // A deliberate press draws the area of blocks the release removes — a
    // vertical rectangle when started on a wall face, or a horizontal rectangle
    // like the 方块 tool's right-drag (a line with Shift).
    const cells = !rect
      ? [d.anchor]
      : d.verticalFace
        ? editFrame(st.station.cells,d.anchor,this.resolveVerticalTarget(d,info)).vertical(d.verticalFace,d.shift)
        : editFrame(st.station.cells,d.anchor,target).rectangle(d.z,d.shift)
    const remove = pendingCells(cells, 'remove', this.ctx.solids(), st.station, d.anchor)
    // A dug auto-floor brings its wall ring along; a hand-placed block is
    // just removed. The change is read by content, not by length: digging a
    // block at grade swaps a `solid` for the street's `void` hole record, so
    // the list is the same length but the station changed — gating on length
    // dropped that commit and the block could never be dug back out.
    const selection = eraseSelection(st.station,remove,d.anchor,d.erasePoint)
    const next = selection.apply(removeFloor)
    if (selection.partial || !sameCells(next.cells, st.station.cells)) st.commit(next)
    else st.setNotice(msg('no_block_to_delete_here'))
  }
}
