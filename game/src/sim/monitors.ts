import type { Cell, Module, StationData } from './types.ts'
import { packKey } from './types.ts'
import { rotateLocal } from './track.ts'
import { axisStep, moduleRot } from './blockAxis.ts'
import { planEntryAt, stationPlanIndex } from './blockPlans.ts'
import { hangCeilingLocal } from './placement.ts'
import { STOREY_HEIGHT, normalizeLevelBase } from './constants.ts'
import { floorBand, floorHeightAt, floorLabelAt, type FloorDef } from './floors.ts'

export type MonitorModule = Extract<Module, { type: 'monitor' }>
export type CctvModule = Extract<Module, { type: 'cctv' }>
export type CctvVariant = 'bullet' | 'ptz' | 'dome' | 'post'

export const MONITOR_WALL_COLS = 3
export const MONITOR_WALL_ROWS = 4
export const MONITOR_WALL_PANES = MONITOR_WALL_COLS * MONITOR_WALL_ROWS

/** Mounting run shared by placement and the drawn panel (GAME-SPEC §5.7). */
export function monitorCells(m: MonitorModule): Array<[number, number, number]> {
  return Array.from({ length: m.cfg.mount === 'wall' ? 3 : 1 }, (_, i) => {
    const [dx, dy] = rotateLocal(m.rot, i, 0)
    const [nx, ny] = axisStep(m.x, m.y, m.z, m.axis, dx, dy)
    return [nx, ny, m.z]
  })
}

export interface CctvCameraPose {
  readonly moduleId: string
  readonly variant: CctvVariant
  /** Document-space eye position (clear of the camera housing/dome). */
  readonly eye: readonly [number, number, number]
  /** Document-space unit forward direction. */
  readonly forward: readonly [number, number, number]
  /** Horizontal yaw angle in radians (atan2(fy, fx), matching eye-view). */
  readonly yaw: number
  /** Negative downward pitch angle in radians (matching eye-view). */
  readonly pitch: number
  /** Storey band of the room this camera actually views. */
  readonly storeyBandZ: number
  /** Short floor code for security HUD badges (e.g. B2, G, F2). */
  readonly floorCode: string
  /** Deterministic camera index label (e.g. CAM-01). */
  readonly label: string
  /** Number of consecutive clear air cells directly ahead (0..3). */
  readonly clearCells: number
}

export interface MonitorAssignment {
  readonly monitorId: string
  readonly mount: 'wall' | 'ceiling'
  readonly cols: number
  readonly rows: number
  /** Assigned camera per pane slot (null = standby/telemetry tile). */
  readonly slots: ReadonlyArray<CctvCameraPose | null>
}

/** Short floor badge derived from a storey band elevation (metres). */
export function cctvFloorCode(
  bandZ: number,
  levelBase = 0,
  storeyHeight = STOREY_HEIGHT,
  floors?: readonly FloorDef[],
): string {
  if (floors && floors.length > 0) return floorLabelAt(bandZ, floors, levelBase, storeyHeight)
  const step = storeyHeight > 0 ? storeyHeight : STOREY_HEIGHT
  const base = normalizeLevelBase(levelBase, step)
  const rel = bandZ - base
  if (rel < 0) return `B${Math.max(1, Math.round(-rel / step))}`
  if (rel === 0) return 'G'
  return `F${Math.round(rel / step) + 1}`
}

/**
 * Compute the optical eye position, look direction, and room storey band of one CCTV
 * from `CctvModel.ts` geometry so Web and Unity sample the exact same field of view.
 */
