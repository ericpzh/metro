import { eraseSelection } from './geometry/erase.ts'
import { orientAdded, stationPlanIndex } from '../../sim/blockPlans.ts'
import { floorPreviewDelta } from '../../build/model/Floors.ts'
import { editFrame } from './geometry/editFrame.ts'
import { axisAddress, axisTile } from '../../sim/blockAxis.ts'
import { msg } from '../../sim/i18n.ts'
// The 方块 (block) tool: click for one block, long-press + drag for a rectangle
// patch (with an auto-wall ring when 生成墙壁 is on, which **Shift+Tab** and the ring's
// own tile raise), a direction-locked **半墙** or **三角** line
// when a cut piece is armed, right-press to remove cells as with the delete tool.
// Moved verbatim
// from app/Viewport.tsx (GAME-SPEC §4).

import {
  addCells,
  addSuspendedCeiling,
  addFloor,
  addWalls,
  plannedAutoWalls,
  removeFloor,
  sameCells,
} from '../../build/model.ts'
import { checkBlockCells, checkCutCells, newPreview, previewNotice } from '../../build/validation.ts'
import type { PlacementPreview } from '../../build/validation.ts'
import type { Cell, CellShape } from '../../sim/types.ts'
import { useStore } from '../store.ts'
import { cutLineCellCount, dragCellCount, pendingCells, rectCells, triangleLineCells } from './geometry/cells.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { cutShapeFor, shapeCenterArg, shapeDragSide, shapeWallSide, thinGhost } from './geometry/walls.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

function blockTarget(hit:NonNullable<PointerInfo['hit']>, st:ReturnType<typeof useStore.getState>) {
  const base = hit.solid ? hit.place : hit.cell
  if (!st.buildAxis || !hit.point) return base
  if (hit.solid && hit.normal[2]===0) {
    const [x,y,z] = axisAddress(st.buildAxis,hit.cell,true)
    return axisAddress(st.buildAxis,[x+hit.normal[0],y+hit.normal[1],z])
  }
  return axisTile(st.buildAxis,hit.point[0],hit.point[1],base[2])
}

function orientedCutLine(
  anchor: [number, number, number],
  target: [number, number, number],
  z: number,
  side: NonNullable<ReturnType<typeof shapeDragSide>>,
  axis: number,
): Array<[number, number, number]> {
  if (!axis) return triangleLineCells(anchor, [target[0], target[1], z], z, side)
  const a = axisAddress(axis, anchor, true)
  const b = axisAddress(axis, [target[0], target[1], z], true)
  return triangleLineCells(a, b, z, side).map(c => axisAddress(axis, c))
}

function orientedCutCount(
  anchor: [number, number, number],
  target: [number, number, number],
  z: number,
  side: NonNullable<ReturnType<typeof shapeDragSide>>,
  axis: number,
): number {
  if (!axis) return cutLineCellCount(anchor, [target[0], target[1], z], side)
  return cutLineCellCount(axisAddress(axis, anchor, true), axisAddress(axis, [target[0], target[1], z], true), side)
}

export class BlockTool extends ToolController {
  readonly tool = 'block' as const

  private blockedPreview: {
    station: ReturnType<typeof useStore.getState>['station']; key: string
    autoWalls: boolean; suspendedCeiling: boolean; cell: [number, number, number]
  } | null = null

  override cancelPreview(): void {
    super.cancelPreview()
    this.blockedPreview = null
  }

