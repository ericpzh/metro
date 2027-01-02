// Build model: state — the station document and its load path.
// Owns toStateFrom (grid repair entry, poster backfill, termini defaults) plus
// toStateRepairing, so Grid.ts stays a leaf and no State↔Grid cycle forms (C4).

import { normalizeCityStyle, type CityStyle } from '../../sim/cityStyles.ts';
import { normalizeSkyStyle, type SkyStyle } from '../../sim/skyStyles.ts';
import { trainScaleForStorey } from '../../sim/stock.ts';
import type { Cell, GroundFaceFinish, Module, StationData, ZoneTile } from '../../sim/types.ts';
import { normalizeGroundFaces } from '../../sim/groundFaces.ts';
import { normalizeZoneTiles } from '../../sim/zoneTiles.ts';
import { normalizeLevelBase, STOREY_HEIGHT, type PeakWindows, type TimeSpan } from '../../sim/constants.ts';
import { collectBuiltZs, normalizeFloors, type FloorDef } from '../../sim/floors.ts';
import { normalizeCalendar, normalizePeaks, normalizeService, type SimCalendar } from '../../sim/clock.ts';
import { normalizeDayDemand, type DayDemand } from '../../sim/demand.ts';
import { repairLineRunning } from '../../sim/headway.ts';
import { cellKey, cloneCell } from './Cells.ts';
import { assignAdPosters, ensureSignLayouts } from './Equipment.ts';
import { ensureRoomFurniture } from './Facilities.ts';
import { repairGrid } from './Grid.ts';
import { syncBridgePillars } from './BridgePillars.ts';
import { clearCeilingZoneLabels } from './Zones.ts';
import { clearContactFinishes } from '../../sim/contactFinishes.ts';
import { stationRampSlopeCuts } from '../../sim/openings.ts';
import { orientedCellCenter } from '../../sim/blockAxis.ts';
import { trackCellAt, trackCells, type TrackModule } from '../../sim/track.ts';

export interface StationState {
  cityStyle: CityStyle;
  skyStyle?: SkyStyle;
  name: string;
  nameEn?: string;
  seed: number;
  levelBase: number;
  storeyHeight: number;
  floors: FloorDef[];
  cells: Cell[];
  modules: Module[];
  lines: StationData['lines'];
  groundFaces?: GroundFaceFinish[];
  zoneTiles?: ZoneTile[];
  /**
   * The station's authored day (§9.6C 时刻): its operating hours, its two peak windows and
   * its two demand curves' knobs (工作日 and 非工作日). Always present here, where a save
   * or a demo file that predates them is given the defaults rather than carrying an
   * absence through every readout and every spawn that wants them.
   */
  service: TimeSpan;
  peaks: PeakWindows;
  demand: DayDemand;
  /** The station's calendar (§9.6C 日期类型): day 0's date and the holiday list. */
  calendar: SimCalendar;
}

/**
 * `toState`, plus what the grid repair had to drop, so a caller that can say so
 * (`parse` → the 打开 notice) reports the repair instead of performing it in
 * silence.
 */
export function toStateRepairing(data: StationData): {
  state: StationState;
  droppedCells: number;
  droppedModules: number;
} {
  const repaired = repairGrid(data);
  return { state: toStateFrom(data, repaired), droppedCells: repaired.droppedCells, droppedModules: repaired.droppedModules };
}

export function toState(data: StationData): StationState {
  return toStateFrom(data, repairGrid(data));
}

/**
 * Module `cfg` keys whose v1 save schema is always a JSON string (ids, names, enum tokens).
 * Older Unity saves serialized numeric-looking strings (e.g. `"line": "1"`) as JSON numbers.
 */
const STRING_CFG_KEYS = new Set([
  'line', 'name', 'from', 'exitId', 'edgeId', 'bridgeId', 'boothId', 'pillarId',
  'support', 'corner', 'flight', 'poster', 'finish', 'bridgeFinish', 'tunnelFinish',
  'style', 'variant', 'colour', 'dir', 'direction', 'power', 'psd', 'side', 'mount',
  'axis', 'kind', 'door', 'plateSnap', 'trackBed', 'tunnelLining', 'catenaryStyle', 'bridgeRailing', 'bridgeStopper', 'alightSide', 'boardSide',
]);

