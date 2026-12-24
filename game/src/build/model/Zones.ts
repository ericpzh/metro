// Build model: zones — the zone brush, its bucket, the floor rule both of them
// publish, and the 分区 map (§4.5: a zone belongs to a floor cell, and the map
// draws one storey at a time).

import { finishOf, floorSpeed } from '../../sim/finishes.ts';
import { STOREY_HEIGHT } from '../../sim/constants.ts';
import { floorBand, floorHeightAt, type FloorDef } from '../../sim/floors.ts';
import { GROUND_Z, PAINTED_GROUND, groundHoleReader } from '../../sim/ground.ts';
import { zoneDisplayIndexOf, zoneOf, zoneSurfaceLift, type ZonePaint } from '../../sim/zones.ts';
import { DEFAULT_ZONE, packKey, shapeOf, type Cell, type CellShape, type Module, type RoomKind, type Zone } from '../../sim/types.ts';
import { trackCells } from '../../sim/track.ts';
import { OPENING_CEILING, thinWallCells } from '../../sim/openings.ts';
import { SUSPENDED_CEILING } from './Ceilings.ts';
import { cellKey, NEIGH4 } from './Cells.ts';
import { AUTO_WALL, thinWallSideMap, WALL } from './Walls.ts';
import type { StationState } from './State.ts';

const packableCoord = (n: number): boolean => Number.isInteger(n) && n >= -4094 && n <= 4093;
const packableCell = (c: { x: number; y: number; z: number }): boolean =>
  packableCoord(c.x) && packableCoord(c.y) && packableCoord(c.z);

function openAbovePacked(
  x: number,
  y: number,
  z: number,
  solid: ReadonlySet<number>,
  shapes: ReadonlyMap<number, CellShape>,
  groundHole?: (x: number, y: number) => boolean,
): boolean {
  const key = packKey(x, y, z + 1);
  if (!solid.has(key)) {
    if (groundHole && z + 1 === GROUND_Z && !groundHole(x, y)) return false;
    return true;
  }
  const shape = shapes.get(key);
  return shape?.kind === 'half' || shape?.kind === 'corner' || shape?.kind === 'cuts' || (shape?.kind === 'triangle' && shape.triangle === 'lower');
}

function isFloorCellPacked(
  cell: Cell,
  solid: ReadonlySet<number>,
  shapes: ReadonlyMap<number, CellShape>,
  base = 0,
  height = STOREY_HEIGHT,
  groundHole?: (x: number, y: number) => boolean,
  floors?: readonly FloorDef[],
): boolean {
  const shape = shapes.get(packKey(cell.x, cell.y, cell.z));
  return (
    cell.fill === 'solid' &&
    !isCeilingPlate(cell, base, height, floors) &&
    shape?.kind !== 'half' &&
    shape?.kind !== 'corner' &&
    shape?.kind !== 'cuts' &&
    !(shape?.kind === 'triangle' && shape.triangle === 'upper') &&
    openAbovePacked(cell.x, cell.y, cell.z, solid, shapes, groundHole) &&
    (floorSpeed(cell) > 0 || (finishOf(cell, 'top') === 'floor.track' && !solid.has(packKey(cell.x, cell.y, cell.z - 1))))
  );
}

/* ----------------------------------------------------------- zones (§4.5) */

/**
 * True for a **ceiling plate**: a hanging tile rather than ground you stand on.
 *
 * Two tags mean that, and both are ceilings the player can see:
 *
 * * `suspended-ceiling` — the 吊顶 brush's block. It hangs in the room below it
 *   and the storey above stands on its own slab.
 * * `opening-ceiling` — the lowest block a ramp carve left over a shaft. The
 *   mesher tags it because it is "really the ceiling over the shaft", cut with
 *   the storey it covers (`carveRampOpenings`, `sim/openings.ts`).
 *
 * Either way the plate's own top face is not floor. Painting one put a tint and a
 * 无分区 tag on the ceiling — a plate floating over the room's head — which is
 * what the demo stations were still carrying.
 */
function isCeilingPlate(
  cell: Pick<Cell, 'z' | 'tags'>,
  base = 0,
  height = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
): boolean {
  if (cell.tags?.includes(SUSPENDED_CEILING) === true) return true;
  // Ramp carving tags the lowest surviving slab above an opened shaft, which can
  // be the walkable floor slab of the storey above (c.z - floorZ < 3). Match
  // `render/ceilingCells.ts`: only overhead plates in the upper part of a storey
  // are treated as ceilings rather than floor.
  const band = floorBand(cell.z, floors, base, height);
  const bandH = floorHeightAt(band, floors, base, height);
  const minClear = Math.min(3, Math.max(1, bandH - 1));
  return cell.tags?.includes(OPENING_CEILING) === true && cell.z - band >= minClear;
}

