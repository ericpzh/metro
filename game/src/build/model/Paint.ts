// Build model: paint — face finishes, the 材质 brush and its floods (§4.3).

import { MAX_PAINT_CELLS } from '../../sim/constants.ts';
import { doorHeightOf } from '../../sim/doors.ts';
import { DEFAULT_FINISH, finishOf } from '../../sim/finishes.ts';
import { glassModuleSpec, glassStandsOnFloor } from '../../sim/glassPanels.ts';
import { GROUND_Z, PAINTED_GROUND, withGround } from '../../sim/ground.ts';
import { blockIndex } from '../../sim/blockIndex.ts';
import { axisAddress, axisDegrees, axisTile, shapeFootprints } from '../../sim/blockAxis.ts';
import {
  absolutePolygon,
  pointInPolygon,
  polygonBounds,
  stationPlanIndex,
  subtractPolygons,
  uncoveredEdgeIntervals,
  type PlanIndex,
  type PlanPolygon,
} from '../../sim/blockPlans.ts';
import {
  buildGroundFaceField,
  groundFaceFinishMap,
  groundFaceKey,
  groundFaceNeighborCoord,
  groundFaceTargetKey,
  groundFaceTileAtWorld,
  resolveGroundFaceFinish,
  type GroundFaceField,
  type GroundFaceLayer,
  type GroundFaceTile,
} from '../../sim/groundFaces.ts';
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
  type GroundFaceFinish,
  type GroundFaceTarget,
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
const UNIT_PLAN_QUAD = [0, 0, 1, 0, 1, 1, 0, 1] as const;

function localPlanSide(plan: readonly number[], nx: number, ny: number): 'e' | 'w' | 'n' | 's' {
  const rawUx = plan[2] - plan[0], rawUy = plan[3] - plan[1];
  const uLen = Math.hypot(rawUx, rawUy) || 1;
  const ux = rawUx / uLen, uy = rawUy / uLen;
  const lnx = nx * ux + ny * uy;
  const lny = -nx * uy + ny * ux;
  if (Math.abs(lnx) >= Math.abs(lny)) return lnx >= 0 ? 'e' : 'w';
  return lny >= 0 ? 'n' : 's';
}

function cellPolysForPaint(
  planIdx: PlanIndex | undefined,
  thin: ReadonlyMap<string, CellShape>,
  px: number,
  py: number,
  pz: number,
): { plan: readonly number[]; polys: PlanPolygon[]; cell?: Cell } {
  const pk = packKey(px, py, pz);
  const cell = planIdx?.planByKey.get(pk);
  const basePlan = cell?.plan ?? UNIT_PLAN_QUAD;
  if (cell?.patches) {
    return {
      plan: basePlan,
      polys: cell.patches.filter(p => p.length >= 6).map(p => absolutePolygon(cell, p)),
      cell,
    };
  }
  const shape = thin.get(cellKey(px, py, pz)) ?? null;
  if (shape && !(shape.kind === 'triangle' && shape.triangle !== 'plan')) {
    return {
      plan: basePlan,
      polys: shapeFootprints(basePlan, shape).map(p => absolutePolygon({ x: px, y: py }, p)),
      cell,
    };
  }
  return {
    plan: basePlan,
    polys: [absolutePolygon({ x: px, y: py }, basePlan)],
    cell,
  };
}

function gatherPlanOccluders(
  planIdx: PlanIndex,
  thin: ReadonlyMap<string, CellShape>,
  occupied: (x: number, y: number, z: number) => boolean,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  nz: number,
  mode: 'side' | 'top' | 'bottom',
  exclude0Key?: number,
): PlanPolygon[] {
  const out: PlanPolygon[] = [];
  for (const e of planIdx.entriesInBox(x0, y0, x1, y1, nz)) {
    if (!occupied(e.cell.x, e.cell.y, nz)) continue;
    const s = thin.get(cellKey(e.cell.x, e.cell.y, nz));
    if (s?.kind === 'triangle' && s.triangle !== 'plan') {
      if (mode === 'side') continue;
      if (mode === 'top' && s.triangle !== 'upper') continue;
      if (mode === 'bottom' && s.triangle !== 'lower') continue;
    }
    const polys = thin.has(cellKey(e.cell.x, e.cell.y, nz))
      ? cellPolysForPaint(planIdx, thin, e.cell.x, e.cell.y, nz).polys
      : e.polys;
    for (const poly of polys) out.push(poly);
  }
  const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05);
  const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05);
  for (let bx = bx0; bx <= bx1; bx++) {
    for (let by = by0; by <= by1; by++) {
      const bk = packKey(bx, by, nz);
      if (mode === 'side' && bk === exclude0Key) continue;
      if (planIdx.planByKey.has(bk)) continue;
      if (!occupied(bx, by, nz)) continue;
      const s = thin.get(cellKey(bx, by, nz));
      if (s?.kind === 'triangle' && s.triangle !== 'plan') {
        if (mode === 'side') continue;
        if (mode === 'top' && s.triangle !== 'upper') continue;
        if (mode === 'bottom' && s.triangle !== 'lower') continue;
      }
      for (const poly of cellPolysForPaint(undefined, thin, bx, by, nz).polys) out.push(poly);
    }
  }
  return out;
}

function planFaceExposed(
  planIdx: PlanIndex | undefined,
  thin: ReadonlyMap<string, CellShape>,
  occupied: (x: number, y: number, z: number) => boolean,
  x: number,
  y: number,
  z: number,
  face: Face,
  gfLayer?: GroundFaceLayer | null,
): boolean {
  const { plan, polys, cell } = cellPolysForPaint(planIdx, thin, x, y, z);
  if (polys.length === 0) return false;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) {
    const [px0, py0, px1, py1] = polygonBounds(poly);
    if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1;
    if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
  }
  if (face === 'top' || face === 'bottom') {
    const nz = z + (face === 'top' ? 1 : -1);
    const occ: PlanPolygon[] = planIdx
      ? gatherPlanOccluders(planIdx, thin, occupied, x0, y0, x1, y1, nz, face)
      : gatherPlainOccluders(thin, occupied, x0, y0, x1, y1, nz, face);
    if (gfLayer && z === GROUND_Z && !cell) {
      for (const tile of gfLayer.tilesInBox(x0, y0, x1, y1)) {
        for (const poly of tile.polys) occ.push(poly);
      }
    }
    return occ.length > 0 ? subtractPolygons(polys, occ).length > 0 : true;
  }
  if (!planIdx) return false;
  const occ = gatherPlanOccluders(planIdx, thin, occupied, x0, y0, x1, y1, z, 'side', cell ? undefined : packKey(x, y, z));
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      if (localPlanSide(plan, dy / len, -dx / len) !== face) continue;
      if (uncoveredEdgeIntervals(ax, ay, bx, by, occ).length > 0) return true;
    }
  }
  return false;
}

function gatherPlainOccluders(
  thin: ReadonlyMap<string, CellShape>,
  occupied: (x: number, y: number, z: number) => boolean,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  nz: number,
  mode: 'top' | 'bottom',
): PlanPolygon[] {
  const out: PlanPolygon[] = [];
  const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05);
  const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05);
  for (let bx = bx0; bx <= bx1; bx++) {
    for (let by = by0; by <= by1; by++) {
      if (!occupied(bx, by, nz)) continue;
      const s = thin.get(cellKey(bx, by, nz));
      if (s?.kind === 'triangle' && s.triangle !== 'plan') {
        if (mode === 'top' && s.triangle !== 'upper') continue;
        if (mode === 'bottom' && s.triangle !== 'lower') continue;
      }
      for (const poly of cellPolysForPaint(undefined, thin, bx, by, nz).polys) out.push(poly);
    }
  }
  return out;
}