  onDown(info: PointerInfo): void {
    this.cancelPreview()
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene || !hit) return
    const st = useStore.getState()
    // 方块: a click is one block, a long press + drag is a rectangle on the
    // pressed plane (the depth you are on, stepped with Q/E). With 生成墙壁
    // on the patch grows an auto-wall ring; off, it is plain blocks.
    // Cut pieces place one course per click or drag a row along their fixed
    // direction. They never generate an auto-wall ring.
    info.preventDefault()
    const mode: 'add' | 'remove' = info.button === 2 ? 'remove' : 'add'
    let anchor = mode === 'add' ? blockTarget(hit,st) : hit.cell
    if (mode === 'add' && (st.halfWall || st.triangles)) {
      // Resolve the absolute direction once for preview and release.
      const shape = cutShapeFor([anchor], [], st)
      this.ctx.drag.current = {
        active: true,
        button: info.button,
        mode,
        anchor,
        z: anchor[2],
        shift: false,
        wall: true,
        single: true,
        shape,
        sx: info.clientX,
        sy: info.clientY,
        downTime: performance.now(),
      }
      this.drawCutGhost([anchor], shape)
      scene.setCursor(anchor, true)
      return
    }
    this.ctx.drag.current = {
      active: true,
      button: info.button,
      mode,
      anchor,
      erasePoint: mode==='remove' ? hit.point : undefined,
      z: anchor[2],
      shift: info.shiftKey,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    const pending = pendingCells([anchor], mode, this.ctx.solids(), st.station)
    if (mode === 'remove') eraseSelection(st.station,pending,anchor,hit.point).preview(scene,anchor)
    else scene.setGhost(pending, mode, undefined, undefined, undefined, st.buildAxis, [anchor])
    this.ctx.showMeasure(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
  }

  onMove(info: PointerInfo): void {
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene || !hit) {
      this.cancelPreview()
      return
    }
    const st = useStore.getState()
    // The tile under the pointer, so Tab (半墙) and R (its side) rebuild the
    // ghost in place instead of waiting for the next move.
    this.ctx.hover.current = { cell: hit.cell, place: hit.place, solid: hit.solid, point: [hit.point[0], hit.point[1]] }
    const d = this.ctx.drag.current
    // Half walls and triangles drag along their panel/ridge axis. Every piece
    // uses the same absolute side, independent of neighbouring cells.
    if ((st.halfWall || st.triangles) && d?.mode !== 'remove') {
      this.cancelPreview()
      const held = d?.active === true && d.wall === true
      const base: [number, number, number] = held ? d.anchor : blockTarget(hit, st)
      const shape = cutShapeFor([base], [], st)
      if (held) d.shape = shape
      // A deliberate drag grows a line along the selected panel/ridge axis.
      const target: [number, number, number] = blockTarget(hit, st)
      const side = shapeDragSide(shape)
      const dragging = held && performance.now() - d.downTime >= LONG_PRESS_MS && isMoved(d, info)
      const cutDrag = dragging && shape !== null && side !== null
      // A run over the drag budget is refused whole: every wedge is drawn red
      // and the release lays none of them, rather than the ghost promising a
      // shorter run than the pointer drew.
      const tooLarge = cutDrag
        && orientedCutCount(d.anchor, target, d.z, side!, st.buildAxis) > this.multiPlace.limit
      const cursor: [number, number, number] = cutDrag ? [target[0], target[1], d.z] : base
      if (tooLarge) {
        this.multiPlace.setNotice(true)
        const key = [...d.anchor, ...target, d.z, side, st.buildAxis, st.stationEpoch].join(':')
        this.multiPlace.deferRefusal(scene, key, () => {
          if (this.ctx.drag.current !== d) return
          const line = orientedCutLine(d.anchor, target, d.z, side!, st.buildAxis)
          this.multiPlace.refuse(this.ctx.scene(), line, cursor)
        })
        scene.setCursor(cursor, false)
        this.ctx.clearMeasure()
        return
      }
      this.multiPlace.setNotice(false)
      const draw = () => {
        const line = cutDrag
          ? orientedCutLine(d.anchor, target, d.z, side!, st.buildAxis)
          : [base]
        const blocked = this.drawCutGhost(line, shape).blockedCells.length > 0
        scene.setCursor(cursor, !blocked)
      }
      if (cutDrag) {
        const key = [...d.anchor, ...target, d.z, side, st.buildAxis, st.stationEpoch].join(':')
        this.multiPlace.deferPreview(scene, key, () => { if (this.ctx.drag.current === d) draw() })
      } else {
        this.cancelPreview()
        draw()
      }
      this.ctx.clearMeasure()
      return
    }
    if (d?.active) {
      d.shift = info.shiftKey
      const target = d.mode === 'add' ? blockTarget(hit,st) : hit.cell
      // Only a deliberate press becomes a rectangle; a quick press stays one
      // block even if the pointer jitters.
      const dragging = performance.now() - d.downTime >= LONG_PRESS_MS && isMoved(d, info)
      if (dragging && d.mode === 'add') {
        // Snap the ring immediately; coalesce the latest full preview within
        // 50 ms even while the pointer keeps crossing new cells.
        const addTarget = target
        const a = axisAddress(st.buildAxis,d.anchor,true), b = axisAddress(st.buildAxis,addTarget,true)
        const tooLarge = this.multiPlace.check(dragCellCount(a,b,info.shiftKey))
        scene.setCursor(addTarget, !tooLarge)
        this.ctx.showMeasure(info.clientX, info.clientY, msg(
          'length_value_m_width_value_m',
          Math.abs(b[0] - a[0]) + 1,
          Math.abs(b[1] - a[1]) + 1,
        ))
        this.scheduleAddDragPreview(d.anchor, addTarget, d.z, info.shiftKey, info.clientX, info.clientY)
        return
      }
      this.cancelPreview()
      const frame = editFrame(st.station.cells,d.anchor,target)
      const preview = dragging ? frame.rectangle(d.z,info.shiftKey) : [d.anchor]
      let valid = true
      if (d.mode === 'remove') {
        const remove = pendingCells(preview, 'remove', this.ctx.solids(), st.station, d.anchor)
        eraseSelection(st.station,remove,d.anchor,d.erasePoint).preview(scene,dragging ? target : d.anchor)
        scene.setCollisionHighlight(null)
      } else {
        // A deliberate 方块 drag with 生成墙壁 on draws a walled surface: the
        // ring the release would raise is previewed with the blocks themselves, and
        // it is judged by the same rule as they are. The raw rectangle goes in, so a
        // cell the release will refuse is drawn red rather than dropped in silence —
        // `checkBlockCells` is what decides, and `addCells` asks it again on release.
        const cells = [...preview]
        if (dragging && st.autoWalls) cells.push(...plannedAutoWalls(this.ctx.solids(), preview, st.station.modules, st.station.storeyHeight, st.station.floors, st.station.levelBase, st.buildAxis, st.station.cells))
        valid = this.showAddGhost(cells).blockedCells.length === 0
        scene.setCursor(dragging ? target : d.anchor, valid)
      }

      // The patch's own footprint, in metres (1 cell = 1 m), pinned to the
      // pointer so the player can size a foundation before releasing.
      const dx = dragging ? frame.dx : 1
      const dy = dragging ? frame.dy : 1
      this.ctx.showMeasure(info.clientX, info.clientY, msg('length_value_m_width_value_m', dx, dy))
      return
    }
    this.cancelPreview()
    const c = blockTarget(hit,st)
    const check = this.showAddGhost([c])
    scene.setCursor(c, check.blockedCells.length === 0)
    this.ctx.showMeasure(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
  }

  /**
   * Preview an add: the cyan shape the accepted cells will take, the refused ones
   * as red boxes, and the pieces standing in the way boxed in red beside them.
   *
   * The verdict is `build/validation.ts`'s, and it is the same one the release asks
   * (`addCells` / `addFloor` / `addWalls` all funnel through `blockReason`) — a block
   * refused by a 闸机, a 楼梯's corridor or a rail bed is shown refused here rather
   * than silently dropped, and the offending piece is named by highlighting it. A
   * cell the station already holds is not a candidate and is left alone.
   *
   * Returns the preview, so the caller can colour its pointer ring with the same
   * verdict: no candidate refused means the cell under the pointer is placeable.
   */
  private showAddGhost(cells: Array<[number, number, number]>): PlacementPreview {
    const scene = this.ctx.scene()
    if (!scene) return newPreview()
    const st = useStore.getState()
    const check = checkBlockCells(st.station, cells, st.buildAxis)
    scene.setGhost(check.acceptedCells, 'add', undefined, undefined, check.blockedCells, st.buildAxis, cells)
    scene.setCollisionHighlight(check.colliderIds.length > 0 ? check.colliderIds : null)
    return check
  }

  private scheduleAddDragPreview(
    anchor: [number, number, number],
    target: [number, number, number],
    z: number,
    shift: boolean,
    clientX: number,
    clientY: number,
  ): void {
    const initial = useStore.getState()
    const key = [
      ...anchor, ...target, z, Number(shift), Number(initial.autoWalls),
      Number(initial.suspendedCeiling), initial.stationEpoch, initial.buildAxis,
    ].join(':')
    const known = this.blockedPreview
    if (known && known.station.cells === initial.station.cells && known.station.modules === initial.station.modules
      && known.autoWalls === initial.autoWalls
      && known.suspendedCeiling === initial.suspendedCeiling) {
      const [x, y, wz] = known.cell
      const included = !initial.buildAxis && !shift && !initial.suspendedCeiling && wz === z && x >= Math.min(anchor[0], target[0]) && x <= Math.max(anchor[0], target[0])
        && y >= Math.min(anchor[1], target[1]) && y <= Math.max(anchor[1], target[1])
      // A remembered witness keeps the ring red immediately, even when the
      // scheduler reuses an unchanged preview or defers its replacement.
      if (known.key === key || included) this.ctx.scene()?.setCursor(target, false)
      else this.blockedPreview = null
    } else this.blockedPreview = null
    const changed = this.multiPlace.schedule(key, () => {
      const st = useStore.getState()
      if (st.tool !== 'block' || st.station.cells !== initial.station.cells || st.station.modules !== initial.station.modules ||
          st.buildAxis !== initial.buildAxis || st.autoWalls !== initial.autoWalls || st.suspendedCeiling !== initial.suspendedCeiling) return
      const scene = this.ctx.scene()
      if (!scene) return
      const footprint = this.addDragFootprint(anchor, target, z, shift, st)
      const a = axisAddress(st.buildAxis,anchor,true), b = axisAddress(st.buildAxis,target,true)
      this.ctx.showMeasure(clientX,clientY,msg('length_value_m_width_value_m',
        Math.abs(b[0]-a[0])+1,Math.abs(b[1]-a[1])+1))
      if (footprint.overLimit) {
        // The whole footprint is refused, so every cell it covers is a red box:
        // the player sees the drag is too large before releasing, not a smaller
        // patch that silently replaced the rectangle they drew.
        this.multiPlace.refuse(scene, [...footprint.cells, ...footprint.autoWalls], target)
        return
      }
      this.multiPlace.setNotice(false)
      const cells = [...footprint.cells, ...footprint.autoWalls]
      const check = checkBlockCells(st.station, cells, st.buildAxis)
      this.blockedPreview = check.blockedCells[0] ? {
        station: st.station, key, autoWalls: st.autoWalls, suspendedCeiling: st.suspendedCeiling,
        cell: check.blockedCells[0],
      } : null
      const shape = footprint.shape
      const ghost = shape ? shape.tiles.map((c):[number,number,number]=>[c.x,c.y,c.z]) : check.acceptedCells
      scene.setGhost(ghost, 'add', undefined, undefined, check.blockedCells, st.buildAxis, cells, shape)
      scene.setCollisionHighlight(check.colliderIds.length > 0 ? check.colliderIds : null)
      scene.setCursor(target, check.blockedCells.length === 0)
    })
    if (changed && dragCellCount(axisAddress(initial.buildAxis,anchor,true), axisAddress(initial.buildAxis,target,true), shift) > this.multiPlace.limit) {
      const scene = this.ctx.scene()
      scene?.setGhost([], 'add')
      scene?.setCollisionHighlight(null)
    }
  }

  /**
   * The floor cells a 方块 drag would lay, plus its generated auto-wall courses.
   * A footprint over the shared drag budget — walls included — is not clipped:
   * `overLimit` refuses it whole, and the caller draws every cell red.
   */
  private addDragFootprint(
    anchor: [number, number, number],
    target: [number, number, number],
    z: number,
    line: boolean,
    st: ReturnType<typeof useStore.getState>,
  ): {
    cells: Array<[number, number, number]>
    autoWalls: Array<[number, number, number]>
    shape?: { tiles: Cell[]; hidden: Set<Cell> }
    overLimit: boolean
  } {
    const a = axisAddress(st.buildAxis,anchor,true), b = axisAddress(st.buildAxis,target,true)
    const count = dragCellCount(a,b,line)
    if (count > this.multiPlace.limit) {
      return { cells: rectCells(a,b,z,line).map(c=>axisAddress(st.buildAxis,c)), autoWalls: [], overLimit: true }
    }
    const cells = rectCells(a,b,z,line).map(c=>axisAddress(st.buildAxis,c))
    if (!st.autoWalls || st.suspendedCeiling) return { cells, autoWalls: [], overLimit: false }
    // At a mixed-grid join the ring can also trim existing columns. Compute
    // a detached candidate and show only its changes, leaving the document intact.
    if ((st.buildAxis || stationPlanIndex(st.station.cells)) &&
        st.station.cells.some(c=>c.z===z && c.tags?.includes('auto-floor') && (c.axis??0)!==st.buildAxis)) {
      const check = checkBlockCells(st.station, cells, st.buildAxis)
      const next = addFloor(st.station, check.acceptedCells, st.buildAxis, cells)
      const { tiles, hidden } = floorPreviewDelta(st.station, next, z)
      const autoWalls = tiles.filter(c=>c.z!==z).map((c):[number,number,number]=>[c.x,c.y,c.z])
      return { cells, autoWalls, shape:{tiles,hidden}, overLimit: cells.length + autoWalls.length > this.multiPlace.limit }
    }
    const autoWalls = plannedAutoWalls(this.ctx.solids(), cells, st.station.modules, st.station.storeyHeight, st.station.floors, st.station.levelBase, st.buildAxis, st.station.cells)
    return { cells, autoWalls, overLimit: cells.length + autoWalls.length > this.multiPlace.limit }
  }

  onUp(info: PointerInfo): void {
    this.cancelPreview()
    // The viewport routes only plain and single-cut drags here; any
    // `wall` run release belongs to the wall tool. The cells tail below is the
    // same code for both — a quick press is one block, a deliberate drag a
    // rectangle (or line with Shift). A 三角 drag is the ridge-locked line its
    // ghost drew, still released here because it lays single courses.
    const d = this.ctx.drag.current
    this.ctx.drag.current = null
    const scene = this.ctx.scene()
    if (!scene || !d?.active) return
    scene.setGhost([], 'add')
    scene.setModulePreview(null)
    scene.setFencePreview(null)
    scene.setCollisionHighlight(null)
    const hit = info.hit
    const rect = performance.now() - d.downTime >= LONG_PRESS_MS && isMoved(d, info)
    const st = useStore.getState()
    const target = hit ? (d.mode === 'add' ? blockTarget(hit,st) : hit.cell) : d.anchor
    if (d.mode === 'add') {
      // A cut-mode click (半墙 / 三角) is tagged courses, not plain blocks: it goes
      // through `addWalls` with the height of one and the shape the press resolved,
      // which is what writes the `half-wall:<side>` / `tri-upper:<side>` tag the
      // mesher draws the piece from. A 三角 drag lays the ridge-locked line its
      // ghost drew — same side on every cell, so the slopes join as one surface.
      // The plain-block path below would lay untagged solids — whole blocks where
      // the ghost showed cut ones — which is the whole difference between the two.
      if ((st.halfWall || st.triangles) && d.single === true && d.wall === true) {
        const shape = d.shape ?? null
        const triangle = shape?.kind === 'triangle' ? { kind: shape.triangle, side: shape.side } : null
        const side = shapeDragSide(shape)
        if (rect && shape && side !== null && orientedCutCount(d.anchor, target, d.z, side, st.buildAxis) > this.multiPlace.limit) {
          this.multiPlace.setNotice(true)
          return
        }
        this.multiPlace.setNotice(false)
        const line =
          rect && shape && side !== null ? orientedCutLine(d.anchor, target, d.z, side, st.buildAxis) : [d.anchor]
        const station = st.station
        const { state: next, changed, blocked } = addWalls(station, line, shapeWallSide(shape), 1, triangle, shape?.kind === 'corner' ? shape.side : null, shapeCenterArg(shape), st.buildAxis)
        if (changed > 0) st.commit(orientAdded(station, next, st.buildAxis, line))
        // The cut piece answers to the same block verdict, so name the same
        // conflict the red ghost boxed rather than a bare `equipment`. A cut cell
        // whose quarters are free is a merge, not a refusal; only overlapping
        // pieces are `occupied`. A full wall or a 三角 is simply already there, and
        // the `changed === 0` branch below says so.
        const label = triangle ? msg('wedge') : (shape?.kind === 'corner' || shape?.kind === 'center-corner') ? msg('half_wall_corner') : msg('half_wall')
        if (blocked > 0 && shape !== null) {
          const check = checkCutCells(station, line, shape, st.buildAxis)
          const reason = [...check.refused.values()][0]
          if (reason === 'occupied') st.setNotice(msg('cannot_place_value_here_a_block_already_exists', label))
          else st.setNotice(previewNotice(station, check))
        } else if (changed === 0) st.setNotice(msg('cannot_place_value_here_a_block_already_exists', label))
      } else {
        // The patch a release lays, with its generated wall courses counted
        // against the same budget. Over the budget it is refused whole, so a
        // rectangle the ghost drew red never turns into a smaller patch.
        const footprint = rect ? this.addDragFootprint(d.anchor, target, d.z, d.shift, st) : null
        if (footprint?.overLimit) {
          this.multiPlace.setNotice(true)
          return
        }
        this.multiPlace.setNotice(false)
        const cells = footprint?.cells ?? [d.anchor]
        // The preview the release must agree with: `pendingCells` has already dropped
        // the cells that are not candidates (solid ground, a rail bed), and
        // `checkBlockCells` names the refused ones so the notice can say why.
        const check = checkBlockCells(st.station, cells, st.buildAxis)
        if (st.suspendedCeiling) {
          const result = addSuspendedCeiling(st.station, cells, st.buildAxis)
          if (result.changed > 0) st.commit(result.state)
          if (result.blocked > 0) st.setNotice(previewNotice(st.station, check))
        } else if (rect && st.autoWalls) {
          // A deliberate 方块 drag with 生成墙壁 on draws a walled floor patch:
          // union it with earlier patches and rebuild the auto wall ring around
          // the new edge. With the toggle off it takes the plain-block path below
          // even for a drag — no tags, no walls.
          //
          // The release lays the cells the ghost drew — `check.acceptedCells`, not the
          // raw rectangle — which is what `addFloor`'s own contract asks for ("the patch
          // lays exactly the accepted cells"). The two differ on the implicit street at
          // z = 0 (`sim/ground.ts`): `checkBlockCells` holds the plane to be floor
          // already and leaves it out of both lists, so a drag on virgin ground previews
          // nothing and must lay nothing. Handing `addFloor` the raw rectangle instead
          // poured 25 explicit blocks and a 4 m wall ring onto ground the file never
          // stores, for a ghost that had shown the player none of it.
          const next = addFloor(st.station, check.acceptedCells, st.buildAxis, cells)
          if (next !== st.station) st.commit(next)
          // The notice names the conflict — the 闸机, the ramp corridor, the rail
          // bed — from the same preview the ghost drew, so the two cannot disagree.
          if (check.blockedCells.length > 0) st.setNotice(previewNotice(st.station, check))
        } else {
          const { cells: next, changed, blocked } = addCells(st.station.cells, cells, st.station.modules, st.buildAxis)
          if (changed > 0) st.commit({ ...st.station, cells: next })
          if (blocked > 0) st.setNotice(previewNotice(st.station, check))
          else if (changed === 0) st.setNotice(msg('cannot_place_a_block_here_a_block_already_exists'))
        }
      }
    } else {
      // A rectangle drawn across void counts for nothing, as before.
      const cells = rect ? editFrame(st.station.cells,d.anchor,target).rectangle(d.z,d.shift) : [d.anchor]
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

  /**
   * Draw the ghost for a cut run: a **半墙** as single half-thick courses, a
   * **三角** as the 45° wedges it tags — one shape on every cell, so a dragged
   * line previews the smooth slope the release will lay (`thinGhost`). The shape
   * is resolved before it gets here (`cutShapeFor` over the pressed cell's own
   * absolute direction), so the ghost that shows the pieces and the release that
   * lays them read one answer.
   */
  private drawCutGhost(bases: Array<[number, number, number]>, shape: CellShape | null): PlacementPreview {
    const scene = this.ctx.scene()
    if (!scene) return newPreview()
    const st = useStore.getState()
    // A cut piece is a course like any other, so it answers to the same rules: the
    // cell a 闸机 holds, a ramp corridor or a rail bed refuses it, and the ghost says
    // so with the red box rather than laying a panel nobody asked for. Unlike a
    // block, a cut may **join** a cut cell whose quarters it leaves free, which is
    // how a 薄墙角 turns a 半墙 it shares a cell with — the preview accepts that cell
    // and draws only the new piece, because the old one is already standing there.
    if (shape === null) return this.showAddGhost(bases)
    const check = checkCutCells(st.station, bases, shape, st.buildAxis)
    scene.setGhost(check.acceptedCells, 'add', undefined, thinGhost(check.acceptedCells, shape, st.station.cells), check.blockedCells, st.buildAxis, bases)
    scene.setCollisionHighlight(check.colliderIds.length > 0 ? check.colliderIds : null)
    return check
  }

  /**
   * Rebuild the 方块 tool's hover ghost from the last tile it was over: the patch or
   * the single cut piece (半墙 / 三角), and for a cut piece the shape **R** has stepped
   * to. Shared by the pointer move and the Tab / R effect, because a ghost is only
   * redrawn when its key changes — nothing else would rebuild it under a still
   * pointer (`placementPreviewKey`, `scene.setGhost`).
   */
  override refreshHover(): void {
    const scene = this.ctx.scene()
    const h = this.ctx.hover.current
    if (!scene || !h) return
    const st = useStore.getState()
    if (st.tool !== 'block') return
    const base: [number, number, number] = h.point && st.buildAxis
      ? axisTile(st.buildAxis,h.point[0],h.point[1],(h.solid?h.place:h.cell)[2]) : h.solid ? h.place : h.cell
    let check: PlacementPreview
    if (st.halfWall || st.triangles) {
      const shape = cutShapeFor([base], [], st)
      // A press still held keeps its anchor: **R** stepped mid-drag has to move the
      // shape the release will lay, not only the one the ghost under the pointer
      // shows, or the two would disagree at the release.
      const d = this.ctx.drag.current
      if (d?.active === true && d.wall === true && d.single === true) d.shape = shape
      const held = d?.active === true && d.wall === true && d.single === true
      const side = shapeDragSide(shape)
      const line = held && shape && side !== null && performance.now() - d.downTime >= LONG_PRESS_MS
        ? orientedCutLine(d.anchor, base, d.z, side, st.buildAxis) : [held ? d.anchor : base]
      if (line.length > this.multiPlace.limit) {
        this.multiPlace.setNotice(true)
        this.multiPlace.refuse(scene, line, base)
        return
      }
      check = this.drawCutGhost(line, shape)
    } else {
      check = this.showAddGhost([base])
    }
    // The pointer ring is the same verdict as the ghost: a refused cell is red here
    // too, and a cell the station already holds is not a refusal (nothing to do).
    scene.setCursor(base, check.blockedCells.length === 0)
    // The patch's own size badge belongs to the block brush; it comes back on the
    // next pointer move if that is the mode the player is in.
    this.ctx.clearMeasure()
  }
}
