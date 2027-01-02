// Build model: cells — the sparse cell list primitives (§4.1).
// Leaf module: only sim/ imports plus a type-only StationState.

import { axisDegrees, moduleAxisDegrees, orientedCell } from '../../sim/blockAxis.ts';
import { joinBlockPlans, plannedCells } from '../../sim/blockPlans.ts';
import { STOREY_HEIGHT } from '../../sim/constants.ts';
import { floorBand, nearestFloorLevel, type FloorDef } from '../../sim/floors.ts';
import { GROUND_Z, groundHoleAt } from '../../sim/ground.ts';
import { blockIndex } from '../../sim/blockIndex.ts';
import { clearSupportedOpeningCeilings } from '../../sim/openingCeilings.ts';
import { reconcileCeilingAfterEdit } from '../../sim/placement.ts';
import { blockReason } from '../validation.ts';
import { firstAuthoredCell } from '../../sim/solidCellIndex.ts';
import { packKey, type Cell, type Module } from '../../sim/types.ts';
import type { StationState } from './State.ts';

export function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/**
 * True when two cell lists hold the same records — same coordinates with the
 * same fill. Length alone cannot tell: digging a block at grade (`z = 0`)
 * swaps a `solid` for the street's `void` hole record, so the list is the same
 * length but the station changed. The delete tools gate their commit on this
 * rather than on length, or a block laid into a dug hole can never be dug back
 * out (GAME-SPEC §4.1: the plane is stored inverted).
 */
export function sameCells(a: readonly Cell[], b: readonly Cell[]): boolean {
  if (a.length !== b.length) return false;
  const fills = new Map<string, string>();
  for (const c of a) fills.set(cellKey(c.x, c.y, c.z), c.fill);
  for (const c of b) if (fills.get(cellKey(c.x, c.y, c.z)) !== c.fill) return false;
  return true;
}

/**
 * Snap an arbitrary z to the nearest fixed storey. The storey grid itself lives
 * in `sim/constants.ts` (`LEVEL_STEPS`); Q/E steps through it and the depth rail
 * lists exactly it, so the work plane follows the five-metre grid and its base
 * offset instead of jumping between
 * whatever z values happen to have walkable cells.
 */
export function nearestLevel(z: number, base = 0, height = STOREY_HEIGHT, floors?: readonly FloorDef[]): number {
  return nearestFloorLevel(z, floors, base, height);
}

/**
 * The z of the at-grade (street) level — h = 0 m. A surface exit head-house is
 * rooted here and nowhere else: its opening and canopy belong at the ground, not
 * on a concourse or platform slab. There are no named levels any more; the
 * street is simply z = 0 — and there is **one** definition of it, owned by
 * `sim/ground.ts`, because that is the module the plane is stored inverted in.
 */
export { GROUND_Z } from '../../sim/ground.ts';

export function cloneCell(c: Cell): Cell {
  return {
    ...c,
    ...(c.finish ? { finish: { ...c.finish } } : {}),
    ...(c.plan ? { plan: [...c.plan] as NonNullable<Cell['plan']> } : {}),
    ...(c.planUv ? { planUv: [c.planUv[0], c.planUv[1]] as [number, number] } : {}),
    ...(c.patches ? { patches: c.patches.map((p) => [...p]) } : {}),
    ...(c.tags ? { tags: [...c.tags] } : {}),
  };
}

export function hasTag(c: { tags?: string[] }, tag: string): boolean {
  return c.tags?.includes(tag) === true;
}

/** The four in-plane neighbours, for the zone-area flood the labels ride on. */
export const NEIGH4: ReadonlyArray<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function isSolid(cells: Cell[], x: number, y: number, z: number): boolean {
  for (const c of cells) if (c.x === x && c.y === y && c.z === z && c.fill === 'solid') return true;
  return false;
}

/** A teardown follows the picked object's saved grid, even if the slider has moved. */
export function removalAxis(cells: readonly Cell[], anchor: [number,number,number]): number {
  return axisDegrees(plannedCells(cells)?.get(packKey(...anchor))?.axis ?? 0);
}

/** G erases the selected story while preserving its floor and street (§4.4). */
export function storeyColumnsAt(
  state: StationState,
  columns: Array<[number, number, number]>,
  axis = columns.length ? removalAxis(state.cells, columns[0]) : 0,
): Array<[number, number, number]> {
  const bands = new Map<string, Set<number>>();
  for (const [x, y, z] of columns) {
    const key = `${x},${y}`;
    const selected = bands.get(key) ?? new Set<number>();
    selected.add(floorBand(z, state.floors, state.levelBase, state.storeyHeight));
    bands.set(key, selected);
  }
  const out = new Map<string, [number, number, number]>();
  for (const c of state.cells) {
    const band = floorBand(c.z, state.floors, state.levelBase, state.storeyHeight);
    if (c.fill !== 'solid' || axisDegrees(c.axis ?? 0) !== axis || !bands.get(`${c.x},${c.y}`)?.has(band)) continue;
    // A story-base slab is floor unless explicitly authored as a wall course.
    if (c.z === GROUND_Z || (c.z === band && !hasTag(c, 'wall') && !hasTag(c, 'auto-wall'))) continue;
    out.set(cellKey(c.x, c.y, c.z), [c.x, c.y, c.z]);
  }
  return [...out.values()];
}