function exposedGroundFacePolys(
  planIdx: PlanIndex | undefined,
  thin: ReadonlyMap<string, CellShape>,
  occupied: (x: number, y: number, z: number) => boolean,
  tile: GroundFaceTile,
): readonly PlanPolygon[] {
  const nz = GROUND_Z + (tile.face === 'top' ? 1 : -1);
  const occ = planIdx
    ? gatherPlanOccluders(planIdx, thin, occupied, tile.x0, tile.y0, tile.x1, tile.y1, nz, tile.face)
    : gatherPlainOccluders(thin, occupied, tile.x0, tile.y0, tile.x1, tile.y1, nz, tile.face);
  if (occ.length === 0) return tile.polys;
  return subtractPolygons(tile.polys, occ);
}

export function facePresent(
  solid: ReadonlySet<string>,
  thin: ReadonlyMap<string, CellShape>,
  x: number,
  y: number,
  z: number,
  face: Face,
  occupied: (x: number, y: number, z: number) => boolean = (nx, ny, nz) => solid.has(cellKey(nx, ny, nz)),
  slope?: ReadonlyMap<number, SlopeCut>,
  planIndex?: PlanIndex,
  groundFaceField?: GroundFaceField | null,
): boolean {
  const k = cellKey(x, y, z);
  if (!solid.has(k)) return false;
  const shape = thin.get(k);
  if (shapeInnerFaceInset(shape, face) > 0) return true;
  if (isTriangleShape(shape) && triangleSlopeFace(shape.triangle, shape.side) === face) return true;
  if (isTriangleShape(shape) && shape.triangle === 'plan' && boundaryFace(shape, face).length === 0) return false;
  const inPack = Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z) &&
    x >= -4095 && x <= 4094 && y >= -4095 && y <= 4094 && z >= -4095 && z <= 4094;
  const gfLayer = z === GROUND_Z && (face === 'top' || face === 'bottom') ? groundFaceField?.[face] ?? null : null;
  const nearGf = inPack && !!gfLayer && !planIndex?.planByKey.has(packKey(x, y, z)) && gfLayer.hasTileNear(x, y);
  if (
    inPack && (
      nearGf || (
        planIndex && (
          planIndex.planByKey.has(packKey(x, y, z)) ||
          planIndex.hasPlanNear(x, y, z) ||
          planIndex.hasPlanNear(x, y, z + 1) ||
          planIndex.hasPlanNear(x, y, z - 1)
        )
      )
    )
  ) {
    return planFaceExposed(planIndex, thin, occupied, x, y, z, face, nearGf ? gfLayer : null);
  }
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

/** Paint one or more derived oriented `z = 0` ground-face tiles without touching native `0°` cells. */
export function paintGroundFaces(
  state: StationState,
  targets: readonly GroundFaceTarget[],
  finish: FinishId,
): StationState {
  if (targets.length === 0) return state;
  const map = new Map<string, GroundFaceFinish>();
  if (state.groundFaces) {
    for (const rec of state.groundFaces) {
      map.set(groundFaceTargetKey(rec), rec);
    }
  }
  let changed = false;
  for (const t of targets) {
    if (t.face !== 'top' && t.face !== 'bottom') continue;
    const axis = axisDegrees(t.axis);
    if (axis <= 0) continue;
    const key = groundFaceKey(t.face, axis, t.x, t.y);
    const prev = map.get(key);
    if (prev && prev.finish === finish) continue;
    map.set(key, { face: t.face, axis, x: t.x, y: t.y, finish });
    changed = true;
  }
  if (!changed) return state;
  return { ...state, groundFaces: [...map.values()] };
}

/**
 * Erase one or more derived oriented `z = 0` ground-face tiles back to the
 * family default. When the underlying `0°` ground cell carries a legacy painted
 * finish, stores an explicit default override so the tile visually resets to
 * bare concrete without disturbing any neighbouring `0°` cell.
 */
export function eraseGroundFaces(
  state: StationState,
  targets: readonly GroundFaceTarget[],
): StationState {
  if (targets.length === 0) return state;
  const gfField = buildGroundFaceField(state.cells, state.modules, state.floors, state.levelBase, state.storeyHeight);
  const legacyByXY = new Map<number, Cell>();
  for (const c of state.cells) {
    if (c.z === GROUND_Z && c.fill === 'solid' && c.finish) {
      legacyByXY.set(packKey(c.x, c.y, GROUND_Z), c);
    }
  }
  const map = new Map<string, GroundFaceFinish>();
  if (state.groundFaces) {
    for (const rec of state.groundFaces) {
      map.set(groundFaceTargetKey(rec), rec);
    }
  }
  let changed = false;
  for (const t of targets) {
    if (t.face !== 'top' && t.face !== 'bottom') continue;
    const axis = axisDegrees(t.axis);
    if (axis <= 0) continue;
    const key = groundFaceKey(t.face, axis, t.x, t.y);
    const tile = gfField?.[t.face]?.byKey.get(key);
    const def = DEFAULT_FINISH[t.face];
    const legacy = tile
      ? legacyByXY.get(packKey(Math.floor(tile.cx), Math.floor(tile.cy), GROUND_Z))?.finish?.[t.face]
      : undefined;
    if (legacy !== undefined && legacy !== def) {
      const prev = map.get(key);
      if (prev && prev.finish === def) continue;
      map.set(key, { face: t.face, axis, x: t.x, y: t.y, finish: def });
      changed = true;
    } else if (map.delete(key)) {
      changed = true;
    }
  }
  if (!changed) return state;
  const next = [...map.values()];
  if (next.length === 0) {
    const { groundFaces: _drop, ...rest } = state;
    return rest;
  }
  return { ...state, groundFaces: next };
}

/** Atomically paint a mixed set of regular cells and derived oriented `z = 0` ground faces. */
export function paintSurfaceMixed(
  state: StationState,
  cells: Array<[number, number, number]>,
  groundFaces: readonly GroundFaceTarget[],
  face: Face,
  finish: FinishId,
): StationState {
  let next = state;
  if (cells.length > 0) next = paintFaces(next, cells, face, finish);
  if (groundFaces.length > 0) next = paintGroundFaces(next, groundFaces, finish);
  return next;
}

/** Current resolved finish of a derived oriented `z = 0` ground-face tile (for eyedropper). */
export function groundFaceFinish(state: StationState, target: GroundFaceTarget): FinishId {
  const gfMap = groundFaceFinishMap(state.groundFaces);
  const gfField = buildGroundFaceField(state.cells, state.modules, state.floors, state.levelBase, state.storeyHeight);
  const axis = axisDegrees(target.axis);
  const key = groundFaceKey(target.face, axis, target.x, target.y);
  const tile = gfField?.[target.face]?.byKey.get(key);
  if (!tile) return gfMap.get(key) ?? DEFAULT_FINISH[target.face];
  return resolveGroundFaceFinish(
    gfMap,
    (gx, gy, f) => state.cells.find((c) => c.z === GROUND_Z && c.fill === 'solid' && c.x === gx && c.y === gy)?.finish?.[f],
    tile,
  );
}

/** True when a derived oriented `z = 0` ground-face tile exists and is not fully occluded. */
export function groundFacePresent(state: StationState, target: GroundFaceTarget): boolean {
  const gfField = buildGroundFaceField(state.cells, state.modules, state.floors, state.levelBase, state.storeyHeight);
  const axis = axisDegrees(target.axis);
  const tile = gfField?.[target.face]?.byKey.get(groundFaceKey(target.face, axis, target.x, target.y));
  if (!tile) return false;
  const index = blockIndex(state.cells, state.modules);
  const planIdx = stationPlanIndex(state.cells);
  const thin = thinWallSideMap(state.cells, state.modules);
  const occupied = (px: number, py: number, pz: number): boolean =>
    index.solid.has(cellKey(px, py, pz)) || index.ground(px, py, pz);
  return exposedGroundFacePolys(planIdx, thin, occupied, tile).length > 0;
}

