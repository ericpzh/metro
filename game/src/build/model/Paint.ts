// Build model: paint — face finishes, the 材质 brush and its floods (§4.3).

import { MAX_PAINT_CELLS } from '../../sim/constants.ts';
import { doorHeightOf } from '../../sim/doors.ts';
import { DEFAULT_FINISH, finishOf } from '../../sim/finishes.ts';
import { glassModuleSpec, glassStandsOnFloor } from '../../sim/glassPanels.ts';
import { GROUND_Z, PAINTED_GROUND, withGround } from '../../sim/ground.ts';
import { blockIndex } from '../../sim/blockIndex.ts';
import { boundaryFace, contactFaceCovered, shapeContains } from '../../sim/contactFinishes.ts';
import { floorBand } from '../../sim/floors.ts';
import { effectiveModuleAlign } from '../../sim/moduleAlign.ts';
import { stationRampSlopeCuts, type SlopeCut } from '../../sim/openings.ts';
import { rotateLocal } from '../../sim/track.ts';
import { blockReason } from '../validation.ts';
import {
  isTriangleShape,
  packKey,
  shapeInnerFaceInset,
  triangleSlopeFace,
  wallShapeBounds,
  type Cell,
  type CellShape,
  type Face,
  type FinishId,
  type Module,
  type TriSide,
} from '../../sim/types.ts';
import { cellKey, cloneCell } from './Cells.ts';
import type { StationState } from './State.ts';
import { thinWallSideMap } from './Walls.ts';

/** The neighbour a face looks out on. */
const FACE_STEP: Record<Face, [number, number, number]> = {
  top: [0, 0, 1],
  bottom: [0, 0, -1],
  n: [0, 1, 0],
  s: [0, -1, 0],
  e: [1, 0, 0],
  w: [-1, 0, 0],
};

/** The four in-plane neighbours of a face (used by the surface fill). */
const FACE_PLANE: Record<Face, Array<[number, number, number]>> = {
  top: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]],
  bottom: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]],
  e: [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  w: [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  n: [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]],
  s: [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]],
};

/**
 * True when a solid cell presents `face` to a paint brush: the face is on the
 * block's surface, with nothing standing across it. The viewport's `faceTargets`
 * and `fillSurface`'s flood both ask this, so the brush offers a face the flood
 * will accept and the two cannot disagree about what is paintable.
 *
 * A **半墙** is the case the cell boundary alone gets wrong. Its panel is half a
 * block thick, so the face looking across the cell's own clear half is a surface
 * *inside* this cell — a solid neighbour behind it does not cover it. Without that
 * exception a player could see the side of a 半墙 and not be able to paint it.
 *
 * A **三角** is the other, and for the same reason: its slope is a face of the
 * *piece*, drawn whether or not the cell it leans to is solid (`pushWedge`). A wedge
 * with a block in the cell above it — an ordinary ramp under a slab — therefore shows
 * a diagonal the boundary rule reports as covered, and the brush used to refuse the
 * one surface of the piece the player was pointing at. The slot is
 * `triangleSlopeFace` (`sim/types.ts`): the one the mesher draws the slope in and the
 * one the pointer reads off its 45° normal, so offering it here is the whole of "the
 * diagonal is paintable". The base square, the hugged face and the two ends are
 * ordinary cell faces and keep the boundary rule below.
 */
export function facePresent(
  solid: ReadonlySet<string>,
  thin: ReadonlyMap<string, CellShape>,
  x: number,
  y: number,
  z: number,
  face: Face,
  occupied: (x: number, y: number, z: number) => boolean = (nx, ny, nz) => solid.has(cellKey(nx, ny, nz)),
  slope?: ReadonlyMap<number, SlopeCut>,
): boolean {
  const k = cellKey(x, y, z);
  if (!solid.has(k)) return false;
  const shape = thin.get(k);
  if (shapeInnerFaceInset(shape, face) > 0) return true;
  if (isTriangleShape(shape) && triangleSlopeFace(shape.triangle, shape.side) === face) return true;
  if (isTriangleShape(shape) && shape.triangle === 'plan' && boundaryFace(shape, face).length === 0) return false;
  const step = FACE_STEP[face];
  const nx = x + step[0];
  const ny = y + step[1];
  const nz = z + step[2];
  const neighbourKey = cellKey(nx, ny, nz);
  if (!occupied(nx, ny, nz)) return true;

  // Cut neighbours — and solid blocks shaved down by a stair or escalator's
  // derived slope cut — can cover only part of this face. Keep the exposed part
  // paintable, using the same geometric contact rule as finish cleanup.
  const neighbour = thin.get(neighbourKey);
  const cut = slope && step[2] === 0 &&
    Number.isInteger(nx) && nx >= -4095 && nx <= 4094 &&
    Number.isInteger(ny) && ny >= -4095 && ny <= 4094 &&
    Number.isInteger(nz) && nz >= -4095 && nz <= 4094
    ? slope.get(packKey(nx, ny, nz))
    : undefined;
  const patches = cut
    ? (cut.patches ?? [{ axis: cut.axis, lo: cut.lo, hi: cut.hi, ...(cut.base !== undefined ? { base: cut.base } : {}), x0: 0, x1: 1, y0: 0, y1: 1 }])
    : undefined;
  if (neighbour === undefined && patches === undefined) return false;
  return !contactFaceCovered(shape ?? null, neighbour ?? null, face, patches);
}

/* ---------------------------------------------------------- surfaces (§4.3) */

/** The finish override on one face, or undefined for the family default. */
export function faceOverride(cells: Cell[], x: number, y: number, z: number, face: Face): FinishId | undefined {
  return cells.find((c) => c.x === x && c.y === y && c.z === z)?.finish?.[face];
}

/** Paint one exposed face. Returns the same state when nothing changed. */
export function paintFace(state: StationState, x: number, y: number, z: number, face: Face, finish: FinishId): StationState {
  const i = state.cells.findIndex((c) => c.x === x && c.y === y && c.z === z);
  // A `void` record is the street's absence, not a surface: a hole takes no
  // finish, and painting one wrote ink onto a cell nothing draws — which the
  // block that later fills the hole back (`addCells`) then dropped on the floor
  // with the record it replaced.
  if (i >= 0 && state.cells[i].fill !== 'solid') return state;
  // Use the same materialisation and opening rules as a rectangle stroke.
  if (i < 0) {
    if (z !== GROUND_Z) return state;
    return paintFaces(state, [[x, y, z]], face, finish);
  }
  const cur = state.cells[i];
  if (cur.finish?.[face] === finish) return state;
  const cells = state.cells.slice();
  cells[i] = { ...cur, finish: { ...cur.finish, [face]: finish } };
  return { ...state, cells };
}