/**
 * True when a cell is **floor**: a solid whose top face is at least partly exposed and walkable
 * — or the bed of a track at the foot of its column, which is the `restricted`
 * zone's own floor. One definition, read by the 分区 brush and by the 分区 map
 * alike, so the ground a brush accepts is exactly the ground the overlay can
 * tint: a zone belongs to a floor cell (§4.5), never to a wall coping, a
 * ceiling, or the earth roof over a tunnel, where the paint would be a label
 * nothing on screen could show.
 *
 * Thin walls and corners are not floors themselves. A thin wall, corner, or
 * lower wedge above a real floor leaves part of that floor exposed.
 * A full block or upper wedge covers the floor.
 *
 * A **吊顶** — and any other ceiling plate over a shaft — is the ceiling, not
 * floor, even where its own top face is the only exposed one (`isCeilingPlate`).
 */
function openAbove(
  x: number,
  y: number,
  z: number,
  solid: ReadonlySet<string>,
  shapes: ReadonlyMap<string, CellShape>,
  groundHole?: (x: number, y: number) => boolean,
): boolean {
  const key = cellKey(x, y, z + 1);
  if (!solid.has(key)) {
    // The street at GROUND_Z is stored inverted: absence is solid ground unless
    // a hole is dug or carved by a module, so a wall top at z = -1 under untouched
    // street is buried, not an exposed floor.
    if (groundHole && z + 1 === GROUND_Z && !groundHole(x, y)) return false;
    return true;
  }
  const shape = shapes.get(key);
  return shape?.kind === 'half' || shape?.kind === 'corner' || shape?.kind === 'cuts' || (shape?.kind === 'triangle' && shape.triangle === 'lower');
}

function cellShapes(cells: readonly Cell[]): Map<string, CellShape> {
  const shapes = new Map<string, CellShape>();
  for (const c of cells) {
    if (c.fill !== 'solid') continue;
    const shape = shapeOf(c);
    if (shape) shapes.set(cellKey(c.x, c.y, c.z), shape);
  }
  return shapes;
}

function isFloorCell(
  cell: Cell,
  solid: ReadonlySet<string>,
  shapes: ReadonlyMap<string, CellShape>,
  base = 0,
  height = STOREY_HEIGHT,
  groundHole?: (x: number, y: number) => boolean,
  floors?: readonly FloorDef[],
): boolean {
  const shape = shapes.get(cellKey(cell.x, cell.y, cell.z));
  return (
    cell.fill === 'solid' &&
    !isCeilingPlate(cell, base, height, floors) &&
    shape?.kind !== 'half' &&
    shape?.kind !== 'corner' &&
    shape?.kind !== 'cuts' &&
    !(shape?.kind === 'triangle' && shape.triangle === 'upper') &&
    openAbove(cell.x, cell.y, cell.z, solid, shapes, groundHole) &&
    (floorSpeed(cell) > 0 || (finishOf(cell, 'top') === 'floor.track' && !solid.has(cellKey(cell.x, cell.y, cell.z - 1))))
  );
}

/**
 * True for an explicit `GROUND_Z` cell that only exists in `cells` because of an
 * underground edit on B1 (painting B1's ceiling underside or a B1 wall course
 * reaching `z = 0`) and carries no explicit non-street surface zone or room.
 *
 * The street plane itself is stored inverted and omitted from `zoneMapFloors`;
 * letting these B1-created `z = 0` records render on the 0 m zone map projects
 * B1's ceiling and wall outlines onto the street above.
 */
function isUndergroundArtifactAtGround(cell: Cell, shape: CellShape | undefined): boolean {
  if (cell.z !== GROUND_Z) return false;
  if (cell.room !== undefined) return false;
  if (cell.zone !== undefined && cell.zone !== 'outside') return false;
  if (cell.tags?.includes(PAINTED_GROUND) === true) return true;
  if (cell.finish?.bottom !== undefined) return true;
  if (shape === undefined && (cell.tags?.includes(WALL) === true || cell.tags?.includes(AUTO_WALL) === true)) return true;
  return false;
}

