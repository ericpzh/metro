// Build model: floors — the 方块 patch and its automatic wall ring (§4.1).

import { blockedCellsByLevel } from '../../sim/placement.ts';
import { blockIndex, type BlockIndex } from '../../sim/blockIndex.ts';
import { axisAddress, orientedCell, orientedCellCenter } from '../../sim/blockAxis.ts';
import {
  cellWorldPolygons,
  sameCellFootprint,
  joinBlockPlans,
  pointInPolygon,
  polygonBounds,
  stationPlanIndex,
  uncoveredEdgeIntervals,
  type PlanPolygon,
} from '../../sim/blockPlans.ts';
import { blockReason } from '../validation.ts';
import { edgeCells, railPoint, trackCells, trackDepth } from '../../sim/track.ts';
import { firstAuthoredCell } from '../../sim/solidCellIndex.ts';
import { packKey, type Cell, type Module } from '../../sim/types.ts';
import { floorHeightAt, type FloorDef } from '../../sim/floors.ts';
import { cellKey, cloneCell, hasTag, NEIGH4, removeCells } from './Cells.ts';
import type { StationState } from './State.ts';
import { AUTO_WALL, AUTO_WALL_H } from './Walls.ts';
import { wallProfiles, type RimEdge } from './WallProfiles.ts';

/**
 * Tag on a floor cell the 方块 tool drew. A patch is tracked by its cells
 * rather than by a module, so an L-shape or a drag that overlaps hand-built
 * ground all read as one continuous surface. Hand-built floor (the demo, a
 * saved station) is deliberately untagged: it is treated as ground the patch
 * can merge into, not as a patch of its own.
 */
export const AUTO_FLOOR = 'auto-floor';

/**
 * Every cell a placed track covers — a platform bed or a tunnel run. A rail
 * digs its bed, so those cells have left `state.cells` and read as void to the
 * wall flood; the 方块 auto merge treats the whole footprint as covered ground
 * instead of an opening to wall off (see `syncAutoWalls`).
 */
function trackFootprintKeys(modules: readonly Module[]): Set<string> {
  const out = new Set<string>();
  for (const m of modules) {
    if (m.type !== 'track') continue;
    for (const [x, y, z] of trackCells(m)) out.add(cellKey(x, y, z));
  }
  return out;
}

/**
 * Every floor cell a platform screen door stands on. The 方块 auto-wall ring
 * skips these, so a full track sliced through a patch never boards up the
 * screen doors derived along its platform edge.
 */
function platformDoorKeys(modules: readonly Module[]): Set<string> {
  const out = new Set<string>();
  for (const m of modules) {
    if (m.type !== 'platform-edge') continue;
    for (const [x, y, z] of edgeCells(m)) out.add(cellKey(x, y, z));
  }
  return out;
}

/**
 * The new wall columns a 方块 drag will raise: every pending floor cell on the
 * edge of the surface (a same-level neighbour is neither solid nor part of the
 * patch). Used for the live ghost, so the room-like shell shows before release.
 * `solid` is the current station; the patch is preview-only.
 */