/** Coerce legacy numeric/string-typed cfg scalars back to the v1 schema types. */
function normalizeModuleCfg(m: Module): Module {
  const rawCfg = m.cfg as Record<string, unknown> | undefined;
  if (!rawCfg || typeof rawCfg !== 'object') return m;
  let cfg: Record<string, unknown> | null = null;
  const set = (key: string, value: unknown): void => {
    if (!cfg) cfg = { ...rawCfg };
    cfg[key] = value;
  };
  for (const key of Object.keys(rawCfg)) {
    if (!STRING_CFG_KEYS.has(key)) continue;
    const value = rawCfg[key];
    if (typeof value === 'number' || typeof value === 'boolean') set(key, String(value));
  }
  if (m.type === 'sidewalk' || m.type === 'lawn') {
    const value = rawCfg.flat;
    if (typeof value === 'number') set('flat', value !== 0);
    else if (typeof value === 'string') {
      const text = value.trim().toLowerCase();
      if (text === 'true' || text === '1') set('flat', true);
      else if (text === 'false' || text === '0') set('flat', false);
    }
  }
  if (m.type === 'track') {
    for (const flagKey of ['bridge', 'tunnel'] as const) {
      const value = rawCfg[flagKey];
      if (typeof value === 'number') set(flagKey, value !== 0);
      else if (typeof value === 'string') {
        const text = value.trim().toLowerCase();
        if (text === 'true' || text === '1') set(flagKey, true);
        else if (text === 'false' || text === '0') set(flagKey, false);
      }
    }
  }
  return cfg ? ({ ...m, cfg } as Module) : m;
}

/**
 * Strip solid blocks buried inside any placed track's dug trench (`z` and `z - 1`).
 * Tracks placed before `z - 1` digging was introduced, or saves edited beneath an
 * existing track, can carry solid cells overlapping the recessed bed and rails.
 */
function clearTrackBedCells(cells: Cell[], modules: readonly Module[]): Cell[] {
  const dug = new Set<string>();
  const tracksByZ = new Map<number, TrackModule[]>();
  for (const m of modules) {
    if (m.type !== 'track') continue;
    for (const [x, y, z] of trackCells(m)) {
      dug.add(cellKey(x, y, z));
      dug.add(cellKey(x, y, z - 1));
    }
    for (const z of [m.z, m.z - 1]) {
      let list = tracksByZ.get(z);
      if (!list) { list = []; tracksByZ.set(z, list); }
      list.push(m);
    }
  }
  if (dug.size === 0) return cells;
  const kept = cells.filter((c) => {
    if (c.fill !== 'solid') return true;
    if (c.axis) {
      const tracks = tracksByZ.get(c.z);
      if (!tracks) return true;
      const [cx, cy] = orientedCellCenter(c.x, c.y, c.axis);
      for (let i = 0; i < tracks.length; i++) {
        if (trackCellAt(tracks[i]!, cx - 0.5, cy - 0.5, tracks[i]!.z)) return false;
      }
      return true;
    }
    return !dug.has(cellKey(c.x, c.y, c.z));
  });
  return kept.length === cells.length ? cells : kept;
}