export function cctvCameraPose(
  mod: CctvModule,
  cells: readonly Cell[],
  modules: readonly Module[] = [],
  options?: {
    levelBase?: number
    storeyHeight?: number
    floors?: readonly FloorDef[]
    solidKeys?: ReadonlySet<number>
    ceilingLocal?: number
    label?: string
  },
): CctvCameraPose {
  const variant: CctvVariant =
    mod.cfg.variant === 'post' || mod.cfg.variant === 'ptz' || mod.cfg.variant === 'dome'
      ? mod.cfg.variant
      : 'bullet'
  const storeyHeight = options?.storeyHeight ?? STOREY_HEIGHT
  const levelBase = normalizeLevelBase(options?.levelBase, storeyHeight)
  const floors = options?.floors
  const fallbackLocal = floorHeightAt(mod.z, floors, levelBase, storeyHeight) - 1
  const ceiling = variant === 'post'
    ? 4
    : (options?.ceilingLocal ?? hangCeilingLocal(mod, cells, modules, fallbackLocal))
  const underside = mod.z + 1 + ceiling

  let localX = 0
  let localY = 0
  let baseZ = underside
  let downPitch = 0.21
  let advance = 0.26

  if (variant === 'bullet') {
    // Head pivot (-0.05, -0.02, ceiling - 0.37), lens at (0, -0.17, 0) in head tilted +0.21 rad about +X.
    downPitch = 0.21
    localX = -0.05
    localY = -0.02 - 0.17 * Math.cos(downPitch)
    baseZ = underside - 0.37 - 0.17 * Math.sin(downPitch)
    advance = 0.26
  } else if (variant === 'dome') {
    // Flush dome center (0, 0, ceiling - 0.173), radius 0.123, tilted 0.28 rad down.
    downPitch = 0.28
    localX = 0
    localY = 0
    baseZ = underside - 0.173
    advance = 0.24
  } else {
    // PTZ and ground-standing post share buildPtz dome center (-0.04, 0, ceiling - 0.49), radius 0.158.
    downPitch = 0.28
    localX = -0.04
    localY = 0
    baseZ = underside - 0.49
    advance = 0.26
  }

  const rot = moduleRot(mod)
  const [ox, oy] = mod.railOffset ?? [0, 0]
  const cosP = Math.cos(downPitch)
  const sinP = Math.sin(downPitch)
  const eyeLocalX = localX
  const eyeLocalY = localY - advance * cosP
  const eyeZ = baseZ - advance * sinP
  const [rx, ry] = rotateLocal(rot, eyeLocalX, eyeLocalY)
  const [rawFx, rawFy] = rotateLocal(rot, 0, -1)
  const fx = rawFx || 0
  const fy = rawFy || 0
  const eyeX = mod.x + 0.5 + ox + rx
  const eyeY = mod.y + 0.5 + oy + ry
  const forward: readonly [number, number, number] = [fx * cosP, fy * cosP, -sinP]

  const solidKeys = options?.solidKeys
  const planIdx = stationPlanIndex(cells)
  let clearCells = 3
  if (solidKeys || planIdx) {
    const checkZ = Math.floor(eyeZ)
    clearCells = 0
    for (let step = 1; step <= 3; step++) {
      const px = eyeX + fx * step
      const py = eyeY + fy * step
      if (planIdx && planEntryAt(planIdx, px, py, checkZ, 1e-4)) break
      const gx = Math.floor(px), gy = Math.floor(py)
      if (solidKeys && !planIdx?.planByKey.has(packKey(gx, gy, checkZ)) && solidKeys.has(packKey(gx, gy, checkZ))) break
      clearCells = step
    }
  }

  const bandZ = floorBand(Math.floor(eyeZ), floors, levelBase, storeyHeight)
  return {
    moduleId: mod.id,
    variant,
    eye: [eyeX, eyeY, eyeZ],
    forward,
    yaw: Math.atan2(fy, fx),
    pitch: -downPitch,
    storeyBandZ: bandZ,
    floorCode: cctvFloorCode(bandZ, levelBase, storeyHeight, floors),
    label: options?.label ?? 'CAM-01',
    clearCells,
  }
}

/** Build the solid cell lookup used for fast O(1) sightline checks. */
export function buildSolidCellKeySet(cells: readonly Cell[]): Set<number> {
  const keys = new Set<number>()
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!
    if (c.fill === 'solid') keys.add(packKey(c.x, c.y, c.z))
  }
  return keys
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Resolve every CCTV in the station into a deterministic, storey-interleaved catalogue.
 * Cameras with clear forward sightlines are ranked first; cameras are interleaved across
 * storeys so even a single 12-pane monitor wall shows coverage of every station level.
 */
export function buildCctvCatalog(data: Pick<StationData, 'cells' | 'modules' | 'levelBase' | 'storeyHeight' | 'floors'>): CctvCameraPose[] {
  const cctvs: CctvModule[] = []
  for (let i = 0; i < data.modules.length; i++) {
    const mod = data.modules[i]!
    if (mod.type === 'cctv') cctvs.push(mod)
  }
  if (cctvs.length === 0) return []

  const solidKeys = buildSolidCellKeySet(data.cells)
  const levelBase = normalizeLevelBase(data.levelBase, data.storeyHeight)
  const storeyHeight = data.storeyHeight ?? STOREY_HEIGHT

  return buildCctvCatalogFromInputs(cctvs, data.cells, data.modules, {
    levelBase,
    storeyHeight,
    floors: data.floors,
    solidKeys,
  })
}

/**
 * Worker-friendly catalog builder that accepts pre-filtered CCTV modules, an optional
 * precomputed solid-cell key set (only the 3 forward sightline cells per CCTV are needed),
 * and optional precomputed per-CCTV ceiling offsets so background workers never need the
 * full 150k-cell / 76k-module station arrays.
 */