/** Erase a face back to its family default. */
export function eraseFace(state: StationState, x: number, y: number, z: number, face: Face): StationState {
  const i = state.cells.findIndex((c) => c.x === x && c.y === y && c.z === z);
  if (i < 0 || state.cells[i].fill !== 'solid') return state;
  const cur = state.cells[i];
  if (!cur.finish?.[face]) return state;
  const finish = { ...cur.finish };
  delete finish[face];
  const next = cloneCell(cur);
  if (finish && Object.keys(finish).length > 0) next.finish = finish;
  else delete next.finish;
  const cells = state.cells.slice();
  cells[i] = next;
  return { ...state, cells };
}

/**
 * Paint one face across many cells at once — the `N`/`M` drag rectangle (§9.5).
 * Untargeted cells, openings and cells already wearing the finish stay as they are.
 */
export function paintFaces(state: StationState, cells: Array<[number, number, number]>, face: Face, finish: FinishId): StationState {
  const keys = new Set(cells.map(([x, y, z]) => cellKey(x, y, z)));
  if (keys.size === 0) return state;
  const missing = new Set(keys);
  let changed = false;
  const next = state.cells.map((c) => {
    const key = cellKey(c.x, c.y, c.z);
    missing.delete(key);
    // A hole is not a surface (`paintFace`): only a block takes a finish.
    if (c.fill !== 'solid' || !keys.has(key) || c.finish?.[face] === finish) return c;
    changed = true;
    return { ...c, finish: { ...c.finish, [face]: finish } };
  });
  // The underside already exists beneath street fixtures. Materialising it
  // records a finish without introducing new volume or changing its outside zone.
  const level = blockIndex(state.cells, state.modules);
  for (const [x, y, z] of cells) {
    const k = cellKey(x, y, z);
    if (!missing.delete(k) || !level.ground(x, y, z)) continue;
    if (face !== 'bottom' && !blockReason(state.cells, state.modules, x, y, z, level).ok) continue;
    changed = true;
    next.push({
      x, y, z, fill: 'solid', finish: { [face]: finish },
      ...(face === 'bottom' ? { zone: 'outside', tags: [PAINTED_GROUND] } : {}),
    });
  }
  return changed ? { ...state, cells: next } : state;
}

/** Erase one face across many cells at once, back to the family default. */
export function eraseFaces(state: StationState, cells: Array<[number, number, number]>, face: Face): StationState {
  const keys = new Set(cells.map(([x, y, z]) => cellKey(x, y, z)));
  if (keys.size === 0) return state;
  let changed = false;
  const next = state.cells.map((c) => {
    if (c.fill !== 'solid' || !keys.has(cellKey(c.x, c.y, c.z)) || !c.finish?.[face]) return c;
    changed = true;
    const finish = { ...c.finish };
    delete finish[face];
    if (Object.keys(finish).length === 0) {
      const copy = cloneCell(c);
      delete copy.finish;
      return copy;
    }
    return { ...c, finish };
  });
  return changed ? { ...state, cells: next } : state;
}

/**
 * Paint — or clear — a **stair's walking surface** (§4.3, 材质): its treads, the
 * risers under them and the half-landing platform, which `render/models.ts` draws
 * from one material (`stairSurface`).
 *
 * Without this a stair can only wear the top finish of the floor it climbs from,
 * so there is no way to say "this staircase is granite" — or to keep a stair
 * tiled after the floor around it changes. `finish` is the finish the brush
 * holds, or `null` to hand the surface back to the floor beneath it. Only the
 * named piece is touched, and the same state comes back when nothing changed, so
 * a no-op brush is never an undo step.
 */
export function paintStairSurface(state: StationState, id: string, finish: FinishId | null): StationState {
  let changed = false;
  const modules = state.modules.map((m): typeof m => {
    if (m.type !== 'stair' || m.id !== id) return m;
    if ((m.cfg.finish ?? null) === finish) return m;
    changed = true;
    const cfg = { ...m.cfg };
    if (finish === null) delete cfg.finish;
    else cfg.finish = finish;
    return { ...m, cfg };
  });
  return changed ? { ...state, modules } : state;
}

/** Paint the visible body of a pillar; its steel collars keep their own finish. */
export function paintPillarSurface(state: StationState, id: string, finish: FinishId | null): StationState {
  let changed = false;
  const modules = state.modules.map((m): typeof m => {
    if (m.type !== 'pillar' || m.id !== id) return m;
    if ((m.cfg.finish ?? null) === finish) return m;
    changed = true;
    const cfg = { ...m.cfg };
    if (finish === null) delete cfg.finish;
    else cfg.finish = finish;
    return { ...m, cfg };
  });
  return changed ? { ...state, modules } : state;
}

/**
 * Flood-fill the connected exposed region of a face's plane with a finish
 * (§4.3, the 整面 brush). The region stops at unexposed faces and at the
 * plane's edge, not at a change of current finish — you are painting a floor.
 *
 * A **半墙**'s inner face counts as exposed even when the cell across it is solid:
 * the panel is half a block thick, so that surface looks into its own cell's clear
 * half and nothing can stand across it. Flooding from one column of a run
 * therefore paints the whole run, which is the surface the player sees.
 *
 * A **三角**'s slope is the same kind of exception (`facePresent`): it is a face of
 * the piece, so a flood over it carries on into the horizontal faces wearing the same
 * slot (`triangleSlopeFace`) beside it — the diagonal and the floor or ceiling it
 * leans to are one surface to the brush, which is the only reading the palette has of
 * "the same face".
 *
 * The region is bounded by the connected surface. A fixed cell budget would
 * cut off a depth-first walk in an order the player cannot see: a large
 * floor could lose cells beside the one that was clicked while the rest painted.
 */
export interface SurfaceRegionResult {
  cells: Array<[number, number, number]>;
  overLimit: boolean;
}

/** Progressive batch sizes emitted by background hover preview searches. */
export const PROGRESSIVE_PAINT_BATCH_SIZES = [10, 50, 100, 200, 500, 1000] as const;

export function progressivePaintBatchSize(batchIndex: number): number {
  if (batchIndex < 0) return PROGRESSIVE_PAINT_BATCH_SIZES[0];
  return batchIndex < PROGRESSIVE_PAINT_BATCH_SIZES.length
    ? PROGRESSIVE_PAINT_BATCH_SIZES[batchIndex]
    : PROGRESSIVE_PAINT_BATCH_SIZES[PROGRESSIVE_PAINT_BATCH_SIZES.length - 1];
}

/**
 * Whether a solid occluder cell at `(px, py, pz)` blocks that local point,
 * accounting for cut shapes and stair/escalator slope cuts that shave the cell
 * down from above.
 */
