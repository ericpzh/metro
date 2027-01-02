import { stairLandingJoins, stairLandingShape, stairLandingWalls, stairTurnCells, type StairLandingSpan } from './stairs.ts'
import { canopyPostCells } from './structures.ts'
import { msg } from './i18n.ts'
// The station graph — GAME-SPEC.md §7.2.
//
// Every walkable cell is a node; every placeable thing that moves people is a
// node or a capacity-limited edge. A* runs over the graph, results are cached
// per (from, to, needsClass), and misses go through a per-tick budget so a
// train-borne wave cannot stall the sim (PLAN.md §2.2).

import {
  CONGESTION_CAP,
  CONGESTION_S,
  ESCALATOR_RATE,
  ESCALATOR_SPEED,
  GATE_RATE,
  LIFT_AVOID_LUGGAGE_S,
  LIFT_AVOID_S,
  LIFT_BATCH,
  LIFT_CYCLE,
  MAX_REPATH_PER_TICK,
  PATH_CACHE_MAX,
  RAMP_TURN_LANDING_INSET,
  STAIR_RATE_DOWN,
  STAIR_RATE_UP,
  STAIR_AVOID_S,
  STAIR_SPEED,
  TVM_RATE,
  WALK_SPEED,
  WALKWAY_RATE,
  WALKWAY_SPEED,
  ZONE_LINES_BLOCK,
} from './constants.ts'
import { floorDecorCells } from './floorDecor.ts'
import { isWallAcUnit } from './acUnits.ts'
import { counterCells } from './counters.ts'
import { shelfCells } from './shelves.ts'
import { vendingCells, vendingSpec } from './vendingMachines.ts'
import { hangerPostCells } from './hangers.ts'
import { floorSpeed } from './finishes.ts'
import { roadFootprintCells } from './roads.ts'
import { escalatorInclineRun, escalatorRun, escalatorWallWidth, escalatorWidthOf } from './escalators.ts'
import { exitLandingHeight } from './exitLanding.ts'
import { walkwayCoveredCells } from './walkways.ts'
import { gateAllows, gateDirection, gateHasLane, gateModeOf, gateRotation } from './gates.ts'
import { withGround } from './ground.ts'
import { rampOpeningsInWindow } from './openings.ts'
import { exitDoorCell, exitFloorBounds, exitFootprintCells, exitWallPlanes, isExitHeadHouse, EXIT_H, type ExitWall } from './exits.ts'
import { STOCK, doorCentres, passengerDoorCentres, doorRunOffsets, type StockClass } from './stock.ts'
import { edgeCells, railLocal, railPoint, rotateLocal } from './track.ts'
import { stairLanes, stairTreadTrim, stairTreadWidth, stairFlightSlides, stairFlights, stairLaneMates, stairTurnConnectors } from './stairs.ts'
import { liftFootprintCells, liftLandingRows, liftLevels, liftSizeOf, type LiftDoorConfig } from './lifts.ts'
import { rampMoveClear, rampSegmentCrosses, type RampWall } from './rampCollision.ts'
import { packKey, shapeOf, ZONES, type Cell, type GateDir, type GateMode, type Module, type StationData } from './types.ts'
import { crossingDir, zoneIndex, zoneIndexOf } from './zones.ts'
import { buildZoneTileIndex, effectiveZoneAtPoint } from './zoneTiles.ts'
import { activityStopPlaces, type ActivityStop } from './activityStops.ts'
import { benchSpec } from './benches.ts'
import { roomDoorways, standingDoorway } from './staffDoorways.ts'
import { DOOR_FRAME } from './doors.ts'
import { GLASS_FRAME, glassModuleSpec, glassStandsOnFloor } from './glassPanels.ts'
import { effectiveModuleAlign } from './moduleAlign.ts'
import { axisStep, moduleRot, orientedCell, orientedModuleCell, orientedModulePoint, rotateAxisVector } from './blockAxis.ts'
import {
  cellWorldCentroid,
  cellWorldPolygons,
  overlayPlanIndex,
  planEntryAt,
  polygonsTouchEdge,
  stationPlanIndex,
  type PlanIndex,
} from './blockPlans.ts'

export type ServerKind = 'gate' | 'escalator' | 'walkway' | 'stair' | 'lift' | 'door' | 'stop'

export interface ServerDef {
  id: number
  kind: ServerKind
  label: string
  /** Service rate, pax/s. */
  rate: number
  /** Where the queue forms (a graph node). */
  node: number
  /** Unit normal from the PSD toward the usable platform floor. */
  platformInward?: [number, number]
  /** For vertical modules: the node the agent arrives at. -1 for in-place servers. */
  exitNode: number
  /** Ride time, seconds (vertical modules only). */
  ride: number
  /** Batch size for lifts. */
  batch: number
  /** Fixed cycle time for lifts, seconds. */
  cycle: number
  /** Live queue of agent ids, front = being served. */
  queue: number[]
  cooldown: number
  /** Exclusive customer, held until its entire dwell and release finish. */
  activeCustomer?: number
  stop?: ActivityStop
  /** Paired opposite-direction server id for two-way stair flights. */
  pair?: number
  /** Simulation time the most recent rider entered this server (for opposing-flow detection). */
  lastRideTime?: number
  /** Centre shift, passenger columns and incline profile on a ramp (§5.1); narrow runs are single-file. */
  ramp?: {
    dx: number
    dy: number
    columns: number
    next: number
    fromLift?: number
    toLift?: number
    inset?: number
  }
  served: number
  waitAccum: number
  waitCount: number
  /** Gate policy and the direction a two-way lane is currently committed to. */
  gateMode?: GateMode
  gateRot?: number
  gateReader?: { x: number; y: number }
  lane?: GateDir
  /** A lift's single moving car; absent for every other server. */
  lift?: LiftCar
}

/**
 * The live state of one elevator car. A shaft is a single piece of equipment
 * with one car: it parks at a stop, opens, lets the crowd walk in and out,
 * closes, then travels to the next called floor. Every walkable floor in the
 * column is a stop, and every ordered pair of stops is a graph edge served by
 * this car, so a passenger rides straight from their floor to theirs.
 */
export interface LiftCar {
  /** The shaft's plan cell and the cell z of its two ends. */
  x: number
  y: number
  fromZ: number
  toZ: number
  /** The plan footprint the car serves: 2 = 小 2 × 2, 3 = 大 3 × 3. */
  size: 2 | 3
  /** Placement quarter-turn; the cabin doors face local −y turned by it. */
  rot: number
  /** Optional custom orientation angle in degrees and sub-cell offset. */
  axis?: number
  railOffset?: [number, number]
  /** The piece's per-level door choice, so a `both` level opens both faces. */
  doors?: LiftDoorConfig['doors']
  /** Stop node ids, bottom → top, and their walk-surface heights. */
  stops: number[]
  stopZ: number[]
  /** Stop index the car is parked at (or last left). */
  at: number
  /** Interpolated cabin floor height, in world z. */
  z: number
  /** Moving leg: stop indices and elapsed/total seconds. */
  legFrom: number
  legTo: number
  moveT: number
  moveTotal: number
  /** `idle` → pick a call; `open` doors; `dwell`; `close`; `move`. */
  phase: 'idle' | 'open' | 'dwell' | 'close' | 'move'
  t: number
  /** Door open fraction, 0 shut … 1 fully open, for the renderer. */
  door: number
  /** Passenger ids currently aboard. */
  riders: number[]
}

export interface PlatformEdge {
  id: string
  name: string
  line: string
  dir: string
  side: 'left' | 'right'
  /** Door servers, one per door. */
  doors: number[]
  /** Platform nodes, for crowding metrics. */
  cells: number[]
}

export interface StationGraph {
  version: number
  nodeCount: number
  nodeX: Float32Array
  nodeY: Float32Array
  nodeZ: Float32Array
  /** Floor-finish walk-speed multiplier at each node (§4.3). */
  nodeSpeed: Float32Array
  /** Zone index at each node (§4.5), for trip sampling and the overlay. */
  nodeZone: Uint8Array
  /**
   * The station's own walkable floor, m² — one node is one square metre. The
   * street plane (站外) is excluded, so this is the denominator of the status
   * bar's station-wide crowd level (§7.3).
   */
  stationArea: number
  nodeKey: string[]
  nodeIndex: Map<string, number>
  adjStart: Int32Array
  adjTo: Int32Array
  adjCost: Float32Array
  adjKind: Uint8Array
  adjServer: Int32Array
  servers: ServerDef[]
  serverForNode: Map<number, number>
  /** Walk-through detector nodes and their directed passage vector (`local -y → +y`). */
  screeningDirections: ReadonlyMap<number, readonly [number, number]>
  /** Legal same-floor steps reserved for employees, outside public routing. */
  staffDoorLinks: ReadonlyMap<number, ReadonlyArray<{ to: number; key: string }>>
  /** Passenger collision planes stay in place during a staff crossing. */
  staffDoorWalls: ReadonlyMap<number, readonly RampWall[]>
  platforms: PlatformEdge[]
  /** The same ramp barriers used by routing and continuous crowd movement. */
  rampWalls: RampWall[]
  /** Edge-aligned floor-standing glass curtain walls blocking passenger walking and crowd shoves. */
  glassWalls: RampWall[]
  exits: Array<{ id: string; node: number; name: string }>
  /** Packed `(x, y, z)` floor cells covered by a raised `+0.45 m` exit head-house pad. */
  exitDeckCells: ReadonlySet<number>
  stops: ActivityStop[]
  /** Node grid bounds, for density overlays. */
  minX: number
  minY: number
  maxX: number
  maxY: number
  /** Walkable nodes bucketed by floor height z (for metrics). */
  levelsZ: number[]
  /** Present only when the station includes oriented `plan` cells; resolves world points to graph nodes. */
  planNodeIndex?: PlanIndex
  planNodeByKey?: ReadonlyMap<number, number>
}

/** Resolve a world `(wx, wy)` point at floor height `floorZ` to its graph node, supporting oriented `plan` floors. */
export function walkNodeAtWorld(g: StationGraph, wx: number, wy: number, floorZ: number): number | undefined {
  const planIdx = g.planNodeIndex
  if (!planIdx) return g.nodeIndex.get(cellKey(Math.floor(wx), Math.floor(wy), floorZ))
  const hit = planEntryAt(planIdx, wx, wy, floorZ, 1e-4)
  if (hit) return g.planNodeByKey?.get(hit.key)
  const gx = Math.floor(wx), gy = Math.floor(wy)
  if (planIdx.planByKey.has(packKey(gx, gy, floorZ))) return undefined
  return g.nodeIndex.get(cellKey(gx, gy, floorZ))
}

/** Passengers take shorter steps as they cross the detector threshold. */
export const SCREENING_WALK_FACTOR = 0.55
/**
 * Soft routing-cost discouragement for walking directly alongside platform screen
 * doors (the platform-edge row). Keeps passengers from cruising in a single-file
 * stream against the PSD glass while leaving every edge cell walkable for boarding,
 * alighting, narrow 1 m platforms, and heavy overflow.
 */
export const PSD_EDGE_ALONG_COST = 2.0
export const PSD_EDGE_TOUCH_COST = 1.25

export function psdWalkCostMultiplier(fromPsd: boolean, toPsd: boolean): number {
  if (fromPsd && toPsd) return PSD_EDGE_ALONG_COST
  if (fromPsd || toPsd) return PSD_EDGE_TOUCH_COST
  return 1
}