/**
 * Enumerate exposed derived `z = 0` ground-face tiles in the `anchor.axis`
 * rectangle spanning from `anchor` to `endWorldPoint` (drag-rectangle paint).
 */
export function groundFaceRectTargets(
  state: StationState,
  anchor: GroundFaceTarget,
  endWorldPoint: readonly [number, number],
  maxCells = MAX_PAINT_CELLS,
): { targets: GroundFaceTarget[]; dims: [number, number]; overLimit: boolean } {
  const axis = axisDegrees(anchor.axis);
  const [au, av] = axisAddress(axis, [anchor.x, anchor.y, GROUND_Z], true);
  const [ex, ey] = axisTile(axis, endWorldPoint[0], endWorldPoint[1], GROUND_Z);
  const [bu, bv] = axisAddress(axis, [ex, ey, GROUND_Z], true);
  const u0 = Math.min(au, bu), u1 = Math.max(au, bu);
  const v0 = Math.min(av, bv), v1 = Math.max(av, bv);
  const du = u1 - u0 + 1, dv = v1 - v0 + 1;
  const limit = maxCells > 0 ? maxCells : MAX_PAINT_CELLS;
  if (du * dv > limit) return { targets: [], dims: [du, dv], overLimit: true };
  const gfLayer = buildGroundFaceField(state.cells, state.modules, state.floors, state.levelBase, state.storeyHeight)?.[anchor.face] ?? null;
  if (!gfLayer) return { targets: [], dims: [du, dv], overLimit: false };
  const index = blockIndex(state.cells, state.modules);
  const planIdx = stationPlanIndex(state.cells);
  const thin = thinWallSideMap(state.cells, state.modules);
  const occupied = (px: number, py: number, pz: number): boolean =>
    index.solid.has(cellKey(px, py, pz)) || index.ground(px, py, pz);
  const targets: GroundFaceTarget[] = [];
  for (let u = u0; u <= u1; u++) {
    for (let v = v0; v <= v1; v++) {
      const [tx, ty] = axisAddress(axis, [u, v, GROUND_Z]);
      const tile = gfLayer.byKey.get(groundFaceKey(anchor.face, axis, tx, ty));
      if (!tile) continue;
      if (exposedGroundFacePolys(planIdx, thin, occupied, tile).length > 0) {
        targets.push({ face: anchor.face, axis, x: tx, y: ty });
      }
    }
  }
  return { targets, dims: [du, dv], overLimit: false };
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
  groundFaces?: GroundFaceTarget[];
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

/**
 * Complement of `uncovered` intervals inside `[0, 1]` — the exact parameter spans
 * along an edge that ARE touched by a candidate neighbour polygon.
 */
function coveredIntervals(uncovered: ReadonlyArray<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let cur = 0;
  for (const [lo, hi] of uncovered) {
    if (lo > cur + 1e-4) out.push([cur, lo]);
    if (hi > cur) cur = hi;
  }
  if (1 > cur + 1e-4) out.push([cur, 1]);
  return out;
}

/**
 * Connected surface neighbours of `(cx, cy, cz)` when either this cell or its
 * immediate surroundings carry oriented `plan` geometry.
 */
function planSurfaceNeighbors(
  planIdx: PlanIndex,
  solid: ReadonlySet<string>,
  thin: ReadonlyMap<string, CellShape>,
  occupied: (x: number, y: number, z: number) => boolean,
  face: Face,
  cx: number,
  cy: number,
  cz: number,
): Array<[number, number, number]> {
  const { plan, polys, cell } = cellPolysForPaint(planIdx, thin, cx, cy, cz);
  if (polys.length === 0) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) {
    const [px0, py0, px1, py1] = polygonBounds(poly);
    if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1;
    if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
  }
  const out: Array<[number, number, number]> = [];
  const added = new Set<string>();
  const push = (nx: number, ny: number, nz: number) => {
    if (nx === cx && ny === cy && nz === cz) return;
    const k = cellKey(nx, ny, nz);
    if (added.has(k)) return;
    added.add(k);
    out.push([nx, ny, nz]);
  };

  if (face === 'top' || face === 'bottom') {
    const capZ = cz + (face === 'top' ? 1 : -1);
    const capOcc = gatherPlanOccluders(planIdx, thin, occupied, x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, capZ, face);
    const occludedAt = (wx: number, wy: number): boolean => capOcc.some(p => pointInPolygon(wx, wy, p, 1e-4));

    // Gather all candidate solid neighbours at cz overlapping the expanded AABB.
    const candidates: Array<{ x: number; y: number; polys: PlanPolygon[] }> = [];
    const seenCand = new Set<number>([packKey(cx, cy, cz)]);
    for (const e of planIdx.entriesInBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, cz)) {
      if (seenCand.has(e.key) || !solid.has(cellKey(e.cell.x, e.cell.y, cz))) continue;
      seenCand.add(e.key);
      candidates.push({ x: e.cell.x, y: e.cell.y, polys: e.polys });
    }
    for (let bx = Math.floor(x0 - 0.1); bx <= Math.floor(x1 + 0.1); bx++) {
      for (let by = Math.floor(y0 - 0.1); by <= Math.floor(y1 + 0.1); by++) {
        const bk = packKey(bx, by, cz);
        if (seenCand.has(bk) || planIdx.planByKey.has(bk)) continue;
        if (!solid.has(cellKey(bx, by, cz))) continue;
        seenCand.add(bk);
        candidates.push({ x: bx, y: by, polys: cellPolysForPaint(undefined, thin, bx, by, cz).polys });
      }
    }
    for (const cand of candidates) {
      let connected = false;
      for (const poly of polys) {
        for (let i = 0; i < poly.length && !connected; i++) {
          const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
          const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
          if (len < 1e-4) continue;
          const nx = dy / len, ny = -dx / len;
          const shared = coveredIntervals(uncoveredEdgeIntervals(ax, ay, bx, by, cand.polys));
          for (const [t0, t1] of shared) {
            if ((t1 - t0) * len < 0.02) continue;
            for (const f of [0.25, 0.5, 0.75]) {
              const t = t0 + (t1 - t0) * f;
              const mx = ax + dx * t, my = ay + dy * t;
              if (!occludedAt(mx - nx * 0.06, my - ny * 0.06) && !occludedAt(mx + nx * 0.06, my + ny * 0.06)) {
                connected = true;
                break;
              }
            }
            if (connected) break;
          }
        }
        if (connected) break;
      }
      if (connected) push(cand.x, cand.y, cz);
    }
    return out;
  }

  // Vertical side face on an oriented cell: walk same-axis coplanar columns & courses
  // plus any touching coplanar clipped seam cells.
  const axis = cell?.axis ?? 0;
  if (axis) {
    const [u, v] = axisAddress(axis, [cx, cy, cz], true);
    for (const [du, dv, dz] of FACE_PLANE[face]) {
      const [nx, ny] = dz !== 0 ? [cx, cy] : axisAddress(axis, [u + du, v + dv, cz]);
      push(nx, ny, cz + dz);
    }
  } else {
    for (const [dx, dy, dz] of FACE_PLANE[face]) push(cx + dx, cy + dy, cz + dz);
  }
  // Collect exposed edges on `face` of this cell so coplanar clipped tiles join seamlessly.
  const selfEdges: Array<{ ax: number; ay: number; bx: number; by: number; nx: number; ny: number; d: number }> = [];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;
      const nx = dy / len, ny = -dx / len;
      if (localPlanSide(plan, nx, ny) !== face) continue;
      selfEdges.push({ ax, ay, bx, by, nx, ny, d: nx * ax + ny * ay });
    }
  }
  if (selfEdges.length > 0) {
    for (const dz of [-1, 0, 1]) {
      const nz = cz + dz;
      for (const e of planIdx.entriesInBox(x0 - 0.15, y0 - 0.15, x1 + 0.15, y1 + 0.15, nz)) {
        if (e.cell.x === cx && e.cell.y === cy && nz === cz) continue;
        if (!solid.has(cellKey(e.cell.x, e.cell.y, nz))) continue;
        const ePlan = e.cell.plan ?? UNIT_PLAN_QUAD;
        let coplanar = false;
        for (const poly of e.polys) {
          for (let i = 0; i < poly.length && !coplanar; i++) {
            const [eax, eay] = poly[i], [ebx, eby] = poly[(i + 1) % poly.length];
            const edx = ebx - eax, edy = eby - eay, elen = Math.hypot(edx, edy);
            if (elen < 1e-4) continue;
            const enx = edy / elen, eny = -edx / elen;
            if (localPlanSide(ePlan, enx, eny) !== face) continue;
            for (const se of selfEdges) {
              if (se.nx * enx + se.ny * eny < 0.99) continue;
              if (Math.abs((enx * eax + eny * eay) - se.d) > 0.05) continue;
              const tx = -se.ny, ty = se.nx;
              const sa0 = se.ax * tx + se.ay * ty, sa1 = se.bx * tx + se.by * ty;
              const ea0 = eax * tx + eay * ty, ea1 = ebx * tx + eby * ty;
              const lo = Math.max(Math.min(sa0, sa1), Math.min(ea0, ea1));
              const hi = Math.min(Math.max(sa0, sa1), Math.max(ea0, ea1));
              if (dz === 0 ? hi >= lo - 0.05 : hi > lo + 0.02) {
                coplanar = true;
                break;
              }
            }
          }
          if (coplanar) break;
        }
        if (coplanar) push(e.cell.x, e.cell.y, nz);
      }
    }
  }
  return out;
}