/**
 * Drop the zone (or room) label from every cell that is a **ceiling plate**.
 *
 * Saves written before the floor rule knew about ceilings can carry labels no
 * overlay will ever draw — the shipped demos did, on the plates over their ramp
 * shafts. The load path runs this once (`build/model/State.ts`), so a document
 * that arrives with one is cleaned rather than keeping dead paint the player
 * cannot even erase: the 无分区 brush only reaches floor.
 *
 * Returns the list it was given when nothing carried a label, so a clean
 * document costs no allocation.
 */
export function clearCeilingZoneLabels(
  cells: readonly Cell[],
  base = 0,
  height = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
): Cell[] {
  let kept: Cell[] | null = null;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if ((c.zone === undefined && c.room === undefined) || !isCeilingPlate(c, base, height, floors)) {
      if (kept) kept.push(c);
      continue;
    }
    // First label found: keep the prefix as it is and start appending.
    if (!kept) kept = cells.slice(0, i) as Cell[];
    const without = { ...c };
    delete without.zone;
    delete without.room;
    kept.push(without);
  }
  return kept ?? (cells as Cell[]);
}

/** The solid-cell keys the floor rule reads, built once for a whole cell list. */
function solidKeys(cells: readonly Cell[]): Set<string> {
  const out = new Set<string>();
  for (const c of cells) if (c.fill === 'solid') out.add(cellKey(c.x, c.y, c.z));
  return out;
}

/**
 * The floor rule with the solid set already built, for callers asking about many
 * cells (`paintZone`, `paintZoneCells`): the document's own record, or — for a
 * coordinate the document speaks for nowhere — the **street**, which is floor
 * unless the document or a module has opened a hole in it (`groundHoleAt`).
 */
function floorOf(
  solid: ReadonlySet<string>,
  byKey: ReadonlyMap<string, Cell>,
  shapes: ReadonlyMap<string, CellShape>,
  cells: readonly Cell[],
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  base = 0,
  height = STOREY_HEIGHT,
  groundHole: (x: number, y: number) => boolean = groundHoleReader(cells, modules),
  floors?: readonly FloorDef[],
): boolean {
  const cell = byKey.get(cellKey(x, y, z));
  if (cell) return isFloorCell(cell, solid, shapes, base, height, groundHole, floors);
  return z === GROUND_Z && openAbove(x, y, z, solid, shapes, groundHole) && !groundHole(x, y);
}

/**
 * May the 分区 brush paint the cell at `(x, y, z)`? The floor rule as a **point**
 * query over the document, for a caller asking about one cell — the 信息 card's
 * 分区 control. A tool asks about a whole drag rectangle a pointer move at a
 * time and reads a prebuilt key set instead (`zoneFloorKeys`).
 */
export function zoneFloorAt(
  cells: readonly Cell[],
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  base = 0,
  height = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
): boolean {
  const byKey = new Map<string, Cell>();
  for (const c of cells) byKey.set(cellKey(c.x, c.y, c.z), c);
  return floorOf(solidKeys(cells), byKey, thinWallSideMap(cells, modules), cells, modules, x, y, z, base, height, undefined, floors);
}

/**
 * Every key of `cells` the 分区 brush may paint, as an O(1) set a whole drag
 * rectangle can be filtered through. The caller passes the **effective** cell
 * list (`withGround`), because the street a zone may be painted onto is a plane
 * the document never stores. Incremental callers pass the full shape index so a
 * changed floor sees a cut block just outside the candidate list.
 */
export function zoneFloorKeys(
  cells: readonly Cell[],
  solid: ReadonlySet<string> = solidKeys(cells),
  shapes: ReadonlyMap<string, CellShape> = cellShapes(cells),
  base = 0,
  height = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
): Set<string> {
  const out = new Set<string>();
  for (const c of cells) if (isFloorCell(c, solid, shapes, base, height, undefined, floors)) out.add(cellKey(c.x, c.y, c.z));
  return out;
}

/**
 * The zone of the cell at `(x, y, z)`: the label it carries, or **无分区** when it
 * carries none (`zoneOf`). A coordinate the document speaks for nowhere is the
 * street at the ground plane — which `withGround` labels 站外, because that plane
 * *is* the world outside the station — and nothing at all anywhere else, which is
 * 无分区: there is no cell there to have a zone.
 */