function occluderContains(
  shape: CellShape | null,
  patches: readonly { axis: 'x' | 'y'; lo: number; hi: number; base?: number; x0: number; x1: number; y0: number; y1: number }[] | undefined,
  px: number,
  py: number,
  pz: number,
): boolean {
  if (!shapeContains(shape, [px, py, pz])) return false;
  if (patches) {
    const eps = 1e-8;
    for (const p of patches) {
      if (px < p.x0 - eps || px > p.x1 + eps || py < p.y0 - eps || py > p.y1 + eps) continue;
      let h = p.lo + (p.hi - p.lo) * (p.axis === 'x' ? px : py);
      if (p.base !== undefined) h = Math.max(p.base, h);
      if (pz > h + eps || (pz === 0 && h <= eps)) return false;
    }
  }
  return true;
}

function slopePatchesFor(
  slope: ReadonlyMap<number, SlopeCut> | undefined,
  px: number,
  py: number,
  pz: number,
): readonly { axis: 'x' | 'y'; lo: number; hi: number; base?: number; x0: number; x1: number; y0: number; y1: number }[] | undefined {
  if (!slope || !Number.isInteger(px) || px < -4095 || px > 4094 ||
      !Number.isInteger(py) || py < -4095 || py > 4094 ||
      !Number.isInteger(pz) || pz < -4095 || pz > 4094) return undefined;
  const cut = slope.get(packKey(px, py, pz));
  if (!cut) return undefined;
  return cut.patches ?? [{ axis: cut.axis, lo: cut.lo, hi: cut.hi, ...(cut.base !== undefined ? { base: cut.base } : {}), x0: 0, x1: 1, y0: 0, y1: 1 }];
}

/**
 * True when the exposed faces of adjacent cells `(cx, cy, cz)` and
 * `(cx + dx, cy + dy, cz + dz)` actually meet along their shared cell edge.
 * Prevents horizontal and vertical surface floods from crossing perpendicular
 * thin walls, corners, compound cuts, or 45° tri-plan partitions that leave
 * part of a cell exposed while sealing the edge between the two sides.
 */
function sharedFaceEdgeOpen(
  thin: ReadonlyMap<string, CellShape>,
  occupied: (x: number, y: number, z: number) => boolean,
  slope: ReadonlyMap<number, SlopeCut> | undefined,
  face: Face,
  step: readonly [number, number, number],
  vertical: boolean,
  anchorPlan: TriSide | null,
  faceInset: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number,
): boolean {
  if (anchorPlan) return true;
  const shapeA = thin.get(cellKey(cx, cy, cz)) ?? null;
  const shapeB = thin.get(cellKey(cx + dx, cy + dy, cz + dz)) ?? null;
  const [sx, sy, sz] = step;
  if (faceInset > 0) {
    const planeX = sx > 0 ? 1 - faceInset : faceInset;
    const planeY = sy > 0 ? 1 - faceInset : faceInset;
    for (const t of [0.125, 0.375, 0.625, 0.875]) {
      const solidX = sx !== 0 ? planeX - 0.125 * sx : dx !== 0 ? (dx > 0 ? 1 : 0) : t;
      const solidY = sy !== 0 ? planeY - 0.125 * sy : dy !== 0 ? (dy > 0 ? 1 : 0) : t;
      const solidZ = dz !== 0 ? (dz > 0 ? 1 : 0) : t;
      const openX = sx !== 0 ? planeX + 0.125 * sx : solidX;
      const openY = sy !== 0 ? planeY + 0.125 * sy : solidY;
      const openA = shapeContains(shapeA, [solidX, solidY, solidZ]) && !shapeContains(shapeA, [openX, openY, solidZ]);
      if (!openA) continue;
      const openB = shapeContains(shapeB, [solidX - dx, solidY - dy, solidZ - dz])
        && !shapeContains(shapeB, [openX - dx, openY - dy, solidZ - dz]);
      if (openB) return true;
    }
    return false;
  }
  const slopeA = shapeA?.kind === 'triangle' && triangleSlopeFace(shapeA.triangle, shapeA.side) === face;
  const slopeB = shapeB?.kind === 'triangle' && triangleSlopeFace(shapeB.triangle, shapeB.side) === face;
  const occA = !slopeA && occupied(cx + sx, cy + sy, cz + sz);
  const occB = !slopeB && occupied(cx + dx + sx, cy + dy + sy, cz + dz + sz);
  if (!shapeA && !shapeB && !occA && !occB) return true;
  const shapeOccA = occA ? (thin.get(cellKey(cx + sx, cy + sy, cz + sz)) ?? null) : null;
  const shapeOccB = occB ? (thin.get(cellKey(cx + dx + sx, cy + dy + sy, cz + dz + sz)) ?? null) : null;
  const patchesOccA = vertical && occA ? slopePatchesFor(slope, cx + sx, cy + sy, cz + sz) : undefined;
  const patchesOccB = vertical && occB ? slopePatchesFor(slope, cx + dx + sx, cy + dy + sy, cz + dz + sz) : undefined;
  const samples = vertical && dz === 0 && (patchesOccA || patchesOccB) ? [0.125, 0.375, 0.625, 0.875, 0.999] : [0.125, 0.375, 0.625, 0.875];
  for (const t of samples) {
    const ax = sx !== 0 ? (sx > 0 ? 1 : 0) : dx !== 0 ? (dx > 0 ? 1 : 0) : t;
    const ay = sy !== 0 ? (sy > 0 ? 1 : 0) : dy !== 0 ? (dy > 0 ? 1 : 0) : t;
    const az = sz !== 0 ? (sz > 0 ? 1 : 0) : dz !== 0 ? (dz > 0 ? 1 : 0) : t;
    const openA = (slopeA || shapeContains(shapeA, [ax, ay, az]))
      && !(occA && occluderContains(shapeOccA, patchesOccA, ax - sx, ay - sy, az - sz));
    if (!openA) continue;
    const bx = ax - dx;
    const by = ay - dy;
    const bz = az - dz;
    const openB = (slopeB || shapeContains(shapeB, [bx, by, bz]))
      && !(occB && occluderContains(shapeOccB, patchesOccB, bx - sx, by - sy, bz - sz));
    if (openB) return true;
  }
  return false;
}

// Bit flags per cell for module partitions (curtain walls, doors, thick pillars):
// 1 = splits X (center Y-running), 2 = splits Y (center X-running),
// 4 = blocks W edge (x=0), 8 = blocks E edge (x=1), 16 = blocks S edge (y=0), 32 = blocks N edge (y=1).
const PART_SPLIT_X = 1;
const PART_SPLIT_Y = 2;
const PART_EDGE_W = 4;
const PART_EDGE_E = 8;
const PART_EDGE_S = 16;
const PART_EDGE_N = 32;