type HorizontalFragment = { poly: PlanPolygon; bounds: [number, number, number, number] };

function horizontalFragmentsShareEdge(a: HorizontalFragment, b: HorizontalFragment): boolean {
  const [ax0, ay0, ax1, ay1] = a.bounds;
  const [bx0, by0, bx1, by1] = b.bounds;
  if (ax1 < bx0 - 1e-3 || bx1 < ax0 - 1e-3 || ay1 < by0 - 1e-3 || by1 < ay0 - 1e-3) return false;
  const pA = a.poly;
  for (let i = 0; i < pA.length; i++) {
    const [ax, ay] = pA[i], [bx, by] = pA[(i + 1) % pA.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-4) continue;
    const shared = coveredIntervals(uncoveredEdgeIntervals(ax, ay, bx, by, [b.poly]));
    for (const [t0, t1] of shared) {
      if ((t1 - t0) * len >= 0.02) return true;
    }
  }
  return false;
}

export function surfaceRegion(
  state: StationState,
  x: number,
  y: number,
  z: number,
  face: Face,
  maxCells = MAX_PAINT_CELLS,
  hitPoint?: readonly [number, number],
  anchorGroundFace?: GroundFaceTarget,
): SurfaceRegionResult {
  let resolvedGF = anchorGroundFace;
  if (!resolvedGF && z === GROUND_Z && (face === 'top' || face === 'bottom')) {
    const gfLayer = buildGroundFaceField(state.cells, state.modules, state.floors, state.levelBase, state.storeyHeight)?.[face] ?? null;
    if (gfLayer) {
      const wx = hitPoint ? hitPoint[0] : x + 0.5;
      const wy = hitPoint ? hitPoint[1] : y + 0.5;
      const tile = groundFaceTileAtWorld(gfLayer, wx, wy);
      if (tile) {
        resolvedGF = { face: tile.face, axis: tile.axis, x: tile.x, y: tile.y };
      }
    }
  }
  const result: Array<[number, number, number]> = resolvedGF ? [] : [[x, y, z]];
  const gfResult: GroundFaceTarget[] = resolvedGF ? [resolvedGF] : [];
  const { overLimit, anchorExposed } = surfaceRegionProgressive(
    state,
    x,
    y,
    z,
    face,
    (batch, gfBatch) => {
      for (const cell of batch) result.push(cell);
      if (gfBatch) for (const gf of gfBatch) gfResult.push(gf);
    },
    undefined,
    maxCells,
    hitPoint,
    resolvedGF,
  );
  if (!anchorExposed) return { cells: [], overLimit: false };
  return gfResult.length > 0
    ? { cells: result, groundFaces: gfResult, overLimit }
    : { cells: result, overLimit };
}

/**
 * Progressive BFS variant of `surfaceRegion` for background hover previews.
 * The caller displays `[x, y, z]` (or `anchorGroundFace`) immediately; this
 * walk emits newly discovered cells and derived `z = 0` ground-face tiles
 * radiating outward in batches of `PROGRESSIVE_PAINT_BATCH_SIZES`
 * (10, 50, 100, 200, 500, 1000, ...).
 */