export function zoneAt(cells: Cell[], x: number, y: number, z: number): Zone {
  const cell = cells.find((c) => c.x === x && c.y === y && c.z === z);
  if (cell) return zoneOf(cell);
  return z === GROUND_Z ? 'outside' : DEFAULT_ZONE;
}

/**
 * Paint a zone. The spec's bucket tool (§4.5): flood-fill the connected floor
 * at the clicked level. `bucket: false` sets one cell.
 */
export function paintZone(state: StationState, x: number, y: number, z: number, zone: Zone, bucket = true): StationState {
  // **无分区 is a reading, not a record.** Asking to paint it would write a label
  // that says "no label" onto cells that already read it, so the paint is refused:
  // the way to 无分区 is `eraseZoneCells`, which takes a record away.
  if (zone === DEFAULT_ZONE) return state;
  // Explicit cells only: a bucket flood must not materialise the infinite
  // street (the plane is one uniform zone already). The rectangle drag
  // (`paintZoneCells`) is the bounded way to zone ground.
  const solid = new Map<string, number>();
  state.cells.forEach((c, i) => {
    if (c.fill === 'solid') solid.set(cellKey(c.x, c.y, c.z), i);
  });
  // §4.5: a zone belongs to a floor cell. The pressed cell has to be one, and
  // the flood stops at every cell that is not — a wall column stands *in* the
  // floor cell under it, so that cell's top is buried and takes no zone.
  const floors = solidKeys(state.cells);
  const shapes = thinWallSideMap(state.cells, state.modules);
  const groundHole = groundHoleReader(state.cells, state.modules);
  const targets = new Set<number>();
  const start = solid.get(cellKey(x, y, z));
  if (start === undefined || !isFloorCell(state.cells[start], floors, shapes, state.levelBase, state.storeyHeight, groundHole, state.floors)) return state;
  if (!bucket) {
    targets.add(start);
  } else {
    // Flood the connected floor, but stop at an existing zone line so a region
    // can be repainted once its boundary has been drawn. The same-zone test is
    // what bounds the walk; there is no arbitrary cell budget, because a budget
    // spent in depth-first order drops cells the player cannot predict.
    const startZone = zoneOf(state.cells[start]);
    const sameZone = (cx: number, cy: number, cz: number): boolean => {
      const idx = solid.get(cellKey(cx, cy, cz));
      return (
        idx !== undefined &&
        zoneOf(state.cells[idx]) === startZone &&
        isFloorCell(state.cells[idx], floors, shapes, state.levelBase, state.storeyHeight, groundHole, state.floors)
      );
    };
    const seen = new Set<string>([cellKey(x, y, z)]);
    const queue: Array<[number, number, number]> = [[x, y, z]];
    while (queue.length > 0) {
      const [cx, cy, cz] = queue.pop() as [number, number, number];
      const idx = solid.get(cellKey(cx, cy, cz));
      if (idx === undefined || !isFloorCell(state.cells[idx], floors, shapes, state.levelBase, state.storeyHeight, groundHole, state.floors)) continue;
      targets.add(idx);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const k = cellKey(cx + dx, cy + dy, cz);
        if (seen.has(k) || !sameZone(cx + dx, cy + dy, cz)) continue;
        seen.add(k);
        queue.push([cx + dx, cy + dy, cz]);
      }
    }
  }
  let changed = false;
  const cells = state.cells.map((c, i) => {
    if (!targets.has(i) || (zoneOf(c) === zone && c.room === undefined)) return c;
    changed = true;
    const next = { ...c, zone };
    delete next.room;
    return next;
  });
  return changed ? { ...state, cells } : state;
}

/**
 * Set one zone across a set of cells at once — the zone tool's rectangle drag.
 * §4.5: a zone belongs to a **floor** cell, so the rectangle is filtered by the
 * same rule the 分区 map draws with (`isFloorCell`): a drag that crosses a wall
 * coping, a ceiling or the earth over a tunnel drops those cells rather than
 * writing a zone nothing on screen could show. Only solid cells that are not
 * already in the zone change, and void cells the rectangle covers are ignored,
 * so the drag reads as "tint this patch".
 */