export function buildCctvCatalogFromInputs(
  cctvs: readonly CctvModule[],
  cells: readonly Cell[] = [],
  modules: readonly Module[] = [],
  options?: {
    levelBase?: number
    storeyHeight?: number
    floors?: readonly FloorDef[]
    solidKeys?: ReadonlySet<number>
    ceilingLocals?: ReadonlyMap<string, number>
  },
): CctvCameraPose[] {
  if (cctvs.length === 0) return []
  const storeyHeight = options?.storeyHeight ?? STOREY_HEIGHT
  const levelBase = normalizeLevelBase(options?.levelBase, storeyHeight)
  const floors = options?.floors
  const solidKeys = options?.solidKeys
  const ceilingLocals = options?.ceilingLocals

  // Compute poses in raw order first, then assign deterministic CAM-01..N numbers by storey desc, x, y, id.
  const raw = cctvs.map((mod) => ({
    mod,
    pose: cctvCameraPose(mod, cells, modules, {
      levelBase,
      storeyHeight,
      floors,
      solidKeys,
      ceilingLocal: ceilingLocals?.get(mod.id),
    }),
  }))

  raw.sort((a, b) =>
    (b.pose.storeyBandZ - a.pose.storeyBandZ) ||
    (a.mod.x - b.mod.x) ||
    (a.mod.y - b.mod.y) ||
    (a.mod.z - b.mod.z) ||
    compareStrings(a.mod.id, b.mod.id),
  )

  const numbered: CctvCameraPose[] = raw.map((item, idx) => ({
    ...item.pose,
    label: `CAM-${String(idx + 1).padStart(2, '0')}`,
  }))

  // Partition by storey band, putting clear-sightline cameras ahead of wall-blocked ones
  // and spreading spatially within each storey via bit-reversed / stride order so adjacent
  // panes look at distinct parts of the station rather than the same corridor.
  const byBand = new Map<number, CctvCameraPose[]>()
  for (const cam of numbered) {
    let list = byBand.get(cam.storeyBandZ)
    if (!list) { list = []; byBand.set(cam.storeyBandZ, list) }
    list.push(cam)
  }

  const orderedBands = [...byBand.keys()].sort((a, b) => b - a)
  const queues: CctvCameraPose[][] = orderedBands.map((band) => {
    const list = byBand.get(band)!
    const clear = list.filter((c) => c.clearCells >= 2)
    const partial = list.filter((c) => c.clearCells === 1)
    const blocked = list.filter((c) => c.clearCells === 0)
    return [...spreadOrder(clear), ...spreadOrder(partial), ...blocked]
  })

  // Round-robin interleave across storeys so every 12-pane wall covers all active floors.
  const interleaved: CctvCameraPose[] = []
  let added = true
  let cursor = 0
  while (added) {
    added = false
    for (let b = 0; b < queues.length; b++) {
      const q = queues[b]!
      if (cursor < q.length) {
        interleaved.push(q[cursor]!)
        added = true
      }
    }
    cursor++
  }
  return interleaved
}

/** Deterministic spatial spread: visits first, middle, quarters, etc. instead of adjacent neighbours. */
function spreadOrder<T>(items: readonly T[]): T[] {
  const n = items.length
  if (n <= 2) return [...items]
  const out: T[] = []
  const used = new Uint8Array(n)
  // Pick evenly spaced anchors at dyadic subdivisions (stride n/2, n/4, ...).
  let step = Math.max(1, Math.floor(n / 2))
  while (out.length < n) {
    for (let i = 0; i < n; i += step) {
      if (!used[i]) {
        used[i] = 1
        out.push(items[i]!)
      }
    }
    if (step === 1) break
    step = Math.max(1, Math.floor(step / 2))
  }
  return out
}

/**
 * Assign station CCTVs across all placed `monitor` modules (both 12-pane `wall` banks and
 * 1-pane `ceiling` platform driver monitors).
 *
 * - Adjacent `monitor-wall` panels offset by `wallIndex * 12` so a 3-wall control room displays
 *   36 distinct cameras without repetition.
 * - Each `monitor-ceiling` auto-picks the nearest clear same-storey CCTV (falling back to any
 *   CCTV) so driver monitors show their own platform view.
 */
