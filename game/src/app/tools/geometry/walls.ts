// Wall snapping follows surrounding geometry; cut tiles use absolute directions.

import { halfWallRunSide, wallDirRot, wallSnap, type WallDir } from '../../../build/model.ts'
import type { Cell, CellShape, CenterWallAxis, HalfWallAlign, TriangleKind, WallSide } from '../../../sim/types.ts'
import { packKey, shapeCutMask, shapeFromCutMask, wallCutMask } from '../../../sim/types.ts'

/**
 * Where the 墙 tool stands its next column for a pick, and which wall face it
 * takes there. The tool snaps by cell rather than by sub-cell geometry, so this
 * decides *where* the block goes and *which* edge it presents.
 */
export function wallSnapAt(
  hit: { cell: [number, number, number]; place: [number, number, number]; solid: boolean; point: readonly number[] },
  cells: readonly Cell[],
  cycle: number,
): { base: [number, number, number]; rot: number; dirs: WallDir[] } {
  const anchor = hit.solid ? hit.place : hit.cell
  const snap = wallSnap(cells, anchor, [hit.point[0], hit.point[1]], cycle)
  return { base: [snap.x, snap.y, snap.z], rot: wallDirRot(snap.dir), dirs: snap.dirs }
}

/**
 * The **半墙** side a run of wall columns takes: what **R** has stepped to, given
 * the faces the anchor's own geometry offers (`halfWallRunSide`). Null while the 墙
 * tool is laying full-block walls, which have no thickness to choose.
 *
 * This is the **墙** tool's reading, where `halfWall` is that tool's own mode. The
 * 方块 tool asks its own question — one piece, and a 三角 mode is not a 半墙 — through
 * `cutShapeFor` below.
 */
export function halfWallSideFor(line: Array<[number, number, number]>, open: readonly WallDir[], st: { halfWall: boolean; wallSnapCycle: number }): WallDir | null {
  return st.halfWall ? halfWallRunSide(line, open, st.wallSnapCycle) : null
}

/** What the 方块 tool's cut modes hold: which piece a click lays, and its shape. */
export interface CutMode {
  halfWall: boolean
  halfCorner?: boolean
  halfWallAlign?: HalfWallAlign
  triangles: boolean
  triKind: TriangleKind
  wallSnapCycle: number
}

/**
 * The shape a **方块** click lays in a cut mode, or null when the tool is laying
 * whole blocks. One answer for the whole tool — the press, the drag, the rebuilt
 * hover ghost and the release all read it — so the piece that lands is the piece
 * the ghost drew.
 *
 * All cut pieces use absolute clockwise sides A=N, B=E, C=S, D=W.
 * Neighbours and pointer position never change the selected direction.
 */
export function cutShapeFor(_line: Array<[number, number, number]>, _open: readonly WallDir[], st: CutMode): CellShape | null {
  const side = (['n', 'e', 's', 'w'] as const)[((st.wallSnapCycle % 4) + 4) % 4]
  if (st.halfWall) {
    if (st.halfWallAlign === 'center') {
      return st.halfCorner ? { kind: 'center-corner' } : { kind: 'center-half', axis: side === 'e' || side === 'w' ? 'y' : 'x' }
    }
    return { kind: st.halfCorner ? 'corner' : 'half', side }
  }
  if (st.triangles) return { kind: 'triangle', triangle: st.triKind, side }
  return null
}

const cutMaskCache = new WeakMap<readonly Cell[], Map<number, number>>()

function cutMasksOf(cells: readonly Cell[]): Map<number, number> {
  let map = cutMaskCache.get(cells)
  if (!map) {
    map = new Map<number, number>()
    for (const c of cells) {
      if (c.fill !== 'solid') continue
      const m = wallCutMask(c)
      if (m !== 0) map.set(packKey(c.x, c.y, c.z), m)
    }
    cutMaskCache.set(cells, map)
  }
  return map
}

/**
 * The pending cells as the ghost's mesher wants them: a **半墙** is meshed half a
 * block thick and a **三角** as the wedge it tags, so the preview shows the piece
 * the release will lay and not a whole block. When a **半墙** partially overlaps an
 * existing cut cell (e.g. meeting a perpendicular thin wall as a 3-quarter corner),
 * the ghost narrows to the free quarter(s) being added so it does not Z-fight with
 * the wall already standing there. Undefined for a full wall, which the mesher
 * already draws as a block.
 */
export function thinGhost(
  cells: Array<[number, number, number]>,
  shape: CellShape | null,
  existing?: readonly Cell[],
): Map<number, CellShape> | undefined {
  if (shape === null) return undefined
  const mask = shapeCutMask(shape)
  const masks = existing && mask !== 0 && cells.length > 0 ? cutMasksOf(existing) : undefined
  const out = new Map<number, CellShape>()
  for (const [x, y, z] of cells) {
    const k = packKey(x, y, z)
    const existingMask = masks?.get(k) ?? 0
    const added = existingMask !== 0 && mask !== 0 ? mask & ~existingMask : mask
    const delta = added !== 0 && added !== mask ? shapeFromCutMask(added) : null
    out.set(k, delta ?? shape)
  }
  return out
}

/** The wall side a shape keeps, or null when it is not a 半墙. */
export function shapeWallSide(shape: CellShape | null): WallSide | null {
  return shape?.kind === 'half' ? shape.side : null
}

/** The centered wall argument for `addWalls`, or null for edge/full shapes. */
export function shapeCenterArg(shape: CellShape | null): CenterWallAxis | 'corner' | null {
  if (shape?.kind === 'center-half') return shape.axis
  if (shape?.kind === 'center-corner') return 'corner'
  return null
}

/** The ridge/run side used for axis-locked single-course cut drags. */
export function shapeDragSide(shape: CellShape | null): WallSide | null {
  if (!shape || shape.kind === 'cuts') return null
  if (shape.kind === 'center-half') return shape.axis === 'x' ? 'n' : 'e'
  if (shape.kind === 'center-corner') return null
  return shape.side
}