export function paintZoneCells(
  state: StationState,
  cells: Array<[number, number, number]>,
  zone: ZonePaint,
): StationState {
  if (cells.length === 0) return state;
  // See `paintZone`: 无分区 is what a cell reads with no label, so a brush that
  // asks for it is refused — taking a label off is `eraseZoneCells`.
  if (zone === DEFAULT_ZONE) return state;
  const isRoom = zone === 'store' || zone === 'toilet' || zone === 'office';
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let allPackable = true;
  for (const [x, y, z] of cells) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    if (allPackable && (!packableCoord(x) || !packableCoord(y) || !packableCoord(z))) allPackable = false;
  }
  if (allPackable) {
    const targetSet = new Set<number>();
    const probeSet = new Set<number>();
    for (const [x, y, z] of cells) {
      const k = packKey(x, y, z);
      targetSet.add(k);
      probeSet.add(k);
      probeSet.add(packKey(x, y, z + 1));
      probeSet.add(packKey(x, y, z - 1));
    }
    const byKey = new Map<number, Cell>();
    const solid = new Set<number>();
    for (let i = 0; i < state.cells.length; i++) {
      const c = state.cells[i];
      if (c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.z < minZ - 1 || c.z > maxZ + 1) continue;
      const k = packKey(c.x, c.y, c.z);
      if (!probeSet.has(k)) continue;
      if (targetSet.has(k)) byKey.set(k, c);
      if (c.fill === 'solid') solid.add(k);
    }
    const shapes = new Map<number, CellShape>();
    for (const t of thinWallCells(state.cells, state.modules)) {
      if (t.x < minX || t.x > maxX || t.y < minY || t.y > maxY || t.z < minZ || t.z > maxZ + 1) continue;
      shapes.set(packKey(t.x, t.y, t.z), t.shape);
    }
    const groundHole = groundHoleReader(state.cells, state.modules);
    const keys = new Set<number>();
    for (const [x, y, z] of cells) {
      const k = packKey(x, y, z);
      if (keys.has(k)) continue;
      const cell = byKey.get(k);
      const isFloor = cell
        ? isFloorCellPacked(cell, solid, shapes, state.levelBase, state.storeyHeight, groundHole, state.floors)
        : z === GROUND_Z && openAbovePacked(x, y, z, solid, shapes, groundHole) && !groundHole(x, y);
      if (isFloor) keys.add(k);
    }
    if (keys.size === 0) return state;
    let next: Cell[] | null = null;
    for (let i = 0; i < state.cells.length; i++) {
      const c = state.cells[i];
      if (c.fill !== 'solid' || c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.z < minZ || c.z > maxZ) continue;
      if (!keys.has(packKey(c.x, c.y, c.z))) continue;
      if (isRoom ? c.room === zone : zoneOf(c) === zone && c.room === undefined) continue;
      if (!next) next = state.cells.slice();
      if (isRoom) next[i] = { ...c, room: zone as RoomKind };
      else {
        const { room: _room, ...withoutRoom } = c;
        next[i] = { ...withoutRoom, zone: zone as Zone };
      }
    }
    // Virgin street materialises with its outside fare label plus the room tint;
    // fare-zone paint uses its chosen label directly. A dug hole is never floor.
    for (const [x, y, z] of cells) {
      const k = packKey(x, y, z);
      if (!keys.has(k) || byKey.has(k)) continue;
      if (!next) next = state.cells.slice();
      next.push(
        isRoom
          ? { x, y, z, fill: 'solid', ...(z === GROUND_Z ? { zone: 'outside' as const } : {}), room: zone as RoomKind }
          : { x, y, z, fill: 'solid', zone: zone as Zone },
      );
      byKey.set(k, next[next.length - 1]);
    }
    return next ? { ...state, cells: next } : state;
  }
  const byKey = new Map<string, Cell>();
  for (const c of state.cells) byKey.set(cellKey(c.x, c.y, c.z), c);
  const solid = solidKeys(state.cells);
  const shapes = thinWallSideMap(state.cells, state.modules);
  const groundHole = groundHoleReader(state.cells, state.modules);
  const keys = new Set<string>();
  for (const [x, y, z] of cells) {
    if (keys.has(cellKey(x, y, z))) continue;
    if (floorOf(solid, byKey, shapes, state.cells, state.modules, x, y, z, state.levelBase, state.storeyHeight, groundHole, state.floors)) keys.add(cellKey(x, y, z));
  }
  if (keys.size === 0) return state;
  let changed = false;
  const next = state.cells.map((c) => {
    if (c.fill !== 'solid' || !keys.has(cellKey(c.x, c.y, c.z))) return c;
    if (isRoom ? c.room === zone : zoneOf(c) === zone && c.room === undefined) return c;
    changed = true;
    if (isRoom) return { ...c, room: zone as RoomKind };
    const { room: _room, ...withoutRoom } = c;
    return { ...withoutRoom, zone: zone as Zone };
  });
  for (const [x, y, z] of cells) {
    const k = cellKey(x, y, z);
    if (!keys.has(k) || byKey.has(k)) continue;
    changed = true;
    next.push(
      isRoom
        ? { x, y, z, fill: 'solid', ...(z === GROUND_Z ? { zone: 'outside' as const } : {}), room: zone as RoomKind }
        : { x, y, z, fill: 'solid', zone: zone as Zone },
    );
  }
  return changed ? { ...state, cells: next } : state;
}