export function assignMonitorCctvs(
  data: Pick<StationData, 'cells' | 'modules' | 'levelBase' | 'storeyHeight' | 'floors'>,
): { catalog: CctvCameraPose[]; byMonitor: Map<string, MonitorAssignment> } {
  const cctvs: CctvModule[] = []
  const monitors: MonitorModule[] = []
  for (let i = 0; i < data.modules.length; i++) {
    const mod = data.modules[i]!
    if (mod.type === 'cctv') cctvs.push(mod)
    else if (mod.type === 'monitor') monitors.push(mod)
  }
  const solidKeys = cctvs.length > 0 ? buildSolidCellKeySet(data.cells) : undefined
  return assignMonitorCctvsFromInputs({
    cctvs,
    monitors,
    cells: data.cells,
    modules: data.modules,
    levelBase: data.levelBase,
    storeyHeight: data.storeyHeight,
    floors: data.floors,
    solidKeys,
  })
}

/**
 * Worker-friendly monitor assignment using pre-filtered `cctvs`/`monitors` and optional
 * precomputed `solidKeys`/`ceilingLocals`.
 */
export function assignMonitorCctvsFromInputs(input: {
  cctvs: readonly CctvModule[]
  monitors: readonly MonitorModule[]
  cells?: readonly Cell[]
  modules?: readonly Module[]
  levelBase?: number
  storeyHeight?: number
  floors?: readonly FloorDef[]
  solidKeys?: ReadonlySet<number>
  ceilingLocals?: ReadonlyMap<string, number>
}): { catalog: CctvCameraPose[]; byMonitor: Map<string, MonitorAssignment> } {
  const catalog = buildCctvCatalogFromInputs(
    input.cctvs,
    input.cells ?? [],
    input.modules ?? [],
    {
      levelBase: input.levelBase,
      storeyHeight: input.storeyHeight,
      floors: input.floors,
      solidKeys: input.solidKeys,
      ceilingLocals: input.ceilingLocals,
    },
  )
  const byMonitor = new Map<string, MonitorAssignment>()
  const walls: MonitorModule[] = []
  const ceilings: MonitorModule[] = []
  for (let i = 0; i < input.monitors.length; i++) {
    const mod = input.monitors[i]!
    if (mod.cfg.mount === 'wall') walls.push(mod)
    else ceilings.push(mod)
  }

  walls.sort((a, b) =>
    (a.z - b.z) ||
    (a.x - b.x) ||
    (a.y - b.y) ||
    compareStrings(a.id, b.id),
  )

  const totalCams = catalog.length

  for (let wallIndex = 0; wallIndex < walls.length; wallIndex++) {
    const mon = walls[wallIndex]!
    const slots: Array<CctvCameraPose | null> = new Array(MONITOR_WALL_PANES).fill(null)
    if (totalCams > 0) {
      const start = (wallIndex * MONITOR_WALL_PANES) % totalCams
      const count = totalCams >= (wallIndex + 1) * MONITOR_WALL_PANES
        ? Math.min(MONITOR_WALL_PANES, totalCams)
        : Math.max(0, totalCams - wallIndex * MONITOR_WALL_PANES)
      const used = new Set<string>()
      for (let i = 0; i < count; i++) {
        const cam = catalog[(start + i) % totalCams]!
        if (used.has(cam.moduleId)) continue
        used.add(cam.moduleId)
        slots[i] = cam
      }
    }
    byMonitor.set(mon.id, {
      monitorId: mon.id,
      mount: 'wall',
      cols: MONITOR_WALL_COLS,
      rows: MONITOR_WALL_ROWS,
      slots,
    })
  }

  const levelBase = normalizeLevelBase(input.levelBase, input.storeyHeight)
  const storeyHeight = input.storeyHeight ?? STOREY_HEIGHT

  for (const mon of ceilings) {
    const monBand = floorBand(mon.z, input.floors, levelBase, storeyHeight)
    const mx = mon.x + 0.5
    const my = mon.y + 0.5
    // Rank candidates: clear same-storey cameras by distance first, then other same-storey, then other storeys.
    const ranked = catalog.slice().sort((a, b) => {
      const aSame = a.storeyBandZ === monBand ? 0 : 1
      const bSame = b.storeyBandZ === monBand ? 0 : 1
      if (aSame !== bSame) return aSame - bSame
      const aClear = a.clearCells >= 2 ? 0 : a.clearCells === 1 ? 1 : 2
      const bClear = b.clearCells >= 2 ? 0 : b.clearCells === 1 ? 1 : 2
      if (aClear !== bClear) return aClear - bClear
      const da = (a.eye[0] - mx) ** 2 + (a.eye[1] - my) ** 2
      const db = (b.eye[0] - mx) ** 2 + (b.eye[1] - my) ** 2
      return (da - db) || compareStrings(a.moduleId, b.moduleId)
    })
    byMonitor.set(mon.id, {
      monitorId: mon.id,
      mount: 'ceiling',
      cols: 1,
      rows: 1,
      slots: [ranked.length > 0 ? ranked[0]! : null],
    })
  }

  return { catalog, byMonitor }
}
