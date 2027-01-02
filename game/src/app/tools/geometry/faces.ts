// Face-plane cell math for the paint tool, moved verbatim from app/Viewport.tsx.
// A paint drag lives on the pressed face's plane — only the two in-plane axes
// change — and only cells that actually present that face are targets.

import { faceAxis } from '../../../render/pickCell.ts'
import { facePresent } from '../../../build/model.ts'
import type { PlanIndex } from '../../../sim/blockPlans.ts'
import type { GroundFaceField } from '../../../sim/groundFaces.ts'
import type { SlopeCut } from '../../../sim/openings.ts'
import type { CellShape, Face } from '../../../sim/types.ts'

/** Which `Face` each axis names, facing negative then positive. */
const FACE_OF_AXIS: Record<'x' | 'y' | 'z', [Face, Face]> = {
  x: ['w', 'e'],
  y: ['s', 'n'],
  z: ['bottom', 'top'],
}

/**
 * The face a picked normal belongs to; rounded corners snap to the dominant axis.
 * The rule itself is `faceAxis` (`render/pickCell.ts`), shared with the pick, so
 * the face this brush paints and the cell a block lands in cannot disagree.
 */
export function dominantFace(n: [number, number, number]): Face {
  const { axis, positive } = faceAxis(n)
  return FACE_OF_AXIS[axis][positive ? 1 : 0]
}

/** Outward normal of each face: the paint plane's axis and the quad orientation. */
export const FACE_NORMAL: Record<Face, [number, number, number]> = {
  top: [0, 0, 1],
  bottom: [0, 0, -1],
  n: [0, 1, 0],
  s: [0, -1, 0],
  e: [1, 0, 0],
  w: [-1, 0, 0],
}

/** In-plane dimensions `[length, width]` in metres for a paint drag between `a` and `b`. */
export function planeDimensions(
  a: [number, number, number],
  b: [number, number, number],
  face: Face,
): [number, number] {
  const [nx, , nz] = FACE_NORMAL[face]
  if (nz !== 0) return [Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1]
  if (nx !== 0) return [Math.abs(a[1] - b[1]) + 1, Math.abs(a[2] - b[2]) + 1]
  return [Math.abs(a[0] - b[0]) + 1, Math.abs(a[2] - b[2]) + 1]
}

/** Number of cells `planeCells(a, b, face)` would enumerate, computed in O(1). */
export function planeCellCount(a: [number, number, number], b: [number, number, number], face: Face): number {
  const [nx, , nz] = FACE_NORMAL[face]
  if (nz !== 0) return (Math.abs(a[0] - b[0]) + 1) * (Math.abs(a[1] - b[1]) + 1)
  if (nx !== 0) return (Math.abs(a[1] - b[1]) + 1) * (Math.abs(a[2] - b[2]) + 1)
  return (Math.abs(a[0] - b[0]) + 1) * (Math.abs(a[2] - b[2]) + 1)
}

/**
 * The cells a paint drag covers: the rectangle between the pressed cell and the
 * pointer, on the pressed face's plane. Only the two in-plane axes change; the
 * plane's own coordinate is pinned to the anchor.
 */
export function planeCells(a: [number, number, number], b: [number, number, number], face: Face): Array<[number, number, number]> {
  const [nx, , nz] = FACE_NORMAL[face]
  const out: Array<[number, number, number]> = []
  if (nz !== 0) {
    for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++)
      for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) out.push([x, y, a[2]])
  } else if (nx !== 0) {
    for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++)
      for (let z = Math.min(a[2], b[2]); z <= Math.max(a[2], b[2]); z++) out.push([a[0], y, z])
  } else {
    for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++)
      for (let z = Math.min(a[2], b[2]); z <= Math.max(a[2], b[2]); z++) out.push([x, a[1], z])
  }
  return out
}

/**
 * The cells of a rectangle that actually present the face: the same rule the 整面
 * flood fills by (`facePresent`), so a dragged rectangle and an `M` click offer one
 * surface. It is also what knows a 半墙's panel is half a block thick and that its
 * inner face sits inside its own cell rather than on the cell's boundary.
 */
export function faceTargets(
  cells: Array<[number, number, number]>,
  face: Face,
  solid: Set<string>,
  thin: Map<string, CellShape> = new Map(),
  slope?: ReadonlyMap<number, SlopeCut>,
  planIndex?: PlanIndex,
  groundFaceField?: GroundFaceField | null,
): Array<[number, number, number]> {
  return cells.filter(([x, y, z]) => facePresent(solid, thin, x, y, z, face, undefined, slope, planIndex, groundFaceField))
}