/**
 * Take the zone label **off** a set of cells — the 分区 folder's **无分区** brush,
 * and the 信息 card's own chip of that name. The cells do not get a zone: with the
 * label gone they read **无分区** (`zoneOf`), which is what an unpainted cell is,
 * rather than being handed a fare side nobody chose.
 *
 * Nothing is validated here, and nothing needs to be: removing a label is legal
 * wherever a label is, so this is the one zone edit that does not ask whether the
 * cell is floor.
 *
 * A surface cell the zone brush **materialised** (`paintZoneCells` gives virgin
 * street a record so it can carry a label) goes with its label: with nothing left
 * on it — no finish, no tags — the record *is* the street the document stores
 * inverted (`sim/ground.ts`), so dropping it hands the coordinate back to the
 * plane, which reads 站外 in exactly the same way. A cell that carries anything of
 * its own keeps its record and loses only the label.
 */
export function eraseZoneCells(state: StationState, cells: Array<[number, number, number]>): StationState {
  if (cells.length === 0) return state;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let allPackable = true;
  for (const [x, y, z] of cells) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    if (allPackable && (!packableCoord(x) || !packableCoord(y) || !packableCoord(z))) allPackable = false;
  }
  const packedKeys = allPackable ? new Set(cells.map(([x, y, z]) => packKey(x, y, z))) : null;
  const stringKeys = allPackable ? null : new Set(cells.map(([x, y, z]) => cellKey(x, y, z)));
  let groundHole: ((x: number, y: number) => boolean) | null = null;
  let next: Cell[] | null = null;
  let dropped = false;
  for (let i = 0; i < state.cells.length; i++) {
    const c = state.cells[i];
    if (
      (c.zone === undefined && c.room === undefined) ||
      c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.z < minZ || c.z > maxZ ||
      !(packedKeys ? packedKeys.has(packKey(c.x, c.y, c.z)) : stringKeys!.has(cellKey(c.x, c.y, c.z)))
    ) {
      if (dropped) next!.push(c);
      continue;
    }
    if (c.room !== undefined) {
      const kept = { ...c };
      delete kept.room;
      const isStreet =
        kept.zone === undefined &&
        kept.z === GROUND_Z &&
        kept.fill === 'solid' &&
        kept.finish === undefined &&
        kept.tags === undefined &&
        !(groundHole ??= groundHoleReader(state.cells, state.modules))(kept.x, kept.y);
      if (isStreet) {
        if (!dropped) {
          next = (next ?? state.cells).slice(0, i);
          dropped = true;
        }
      } else if (dropped) {
        next!.push(kept);
      } else {
        if (!next) next = state.cells.slice();
        next[i] = kept;
      }
      continue;
    }
    const isStreet =
      c.z === GROUND_Z &&
      c.fill === 'solid' &&
      c.finish === undefined &&
      c.tags === undefined &&
      !(groundHole ??= groundHoleReader(state.cells, state.modules))(c.x, c.y);
    if (isStreet) {
      if (!dropped) {
        next = (next ?? state.cells).slice(0, i);
        dropped = true;
      }
      continue;
    }
    const kept: Cell = { ...c };
    delete kept.zone;
    if (dropped) {
      next!.push(kept);
    } else {
      if (!next) next = state.cells.slice();
      next[i] = kept;
    }
  }
  return next ? { ...state, cells: next } : state;
}

/* ---------------------------------------------------- zone map (§4.5 overlay) */
/**
 * The cells a zone map draws on: the walkable floor, never a roof or a wall top.
 * A cell qualifies when its top face is exposed and walkable, or is a track bed
 * sitting at the foot of its column (the restricted zone). The earth roof over
 * a tunnel and the coping on top of a wall are structure — tinting those is what
 * used to put the zone map on the ceiling instead of the floor. A **ceiling
 * plate** — a 吊顶 tile, or the plate a ramp carve left over its shaft — is the
 * same mistake one piece to the side: its top face is not the storey's floor, so
 * a tint there hangs over the room's head (`isFloorCell`).
 */
