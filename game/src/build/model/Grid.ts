// Build model: grid repair — what "damaged" means for the grid (§4.1).
// Leaf module: sim types only, so State.ts can import it without a cycle.

import type { Cell, Module, StationData } from '../../sim/types.ts';
import { isWallMounted } from '../../sim/placement.ts';

/**
 * True when a cell sits on the 1 m editing grid, with a coordinate a double can
 * represent at all (`NaN`/`Infinity` stringify to `null`).
 *
 * Every build command takes its coordinates from a pick — which names whole cells
 * (`render/pickCell.ts`: the block hit, and the block one step out along the face
 * it was hit on) — or from whole-cell arithmetic, so **the game cannot mint a cell
 * off the grid**; a save is the only place one can appear, and one that did (the
 * author's own station carried 19) is invisible to every tool: a pick names whole
 * cells, `removeCells` matches an exact coordinate, the graph gives it a degree-0
 * node and the mesher draws it as a block offset from its neighbours.
 *
 * It is the *placement* cell that is the trap: the drawn face's normal is the
 * triangle's, and a block under a run is meshed as a wedge while every block edge
 * is rounded, so `cell + normal` is a fraction. `game/test/pick-cell.test.mjs`
 * rays real chunk geometry to hold that down.
 */
export function isGridCell(c: { x: number; y: number; z: number }): boolean {
  return Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z) &&
    Number.isInteger(c.x) && Number.isInteger(c.y) && Number.isInteger(c.z);
}

/**
 * True when a module stands on the grid — its anchor **and** every endpoint it
 * stores, because a run's `from`/`to` and a switchback's flights are what the
 * builder lays floor and carves openings from. A module whose endpoints are off the
 * grid would leave a flight landing on a cell that does not exist.
 */
export function isGridModule(m: Module): boolean {
  // Wall artwork uses offset anchors to align its visible panel to a wall cell.
  if (['sign', 'billboard', 'calligraphy', 'linemap', 'glass', 'mirror', 'monitor', 'tunnel-fixture', 'exit-light'].includes(m.type)
    && Number.isInteger(m.x) && Number.isInteger(m.y) && Number.isFinite(m.z)
    && isWallMounted(m)) return true;
  const points: Array<{ x: number; y: number; z: number }> = [m];
  const run = m as { from?: { x: number; y: number; z: number }; to?: { x: number; y: number; z: number } };
  if (run.from) points.push(run.from);
  if (run.to) points.push(run.to);
  if (m.type === 'stair') for (const f of m.cfg.flights ?? []) {
    for (const p of [f.from,f.to]) {
      if (Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.z * 2)) continue;
      points.push(p);
    }
  }
  return points.every(isGridCell);
}

/**
 * The cells and modules a document can keep, and how many of each it had to drop.
 *
 * One place decides what "damaged" means for the grid, so the two boundaries that
 * repair a document cannot disagree: `toState` drops them on the way **in** (a save
 * is the only way one can arrive) and `serialize` drops them on the way **out**, so
 * a file this game writes can never carry a block no tool can address.
 */
export function repairGrid(data: StationData): {
  cells: Cell[];
  modules: Module[];
  droppedCells: number;
  droppedModules: number;
} {
  const cells = data.cells.filter(isGridCell);
  const modules = data.modules.filter(isGridModule);
  return {
    cells,
    modules,
    droppedCells: data.cells.length - cells.length,
    droppedModules: data.modules.length - modules.length,
  };
}