function buildPartitionMap(modules: readonly Module[]): Map<string, number> | undefined {
  let map: Map<string, number> | undefined;
  const add = (x: number, y: number, z: number, flag: number): void => {
    map ??= new Map();
    const k = cellKey(x, y, z);
    map.set(k, (map.get(k) ?? 0) | flag);
  };
  for (const m of modules) {
    if (m.type === 'pillar' && m.cfg?.size === 'thick') {
      const h = Math.max(1, Math.round(m.cfg.height ?? 4));
      for (let dz = 1; dz <= h; dz++) add(m.x, m.y, m.z + dz, PART_SPLIT_X | PART_SPLIT_Y);
      continue;
    }
    const isDoor = m.type === 'door';
    const isCurtain = m.type === 'glass' && glassStandsOnFloor(glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight));
    if (!isDoor && !isCurtain) continue;
    const h = isDoor ? doorHeightOf(m.cfg?.height) : glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight).h;
    const w = Math.max(1, Math.round(m.w || 1));
    const rot = ((m.rot ?? 0) % 4 + 4) % 4;
    const align = effectiveModuleAlign(m);
    let flag = 0;
    if (align === 'center') {
      flag = (rot === 1 || rot === 3) ? PART_SPLIT_X : PART_SPLIT_Y;
    } else {
      const [ex, ey] = rotateLocal(rot, 0, align === 'edge' ? -1 : 1);
      flag = ex < 0 ? PART_EDGE_W : ex > 0 ? PART_EDGE_E : ey < 0 ? PART_EDGE_S : PART_EDGE_N;
    }
    for (let i = 0; i < w; i++) {
      const [rx, ry] = rotateLocal(rot, i, 0);
      for (let dz = 1; dz <= h; dz++) add(m.x + rx, m.y + ry, m.z + dz, flag);
    }
  }
  return map;
}

function partitionBlocksEdge(
  partitions: ReadonlyMap<string, number> | undefined,
  step: readonly [number, number, number],
  cx: number, cy: number, cz: number,
  dx: number, dy: number, dz: number,
): boolean {
  if (!partitions || dz !== 0) return false;
  const [sx, sy, sz] = step;
  const flagsA = partitions.get(cellKey(cx + sx, cy + sy, cz + sz)) ?? 0;
  const flagsB = partitions.get(cellKey(cx + dx + sx, cy + dy + sy, cz + dz + sz)) ?? 0;
  if (dx > 0) return (flagsA & PART_EDGE_E) !== 0 || (flagsB & PART_EDGE_W) !== 0;
  if (dx < 0) return (flagsA & PART_EDGE_W) !== 0 || (flagsB & PART_EDGE_E) !== 0;
  if (dy > 0) return (flagsA & PART_EDGE_N) !== 0 || (flagsB & PART_EDGE_S) !== 0;
  if (dy < 0) return (flagsA & PART_EDGE_S) !== 0 || (flagsB & PART_EDGE_N) !== 0;
  return false;
}

function cellFaceSplit(
  shapeA: CellShape | null,
  shapeOcc: CellShape | null,
  occSolid: boolean,
  patchesOcc: readonly { axis: 'x' | 'y'; lo: number; hi: number; base?: number; x0: number; x1: number; y0: number; y1: number }[] | undefined,
  partFlags: number,
  face: Face,
): 'x' | 'y' | null {
  // 1. Module partitions (centered curtain walls, centered doors, thick pillars)
  if (partFlags !== 0) {
    if ((face === 'n' || face === 's') && (partFlags & PART_SPLIT_X) !== 0) return 'x';
    if ((face === 'e' || face === 'w') && (partFlags & PART_SPLIT_Y) !== 0) return 'y';
    if (face === 'top' || face === 'bottom') {
      if ((partFlags & PART_SPLIT_X) !== 0 && (partFlags & PART_SPLIT_Y) === 0) return 'x';
      if ((partFlags & PART_SPLIT_Y) !== 0 && (partFlags & PART_SPLIT_X) === 0) return 'y';
    }
  }
  if (!occSolid || !shapeOcc) return null;
  if (patchesOcc && patchesOcc.length > 0) return null;
  if (shapeOcc.kind === 'triangle' || shapeOcc.kind === 'cuts') return null;
  const ob = wallShapeBounds(shapeOcc);
  if (!ob) return null;
  const fb = wallShapeBounds(shapeA) ?? { x0: 0, x1: 1, y0: 0, y1: 1 };
  const eps = 1e-6;
  if (face === 'n' || face === 's') {
    const touches = face === 'n' ? ob.y0 <= eps : ob.y1 >= 1 - eps;
    return touches && ob.x0 > fb.x0 + eps && ob.x1 < fb.x1 - eps ? 'x' : null;
  }
  if (face === 'e' || face === 'w') {
    const touches = face === 'e' ? ob.x0 <= eps : ob.x1 >= 1 - eps;
    return touches && ob.y0 > fb.y0 + eps && ob.y1 < fb.y1 - eps ? 'y' : null;
  }
  // top or bottom: split if occluder spans full Y of face and sits strictly inside X, or vice versa
  if (ob.y0 <= fb.y0 + eps && ob.y1 >= fb.y1 - eps && ob.x0 > fb.x0 + eps && ob.x1 < fb.x1 - eps) return 'x';
  if (ob.x0 <= fb.x0 + eps && ob.x1 >= fb.x1 - eps && ob.y0 > fb.y0 + eps && ob.y1 < fb.y1 - eps) return 'y';
  return null;
}

const sideBit = (side: -1 | 0 | 1): number => (side < 0 ? 1 : side > 0 ? 2 : 3);