function zoneMapFloorsFiltered(
  cells: readonly Cell[],
  modules: readonly Module[] = [],
  base = 0,
  height = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
  storeyFilter?: number,
): Cell[] {
  const bandHeight = storeyFilter !== undefined ? floorHeightAt(storeyFilter, floors, base, height) : 0;
  const zMin = storeyFilter !== undefined ? storeyFilter - 1 : -Infinity;
  const zMax = storeyFilter !== undefined ? storeyFilter + bandHeight : Infinity;
  let allPackable = true;
  for (let i = 0; i < cells.length; i++) {
    if (!packableCell(cells[i])) { allPackable = false; break; }
  }
  if (allPackable) {
    const solid = new Set<number>();
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.fill === 'solid' && c.z >= zMin && c.z <= zMax) solid.add(packKey(c.x, c.y, c.z));
    }
    const shapes = new Map<number, CellShape>();
    for (const t of thinWallCells(cells, modules)) {
      if (t.z >= zMin && t.z <= zMax && packableCell(t)) shapes.set(packKey(t.x, t.y, t.z), t.shape);
    }
    const groundHole = groundHoleReader(cells, modules);
    const out: Cell[] = [];
    const have = new Set<number>();
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (storeyFilter !== undefined && floorBand(c.z, floors, base, height) !== storeyFilter) continue;
      const k = packKey(c.x, c.y, c.z);
      if (isUndergroundArtifactAtGround(c, shapes.get(k))) continue;
      if (!isFloorCellPacked(c, solid, shapes, base, height, groundHole, floors)) continue;
      out.push(c);
      have.add(k);
    }
    for (const m of modules) {
      if (m.type !== 'track') continue;
      for (const [x, y, z] of trackCells(m)) {
        if (storeyFilter !== undefined && floorBand(z, floors, base, height) !== storeyFilter) continue;
        if (!packableCoord(x) || !packableCoord(y) || !packableCoord(z)) continue;
        const k = packKey(x, y, z);
        if (have.has(k)) continue;
        have.add(k);
        out.push({ x, y, z, fill: 'solid', finish: { top: 'floor.track' }, zone: 'restricted' });
      }
    }
    return out;
  }
  const all = cells;
  const solid = solidKeys(all);
  const shapes = thinWallSideMap(all, modules);
  const groundHole = groundHoleReader(all, modules);
  const out = all.filter(
    (c) =>
      (storeyFilter === undefined || floorBand(c.z, floors, base, height) === storeyFilter) &&
      !isUndergroundArtifactAtGround(c, shapes.get(cellKey(c.x, c.y, c.z))) &&
      isFloorCell(c, solid, shapes, base, height, groundHole, floors),
  );
  const have = new Set(out.map((c) => cellKey(c.x, c.y, c.z)));
  for (const m of modules) {
    if (m.type !== 'track') continue;
    for (const [x, y, z] of trackCells(m)) {
      if (storeyFilter !== undefined && floorBand(z, floors, base, height) !== storeyFilter) continue;
      const k = cellKey(x, y, z);
      if (have.has(k)) continue;
      have.add(k);
      out.push({ x, y, z, fill: 'solid', finish: { top: 'floor.track' }, zone: 'restricted' });
    }
  }
  return out;
}

export function zoneMapFloors(
  cells: readonly Cell[],
  modules: readonly Module[] = [],
  base = 0,
  height = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
): Cell[] {
  return zoneMapFloorsFiltered(cells, modules, base, height, floors);
}

/**
 * The zone map of **one storey**: the floor the level being edited holds. The map
 * follows the Z axis — Q/E steps the storey and the map steps with it — so the
 * tint and its labels describe the floor under the camera instead of stacking
 * every storey's paint into one picture.
 *
 * A storey here is `storeyBand`'s, not the raw z: a cell belongs to the grid line
 * at or below it, which is the rule the level slice keys every mesh by
 * (`render/levelSlicing.ts`). A half-level stair landing is assigned to the
 * grid line at or below it and tinted with that storey. The labels come off the same floors,
 * and no region ever spanned storeys (`zoneRegionLabels` walks the four in-plane
 * neighbours), so they follow for free.
 */