export function plannedAutoWalls(
  solid: ReadonlySet<string>,
  floorCells: Array<[number, number, number]>,
  modules: readonly Module[] = [],
  height = AUTO_WALL_H,
  floors?: readonly FloorDef[],
  levelBase = 0,
  axis = 0,
  existingCells?: readonly Cell[],
): Array<[number, number, number]> {
  const patch = new Set(floorCells.map(([x, y, z]) => cellKey(x, y, z)));
  // The platform/tunnel footprint is covered ground even though a rail dug its
  // bed out of `solid`, so the ghost never promises a wall along the platform
  // edge — that is exactly where the screen doors are derived.
  const covered = new Set(solid);
  for (const k of trackFootprintKeys(modules)) covered.add(k);
  const doors = platformDoorKeys(modules);
  // The cells a piece of equipment already holds, by level: a wall column may not
  // rise through a 闸机, a 售票机 or a 指示牌 any more than a hand-built course may.
  const occupiedAt = blockedCellsByLevel(modules);
  const planIdx = existingCells ? stationPlanIndex(existingCells) : undefined;
  const worldCovered = (wx: number, wy: number, wz: number): boolean => {
    if (planIdx) {
      const list = planIdx.buckets.get(packKey(Math.floor(wx), Math.floor(wy), wz));
      if (list) {
        for (const e of list) {
          for (const poly of e.polys) if (pointInPolygon(wx, wy, poly)) return true;
        }
      }
    }
    const bx = Math.floor(wx), by = Math.floor(wy);
    if (planIdx?.planByKey.has(packKey(bx, by, wz))) return false;
    return covered.has(cellKey(bx, by, wz));
  };
  const out: Array<[number, number, number]> = [];
  for (const [x, y, z] of floorCells) {
    // Already-existing floor, or a rail's dug bed the release will skip: no
    // wall rises from a cell the patch does not actually lay. The live set the
    // tools pass already carries the virtual street, so a patch drawn on
    // virgin ground merges into it instead of ringing itself.
    if (covered.has(cellKey(x, y, z))) continue;
    // A screen door already stands here: never raise a wall through it.
    if (doors.has(cellKey(x, y, z))) continue;
    let edge = false;
    if (axis) {
      const [u, v] = axisAddress(axis, [x, y, z], true);
      for (const [dx, dy] of NEIGH4) {
        const [nx, ny] = axisAddress(axis, [u + dx, v + dy, z]);
        const k = cellKey(nx, ny, z);
        if (patch.has(k)) continue;
        const [wx, wy] = orientedCellCenter(nx, ny, axis);
        if (!worldCovered(wx, wy, z)) {
          edge = true;
          break;
        }
      }
    } else {
      for (const [dx, dy] of NEIGH4) {
        const nx = x + dx, ny = y + dy;
        const k = cellKey(nx, ny, z);
        if (patch.has(k) || covered.has(k)) continue;
        if (planIdx && worldCovered(nx + 0.5, ny + 0.5, z)) continue;
        edge = true;
        break;
      }
    }
    if (!edge) continue;
    const wallH = floors && floors.length > 0 ? floorHeightAt(z, floors, levelBase, height) : height;
    for (let dz = 1; dz <= wallH; dz++) {
      const wk = cellKey(x, y, z + dz);
      if (solid.has(wk)) continue;
      // The same rule set as everything else: the ring never boards up a reserved
      // opening and never rises through a piece of equipment. The patch is
      // preview-only, so the rule reads the station as it stands — a wall column
      // grows into void, and what refuses it is what is already there.
      if (!blockReason([], modules, x, y, z + dz, occupiedAt, axis).ok) continue;
      out.push([x, y, z + dz]);
    }
  }
  return out;
}

/**
 * Outer-edge `AUTO_FLOOR` `(x, y)` coordinates per requested level: cells that
 * touch exterior void (flooded inward from the padded bounding box around solids
 * and track footprints) and are not occupied by a platform screen door.
 */