export function surfaceRegion(
  state: StationState,
  x: number,
  y: number,
  z: number,
  face: Face,
  maxCells = MAX_PAINT_CELLS,
): SurfaceRegionResult {
  const index = blockIndex(state.cells, state.modules);
  let solid = index.solid;
  if (z === GROUND_Z && face === 'bottom') {
    // Include the same generated pavement the editor meshes. A floor below is
    // irrelevant to whether this ceiling is present or connected.
    const effective = withGround(state.cells, state.modules);
    solid = new Set(solid);
    for (let i = state.cells.length; i < effective.length; i++) {
      const c = effective[i];
      solid.add(cellKey(c.x, c.y, c.z));
    }
  }
  const thin = thinWallSideMap(state.cells, state.modules);
  const step = FACE_STEP[face];
  const vertical = step[2] === 0;
  const planSlopeSide = (shape: CellShape | undefined): TriSide | null =>
    shape?.kind === 'triangle' && shape.triangle === 'plan' && triangleSlopeFace('plan', shape.side) === face
      ? shape.side
      : null;
  const anchorPlan = vertical ? planSlopeSide(thin.get(cellKey(x, y, z))) : null;
  const slope = vertical || face === 'top' ? stationRampSlopeCuts(state.modules) : undefined;
  const anchorBand = vertical ? floorBand(z, state.floors, state.levelBase, state.storeyHeight) : 0;
  const inPackRange = (n: number): boolean => Number.isInteger(n) && n >= -4095 && n <= 4094;
  const isStairCut = (px: number, py: number, pz: number): boolean =>
    face === 'top' && !!slope && inPackRange(px) && inPackRange(py) && inPackRange(pz) && slope.get(packKey(px, py, pz))?.noFill === true;
  // Generated street outside the flood still occludes other faces. Treating it
  // as air lets a wall flood bridge a buried row at z=0.
  const ceilings = new Set<string>();
  const ceilingLevels = new Map<string, number[]>();
  if (vertical) for (const c of state.cells) {
    if (c.fill !== 'solid' || !c.tags?.includes('suspended-ceiling')) continue;
    ceilings.add(cellKey(c.x, c.y, c.z));
    // Index the wall column facing this ceiling. Its ceiling course may be
    // painted, but the flood cannot travel to the other side of that course.
    const column = cellKey(c.x - step[0], c.y - step[1], 0);
    const levels = ceilingLevels.get(column) ?? [];
    levels.push(c.z);
    ceilingLevels.set(column, levels);
  }
  const occupied = (px: number, py: number, pz: number): boolean =>
    (!ceilings.has(cellKey(px, py, pz)) && solid.has(cellKey(px, py, pz))) || index.ground(px, py, pz);
  const exposed = (px: number, py: number, pz: number): boolean => {
    if (vertical && floorBand(pz, state.floors, state.levelBase, state.storeyHeight) !== anchorBand) return false;
    if (vertical && planSlopeSide(thin.get(cellKey(px, py, pz))) !== anchorPlan) return false;
    if (isStairCut(px, py, pz)) return false;
    const levels = ceilingLevels.get(cellKey(px, py, 0));
    if (levels?.some(level => z <= level ? pz > level : pz <= level)) return false;
    return facePresent(solid, thin, px, py, pz, face, occupied, slope);
  };
  const inset = (px: number, py: number, pz: number): number =>
    shapeInnerFaceInset(thin.get(cellKey(px, py, pz)), face);
  if (!exposed(x, y, z)) return { cells: [], overLimit: false };
  const limit = maxCells > 0 ? maxCells : MAX_PAINT_CELLS;
  const anchorKey = cellKey(x, y, z);
  const seen = new Set<string>([anchorKey]);
  const seenMask = new Map<string, number>([[anchorKey, 3]]);
  const result: Array<[number, number, number]> = [[x, y, z]];
  const queue: Array<[number, number, number, -1 | 0 | 1]> = [[x, y, z, 0]];
  let head = 0;
  const plane: Array<[number, number, number]> = anchorPlan
    ? anchorPlan === 'n' || anchorPlan === 's'
      ? [[1, 1, 0], [-1, -1, 0], [0, 0, 1], [0, 0, -1]]
      : [[1, -1, 0], [-1, 1, 0], [0, 0, 1], [0, 0, -1]]
    : FACE_PLANE[face];
  const partitions = buildPartitionMap(state.modules);
  const cellSplit = (px: number, py: number, pz: number, curInset: number): 'x' | 'y' | null => {
    if (curInset > 0 || anchorPlan) return null;
    const ox = px + step[0], oy = py + step[1], oz = pz + step[2];
    const occSolid = occupied(ox, oy, oz);
    const shapeOcc = occSolid ? (thin.get(cellKey(ox, oy, oz)) ?? null) : null;
    const patchesOcc = vertical && occSolid ? slopePatchesFor(slope, ox, oy, oz) : undefined;
    const partFlags = partitions?.get(cellKey(ox, oy, oz)) ?? 0;
    return cellFaceSplit(thin.get(cellKey(px, py, pz)) ?? null, shapeOcc, occSolid, patchesOcc, partFlags, face);
  };
  while (head < queue.length) {
    const [cx, cy, cz, curSide] = queue[head++];
    const curInset = inset(cx, cy, cz);
    const splitA = cellSplit(cx, cy, cz, curInset);
    for (const [dx, dy, dz] of plane) {
      if (splitA !== null && curSide !== 0) {
        const move = splitA === 'x' ? dx : dy;
        if (move !== 0 && move !== curSide) continue;
      }
      const nx = cx + dx;
      const ny = cy + dy;
      const nz = cz + dz;
      const k = cellKey(nx, ny, nz);
      if (!exposed(nx, ny, nz) || curInset !== inset(nx, ny, nz) ||
        (curInset === 0 && partitionBlocksEdge(partitions, step, cx, cy, cz, dx, dy, dz)) ||
        !sharedFaceEdgeOpen(thin, occupied, slope, face, step, vertical, anchorPlan, curInset, cx, cy, cz, dx, dy, dz)) continue;
      const splitB = cellSplit(nx, ny, nz, curInset);
      let nextSide: -1 | 0 | 1 = 0;
      if (splitB !== null) {
        const move = splitB === 'x' ? dx : dy;
        if (move > 0) nextSide = -1;
        else if (move < 0) nextSide = 1;
        else if (splitA === splitB) nextSide = curSide;
      }
      const bit = sideBit(nextSide);
      const prevMask = seenMask.get(k) ?? 0;
      if ((prevMask & bit) === bit) continue;
      seenMask.set(k, prevMask | bit);
      queue.push([nx, ny, nz, nextSide]);
      if (!seen.has(k)) {
        seen.add(k);
        result.push([nx, ny, nz]);
        if (seen.size > limit) return { cells: result, overLimit: true };
      }
    }
  }
  return { cells: result, overLimit: false };
}

/**
 * Progressive BFS variant of `surfaceRegion` for background hover previews.
 * The caller displays `[x, y, z]` immediately; this walk emits newly discovered
 * cells radiating outward in batches of `PROGRESSIVE_PAINT_BATCH_SIZES`
 * (10, 50, 100, 200, 500, 1000, ...).
 */