/**
 * Add solid cells, ignoring ones that are already solid and refusing any the one
 * placement rule set rejects (`blockReason`, `sim/placement.ts`): a reserved opening
 * — a ramp's carved corridor or an exit's floor — a cell a piece of equipment
 * already stands in, or a rail's dug bed. Without the first guard the block brush
 * could fill an auto-generated hole and seal a stair, escalator or exit in; without
 * the second it could pour a block into a 闸机, a 售票机, a 座椅 or a 房间 and leave
 * the piece buried in the new floor; without the third it would fill the trench.
 * Every one of them is counted, so the number here and the red boxes the preview
 * draws are the same number. Returns the cells added and how many were refused.
 */
export function addCells(
  cells: Cell[],
  add: Array<[number, number, number]>,
  modules: readonly Module[] = [],
  axis = 0,
): { cells: Cell[]; changed: number; blocked: number } {
  // "Already there" means already **solid**. A `void` record is the street's own
  // hole (`sim/ground.ts`) and the one thing a drag may legitimately fill back —
  // `checkBlockCells` offers exactly that cell, so a `have` set built from every
  // record instead of every block made the ghost promise a block the release
  // dropped (`addCells(cells, [[x, y, 0]])` on a dug hole returned `changed: 0`).
  // Preview already prepared this immutable occupancy. Keep new keys separate:
  // mutating level.solid would corrupt the old document and its next preview.
  const level = blockIndex(cells, modules);
  const addedKeys = new Set<string>();
  // Only scan authored holes if at least one candidate has a non-solid record.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let needHoleScan = false;
  for (const [x, y, z] of add) {
    const k = cellKey(x, y, z);
    if (level.solid.has(k)) continue;
    const existing = firstAuthoredCell(cells, x, y, z);
    if (existing && existing.fill !== 'solid') {
      needHoleScan = true;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  const at = new Map<string, number>();
  if (needHoleScan) {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.fill === 'solid' || c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.z < minZ || c.z > maxZ) continue;
      at.set(cellKey(c.x, c.y, c.z), i);
    }
  }
  const out = cells.slice();
  const filledGroundHoles = new Set<string>();
  const placed:Cell[] = [];
  let changed = 0;
  let blocked = 0;
  for (const [x, y, z] of add) {
    // The street is already solid: laying a block into virtual ground is a
    // no-op, not a duplicate record — the document stays the delta from the
    // plane, so saves never carry the horizon.
    if (level.solid.has(cellKey(x, y, z)) || addedKeys.has(cellKey(x, y, z)) || level.ground(x, y, z)) continue;
    if (!blockReason(cells, modules, x, y, z, level, axis).ok) {
      blocked++;
      continue;
    }
    const k = cellKey(x, y, z);
    addedKeys.add(k);
    const hole = at.get(k);
    // At grade, a plain block is the implicit street, not authored content.
    // Remove the hole record and let absence mean ground again; otherwise a
    // delete/re-add cycle leaves a redundant solid in the save. A later finish
    // or zone edit can materialise this coordinate with its authored data.
    if (z === GROUND_Z) {
      if (hole !== undefined) filledGroundHoles.add(k);
    } else {
      const tile = orientedCell(x,y,z,axis);
      placed.push(tile);
      if (hole === undefined) out.push(tile);
      else out[hole] = tile;
    }
    changed++;
  }
  joinBlockPlans(cells, placed, add, axis);
  const dropped = new Set<string>();
  for (const tile of placed) {
    if (tile.patches && tile.patches.length === 0) {
      const k = cellKey(tile.x, tile.y, tile.z);
      dropped.add(k);
      addedKeys.delete(k);
      changed--;
    }
  }
  const finalCells = dropped.size === 0 && filledGroundHoles.size === 0
    ? out
    : out.filter((c) => {
        const k = cellKey(c.x, c.y, c.z);
        return !filledGroundHoles.has(k) && !dropped.has(k);
      });
  return {
    cells: changed === 0 ? (dropped.size === 0 ? out : finalCells) : clearSupportedOpeningCeilings(finalCells, addedKeys),
    changed,
    blocked,
  };
}

/** Remove solid cells and any modules hosted on them. */
export function removeCells(state: StationState, remove: Array<[number, number, number]>): StationState {
  if (remove.length === 0) return state;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const kill = new Set<number>();
  for (const [x, y, z] of remove) {
    kill.add(packKey(x, y, z));
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cells = state.cells.filter((c) =>
    c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.z < minZ || c.z > maxZ ||
    !kill.has(packKey(c.x, c.y, c.z)),
  );
  // Digging the street leaves a hole record: without it the virtual plane
  // would pave the dig back over on the next read. Coordinates that are holes
  // either way (a ramp corridor, an exit floor) need no record.
  for (const [x, y, z] of remove) {
    if (z !== 0) continue;
    if (firstAuthoredCell(cells, x, y, z)) continue;
    if (groundHoleAt(cells, state.modules, x, y)) continue;
    cells.push({ x, y, z, fill: 'void' });
  }
  const plans = plannedCells(state.cells);
  let removedAnyMod = false;
  const kept = state.modules.filter((m) => {
    if (m.x < minX || m.x > maxX || m.y < minY || m.y > maxY || m.z < minZ || m.z > maxZ) return true;
    const mk = packKey(m.x, m.y, m.z);
    if (!kill.has(mk)) return true;
    if (moduleAxisDegrees(m) !== axisDegrees(plans?.get(mk)?.axis ?? 0)) return true;
    removedAnyMod = true;
    return false;
  });
  const baseModules = removedAnyMod ? kept : state.modules;
  const modules = reconcileCeilingAfterEdit(state.cells, cells, state.modules, baseModules);
  return { ...state, cells, modules };
}