/** The one load path: a document already through `repairGrid` becomes a `StationState`. */
function toStateFrom(data: StationData, repaired: ReturnType<typeof repairGrid>): StationState {
  const storeyHeight = STOREY_HEIGHT;
  const lines = data.lines.map((l) => repairLineRunning({
    ...l,
    id: typeof l.id === 'string' ? l.id : String(l.id),
    modelScale: trainScaleForStorey(),
    upTerminus: l.upTerminus ?? '',
    downTerminus: l.downTerminus ?? '',
  }));
  const normalizedData = { ...data, lines };
  const normalizedModules = repaired.modules.map(normalizeModuleCfg);
  const levelBase = normalizeLevelBase(data.levelBase, storeyHeight);
  const builtZs = data.floors && data.floors.length > 0 ? undefined : collectBuiltZs(repaired.cells, normalizedModules);
  const floors = normalizeFloors(data.floors, levelBase, builtZs, storeyHeight);
  const state: StationState = {
    cityStyle: normalizeCityStyle(data.city ?? data.cityStyle),
    ...(data.skyStyle !== undefined ? { skyStyle: normalizeSkyStyle(data.skyStyle) } : {}),
    name: data.name,
    nameEn: typeof data.nameEn === 'string' ? data.nameEn.trim() : '',
    seed: data.seed,
    levelBase,
    storeyHeight,
    floors,
    // Off-grid cells are dropped here, where every load path passes: they are
    // unreachable junk no tool can address, so a station that keeps them can never
    // be cleaned from inside the game (`repairGrid`). A zone label sitting on a
    // ceiling plate — dead paint no overlay draws, which the 分区 brush could not
    // even reach to erase — goes the same way (§4.5, `clearCeilingZoneLabels`).
    cells: clearContactFinishes(
      clearCeilingZoneLabels(clearTrackBedCells(repaired.cells.map(cloneCell), normalizedModules), levelBase, storeyHeight, floors),
      undefined,
      (() => {
        const slopes = stationRampSlopeCuts(normalizedModules);
        return slopes.size > 0 ? slopes : undefined;
      })(),
    ),
    // A save written before ad screens carried a poster (or the demo) gets one
    // printed now, so a loaded station shows the same campaign on every frame
    // instead of re-rolling it at draw time.
    modules: ensureSignLayouts(assignAdPosters(normalizedModules), normalizedData).map((m) =>
      m.storeyHeight === undefined ? { ...m } : { ...m, storeyHeight: STOREY_HEIGHT },
    ),
    // Older saves predate the per-line direction termini; default them to ''
    // so the screen header falls back to the direction word instead of undefined.
    // A pre-chip save may also hold any integer consist or an out-of-range
    // headway, so snap both here where every load path passes.
    lines,
    ...(normalizeGroundFaces(data.groundFaces) ? { groundFaces: normalizeGroundFaces(data.groundFaces) } : {}),
    ...(normalizeZoneTiles(data.zoneTiles) ? { zoneTiles: normalizeZoneTiles(data.zoneTiles) } : {}),
    // Same for the authored day (§9.6C): a file that never carried one opens on the
    // defaults, and one that carries a window the day cannot hold (an inverted pair, a
    // stray second, a knob past its slider) is bent into range here, where every load
    // path passes.
    service: normalizeService(data.service),
    peaks: normalizePeaks(data.peaks),
    demand: normalizeDayDemand(data.demand),
    // The calendar is repaired the same way: an epoch that is not a date falls back to the
    // shipped 2027-01-01, and a key that is not `YYYY-MM-DD` is dropped from its list.
    calendar: normalizeCalendar(data.calendar),
  };
  // Rooms drawn before furniture became modules carry no shelf/desk pieces
  // yet — materialise them here so every load path (open, demo, new) agrees.
  return syncBridgePillars(ensureRoomFurniture(state));
}

export function toData(s: StationState): StationData {
  return {
    cityStyle: s.cityStyle,
    ...(s.skyStyle !== undefined ? { skyStyle: s.skyStyle } : {}),
    name: s.name,
    nameEn: s.nameEn,
    seed: s.seed,
    levelBase: s.levelBase,
    storeyHeight: STOREY_HEIGHT,
    floors: s.floors,
    cells: s.cells,
    modules: s.modules,
    lines: s.lines.map(line => ({...line,modelScale:trainScaleForStorey()})),
    ...(s.groundFaces && s.groundFaces.length > 0 ? { groundFaces: s.groundFaces } : {}),
    ...(s.zoneTiles && s.zoneTiles.length > 0 ? { zoneTiles: s.zoneTiles } : {}),
    service: s.service,
    peaks: s.peaks,
    demand: s.demand,
    calendar: s.calendar,
  };
}

/**
 * A deep copy of one plain-data document part (a module, a line).
 *
 * `structuredClone` where the engine has it — every browser this game targets does,
 * and Node has since 17 — and a JSON round-trip otherwise. The JSON path was the
 * only one, and it ran per **module**: 366 of them on the demo station, ~890 KB of
 * stringify and parse on the main thread for every single commit, for a snapshot the
 * player may never return to.
 */
function deepCopy<T>(value: T): T {
  return typeof structuredClone === 'function' ? structuredClone(value) : (JSON.parse(JSON.stringify(value)) as T);
}

export function cloneState(s: StationState): StationState {
  return {
    cityStyle: s.cityStyle,
    ...(s.skyStyle !== undefined ? { skyStyle: s.skyStyle } : {}),
    name: s.name,
    nameEn: s.nameEn,
    seed: s.seed,
    levelBase: s.levelBase,
    storeyHeight: s.storeyHeight,
    floors: s.floors.map((f) => ({ label: f.label, z: f.z })),
    cells: s.cells.map(cloneCell),
    modules: s.modules.map((m) => deepCopy(m)),
    lines: s.lines.map((l) => deepCopy(l)),
    ...(s.groundFaces && s.groundFaces.length > 0 ? { groundFaces: s.groundFaces.map((gf) => ({ ...gf })) } : {}),
    ...(s.zoneTiles && s.zoneTiles.length > 0 ? { zoneTiles: s.zoneTiles.map((zt) => ({ ...zt })) } : {}),
    service: { ...s.service },
    peaks: [{ ...s.peaks[0] }, { ...s.peaks[1] }],
    demand: { workday: { ...s.demand.workday }, offday: { ...s.demand.offday } },
    calendar: { epoch: { ...s.calendar.epoch }, holidays: [...s.calendar.holidays] },
  };
}