export function surfaceRegionProgressive(
  state: StationState,
  x: number,
  y: number,
  z: number,
  face: Face,
  onBatch: (cells: Array<[number, number, number]>) => void,
  isCancelled?: () => boolean,
  maxCells = MAX_PAINT_CELLS,
): { overLimit: boolean; anchorExposed: boolean } {
  const index = blockIndex(state.cells, state.modules);
  let solid = index.solid;
  if (z === GROUND_Z && face === 'bottom') {
    const effective = withGround(state.cells, state.modules);
    solid = new Set(solid);
    for (let i = state.cells.length; i < effective.length; i++) {
      const c = effective[i];
      solid.add(cellKey(c.x, c.y, c.z));
    }
  }
  const thin = thinWallSideMap(state.cells, state.modules);
  const step = FACE_STEP[face];
  const vertical = step[2] === 0;
  const planSlopeSide = (shape: CellShape | undefined): TriSide | null =>
    shape?.kind === 'triangle' && shape.triangle === 'plan' && triangleSlopeFace('plan', shape.side) === face
      ? shape.side
      : null;
  const anchorPlan = vertical ? planSlopeSide(thin.get(cellKey(x, y, z))) : null;
  const slope = vertical || face === 'top' ? stationRampSlopeCuts(state.modules) : undefined;
  const anchorBand = vertical ? floorBand(z, state.floors, state.levelBase, state.storeyHeight) : 0;
  const inPackRange = (n: number): boolean => Number.isInteger(n) && n >= -4095 && n <= 4094;
  const isStairCut = (px: number, py: number, pz: number): boolean =>
    face === 'top' && !!slope && inPackRange(px) && inPackRange(py) && inPackRange(pz) && slope.get(packKey(px, py, pz))?.noFill === true;
  const ceilings = new Set<string>();
  const ceilingLevels = new Map<string, number[]>();
  if (vertical) for (const c of state.cells) {
    if (c.fill !== 'solid' || !c.tags?.includes('suspended-ceiling')) continue;
    ceilings.add(cellKey(c.x, c.y, c.z));
    const column = cellKey(c.x - step[0], c.y - step[1], 0);
    const levels = ceilingLevels.get(column) ?? [];
    levels.push(c.z);
    ceilingLevels.set(column, levels);
  }
  const occupied = (px: number, py: number, pz: number): boolean =>
    (!ceilings.has(cellKey(px, py, pz)) && solid.has(cellKey(px, py, pz))) || index.ground(px, py, pz);
  const exposed = (px: number, py: number, pz: number): boolean => {
    if (vertical && floorBand(pz, state.floors, state.levelBase, state.storeyHeight) !== anchorBand) return false;
    if (vertical && planSlopeSide(thin.get(cellKey(px, py, pz))) !== anchorPlan) return false;
    if (isStairCut(px, py, pz)) return false;
    const levels = ceilingLevels.get(cellKey(px, py, 0));
    if (levels?.some(level => z <= level ? pz > level : pz <= level)) return false;
    return facePresent(solid, thin, px, py, pz, face, occupied, slope);
  };
  const inset = (px: number, py: number, pz: number): number =>
    shapeInnerFaceInset(thin.get(cellKey(px, py, pz)), face);
  if (!exposed(x, y, z)) return { overLimit: false, anchorExposed: false };
  const limit = maxCells > 0 ? maxCells : MAX_PAINT_CELLS;
  const anchorKey = cellKey(x, y, z);
  const seen = new Set<string>([anchorKey]);
  const seenMask = new Map<string, number>([[anchorKey, 3]]);
  const queue: Array<[number, number, number, -1 | 0 | 1]> = [[x, y, z, 0]];
  let head = 0;
  const plane: Array<[number, number, number]> = anchorPlan
    ? anchorPlan === 'n' || anchorPlan === 's'
      ? [[1, 1, 0], [-1, -1, 0], [0, 0, 1], [0, 0, -1]]
      : [[1, -1, 0], [-1, 1, 0], [0, 0, 1], [0, 0, -1]]
    : FACE_PLANE[face];
  const partitions = buildPartitionMap(state.modules);
  const cellSplit = (px: number, py: number, pz: number, curInset: number): 'x' | 'y' | null => {
    if (curInset > 0 || anchorPlan) return null;
    const ox = px + step[0], oy = py + step[1], oz = pz + step[2];
    const occSolid = occupied(ox, oy, oz);
    const shapeOcc = occSolid ? (thin.get(cellKey(ox, oy, oz)) ?? null) : null;
    const patchesOcc = vertical && occSolid ? slopePatchesFor(slope, ox, oy, oz) : undefined;
    const partFlags = partitions?.get(cellKey(ox, oy, oz)) ?? 0;
    return cellFaceSplit(thin.get(cellKey(px, py, pz)) ?? null, shapeOcc, occSolid, patchesOcc, partFlags, face);
  };
  let batchIndex = 0;
  let targetBatchSize = progressivePaintBatchSize(batchIndex);
  let batch: Array<[number, number, number]> = [];
  while (head < queue.length) {
    if ((head & 63) === 0 && isCancelled?.()) return { overLimit: false, anchorExposed: true };
    const [cx, cy, cz, curSide] = queue[head++];
    const curInset = inset(cx, cy, cz);
    const splitA = cellSplit(cx, cy, cz, curInset);
    for (const [dx, dy, dz] of plane) {
      if (splitA !== null && curSide !== 0) {
        const move = splitA === 'x' ? dx : dy;
        if (move !== 0 && move !== curSide) continue;
      }
      const nx = cx + dx;
      const ny = cy + dy;
      const nz = cz + dz;
      const k = cellKey(nx, ny, nz);
      if (!exposed(nx, ny, nz) || curInset !== inset(nx, ny, nz) ||
        (curInset === 0 && partitionBlocksEdge(partitions, step, cx, cy, cz, dx, dy, dz)) ||
        !sharedFaceEdgeOpen(thin, occupied, slope, face, step, vertical, anchorPlan, curInset, cx, cy, cz, dx, dy, dz)) continue;
      const splitB = cellSplit(nx, ny, nz, curInset);
      let nextSide: -1 | 0 | 1 = 0;
      if (splitB !== null) {
        const move = splitB === 'x' ? dx : dy;
        if (move > 0) nextSide = -1;
        else if (move < 0) nextSide = 1;
        else if (splitA === splitB) nextSide = curSide;
      }
      const bit = sideBit(nextSide);
      const prevMask = seenMask.get(k) ?? 0;
      if ((prevMask & bit) === bit) continue;
      seenMask.set(k, prevMask | bit);
      queue.push([nx, ny, nz, nextSide]);
      if (!seen.has(k)) {
        seen.add(k);
        const cell: [number, number, number] = [nx, ny, nz];
        batch.push(cell);
        if (seen.size > limit) {
          if (batch.length > 0 && !isCancelled?.()) onBatch(batch);
          return { overLimit: true, anchorExposed: true };
        }
        if (batch.length >= targetBatchSize) {
          if (isCancelled?.()) return { overLimit: false, anchorExposed: true };
          onBatch(batch);
          batchIndex++;
          targetBatchSize = progressivePaintBatchSize(batchIndex);
          batch = [];
        }
      }
    }
  }
  if (batch.length > 0 && !isCancelled?.()) onBatch(batch);
  return { overLimit: false, anchorExposed: true };
}