function outerAutoFloorEdges(
  cells: readonly Cell[],
  modules: readonly Module[],
  levels?: ReadonlySet<number>,
  profiles?: Map<number, Cell>,
): Map<number, Map<string, [number, number]>> {
  const byLevel = new Map<number, Array<[number, number]>>();
  for (const c of cells) {
    if (c.fill !== 'solid' || !hasTag(c, AUTO_FLOOR)) continue;
    if (levels && !levels.has(c.z)) continue;
    const arr = byLevel.get(c.z);
    if (arr) arr.push([c.x, c.y]);
    else byLevel.set(c.z, [[c.x, c.y]]);
  }
  const result = new Map<number, Map<string, [number, number]>>();
  if (byLevel.size === 0) return result;
  type LevelBox = {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    key: (x: number, y: number) => number | string;
    covered: Set<number | string>;
    doors: Set<number | string>;
  };
  const boxes = new Map<number, LevelBox>();
  let allMinX = Infinity, allMaxX = -Infinity, allMinY = Infinity, allMaxY = -Infinity;
  for (const [z, levelCells] of byLevel) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of levelCells) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    minX--; minY--; maxX++; maxY++;
    if (minX < allMinX) allMinX = minX;
    if (maxX > allMaxX) allMaxX = maxX;
    if (minY < allMinY) allMinY = minY;
    if (maxY > allMaxY) allMaxY = maxY;
    const canPack = Number.isInteger(minX) && Number.isInteger(maxX) && Number.isInteger(minY) && Number.isInteger(maxY) &&
      minX >= -4095 && maxX <= 4094 && minY >= -4095 && maxY <= 4094;
    boxes.set(z, {
      minX,
      maxX,
      minY,
      maxY,
      key: canPack ? (x, y) => packKey(x, y, 0) : (x, y) => `${x},${y}`,
      covered: new Set<number | string>(),
      doors: new Set<number | string>(),
    });
  }
  for (const c of cells) {
    if (c.fill !== 'solid' || c.x < allMinX || c.x > allMaxX || c.y < allMinY || c.y > allMaxY) continue;
    const box = boxes.get(c.z);
    if (!box || c.x < box.minX || c.x > box.maxX || c.y < box.minY || c.y > box.maxY) continue;
    box.covered.add(box.key(c.x, c.y));
  }
  // A dug bed reads as void in `cells`, but it is covered ground for the merge.
  // Screen-door cells stay unwalled even when they sit on the patch's edge.
  for (const m of modules) {
    if (m.type === 'track') {
      const box = boxes.get(m.z);
      if (!box) continue;
      for (const [x, y, z] of trackCells(m)) {
        const tb = z === m.z ? box : boxes.get(z);
        if (!tb || x < tb.minX || x > tb.maxX || y < tb.minY || y > tb.maxY) continue;
        tb.covered.add(tb.key(x, y));
      }
    } else if (m.type === 'platform-edge') {
      const box = boxes.get(m.z);
      if (!box) continue;
      for (const [x, y, z] of edgeCells(m)) {
        const db = z === m.z ? box : boxes.get(z);
        if (!db || x < db.minX || x > db.maxX || y < db.minY || y > db.maxY) continue;
        db.doors.add(db.key(x, y));
      }
    }
  }
  const planIdx = stationPlanIndex(cells);
  for (const [z, levelCells] of byLevel) {
    const box = boxes.get(z)!;
    const { minX, maxX, minY, maxY, key, covered, doors } = box;
    const hasPlansOnLevel = planIdx !== undefined && planIdx.hasPlansOnLevel(z);
    if (hasPlansOnLevel) {
      // Polygon-accurate perimeter test for oriented and cross-angle joined floors.
      const polysAtZ: Array<{ key: number; polys: PlanPolygon[]; x0: number; y0: number; x1: number; y1: number }> = [];
      const polyBuckets = new Map<number, PlanPolygon[]>();
      const addPoly = (poly: PlanPolygon) => {
        const [px0, py0, px1, py1] = polygonBounds(poly);
        for (let bx = Math.floor(px0 - 0.1); bx <= Math.floor(px1 + 0.1); bx++) {
          for (let by = Math.floor(py0 - 0.1); by <= Math.floor(py1 + 0.1); by++) {
            const bk = packKey(bx, by, 0);
            const list = polyBuckets.get(bk);
            if (list) list.push(poly);
            else polyBuckets.set(bk, [poly]);
          }
        }
      };
      let wMinX = Infinity, wMaxX = -Infinity, wMinY = Infinity, wMaxY = -Infinity;
      const autoFloorMap = new Map<number, Cell>();
      for (const c of cells) {
        if (c.fill !== 'solid' || c.z !== z) continue;
        const polys = cellWorldPolygons(c);
        if (polys.length === 0) continue;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const poly of polys) {
          addPoly(poly);
          const [px0, py0, px1, py1] = polygonBounds(poly);
          if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1;
          if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
        }
        if (x0 < wMinX) wMinX = x0; if (x1 > wMaxX) wMaxX = x1;
        if (y0 < wMinY) wMinY = y0; if (y1 > wMaxY) wMaxY = y1;
        const ck = packKey(c.x, c.y, z);
        if (hasTag(c, AUTO_FLOOR)) {
          autoFloorMap.set(ck, c);
          polysAtZ.push({ key: ck, polys, x0, y0, x1, y1 });
        }
      }
      for (const m of modules) {
        if (m.type !== 'track' || m.z !== z) continue;
        const d = trackDepth(m);
        const corner = (i: number, j: number): [number, number] => {
          const [px, py] = railPoint(m, i, j);
          return [px + 0.5, py + 0.5];
        };
        const poly: PlanPolygon = [corner(-0.5, -0.5), corner(m.w - 0.5, -0.5), corner(m.w - 0.5, d - 0.5), corner(-0.5, d - 0.5)];
        addPoly(poly);
        const [px0, py0, px1, py1] = polygonBounds(poly);
        if (px0 < wMinX) wMinX = px0; if (px1 > wMaxX) wMaxX = px1;
        if (py0 < wMinY) wMinY = py0; if (py1 > wMaxY) wMaxY = py1;
      }
      // Flood exterior air on a 0.5 m grid around the floor union so interior holes stay unwalled.
      const gMinX = Math.floor(wMinX * 2) - 2, gMaxX = Math.ceil(wMaxX * 2) + 2;
      const gMinY = Math.floor(wMinY * 2) - 2, gMaxY = Math.ceil(wMaxY * 2) + 2;
      const isAirPoint = (wx: number, wy: number): boolean => {
        const list = polyBuckets.get(packKey(Math.floor(wx), Math.floor(wy), 0));
        if (!list) return true;
        for (const poly of list) if (pointInPolygon(wx, wy, poly, 1e-4)) return false;
        return true;
      };
      const extKey = (gx: number, gy: number) => `${gx},${gy}`;
      const exterior = new Set<string>();
      const q: Array<[number, number]> = [];
      const pushG = (gx: number, gy: number) => {
        if (gx < gMinX || gx > gMaxX || gy < gMinY || gy > gMaxY) return;
        const ek = extKey(gx, gy);
        if (exterior.has(ek)) return;
        if (!isAirPoint((gx + 0.5) * 0.5, (gy + 0.5) * 0.5)) return;
        exterior.add(ek);
        q.push([gx, gy]);
      };
      for (let gx = gMinX; gx <= gMaxX; gx++) { pushG(gx, gMinY); pushG(gx, gMaxY); }
      for (let gy = gMinY; gy <= gMaxY; gy++) { pushG(gMinX, gy); pushG(gMaxX, gy); }
      while (q.length > 0) {
        const [gx, gy] = q.pop()!;
        pushG(gx + 1, gy); pushG(gx - 1, gy); pushG(gx, gy + 1); pushG(gx, gy - 1);
      }
      const edges = new Map<string, [number, number]>();
      const rim: RimEdge[] = [];
      for (const item of polysAtZ) {
        const c = autoFloorMap.get(item.key)!;
        if (doors.has(key(c.x, c.y))) continue;
        const occSet = new Set<PlanPolygon>();
        for (let bx = Math.floor(item.x0 - 0.1); bx <= Math.floor(item.x1 + 0.1); bx++) {
          for (let by = Math.floor(item.y0 - 0.1); by <= Math.floor(item.y1 + 0.1); by++) {
            const list = polyBuckets.get(packKey(bx, by, 0));
            if (list) for (const poly of list) occSet.add(poly);
          }
        }
        const occ = [...occSet];
        for (const poly of item.polys) {
          for (let i = 0; i < poly.length; i++) {
            const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
            const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
            if (len < 1e-7) continue;
            for (const [t0, t1] of uncoveredEdgeIntervals(ax, ay, bx, by, occ, 1e-8)) {
              const tm = (t0 + t1) * 0.5;
              const px = ax + dx * tm + dy / len * 0.35, py = ay + dy * tm - dx / len * 0.35;
              rim.push({
                a: [ax + dx*t0, ay + dy*t0], b: [ax + dx*t1, ay + dy*t1],
                exterior: exterior.has(extKey(Math.floor(px * 2), Math.floor(py * 2))),
              });
            }
          }
        }
      }
      const profile = wallProfiles(rim);
      for (const item of polysAtZ) {
        const c = autoFloorMap.get(item.key)!;
        if (doors.has(key(c.x, c.y))) continue;
        const shape = profile(c, item.polys);
        if (!shape) continue;
        profiles?.set(item.key, shape);
        edges.set(`${c.x},${c.y}`, [c.x,c.y]);
      }
      if (edges.size > 0) result.set(z, edges);
      continue;
    }
    const patch = new Set<number | string>();
    for (const [x, y] of levelCells) patch.add(key(x, y));
    // Flood void inward from the padded border, stopping at patch, covered
    // ground (solid or a track footprint). Reached void is outside the surface;
    // an unreached pocket is an interior hole, and earns no wall.
    const seen = new Set<number | string>();
    const stack: Array<[number, number]> = [];
    const pushVoid = (x: number, y: number): void => {
      if (x < minX || x > maxX || y < minY || y > maxY) return;
      const k = key(x, y);
      if (seen.has(k) || patch.has(k) || covered.has(k)) return;
      seen.add(k);
      stack.push([x, y]);
    };
    for (let x = minX; x <= maxX; x++) {
      pushVoid(x, minY);
      pushVoid(x, maxY);
    }
    for (let y = minY; y <= maxY; y++) {
      pushVoid(minX, y);
      pushVoid(maxX, y);
    }
    while (stack.length > 0) {
      const [x, y] = stack.pop() as [number, number];
      pushVoid(x + 1, y);
      pushVoid(x - 1, y);
      pushVoid(x, y + 1);
      pushVoid(x, y - 1);
    }
    const edges = new Map<string, [number, number]>();
    for (const [x, y] of levelCells) {
      if (doors.has(key(x, y))) continue;
      let edge = false;
      for (const [dx, dy] of NEIGH4) {
        if (seen.has(key(x + dx, y + dy))) {
          edge = true;
          break;
        }
      }
      if (edge) edges.set(`${x},${y}`, [x, y]);
    }
    if (edges.size > 0) result.set(z, edges);
  }
  return result;
}