export function surfaceRegionProgressive(
  state: StationState,
  x: number,
  y: number,
  z: number,
  face: Face,
  onBatch: (cells: Array<[number, number, number]>, groundFaces?: GroundFaceTarget[]) => void,
  isCancelled?: () => boolean,
  maxCells = MAX_PAINT_CELLS,
  hitPoint?: readonly [number, number],
  anchorGroundFace?: GroundFaceTarget,
): { overLimit: boolean; anchorExposed: boolean } {
  const index = blockIndex(state.cells, state.modules);
  const planIdx = stationPlanIndex(state.cells);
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
  const gfField = !vertical && z === GROUND_Z
    ? buildGroundFaceField(state.cells, state.modules, state.floors, state.levelBase, state.storeyHeight)
    : null;
  const gfLayer = gfField ? gfField[face as 'top' | 'bottom'] : null;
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
    return facePresent(solid, thin, px, py, pz, face, occupied, slope, planIdx, gfField);
  };
  const inset = (px: number, py: number, pz: number): number =>
    shapeInnerFaceInset(thin.get(cellKey(px, py, pz)), face);

  const partitions = buildPartitionMap(state.modules);
  const simpleGfCache = new Map<string, boolean>();
  const isSimpleUnoccludedGfTile = (tile: GroundFaceTile): boolean => {
    const tk = groundFaceKey(tile.face, tile.axis, tile.x, tile.y);
    const cached = simpleGfCache.get(tk);
    if (cached !== undefined) return cached;
    if (tile.patches) {
      simpleGfCache.set(tk, false);
      return false;
    }
    const nz = GROUND_Z + step[2];
    if (planIdx) {
      for (const e of planIdx.entriesInBox(tile.x0, tile.y0, tile.x1, tile.y1, nz)) {
        if (occupied(e.cell.x, e.cell.y, nz)) {
          simpleGfCache.set(tk, false);
          return false;
        }
      }
    }
    const bx0 = Math.floor(tile.x0 - 0.05), bx1 = Math.floor(tile.x1 + 0.05);
    const by0 = Math.floor(tile.y0 - 0.05), by1 = Math.floor(tile.y1 + 0.05);
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        if (occupied(bx, by, nz) || (partitions && partitions.has(cellKey(bx, by, nz)))) {
          simpleGfCache.set(tk, false);
          return false;
        }
      }
    }
    simpleGfCache.set(tk, true);
    return true;
  };
  const gfFragCache = new Map<string, HorizontalFragment[]>();
  const exposedGfFrags = (tile: GroundFaceTile): HorizontalFragment[] => {
    const tk = groundFaceKey(tile.face, tile.axis, tile.x, tile.y);
    const cached = gfFragCache.get(tk);
    if (cached !== undefined) return cached;
    if (isSimpleUnoccludedGfTile(tile)) {
      const frags: HorizontalFragment[] = [{ poly: tile.polys[0]!, bounds: [tile.x0, tile.y0, tile.x1, tile.y1] }];
      gfFragCache.set(tk, frags);
      return frags;
    }
    const rem = exposedGroundFacePolys(planIdx, thin, occupied, tile);
    const frags = rem.map((poly) => ({ poly, bounds: polygonBounds(poly) }));
    gfFragCache.set(tk, frags);
    return frags;
  };

  const limit = maxCells > 0 ? maxCells : MAX_PAINT_CELLS;
  const seen = new Set<string>();
  const seenGF = new Set<string>();
  const seenMask = new Map<string, number>();
  const seenFragMask = new Map<string, number>();
  let seenFragOverflow: Set<string> | undefined;
  const seenFragHas = (k: string, fi: number): boolean =>
    fi < 30 ? ((seenFragMask.get(k) ?? 0) & (1 << fi)) !== 0 : (seenFragOverflow?.has(`${k}:${fi}`) ?? false);
  const markFrag = (k: string, fi: number): boolean => {
    if (fi < 30) {
      const bit = 1 << fi;
      const prev = seenFragMask.get(k) ?? 0;
      if ((prev & bit) === bit) return false;
      seenFragMask.set(k, prev | bit);
      return true;
    }
    const fk = `${k}:${fi}`;
    seenFragOverflow ??= new Set();
    if (seenFragOverflow.has(fk)) return false;
    seenFragOverflow.add(fk);
    return true;
  };

  // Horizontal faces (`top` / `bottom`) near oriented `plan` cells or derived
  // `z = 0` ground-face tiles must track connectivity per clipped exposed polygon
  // fragment so a 0° ceiling/floor cell straddling an angled wall never bridges
  // across the wall and connects cleanly across 0° ↔ rotated ground seams.
  const nearHorizontalPlan = (px: number, py: number, pz: number): boolean =>
    !vertical && inPackRange(px) && inPackRange(py) && inPackRange(pz) && (
      (pz === GROUND_Z && !!gfLayer && !planIdx?.planByKey.has(packKey(px, py, pz)) && gfLayer.hasTileNear(px, py)) ||
      (!!planIdx && (
        planIdx.planByKey.has(packKey(px, py, pz)) ||
        planIdx.hasPlanNear(px, py, pz) ||
        planIdx.hasPlanNear(px, py, pz + step[2])
      ))
    );
  const fragCache = new Map<string, HorizontalFragment[]>();
  const exposedHorizontalFrags = (px: number, py: number, pz: number): HorizontalFragment[] => {
    const k = cellKey(px, py, pz);
    const cached = fragCache.get(k);
    if (cached !== undefined) return cached;
    if (!nearHorizontalPlan(px, py, pz)) {
      const frags = cellPolysForPaint(undefined, thin, px, py, pz).polys.map((poly) => ({ poly, bounds: polygonBounds(poly) }));
      fragCache.set(k, frags);
      return frags;
    }
    const { polys: basePolys, cell } = cellPolysForPaint(planIdx, thin, px, py, pz);
    if (basePolys.length === 0) {
      fragCache.set(k, []);
      return [];
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of basePolys) {
      const [px0, py0, px1, py1] = polygonBounds(poly);
      if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1;
      if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
    }
    const occ: PlanPolygon[] = planIdx
      ? gatherPlanOccluders(planIdx, thin, occupied, x0, y0, x1, y1, pz + step[2], face as 'top' | 'bottom')
      : gatherPlainOccluders(thin, occupied, x0, y0, x1, y1, pz + step[2], face as 'top' | 'bottom');
    if (pz === GROUND_Z && gfLayer && !cell) {
      for (const tile of gfLayer.tilesInBox(x0, y0, x1, y1)) {
        for (const poly of tile.polys) occ.push(poly);
      }
    }
    const rem = occ.length > 0 ? subtractPolygons(basePolys, occ) : basePolys;
    const frags = rem.map((poly) => ({ poly, bounds: polygonBounds(poly) }));
    fragCache.set(k, frags);
    return frags;
  };

  type QueueItem =
    | { kind: 'cell'; x: number; y: number; z: number; tag: number }
    | { kind: 'gf'; tile: GroundFaceTile; fi: number };
  const queue: QueueItem[] = [];

  if (anchorGroundFace) {
    if (!gfLayer || anchorGroundFace.face !== face || z !== GROUND_Z) {
      return { overLimit: false, anchorExposed: false };
    }
    const startKey = groundFaceKey(anchorGroundFace.face, axisDegrees(anchorGroundFace.axis), anchorGroundFace.x, anchorGroundFace.y);
    const startTile = gfLayer.byKey.get(startKey);
    if (!startTile) return { overLimit: false, anchorExposed: false };
    const startFrags = exposedGfFrags(startTile);
    if (startFrags.length === 0) return { overLimit: false, anchorExposed: false };
    seenGF.add(startKey);
    const fragKey = `gf:${startKey}`;
    if (hitPoint && startFrags.length > 1) {
      let picked = -1;
      for (let fi = 0; fi < startFrags.length; fi++) {
        if (pointInPolygon(hitPoint[0], hitPoint[1], startFrags[fi].poly, 1e-3)) {
          picked = fi;
          break;
        }
      }
      if (picked < 0) {
        let bestDist = Infinity;
        for (let fi = 0; fi < startFrags.length; fi++) {
          const poly = startFrags[fi].poly;
          let sx = 0, sy = 0;
          for (const [px, py] of poly) { sx += px; sy += py; }
          const d = Math.hypot(hitPoint[0] - sx / poly.length, hitPoint[1] - sy / poly.length);
          if (d < bestDist) { bestDist = d; picked = fi; }
        }
      }
      if (picked >= 0) {
        markFrag(fragKey, picked);
        queue.push({ kind: 'gf', tile: startTile, fi: picked });
      }
    } else {
      for (let fi = 0; fi < startFrags.length; fi++) {
        markFrag(fragKey, fi);
        queue.push({ kind: 'gf', tile: startTile, fi });
      }
    }
  } else {
    if (!exposed(x, y, z)) return { overLimit: false, anchorExposed: false };
    const anchorKey = cellKey(x, y, z);
    seen.add(anchorKey);
    seenMask.set(anchorKey, 3);
    if (nearHorizontalPlan(x, y, z)) {
      const startFrags = exposedHorizontalFrags(x, y, z);
      if (hitPoint && startFrags.length > 1) {
        let picked = -1;
        for (let fi = 0; fi < startFrags.length; fi++) {
          if (pointInPolygon(hitPoint[0], hitPoint[1], startFrags[fi].poly, 1e-3)) {
            picked = fi;
            break;
          }
        }
        if (picked < 0) {
          let bestDist = Infinity;
          for (let fi = 0; fi < startFrags.length; fi++) {
            const poly = startFrags[fi].poly;
            let sx = 0, sy = 0;
            for (const [px, py] of poly) { sx += px; sy += py; }
            const d = Math.hypot(hitPoint[0] - sx / poly.length, hitPoint[1] - sy / poly.length);
            if (d < bestDist) { bestDist = d; picked = fi; }
          }
        }
        if (picked >= 0) {
          markFrag(anchorKey, picked);
          queue.push({ kind: 'cell', x, y, z, tag: picked });
        }
      } else {
        for (let fi = 0; fi < startFrags.length; fi++) {
          markFrag(anchorKey, fi);
          queue.push({ kind: 'cell', x, y, z, tag: fi });
        }
      }
    } else {
      queue.push({ kind: 'cell', x, y, z, tag: 0 });
    }
  }

  let head = 0;
  const plane: Array<[number, number, number]> = anchorPlan
    ? anchorPlan === 'n' || anchorPlan === 's'
      ? [[1, 1, 0], [-1, -1, 0], [0, 0, 1], [0, 0, -1]]
      : [[1, -1, 0], [-1, 1, 0], [0, 0, 1], [0, 0, -1]]
    : FACE_PLANE[face];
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
  let gfBatch: GroundFaceTarget[] = [];
  const flushIfNeeded = (forceLimit: boolean): 'ok' | 'limit' | 'cancel' => {
    if (forceLimit) {
      if ((batch.length > 0 || gfBatch.length > 0) && !isCancelled?.()) {
        onBatch(batch, gfBatch.length > 0 ? gfBatch : undefined);
      }
      return 'limit';
    }
    if (batch.length + gfBatch.length >= targetBatchSize) {
      if (isCancelled?.()) return 'cancel';
      onBatch(batch, gfBatch.length > 0 ? gfBatch : undefined);
      batchIndex++;
      targetBatchSize = progressivePaintBatchSize(batchIndex);
      batch = [];
      gfBatch = [];
    }
    return 'ok';
  };
  const recordCell = (nx: number, ny: number, nz: number, k: string): 'ok' | 'limit' | 'cancel' => {
    if (seen.has(k)) return 'ok';
    seen.add(k);
    batch.push([nx, ny, nz]);
    return flushIfNeeded(seen.size + seenGF.size > limit);
  };
  const recordGF = (tile: GroundFaceTile, tk: string): 'ok' | 'limit' | 'cancel' => {
    if (seenGF.has(tk)) return 'ok';
    seenGF.add(tk);
    gfBatch.push({ face: tile.face, axis: tile.axis, x: tile.x, y: tile.y });
    return flushIfNeeded(seen.size + seenGF.size > limit);
  };

  while (head < queue.length) {
    if ((head & 63) === 0 && isCancelled?.()) return { overLimit: false, anchorExposed: true };
    const item = queue[head++]!;
    if (item.kind === 'gf') {
      const tile = item.tile;
      // Fast O(1) 4-neighbor expansion for unclipped, unoccluded interior tiles.
      if (isSimpleUnoccludedGfTile(tile)) {
        let needFullScan = false;
        for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [nx, ny] = groundFaceNeighborCoord(tile.axis, tile.x, tile.y, du, dv);
          const nKey = groundFaceKey(tile.face, tile.axis, nx, ny);
          const nb = gfLayer!.byKey.get(nKey);
          if (!nb || !isSimpleUnoccludedGfTile(nb)) {
            needFullScan = true;
            continue;
          }
          const nFragKey = `gf:${nKey}`;
          if (seenFragHas(nFragKey, 0)) continue;
          markFrag(nFragKey, 0);
          queue.push({ kind: 'gf', tile: nb, fi: 0 });
          const status = recordGF(nb, nKey);
          if (status === 'limit') return { overLimit: true, anchorExposed: true };
          if (status === 'cancel') return { overLimit: false, anchorExposed: true };
        }
        if (!needFullScan) continue;
      }
      const cFrag = exposedGfFrags(tile)[item.fi];
      if (!cFrag) continue;
      const [x0, y0, x1, y1] = cFrag.bounds;
      // 1. Neighbouring derived ground-face tiles (same axis or another rotated axis at a seam).
      for (const nb of gfLayer!.tilesInBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1)) {
        if (nb === tile) continue;
        const nKey = groundFaceKey(nb.face, nb.axis, nb.x, nb.y);
        const nFragKey = `gf:${nKey}`;
        const nFrags = exposedGfFrags(nb);
        for (let nfi = 0; nfi < nFrags.length; nfi++) {
          if (seenFragHas(nFragKey, nfi) || !horizontalFragmentsShareEdge(cFrag, nFrags[nfi]!)) continue;
          markFrag(nFragKey, nfi);
          queue.push({ kind: 'gf', tile: nb, fi: nfi });
          const status = recordGF(nb, nKey);
          if (status === 'limit') return { overLimit: true, anchorExposed: true };
          if (status === 'cancel') return { overLimit: false, anchorExposed: true };
        }
      }
      // 2. Neighbouring 0° or authored `plan` cells at z = GROUND_Z (multi-angle seams).
      const seenCand = new Set<number>();
      const candidates: Array<[number, number]> = [];
      if (planIdx) {
        for (const e of planIdx.entriesInBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, GROUND_Z)) {
          if (seenCand.has(e.key) || !solid.has(cellKey(e.cell.x, e.cell.y, GROUND_Z))) continue;
          seenCand.add(e.key);
          candidates.push([e.cell.x, e.cell.y]);
        }
      }
      for (let bx = Math.floor(x0 - 0.1); bx <= Math.floor(x1 + 0.1); bx++) {
        for (let by = Math.floor(y0 - 0.1); by <= Math.floor(y1 + 0.1); by++) {
          const bk = packKey(bx, by, GROUND_Z);
          if (seenCand.has(bk) || planIdx?.planByKey.has(bk)) continue;
          if (!solid.has(cellKey(bx, by, GROUND_Z))) continue;
          seenCand.add(bk);
          candidates.push([bx, by]);
        }
      }
      for (const [nx, ny] of candidates) {
        if (!exposed(nx, ny, GROUND_Z) || inset(nx, ny, GROUND_Z) !== 0) continue;
        const nk = cellKey(nx, ny, GROUND_Z);
        if (nearHorizontalPlan(nx, ny, GROUND_Z)) {
          const nFrags = exposedHorizontalFrags(nx, ny, GROUND_Z);
          for (let nfi = 0; nfi < nFrags.length; nfi++) {
            if (seenFragHas(nk, nfi) || !horizontalFragmentsShareEdge(cFrag, nFrags[nfi]!)) continue;
            markFrag(nk, nfi);
            queue.push({ kind: 'cell', x: nx, y: ny, z: GROUND_Z, tag: nfi });
            const status = recordCell(nx, ny, GROUND_Z, nk);
            if (status === 'limit') return { overLimit: true, anchorExposed: true };
            if (status === 'cancel') return { overLimit: false, anchorExposed: true };
          }
        } else {
          const nFrags = exposedHorizontalFrags(nx, ny, GROUND_Z);
          if (!nFrags.some((nf) => horizontalFragmentsShareEdge(cFrag, nf))) continue;
          const prevMask = seenMask.get(nk) ?? 0;
          if ((prevMask & 3) === 3) continue;
          seenMask.set(nk, prevMask | 3);
          queue.push({ kind: 'cell', x: nx, y: ny, z: GROUND_Z, tag: 0 });
          const status = recordCell(nx, ny, GROUND_Z, nk);
          if (status === 'limit') return { overLimit: true, anchorExposed: true };
          if (status === 'cancel') return { overLimit: false, anchorExposed: true };
        }
      }
      continue;
    }

    const { x: cx, y: cy, z: cz, tag: curTag } = item;
    const curInset = inset(cx, cy, cz);
    if (nearHorizontalPlan(cx, cy, cz)) {
      const cFrag = exposedHorizontalFrags(cx, cy, cz)[curTag];
      if (!cFrag) continue;
      const [x0, y0, x1, y1] = cFrag.bounds;
      if (cz === GROUND_Z && gfLayer && curInset === 0) {
        for (const nb of gfLayer.tilesInBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1)) {
          const nKey = groundFaceKey(nb.face, nb.axis, nb.x, nb.y);
          const nFragKey = `gf:${nKey}`;
          const nFrags = exposedGfFrags(nb);
          for (let nfi = 0; nfi < nFrags.length; nfi++) {
            if (seenFragHas(nFragKey, nfi) || !horizontalFragmentsShareEdge(cFrag, nFrags[nfi]!)) continue;
            markFrag(nFragKey, nfi);
            queue.push({ kind: 'gf', tile: nb, fi: nfi });
            const status = recordGF(nb, nKey);
            if (status === 'limit') return { overLimit: true, anchorExposed: true };
            if (status === 'cancel') return { overLimit: false, anchorExposed: true };
          }
        }
      }
      const seenCand = new Set<number>([packKey(cx, cy, cz)]);
      const candidates: Array<[number, number]> = [];
      if (planIdx) {
        for (const e of planIdx.entriesInBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, cz)) {
          if (seenCand.has(e.key) || !solid.has(cellKey(e.cell.x, e.cell.y, cz))) continue;
          seenCand.add(e.key);
          candidates.push([e.cell.x, e.cell.y]);
        }
      }
      for (let bx = Math.floor(x0 - 0.1); bx <= Math.floor(x1 + 0.1); bx++) {
        for (let by = Math.floor(y0 - 0.1); by <= Math.floor(y1 + 0.1); by++) {
          const bk = packKey(bx, by, cz);
          if (seenCand.has(bk) || planIdx?.planByKey.has(bk)) continue;
          if (!solid.has(cellKey(bx, by, cz))) continue;
          seenCand.add(bk);
          candidates.push([bx, by]);
        }
      }
      const curIsPlan = !!planIdx?.planByKey.has(packKey(cx, cy, cz));
      for (const [nx, ny] of candidates) {
        if (!exposed(nx, ny, cz) || curInset !== inset(nx, ny, cz)) continue;
        if (curInset === 0 && !curIsPlan && !planIdx?.planByKey.has(packKey(nx, ny, cz)) &&
          Math.abs(nx - cx) + Math.abs(ny - cy) === 1 &&
          partitionBlocksEdge(partitions, step, cx, cy, cz, nx - cx, ny - cy, 0)) continue;
        const nk = cellKey(nx, ny, cz);
        if (nearHorizontalPlan(nx, ny, cz)) {
          const nFrags = exposedHorizontalFrags(nx, ny, cz);
          for (let nfi = 0; nfi < nFrags.length; nfi++) {
            if (seenFragHas(nk, nfi) || !horizontalFragmentsShareEdge(cFrag, nFrags[nfi])) continue;
            markFrag(nk, nfi);
            queue.push({ kind: 'cell', x: nx, y: ny, z: cz, tag: nfi });
            const status = recordCell(nx, ny, cz, nk);
            if (status === 'limit') return { overLimit: true, anchorExposed: true };
            if (status === 'cancel') return { overLimit: false, anchorExposed: true };
          }
        } else {
          const nFrags = exposedHorizontalFrags(nx, ny, cz);
          if (!nFrags.some((nf) => horizontalFragmentsShareEdge(cFrag, nf))) continue;
          const splitB = cellSplit(nx, ny, cz, curInset);
          let nextSide: -1 | 0 | 1 = 0;
          if (splitB !== null) {
            const move = splitB === 'x' ? nx - cx : ny - cy;
            if (move > 0) nextSide = -1;
            else if (move < 0) nextSide = 1;
          }
          const bit = sideBit(nextSide);
          const prevMask = seenMask.get(nk) ?? 0;
          if ((prevMask & bit) === bit) continue;
          seenMask.set(nk, prevMask | bit);
          queue.push({ kind: 'cell', x: nx, y: ny, z: cz, tag: nextSide });
          const status = recordCell(nx, ny, cz, nk);
          if (status === 'limit') return { overLimit: true, anchorExposed: true };
          if (status === 'cancel') return { overLimit: false, anchorExposed: true };
        }
      }
      continue;
    }
    const nearVerticalPlan = vertical && !!planIdx && inPackRange(cx) && inPackRange(cy) && inPackRange(cz) &&
      (planIdx.planByKey.has(packKey(cx, cy, cz)) || planIdx.hasPlanNear(cx, cy, cz));
    if (nearVerticalPlan) {
      for (const [nx, ny, nz] of planSurfaceNeighbors(planIdx!, solid, thin, occupied, face, cx, cy, cz)) {
        const k = cellKey(nx, ny, nz);
        if (seen.has(k) || !exposed(nx, ny, nz) || curInset !== inset(nx, ny, nz)) continue;
        seenMask.set(k, 3);
        queue.push({ kind: 'cell', x: nx, y: ny, z: nz, tag: 0 });
        const status = recordCell(nx, ny, nz, k);
        if (status === 'limit') return { overLimit: true, anchorExposed: true };
        if (status === 'cancel') return { overLimit: false, anchorExposed: true };
      }
      continue;
    }
    const curSide = curTag as -1 | 0 | 1;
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
        (curInset === 0 && partitionBlocksEdge(partitions, step, cx, cy, cz, dx, dy, dz))) continue;
      if (nearHorizontalPlan(nx, ny, nz)) {
        const cFrags = exposedHorizontalFrags(cx, cy, cz);
        const nFrags = exposedHorizontalFrags(nx, ny, nz);
        for (let nfi = 0; nfi < nFrags.length; nfi++) {
          if (seenFragHas(k, nfi) || !cFrags.some((cf) => horizontalFragmentsShareEdge(cf, nFrags[nfi]))) continue;
          markFrag(k, nfi);
          queue.push({ kind: 'cell', x: nx, y: ny, z: nz, tag: nfi });
          const status = recordCell(nx, ny, nz, k);
          if (status === 'limit') return { overLimit: true, anchorExposed: true };
          if (status === 'cancel') return { overLimit: false, anchorExposed: true };
        }
        continue;
      }
      if (!sharedFaceEdgeOpen(thin, occupied, slope, face, step, vertical, anchorPlan, curInset, cx, cy, cz, dx, dy, dz)) continue;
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
      queue.push({ kind: 'cell', x: nx, y: ny, z: nz, tag: nextSide });
      const status = recordCell(nx, ny, nz, k);
      if (status === 'limit') return { overLimit: true, anchorExposed: true };
      if (status === 'cancel') return { overLimit: false, anchorExposed: true };
    }
  }
  if ((batch.length > 0 || gfBatch.length > 0) && !isCancelled?.()) {
    onBatch(batch, gfBatch.length > 0 ? gfBatch : undefined);
  }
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
  anchorGroundFace?: GroundFaceTarget,
): StationState {
  const { cells, groundFaces, overLimit } = surfaceRegion(state, x, y, z, face, maxCells, undefined, anchorGroundFace);
  if (overLimit || (cells.length === 0 && (!groundFaces || groundFaces.length === 0))) return state;
  return paintSurfaceMixed(state, cells, groundFaces ?? [], face, finish);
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
  const planIdx = stationPlanIndex(state.cells);
  const solid = index.solid;
  const thin = thinWallSideMap(state.cells, state.modules);
  const ceilings = new Set<string>();
  for (const c of state.cells) {
    if (c.fill === 'solid' && c.tags?.includes('suspended-ceiling')) {
      ceilings.add(cellKey(c.x, c.y, c.z));
    }
  }
  const anchorCell = planIdx?.planByKey.get(packKey(x, y, z));
  const anchorAxis = anchorCell?.axis ?? 0;
  if (anchorCell?.patches) return [];
  const toLocal = (px: number, py: number, pz: number): [number, number] => {
    if (!anchorAxis) return [px, py];
    const [u, v] = axisAddress(anchorAxis, [px, py, pz], true);
    return [u, v];
  };
  const toWorld = (u: number, v: number, pz: number): [number, number, number] =>
    anchorAxis ? axisAddress(anchorAxis, [u, v, pz]) : [u, v, pz];

  const isVolumeCell = (u: number, v: number, pz: number): boolean => {
    const [px, py] = toWorld(u, v, pz);
    const k = cellKey(px, py, pz);
    if (!solid.has(k) || ceilings.has(k) || thin.has(k)) return false;
    const pc = planIdx?.planByKey.get(packKey(px, py, pz));
    if (anchorAxis) return pc !== undefined && (pc.axis ?? 0) === anchorAxis && !pc.patches;
    return pc === undefined;
  };
  const isAnySolid = (u: number, v: number, pz: number): boolean => {
    const [px, py] = toWorld(u, v, pz);
    const k = cellKey(px, py, pz);
    return (!ceilings.has(k) && solid.has(k)) || index.ground(px, py, pz);
  };

  const [au, av] = toLocal(x, y, z);
  if (!isVolumeCell(au, av, z)) return [];

  // 1. Horizontal 4-connected component at z in the anchor's own axis frame.
  const seen = new Set<string>([`${au},${av}`]);
  const queue: Array<[number, number]> = [[au, av]];
  let x0 = au;
  let x1 = au;
  let y0 = av;
  let y1 = av;
  while (queue.length > 0) {
    const [cu, cv] = queue.pop() as [number, number];
    if (cu < x0) x0 = cu;
    if (cu > x1) x1 = cu;
    if (cv < y0) y0 = cv;
    if (cv > y1) y1 = cv;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nu = cu + dx;
      const nv = cv + dy;
      const nk = `${nu},${nv}`;
      if (seen.has(nk) || !isAnySolid(nu, nv, z)) continue;
      if (!isVolumeCell(nu, nv, z)) return [];
      seen.add(nk);
      if (seen.size > MAX_VOLUME_FOOTPRINT) return [];
      queue.push([nu, nv]);
    }
  }
  const area = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (seen.size !== area) return [];

  // 2. Greedily extrude downward and upward while adjacent layers share the
  //    exact same rectangular footprint with a clear lateral perimeter.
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
      out.push({ cell: toWorld(x0, py, pz), face: 'w' });
      out.push({ cell: toWorld(x1, py, pz), face: 'e' });
    }
    for (let px = x0; px <= x1; px++) {
      out.push({ cell: toWorld(px, y0, pz), face: 's' });
      out.push({ cell: toWorld(px, y1, pz), face: 'n' });
    }
  }
  const occ = (wx: number, wy: number, wz: number): boolean =>
    (!ceilings.has(cellKey(wx, wy, wz)) && solid.has(cellKey(wx, wy, wz))) || index.ground(wx, wy, wz);
  for (let px = x0; px <= x1; px++) {
    for (let py = y0; py <= y1; py++) {
      const botCell = toWorld(px, py, z0);
      const topCell = toWorld(px, py, z1);
      if (planIdx
        ? facePresent(solid, thin, botCell[0], botCell[1], z0, 'bottom', occ, undefined, planIdx)
        : !isAnySolid(px, py, z0 - 1)) out.push({ cell: botCell, face: 'bottom' });
      if (planIdx
        ? facePresent(solid, thin, topCell[0], topCell[1], z1, 'top', occ, undefined, planIdx)
        : !isAnySolid(px, py, z1 + 1)) out.push({ cell: topCell, face: 'top' });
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
  const planIdx = stationPlanIndex(state.cells);
  const solid = index.solid;
  const thin = thinWallSideMap(state.cells, state.modules);
  const ceilings = new Set<string>();
  for (const c of state.cells) {
    if (c.fill === 'solid' && c.tags?.includes('suspended-ceiling')) {
      ceilings.add(cellKey(c.x, c.y, c.z));
    }
  }
  const anchorCell = planIdx?.planByKey.get(packKey(x, y, z));
  const anchorAxis = anchorCell?.axis ?? 0;
  if (anchorCell?.patches) return { valid: false };
  const toLocal = (px: number, py: number, pz: number): [number, number] => {
    if (!anchorAxis) return [px, py];
    const [u, v] = axisAddress(anchorAxis, [px, py, pz], true);
    return [u, v];
  };
  const toWorld = (u: number, v: number, pz: number): [number, number, number] =>
    anchorAxis ? axisAddress(anchorAxis, [u, v, pz]) : [u, v, pz];

  const isVolumeCell = (u: number, v: number, pz: number): boolean => {
    const [px, py] = toWorld(u, v, pz);
    const k = cellKey(px, py, pz);
    if (!solid.has(k) || ceilings.has(k) || thin.has(k)) return false;
    const pc = planIdx?.planByKey.get(packKey(px, py, pz));
    if (anchorAxis) return pc !== undefined && (pc.axis ?? 0) === anchorAxis && !pc.patches;
    return pc === undefined;
  };
  const isAnySolid = (u: number, v: number, pz: number): boolean => {
    const [px, py] = toWorld(u, v, pz);
    const k = cellKey(px, py, pz);
    return (!ceilings.has(k) && solid.has(k)) || index.ground(px, py, pz);
  };

  const [au, av] = toLocal(x, y, z);
  if (!isVolumeCell(au, av, z)) return { valid: false };

  const seen = new Set<string>([`${au},${av}`]);
  const queue: Array<[number, number]> = [[au, av]];
  let head = 0;
  let x0 = au;
  let x1 = au;
  let y0 = av;
  let y1 = av;
  while (head < queue.length) {
    if ((head & 63) === 0 && isCancelled?.()) return { valid: false };
    const [cu, cv] = queue[head++];
    if (cu < x0) x0 = cu;
    if (cu > x1) x1 = cu;
    if (cv < y0) y0 = cv;
    if (cv > y1) y1 = cv;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nu = cu + dx;
      const nv = cv + dy;
      const nk = `${nu},${nv}`;
      if (seen.has(nk) || !isAnySolid(nu, nv, z)) continue;
      if (!isVolumeCell(nu, nv, z)) return { valid: false };
      seen.add(nk);
      if (seen.size > MAX_VOLUME_FOOTPRINT) return { valid: false };
      queue.push([nu, nv]);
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

  const emit = (u: number, v: number, cz: number, face: Face): void => {
    if (aborted) return;
    const [cx, cy] = toWorld(u, v, cz);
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

  const occ = (wx: number, wy: number, wz: number): boolean =>
    (!ceilings.has(cellKey(wx, wy, wz)) && solid.has(cellKey(wx, wy, wz))) || index.ground(wx, wy, wz);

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
          const [wx, wy] = toWorld(px, py, z0);
          if (planIdx
            ? facePresent(solid, thin, wx, wy, z0, 'bottom', occ, undefined, planIdx)
            : !isAnySolid(px, py, z0 - 1)) emit(px, py, z0, 'bottom');
        }
      }
    }
    if (pz === z1 && !aborted) {
      for (let px = x0; px <= x1 && !aborted; px++) {
        for (let py = y0; py <= y1 && !aborted; py++) {
          const [wx, wy] = toWorld(px, py, z1);
          if (planIdx
            ? facePresent(solid, thin, wx, wy, z1, 'top', occ, undefined, planIdx)
            : !isAnySolid(px, py, z1 + 1)) emit(px, py, z1, 'top');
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