export function fillSurface(
  state: StationState,
  x: number,
  y: number,
  z: number,
  face: Face,
  finish: FinishId,
  maxCells = MAX_PAINT_CELLS,
): StationState {
  const { cells, overLimit } = surfaceRegion(state, x, y, z, face, maxCells);
  return !overLimit && cells.length > 0 ? paintFaces(state, cells, face, finish) : state;
}

/** One exposed face of a detected rectangular volume (`整块`). */
export interface VolumeFaceTarget {
  cell: [number, number, number];
  face: Face;
}

/** Caps on rectangular volume detection (`整块`) so huge floor slabs are refused cleanly. */
const MAX_VOLUME_FOOTPRINT = 256;
const MAX_VOLUME_HEIGHT = 64;

/**
 * Detect whether `(x, y, z)` belongs to an unambiguous rectangular cuboid volume
 * (`整块`) — e.g. a freestanding `1×1×4` pillar, an `a×b×4` wall between floor
 * and ceiling, or an `a×b×2` trunk resting on a floor — and return all of its
 * exposed exterior faces.
 *
 * Returns an empty array (refusal) whenever the cell cannot be unambiguously
 * assigned to a rectangular full-block cuboid (L/T/U walls, hollow perimeters,
 * doorway/stepped walls, floors with structures on them, cut shapes, suspended
 * ceilings, or virtual ground).
 */
export function volumeFaces(
  state: StationState,
  x: number,
  y: number,
  z: number,
  maxCells = MAX_PAINT_CELLS,
): VolumeFaceTarget[] {
  const index = blockIndex(state.cells, state.modules);
  const solid = index.solid;
  const thin = thinWallSideMap(state.cells, state.modules);
  const ceilings = new Set<string>();
  for (const c of state.cells) {
    if (c.fill === 'solid' && c.tags?.includes('suspended-ceiling')) {
      ceilings.add(cellKey(c.x, c.y, c.z));
    }
  }
  const isVolumeCell = (px: number, py: number, pz: number): boolean => {
    const k = cellKey(px, py, pz);
    return solid.has(k) && !ceilings.has(k) && !thin.has(k);
  };
  const isAnySolid = (px: number, py: number, pz: number): boolean => {
    const k = cellKey(px, py, pz);
    return (!ceilings.has(k) && solid.has(k)) || index.ground(px, py, pz);
  };

  if (!isVolumeCell(x, y, z)) return [];

  // 1. Horizontal 4-connected component at z through all non-ceiling solids.
  const seen = new Set<string>([cellKey(x, y, z)]);
  const queue: Array<[number, number]> = [[x, y]];
  let x0 = x;
  let x1 = x;
  let y0 = y;
  let y1 = y;
  while (queue.length > 0) {
    const [cx, cy] = queue.pop() as [number, number];
    if (cx < x0) x0 = cx;
    if (cx > x1) x1 = cx;
    if (cy < y0) y0 = cy;
    if (cy > y1) y1 = cy;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      const nk = cellKey(nx, ny, z);
      if (seen.has(nk) || !isAnySolid(nx, ny, z)) continue;
      if (!isVolumeCell(nx, ny, z)) return [];
      seen.add(nk);
      if (seen.size > MAX_VOLUME_FOOTPRINT) return [];
      queue.push([nx, ny]);
    }
  }
  const area = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (seen.size !== area) return [];

  // 2. Greedily extrude downward and upward while adjacent layers share the
  //    exact same rectangular footprint with a clear lateral perimeter. Stop at
  //    any layer that differs (air, wider slab, or smaller stepped block above/below).
  const layerMatches = (pz: number): boolean => {
    for (let px = x0; px <= x1; px++) {
      for (let py = y0; py <= y1; py++) {
        if (!isVolumeCell(px, py, pz)) return false;
      }
    }
    for (let px = x0; px <= x1; px++) {
      if (isAnySolid(px, y0 - 1, pz) || isAnySolid(px, y1 + 1, pz)) return false;
    }
    for (let py = y0; py <= y1; py++) {
      if (isAnySolid(x0 - 1, py, pz) || isAnySolid(x1 + 1, py, pz)) return false;
    }
    return true;
  };

  let z0 = z;
  while (layerMatches(z0 - 1)) {
    z0--;
    if (z - z0 + 1 > MAX_VOLUME_HEIGHT) return [];
  }

  let z1 = z;
  while (layerMatches(z1 + 1)) {
    z1++;
    if (z1 - z0 + 1 > MAX_VOLUME_HEIGHT) return [];
  }

  const limit = maxCells > 0 ? maxCells : MAX_PAINT_CELLS;
  if (area * (z1 - z0 + 1) > limit) return [];

  // 3. Collect all exposed exterior faces of the cuboid [x0..x1] × [y0..y1] × [z0..z1].
  const out: VolumeFaceTarget[] = [];
  for (let pz = z0; pz <= z1; pz++) {
    for (let py = y0; py <= y1; py++) {
      out.push({ cell: [x0, py, pz], face: 'w' });
      out.push({ cell: [x1, py, pz], face: 'e' });
    }
    for (let px = x0; px <= x1; px++) {
      out.push({ cell: [px, y0, pz], face: 's' });
      out.push({ cell: [px, y1, pz], face: 'n' });
    }
  }
  for (let px = x0; px <= x1; px++) {
    for (let py = y0; py <= y1; py++) {
      if (!isAnySolid(px, py, z0 - 1)) out.push({ cell: [px, py, z0], face: 'bottom' });
      if (!isAnySolid(px, py, z1 + 1)) out.push({ cell: [px, py, z1], face: 'top' });
    }
  }
  return out;
}

/**
 * Progressive variant of `volumeFaces` for background hover previews.
 * Detects the rectangular cuboid and emits exterior face targets (excluding the
 * already-displayed anchor cell/face) layer-by-layer outward from `z` in batches
 * of `PROGRESSIVE_PAINT_BATCH_SIZES` (10, 50, 100, 200, 500, 1000, ...).
 */