/**
 * Trim surviving columns too. A partial opening can change a wall without
 * changing which grid address owns it. Preserve paint and player-cut holes.
 */
function refitWall(c: Cell, profiles: Map<number, Cell>, levels: ReadonlySet<number>, height: (z:number)=>number): Cell {
  if (!profiles.size || !hasTag(c, AUTO_WALL)) return c;
  for (const z of levels) {
    if (c.z <= z || c.z > z + height(z)) continue;
    const floor = profiles.get(packKey(c.x,c.y,z));
    if (!floor || (c.axis === floor.axis && sameCellFootprint(c, floor))) continue;
    const { plan, patches, axis, planUv } = cloneCell(floor);
    return { ...c, plan, patches, axis, planUv };
  }
  return c;
}

/**
 * Reconcile only the auto-wall columns whose outer-edge status actually changed
 * between `before` and `after` on `editedFloors`:
 *  - Columns that newly became outer edges (`after \ before`) raise auto-walls.
 *  - Columns that stopped being outer edges (`before \ after`) drop their
 *    auto-walls unless another overlapping floor level still owns that course.
 * Unrelated auto-walls elsewhere on the same storey — including ones the player
 * deliberately deleted, painted, or built equipment against — are never touched.
 */
function reconcileEditedAutoWalls(
  before: StationState,
  after: StationState,
  editedFloors: ReadonlySet<number>,
  baseIndex?: BlockIndex,
): StationState {
  if (editedFloors.size === 0) return after;
  const floorH = (z: number) => floorHeightAt(z, after.floors, after.levelBase, after.storeyHeight);
  const beforeEdges = outerAutoFloorEdges(before.cells, before.modules, editedFloors);
  const profiles = new Map<number, Cell>();
  const afterEdges = outerAutoFloorEdges(after.cells, after.modules, editedFloors, profiles);

  const gainedCols: Array<[number, number, number]> = [];
  const lost = new Set<string>();
  const lostZs = new Set<number>();

  for (const z of editedFloors) {
    const prev = beforeEdges.get(z);
    const next = afterEdges.get(z);
    const wallH = floorH(z);
    if (next) {
      for (const [xyKey, [x, y]] of next) {
        if (prev?.has(xyKey)) continue;
        for (let dz = 1; dz <= wallH; dz++) gainedCols.push([x, y, z + dz]);
      }
    }
    if (prev) {
      for (const [xyKey, [x, y]] of prev) {
        if (next?.has(xyKey)) continue;
        for (let dz = 1; dz <= wallH; dz++) {
          const wz = z + dz;
          lost.add(cellKey(x, y, wz));
          lostZs.add(wz);
        }
      }
    }
  }

  if (!profiles.size && gainedCols.length === 0 && lost.size === 0) return after;

  // Protect lost wall courses still owned by another overlapping floor level.
  if (lost.size > 0) {
    const otherLevels = new Set<number>();
    for (const c of after.cells) {
      if (c.fill !== 'solid' || !hasTag(c, AUTO_FLOOR) || editedFloors.has(c.z)) continue;
      const h = floorH(c.z);
      for (const wz of lostZs) {
        if (wz > c.z && wz <= c.z + h) {
          otherLevels.add(c.z);
          break;
        }
      }
    }
    const checkOwner = (z: number, edges: Map<string, [number, number]>) => {
      const h = floorH(z);
      for (const [x, y] of edges.values()) {
        for (let dz = 1; dz <= h; dz++) lost.delete(cellKey(x, y, z + dz));
      }
    };
    for (const [z, edges] of afterEdges) checkOwner(z, edges);
    if (otherLevels.size > 0 && lost.size > 0) {
      const otherEdges = outerAutoFloorEdges(after.cells, after.modules, otherLevels);
      for (const [z, edges] of otherEdges) checkOwner(z, edges);
    }
  }

  const gained = new Map<string, [number, number, number]>();
  if (gainedCols.length > 0) {
    const occupiedAt = baseIndex ?? blockIndex(after.cells, after.modules);
    for (const [x, y, wz] of gainedCols) {
      const colAxis = profiles.get(packKey(x, y, wz))?.axis ?? 0;
      if (!blockReason(after.cells, after.modules, x, y, wz, occupiedAt, colAxis).ok) continue;
      const k = cellKey(x, y, wz);
      gained.set(k, [x, y, wz]);
      lost.delete(k);
    }
  }

  if (!profiles.size && gained.size === 0 && lost.size === 0) return after;

  const presentGained = new Set<string>();
  let kept: Cell[] | undefined;
  for (let i = 0; i < after.cells.length; i++) {
    const c = after.cells[i];
    const k = cellKey(c.x, c.y, c.z);
    if (lost.size > 0 && hasTag(c, AUTO_WALL) && lost.has(k)) {
      if (!kept) kept = after.cells.slice(0, i);
      continue;
    }
    const updated = refitWall(c, profiles, editedFloors, floorH);
    if (updated !== c && !kept) kept = after.cells.slice(0, i);
    if (kept) kept.push(updated);
    if (gained.has(k)) presentGained.add(k);
  }
  for (const [k, p] of gained) {
    if (presentGained.has(k)) continue;
    if (!kept) kept = after.cells.slice();
    kept.push(refitWall({x:p[0],y:p[1],z:p[2],fill:'solid',tags:[AUTO_WALL]}, profiles, editedFloors, floorH));
  }
  return kept ? { ...after, cells: kept } : after;
}