/** Unit walk-through forward direction of a metal detector (`local -y → +y`, rotated by `rot`). */
export function metalDetectorDirection(rot: number | undefined): readonly [number, number] {
  return rotateLocal(rot, 0, 1)
}

const KIND_WALK = 0
const KIND_ESCALATOR = 1
const KIND_STAIR = 2
const KIND_LIFT = 3
/**
 * A 自动步道's edge. It is a carried ride like an escalator, but **step-free**:
 * the belt is level, so a passenger with a buggy or a wheelchair uses it the way
 * anyone else does. The PathFinder's step-free rule skips the stair and escalator
 * kinds and leaves this one alone.
 */
const KIND_WALKWAY = 4
export const EDGE_KIND = { walk: KIND_WALK, escalator: KIND_ESCALATOR, stair: KIND_STAIR, lift: KIND_LIFT, walkway: KIND_WALKWAY }

export function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`
}

/**
 * The concrete pad an exit head-house lays under itself, as graph-only cells.
 *
 * `generatedGround` leaves the head-house footprint out of the street plane
 * because the model draws that pad (`buildExit`), so the graph has to walk the
 * same floor the player sees. At grade every street cell is valid floor — the
 * pad is not an authored block, and a ground-level entrance must not need one:
 * without these cells an exit standing on the unpaved street had no node at all,
 * so a save's six street entrances built no exits (天河公园). A turning stair's
 * platform gets the same treatment. Authored records win — a solid already walks
 * and a dug void stays a hole — and a run's wellway stays open
 * (`rampOpeningsInWindow`), including the landing cell the run keeps.
 */
function exitFloorCells(cells: readonly Cell[], modules: readonly Module[]): Cell[] {
  if (!modules.some((m) => m.type === 'exit' && isExitHeadHouse(m))) return []
  const authored = new Set(cells.map((c) => cellKey(c.x, c.y, c.z)))
  const out: Cell[] = []
  const added = new Set<string>()
  for (const m of modules) {
    if (m.type !== 'exit' || !isExitHeadHouse(m)) continue
    const b = exitFloorBounds(m)
    const openings = rampOpeningsInWindow(modules, m.z, {
      x0: Math.floor(b.x0),
      x1: Math.ceil(b.x1),
      y0: Math.floor(b.y0),
      y1: Math.ceil(b.y1),
    })
    for (const [x, y, z] of exitFootprintCells(m)) {
      const key = cellKey(x, y, z)
      if (authored.has(key) || added.has(key) || openings.has(`${x},${y}`)) continue
      added.add(key)
      out.push({ x, y, z, fill: 'solid', zone: 'outside' })
    }
  }
  return out
}

/**
 * Build the walk graph.
 *
 * `zoneBarriers` is §4.5's fare line: with it on, a zone boundary is a movement
 * barrier and the only crossing is a gate cell that passes that direction. It
 * defaults to `ZONE_LINES_BLOCK`, which is **off** while the demo's paint is
 * unfinished — an unlabelled cell reads as 无分区, which the fare line counts with
 * the unpaid side, so a painted `paid` patch in unpainted floor is an invisible
 * fare line with no gate on it, and those walled the 动物园 station's circulation
 * in two (see the constant). Pass `true` to test or to run one station with the
 * rule enforced.
 */
/** Exact numeric key supporting half-metre stair landings (`z * 2`), zero string allocation. */
function packHalfKey(x: number, y: number, z: number): number {
  return ((x + 4096) * 8192 + (y + 4096)) * 16384 + Math.round((z + 4096) * 2)
}

export function buildGraph(data: StationData, zoneBarriers = ZONE_LINES_BLOCK): StationGraph {
  // The street is stored inverted (holes, not blocks), so the graph walks the
  // effective list: the window's ground rides along as ordinary solids with
  // default finish and zone, and the module openings stay holes.
  // A turning stair's middle platform is the stair's own model: it lays no block
  // in the document, so its landing cells are handed to the graph as virtual
  // walkable cells, including the five-metre stair's 2.5 m internal landings.
  // An exit head-house's concrete pad is the same kind of model-owned floor.
  const virtualLandings = data.modules.flatMap((m) => {
    if (m.type !== 'stair' || m.cfg.block) return []
    return stairTurnCells(m).map((p) => {
      if (!m.axis) return { ...p, fill: 'solid' as const }
      const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
      return orientedCell(ox, oy, oz, m.axis)
    })
  })
  const all: Cell[] = [...withGround(data.cells, data.modules), ...virtualLandings, ...exitFloorCells(data.cells, data.modules)]
  const solidNum = new Set<number>()
  for (const c of all) if (c.fill === 'solid') solidNum.add(packHalfKey(c.x, c.y, c.z))
  const orientedVirtual = virtualLandings.filter((c) => c.plan !== undefined)
  const basePlanIdx = stationPlanIndex(data.cells)
  const planIdx = orientedVirtual.length > 0 ? overlayPlanIndex(basePlanIdx, orientedVirtual) : basePlanIdx
  const zoneTileIdx = buildZoneTileIndex(data.zoneTiles)
  // Cells that host a gate, and the direction each gate passes. Only a gate
  // whose policy allows the crossing force can cross the zone line here, so a
  // one-way gate is a barrier to the other direction (§4.5). A **doorless**
  // machine is no gate at all: it is left out here, so it crosses no fare line.
  const gateModes = new Map<number, GateMode>()
  for (const m of data.modules) if (m.type === 'gate' && gateHasLane(m)) gateModes.set(packHalfKey(m.x, m.y, m.z), m.cfg.dir)

  // A doorless 闸机 (§4.5) is a machine body on one half of its block with fence
  // on the other, placed to finish a run: there is no lane to walk down, so the
  // cell is not walkable — the crowd goes round it exactly as it goes round a
  // fence, which is what that other half is drawn as.
  const gateWallCells = new Set<number>()
  for (const m of data.modules) if (m.type === 'gate' && !gateHasLane(m)) gateWallCells.add(packHalfKey(m.x, m.y, m.z))

  // A booth's desk rings the whole floor, so the staff area is not walkable:
  // the crowd is served from outside the counter. Excluding the footprint keeps
  // the graph honest without a solid voxel base (the desk is a thin model).
  const boothCells = new Set<number>()
  // Furniture interiors are terminal destinations, never shortcuts through a
  // seat, basin or cubicle wall. Their front floor remains the only access.
  const fixtureAccess = new Map<number, number>()
  for (const m of data.modules) if (m.type==='bench'||m.type==='cubicle'||m.type==='sink') {
    const slots=m.type==='bench'?benchSpec(m.cfg.variant).w:1
    for(let slot=0;slot<slots;slot++) {
      const [dx,dy]=rotateLocal(m.rot,slot,0),[fx,fy]=rotateLocal(m.rot,0,m.type==='cubicle'?-1:1)
      const [bx,by]=axisStep(m.x,m.y,m.z,m.axis,dx,dy)
      const [ax,ay]=axisStep(bx,by,m.z,m.axis,fx,fy)
      fixtureAccess.set(packHalfKey(bx,by,m.z),packHalfKey(ax,ay,m.z))
    }
  }
  for (const m of data.modules) {
    if (m.type !== 'booth') continue
    const w = (m as { w?: number }).w ?? 1
    const h = (m as { h?: number }).h ?? 1
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        const [bx, by] = m.axis ? axisStep(m.x, m.y, m.z, m.axis, dx, dy) : [m.x + dx, m.y + dy]
        boothCells.add(packHalfKey(bx, by, m.z))
      }
    }
  }

  // Pre-collect cells occupied by standing doors so co-located floor-standing
  // glass curtain walls leave the doorway open (mirrors sim/walkMode.ts).
  const doorCells = new Set<number>()
  for (const m of data.modules) {
    if (m.type !== 'door') continue
    for (const [dx, dy] of standingDoorway(m).cells) doorCells.add(packHalfKey(dx, dy, m.z))
  }

  // A fence (围栏, §5.2) is a 1 m thin panel through the middle of its block:
  // the cell it stands on is not walkable, so a fence run plus the gate row it
  // plugs into divides the floor into areas the crowd can only cross at a gate.
  // Floor-standing glass curtain walls (`glassStandsOnFloor`) aligned to the
  // cell centre also block their cell; edge-aligned curtain walls emit thin
  // wall planes (`glassWalls`) below so floor on both sides remains walkable.
  const fenceCells = new Set<number>()
  const glassWalls: RampWall[] = []
  for (const m of data.modules) {
    if (m.type === 'tvm') fenceCells.add(packHalfKey(m.x, m.y, m.z))
    if (m.type === 'vending') for (const [x, y] of vendingCells(m)) fenceCells.add(packHalfKey(x, y, m.z))
    if (m.type === 'checkout' || m.type === 'shelf') {
      const footprint = m.type === 'checkout' ? counterCells(m) : shelfCells(m)
      for (const [x, y, z] of footprint) fenceCells.add(packHalfKey(x, y, z))
    }
    if (m.type === 'road') {
      for (const [x, y] of roadFootprintCells(m)) fenceCells.add(packHalfKey(x, y, m.z))
    }
    if (m.type === 'pillar') {
      for (let z = m.z; z < m.z + m.cfg.height; z++) fenceCells.add(packHalfKey(m.x, m.y, z))
    }
    if (m.type === 'roof' && m.cfg.variant === 'canopy') for (const [x, y] of canopyPostCells(m)) fenceCells.add(packHalfKey(x, y, m.z))
    if (m.type === 'hanger') for (const [x, y] of hangerPostCells(m)) fenceCells.add(packHalfKey(x, y, m.z))
    // A solid stair block fills the anchor's headroom; its flight connects the
    // neighbouring lower and upper floors instead of walking through its body.
    if (m.type === 'stair' && m.cfg.block) fenceCells.add(packHalfKey(m.x, m.y, m.z))
    // A 树木 deliberately fences nothing: it is planting, not structure, so the
    // crowd walks through its tile like every other street prop (§9.5, and the
    // `sim/decorInert.ts` classification that decides whether a placement may
    // skip this rebuild). Its trunk still collides for *equipment* placement.
    if ((m.type === 'ac-unit' && !isWallAcUnit(m.cfg)) || m.type === 'electrical-cabinet' || m.type === 'xray-scanner' ||
      (m.type === 'desk' && m.cfg.variant === 'screening')) {
      for (const [x, y] of floorDecorCells(m)) fenceCells.add(packHalfKey(x, y, m.z))
    }
    if (m.type === 'glass') {
      const spec = glassModuleSpec(m.cfg.variant, m.cfg.curtainHeight)
      if (!glassStandsOnFloor(spec)) continue
      const run = m.w > 0 ? m.w : spec.w
      const centered = effectiveModuleAlign(m) === 'center'
      const rot = moduleRot(m)
      const [ndx, ndy] = rotateLocal(rot, 0, -1)
      const [ox, oy] = m.railOffset ?? [0, 0]
      const inset = GLASS_FRAME.depth / 2
      const z1 = m.z + Math.max(0, Math.ceil(spec.h) - 1)
      for (let i = 0; i < run; i++) {
        const [rx, ry] = rotateLocal(m.rot, i, 0)
        const [gx, gy] = axisStep(m.x, m.y, m.z, m.axis, rx, ry)
        const gk = packHalfKey(gx, gy, m.z)
        if (doorCells.has(gk)) continue
        if (centered) {
          fenceCells.add(gk)
        } else {
          const [wrx, wry] = rotateLocal(rot, i, 0)
          const middleX = m.x + 0.5 + ox + wrx + ndx * (0.5 - inset)
          const middleY = m.y + 0.5 + oy + wry + ndy * (0.5 - inset)
          glassWalls.push({
            ax: middleX - ndy * 0.5,
            ay: middleY + ndx * 0.5,
            bx: middleX + ndy * 0.5,
            by: middleY - ndx * 0.5,
            z0: m.z,
            z1,
            inwardX: 0,
            inwardY: 0,
          })
        }
      }
      continue
    }
    if (m.type !== 'fence' && (m.type !== 'psd-end' || m.cfg.variant === 'cover')) continue
    fenceCells.add(packHalfKey(m.x, m.y, m.z))
  }

  // A lift is a shaft: every footprint cell (2 × 2 小, 3 × 3 大) is cabin interior
  // and is not walkable. The only boarding cells are the floor tiles in front of
  // the door opening (`liftLandingCells`), so the crowd enters and leaves through
  // the door the model draws — never through a side or back wall.
  const liftCells = new Set<number>()
  for (const m of data.modules) {
    if (m.type !== 'lift') continue
    for (const [x, y] of liftFootprintCells(m)) {
      liftCells.add(packHalfKey(x, y, m.z))
    }
  }

  // A 自动步道 carries people along its level belt, so the belt's interior is not
  // walkable: only the two landings are, and the crowd must **ride** between them
  // (`walkwayCoveredCells`). Its side balustrades already stop anyone stepping on
  // from the side; this stops the crowd from walking the belt's own length
  // instead of standing on it. The landings stay nodes, so the ride has two ends.
  const walkwayCells = new Set<number>()
  for (const m of data.modules) {
    if (m.type !== 'walkway') continue
    for (const p of walkwayCoveredCells(m)) {
      const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
      walkwayCells.add(packHalfKey(ox, oy, oz))
    }
  }

  // Walkable = a solid cell with nothing solid directly above it.
  const nodeIndex = new Map<string, number>()
  const nodeByNum = new Map<number, number>()
  const planNodeByKey = planIdx ? new Map<number, number>() : undefined
  const keys: string[] = []
  const cellXs: number[] = []
  const cellYs: number[] = []
  const nodeNumKeys: number[] = []
  const nodeCells: Cell[] = []
  const xs: number[] = []
  const ys: number[] = []
  const zs: number[] = []
  const sps: number[] = []
  const zns: number[] = []
  const levelSet = new Set<number>()
  // The station's own floor, in m² — one node is one square metre. The street
  // plane wears 站外 (`outside`) and is not the station (§4.1), so it is left
  // out: it covers the whole ground window and would drown a station-wide
  // density reading in pavement.
  let stationArea = 0
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const c of all) {
    if (c.fill !== 'solid') continue
    if (c.patches && c.patches.length === 0) continue
    const nk = packHalfKey(c.x, c.y, c.z)
    if (nodeByNum.has(nk)) continue
    let cx: number, cy: number
    if (c.plan) {
      const unpatched = !c.patches && !(c.tags?.length && shapeOf(c))
      if (unpatched) {
        const aboveSame = planIdx?.planByKey.get(packKey(c.x, c.y, c.z + 1))
        if (aboveSame && (aboveSame.axis ?? 0) === (c.axis ?? 0) && !aboveSame.patches && !(aboveSame.tags?.length && shapeOf(aboveSame))) {
          continue
        }
        cx = c.x + (c.plan[0] + c.plan[4]) * 0.5
        cy = c.y + (c.plan[1] + c.plan[5]) * 0.5
      } else {
        const pt = cellWorldCentroid(c)
        cx = pt[0]; cy = pt[1]
      }
      if (planEntryAt(planIdx, cx, cy, c.z + 1, 1e-4)) continue
      const ax = Math.floor(cx), ay = Math.floor(cy)
      if (!planIdx?.planByKey.has(packKey(ax, ay, c.z + 1)) && solidNum.has(packHalfKey(ax, ay, c.z + 1))) continue
    } else {
      cx = c.x + 0.5
      cy = c.y + 0.5
      if (planIdx?.hasPlanNear(c.x, c.y, c.z + 1)) {
        if (planEntryAt(planIdx, cx, cy, c.z + 1, 1e-4)) continue
        if (!planIdx.planByKey.has(packKey(c.x, c.y, c.z + 1)) && solidNum.has(packHalfKey(c.x, c.y, c.z + 1))) continue
      } else {
        if (solidNum.has(packHalfKey(c.x, c.y, c.z + 1))) continue
      }
    }
    // A floor finish is gameplay (§4.3): a track bed has speed 0 and is not a
    // node at all, so agents cannot route onto the rails.
    const speed = floorSpeed(c)
    if (speed <= 0) continue
    if (boothCells.has(nk)) continue
    if (fenceCells.has(nk)) continue
    if (gateWallCells.has(nk)) continue
    if (liftCells.has(nk)) continue
    if (walkwayCells.has(nk)) continue
    const id = keys.length
    const key = cellKey(c.x, c.y, c.z)
    nodeIndex.set(key, id)
    nodeByNum.set(nk, id)
    if (planNodeByKey && c.plan) planNodeByKey.set(packKey(c.x, c.y, c.z), id)
    keys.push(key)
    nodeNumKeys.push(nk)
    cellXs.push(c.x)
    cellYs.push(c.y)
    nodeCells.push(c)
    xs.push(cx)
    ys.push(cy)
    zs.push(c.z + 1)
    sps.push(speed)
    const zone = zoneTileIdx
      ? zoneIndex(effectiveZoneAtPoint(zoneTileIdx, cx, cy, c.z, c.zone))
      : zoneIndexOf(c)
    zns.push(zone)
    if (ZONES[zone] !== 'outside') stationArea++
    levelSet.add(c.z)
    if (c.x < minX) minX = c.x
    if (c.y < minY) minY = c.y
    if (c.x > maxX) maxX = c.x
    if (c.y > maxY) maxY = c.y
  }

  const nodeCount = keys.length
  const nodeCellX = Int32Array.from(cellXs)
  const nodeCellY = Int32Array.from(cellYs)
  const nodeX = new Float32Array(nodeCount)
  const nodeY = new Float32Array(nodeCount)
  const nodeZ = new Float32Array(nodeCount)
  const nodeSpeed = new Float32Array(nodeCount)
  const nodeZone = new Uint8Array(nodeCount)
  for (let i = 0; i < nodeCount; i++) {
    nodeX[i] = xs[i]
    nodeY[i] = ys[i]
    nodeZ[i] = zs[i]
    nodeSpeed[i] = sps[i]
    nodeZone[i] = zns[i]
  }

  const servers: ServerDef[] = []
  const serverForNode = new Map<number, number>()
  let edgeCap = Math.max(256, nodeCount * 8)
  let edgeCount = 0
  let edgeFrom = new Int32Array(edgeCap)
  let edgeTo = new Int32Array(edgeCap)
  let edgeCost = new Float32Array(edgeCap)
  let edgeKind = new Uint8Array(edgeCap)
  let edgeServer = new Int32Array(edgeCap)
  const pushEdge = (from: number, to: number, cost: number, kind: number, server: number): void => {
    if (edgeCount === edgeCap) {
      edgeCap *= 2
      const nf = new Int32Array(edgeCap); nf.set(edgeFrom); edgeFrom = nf
      const nt = new Int32Array(edgeCap); nt.set(edgeTo); edgeTo = nt
      const nc = new Float32Array(edgeCap); nc.set(edgeCost); edgeCost = nc
      const nk2 = new Uint8Array(edgeCap); nk2.set(edgeKind); edgeKind = nk2
      const ns = new Int32Array(edgeCap); ns.set(edgeServer); edgeServer = ns
    }
    edgeFrom[edgeCount] = from
    edgeTo[edgeCount] = to
    edgeCost[edgeCount] = cost
    edgeKind[edgeCount] = kind
    edgeServer[edgeCount] = server
    edgeCount++
  }
  const platforms: PlatformEdge[] = []
  const exits: Array<{ id: string; node: number; name: string }> = []
  const stops: ActivityStop[] = []

  const addServer = (s: Omit<ServerDef, 'id' | 'queue' | 'cooldown' | 'served' | 'waitAccum' | 'waitCount'>): number => {
    const id = servers.length
    servers.push({ ...s, id, queue: [], cooldown: 0, served: 0, waitAccum: 0, waitCount: 0, lane: s.lane ?? 0 })
    return id
  }

  // Exit head-houses are solid: the crowd crosses at the street opening and
  // never through the glass sides or the back wall. Bucket by z so underground
  // levels skip exit wall tests in O(1).
  const exitWallsByZ = new Map<number, ExitWall[]>()
  for (const m of data.modules) {
    if (m.type !== 'exit' || m.cfg.headHouse === false) continue
    const walls = exitWallPlanes(m)
    for (let ez = Math.floor(m.z); ez <= Math.ceil(m.z + EXIT_H); ez++) {
      let list = exitWallsByZ.get(ez)
      if (!list) exitWallsByZ.set(ez, list = [])
      for (const wall of walls) list.push(wall)
    }
  }
  const crossesExitWall = (x: number, y: number, nx: number, ny: number, z: number): boolean => {
    const list = exitWallsByZ.get(Math.floor(z))
    if (!list) return false
    for (let i = 0; i < list.length; i++) {
      const w = list[i]
      if (w.axis === 'x') {
        if ((x - w.at) * (nx - w.at) >= 0) continue
        const cy = y + ((w.at - x) / (nx - x)) * (ny - y)
        if (cy > w.min && cy < w.max) return true
      } else {
        if ((y - w.at) * (ny - w.at) >= 0) continue
        const cx = x + ((w.at - y) / (ny - y)) * (nx - x)
        if (cx > w.min && cx < w.max) return true
      }
    }
    return false
  }

  // A ramp's balustrade is a barrier too (§5.4): the side glass is not a door.
  // A walk edge across either side plane is dropped, so the crowd enters and
  // leaves at the landing tile *along* the run and never steps through the
  // glass. The planes are the run centreline offset by the balustrade half-
  // width, extended a little past each landing so the side edge that shares the
  // landing's row actually crosses it.
  //
  // **A balustrade is a barrier for the storeys its run climbs, and no others.**
  // The plane carries the block levels of the flight it belongs to, because a
  // run is 4 m of glass in the air: without that, the escalator pair from the
  // street to B1 also walled the concourse two storeys below at the same plan
  // position, and a floor plate read as an archipelago of islands the crowd
  // could only hop between by riding the one ramp that happened to fit.
  const rampWalls: RampWall[] = []
  const crowdRampWalls: RampWall[] = []
  for (const m of data.modules) {
    if (m.type !== 'escalator' && m.type !== 'stair' && m.type !== 'walkway') continue
    // A stair may turn: every flight gets its own side walls, so the crowd
    // boards each flight along its run and never through the glass. Lanes of one
    // wide flight (`sameFlight`) have no rail between them, so that side carries
    // no wall either — the crowd may step between lanes at the landings. Two
    // stairs placed separately keep their rails *and* their walls: their steps
    // meet, but you cannot walk from one to the other.
    const segs = m.type === 'stair' ? stairFlights(m) : [escalatorRun(m)]
    // A stair flight's body may stand off its own walking line (a switchback's
    // flush return run): the balustrade the crowd walks along is the one drawn
    // beside those treads, not the one beside the cell its landings sit on.
    const slides = m.type === 'stair' ? stairFlightSlides(m) : []
    const half = m.type === 'stair' ? stairTreadWidth(m) / 2 : escalatorWallWidth(m) / 2
    const laneMates = m.type === 'stair' ? stairLaneMates(data.modules, m) : []
    // The flight ends that meet an **interior turn landing** of the same stair.
    // A balustrade stops dead at the flight there: the crowd has to walk the
    // half-landing from one flight to the next, and a wall over-running the end
    // (as it must at an outer landing, where it stops the crowd cutting the
    // corner off the run) would cut the landing's own cells apart and seal a
    // switchback's two flights away from each other.
    const turnEnds = new Set<string>()
    if (m.type === 'stair') {
      for (const { a, b } of stairTurnConnectors(m)) {
        turnEnds.add(cellKey(a.x, a.y, a.z))
        turnEnds.add(cellKey(b.x, b.y, b.z))
      }
    }
    for (const [i, seg] of segs.entries()) {
      const slide = slides[i] ?? { dx: 0, dy: 0 }
      const dx = seg.to.x - seg.from.x
      const dy = seg.to.y - seg.from.y
      const L = Math.hypot(dx, dy)
      if (L < 1e-6) continue // a vertical run (a lift column) has no sides to cross
      const EXT = 0.6
      const extFrom = turnEnds.has(cellKey(seg.from.x, seg.from.y, seg.from.z)) ? 0 : EXT
      const extTo = turnEnds.has(cellKey(seg.to.x, seg.to.y, seg.to.z)) ? 0 : EXT
      // Orient low -> high so sloped balustrades clip cleanly to each floor band
      // they actually pierce (headroom <= 2.2 m), never projecting invisible walls
      // across solid upper floor behind a ramp or high-headroom floor beneath it.
      const swap = seg.from.z > seg.to.z
      const lowX = (swap ? seg.to.x : seg.from.x) + 0.5 + slide.dx
      const lowY = (swap ? seg.to.y : seg.from.y) + 0.5 + slide.dy
      const lowZ = swap ? seg.to.z : seg.from.z
      const highZ = swap ? seg.from.z : seg.to.z
      const ux = (swap ? -dx : dx) / L
      const uy = (swap ? -dy : dy) / L
      const extLow = swap ? extTo : extFrom
      const extHigh = swap ? extFrom : extTo
      const rise = highZ - lowZ
      const sliceFloors: number[] = []
      if (rise <= 1e-6) {
        sliceFloors.push(lowZ)
      } else {
        const seenZ = new Set<number>([lowZ, highZ])
        for (const fz of levelSet) {
          if (fz >= lowZ && fz <= highZ) seenZ.add(fz)
        }
        for (const fz of [...seenZ].sort((a, b) => a - b)) sliceFloors.push(fz)
      }
      const RAMP_WALL_HEIGHT_BAND = 2.2
      for (const s of [1, -1]) {
        if (laneMates.some((mate) => mate.sameFlight && Math.sign(mate.step[0] * -uy + mate.step[1] * ux) === s)) continue
        const ox = -uy * half * s
        const oy = ux * half * s
        for (const fz of sliceFloors) {
          const t0 = rise <= 1e-6 ? 0 : Math.max(0, (fz - RAMP_WALL_HEIGHT_BAND - lowZ) / rise)
          const t1 = rise <= 1e-6 ? 1 : Math.min(1, (fz + RAMP_WALL_HEIGHT_BAND - lowZ) / rise)
          if (t1 <= t0 + 1e-6) continue
          const d0 = t0 * L - (t0 === 0 ? extLow : 0)
          const d1 = t1 * L + (t1 === 1 ? extHigh : 0)
          const [wax, way] = orientedModulePoint(m, lowX + ux * d0 + ox, lowY + uy * d0 + oy)
          const [wbx, wby] = orientedModulePoint(m, lowX + ux * d1 + ox, lowY + uy * d1 + oy)
          const [inX, inY] = rotateAxisVector(m.axis, uy * s, -ux * s)
          const [wux, wuy] = rotateAxisVector(m.axis, ux, uy)
          const wall: RampWall = {
            ax: wax,
            ay: way,
            bx: wbx,
            by: wby,
            z0: fz,
            z1: fz,
            inwardX: inX,
            inwardY: inY,
          }
          rampWalls.push(wall)
          // The interior landing is a free half tile (§5.1), unlike an outer
          // landing with projecting newels. Keep body clearance off its crossing.
          const startInset = t0 === 0 && extLow === 0 ? RAMP_TURN_LANDING_INSET : 0
          const endInset = t1 === 1 && extHigh === 0 ? RAMP_TURN_LANDING_INSET : 0
          crowdRampWalls.push({ ...wall,
            ax: wall.ax + wux * startInset, ay: wall.ay + wuy * startInset,
            bx: wall.bx - wux * endInset, by: wall.by - wuy * endInset,
          })
        }
      }
    }
  }
  const crossesRampWall = (x: number, y: number, nx: number, ny: number, z: number): boolean =>
    rampSegmentCrosses(rampWalls, x, y, nx, ny, z)
  const crossesGlassWall = (x: number, y: number, nx: number, ny: number, z: number): boolean =>
    rampSegmentCrosses(glassWalls, x, y, nx, ny, z)

  // Interior stair landings only open horizontally onto joined neighbour stair
  // landings (`stairLandingJoins`) or solid floor/wall edges (`stairLandingWalls`);
  // every other perimeter cell carries a balustrade and cannot be stepped across.
  const blockedLandingSeam = new Set<string>()
  const spanHasCell = (spans: readonly StairLandingSpan[], c: number): boolean =>
    spans.some((s) => c >= s.lo && c < s.hi)
  const blockLandingSeam = (ax: number, ay: number, bx: number, by: number, z: number): void => {
    blockedLandingSeam.add(`${ax},${ay}|${bx},${by}|${z}`)
    blockedLandingSeam.add(`${bx},${by}|${ax},${ay}|${z}`)
  }
  for (const m of data.modules) {
    if (m.type !== 'stair' || m.cfg.block) continue
    const flights = stairFlights(m)
    if (flights.length < 2) continue
    for (let i = 0; i + 1 < flights.length; i++) {
      const shape = stairLandingShape(m, i)
      const cx0 = Math.floor(shape.x0 + 1e-6)
      const cx1 = Math.ceil(shape.x1 - 1e-6)
      const cy0 = Math.floor(shape.y0 + 1e-6)
      const cy1 = Math.ceil(shape.y1 - 1e-6)
      const joins = stairLandingJoins(data.modules, m, i)
      const walls = Number.isInteger(shape.z) ? stairLandingWalls(data.cells, m, i) : { n: false, s: false, w: false, e: false }
      const blockOrientedSeam = (ax: number, ay: number, bx: number, by: number, z: number): void => {
        const [oax, oay] = orientedModuleCell(m, ax, ay, z)
        const [obx, oby] = orientedModuleCell(m, bx, by, z)
        blockLandingSeam(oax, oay, obx, oby, z)
      }
      for (let x = cx0; x < cx1; x++) {
        if (!walls.n && !spanHasCell(joins.n, x)) blockOrientedSeam(x, cy1 - 1, x, cy1, shape.z)
        if (!walls.s && !spanHasCell(joins.s, x)) blockOrientedSeam(x, cy0, x, cy0 - 1, shape.z)
      }
      for (let y = cy0; y < cy1; y++) {
        if (!walls.e && !spanHasCell(joins.e, y)) blockOrientedSeam(cx1 - 1, y, cx1, y, shape.z)
        if (!walls.w && !spanHasCell(joins.w, y)) blockOrientedSeam(cx0, y, cx0 - 1, y, shape.z)
      }
    }
  }

  const screeningDirections = new Map<number, readonly [number, number]>()
  for (const module of data.modules) {
    if (module.type !== 'metal-detector') continue
    const node = nodeIndex.get(cellKey(module.x, module.y, module.z))
    if (node !== undefined) screeningDirections.set(node, metalDetectorDirection(moduleRot(module)))
  }

  // Every lane-bearing turnstile enforces its physical lane axis so passengers
  // never cut sideways through stainless cabinets; one-way gates additionally
  // restrict travel to their signed direction (`in`: local -y -> +y, `out`: +y -> -y).
  // Legacy/synthetic two-way fixtures that omit `rot` with a perpendicular fare line
  // keep their crossing axis (`resolveGateAxes` parity with `sim/gateQueue.ts`).
  const gateDirections = new Map<number, { fx: number; fy: number; oneWay: boolean }>()
  for (const module of data.modules) {
    if (module.type !== 'gate' || !gateHasLane(module)) continue
    const node = nodeIndex.get(cellKey(module.x, module.y, module.z))
    if (node === undefined) continue
    const rot = moduleRot({ rot: gateRotation(module, data.cells), axis: module.axis })
    const dir = gateDirection(rot, module.cfg.dir)
    if (dir) {
      gateDirections.set(node, { fx: dir[0], fy: dir[1], oneWay: true })
    } else {
      const [fx, fy] = rotateLocal(rot, 0, 1)
      gateDirections.set(node, { fx, fy, oneWay: false })
    }
  }
  const gateAllowsStep = (g: { fx: number; fy: number; oneWay: boolean }, dx: number, dy: number): boolean => {
    const len = Math.hypot(dx, dy)
    if (len < 1e-4) return false
    const dot = (dx * g.fx + dy * g.fy) / len
    return g.oneWay ? dot > 0.7 : Math.abs(dot) > 0.7
  }

  const doorThresholds = new Map<number, Map<number, string>>()
  const staffDoorLinks = new Map<number, Array<{ to: number; key: string }>>()
  const staffDoorWalls = new Map<number, RampWall[]>()
  const addDoorThreshold = (
    key: string,
    x: number,
    y: number,
    z: number,
    rot: number | undefined,
    inset: number,
    axis?: number,
    railOffset?: [number, number],
  ): void => {
    const fullRot = moduleRot({ rot, axis })
    const [dx, dy] = rotateLocal(fullRot, 0, -1)
    const [ox, oy] = railOffset ?? [0, 0]
    const middleX = x + .5 + ox + dx * (.5 - inset), middleY = y + .5 + oy + dy * (.5 - inset)
    let walls = staffDoorWalls.get(z)
    if (!walls) staffDoorWalls.set(z, walls = [])
    walls.push({ ax: middleX - dy * .5, ay: middleY + dx * .5, bx: middleX + dy * .5, by: middleY - dx * .5,
      z0: z, z1: z, inwardX: 0, inwardY: 0 })
    const [sdx, sdy] = rotateLocal(rot, 0, -1)
    const [outX, outY] = axisStep(x, y, z, axis, sdx, sdy)
    const inside = nodeIndex.get(cellKey(x, y, z)), outside = nodeIndex.get(cellKey(outX, outY, z))
    if (inside === undefined || outside === undefined) return
    for (const [from, to] of [[inside, outside], [outside, inside]]) {
      let links = doorThresholds.get(from)
      if (!links) doorThresholds.set(from, links = new Map())
      links.set(to, key)
    }
  }
  for (const mod of data.modules) {
    if (mod.type === 'door') {
      const door = standingDoorway(mod)
      for (const [x, y] of door.cells) addDoorThreshold(door.key, x, y, mod.z, mod.rot, DOOR_FRAME.postDepth / 2, mod.axis, mod.railOffset)
    } else if (mod.type === 'shop' && mod.cfg.kind === 'office') {
      for (const door of roomDoorways(mod)) {
        for (const [x, y] of door.cells) addDoorThreshold(door.key, x, y, mod.z, door.rot, 0)
      }
    }
  }

  // Collect platform-edge (PSD safety-strip) walk nodes so walk edges along or
  // touching the PSD carry a soft routing-cost discouragement without banning
  // access for boarding, alighting, narrow platforms, or overflow crowds.
  const psdEdgeFlag = new Uint8Array(nodeCount)
  for (const m of data.modules) {
    if (m.type !== 'platform-edge') continue
    for (const [ex, ey] of edgeCells(m)) {
      const n = nodeByNum.get(packHalfKey(ex, ey, m.z))
      if (n !== undefined) psdEdgeFlag[n] = 1
    }
  }
  const hasScreening = screeningDirections.size > 0
  const hasGateDirs = gateDirections.size > 0
  const hasFixtureAccess = fixtureAccess.size > 0
  const hasBlockedSeams = blockedLandingSeam.size > 0
  const hasDoorThresholds = doorThresholds.size > 0
  const hasExitWalls = exitWallsByZ.size > 0
  const hasGlassWalls = glassWalls.length > 0
  const hasRampWalls = rampWalls.length > 0
  const hasCrowdRampWalls = crowdRampWalls.length > 0

  // Flat per-level dense Int32Array node grid for O(1) zero-hash neighbour lookup
  // when coordinates lie inside a bounded footprint (falls back to nodeByNum otherwise).
  const gridW = Number.isFinite(minX) ? (maxX - minX + 1) : 0
  const gridH = Number.isFinite(minY) ? (maxY - minY + 1) : 0
  const useDenseGrid = gridW > 0 && gridH > 0 && gridW * gridH <= 262144
  const nodeGridByZ2 = useDenseGrid ? new Map<number, Int32Array>() : null
  if (nodeGridByZ2) {
    const stride = gridW * gridH
    for (let i = 0; i < nodeCount; i++) {
      const z2 = Math.round((nodeZ[i] - 1) * 2)
      let g = nodeGridByZ2.get(z2)
      if (!g) {
        g = new Int32Array(stride)
        g.fill(-1)
        nodeGridByZ2.set(z2, g)
      }
      g[(nodeCellX[i] - minX) + (nodeCellY[i] - minY) * gridW] = i
    }
  }
  const nodeAt = (x: number, y: number, z: number, grid?: Int32Array): number | undefined => {
    if (grid) {
      const lx = x - minX, ly = y - minY
      if (lx >= 0 && lx < gridW && ly >= 0 && ly < gridH) {
        const id = grid[lx + ly * gridW]
        return id >= 0 ? id : undefined
      }
      return undefined
    }
    return nodeByNum.get(packHalfKey(x, y, z))
  }

  // Coarse 8 m wall-proximity bitmap per floor z: 95%+ of walk edges are far
  // from every ramp/glass/exit wall and skip all 4 wall checks in 1 lookup.
  const WALL_CELL = 8
  const wallNearByZ = new Map<number, Set<number>>()
  const markWallNear = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number): void => {
    const gx0 = Math.floor((Math.min(x0, x1) - 1.2) / WALL_CELL)
    const gx1 = Math.floor((Math.max(x0, x1) + 1.2) / WALL_CELL)
    const gy0 = Math.floor((Math.min(y0, y1) - 1.2) / WALL_CELL)
    const gy1 = Math.floor((Math.max(y0, y1) + 1.2) / WALL_CELL)
    for (let z = Math.floor(z0); z <= Math.ceil(z1); z++) {
      let set = wallNearByZ.get(z)
      if (!set) wallNearByZ.set(z, set = new Set())
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          set.add(((gx + 4096) << 13) | (gy + 4096))
        }
      }
    }
  }
  for (const w of rampWalls) markWallNear(w.ax, w.ay, w.bx, w.by, w.z0, w.z1)
  for (const w of crowdRampWalls) markWallNear(w.ax, w.ay, w.bx, w.by, w.z0, w.z1)
  for (const w of glassWalls) markWallNear(w.ax, w.ay, w.bx, w.by, w.z0, w.z1)
  for (const [ez, list] of exitWallsByZ) {
    for (const w of list) {
      if (w.axis === 'x') markWallNear(w.at, w.min, w.at, w.max, ez, ez)
      else markWallNear(w.min, w.at, w.max, w.at, ez, ez)
    }
  }
  const hasAnyWallNear = (x: number, y: number, nx: number, ny: number, z: number): boolean => {
    const set = wallNearByZ.get(Math.floor(z))
    if (!set) return false
    const gx = Math.floor((x + nx) * 0.5 / WALL_CELL)
    const gy = Math.floor((y + ny) * 0.5 / WALL_CELL)
    return set.has(((gx + 4096) << 13) | (gy + 4096))
  }

  const tryAddWalkEdge = (i: number, j: number): void => {
    const z = nodeZ[i] - 1
    const wdx = nodeX[j] - nodeX[i], wdy = nodeY[j] - nodeY[i]
    const dist = Math.hypot(wdx, wdy)
    if (dist < 1e-4) return
    const fromScreen = hasScreening ? screeningDirections.get(i) : undefined
    const toScreen = hasScreening ? screeningDirections.get(j) : undefined
    if ((fromScreen && (wdx * fromScreen[0] + wdy * fromScreen[1]) / dist < 0.7) ||
      (toScreen && (wdx * toScreen[0] + wdy * toScreen[1]) / dist < 0.7)) return
    if (hasGateDirs) {
      const fromGate = gateDirections.get(i), toGate = gateDirections.get(j)
      if ((fromGate && !gateAllowsStep(fromGate, wdx, wdy)) ||
        (toGate && !gateAllowsStep(toGate, wdx, wdy))) return
    }
    const here = nodeNumKeys[i], there = nodeNumKeys[j]
    if (hasFixtureAccess && ((fixtureAccess.has(here) && fixtureAccess.get(here) !== there) ||
      (fixtureAccess.has(there) && fixtureAccess.get(there) !== here))) return
    if (zoneBarriers && nodeZone[i] !== nodeZone[j]) {
      const dir = crossingDir(ZONES[nodeZone[i]], ZONES[nodeZone[j]])
      if (dir !== 0) {
        const mi = gateModes.get(here)
        const mj = gateModes.get(there)
        const ok = (mi !== undefined && gateAllows(mi, dir)) || (mj !== undefined && gateAllows(mj, dir))
        if (!ok) return
      }
    }
    if (hasAnyWallNear(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) {
      if (hasExitWalls && crossesExitWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) return
      if (hasGlassWalls && crossesGlassWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) return
      if (hasRampWalls && crossesRampWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) return
      if (hasCrowdRampWalls && !rampMoveClear(crowdRampWalls, nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) return
    }
    if (hasBlockedSeams && blockedLandingSeam.has(`${nodeCellX[i]},${nodeCellY[i]}|${nodeCellX[j]},${nodeCellY[j]}|${z}`)) return
    if (hasDoorThresholds) {
      const staffDoor = doorThresholds.get(i)?.get(j)
      if (staffDoor !== undefined) {
        let links = staffDoorLinks.get(i)
        if (!links) staffDoorLinks.set(i, links = [])
        links.push({ to: j, key: staffDoor })
        return
      }
    }
    const speed = (nodeSpeed[i] + nodeSpeed[j]) * 0.5
    const screeningFactor = fromScreen || toScreen ? SCREENING_WALK_FACTOR : 1
    const psdMult = psdWalkCostMultiplier(psdEdgeFlag[i] !== 0, psdEdgeFlag[j] !== 0)
    pushEdge(i, j, (dist * psdMult) / (WALK_SPEED * speed * screeningFactor), KIND_WALK, -1)
  }

  // Walk edges: 4-neighbour for standard 0° grid cells and interior same-axis `plan` cells,
  // plus polygon edge-touching adjacency for perimeter/patched `plan` cells and cross-angle seams.
  const planPolysCache = planIdx ? new Map<number, ReturnType<typeof cellWorldPolygons>>() : null
  const polysOfNode = (idx: number) => {
    let p = planPolysCache!.get(idx)
    if (!p) { p = cellWorldPolygons(nodeCells[idx]); planPolysCache!.set(idx, p) }
    return p
  }
  const cardStart = new Int32Array(nodeCount)
  const cardEnd = new Int32Array(nodeCount)
  const candidates = new Set<number>()
  const planFastNb = new Int32Array(4)
  for (let i = 0; i < nodeCount; i++) {
    cardStart[i] = edgeCount
    const x = nodeCellX[i]
    const y = nodeCellY[i]
    const z = nodeZ[i] - 1
    const zGrid = nodeGridByZ2?.get(Math.round(z * 2))
    const ci = nodeCells[i]
    const isPlanAware = Boolean(ci.plan || (planIdx && planIdx.hasPlansOnLevel(z) && planIdx.hasPlanNear(x, y, z)))
    if (!isPlanAware) {
      let j = nodeAt(x + 1, y, z, zGrid)
      if (j !== undefined && !nodeCells[j].plan) tryAddWalkEdge(i, j)
      j = nodeAt(x - 1, y, z, zGrid)
      if (j !== undefined && !nodeCells[j].plan) tryAddWalkEdge(i, j)
      j = nodeAt(x, y + 1, z, zGrid)
      if (j !== undefined && !nodeCells[j].plan) tryAddWalkEdge(i, j)
      j = nodeAt(x, y - 1, z, zGrid)
      if (j !== undefined && !nodeCells[j].plan) tryAddWalkEdge(i, j)
      cardEnd[i] = edgeCount
      continue
    }
    // Same-axis interior fast path: if an unpatched full `plan` cell has all 4
    // same-axis unpatched full solid neighbors and no other-axis cell nearby,
    // its edge-touching neighbors are exactly those 4 same-axis neighbors.
    if (ci.plan && !ci.patches && !(ci.tags?.length && shapeOf(ci))) {
      const axis = ci.axis ?? 0
      let fastOk = true
      let fastCount = 0
      const dirs: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      for (let d = 0; d < 4; d++) {
        const [nx, ny] = axisStep(x, y, z, axis, dirs[d][0], dirs[d][1])
        const nbCell = planIdx!.planByKey.get(packKey(nx, ny, z))
        if (!nbCell || (nbCell.axis ?? 0) !== axis || nbCell.patches || (nbCell.tags?.length && shapeOf(nbCell))) {
          fastOk = false
          break
        }
        const j = nodeAt(nx, ny, z, zGrid)
        if (j !== undefined) planFastNb[fastCount++] = j
      }
      if (fastOk) {
        // Confirm no foreign-axis plan entry or non-plan node sits in the 3x3 integer box around centroid.
        const gcx = Math.floor(nodeX[i]), gcy = Math.floor(nodeY[i])
        outerCheck: for (let gx = gcx - 1; gx <= gcx + 1; gx++) {
          for (let gy = gcy - 1; gy <= gcy + 1; gy++) {
            const nonPlanNode = nodeAt(gx, gy, z, zGrid)
            if (nonPlanNode !== undefined && !nodeCells[nonPlanNode].plan) { fastOk = false; break outerCheck }
            const bucket = planIdx!.buckets.get(packKey(gx, gy, z))
            if (bucket) {
              for (let bi = 0; bi < bucket.length; bi++) {
                const entry = bucket[bi]
                if ((entry.cell.axis ?? 0) !== axis || entry.cell.patches) { fastOk = false; break outerCheck }
              }
            }
          }
        }
      }
      if (fastOk) {
        for (let k = 0; k < fastCount; k++) tryAddWalkEdge(i, planFastNb[k])
        cardEnd[i] = edgeCount
        continue
      }
    }
    const polysI = polysOfNode(i)
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity
    for (const poly of polysI) {
      for (const [px, py] of poly) {
        if (px < bx0) bx0 = px
        if (px > bx1) bx1 = px
        if (py < by0) by0 = py
        if (py > by1) by1 = py
      }
    }
    if (!Number.isFinite(bx0)) { cardEnd[i] = edgeCount; continue }
    candidates.clear()
    for (const entry of planIdx!.entriesInBox(bx0 - 0.1, by0 - 0.1, bx1 + 0.1, by1 + 0.1, z)) {
      const j = planNodeByKey!.get(entry.key)
      if (j !== undefined && j !== i) candidates.add(j)
    }
    if (ci.plan) {
      for (let gx = Math.floor(bx0) - 1; gx <= Math.floor(bx1) + 1; gx++) {
        for (let gy = Math.floor(by0) - 1; gy <= Math.floor(by1) + 1; gy++) {
          const j = nodeAt(gx, gy, z, zGrid)
          if (j !== undefined && j !== i && !nodeCells[j].plan) candidates.add(j)
        }
      }
    } else {
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const j = nodeAt(nx, ny, z, zGrid)
        if (j !== undefined && !nodeCells[j].plan) candidates.add(j)
      }
    }
    for (const j of candidates) {
      if (!ci.plan && !nodeCells[j].plan) {
        tryAddWalkEdge(i, j)
      } else if (polygonsTouchEdge(polysI, polysOfNode(j))) {
        tryAddWalkEdge(i, j)
      }
    }
    cardEnd[i] = edgeCount
  }

  // §7.2: diagonal walking costs its real distance, and is legal only inside a
  // clear 2×2 square. Require both cardinal routes around the square: neither
  // side may be a hole, obstacle, fare barrier or balustrade. Turnstile approach
  // remains cardinal so a diagonal cannot slip around its queued lane.
  const cardinalAllows = (from: number, to: number): boolean => {
    for (let e = cardStart[from], end = cardEnd[from]; e < end; e++) {
      if (edgeTo[e] === to) return true
    }
    return false
  }
  const hasGateModes = gateModes.size > 0
  const diagDirs: ReadonlyArray<readonly [number, number]> = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
  for (let i = 0; i < nodeCount; i++) {
    if (cardStart[i] === cardEnd[i]) continue
    const x = nodeCellX[i], y = nodeCellY[i], z = nodeZ[i] - 1
    const ci = nodeCells[i]
    if (ci.patches) continue
    if ((hasGateModes && gateModes.has(nodeNumKeys[i])) || (hasScreening && screeningDirections.has(i))) continue
    const zGrid = nodeGridByZ2?.get(Math.round(z * 2))
    const axis = ci.plan ? (ci.axis ?? 0) : 0
    for (let d = 0; d < 4; d++) {
      const dx = diagDirs[d][0], dy = diagDirs[d][1]
      let nx: number, ny: number, ax: number, ay: number, bx: number, by: number
      if (axis === 0) {
        nx = x + dx; ny = y + dy
        ax = x + dx; ay = y
        bx = x; by = y + dy
      } else {
        ;[nx, ny] = axisStep(x, y, z, axis, dx, dy)
        ;[ax, ay] = axisStep(x, y, z, axis, dx, 0)
        ;[bx, by] = axisStep(x, y, z, axis, 0, dy)
      }
      const j = nodeAt(nx, ny, z, zGrid)
      if (j === undefined) continue
      const a = nodeAt(ax, ay, z, zGrid)
      if (a === undefined) continue
      const b = nodeAt(bx, by, z, zGrid)
      if (b === undefined) continue
      if (axis && ((nodeCells[j].axis ?? 0) !== axis || (nodeCells[a].axis ?? 0) !== axis || (nodeCells[b].axis ?? 0) !== axis)) continue
      if (!axis && (nodeCells[j].plan || nodeCells[a].plan || nodeCells[b].plan)) continue
      if (hasScreening && (screeningDirections.has(j) || screeningDirections.has(a) || screeningDirections.has(b))) continue
      if (hasGateModes && (gateModes.has(nodeNumKeys[j]) || gateModes.has(nodeNumKeys[a]) || gateModes.has(nodeNumKeys[b]))) continue
      if (!cardinalAllows(i, a) || !cardinalAllows(a, j) || !cardinalAllows(i, b) || !cardinalAllows(b, j)) continue
      if (hasAnyWallNear(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) {
        if (hasExitWalls && crossesExitWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) continue
        if (hasGlassWalls && crossesGlassWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) continue
        if (hasRampWalls && crossesRampWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) continue
        if (hasCrowdRampWalls && !rampMoveClear(crowdRampWalls, nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) continue
      }
      const speed = (nodeSpeed[i] + nodeSpeed[j]) * 0.5
      const psdMult = psdWalkCostMultiplier(psdEdgeFlag[i] !== 0, psdEdgeFlag[j] !== 0)
      const dist = Math.hypot(nodeX[j] - nodeX[i], nodeY[j] - nodeY[i])
      pushEdge(i, j, (dist * psdMult) / (WALK_SPEED * speed), KIND_WALK, -1)
    }
  }

  const exitModules = data.modules.filter((m) => m.type === 'exit')
  const exitDeckCells = new Set<number>()
  for (const m of exitModules) {
    if (m.type !== 'exit' || !isExitHeadHouse(m)) continue
    for (const [x, y, z] of exitFootprintCells(m)) exitDeckCells.add(packKey(x, y, z))
  }

  for (const m of data.modules) {
    switch (m.type) {
      case 'exit': {
        // A head-house's node is its street opening, not the cell under the
        // canopy — so the crowd visibly walks out through the doorway. A bare
        // portal (headHouse: false) keeps the module cell.
        const door = m.cfg.headHouse === false ? undefined : nodeIndex.get(cellKey(...exitDoorCell(m)))
        const n = door ?? nodeIndex.get(cellKey(m.x, m.y, m.z))
        if (n !== undefined) exits.push({ id: m.id, node: n, name: m.cfg.name })
        break
      }
      case 'gate': {
        // A doorless machine has no lane, so there is nothing to serve: it is a
        // barrier only (see `gateWallCells`), and its cell is not even a node.
        if (!gateHasLane(m)) break
        const n = nodeIndex.get(cellKey(m.x, m.y, m.z))
        if (n !== undefined) {
          const rot = moduleRot({ rot: gateRotation(m, data.cells), axis: m.axis })
          const [readerX, readerY] = rotateLocal(rot, -.35, 0)
          const id = addServer({
            kind: 'gate',
            label: gateModeOf(m.cfg.dir) === 'both' ? msg('fare_gate') : m.cfg.dir === 'in' ? msg('entry_gate') : msg('exit_gate'),
            rate: GATE_RATE,
            node: n,
            exitNode: -1,
            ride: 0,
            batch: 1,
            cycle: 0,
            gateMode: gateModeOf(m.cfg.dir),
            gateRot: rot,
            gateReader: { x: readerX, y: readerY },
          })
          serverForNode.set(n, id)
        }
        break
      }
      case 'tvm':
      case 'vending':
      case 'bench':
      case 'shelf':
      case 'cubicle':
      case 'sink': {
        for (const place of activityStopPlaces(m, data.modules)) {
          const hit = planIdx ? planEntryAt(planIdx, place.x!, place.y!, m.z, 1e-4) : undefined
          const n = hit
            ? planNodeByKey?.get(hit.key)
            : nodeIndex.get(cellKey(Math.floor(place.x!), Math.floor(place.y!), m.z))
          // A fixture facing a wall/hole has no usable approach. Do not fall
          // back to its back or across a storey just to show an animation.
          if (n === undefined) continue
          const stop: ActivityStop = { ...place, node: n }
          const label = m.type === 'vending' ? vendingSpec(m.cfg.variant).label
            : msg(m.type === 'tvm' ? 'ticket_machine' : m.type === 'cubicle' ? 'toilet_cubicle' : m.type)
          stop.server = addServer({ kind: 'stop', label, rate: TVM_RATE, node: n, exitNode: -1, ride: 0, batch: 1, cycle: 0, stop })
          stops.push(stop)
        }
        break
      }
      case 'retail':
      case 'shop': {
        // The anchor corner is a perimeter wall cell (non-walkable once the
        // auto walls stack above it), so the stop rides on the first walkable
        // cell inside the room — the doorway end, falling back to the centre.
        let n: number | undefined
        if (m.type === 'retail') {
          n = nodeIndex.get(cellKey(m.x, m.y, m.z))
        } else {
          const cx = m.x + Math.floor(m.w / 2)
          const cy = m.y + Math.floor(m.h / 2)
          n =
            nodeIndex.get(cellKey(cx, m.y, m.z)) ??
            nodeIndex.get(cellKey(m.x, cy, m.z)) ??
            nodeIndex.get(cellKey(cx, cy, m.z)) ??
            nodeIndex.get(cellKey(m.x + 1, m.y + 1, m.z))
          if (n === undefined) {
            outer: for (let y = m.y; y < m.y + m.h; y++) {
              for (let x = m.x; x < m.x + m.w; x++) {
                const c = nodeIndex.get(cellKey(x, y, m.z))
                if (c !== undefined) {
                  n = c
                  break outer
                }
              }
            }
          }
        }
        if (n !== undefined) stops.push({ id: m.id, node: n, kind: m.type as 'retail' | 'shop', publicShop: m.type==='retail'||(m.cfg.kind!=='office'&&m.cfg.kind!=='toilet') })
        break
      }
      case 'booth': {
        // Served from outside the desk: the stop is the nearest walkable cell
        // ringing the counter, front (south) first.
        const w = (m as { w?: number }).w ?? 1
        const h = (m as { h?: number }).h ?? 1
        const cx = m.x + Math.floor(w / 2)
        const cy = m.y + Math.floor(h / 2)
        const ring: Array<[number, number]> = [
          [cx, m.y - 1],
          [m.x - 1, cy],
          [m.x + w, cy],
          [cx, m.y + h],
          [m.x - 1, m.y - 1],
          [m.x + w, m.y - 1],
          [m.x - 1, m.y + h],
          [m.x + w, m.y + h],
        ]
        let bn: number | undefined
        for (const [x, y] of ring) {
          const [ox, oy] = m.axis ? axisStep(m.x, m.y, m.z, m.axis, x - m.x, y - m.y) : [x, y]
          const c = nodeIndex.get(cellKey(ox, oy, m.z))
          if (c !== undefined) {
            bn = c
            break
          }
        }
        if (bn !== undefined) stops.push({ id: m.id, node: bn, kind: 'booth' })
        break
      }
      case 'escalator':
      case 'walkway':
      case 'stair':
      case 'lift': {
        const modNodeAt = (p: { x: number; y: number; z: number }): number => {
          const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
          return nodeIndex.get(cellKey(ox, oy, oz)) ?? -1
        }
        const a = modNodeAt(m.from)
        const b = modNodeAt(m.to)
        if (m.type === 'escalator' || m.type === 'walkway') {
          if (a < 0 || b < 0) break
          const walkway = m.type === 'walkway'
          const horizontal = Math.hypot(nodeX[a] - nodeX[b], nodeY[a] - nodeY[b])
          const vertical = Math.abs(nodeZ[a] - nodeZ[b])
          const dist = Math.hypot(horizontal, vertical)
          // A walkway is ridden at the free walking speed plus the belt's own 0.5
          // m/s; an escalator at its running speed. Both are one-way and
          // capacity-limited, one passenger per step / standing pitch.
          const ride = dist / (walkway ? WALKWAY_SPEED : ESCALATOR_SPEED)
          const fromLift = exitLandingHeight(exitModules, m.from)
          const toLift = exitLandingHeight(exitModules, m.to)
          const inset = walkway ? 0 : escalatorInclineRun(m, toLift - fromLift).inset
          const runOff = escalatorRun(m)
          const [rdx, rdy] = rotateAxisVector(m.axis, runOff.from.x - m.from.x, runOff.from.y - m.from.y)
          const id = addServer({
            kind: walkway ? 'walkway' : 'escalator',
            label: walkway ? msg('walkway') : m.cfg.dir === 'up' ? msg('up_escalator') : msg('down_escalator'),
            rate: (walkway ? WALKWAY_RATE : ESCALATOR_RATE) * escalatorWidthOf(m),
            ramp: {
              dx: rdx,
              dy: rdy,
              columns: escalatorWidthOf(m),
              next: 0,
              fromLift,
              toLift,
              inset,
            },
            node: a,
            exitNode: b,
            ride,
            batch: 1,
            cycle: 0,
          })
          pushEdge(a, b, ride, walkway ? KIND_WALKWAY : KIND_ESCALATOR, id)
        } else if (m.type === 'stair') {
          // Floor nodes use whole metre levels. A short block cannot bridge a
          // full metre between them; keep it a half-height building piece.
          if (m.cfg.block && m.cfg.blockHeight === 0.5) break
          // Each flight is its own capacity-limited, two-way edge, and the
          // landings between them are walkable nodes, so a turning stair is
          // walked one flight at a time (§5.1).
          const flights = stairFlights(m)
          const slides = stairFlightSlides(m)
          for (const [flightIndex, f] of flights.entries()) {
            const fa = modNodeAt(f.from)
            const fb = modNodeAt(f.to)
            // A landing that is no node — a 围栏 or a doorless 闸机 standing on it —
            // is not a way through, so the flight is dropped rather than left
            // dangling: fencing off the head of a stair really closes it.
            if (fa < 0 || fb < 0) continue
            const fh = Math.hypot(nodeX[fa] - nodeX[fb], nodeY[fa] - nodeY[fb])
            const fv = Math.abs(nodeZ[fa] - nodeZ[fb])
            const fride = Math.hypot(fh, fv) / STAIR_SPEED
            const down = nodeZ[fa] > nodeZ[fb]
            const stairCols = stairLanes(m.cfg.width)
            const fromLift = exitLandingHeight(exitModules, f.from)
            const toLift = exitLandingHeight(exitModules, f.to)
            const stairInset = m.cfg.block ? 0 : stairTreadTrim(fh)
            const [sdx, sdy] = rotateAxisVector(m.axis, slides[flightIndex].dx, slides[flightIndex].dy)
            const idDown = addServer({
              kind: 'stair',
              label: msg('stairs'),
              rate: (down ? STAIR_RATE_DOWN : STAIR_RATE_UP) * m.cfg.width,
              ramp: { dx: sdx, dy: sdy, columns: stairCols, next: 0, fromLift, toLift, inset: stairInset },
              node: fa,
              exitNode: fb,
              ride: fride,
              batch: 1,
              cycle: 0,
            })
            pushEdge(fa, fb, fride, KIND_STAIR, idDown)
            const idUp = addServer({
              kind: 'stair',
              label: msg('stairs'),
              rate: (down ? STAIR_RATE_UP : STAIR_RATE_DOWN) * m.cfg.width,
              ramp: { dx: sdx, dy: sdy, columns: stairCols, next: 0, fromLift: toLift, toLift: fromLift, inset: stairInset },
              node: fb,
              exitNode: fa,
              ride: fride,
              batch: 1,
              cycle: 0,
            })
            pushEdge(fb, fa, fride, KIND_STAIR, idUp)
            servers[idDown].pair = idUp
            servers[idUp].pair = idDown
          }
        } else {
          // Elevator: one car per shaft. Its stops are the walkable floor tiles
          // in front of the door at every storey between `from` and `to`, so a
          // passenger boards and alights only through the door. A storey whose
          // cabin opens onto both faces contributes a stop on each (front
          // first), so the car can be called to either side. Every ordered pair
          // of stops on **different storeys** is an edge the one car serves, so
          // a rider travels straight to their floor. Same-storey pairs are left
          // out — riding from one face of a floor to the other is a walk around.
          // `exitNode` is unused — the car delivers each rider to `liftDest`.
          const stops: number[] = []
          const stopZ: number[] = []
          for (const z of liftLevels(m)) {
            for (const row of liftLandingRows(m, z)) {
              let n: number | undefined
              for (const [lx, ly] of row) {
                n = nodeIndex.get(cellKey(lx, ly, z))
                if (n !== undefined) break
              }
              if (n === undefined) continue
              stops.push(n)
              stopZ.push(nodeZ[n])
            }
          }
          if (stops.length < 2) break
          const ride = LIFT_CYCLE
          const id = addServer({
            kind: 'lift',
            label: msg('accessible_lift'),
            rate: LIFT_BATCH / LIFT_CYCLE,
            node: stops[0],
            exitNode: -1,
            ride,
            batch: LIFT_BATCH,
            cycle: LIFT_CYCLE,
          })
          servers[id].lift = {
            x: m.x,
            y: m.y,
            fromZ: m.from.z,
            toZ: m.to.z,
            size: liftSizeOf(m),
            rot: m.rot ?? 0,
            ...(m.axis ? { axis: m.axis } : {}),
            ...(m.railOffset ? { railOffset: m.railOffset } : {}),
            doors: m.cfg?.doors,
            stops,
            stopZ,
            at: 0,
            z: stopZ[0],
            legFrom: 0,
            legTo: 0,
            moveT: 0,
            moveTotal: 0,
            phase: 'idle',
            t: 0,
            door: 0,
            riders: [],
          }
          for (let i = 0; i < stops.length; i++) {
            for (let j = 0; j < stops.length; j++) {
              if (stopZ[i] === stopZ[j]) continue
              pushEdge(stops[i], stops[j], ride, KIND_LIFT, id)
            }
          }
        }
        break
      }
      case 'platform-edge': {
        const line = data.lines.find((l) => l.id === m.cfg.line)
        const doors: number[] = []
        const cells: number[] = []
        const run = edgeCells(m)
        for (const [x, y] of run) {
          const n = nodeIndex.get(cellKey(x, y, m.z))
          if (n === undefined) continue
          cells.push(n)
        }
        // One door server per modelled passenger door, on the cell that door
        // actually stands at — the same cadence, anchored on the same rail, that
        // `models.ts` cuts the screen open with, so the queue forms at the
        // opening that lines up with the car door and never a bay away (§1.13).
        // The cadence is measured from the consist centre, i.e. the rail's run
        // centre; this edge may cover only part of that bed. An edge that has
        // lost its rail (a hand-authored or pre-`cfg.from` document) falls back
        // to spreading its doors over its own run, so such a station still boards.
        const railMod = data.modules.find((mm) => mm.id === m.cfg.from)
        const rail = railMod?.type === 'track' ? railMod : undefined
        const cadence = passengerDoorCentres(line ?? { stock: 'B', cars: 6 })
        const seats: number[] = []
        if (rail) {
          const i0 = railLocal(rail,...railPoint(m))[0]
          for (const at of doorRunOffsets(line ?? { stock: 'B', cars: 6 }, rail.w)) {
            // The cell whose centre sits nearest that door; a door past either end
            // of this run (a screen shorter than its rail) simply has none.
            const j = Math.round(at - i0 - 0.5)
            if (j >= 0 && j < run.length) seats.push(j)
          }
        } else {
          const step = Math.max(1, Math.floor(run.length / Math.max(1, cadence.length)))
          for (let i = 0; i < run.length && seats.length < cadence.length; i += step) seats.push(i)
        }
        for (const j of seats) {
          const [x, y] = run[j]
          const n = nodeIndex.get(cellKey(x, y, m.z))
          if (n === undefined) continue
          const id = addServer({
            kind: 'door',
            label: msg('platform_doors'),
            rate: 0,
            node: n,
            platformInward: rotateLocal(m.rot, 0, m.cfg.side === 'right' ? -1 : 1),
            exitNode: -1,
            ride: 0,
            batch: 1,
            cycle: 0,
          })
          doors.push(id)
        }
        platforms.push({ id: m.id, name: m.cfg.name, line: m.cfg.line, dir: m.cfg.dir, side: m.cfg.side, doors, cells })
        break
      }
      case 'track':
        break
    }
  }

  // CSR adjacency.
  const adjStart = new Int32Array(nodeCount + 1)
  for (let e = 0; e < edgeCount; e++) adjStart[edgeFrom[e] + 1]++
  for (let i = 0; i < nodeCount; i++) adjStart[i + 1] += adjStart[i]
  const adjTo = new Int32Array(edgeCount)
  const adjCost = new Float32Array(edgeCount)
  const adjKind = new Uint8Array(edgeCount)
  const adjServer = new Int32Array(edgeCount)
  const cursor = adjStart.slice(0, nodeCount)
  for (let e = 0; e < edgeCount; e++) {
    const k = cursor[edgeFrom[e]]++
    adjTo[k] = edgeTo[e]
    adjCost[k] = edgeCost[e]
    adjKind[k] = edgeKind[e]
    adjServer[k] = edgeServer[e]
  }

  return {
    version: 1,
    nodeCount,
    nodeX,
    nodeY,
    nodeZ,
    nodeSpeed,
    nodeZone,
    stationArea,
    nodeKey: keys,
    nodeIndex,
    adjStart,
    adjTo,
    adjCost,
    adjKind,
    adjServer,
    servers,
    serverForNode,
    screeningDirections,
    staffDoorLinks,
    staffDoorWalls,
    platforms,
    rampWalls: crowdRampWalls,
    glassWalls,
    exits,
    exitDeckCells,
    stops,
    minX: Number.isFinite(minX) ? minX : 0,
    minY: Number.isFinite(minY) ? minY : 0,
    maxX: Number.isFinite(maxX) ? maxX : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
    levelsZ: [...levelSet].sort((a, b) => a - b),
    ...(planIdx ? { planNodeIndex: planIdx, planNodeByKey } : {}),
  }
}

/* ------------------------------------------------------------------ A* */

class MinHeap {
  private nodes: Int32Array
  private prio: Float64Array
  private len = 0

  constructor(cap = 1024) {
    this.nodes = new Int32Array(cap)
    this.prio = new Float64Array(cap)
  }

  clear(): void {
    this.len = 0
  }

  get size(): number {
    return this.len
  }

  push(n: number, p: number): void {
    if (this.len === this.nodes.length) {
      const n2 = new Int32Array(this.len * 2)
      const p2 = new Float64Array(this.len * 2)
      n2.set(this.nodes)
      p2.set(this.prio)
      this.nodes = n2
      this.prio = p2
    }
    let i = this.len++
    this.nodes[i] = n
    this.prio[i] = p
    while (i > 0) {
      const par = (i - 1) >> 1
      if (this.prio[par] <= this.prio[i]) break
      this.swap(par, i)
      i = par
    }
  }

  pop(): number {
    const top = this.nodes[0]
    this.len--
    if (this.len > 0) {
      this.nodes[0] = this.nodes[this.len]
      this.prio[0] = this.prio[this.len]
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < this.len && this.prio[l] < this.prio[m]) m = l
        if (r < this.len && this.prio[r] < this.prio[m]) m = r
        if (m === i) break
        this.swap(m, i)
        i = m
      }
    }
    return top
  }

  private swap(a: number, b: number): void {
    const n = this.nodes[a]
    const p = this.prio[a]
    this.nodes[a] = this.nodes[b]
    this.prio[a] = this.prio[b]
    this.nodes[b] = n
    this.prio[b] = p
  }
}

export interface Needs {
  /** Cannot use stairs or escalators; forces the lift path (§7.4a). */
  stepFree: boolean
  /** Luggage — prefers accessible gates. */
  luggage: boolean
}

/** needsClass key for the path cache. */
export function needsClass(n: Needs): string {
  return n.stepFree ? 'S' : n.luggage ? 'L' : 'N'
}

/**
 * §7.2's `levelPenalty`: the seconds a lift edge costs a passenger who did not
 * have to take it. Zero for a step-free passenger — for them the lift is the only
 * way down (§7.4a), and a penalty would strand them in a station that has one.
 * Everything else is `LIFT_AVOID_S`, or the smaller luggage number, because a
 * passenger with a suitcase minds the walk less than the stairs do.
 *
 * It lives here rather than in the edge table because the table is one document
 * for everybody: what a lift costs is a fact about the *passenger*.
 */
export function liftPenalty(n: Needs): number {
  if (n.stepFree) return 0
  return n.luggage ? LIFT_AVOID_LUGGAGE_S : LIFT_AVOID_S
}

/**
 * The congestion charge a node carries, in seconds, for a crowd of `bodies`
 * within about 2 m of it (§7.3). Shared by the world, which fills it from the
 * live crowd, and the tests, which read it as arithmetic.
 */
export function congestionCost(bodies: number): number {
  const n = bodies > CONGESTION_CAP ? CONGESTION_CAP : bodies > 0 ? bodies : 0
  return n * CONGESTION_S
}

export interface PendingRequest {
  agentId: number
  from: number
  to: number
  needs: Needs
}

export type RouteSearch = (path: PathFinder, start: number, goal: number, needs: Needs) => Int32Array | null

export class PathFinder {
  routeSearch: RouteSearch | null = null
  onSearchFailure: ((error: unknown) => void) | null = null
  graph: StationGraph
  /** Live directional gate forecasts, supplied by the world (§7.2). */
  gateWait: ((server: ServerDef, dir: GateDir) => number) | null = null
  cache: Map<string, Int32Array> = new Map()
  pending: PendingRequest[] = []
  /**
   * Consumed prefix of `pending`. `process()` used to `shift()` every request,
   * which memmoves the rest of the queue — O(n²) to drain a wave backs up behind
   * the per-tick budget, and a long session that keeps a backlog pays it every
   * tick. The head index makes dequeue O(1); the array is compacted once the dead
   * prefix grows past a chunk.
   */
  private pendingHead = 0
  /**
   * The congestion charge per node, in seconds: what the crowd standing there
   * adds to a route through it (§7.3). The world writes it once per tick from the
   * live crowd, before any search runs, and every search reads it — a budgeted
   * re-path, a gate re-choice and the 选择 tool's preview all price the same
   * crowd, so the line a player watches is the line the passenger walks.
   */
  readonly congestion: Float32Array
  private gScore: Float64Array
  private cameFrom: Int32Array
  private seen: Int32Array
  private epoch = 0
  private heap = new MinHeap()
  searches = 0
  cacheHits = 0
  expansions = 0

  constructor(graph: StationGraph) {
    this.graph = graph
    this.congestion = new Float32Array(graph.nodeCount)
    this.gScore = new Float64Array(graph.nodeCount)
    this.cameFrom = new Int32Array(graph.nodeCount)
    this.seen = new Int32Array(graph.nodeCount)
  }

  /** Synchronous lookup: cached path event, or queue a request. */
  request(agentId: number, from: number, to: number, needs: Needs): Int32Array | null {
    if (from < 0 || to < 0) return null
    if (from === to) return EMPTY_PATH
    const key = `${from}|${to}|${needsClass(needs)}`
    const hit = this.cache.get(key)
    if (hit) {
      this.cacheHits++
      this.touch(key, hit)
      return hit
    }
    this.pending.push({ agentId, from, to, needs })
    return null
  }

  private touch(key: string, path: Int32Array): void {
    // Small LRU: re-insert to keep hot entries from being evicted.
    this.cache.delete(key)
    this.cache.set(key, path)
  }

  /**
   * A one-off search that neither reads nor writes the cache and does not
   * consume the amortised budget. Used at the fare line, where the gate choice
   * has to reflect the queues *now* — a shared cached path would commit a whole
   * wave to one gate before any of them arrived (§7.2).
   */
  search(from: number, to: number, needs: Needs): Int32Array | null {
    if (from < 0 || to < 0) return null
    if (from === to) return EMPTY_PATH
    return this.astar(from, to, needs, false)
  }

  /**
   * Amortise A* across ticks. Cache hits are free — only real searches consume
   * the per-tick budget, so a wave that shares a corridor resolves in one tick
   * while a wave of genuinely distinct legs still cannot stall the sim.
   */
  process(limit = MAX_REPATH_PER_TICK): PendingRequest[] {
    const done: PendingRequest[] = []
    let n = 0
    while (this.pendingHead < this.pending.length) {
      const head = this.pending[this.pendingHead]
      const key = `${head.from}|${head.to}|${needsClass(head.needs)}`
      if (this.cache.has(key)) {
        this.pendingHead++
        this.touch(key, this.cache.get(key) as Int32Array)
        done.push(head)
        continue
      }
      if (n >= limit) break
      this.pendingHead++
      const req = head
      const path = this.astar(req.from, req.to, req.needs)
      if (path) {
        if (this.cache.size >= PATH_CACHE_MAX) {
          // Drop the oldest quarter.
          let drop = PATH_CACHE_MAX >> 2
          for (const k of this.cache.keys()) {
            this.cache.delete(k)
            if (--drop <= 0) break
          }
        }
        this.cache.set(key, path)
      }
      done.push(req)
      n++
    }
    // Reclaim the consumed prefix so a session-long backlog cannot pin every
    // request object it ever queued. Kept amortised: compact only once the dead
    // prefix is worth it.
    if (this.pendingHead > 1024 && this.pendingHead * 2 >= this.pending.length) {
      this.pending.splice(0, this.pendingHead)
      this.pendingHead = 0
    } else if (this.pendingHead >= this.pending.length) {
      // Fully drained: drop the array rather than holding its capacity.
      this.pending.length = 0
      this.pendingHead = 0
    }
    return done
  }

  /** Drop cached paths (queue waits drift) but keep in-flight requests. */
  clear(): void {
    this.cache.clear()
  }

  get pendingCount(): number {
    return this.pending.length - this.pendingHead
  }

  /** Plain A* over the CSR graph. Returns node ids from start to goal. */
  astar(start: number, goal: number, needs: Needs, count = true, canEnter?: (node: number) => boolean): Int32Array | null {
    if (count) this.searches++
    if (!canEnter && this.routeSearch && Number.isInteger(start) && Number.isInteger(goal) &&
      start >= 0 && goal >= 0 && start < this.graph.nodeCount && goal < this.graph.nodeCount) {
      try {
        return this.routeSearch(this, start, goal, needs)
      } catch (error) {
        this.routeSearch = null
        this.onSearchFailure?.(error)
      }
    }
    const g = this.graph
    this.epoch++
    const ep = this.epoch
    const { adjStart, adjTo, adjCost, adjKind, adjServer, nodeX, nodeY, nodeZ, servers, serverForNode } = g
    const congestion = this.congestion
    const lift = liftPenalty(needs)
    const heap = this.heap
    heap.clear()
    this.gScore[start] = 0
    this.seen[start] = ep
    this.cameFrom[start] = -1
    heap.push(start, this.h(start, goal, nodeX, nodeY, nodeZ))
    while (heap.size > 0) {
      const cur = heap.pop()
      this.expansions++
      if (cur === goal) {
        // Reconstruct.
        let len = 1
        let p = cur
        while (this.cameFrom[p] !== -1) {
          p = this.cameFrom[p]
          len++
        }
        const out = new Int32Array(len)
        p = cur
        for (let i = len - 1; i >= 0; i--) {
          out[i] = p
          p = this.cameFrom[p]
        }
        return out
      }
      const gs = this.gScore[cur]
      for (let e = adjStart[cur]; e < adjStart[cur + 1]; e++) {
        const kind = adjKind[e]
        if (needs.stepFree && (kind === KIND_STAIR || kind === KIND_ESCALATOR)) continue
        const nb = adjTo[e]
        if (canEnter && !canEnter(nb)) continue
        // The edge's own cost, then everything arriving at its far end costs:
        // §7.2's `levelPenalty` and `waitQ`, and §7.3's crowd — the bodies
        // already standing where the route has to go.
        let ecost = adjCost[e] + congestion[nb]
        // Escalators carry a larger crowd than stairs; this preference keeps
        // walkers from taking stairs solely because their ride edge is faster.
        if (kind === KIND_STAIR) ecost += STAIR_AVOID_S
        if (kind === KIND_LIFT) ecost += lift
        // §7.2: the edge cost carries the live queue wait, so the crowd spreads
        // across escalators and gates instead of all taking the nearest one.
        const sv = adjServer[e]
        if (sv >= 0) ecost += queueWait(servers[sv])
        let ng = gs + ecost
        const gsv = serverForNode.get(nb)
        if (gsv !== undefined) {
          const s = servers[gsv]
          if (s.kind === 'gate' && this.gateWait) {
            // A gate's own painted zone may be either side of the fare line.
            // Infer the crossing from the approach side and its other neighbours.
            ng += this.gateWait(s, gateApproach(g, cur, nb))
          } else ng += queueWait(s)
        }
        if (this.seen[nb] === ep && this.gScore[nb] <= ng) continue
        this.seen[nb] = ep
        this.gScore[nb] = ng
        this.cameFrom[nb] = cur
        heap.push(nb, ng + this.h(nb, goal, nodeX, nodeY, nodeZ))
      }
    }
    return null
  }

  private h(n: number, goal: number, nx: Float32Array, ny: Float32Array, nz: Float32Array): number {
    return Math.hypot(nx[n] - nx[goal], ny[n] - ny[goal], nz[n] - nz[goal]) / WALK_SPEED
  }
}

export function gateApproach(graph: StationGraph, from: number, gate: number): GateDir {
  const zone = ZONES[graph.nodeZone[from]]
  for (let edge = graph.adjStart[gate]; edge < graph.adjStart[gate + 1]; edge++) {
    const dir = crossingDir(zone, ZONES[graph.nodeZone[graph.adjTo[edge]]])
    if (dir !== 0) return dir
  }
  return 0
}

const EMPTY_PATH = new Int32Array(0)

/** Estimated wait at a capacity-limited edge, seconds. Capped so A* stays sane. */
export function queueWait(s: ServerDef): number {
  const w = s.rate > 0 ? s.queue.length / s.rate : s.queue.length
  return w > 600 ? 600 : w
}

export function stockDoorsPerSide(line: { stock: StockClass }): number {
  return STOCK[line.stock].doorsPerSide
}

export { doorCentres, STOCK }