export function volumeFacesProgressive(
  state: StationState,
  x: number,
  y: number,
  z: number,
  anchorFace: Face,
  onBatch: (targets: VolumeFaceTarget[]) => void,
  isCancelled?: () => boolean,
  maxCells = MAX_PAINT_CELLS,
): { valid: boolean } {
  const index = blockIndex(state.cells, state.modules);
  const solid = index.solid;
  const thin = thinWallSideMap(state.cells, state.modules);
  const ceilings = new Set<string>();
  for (const c of state.cells) {
    if (c.fill === 'solid' && c.tags?.includes('suspended-ceiling')) {
      ceilings.add(cellKey(c.x, c.y, c.z));
    }
  }
  const isVolumeCell = (px: number, py: number, pz: number): boolean => {
    const k = cellKey(px, py, pz);
    return solid.has(k) && !ceilings.has(k) && !thin.has(k);
  };
  const isAnySolid = (px: number, py: number, pz: number): boolean => {
    const k = cellKey(px, py, pz);
    return (!ceilings.has(k) && solid.has(k)) || index.ground(px, py, pz);
  };

  if (!isVolumeCell(x, y, z)) return { valid: false };

  const seen = new Set<string>([cellKey(x, y, z)]);
  const queue: Array<[number, number]> = [[x, y]];
  let head = 0;
  let x0 = x;
  let x1 = x;
  let y0 = y;
  let y1 = y;
  while (head < queue.length) {
    if ((head & 63) === 0 && isCancelled?.()) return { valid: false };
    const [cx, cy] = queue[head++];
    if (cx < x0) x0 = cx;
    if (cx > x1) x1 = cx;
    if (cy < y0) y0 = cy;
    if (cy > y1) y1 = cy;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      const nk = cellKey(nx, ny, z);
      if (seen.has(nk) || !isAnySolid(nx, ny, z)) continue;
      if (!isVolumeCell(nx, ny, z)) return { valid: false };
      seen.add(nk);
      if (seen.size > MAX_VOLUME_FOOTPRINT) return { valid: false };
      queue.push([nx, ny]);
    }
  }
  const area = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (seen.size !== area) return { valid: false };

  const layerMatches = (pz: number): boolean => {
    for (let px = x0; px <= x1; px++) {
      for (let py = y0; py <= y1; py++) {
        if (!isVolumeCell(px, py, pz)) return false;
      }
    }
    for (let px = x0; px <= x1; px++) {
      if (isAnySolid(px, y0 - 1, pz) || isAnySolid(px, y1 + 1, pz)) return false;
    }
    for (let py = y0; py <= y1; py++) {
      if (isAnySolid(x0 - 1, py, pz) || isAnySolid(x1 + 1, py, pz)) return false;
    }
    return true;
  };

  let z0 = z;
  while (layerMatches(z0 - 1)) {
    if (isCancelled?.()) return { valid: false };
    z0--;
    if (z - z0 + 1 > MAX_VOLUME_HEIGHT) return { valid: false };
  }

  let z1 = z;
  while (layerMatches(z1 + 1)) {
    if (isCancelled?.()) return { valid: false };
    z1++;
    if (z1 - z0 + 1 > MAX_VOLUME_HEIGHT) return { valid: false };
  }

  const limit = maxCells > 0 ? maxCells : MAX_PAINT_CELLS;
  if (area * (z1 - z0 + 1) > limit) return { valid: false };

  let batchIndex = 0;
  let targetBatchSize = progressivePaintBatchSize(batchIndex);
  let batch: VolumeFaceTarget[] = [];
  let aborted = false;

  const emit = (cx: number, cy: number, cz: number, face: Face): void => {
    if (aborted) return;
    if (cx === x && cy === y && cz === z && face === anchorFace) return;
    batch.push({ cell: [cx, cy, cz], face });
    if (batch.length >= targetBatchSize) {
      if (isCancelled?.()) {
        aborted = true;
        return;
      }
      onBatch(batch);
      batchIndex++;
      targetBatchSize = progressivePaintBatchSize(batchIndex);
      batch = [];
    }
  };

  const emitLayer = (pz: number): void => {
    for (let py = y0; py <= y1 && !aborted; py++) {
      emit(x0, py, pz, 'w');
      emit(x1, py, pz, 'e');
    }
    for (let px = x0; px <= x1 && !aborted; px++) {
      emit(px, y0, pz, 's');
      emit(px, y1, pz, 'n');
    }
    if (pz === z0 && !aborted) {
      for (let px = x0; px <= x1 && !aborted; px++) {
        for (let py = y0; py <= y1 && !aborted; py++) {
          if (!isAnySolid(px, py, z0 - 1)) emit(px, py, z0, 'bottom');
        }
      }
    }
    if (pz === z1 && !aborted) {
      for (let px = x0; px <= x1 && !aborted; px++) {
        for (let py = y0; py <= y1 && !aborted; py++) {
          if (!isAnySolid(px, py, z1 + 1)) emit(px, py, z1, 'top');
        }
      }
    }
  };

  emitLayer(z);
  for (let offset = 1; !aborted; offset++) {
    let any = false;
    if (z + offset <= z1) {
      any = true;
      emitLayer(z + offset);
    }
    if (z - offset >= z0) {
      any = true;
      emitLayer(z - offset);
    }
    if (!any) break;
  }
  if (!aborted && batch.length > 0 && !isCancelled?.()) onBatch(batch);
  return { valid: !aborted };
}

/**
 * Paint every exposed face of the rectangular cuboid volume (`整块`) containing
 * `(x, y, z)`. Refuses (returns the same state) when `(x, y, z)` does not belong
 * to an unambiguous rectangular cuboid.
 */
export function fillVolume(
  state: StationState,
  x: number,
  y: number,
  z: number,
  finish: FinishId,
  maxCells = MAX_PAINT_CELLS,
): StationState {
  const targets = volumeFaces(state, x, y, z, maxCells);
  if (targets.length === 0) return state;
  const byCell = new Map<string, Face[]>();
  for (const { cell: [cx, cy, cz], face } of targets) {
    const k = cellKey(cx, cy, cz);
    const list = byCell.get(k);
    if (list) list.push(face);
    else byCell.set(k, [face]);
  }
  let changed = false;
  const next = state.cells.map((c) => {
    if (c.fill !== 'solid') return c;
    const faces = byCell.get(cellKey(c.x, c.y, c.z));
    if (!faces) return c;
    let finishMap = c.finish;
    for (const face of faces) {
      if (finishMap?.[face] === finish) continue;
      if (finishMap === c.finish) finishMap = { ...c.finish };
      finishMap![face] = finish;
      changed = true;
    }
    return finishMap === c.finish ? c : { ...c, finish: finishMap };
  });
  return changed ? { ...state, cells: next } : state;
}

/** The finish a face currently wears — used by the eyedropper. */
export function faceFinish(cells: Cell[], x: number, y: number, z: number, face: Face): FinishId {
  const c = cells.find((cc) => cc.x === x && cc.y === y && cc.z === z);
  return c ? finishOf(c, face) : DEFAULT_FINISH[face];
}