/**
 * Rebuild the automatic wall ring around every 方块 floor patch. A patch cell on
 * the outer edge of its surface earns a full-height wall column; an auto wall
 * whose cell became interior — covered by a later drag — or whose floor was dug
 * away is dropped. Hand-placed walls are never added to or removed from,
 * because only `AUTO_WALL` cells are touched.
 *
 * This is the room-union rule applied to floors: overlap or abut two patches
 * and the shared edge inside the union loses its wall while the new outer edge
 * gains one. Only the *outer* edge is walled — a hole dug through the middle of
 * a patch stays open (the void flood cannot reach it), so a stair opening is
 * not silently boarded up. A placed rail digs its bed, so the platform/tunnel
 * footprint is folded into the covered ground too: a full track sliced through
 * a patch reads as part of the surface, not as an opening to wall — otherwise
 * the flood would pour down the trench and board up every screen door along the
 * platform edge. Returns the same state when nothing changed, so a no-op stays
 * out of the undo stack.
 */
export function syncAutoWalls(state: StationState, editedFloors?: ReadonlySet<number>, baseIndex?: BlockIndex): StationState {
  // A floor gesture owns its wall courses. Imported stale rings on unrelated
  // storeys are not part of that edit. The explicit full sync still repairs all
  // levels; include overlapping floor ranges when deciding shared wall owners.
  const edits = editedFloors ? [...editedFloors] : null;
  const floorH = (z: number) => floorHeightAt(z, state.floors, state.levelBase, state.storeyHeight);
  const editsWall = (z: number) => !edits || edits.some((floor) => z > floor && z <= floor + floorH(floor));
  const readsFloor = (z: number) => !edits || edits.some((floor) => z < floor + floorH(floor) && floor < z + floorH(z));
  const readLevels = edits ? new Set<number>() : undefined;
  let hasExistingAutoWall = false;
  for (const c of state.cells) {
    if (!hasExistingAutoWall && hasTag(c, AUTO_WALL) && editsWall(c.z)) hasExistingAutoWall = true;
    if (readLevels && c.fill === 'solid' && hasTag(c, AUTO_FLOOR) && readsFloor(c.z)) readLevels.add(c.z);
  }
  const profiles = new Map<number, Cell>();
  const edgesByLevel = outerAutoFloorEdges(state.cells, state.modules, readLevels, profiles);
  const profileLevels = new Set(edgesByLevel.keys());
  if (edgesByLevel.size === 0 && !hasExistingAutoWall) return state;
  const wanted = new Map<string, [number, number, number]>();
  if (edgesByLevel.size > 0) {
    const occupiedAt = baseIndex ?? blockIndex(state.cells, state.modules);
    for (const [z, edges] of edgesByLevel) {
      const wallH = floorH(z);
      for (const [x, y] of edges.values()) {
        for (let dz = 1; dz <= wallH; dz++) {
          const colAxis = profiles.get(packKey(x, y, z + dz))?.axis ?? 0;
          if (!blockReason(state.cells, state.modules, x, y, z + dz, occupiedAt, colAxis).ok) continue;
          wanted.set(cellKey(x, y, z + dz), [x, y, z + dz]);
        }
      }
    }
  }
  let wMinX = Infinity, wMaxX = -Infinity, wMinY = Infinity, wMaxY = -Infinity, wMinZ = Infinity, wMaxZ = -Infinity;
  for (const [x, y, z] of wanted.values()) {
    if (x < wMinX) wMinX = x;
    if (x > wMaxX) wMaxX = x;
    if (y < wMinY) wMinY = y;
    if (y > wMaxY) wMaxY = y;
    if (z < wMinZ) wMinZ = z;
    if (z > wMaxZ) wMaxZ = z;
  }
  const hasWanted = wanted.size > 0;
  const presentWanted = new Set<string>();
  let kept: Cell[] | undefined;
  for (let i = 0; i < state.cells.length; i++) {
    const c = state.cells[i];
    if (hasExistingAutoWall && hasTag(c, AUTO_WALL) && editsWall(c.z) && !wanted.has(cellKey(c.x, c.y, c.z))) {
      if (!kept) kept = state.cells.slice(0, i);
      continue;
    }
    const updated = editsWall(c.z) ? refitWall(c, profiles, profileLevels, floorH) : c;
    if (updated !== c && !kept) kept = state.cells.slice(0, i);
    if (kept) kept.push(updated);
    if (hasWanted && c.x >= wMinX && c.x <= wMaxX && c.y >= wMinY && c.y <= wMaxY && c.z >= wMinZ && c.z <= wMaxZ) {
      const k = cellKey(c.x, c.y, c.z);
      if (wanted.has(k)) presentWanted.add(k);
    }
  }
  for (const [k, p] of wanted) {
    if (presentWanted.has(k) || !editsWall(p[2])) continue;
    if (!kept) kept = state.cells.slice();
    kept.push(refitWall({x:p[0],y:p[1],z:p[2],fill:'solid',tags:[AUTO_WALL]}, profiles, profileLevels, floorH));
  }
  return kept ? { ...state, cells: kept } : state;
}