export function zoneMapFloorsAt(
  cells: readonly Cell[],
  z: number,
  modules: readonly Module[] = [],
  base = 0,
  height = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
): Cell[] {
  const storey = floorBand(z, floors, base, height);
  return zoneMapFloorsFiltered(cells, modules, base, height, floors, storey);
}

/** A zone-name label for the zone map, in world coordinates. */
export interface ZoneLabel {
  x: number;
  y: number;
  z: number;
  /** Dense zone index (see `ZONE_INDEX`). */
  zone: number;
  /** Facility name, when the label names a room instead of a fare zone. */
  label?: string;
}

/** Smallest area that earns a text label, so stray single cells stay unlabelled. */
const LABEL_MIN_CELLS = 6;

/**
 * One label per contiguous same-zone floor patch, at the patch's centre. The
 * zone map then names each area (付费区, 站台 …) instead of leaving the player to
 * read colours — the text is what makes it a map.
 */
export function zoneRegionLabels(floors: readonly Cell[], modules: readonly Module[] = []): ZoneLabel[] {
  let allPackable = true;
  for (let i = 0; i < floors.length; i++) {
    if (!packableCell(floors[i])) { allPackable = false; break; }
  }
  if (allPackable) {
    const byKey = new Map<number, Cell>();
    for (let i = 0; i < floors.length; i++) {
      const c = floors[i];
      byKey.set(packKey(c.x, c.y, c.z), c);
    }
    const seen = new Set<number>();
    const labels: ZoneLabel[] = [];
    for (let i = 0; i < floors.length; i++) {
      const start = floors[i];
      const startKey = packKey(start.x, start.y, start.z);
      if (seen.has(startKey)) continue;
      const zone = zoneDisplayIndexOf(start);
      const stack: Cell[] = [start];
      seen.add(startKey);
      const region: Cell[] = [];
      let sx = 0;
      let sy = 0;
      while (stack.length > 0) {
        const cur = stack.pop() as Cell;
        region.push(cur);
        sx += cur.x + 0.5;
        sy += cur.y + 0.5;
        for (const [dx, dy] of NEIGH4) {
          const k = packKey(cur.x + dx, cur.y + dy, cur.z);
          const nb = byKey.get(k);
          if (!nb || seen.has(k) || zoneDisplayIndexOf(nb) !== zone) continue;
          seen.add(k);
          stack.push(nb);
        }
      }
      if (region.length < LABEL_MIN_CELLS) continue;
      const cx = sx / region.length;
      const cy = sy / region.length;
      let best = region[0];
      let bestD = Infinity;
      for (const c of region) {
        const d = (c.x + 0.5 - cx) ** 2 + (c.y + 0.5 - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      labels.push({ x: best.x + 0.5, y: best.y + 0.5, z: best.z + 1.06 + zoneSurfaceLift(modules, best.x, best.y, best.z), zone });
    }
    return labels;
  }
  const byKey = new Map<string, Cell>();
  for (const c of floors) byKey.set(cellKey(c.x, c.y, c.z), c);
  const seen = new Set<string>();
  const labels: ZoneLabel[] = [];
  for (const start of floors) {
    const startKey = cellKey(start.x, start.y, start.z);
    if (seen.has(startKey)) continue;
    const zone = zoneDisplayIndexOf(start);
    const stack: Cell[] = [start];
    seen.add(startKey);
    const region: Cell[] = [];
    let sx = 0;
    let sy = 0;
    while (stack.length > 0) {
      const cur = stack.pop() as Cell;
      region.push(cur);
      sx += cur.x + 0.5;
      sy += cur.y + 0.5;
      for (const [dx, dy] of NEIGH4) {
        const k = cellKey(cur.x + dx, cur.y + dy, cur.z);
        const nb = byKey.get(k);
        if (!nb || seen.has(k) || zoneDisplayIndexOf(nb) !== zone) continue;
        seen.add(k);
        stack.push(nb);
      }
    }
    if (region.length < LABEL_MIN_CELLS) continue;
    const cx = sx / region.length;
    const cy = sy / region.length;
    let best = region[0];
    let bestD = Infinity;
    for (const c of region) {
      const d = (c.x + 0.5 - cx) ** 2 + (c.y + 0.5 - cy) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    labels.push({ x: best.x + 0.5, y: best.y + 0.5, z: best.z + 1.06 + zoneSurfaceLift(modules, best.x, best.y, best.z), zone });
  }
  return labels;
}