/**
 * Add the floor a 方块 rectangle drag drew, tag it as an auto-floor patch, and
 * rebuild the wall ring. Cells the drag covers that already exist are left
 * alone, so extending into hand-built ground is seamless. A single click (a
 * plain block) does not come through here — only a deliberate drag turns into a
 * walled surface.
 *
 * Every cell the drag covers is a candidate the preview judged (`checkBlockCells`
 * over the same `blockReason`), so the two can be compared: the patch lays exactly
 * the accepted cells, and a caller that walked the raw rectangle can see what was
 * refused by comparing the two lists.
 */
export function addFloor(
  state: StationState,
  cells: Array<[number, number, number]>,
  axis = 0,
  stroke?: Array<[number, number, number]>,
): StationState {
  // "Already there" is already **solid** — see `addCells`: a `void` record is the
  // street's own hole, and the drag that covers it fills it back.
  const level = blockIndex(state.cells, state.modules);
  const laidKeys = new Set<string>();
  const laid: Cell[] = [];
  for (const [x, y, z] of cells) {
    const k = cellKey(x, y, z);
    if (level.solid.has(k) || laidKeys.has(k)) continue;
    // The same rule set the brush and the live ghost ask: a floor drag carries on
    // around a reserved opening, a piece of equipment or a rail's dug bed rather
    // than pouring a block into any of them. The wall ring then wraps the whole
    // patch+track footprint (see `syncAutoWalls`).
    if (!blockReason(state.cells, state.modules, x, y, z, level, axis).ok) continue;
    laidKeys.add(k);
    laid.push({ ...orientedCell(x, y, z, axis), tags: [AUTO_FLOOR] });
  }
  if (laid.length === 0) return state;
  if (axis || stationPlanIndex(state.cells)) {
    joinBlockPlans(state.cells, laid, stroke ?? cells, axis);
  }
  const activeLaid = laid.filter((c) => !(c.patches && c.patches.length === 0));
  if (activeLaid.length === 0) return state;
  const activeKeys = activeLaid.length === laid.length ? laidKeys : new Set(activeLaid.map((c) => cellKey(c.x, c.y, c.z)));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of activeLaid) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
    if (c.z < minZ) minZ = c.z;
    if (c.z > maxZ) maxZ = c.z;
  }
  const at = new Map<string, number>();
  for (let i = 0; i < state.cells.length; i++) {
    const c = state.cells[i];
    if (c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.z < minZ || c.z > maxZ) continue;
    const k = cellKey(c.x, c.y, c.z);
    if (activeKeys.has(k)) at.set(k, i);
  }
  // One record per coordinate: a patch over a dug hole replaces the `void`, it does
  // not shadow it.
  const next = state.cells.slice();
  for (const c of activeLaid) {
    const hole = at.get(cellKey(c.x, c.y, c.z));
    if (hole === undefined) next.push(c);
    else next[hole] = c;
  }
  return reconcileEditedAutoWalls(state, { ...state, cells: next }, new Set(activeLaid.map((c) => c.z)), level);
}

/**
 * Ghost the changed columns and the floor newly exposed beneath the wall.
 * The old mesh has no top triangles under a solid wall, so hiding wall faces
 * alone leaves a hole across the threshold until the edit is committed.
 */
export function floorPreviewDelta(before: StationState, after: StationState, z: number) {
  const hidden = new Set(before.cells);
  const tiles = after.cells.filter(c => !hidden.delete(c));
  const exposed = new Set<number>();
  for (const c of hidden) {
    if (c.z === z + 1 && hasTag(c, AUTO_WALL)) exposed.add(packKey(c.x,c.y,z));
  }
  for (const c of before.cells) {
    if (c.z !== z || !exposed.has(packKey(c.x,c.y,z)) || c.fill !== 'solid') continue;
    hidden.add(c);
    tiles.push(c);
  }
  return { tiles, hidden };
}

/**
 * Remove blocks a 方块 drag marked, then rebuild the wall ring only if one of
 * them was an auto-floor cell. Removing a hand-placed block, or an auto wall
 * itself, leaves the ring alone so a wall the player deliberately dug out is
 * not silently restored.
 */
export function removeFloor(state: StationState, remove: Array<[number, number, number]>): StationState {
  const droppedFloors = new Set<number>();
  for (const [x, y, z] of remove) {
    const c = firstAuthoredCell(state.cells, x, y, z);
    if (c && hasTag(c, AUTO_FLOOR)) droppedFloors.add(c.z);
  }
  const next = removeCells(state, remove);
  return droppedFloors.size ? reconcileEditedAutoWalls(state, next, droppedFloors) : next;
}
