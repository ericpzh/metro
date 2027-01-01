// The simulation world.
//
// One tick is synchronous: integrate every agent, step every queue and train,
// record metrics, then return. No await, no per-agent microtasks (PLAN.md §2.4).
// Everything that consumes randomness draws from the single Rng, in a fixed
// iteration order, so `seed + tick -> identical crowd` (§7.6).

import { AgentPool, type Agent } from '../agents.ts'
import { orientedModulePoint } from '../blockAxis.ts'
import { trainFlags } from '../trainFlags.ts'
import { activityChoice, dwellTimeline, packActivity, railTimeline } from '../activities.ts'
import { applyPopulationEdit, type PopulationEdit } from '../populationEdit.ts'
import { serviceArrivals, terminalServiceArrivals, trainDepartureSeconds, type TrainDriverRun, type TrainService } from '../trainSchedule.ts'
import {
  CONGESTION_CAP,
  CONGESTION_S,
  CROWD_RECHECK_S,
  CROWD_REPLAN_PER_TICK,
  PLATFORM_DOOR_WALK_WEIGHT,
  PLATFORM_DOOR_COMMIT_WEIGHT,
  PLATFORM_BOARD_APPROACH,
  DEFAULT_SIM_TIME,
  DOOR_RATE,
  GATE_CLEAR_RADIUS,
  GATE_LOOKAHEAD,
  GATE_REPLAN_PER_TICK,
  REROUTE_REPLAN_PER_TICK,
  LANE_SLOT,
  LIFT_BOARD_S,
  LIFT_DOOR_S,
  LIFT_DWELL_S,
  LIFT_SPEED,
  MAX_AGENTS,
  NEIGHBOUR_CELL,
  PERSONAL_SPACE,
  RAMP_PASSENGER_COLUMN_SPACING,
  SIM_DAY,
  SIM_SECONDS_PER_TICK,
  TRAIN_APPROACH_S,
  TRAIN_BERTH_HOLD,
  TRAIN_DEPART_HOLD,
  TRAIN_DEPART_S,
  TRAIN_DOOR_TRAVEL,
  TRAIN_DWELL,
  trainApproachRemaining,
  WALK_SPEED,
  ZONE_LINES_BLOCK,
  clamp,
  densityDerate,
  losOf,
  periodOf,
  type Period,
} from '../constants.ts'
import { DEFAULT_CALENDAR, dayAt, normalizeCalendar, normalizePeaks, normalizeService, type DayType, type SimCalendar } from '../clock.ts'
import {
  DEFAULT_DEMAND_INPUT,
  demandAt,
  hourOfDay,
  normalizeDayDemand,
  type DemandInput,
} from '../demand.ts'
import { Rng } from '../rng.ts'
import { crowdedWalkEnd, spreadWalkRoute } from '../crowdRouting.ts'
import { clearWalkSegment, walkingLaneNode, platformWaitingNodes } from '../walkingSpace.ts'
import type { RoutingMode } from '../sparsePolicy.ts'
import { SparseRouter, type CoarseItinerary, type SparseRouterOptions, type SparseRoutingStats, type SparseWalkerState } from '../sparseRouter.ts'
import { gateLaneAllows, gateTravelDir } from '../gates.ts'
import {
  applySlotOrganicOffset,
  buildGateField,
  GATE_CORRIDOR_REACH,
  GATE_THROAT_HALF,
  gateCabinetMoveClear,
  gateWaitingSlots,
  gateWaitSideSign,
  inGateCorridor,
  inGateExitRunway,
  inGateThroat,
  insideGateCabinet,
  type GateField,
} from '../gateQueue.ts'
import { GateTraffic } from '../gateTraffic.ts'
import { roadMoveClear, roadContainsPoint, type Road } from '../roads.ts'
import { passengerIsChild } from '../walking.ts'
import { rampMoveClear } from '../rampCollision.ts'
import { EXIT_BASE_HEIGHT } from '../exitLanding.ts'
import { buildGraph, cellKey, EDGE_KIND, PathFinder, SCREENING_WALK_FACTOR, type ServerDef, type StationGraph } from '../station.ts'
import { liftDoorDir, liftDoorSideMask, liftLandingSide } from '../lifts.ts'
import { crossingDir, isUnpaidZone } from '../zones.ts'
import { STOCK, STOCK_CLASSES, CABIN_ALIGHT_MAX_S, CABIN_ALIGHT_PAIR_S, CABIN_FLOOR_Z, trainLength, trainOriginForScale, trainScaleForStorey, CABIN_MAX_ROWS, CABIN_PAIR_HALF, cabinSlot, trainRatedCapacity } from '../stock.ts'
import { History } from '../history.ts'
import { connectedRailRun, platformAlightSide, platformBoardSide, platformDoorSideOpen, platformSideAllowed, railLineDirection, rotateLocal, trackFacing, trackTrainCentreV, trainApproachSign, type TrackModule } from '../track.ts'
import { railPath, railPose, carPose } from '../railSwitch.ts'
import { AgentRenderState, packKey, ZONES, type LineDef, type StationData, type Trip } from '../types.ts'
import type { DynamicSnapshot, LineAnchor, Metrics, Train, TrainAt, TrainState } from './types.ts'

const STATE_ARRIVING = 0
const STATE_WALKING = 1
const STATE_QUEUING = 2
const STATE_BUYING = 3
const STATE_BROWSING = 4
const STATE_WAITING = 5
const STATE_RIDING = 6
const STATE_ALIGHTING = 7
const STATE_LEAVING = 8

const ARRIVE = 0.35
const SIM_DT = SIM_SECONDS_PER_TICK
/**
 * How much further than an end of the rail a consist must be *aimed* so that the
 * frame the player sees lands there. The choreography advances on the tick it
 * reaches a phase's length, so a departure is drawn at `1/S … (S−1)/S` of the
 * phase — the `p = 1` frame never renders, and the extreme drawn frame is only
 * `((S−1)/S)²` of the aimed distance. Dividing by that reciprocal keeps the drawn
 * run-out on the connected rail instead of a frame the sim never draws. (The
 * run-in no longer needs it: `approachProgress` lands its last drawn frame on the
 * berth itself.)
 */
function drawnRunScale(phaseSeconds: number): number {
  const s = phaseSeconds / SIM_DT
  return s > 1 ? (s / (s - 1)) ** 2 : 1
}

function trainDepartureRun(anchor: LineAnchor, half: number): number {
  return (half + anchor.departRun) * (anchor.terminal ? -anchor.dirSign : anchor.dirSign)
}

/**
 * Ease-out progress for the drawn run-in, reaching 1 on the phase's **last drawn
 * frame** so the consist is at rest on the mark the tick the berth begins. The
 * alighting wave is seated at that berth, and a newly spawned passenger is drawn
 * at its own position the moment it exists — so if the last drawn frame still
 * stood a few metres short, the crowd would pop in ahead of a train that had not
 * finished stopping. `drawnRunScale` pins the *first* drawn frame onto the
 * entrance rail end; this pins the last onto the mark.
 */
function approachProgress(t: number): number {
  const s = TRAIN_APPROACH_S / SIM_DT
  if (s <= 2) return clamp(t / TRAIN_APPROACH_S, 0, 1)
  const p = Math.min(1, t / TRAIN_APPROACH_S)
  return clamp((p * s - 1) / (s - 2), 0, 1)
}
/**
 * How many previewed route-leg tails are memoised before the whole memo is
 * dropped (see `World.routeTails`). A trip has a handful of legs and only one
 * passenger is previewed at a time, so this is generous by two orders of
 * magnitude — it is a bound on a leak, not a working set.
 */
const ROUTE_TAIL_MEMO_MAX = 256
/**
 * Sim seconds a passenger takes to cross a doorway: the step in from the
 * platform, or the step out of the cabin onto it. Short, because the doorway is
 * a metre of floor — the wait is the queue behind it, not the step.
 */
const TRAIN_STEP_S = 0.8
/** Relaxation of the crowd collision pass: how much of an overlap to resolve per tick. */
const SEPARATION_RELAX = 0.5
/**
 * Lateral offsets (metres from stair centreline, + = rider's right) for 1 m, 2 m, and 3 m
 * stair flights. When nobody is traversing the opposite direction, riders spread naturally
 * across the full clear tread width instead of single-filing; when opposing traffic is
 * active, riders keep to their right half while still spreading organically across it.
 */
const STAIR_ONEWAY_LANES: readonly (readonly number[])[] = [
  [0.14, -0.14, 0.0],
  [0.52, -0.14, 0.20, -0.50],
  [0.96, 0.14, -0.62, 0.56, -0.22, -0.98],
]
const STAIR_KEEP_RIGHT_LANES: readonly (readonly number[])[] = [
  [0.17],
  [0.20, 0.56, 0.38],
  [0.22, 0.64, 1.02, 0.43, 0.83],
]
const STAIR_HALF_LIMIT: readonly number[] = [0.18, 0.60, 1.08]
const STAIR_KEEP_RIGHT_MIN: readonly number[] = [0.15, 0.16, 0.18]
const STAIR_JITTER: readonly number[] = [0.02, 0.05, 0.06]

function stairColumnOffset(columns: number, seq: number, agentId: number, oppositeBusy: boolean): number {
  const tier = Math.max(0, Math.min(STAIR_ONEWAY_LANES.length - 1, columns - 1))
  const lanes = oppositeBusy ? STAIR_KEEP_RIGHT_LANES[tier] : STAIR_ONEWAY_LANES[tier]
  const base = lanes[((seq % lanes.length) + lanes.length) % lanes.length]
  const u = (((agentId * 2654435761) >>> 0) / 4294967296 - 0.5) * 2
  const raw = base + u * STAIR_JITTER[tier]
  const lo = oppositeBusy ? STAIR_KEEP_RIGHT_MIN[tier] : -STAIR_HALF_LIMIT[tier]
  const hi = STAIR_HALF_LIMIT[tier]
  return Math.max(lo, Math.min(hi, raw))
}
/** Ceiling on a single agent's collision displacement in one tick, m. */
const SEPARATION_MAX = 0.6
/**
 * Uniform-grid cell for the collision pass. Smaller than the density grid's
 * NEIGHBOUR_CELL so a packed crowd only tests the few bodies actually within
 * PERSONAL_SPACE, instead of every body in a 6 m square.
 */
const COLLISION_CELL = 1.0

/** A zeroed metrics block for a freshly constructed or loaded world. */
function freshMetrics(simTime: number): Metrics {
  return {
    tick: 0,
    simTime,
    population: 0,
    crowdLos: 'A',
    leftBehind: 0,
    boarded: 0,
    alighted: 0,
    exited: 0,
    trainArrivals: 0,
    trainsLate: 0,
    gateQueue: 0,
    escalatorQueue: 0,
    liftQueue: 0,
    doorQueue: 0,
    period: 'peak',
    agentsCap: false,
    tickMs: 0,
    stuck: 0,
  }
}

/** Supporting cell z for a walk surface z (supports both whole-metre floors and half-storey stair landings). */
function floorZOf(z: number): number {
  return Math.round((z - 1) * 2) / 2
}

/** Dispatch/anchor key for one service: a (line, track) pair (§6.3). */
function trainKey(lineId: string, trackId: string): string {
  return `${lineId}|${trackId}`
}

export class World {
  data: StationData
  graph: StationGraph
  path: PathFinder
  rng: Rng
  seed: number
  tick = 0
  simTime = DEFAULT_SIM_TIME
  pool: AgentPool
  trains: Train[] = []
  doorsByLine = new Map<string, number[]>()
  /** Boarding-eligible door servers per line (filtered by per-platform boardSide when both doors are open). */
  boardDoorsByLine = new Map<string, number[]>()
  /** Door servers per (line, track) service — what each consist boards with. */
  doorsByTrack = new Map<string, number[]>()
  private doorAlightAllowed = new Uint8Array(0)
  private doorBoardAllowed = new Uint8Array(0)
  doorOwner = new Map<number, string>()
  doorEdge = new Map<number, { line: string; index: number }>()
  lineById = new Map<string, LineDef>()
  lineAnchors = new Map<string, LineAnchor>()
  nextDispatch = new Map<string, number>()
  private lastTerminalTrack = new Map<string, string>()
  /** Per-node live population, for the LOS overlay. */
  nodePop: Int32Array
  metrics: Metrics
  /**
   * The run's minute-by-minute record (§8.1, the 数据 window): the counters above,
   * read once a minute and posted to the app as they land. Dropped by `load`,
   * `restart` and `seek` — each of those starts a different run or a different day,
   * and a chart that spliced them would draw a cliff where the clock jumped.
   */
  history = new History()
  /**
   * The passenger whose route the renderer previews (the 选择 tool's floor line),
   * or -1 for none. Only `routeOf` reads it, and only the worker writes it: the
   * preview is an observation, never an input, so a selected agent walks exactly
   * as it would if nobody were watching it.
   */
  selectedAgent = -1
  /**
   * The walk legs ahead of the previewed route, memoised per agent and leg. The
   * head of the route (the leg being walked) moves every tick, but the tail only
   * changes when the agent finishes a leg, so the A* searches behind it are paid
   * once rather than once per frame.
   *
   * Capped, because an agent's id is never reused within a pool but the *entry*
   * would outlive the passenger: a preview that followed one passenger per click
   * for an hour would hold every leg it ever drew. A tail is a pure function of
   * the graph and the leg, so dropping the memo costs one A* per leg and never a
   * wrong answer (see `World.rebuild`, which drops it when the graph is re-cut).
   */
  private routeTails = new Map<string, Float32Array>()
  /** The graph the cached tails were computed against; a rebuild drops them. */
  private routeTailGraph: StationGraph | null = null
  /** Deterministic work queue of agents waiting for a path. */
  private gridL = 1
  private gridMinZ = 0
  private cGridW = 1
  private cGridH = 1
  private cGridMinX = 0
  private cGridMinY = 0
  private cHead = new Int32Array(1)
  private cTail = new Int32Array(1)
  private cHeadStamp = new Int32Array(1)
  private cStamp = 0
  private cNext = new Int32Array(1)
  private cActiveCells = new Int32Array(1)
  private cActiveCount = 0
  /** Crowd count within ~2 m of each collision cell's centre, for the derate. */
  private cellDensity = new Float32Array(1)
  private cellDensityStamp = new Int32Array(1)
  private densStamp = 0
  /**
   * The same crowd, counted from the bodies' side: every standing passenger
   * charges the cell it is in **and the ring around it**, so a cell with nobody
   * on it still knows who is standing next to it. `cellDensity` is filled only
   * where there are bodies (that is all the speed derate needs), which is
   * exactly the wrong way round for pricing the crowd around a gate.
   */
  private crowdNear = new Float32Array(1)
  private crowdNearStamp = new Int32Array(1)
  private nearStamp = 0
  private touchedNearCells = new Int32Array(1)
  private cellNodesStart = new Int32Array(2)
  private cellNodes = new Int32Array(0)
  private pricedNodes = new Int32Array(0)
  private pricedNodesCount = 0
  /**
   * Gate re-choices spent this tick. The fare-line decision skips the path cache
   * (§7.2), so it is a synchronous search inside the tick and has to be rationed
   * like one — at the gate's own cell too, where a wave arriving together used
   * to choose all at once. An agent the ration skips keeps `gateChosen` false
   * and retries next tick, so the wave spreads over ticks instead of stalling one.
   */
  private gateReplans = 0
  private gateTraffic!: GateTraffic
  /**
   * Patience re-routes spent this tick (`reRouteAroundQueue`). Same rationing as
   * the fare-line choice: without it every impatient agent runs a full synchronous
   * A* in the same tick. Reset beside `gateReplans` in `moveAgents`.
   */
  private rerouteReplans = 0
  private crowdReplans = 0
  private doorWaiting = new Map<number, Int32Array>()
  private doorLoads = new Int32Array(0)
  private nextTrainId = 1
  /** Scratch pose for `trainAt`, so pinning a cabin needs no allocation. */
  private poseScratch: TrainAt = { x: 0, y: 0, z: 0, fx: 1, fy: 0 }
  /**
   * Whether this world enforces §4.5's fare line. Defaults to `ZONE_LINES_BLOCK`,
   * which is off while the demo's zone paint is unfinished; a test — or a station
   * that wants the rule — passes its own answer.
   */
  readonly zoneBarriers: boolean
  /** Active routing backend: `'sparse'` (default) or `'legacy'` rollback switch. */
  routingMode: RoutingMode
  /** World-scoped sparse router retaining validated sectors, fields and samples across rebuilds. */
  sparseRouter: SparseRouter | null = null
  private sparseOptions: SparseRouterOptions | undefined

  constructor(
    data: StationData,
    seed = 1234567,
    opts: { zoneBarriers?: boolean; routingMode?: RoutingMode; sparseOptions?: SparseRouterOptions } = {},
  ) {
    this.data = data
    this.seed = seed
    this.rng = new Rng(seed)
    this.simTime = DEFAULT_SIM_TIME
    this.zoneBarriers = opts.zoneBarriers ?? ZONE_LINES_BLOCK
    this.routingMode = opts.routingMode ?? 'sparse'
    this.sparseOptions = opts.sparseOptions
    const g = buildGraph(data, this.zoneBarriers)
    this.graph = g
    this.path = new PathFinder(g)
    this.pool = new AgentPool(this.rng)
    this.nodePop = new Int32Array(g.nodeCount)
    this.metrics = freshMetrics(this.simTime)
    this.history.reset(this.simTime)
    this.rebuild(false, true)
  }

  private useSparseRouting(): boolean {
    return this.routingMode === 'sparse' && this.sparseRouter !== null && this.path.routeSearch === null
  }

  /** Notify the sparse router of a real Pause -> Play transition (§3 / §4.5). */
  notifyPlayResumed(): void {
    this.sparseRouter?.notifyPlayResumed()
  }

  /** Diagnostic routing statistics when sparse routing is active. */
  routingStats(): SparseRoutingStats | null {
    return this.sparseRouter ? this.sparseRouter.stats() : null
  }

  /**
   * Load a different station: a full simulation reset. Switching station is not
   * an edit — every agent, train, queue, metric, the clock and the RNG stream
   * start over, or the old crowd from the old document would walk the new one.
   * `rebuild()` is the edit path and deliberately keeps the crowd in place.
   */
  load(data: StationData, seed = data.seed, startSeconds = DEFAULT_SIM_TIME): void {
    this.data = data
    this.seed = seed
    this.rng = new Rng(seed)
    this.simTime = startSeconds
    this.tick = 0
    this.pool = new AgentPool(this.rng)
    this.trains = []
    this.nextTrainId = 1
    this.lastTerminalTrack.clear()
    this.metrics = freshMetrics(startSeconds)
    this.selectedAgent = -1
    this.routeTails.clear()
    this.routeTailGraph = null
    this.history.reset(startSeconds)
    this.rebuild(false, true)
  }

  /**
   * Empty the simulation without changing the station or the clock: every agent,
   * train, queue and metric starts over, and the RNG reseeds so a restart is
   * deterministic. This is the "remove all agents" action — `load()` is for
   * switching documents, this keeps the one being watched.
   */
  restart(): void {
    this.rng = new Rng(this.seed)
    this.pool = new AgentPool(this.rng)
    this.trains = []
    this.nextTrainId = 1
    this.lastTerminalTrack.clear()
    this.metrics = freshMetrics(this.simTime)
    // Nobody survives a restart, so the previewed passenger goes with the crowd.
    this.selectedAgent = -1
    this.routeTails.clear()
    this.routeTailGraph = null
    this.history.reset(this.simTime)
    this.rebuild(true)
  }

  /**
   * The station's authored day (§9.6C 时刻): its operating hours, its two peak windows and
   * the demand curves' knobs (one set for 工作日, one for 非工作日), normalized once per
   * `rebuild()` so the tick loop only ever reads plain numbers. Document data read there
   * rather than cached at construction, so an edit that reaches `this.data` takes effect
   * with no second copy to keep in step.
   */
  private day: DemandInput = DEFAULT_DEMAND_INPUT
  /**
   * The station's calendar (§9.6C 日期类型): which date day 0 is, and which dates are
   * holidays. Normalized here like the rest of the authored day, so `dayAt` is only ever asked
   * about a calendar the day can hold — a pick in the 时刻 window's calendar included.
   */
  private calendar: SimCalendar = DEFAULT_CALENDAR
  /**
   * The current day's kind — §7.4's `calendar(dayOfYear)`. Refreshed when the
   * calendar day rolls over: `dayAt` per tick would compute a civil date 64 times a second
   * for an answer that changes once a day.
   */
  private dayTypeCache: { index: number; type: DayType } = { index: Number.NaN, type: 'workday' }

  /** §6.5/§7.4: refresh only demand and dispatch inputs; retain live journeys,
   * trains, queues, route caches, collision buffers and RNG state. */
  updatePopulation(edit: PopulationEdit): void {
    const oldPeriod = periodOf(this.simTime, this.day.service, this.day.peaks, this.dayType() === 'workday')
    const oldHeadways = new Map(this.data.lines.map(l => [l.id, l.headwayProfile[oldPeriod]]))
    this.data = applyPopulationEdit(this.data, edit)
    for (const line of this.data.lines) this.lineById.set(line.id, line)
    for (const e of edit.exits) if (e.name !== undefined) {
      const exit = this.graph.exits.find(x => x.id === e.id)
      if (exit) exit.name = e.name
    }
    if (edit.settings) this.refreshDay()
    const period = periodOf(this.simTime, this.day.service, this.day.peaks, this.dayType() === 'workday')
    this.metrics.period = period
    if (!edit.headways && !edit.settings) return
    for (const line of this.data.lines) {
      const delta = line.headwayProfile[period] - (oldHeadways.get(line.id) ?? line.headwayProfile[period])
      if (delta === 0) continue
      const tracks = this.serviceTracks(line.id)
      for (const track of this.dispatchSlots(tracks)) {
        const key = trainKey(line.id, track?.id ?? '')
        const next = this.nextDispatch.get(key)
        if (next !== undefined && next > this.simTime) this.nextDispatch.set(key, Math.max(this.simTime, next + delta))
      }
    }
  }

  private refreshDay(): void {
    this.day = {
      service: normalizeService(this.data.service),
      peaks: normalizePeaks(this.data.peaks),
      ...normalizeDayDemand(this.data.demand),
    }
    this.calendar = normalizeCalendar(this.data.calendar)
    this.dayTypeCache.index = Number.NaN
  }

  /**
   * Move the clock to `seconds` — the 时刻 window's calendar pick, and §7.9's scrub (§7.9 "drag the
   * timeline to 07:50"). The crowd, the queues and the trains in flight are **untouched**: what
   * changes is the day the demand is drawn from and the period the timetable is in.
   *
   * The **dispatch schedule is dropped**, because `nextDispatch` holds absolute sim times: seeking
   * backwards from a run's 22nd day to its 1st would otherwise stall every train until the clock
   * came round to that date again — the exact bug a scrubber has to avoid.
   */
  seek(seconds: number): void {
    this.simTime = seconds
    this.metrics.simTime = seconds
    this.metrics.period = periodOf(seconds, this.day.service, this.day.peaks, dayAt(seconds, this.calendar).dayType === 'workday')
    this.dayTypeCache.index = Number.NaN
    this.nextDispatch.clear()
    // The record is the run's, and a seek puts the run on another day: starting it
    // over here is what keeps a chart from drawing an hour-wide cliff at the jump.
    this.history.reset(seconds)
  }

  /** Rebuild the graph from static data and reset derived state. */
  private roads: Road[] = []
  /** Precomputed turnstile geometry, solid cabinet envelopes, and cached queue slots. */
  private gateField: GateField = { byServer: new Map(), byFloor: new Map() }
  /** Platform-side half of edge cells; prepared once with the routing graph. */
  private platformFloor = new Map<number, readonly [number, number]>()
  private screeningLanes = new Map<number, { committed: Set<number>; queue: number[]; crossing?: number }>()
  private screeningRequired = false
  private screeningRoutes = new Map<string, Array<{ node: number; entry: number; exit: number; path: Int32Array; cost: number }>>()

  rebuild(reuseGraph = false, isNewSession = false): void {
    this.doorWaiting.clear()
    this.screeningLanes.clear()
    this.screeningRoutes.clear()
    this.screeningRequired = this.data.modules.some(module => module.type === 'metal-detector')
    this.roads = this.data.modules.filter((m): m is Road => m.type === 'road')
    // The authored day is document data: re-read and re-normalize it on every rebuild,
    // which is the same path a live edit takes (`build` → `rebuild`).
    this.refreshDay()
    const prevSparseTopo = this.sparseRouter ? this.sparseRouter.topology : null
    if (!reuseGraph) {
      this.graph = buildGraph(this.data, this.zoneBarriers)
      this.gateField = buildGateField(this.graph, this.data.modules)
      this.platformFloor.clear()
      for (const p of this.graph.platforms) {
        const edge = this.data.modules.find(m => m.id === p.id)
        if (edge?.type !== 'platform-edge') continue
        const inward = rotateLocal(edge.rot, 0, edge.cfg.side === 'right' ? -1 : 1)
        for (const node of p.cells) this.platformFloor.set(node, inward)
      }
      // A tail is a list of node ids, so every one of them is stale the moment the
      // graph is re-cut — dropped here rather than left to the identity check in
      // `routeTail`, which only fires on the next preview.
      this.routeTails.clear()
      this.routeTailGraph = this.graph
      this.nodePop = new Int32Array(this.graph.nodeCount)
      this.doorsByLine.clear()
      this.boardDoorsByLine.clear()
      this.doorLoads = new Int32Array(this.graph.servers.length)
      this.doorAlightAllowed = new Uint8Array(this.graph.servers.length)
      this.doorBoardAllowed = new Uint8Array(this.graph.servers.length)
      this.doorsByTrack.clear()
      this.doorOwner.clear()
      this.doorEdge.clear()
      this.lineById.clear()
      for (const l of this.data.lines) this.lineById.set(l.id, l)
      this.computeLineAnchors()
      const trackEdgeDoors = new Map<string, { track: TrackModule; entries: Array<{ side: 'left' | 'right'; doors: number[] }> }>()
      for (const p of this.graph.platforms) {
        const arr = this.doorsByLine.get(p.line) ?? []
        for (const d of p.doors) {
          arr.push(d)
          this.doorOwner.set(d, p.line)
          this.doorEdge.set(d, { line: p.line, index: p.doors.indexOf(d) })
          this.doorAlightAllowed[d] = 1
          this.doorBoardAllowed[d] = 1
        }
        this.doorsByLine.set(p.line, arr)
        // Each platform belongs to the rail that derived it (`cfg.from`), so a
        // consist boards only at its own screen doors. Edges that predate
        // `cfg.from` fall back to the rail of the same direction, or the line's
        // only rail.
        const edgeMod = this.data.modules.find((m) => m.id === p.id)
        const from = edgeMod?.type === 'platform-edge' ? edgeMod.cfg.from : undefined
        const rails = this.serviceTracks(p.line)
        const track = rails.find((t) => t.id === from)
          ?? rails.filter((t) => (t.cfg.dir ?? this.lineById.get(p.line)?.direction) === p.dir)[0]
          ?? rails[0]
        if (track !== undefined) {
          const key = trainKey(p.line, track.id)
          const tarr = this.doorsByTrack.get(key) ?? []
          for (const d of p.doors) tarr.push(d)
          this.doorsByTrack.set(key, tarr)
          if (p.doors.length > 0) {
            let group = trackEdgeDoors.get(key)
            if (!group) {
              group = { track, entries: [] }
              trackEdgeDoors.set(key, group)
            }
            group.entries.push({ side: p.side, doors: p.doors })
          }
        }
      }
      // Apply per-platform alighting/boarding side policy only when both sides
      // have open doors; single-sided platforms always allow both on their sole side.
      for (const { track, entries } of trackEdgeDoors.values()) {
        if (track.cfg.tunnel || track.cfg.bridge) continue
        const hasLeft = entries.some((e) => e.side === 'left')
        const hasRight = entries.some((e) => e.side === 'right')
        if (!hasLeft || !hasRight) continue
        const alightSide = platformAlightSide(track)
        const boardSide = platformBoardSide(track)
        const line = this.lineById.get(track.cfg.line)
        const dirSign = line ? trainApproachSign(track, line, connectedRailRun(track, this.data.modules)) : (track.cfg.dir === 'down' ? -1 : 1)
        for (const entry of entries) {
          const canAlight = platformSideAllowed(alightSide, entry.side, true, dirSign) ? 1 : 0
          const canBoard = platformSideAllowed(boardSide, entry.side, true, dirSign) ? 1 : 0
          for (const d of entry.doors) {
            this.doorAlightAllowed[d] = canAlight
            this.doorBoardAllowed[d] = canBoard
          }
        }
      }
      for (const [lineId, allDoors] of this.doorsByLine) {
        const boardable = allDoors.filter((d) => this.doorBoardAllowed[d] !== 0)
        if (boardable.length > 0) this.boardDoorsByLine.set(lineId, boardable)
      }
    } else {
      this.nodePop.fill(0)
      this.doorLoads.fill(0)
      for (const geo of this.gateField.byServer.values()) {
        geo.passingPos = false
        geo.passingNeg = false
        geo.countPos = 0
        geo.countNeg = 0
        geo.tailDepthPos = 0
        geo.tailDepthNeg = 0
      }
    }
    let sparseDiff: ReturnType<SparseRouter['onCommit']> | null = null
    if (this.routingMode === 'sparse') {
      if (!this.sparseRouter) {
        this.sparseRouter = new SparseRouter(this.graph, this.seed, this.sparseOptions)
      } else if (isNewSession) {
        this.sparseRouter.resetForNewDocument(this.graph, this.seed)
      } else if (reuseGraph) {
        this.sparseRouter.resetForRestart(this.graph)
      } else {
        sparseDiff = this.sparseRouter.onCommit(this.graph, this.seed)
      }
    }
    // Search queues, congestion and forecasts are dynamic even when topology is
    // retained. Their fresh state must match a full restart, including lifts.
    this.path = new PathFinder(this.graph)
    this.gateTraffic = new GateTraffic(this.graph)
    this.path.gateWait = (s, dir) => this.gateTraffic.wait(s, dir)
    this.routeTails.clear()
    this.routeTailGraph = this.graph
    // Reset server queues; agents will re-request on the next tick.
    for (const s of this.graph.servers) {
      s.queue.length = 0
      s.cooldown = 0
      s.served = 0
      s.waitAccum = 0
      s.waitCount = 0
      s.lane = 0
      s.activeCustomer = undefined
      if (s.ramp) {
        s.ramp.next = 0
      }
      if (s.lift) {
        const car = s.lift
        car.at = 0; car.z = car.stopZ[0]
        car.legFrom = 0; car.legTo = 0; car.moveT = 0; car.moveTotal = 0
        car.phase = 'idle'; car.t = 0; car.door = 0; car.riders.length = 0
      }
    }
    /**
     * A consist still on the road holds its own doorways, and an edit re-cuts
     * them: the screen a car door meets can move, appear or go. When that
     * happens the cabin those passengers were seated in is no longer the cabin
     * that was drawn, so they are set down — without a left-behind mark, since
     * an edit is not the station failing to serve them.
     */
    for (const train of this.trains) {
      const key = trainKey(train.line, train.track)
      const doors = this.doorsByTrack.get(key) ?? this.doorsByLine.get(train.line) ?? []
      const flowKey = this.doorFlowSignature(doors)
      const same = doors.length === train.doors.length
        && doors.every((d, i) => d === train.doors[i])
        && train.doorFlowKey === flowKey
      train.doors = doors
      train.doorFlowKey = flowKey
      if (same) continue
      for (const a of this.pool.live) {
        if (a.train === train.id) this.pool.kill(a)
      }
      train.cabins = doors.map(() => [])
      train.cabinDepth = doors.map(() => 0)
      train.cabinRows = doors.map(() => 0)
      train.doorT = doors.map(() => 0)
      train.inFlight = doors.map(() => 0)
      train.boardings = doors.map(() => 0)
      train.alightLeft = 0
      train.onboard = 0
    }
    const newSparseTopo = this.sparseRouter ? this.sparseRouter.topology : null
    this.pool.forEach((a) => {
      a.screening = undefined
      // An edit may pave the tile beneath a standing passenger (§7.2). Move it
      // to the nearest remaining floor on that level before replanning.
      let relocated = false
      if (a.train < 0 && a.state !== STATE_RIDING && roadContainsPoint(this.roads, a.x, a.y, Math.round(a.z) - 1)) {
        relocated = true
        let nearest = -1, distance = Infinity
        for (let node = 0; node < this.graph.nodeCount; node++) {
          if (this.graph.nodeZ[node] !== Math.round(a.z)) continue
          const d = (this.graph.nodeX[node] - a.x) ** 2 + (this.graph.nodeY[node] - a.y) ** 2
          if (d < distance) { nearest = node; distance = d }
        }
        if (nearest < 0) this.pool.kill(a)
        else { a.x = this.graph.nodeX[nearest]; a.y = this.graph.nodeY[nearest]; a.vx = 0; a.vy = 0 }
      }
      // Preserve maximal legal walking prefix when sparse topology remaps surviving tiles (§3 / §4.5).
      if (!relocated && !a.dead && a.train < 0 && a.state === STATE_WALKING && a.server < 0 &&
          a.walker && prevSparseTopo && newSparseTopo && !isNewSession && !reuseGraph && a.path.length > a.pathIdx) {
        const w = a.walker
        const newGoal = w.goalKey >= 0 ? (newSparseTopo.tileKeyToNode.get(w.goalKey) ?? -1) : -1
        const remapped: number[] = []
        for (let i = a.pathIdx; i < a.path.length; i++) {
          const oldN = a.path[i]
          if (oldN < 0 || oldN >= prevSparseTopo.nodeTileKey.length) break
          const newN = newSparseTopo.tileKeyToNode.get(prevSparseTopo.nodeTileKey[oldN])
          if (newN === undefined) break
          if (remapped.length > 0 && this.findEdge(remapped[remapped.length - 1], newN) < 0) break
          remapped.push(newN)
        }
        const leg = a.legs[a.legIdx]
        let legValid = newGoal >= 0 && leg !== undefined
        if (legValid && leg.kind === 'line') {
          const doorSrv = this.graph.servers.findIndex((s) => s.kind === 'door' && s.node === newGoal)
          if (doorSrv >= 0 && this.doorBoardAllowed[doorSrv] !== 0) a.door = doorSrv
          else legValid = false
        }
        if (legValid && remapped.length > 0) {
          for (const l of a.legs) l.node = -1
          leg.node = newGoal
          a.path = Int32Array.from(remapped)
          a.pathIdx = 0
          a.fromNode = remapped[0]
          a.destNode = newGoal
          a.servedFor = -1
          a.rampApproach = undefined
          a.awaitingPath = false
          w.goalNode = newGoal
          w.pendingCoarseId = -1
          w.pendingFineKey = null
          w.candidateCoarseId = -1
          w.segmentEndsAtGoal = remapped[remapped.length - 1] === newGoal
          w.segmentEndsAtService = false
          if (!sparseDiff?.routingNeutral) {
            w.itinerary = null
            w.stepIdx = 0
          }
          this.sparseRouter?.refreshWalkerClaims(a, this.tick)
          return
        }
      }
      this.sparseRouter?.claims.release(a.id)
      a.walker = null
      a.path = EMPTY_PATH
      for (const leg of a.legs) leg.node = -1
      a.awaitingPath = false
      a.servedFor = -1
      a.pathIdx = 0
      a.fromNode = -1
      a.destNode = -1
      a.server = -1
      a.rampApproach = undefined
      a.activity = 0
      a.activeStop = ''
      a.wait = 0
      a.patienceWait = 0
      a.state = STATE_ARRIVING
      // A rider is *not* unpinned here: the loop above sets a consist's riders
      // down only when its doorways were re-cut, and a rebuild that left them
      // alone has to leave the wave riding (see the cabin's own test).
      a.liftServer = -1
      a.liftBoard = -1
      a.liftDest = -1
      a.liftPhase = 0
      a.liftT = 0
    })
    if (!reuseGraph) this.setupGrid()
    else {
      this.cStamp = 0; this.cHeadStamp.fill(0); this.cActiveCount = 0
      this.densStamp = 0; this.cellDensityStamp.fill(0)
      this.nearStamp = 0; this.crowdNearStamp.fill(0)
      this.pricedNodesCount = 0
    }
    const previousDispatch = this.nextDispatch
    this.nextDispatch = new Map()
    let stagger = 0
    for (const l of this.data.lines) {
      const tracks = this.serviceTracks(l.id)
      if (!tracks.some(track => track.cfg.dir === 'terminal')) this.lastTerminalTrack.delete(l.id)
      for (const track of this.dispatchSlots(tracks)) {
        const key = trainKey(l.id, track?.id ?? '')
        const held = !track && this.lastTerminalTrack.has(l.id) ? previousDispatch.get(key) : undefined
        this.nextDispatch.set(key, held ?? this.simTime + stagger)
        stagger += 13
      }
    }
    for (const lineId of this.lastTerminalTrack.keys()) {
      if (!this.lineById.has(lineId)) this.lastTerminalTrack.delete(lineId)
    }
  }

  /**
   * The rails a line runs trains on: one consist per (line, track) (§6.3).
   * Tunnel runs are extensions, not berths — unless the line owns nothing
   * else, so a tunnel-only line still shows a train. Document order, keeping
   * dispatch deterministic (§7.6).
   */
  private serviceTracks(lineId: string): TrackModule[] {
    const bound = this.data.modules.filter((m): m is TrackModule => m.type === 'track' && m.cfg.line === lineId)
    const platforms = bound.filter((t) => !t.cfg.tunnel && !t.cfg.bridge)
    return platforms.length > 0 ? platforms : bound
  }

  /** The terminal pool shares the empty-track schedule key used by lines with no tracks. */
  private dispatchSlots(tracks: TrackModule[]): Array<TrackModule | undefined> {
    if (tracks.length === 0) return [undefined]
    const firstTerminal = tracks.find(track => track.cfg.dir === 'terminal')
    if (!firstTerminal) return tracks
    return tracks.filter(track => track.cfg.dir !== 'terminal' || track === firstTerminal)
      .map(track => track === firstTerminal ? undefined : track)
  }

  private nextTerminalIndex(lineId: string, ids: readonly string[]): number {
    const last = this.lastTerminalTrack.get(lineId)
    return last === undefined ? 0 : (ids.indexOf(last) + 1) % ids.length
  }

  private setupGrid(): void {
    const g = this.graph
    this.gridMinZ = g.levelsZ.length ? Math.floor(g.levelsZ[0]) - 2 : -8
    this.gridL = clamp(g.levelsZ.length + 4, 2, 32)
    this.cGridMinX = Math.floor(g.minX) - 2
    this.cGridMinY = Math.floor(g.minY) - 2
    this.cGridW = clamp(Math.ceil((g.maxX - g.minX) / COLLISION_CELL) + 4, 4, 1024)
    this.cGridH = clamp(Math.ceil((g.maxY - g.minY) / COLLISION_CELL) + 4, 4, 1024)
    const band = this.cGridW * this.cGridH
    const cnb = band * this.gridL
    const cap = Math.max(64, this.pool.count + 64)
    this.cHead = new Int32Array(cnb)
    this.cTail = new Int32Array(cnb)
    this.cHeadStamp = new Int32Array(cnb)
    this.cStamp = 0
    this.cNext = new Int32Array(cap)
    this.cActiveCells = new Int32Array(cap)
    this.cActiveCount = 0
    this.cellDensity = new Float32Array(cnb)
    this.cellDensityStamp = new Int32Array(cnb)
    this.densStamp = 0
    this.crowdNear = new Float32Array(cnb)
    this.crowdNearStamp = new Int32Array(cnb)
    this.nearStamp = 0
    this.touchedNearCells = new Int32Array(Math.max(256, cap * 25))
    // Precompute CSR map from collision cell -> graph nodes for exact-replay
    // touched-cell congestion pricing without scanning all graph nodes per tick.
    const counts = new Int32Array(cnb)
    const nodeCells = new Int32Array(g.nodeCount)
    for (let n = 0; n < g.nodeCount; n++) {
      const c = this.collisionCellIndex(g.nodeX[n], g.nodeY[n], g.nodeZ[n], band)
      nodeCells[n] = c
      counts[c]++
    }
    const starts = new Int32Array(cnb + 1)
    let acc = 0
    for (let c = 0; c < cnb; c++) {
      starts[c] = acc
      acc += counts[c]
    }
    starts[cnb] = acc
    const nodes = new Int32Array(g.nodeCount)
    for (let c = 0; c < cnb; c++) counts[c] = starts[c]
    for (let n = 0; n < g.nodeCount; n++) {
      nodes[counts[nodeCells[n]]++] = n
    }
    this.cellNodesStart = starts
    this.cellNodes = nodes
    this.pricedNodes = new Int32Array(g.nodeCount)
    this.pricedNodesCount = 0
  }

  /* -------------------------------------------------------------- public */

  tickOnce(): Metrics {
    const t0 = performanceNowMs()
    this.tick++
    this.simTime += SIM_DT
    const workday = this.dayType() === 'workday'
    const period = periodOf(this.simTime, this.day.service, this.day.peaks, workday)

    this.dispatchTrains(period)
    this.spawnStreet(period)
    this.stepServers()
    this.moveAgents()
    this.pool.compact()
    this.computeMetrics(period)
    // The minute's own read (§8.1): a no-op on 59 ticks out of 60.
    this.history.sample(this.metrics)
    // The path cache is keyed on (from, to, needsClass); queue waits drift, so
    // refresh it periodically and let new legs rebalance (§7.2 trigger 3).
    if (this.tick % 60 === 0) this.path.clear()

    const ms = performanceNowMs() - t0
    this.metrics.tickMs = ms
    return this.metrics
  }

  /**
   * Write a render buffer: [x, y, z, render state, packed activity, id] per live agent.
   * StairWalking refines Riding for presentation; capacity and routing stay Riding. The id
   * is what lets the renderer interpolate the same agent across frames; slots
   * move around as agents die because `pool.compact()` shifts the live list.
   */
  writeTransfer(out: Float32Array): number {
    let n = 0
    const live = this.pool.live
    const exitDecks = this.graph.exitDeckCells
    const hasExitDecks = exitDecks.size > 0
    for (let i = 0; i < live.length; i++) {
      const a = live[i]
      const o = i * 6
      out[o] = a.x
      out[o + 1] = a.y
      let z = a.z
      if (hasExitDecks && a.state !== STATE_RIDING && a.train < 0) {
        const cell = Math.floor(z + 1e-3)
        if (exitDecks.has(packKey(Math.floor(a.x), Math.floor(a.y), cell - 1))) {
          z = cell + EXIT_BASE_HEIGHT
        }
      }
      out[o + 2] = z
      const ridingTrain = a.train >= 0 && a.trainPhase === 1 ? this.trainById(a.train) : undefined
      const trainMoving = ridingTrain !== undefined && (ridingTrain.state === 'approach' || ridingTrain.state === 'depart')
      out[o + 3] = a.state === STATE_RIDING && a.rideWalking
        ? (a.liftServer >= 0 ? AgentRenderState.Walking : AgentRenderState.StairWalking)
        : trainMoving
          ? AgentRenderState.Riding
          : a.state
      out[o + 4] = this.activityTransfer(a)
      out[o + 5] = a.id
      n++
    }
    return n
  }

  private liftDoorOutYaw(car: NonNullable<ServerDef['lift']>, refNode: number): number {
    const [fx, fy] = liftDoorDir(car.rot, car.axis)
    const front = refNode >= 0 && refNode < this.graph.nodeX.length
      ? liftLandingSide(car, this.graph.nodeX[refNode], this.graph.nodeY[refNode]) === 1
      : true
    return Math.atan2(front ? fy : -fy, front ? fx : -fx)
  }

  private queueFacingYaw(a: Agent, s: ServerDef | undefined): number {
    if (!s) return a.activityYaw
    const g = this.graph
    if (s.ramp && s.exitNode >= 0) {
      if (a.rampApproach && a.rampApproach.length > 0) {
        const dx = g.nodeX[a.rampApproach[0]] - a.x
        const dy = g.nodeY[a.rampApproach[0]] - a.y
        if (dx * dx + dy * dy > 1e-6) return Math.atan2(dy, dx)
      }
      const rdx = g.nodeX[s.exitNode] - g.nodeX[s.node]
      const rdy = g.nodeY[s.exitNode] - g.nodeY[s.node]
      const rlen = Math.hypot(rdx, rdy)
      if (rlen > 1e-4) {
        const ux = rdx / rlen
        const uy = rdy / rlen
        const ex = g.nodeX[s.node] + s.ramp.dx
        const ey = g.nodeY[s.node] + s.ramp.dy
        const tx = ex + ux * 0.85
        const ty = ey + uy * 0.85
        const ahead = (ex - a.x) * ux + (ey - a.y) * uy
        if ((ahead <= 0.65 && Math.hypot(ex - a.x, ey - a.y) <= 1.25)
          || (tx - a.x) * ux + (ty - a.y) * uy <= 0.15) {
          return Math.atan2(uy, ux)
        }
        return Math.atan2(ty - a.y, tx - a.x)
      }
    }
    if (s.kind === 'lift' && s.lift) {
      const car = s.lift
      const refNode = a.liftBoard >= 0 ? a.liftBoard : s.node
      const [fx, fy] = liftDoorDir(car.rot)
      const front = refNode >= 0 && refNode < g.nodeX.length
        ? liftLandingSide(car, g.nodeX[refNode], g.nodeY[refNode]) === 1
        : true
      const ox = front ? fx : -fx
      const oy = front ? fy : -fy
      const doorX = car.x + car.size / 2 + ox * (car.size / 2)
      const doorY = car.y + car.size / 2 + oy * (car.size / 2)
      if (Math.hypot(doorX - a.x, doorY - a.y) <= 1.5
        || (a.x - doorX) * ox + (a.y - doorY) * oy <= 0.1) {
        return Math.atan2(-oy, -ox)
      }
      return Math.atan2(doorY - a.y, doorX - a.x)
    }
    if (s.stop && s.stop.x !== undefined && s.stop.y !== undefined) {
      const dx = s.stop.x - a.x
      const dy = s.stop.y - a.y
      if (dx * dx + dy * dy < 0.35 * 0.35) return s.stop.yaw ?? a.activityYaw
      return Math.atan2(dy, dx)
    }
    const dx = g.nodeX[s.node] - a.x
    const dy = g.nodeY[s.node] - a.y
    if (dx * dx + dy * dy < 0.15 * 0.15 && s.kind === 'door' && s.platformInward) {
      return Math.atan2(-s.platformInward[1], -s.platformInward[0])
    }
    return dx * dx + dy * dy > 1e-6 ? Math.atan2(dy, dx) : a.activityYaw
  }

  private readerYaw(a: Agent, s: ServerDef): number {
    const gate = this.gateField.byServer.get(s.id)
    if (!gate) return this.queueFacingYaw(a, s)
    const side = gateWaitSideSign(this.graph, gate, a.gateWaitNode, a.x, a.y, a.gateDir)
    return Math.atan2(-side * gate.fy, -side * gate.fx)
  }

  private activityTransfer(a: Agent): number {
    const elapsed = (this.tick - a.activityStart) * SIM_DT
    const railRide = a.state === STATE_RIDING && (a.activity === 7 || a.activity === 14)
    if (a.activity && elapsed >= 0 && (railRide || a.activeStop || elapsed < a.activityTotal)) {
      const time = a.activeStop ? dwellTimeline(elapsed, a.activityTotal, a.activity)
        : a.activity === 5 || a.activity === 6 ? a.activityVariant * 4 + elapsed * 2
        : a.activity === 11 ? 2.5 + elapsed * 2
        : a.activity === 7 || a.activity === 14 ? railTimeline(a.rideTotal-a.rideT,a.rideTotal,a.activityVariant)
        : dwellTimeline(elapsed,a.activityTotal,a.activity)
      return packActivity(a.activity, time, a.activityYaw)
    }
    if (a.train >= 0 && a.trainPhase === 1) {
      const train = this.trainById(a.train)
      if (train && (train.state === 'approach' || train.state === 'depart' || a.state === STATE_RIDING)) {
        const anchor = this.trainAnchor(train)
        const s = this.graph.servers[train.doors[a.trainDoor]]
        if (anchor && s) {
          const dx = this.graph.nodeX[s.node] - anchor.x
          const dy = this.graph.nodeY[s.node] - anchor.y
          const side = (-dx * anchor.fy + dy * anchor.fx) >= 0 ? 1 : -1
          const face = a.state === STATE_RIDING ? -side : side
          const yaw = Math.atan2(face * anchor.fx, -face * anchor.fy)
          return packActivity(12, (this.tick * SIM_DT + a.id * .71) % 12, yaw)
        }
      }
    }
    if (a.state === STATE_RIDING && a.liftServer >= 0 && a.liftPhase === 1 && !a.rideWalking) {
      const car = this.graph.servers[a.liftServer]?.lift
      if (car) {
        const yaw = this.liftDoorOutYaw(car, a.liftDest >= 0 ? a.liftDest : a.liftBoard)
        return packActivity(12, (this.tick * SIM_DT + a.id * .71) % 12, yaw)
      }
    }
    if (a.state === STATE_QUEUING || a.state === STATE_WAITING) {
      const s = this.graph.servers[a.server]
      if (s?.kind === 'gate' && !a.gateSideBlocked &&
          Math.hypot(a.x - this.graph.nodeX[s.node], a.y - this.graph.nodeY[s.node]) < 1.55) {
        // Prepare the same prop before admission. The renderer phases it
        // from the distance to the approaching face of the cabinet.
        return packActivity(activityChoice(a.id, 0x23ad) < .4 ? 5 : 6, 0, this.readerYaw(a, s))
      }
      const yaw = this.queueFacingYaw(a, s)
      return packActivity(s?.kind === 'door' ? 13 : 12, (this.tick * SIM_DT + a.id * .71) % 12, yaw)
    }
    return 0
  }

  snapshot(): DynamicSnapshot {
    const agents: DynamicSnapshot['agents'] = []
    for (const a of this.pool.live) {
      agents.push({ id: a.id, seed: a.seed, x: a.x, y: a.y, z: a.z, state: a.state, trip: a.trip, legIdx: a.legIdx, pathIdx: a.pathIdx })
    }
    return { rng: this.rng.state, tick: this.tick, simTime: this.simTime, agents }
  }

  /* ------------------------------------------------------------ spawning */

  /**
   * The demand multiplier at this instant: `sim/demand.ts`'s curve for the day the
   * calendar is on — the same samples the 时刻 window plots — scaled by the period
   * the timetable is in. The period is handed in because `tickOnce` has already
   * asked for it: asking twice is two chances to answer differently.
   */
  private curve(period: Period): number {
    const workday = this.dayType() === 'workday'
    const knobs = workday ? this.day.workday : this.day.offday
    return demandAt(hourOfDay(this.simTime), period, knobs)
  }

  /** The day type the calendar is on, refreshed when the simulated day rolls over. */
  private dayType(): DayType {
    const index = Math.floor(this.simTime / SIM_DAY)
    if (this.dayTypeCache.index !== index) {
      this.dayTypeCache = { index, type: dayAt(this.simTime, this.calendar).dayType }
    }
    return this.dayTypeCache.type
  }

  private spawnStreet(period: 'peak' | 'offpeak' | 'late'): void {
    if (this.pool.count >= MAX_AGENTS) {
      this.metrics.agentsCap = true
      return
    }
    const curve = this.curve(period)
    for (const e of this.graph.exits) {
      const mod = this.data.modules.find((m) => m.id === e.id)
      if (!mod || mod.type !== 'exit') continue
      const cfg = mod.cfg
      if (!cfg.open || cfg.inRate <= 0) continue
      const n = this.rng.poissonHour(cfg.inRate * curve, SIM_DT)
      for (let k = 0; k < n; k++) {
        if (this.pool.count >= MAX_AGENTS) return
        this.spawnAtNode(e.node, 'exit:' + e.id, this.sampleTripFromStreet(e.node))
      }
    }
  }

  private sampleTripFromStreet(origin = -1): Trip {
    const lineIds = this.data.lines.map((l) => l.id)
    const board = lineIds.length > 0 && this.rng.chance(0.55)
    const dest = board ? 'line:' + lineIds[0] : 'exit:' + this.pickExitId()
    const stops = this.sampleErrands(origin, true, board)
    return { origin: '', stops, dest }
  }

  private sampleErrands(origin: number, entry: boolean, boarding = true): string[] {
    const stops: string[] = []
    const choice = this.rng.next()
    const kinds = entry
      ? choice < .25 ? boarding ? ['tvm', 'vending'] : ['vending'] : choice < .30 ? ['shelf', 'shop', 'retail'] : choice < .34 ? ['bench'] : choice < .37 ? ['cubicle'] : []
      : choice < .08 ? ['vending'] : choice < .12 ? ['shelf', 'shop', 'retail'] : choice < .15 ? ['bench'] : choice < .17 ? ['cubicle'] : []
    const g = this.graph
    // Local errands only: never send somebody across the station or a fare
    // boundary for a discretionary drink. Unreachable optional legs are skipped.
    const candidates = g.stops.filter(s => kinds.includes(s.kind) && s.publicShop!==false &&
      (s.kind !== 'bench' || s.server === undefined || (g.servers[s.server].activeCustomer === undefined && g.servers[s.server].queue.length === 0)) &&
      (entry ? isUnpaidZone(ZONES[g.nodeZone[s.node]]) : origin >= 0 && crossingDir(ZONES[g.nodeZone[origin]],ZONES[g.nodeZone[s.node]]) === 0) &&
      (origin < 0 || (Math.abs(g.nodeZ[s.node] - g.nodeZ[origin]) <= 20 && Math.hypot(g.nodeX[s.node] - g.nodeX[origin], g.nodeY[s.node] - g.nodeY[origin]) < 24)))
    candidates.sort((a,b) => {
      const score = (s: typeof a) => (origin < 0 ? 0 : Math.hypot(g.nodeX[s.node]-g.nodeX[origin],g.nodeY[s.node]-g.nodeY[origin]) + Math.abs(g.nodeZ[s.node]-g.nodeZ[origin])*2) + (s.server === undefined ? 0 : g.servers[s.server].queue.length * (s.duration ?? 20) + g.servers[s.server].cooldown)
      return score(a)-score(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    })
    const pick = candidates.length ? candidates[this.rng.int(Math.min(3,candidates.length))] : undefined
    if (pick) {
      stops.push('stop:' + pick.id)
      if (pick.kind === 'cubicle') {
        const sinks = g.stops.filter(s => s.kind === 'sink' && Math.abs(g.nodeZ[s.node]-g.nodeZ[pick.node]) < .1 && crossingDir(ZONES[g.nodeZone[s.node]],ZONES[g.nodeZone[pick.node]]) === 0 && Math.hypot(g.nodeX[s.node]-g.nodeX[pick.node],g.nodeY[s.node]-g.nodeY[pick.node]) < 12)
        sinks.sort((a,b) => Math.hypot(g.nodeX[a.node]-g.nodeX[pick.node],g.nodeY[a.node]-g.nodeY[pick.node])-Math.hypot(g.nodeX[b.node]-g.nodeX[pick.node],g.nodeY[b.node]-g.nodeY[pick.node]))
        if (sinks[0]) stops.push('stop:' + sinks[0].id)
      }
    }
    return stops
  }

  private pickExitId(): string {
    // All open exits are equal: outflow is unlimited, so this is a uniform
    // choice of door, not a rate weight.
    const exits = this.graph.exits.filter((e) => {
      const m = this.data.modules.find((x) => x.id === e.id)
      return m && m.type === 'exit' && m.cfg.open
    })
    if (exits.length === 0) return ''
    return exits[this.rng.int(exits.length)].id
  }

  private sampleTripFromTrain(exitShare: number, arrivingLine: string, origin = -1): Trip {
    const stops = origin >= 0 ? this.sampleErrands(origin, false) : []
    if (this.rng.chance(exitShare)) return { origin: '', stops, dest: 'exit:' + this.pickExitId() }
    // Only a *different* line can be a transfer destination (§7.5). With one
    // line in the demo every alighting passenger is exiting.
    const other = this.data.lines.map((l) => l.id).filter((id) => id !== arrivingLine)
    if (other.length > 0) return { origin: '', stops, dest: 'line:' + other[0] }
    return { origin: '', stops, dest: 'exit:' + this.pickExitId() }
  }

  private spawnAtNode(node: number, origin: string, trip: Trip): Agent | null {
    const g = this.graph
    if (node < 0 || node >= g.nodeCount) return null
    // Deterministic jitter inside the cell so a spawn wave does not stack; the
    // collision pass then spreads the wave out.
    const jx = (this.rng.next() - 0.5) * 0.6
    const jy = (this.rng.next() - 0.5) * 0.6
    const a = this.pool.spawn({ origin, stops: trip.stops, dest: trip.dest }, g.nodeX[node] + jx, g.nodeY[node] + jy, g.nodeZ[node], this.tick)
    return a
  }

  /* -------------------------------------------------------------- trains */

  private headwayFor(line: LineDef, period: 'peak' | 'offpeak' | 'late'): number {
    return period === 'peak' ? line.headwayProfile.peak : period === 'offpeak' ? line.headwayProfile.offpeak : line.headwayProfile.late
  }

  /** The same per-track dispatch schedule that runs the trains, for platform TVs (§6.5). */
  trainServices(): TrainService[] {
    const services: TrainService[] = []
    const workday = this.dayType() === 'workday'
    for (const line of this.data.lines) {
      const tracks = this.serviceTracks(line.id)
      const terminalIds = tracks.filter(track => track.cfg.dir === 'terminal').map(track => track.id)
      const sharedNext = this.nextDispatch.get(trainKey(line.id, '')) ?? this.simTime
      const terminalArrivals = terminalIds.length ? terminalServiceArrivals(this.simTime, sharedNext, terminalIds,
        this.nextTerminalIndex(line.id, terminalIds), this.trains, line, this.day.service, this.day.peaks, workday) : undefined
      for (const track of tracks.length ? tracks : [undefined]) {
        const trackId = track?.id ?? ''
        const key = trainKey(line.id, trackId)
        const anchor = this.lineAnchors.get(key)
        if (!anchor) continue
        const active = this.trains.find((t) => t.line === line.id && t.track === trackId)
        services.push({
          lineId: line.id, trackId, trainState: active?.state, direction: railLineDirection(track?.cfg.dir, line.direction, line, this.data.name),
          x: anchor.x, y: anchor.y, z: anchor.z, fx: anchor.fx, fy: anchor.fy,
          halfLength: track ? track.w / 2 : 0,
          departureSeconds: trainDepartureSeconds(active),
          arrivals: terminalArrivals?.get(trackId) ?? serviceArrivals(this.simTime, this.nextDispatch.get(key) ?? this.simTime,
            active, line, this.day.service, this.day.peaks, workday),
        })
      }
    }
    return services
  }

  private dispatchTrains(period: 'peak' | 'offpeak' | 'late'): void {
    for (const line of this.data.lines) {
      const tracks = this.serviceTracks(line.id)
      if (tracks.length === 0) {
        // No rails yet (a hand-authored edge with no track): the line still
        // runs one train serving the whole line.
        this.maybeDispatch(line, '', period, trainKey(line.id, ''), this.doorsByLine.get(line.id) ?? [], line.direction)
        continue
      }
      for (const slot of this.dispatchSlots(tracks)) {
        if (slot) {
          const key = trainKey(line.id, slot.id)
          this.maybeDispatch(line, slot.id, period, key, this.doorsByTrack.get(key) ?? [], slot.cfg.dir ?? line.direction)
        } else {
          const ids = tracks.filter(track => track.cfg.dir === 'terminal').map(track => track.id)
          const trackId = ids[this.nextTerminalIndex(line.id, ids)]
          const doors = this.doorsByTrack.get(trainKey(line.id, trackId)) ?? []
          if (this.maybeDispatch(line, trackId, period, trainKey(line.id, ''), doors, 'terminal')) {
            this.lastTerminalTrack.set(line.id, trackId)
          }
        }
      }
    }

    for (const train of this.trains.slice()) {
      train.t += SIM_DT
      switch (train.state) {
        case 'approach':
          // Running in; the consist comes to a stand at the platform mark.
          if (train.t >= TRAIN_APPROACH_S) {
            this.setTrainState(train, 'berth')
            if (train.cabins.length === 0) this.loadAlighting(train)
            this.metrics.trainArrivals++
          }
          break
        case 'berth':
          // Held at the mark, doors shut, before they cycle.
          if (train.t >= TRAIN_BERTH_HOLD) {
            this.openDoors(train)
            this.setTrainState(train, 'opening')
          }
          break
        case 'opening':
          // The leaves travel; riders wait inside and on the platform until
          // the doors are fully open (`dwell`).
          if (train.t >= TRAIN_DOOR_TRAVEL) this.setTrainState(train, 'dwell')
          break
        case 'dwell':
          // Doors fully open, serving the platform.
          this.stepAlighting(train)
          if (train.t >= TRAIN_DWELL) {
            this.closeDoors(train)
            this.setTrainState(train, 'closing')
          }
          break
        case 'closing':
          // The leaves shut; the queues have already been abandoned. Riders stay
          // aboard through `hold` and `depart` and despawn when the consist leaves.
          if (train.t >= TRAIN_DOOR_TRAVEL) {
            this.setTrainState(train, 'hold')
          }
          break
        case 'hold':
          // Sealed, waiting to pull out.
          if (train.t >= TRAIN_DEPART_HOLD) this.setTrainState(train, 'depart')
          break
        case 'depart':
          // Run out, then the consist leaves the world.
          if (train.t >= TRAIN_DEPART_S) {
            this.emptyTrain(train)
            this.trains.splice(this.trains.indexOf(train), 1)
          }
          break
      }
    }
  }

  private doorFlowSignature(doors: readonly number[]): string {
    let sig = ''
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i]
      sig += String((this.doorAlightAllowed[d] ? 1 : 0) | (this.doorBoardAllowed[d] ? 2 : 0))
    }
    return sig
  }

  /** Dispatch one service unless its consist is already running. */
  private maybeDispatch(line: LineDef, trackId: string, period: 'peak' | 'offpeak' | 'late', key: string, doors: number[], dir: string): boolean {
    const active = this.trains.find((t) => t.line === line.id && t.track === trackId)
    const next = this.nextDispatch.get(key) ?? this.simTime
    if (!active && this.simTime >= next) {
      const train: Train = {
        id: this.nextTrainId++,
        line: line.id,
        track: trackId,
        state: 'approach',
        t: 0,
        boarded: 0,
        alighted: 0,
        onboard: 0,
        capacity: trainRatedCapacity(line),
        late: 0,
        doors,
        dir,
        cabins: [],
        cabinDepth: [],
        cabinRows: [],
        doorT: [],
        inFlight: [],
        boardings: [],
        alightLeft: 0,
        alightT: 0,
        doorFlowKey: this.doorFlowSignature(doors),
      }
      // Track-bound consists carry their alighting wave in during approach;
      // no-track fallback services still seat at berth so nobody stands on an empty platform.
      this.trains.push(train)
      if (this.trainAnchor(train)) this.loadAlighting(train)
      this.nextDispatch.set(key, this.simTime + this.headwayFor(line, period))
      return true
    }
    return false
  }

  /** Move a train to the head of `state`, resetting its phase clock. */
  private setTrainState(train: Train, state: TrainState): void {
    train.state = state
    train.t = 0
  }

  /**
   * The doors open onto the platform — but the alighting wave leaves through
   * them first, so boarding is held at each doorway until its own queue has
   * drained (`stepAlighting` opens them one at a time). The leaves are drawn
   * from the train's own state, so holding the rate changes nothing the player
   * sees except who is walking through the doorway.
   */
  private openDoors(train: Train): void {
    for (const d of train.doors) {
      const s = this.graph.servers[d]
      if (!s) continue
      s.rate = 0
      s.cooldown = 0
    }
  }

  private closeDoors(train: Train): void {
    for (const d of train.doors) {
      const s = this.graph.servers[d]
      if (!s) continue
      // Flush any passenger that reached this open doorway on the final dwell
      // tick before latching the door shut and counting left-behind riders.
      if (s.rate > 0 && s.queue.length > 0) this.stepDoorServer(s, SIM_DT)
      s.rate = 0
      // Whoever is still queued was left behind by this train.
      this.metrics.leftBehind += s.queue.length
    }
  }

  /**
   * Seat the alighting wave this consist brings (§5.9, §7.4). The whole cohort
   * is placed in the doorway queues it will leave by — the front pair at its own
   * door, the rows behind it receding inboard — once the train has stopped,
   * before the doors open, so the platform sees people
   * step out of a train rather than appear around a screen door.
   *
   * A wave too big for the cabin (a station left on a crush setting) keeps the
   * remainder on `alightLeft` and is seated as the queues drain.
   */
  private loadAlighting(train: Train): void {
    const n = train.doors.length
    train.cabins = []
    train.cabinDepth = []
    train.cabinRows = []
    train.doorT = []
    train.inFlight = []
    train.boardings = []
    for (let d = 0; d < n; d++) {
      train.cabins.push([])
      train.cabinDepth.push(0)
      train.cabinRows.push(0)
      train.doorT.push(0)
      train.inFlight.push(0)
      train.boardings.push(0)
    }
    const line = this.lineById.get(train.line)
    let hasAlightDoor = false
    for (let d = 0; d < n; d++) {
      if (this.doorAlightAllowed[train.doors[d]] !== 0) { hasAlightDoor = true; break }
    }
    train.alightLeft = line && hasAlightDoor ? Math.max(0, line.alightPerTrain) : 0
    // One row at a time *across* the consist, so a wave smaller than the cabin
    // spreads over every doorway rather than packing the first car solid.
    for (let row = 0; row < CABIN_MAX_ROWS && train.alightLeft > 0; row++) {
      for (let d = 0; d < n && train.alightLeft > 0; d++) {
        if (this.doorAlightAllowed[train.doors[d]] === 0) continue
        let seated = 0
        for (const file of [-1, 1]) {
          if (train.alightLeft <= 0) break
          if (!this.seatAlighter(train, d, file, row)) break
          train.alightLeft--
          seated++
        }
        if (seated > 0) train.cabinRows[d] = row + 1
      }
    }
    // What the cabin could hold is the depth boarders stand behind.
    for (let d = 0; d < n; d++) train.cabinDepth[d] = train.cabinRows[d]
  }

  /**
   * Put one alighting passenger in the cabin at its doorway queue's slot. It is
   * `STATE_ALIGHTING` from the moment it is seated: aboard, pinned to the
   * consist, and out of the station crowd's way until it steps onto the floor.
   */
  private seatAlighter(train: Train, door: number, file: number, row: number): boolean {
    if (this.pool.count >= MAX_AGENTS) {
      this.metrics.agentsCap = true
      return false
    }
    const slot = this.cabinWorldPos(train, door, file, row)
    if (!slot) return false
    const trip = this.sampleTripFromTrain(0.55, train.line, this.graph.servers[train.doors[door]]?.node ?? -1)
    if (!trip.dest) return false
    const a = this.pool.spawn({ origin: 'train:' + train.line, stops: trip.stops, dest: trip.dest }, slot[0], slot[1], slot[2], this.tick)
    if (!a) return false
    a.state = STATE_ALIGHTING
    a.train = train.id
    a.trainDoor = door
    a.trainFile = file
    a.trainRow = row
    a.trainPhase = 1
    a.trainT = 0
    train.cabins[door].push(a.id)
    return true
  }

  /**
   * The world position of a cabin slot: the consist's own pose plus the slot's
   * place in its frame. The car runs along the consist's local +x and its doors
   * face local ±y, which is the frame `doorCentres` and `cabinSlot` are in.
   */
  private cabinWorldPos(train: Train, door: number, file: number, row: number): [number, number, number] | null {
    const s = this.graph.servers[train.doors[door]]
    if (!s) return null
    const anchor = this.trainAnchor(train)
    const at = this.trainAt(train, this.poseScratch)
    if (!anchor || !at) {
      // A platform edge with no rail under it (§6.3: dispatch needs a track to
      // *draw* a consist, not to run one). There is no car to stand in and none
      // drawn to stand in it, so the wave waits where it would leave from — at
      // its own doorway, at a car floor's height over the platform.
      const g = this.graph
      return [
        g.nodeX[s.node] + file * 0.3,
        g.nodeY[s.node] + (row % 2 === 0 ? -0.15 : 0.15),
        g.nodeZ[s.node],
      ]
    }
    // Measure the doorway's consist-local position against the fixed berth anchor,
    // then transform the cabin slot into the consist's live moving frame (`at`).
    const dx = this.graph.nodeX[s.node] - anchor.x
    const dy = this.graph.nodeY[s.node] - anchor.y
    const doorX = dx * anchor.fx + dy * anchor.fy
    const across = -dx * anchor.fy + dy * anchor.fx
    const side = across >= 0 ? 1 : -1
    const scale = trainScaleForStorey(this.data.storeyHeight)
    const [sx, sy] = cabinSlot(doorX / scale, side, file, row)
    const lx = sx * scale, ly = sy * scale
    if(anchor.path) {
      const span=STOCK[anchor.stock].length*scale
      const index=Math.min(anchor.cars-1,Math.max(0,Math.floor(lx/span+anchor.cars/2)))
      const centre=(index+.5-anchor.cars/2)*span
      const car=carPose(anchor.path,at.distance!+centre,span)
      const c=Math.cos(car.yaw),s=Math.sin(car.yaw)
      const u=car.x+(lx-centre)*c-ly*s,v=car.y+(lx-centre)*s+ly*c
      return [anchor.x+u*anchor.fx-v*anchor.fy,anchor.y+u*anchor.fy+v*anchor.fx,at.z+CABIN_FLOOR_Z*scale]
    }
    return [at.x + lx * at.fx - ly * at.fy, at.y + lx * at.fy + ly * at.fx, at.z + CABIN_FLOOR_Z * scale]
  }

  private trainById(id: number): Train | undefined {
    for (let i = 0; i < this.trains.length; i++) {
      if (this.trains[i].id === id) return this.trains[i]
    }
    return undefined
  }

  /**
   * Step the alighting queues out of one consist, a pair a doorway at a time,
   * and hand each doorway to the boarders the moment it is clear. Called while
   * the doors are cycling, so a wave leaves over the dwell — not in one tick.
   *
   * The doorway's alighting turn is bounded (`CABIN_ALIGHT_MAX_S`): past it
   * whoever is still in the cabin rides on, and the doorway boards. A dwell has
   * to be shared, and the arrivals it could not get off are the stop's
   * left-behind count, not a platform that silently never boards.
   */
  private stepAlighting(train: Train): void {
    const n = train.doors.length
    train.alightT += SIM_DT
    const streaming = train.alightT <= CABIN_ALIGHT_MAX_S
    if (!streaming) {
      // Turning to boarding: the queue stops being a queue, and the riders still
      // standing in it are simply still aboard. Whatever never even reached the
      // cabin is this stop's left-behind arrivals, counted as it is dropped.
      this.metrics.leftBehind += train.alightLeft
      train.alightLeft = 0
      for (let d = 0; d < n; d++) {
        train.cabins[d].length = 0
        train.cabinRows[d] = 0
      }
    }
    for (let d = 0; d < n; d++) {
      const doorServerId = train.doors[d]
      const s = this.graph.servers[doorServerId]
      if (!s) continue
      const canAlight = this.doorAlightAllowed[doorServerId] !== 0
      const canBoard = this.doorBoardAllowed[doorServerId] !== 0
      const queue = train.cabins[d]
      if (streaming) {
        // Refill first: a wave the cabin could not hold is seated as room appears.
        if (canAlight) {
          while (train.alightLeft > 0 && train.cabinRows[d] < CABIN_MAX_ROWS) {
            const row = train.cabinRows[d]
            if (!this.seatAlighter(train, d, -1, row)) {
              train.alightLeft = 0
              break
            }
            train.alightLeft--
            // An odd wave leaves one seat in its last row empty.
            if (train.alightLeft > 0 && this.seatAlighter(train, d, 1, row)) train.alightLeft--
            train.cabinRows[d] = row + 1
          }
        }
        // Then let the front row out, at the doorway's own cadence.
        train.doorT[d] -= SIM_DT
        if (train.doorT[d] <= 0 && queue.length > 0) {
          let out = 0
          for (let i = queue.length - 1; i >= 0; i--) {
            const a = this.pool.all().get(queue[i])
            if (!a || a.dead) {
              queue.splice(i, 1)
              continue
            }
            if (a.trainRow > 0) continue
            this.stepOut(train, a, s.node)
            queue.splice(i, 1)
            train.inFlight[d]++
            out++
          }
          if (out > 0) {
            train.cabinRows[d] = Math.max(0, train.cabinRows[d] - 1)
            // Accumulated, not reset: the cadence is an average, so a one-second
            // tick does not stretch a 1.2 s pair into two ticks of dwell.
            train.doorT[d] += CABIN_ALIGHT_PAIR_S
            // The rows behind shuffle up to the doorway they just left.
            for (const id of queue) {
              const a = this.pool.all().get(id)
              if (a && !a.dead) a.trainRow--
            }
          }
        }
      }
      // A clear doorway boards (only on sides permitted to board). Anyone still stepping out is still in it.
      if (canBoard && s.rate <= 0 && train.cabinRows[d] === 0 && train.inFlight[d] === 0) {
        s.rate = DOOR_RATE
      }
    }
  }

  /** Send a passenger out of the cabin: a step from its slot to the doorway node. */
  private stepOut(train: Train, a: Agent, node: number): void {
    const g = this.graph
    a.trainPhase = 2
    a.trainT = 0
    a.rideFromX = a.x
    a.rideFromY = a.y
    a.rideFromZ = a.z
    // Two abreast leave abreast: the pair steps out either side of the doorway's
    // centre rather than onto one point, where the renderer would draw one body.
    const at = this.trainAt(train, this.poseScratch)
    const along = at ? a.trainFile * CABIN_PAIR_HALF : 0
    a.rideToX = g.nodeX[node] + (at ? along * at.fx : 0)
    a.rideToY = g.nodeY[node] + (at ? along * at.fy : 0)
    a.rideToZ = g.nodeZ[node]
  }

  /** Take a boarding passenger into the cabin, behind the alighting queue. */
  private boardRider(a: Agent, s: ServerDef): void {
    const train = this.trains.find((t) => t.doors.includes(s.id))
    if (!train) {
      // A doorway with no consist behind it (the train departed mid-service):
      // the passenger has boarded something that is not there, and leaves.
      a.dead = true
      return
    }
    const door = train.doors.indexOf(s.id)
    const k = train.boardings[door]++
    a.train = train.id
    a.trainDoor = door
    a.trainFile = k % 2 === 0 ? -1 : 1
    // Behind the wave that is getting off, so the two streams never share a slot.
    a.trainRow = train.cabinDepth[door] + Math.floor(k / 2)
    a.trainPhase = 0
    a.trainT = 0
    a.rideFromX = a.x
    a.rideFromY = a.y
    a.rideFromZ = a.z
    a.state = STATE_RIDING
    a.rideWalking = false
    a.server = -1
    train.onboard++
  }

  /**
   * Pin a passenger to the consist it is riding in: stepping in from the
   * platform, standing in the cabin (and shuffling up as the queue ahead of it
   * leaves), or stepping out onto the platform. A rider is never routed by the
   * station's crowd — it moves with its train.
   */
  private stepTrainRider(a: Agent): void {
    const train = this.trains.find((t) => t.id === a.train)
    if (!train) {
      // Its consist left the world (or was edited away): nobody is left riding.
      a.dead = true
      a.train = -1
      return
    }
    const slot = this.cabinWorldPos(train, a.trainDoor, a.trainFile, a.trainRow)
    if (!slot) {
      a.dead = true
      a.train = -1
      return
    }
    if (a.trainPhase === 0) {
      // Stepping in: from where the doorway left the passenger to its slot.
      a.trainT += SIM_DT
      const k = clamp(a.trainT / TRAIN_STEP_S, 0, 1)
      a.x = a.rideFromX + (slot[0] - a.rideFromX) * k
      a.y = a.rideFromY + (slot[1] - a.rideFromY) * k
      a.z = a.rideFromZ + (slot[2] - a.rideFromZ) * k
      if (k >= 1) a.trainPhase = 1
      return
    }
    if (a.trainPhase === 1) {
      // Standing, and easing into place after the queue ahead of it moved up.
      const k = clamp(SIM_DT / 0.35, 0, 1)
      a.x += (slot[0] - a.x) * k
      a.y += (slot[1] - a.y) * k
      a.z += (slot[2] - a.z) * k
      return
    }
    // Stepping out: from the slot to the doorway node, then a walker like anyone
    // else. The consist is standing at its mark with the doors open, so the
    // target cannot move under the step.
    a.trainT += SIM_DT
    const k = clamp(a.trainT / TRAIN_STEP_S, 0, 1)
    a.x = a.rideFromX + (a.rideToX - a.rideFromX) * k
    a.y = a.rideFromY + (a.rideToY - a.rideFromY) * k
    a.z = a.rideFromZ + (a.rideToZ - a.rideFromZ) * k
    if (k < 1) return
    train.inFlight[a.trainDoor] = Math.max(0, train.inFlight[a.trainDoor] - 1)
    train.alighted++
    this.metrics.alighted++
    a.train = -1
    a.trainDoor = -1
    a.trainPhase = 0
    a.state = STATE_WALKING
    a.server = -1
    // The trip is a platform arrival's: origin 'train:<line>', then its stops
    // and destination, walked from the doorway it stepped onto.
    this.startLeg(a)
  }

  /**
   * Closed doors clear everyone still aboard before departure: the boarders ride out
   * (they boarded it), and a member of the wave that never got off is stranded
   * on the train — the one way an arrival is lost.
   */
  private emptyTrain(train: Train): void {
    for (const a of this.pool.live) {
      if (a.train !== train.id) continue
      this.pool.kill(a)
      if (a.state === STATE_ALIGHTING) this.metrics.leftBehind++
    }
    for (let d = 0; d < train.cabins.length; d++) {
      train.cabins[d].length = 0
      train.inFlight[d] = 0
    }
    // Whatever is still on `alightLeft` never even reached the cabin.
    this.metrics.leftBehind += Math.max(0, train.alightLeft)
    train.alightLeft = 0
    train.onboard = 0
  }

  /**
   * Where each (line, track) service runs, derived from its own track and the
   * platform edges beside it. This is the only geometry the renderer needs
   * to draw rolling stock, so it stays a pure function of the station. The track
   * carries its own orientation, so a north–south line travels in y.
   */
  private computeLineAnchors(): void {    this.lineAnchors.clear()
    for (const line of this.data.lines) {
      for (const track of this.serviceTracks(line.id)) {
        // A line needs a track to run on; the platform edge is only needed for
        // boarding. Decoupling them means a freshly laid rail gets a train right
        // away, even before a platform and its screen doors exist.
        const rot = track.rot ?? 0
        const [fx, fy] = trackFacing(rot)
        const width = STOCK[line.stock].width * trainScaleForStorey(this.data.storeyHeight)
        // Work in the track's local frame: u runs along the bed, v across it. The
        // bed spans v ∈ [0, d]; the platform edge (if any) sits at v = −1 or d.
        // `side` names the side the track lies on from the screen's frame, so
        // 'left' means the platform is beyond the bed at v = +d.
        const trackDir = track.cfg.dir ?? line.direction
        const v = trackTrainCentreV(track, width, this.data.modules.filter((m) => m.type === 'platform-edge'), line.direction)
        // Rotate about the first cell's centre, like the track and PSD models
        // (§1.13). Rotating the cell corner instead shifts a turned berth by
        // up to one metre and separates the train doors from their screens.
        const [ox, oy] = rotateLocal(rot, (track.w - 1) / 2, v - 0.5)
        const x = track.x + (track.railOffset?.[0] ?? 0) + 0.5 + ox
        const y = track.y + (track.railOffset?.[1] ?? 0) + 0.5 + oy
        // A train rides the rail surface: the recessed bed slab sits half a metre
        // below the platform, so the consist drops with it.
        const z = track.z + trainOriginForScale(trainScaleForStorey(this.data.storeyHeight))
        const run = connectedRailRun(track, this.data.modules)
        const dirSign = trainApproachSign(track, line, run)
        const terminal = track.cfg.dir === 'terminal'
        const colour = parseInt(line.colour.replace('#', ''), 16) || 0x1f5fd0
        // Screen doors decide which door banks may open (§1.13): a side with no
        // platform-edge run has no screen, so its doors stay shut. Only the
        // edges derived from this rail count — the platform the consist is
        // actually berthed at — so the two directions keep their own banks.
        // Edges that predate `cfg.from` match by direction instead.
        let doorSides = 0
        let dirSides = 0
        const lineHasPsd = line.psd !== 'none'
        for (const m of this.data.modules) {
          if (m.type !== 'platform-edge' || m.cfg.line !== line.id) continue
          if (lineHasPsd && m.cfg.psd === 'none') continue
          const bit = m.cfg.side === 'left' ? 1 : 2
          if (m.cfg.from === track.id) doorSides |= bit
          else if (!m.cfg.from && m.cfg.dir === trackDir) dirSides |= bit
        }
        if (doorSides === 0) doorSides = dirSides
        if (doorSides === 3 && !track.cfg.tunnel && !track.cfg.bridge) {
          const alightSide = platformAlightSide(track)
          const boardSide = platformBoardSide(track)
          let activeSides = 0
          if (platformDoorSideOpen(alightSide, boardSide, 'left', true, dirSign)) activeSides |= 1
          if (platformDoorSideOpen(alightSide, boardSide, 'right', true, dirSign)) activeSides |= 2
          doorSides = activeSides
        }
        const path=railPath(track,this.data.modules)
        const distance=path??run
        const approachRun = dirSign >= 0 ? distance.back : distance.fwd
        const departRun = terminal ? approachRun : dirSign >= 0 ? distance.fwd : distance.back
        this.lineAnchors.set(trainKey(line.id, track.id), { ...(path?{path}:{}), x, y, z, fx, fy, yaw: Math.atan2(fy, fx), dirSign, terminal, cars: line.cars, stock: line.stock, colour, doorSides, approachRun, departRun })
      }
    }
  }

  /**
   * The berth anchor a consist runs from: its own (line, track), or — for a
   * consist whose track was edited out from under it — the line's remaining
   * anchor, so it keeps its pose until it departs instead of vanishing mid-run.
   */
  private trainAnchor(train: Train): LineAnchor | null {
    const own = this.lineAnchors.get(trainKey(train.line, train.track))
    if (own) return own
    for (const [k, v] of this.lineAnchors) {
      if (k.startsWith(train.line + '|')) return v
    }
    return null
  }

  /**
   * Where a consist actually is this tick: its berth anchor plus the run-in /
   * run-out easing. `trainRenderState` and the people riding in the cabin both
   * read this, so a passenger aboard can never drift off its own train.
   */
  private trainAt(train: Train, out: TrainAt): TrainAt | null {
    const a = this.trainAnchor(train)
    if (!a) return null
    const half = trainLength({ stock: a.stock, cars: a.cars, modelScale: trainScaleForStorey(this.data.storeyHeight) }) / 2
    let offset = 0
    if (train.state === 'approach') {
      // Ease out: fast down the tunnel, slowing to a stop at the mark. The
      // consist starts beyond the entrance end of its connected rail, so it
      // emerges from the tunnel / off the bridge rather than popping into being
      // over the platform — and its last drawn frame lands on the mark, so it is
      // standing still by the tick the berth (and its seating wave) begins.
      const q = approachProgress(train.t)
      offset = -trainApproachRemaining(q) * (half + a.approachRun) * a.dirSign
    } else if (train.state === 'depart') {
      // Ease in: pull away gently, then run up to speed, only leaving the world
      // once the whole consist has cleared the connected rail.
      const p = Math.min(1, train.t / TRAIN_DEPART_S)
      offset = p * p * trainDepartureRun(a, half) * drawnRunScale(TRAIN_DEPART_S)
    }
    out.distance=offset
    if(a.path) {
      const pos=railPose(a.path,offset)
      out.x=a.x+pos.x*a.fx-pos.y*a.fy
      out.y=a.y+pos.x*a.fy+pos.y*a.fx
      out.z=a.z
      out.fx=Math.cos(a.yaw+pos.yaw)
      out.fy=Math.sin(a.yaw+pos.yaw)
      return out
    }
    out.x = a.x + offset * a.fx
    out.y = a.y + offset * a.fy
    out.z = a.z
    out.fx = a.fx
    out.fy = a.fy
    return out
  }

  /**
   * One pose per live train, stride 10: x, y, z, cars, stock index (A/B/C/L),
   * doors-open, line colour, direction, yaw, door/power flags. A pure function of
   * train state, so it adds no randomness and cannot disturb §7.6 determinism.
   * Bits 0–1 are `LineAnchor.doorSides`; bit 2 selects catenary pickup;
   * bits 3+ carry the one-based document line index (zero is legacy/unknown). The
   * renderer slides only leaves whose screen doors exist (§1.13).
   *
   * `doors-open` is the leaves' commanded position: open over the opening and
   * dwell phases, shut over the closing phase — the phase the sim itself shuts
   * them in. The renderer's leaf travel then finishes exactly as the closing
   * phase ends, so the riders cleared at the hold leave a sealed car rather than
   * one whose doors are still wide.
   */
  trainRenderState(driverRuns?: TrainDriverRun[]): Float32Array {
    const STRIDE = 10
    const out = new Float32Array(this.trains.length * STRIDE)
    let k = 0
    for (const train of this.trains) {
      const a = this.trainAnchor(train)
      if (!a) continue
      const at = this.trainAt(train, this.poseScratch)
      if (!at) continue
      out[k++] = at.x
      out[k++] = at.y
      out[k++] = at.z
      out[k++] = a.cars
      out[k++] = STOCK_CLASSES.indexOf(a.stock)
      out[k++] = train.state === 'opening' || train.state === 'dwell' ? 1 : 0
      out[k++] = a.colour
      out[k++] = a.dirSign
      out[k++] = a.path ? Math.atan2(at.fy,at.fx) : a.yaw
      // Upper bits carry the line index independently of custom/shared colours.
      out[k++] = trainFlags(a.doorSides,this.lineById.get(train.line)!,this.data.lines)
      if (driverRuns) {
        const scale = trainScaleForStorey(this.data.storeyHeight)
        const half = trainLength({ stock: a.stock, cars: a.cars, modelScale: scale }) / 2
        const run = trainDepartureRun(a, half)
        const end=a.path?railPose(a.path,run):{x:run,y:0}
        driverRuns.push({ id: train.id, phase: train.state, seconds: train.t,
          ...(a.path?{route:{path:a.path,distance:at.distance!,yaw:a.yaw}}:{}),
          berth: train.state === 'approach' ? [a.x, a.y] : undefined,
          end: [a.x+end.x*a.fx-end.y*a.fy,a.y+end.x*a.fy+end.y*a.fx], z: a.z - trainOriginForScale(scale) + 1 })
      }
    }
    return out.subarray(0, k)
  }

  /**
   * One pose per elevator car, stride 7: plan x, plan y, lower cell z, upper
   * cell z, cabin floor height, door-open fraction, and the doors the stop opens
   * (bit 1 front / local −y, bit 2 back / local +y). The renderer matches a car
   * to its shaft by the first three numbers, then moves the cabin and slides the
   * doors on the sides the car is serving. A pure function of car state, so §7.6
   * determinism is untouched.
   */
  liftRenderState(): Float32Array {
    const out: number[] = []
    for (const s of this.graph.servers) {
      if (s.kind !== 'lift' || !s.lift) continue
      const c = s.lift
      const node = c.stops[c.at] ?? -1
      // A `both` level opens front **and** back together; a single-side level
      // uses the landing it was assigned. The mask, not the stop node's row, is
      // what the renderer opens.
      const side = node >= 0 ? liftDoorSideMask({ doors: c.doors }, this.graph.nodeZ[node] - 1) : 1
      out.push(c.x, c.y, c.fromZ, c.toZ, c.z, c.door, side)
    }
    return Float32Array.from(out)
  }

  /* ------------------------------------------------------------- servers */

  private stepServers(): void {
    const dt = SIM_DT
    const servers = this.graph.servers
    for (let i = 0; i < servers.length; i++) {
      const s = servers[i]
      if (s.rate <= 0) continue
      if (s.kind === 'lift') {
        this.stepLift(s, dt)
        continue
      }
      if (s.kind === 'gate') {
        this.stepGate(s, dt)
        continue
      }
      if (s.kind === 'stop' && s.stop) {
        for (let q=0;q<s.queue.length;q++) {
          const person=this.pool.all().get(s.queue[q])
          if (person) person.stopQueueRank=q+(s.activeCustomer === undefined ? 0 : 1)
        }
        const customer = s.activeCustomer === undefined ? undefined : this.pool.all().get(s.activeCustomer)
        if (customer && !customer.dead && customer.activeStop === s.stop.id) {
          s.cooldown = customer.timer
          continue
        }
        s.activeCustomer = undefined
        s.cooldown = 0
        while (s.queue.length && !this.pool.all().has(s.queue[0])) s.queue.shift()
        const head = this.pool.all().get(s.queue[0])
        if (head && Math.hypot(head.x-s.stop.x!,head.y-s.stop.y!) < .22) {
          s.queue.shift()
          this.serve(head,s)
        }
        continue
      }
      if (s.kind === 'door') {
        this.stepDoorServer(s, dt)
        continue
      }
      // The server owns the whole tick's worth of service capacity: at 75/min
      // and a 1 s step that is 1-2 people, but the loop is what makes the rate
      // correct at any step size.
      s.cooldown -= dt
      while (s.cooldown <= 0 && s.queue.length > 0) {
        const id = s.queue.shift() as number
        const a = this.pool.all().get(id)
        if (!a || a.dead) {
          s.cooldown += 1 / s.rate
          continue
        }
        this.serve(a, s)
        s.cooldown += 1 / s.rate
      }
      if (s.cooldown < 0 && s.queue.length === 0) s.cooldown = 0
      if (s.cooldown < -dt) s.cooldown = -dt
    }
  }

  private stepDoorServer(s: ServerDef, dt: number): void {
    if (s.rate <= 0) return
    s.cooldown -= dt
    while (s.cooldown <= 0 && s.queue.length > 0) {
      const head = this.pool.all().get(s.queue[0])
      if (head && !head.dead &&
        Math.hypot(head.x - this.graph.nodeX[s.node], head.y - this.graph.nodeY[s.node]) > PLATFORM_BOARD_APPROACH) {
        // A spread-out platform queue walks to the open door before boarding.
        s.cooldown = 0
        break
      }
      const id = s.queue.shift() as number
      const a = this.pool.all().get(id)
      if (!a || a.dead) {
        s.cooldown += 1 / s.rate
        continue
      }
      this.serve(a, s)
      s.cooldown += 1 / s.rate
    }
    if (s.cooldown < 0 && s.queue.length === 0) s.cooldown = 0
    if (s.cooldown < -dt) s.cooldown = -dt
  }

  /**
   * A fare gate. A one-way gate serves only the direction it is built for; a
   * two-way gate is one lane, so the first agent to reach an idle lane fixes
   * the direction and the lane stays that way until no agent of that direction
   * is left to pass — first come, first served (§7.1). Agents of the blocked
   * direction simply keep waiting behind it; the lane releases the moment its
   * side drains, so the other direction gets its turn.
   */
  private stepGate(s: ServerDef, dt: number): void {
    s.cooldown -= dt
    const mode = s.gateMode ?? 'both'
    const pool = this.pool.all()
    while (s.cooldown <= 0 && s.queue.length > 0) {
      const idx = this.pickGateAgent(s, mode, pool)
      if (idx < 0) {
        // Nobody of the committed direction is queued: release the lane so the
        // next arrival (first come) can claim it.
        s.lane = 0
        break
      }
      const id = s.queue.splice(idx, 1)[0]
      const a = pool.get(id)
      if (!a || a.dead) {
        s.cooldown += 1 / s.rate
        continue
      }
      if (mode === 'both') s.lane = a.gateDir
      this.serve(a, s)
      s.cooldown += 1 / s.rate
    }
    if (s.cooldown < 0 && s.queue.length === 0) s.cooldown = 0
    if (s.cooldown < -dt) s.cooldown = -dt
  }

  /** Queue index of the next agent the gate may serve, or -1. */
  private pickGateAgent(s: ServerDef, mode: ServerDef['gateMode'], pool: Map<number, Agent>): number {
    const lane = s.lane ?? 0
    for (let i = 0; i < s.queue.length; i++) {
      const a = pool.get(s.queue[i])
      // A dead entry must be pulled out by the caller, whatever the direction.
      if (!a || a.dead) return i
      if (gateLaneAllows(mode ?? 'both', lane, a.gateDir)) return i
    }
    return -1
  }

  /**
   * An elevator car. One shaft has one car: it parks at a floor, opens its
   * doors, waits while the crowd walks in and out, shuts, then travels to the
   * next called floor. Passengers aboard are `STATE_RIDING` and are pinned to
   * the cabin by `stepLiftRide`, so they really move with it — the ride is not a
   * teleport. The whole shaft is a single server; its stops and riders live on
   * `s.lift` (see `buildGraph`).
   */
  private stepLift(s: ServerDef, dt: number): void {
    const car = s.lift
    if (!car) return
    switch (car.phase) {
      case 'idle': {
        if (car.riders.length > 0) {
          // Leftover riders (a multi-stop trip): head for the next destination.
          this.startLiftMove(car, this.nextRiderStop(car))
          return
        }
        const call = this.nextLiftCall(s, car)
        if (call < 0) return
        if (call === car.at) {
          car.phase = 'open'
          car.t = 0
          car.door = 0
        } else {
          this.startLiftMove(car, call)
        }
        return
      }
      case 'move': {
        car.moveT += dt
        const k = clamp(car.moveT / car.moveTotal, 0, 1)
        // Ease in/out, so the cabin accelerates and settles instead of sliding
        // at a constant speed and stopping dead.
        const e = k * k * (3 - 2 * k)
        car.z = car.stopZ[car.legFrom] + (car.stopZ[car.legTo] - car.stopZ[car.legFrom]) * e
        if (k >= 1) {
          car.at = car.legTo
          car.z = car.stopZ[car.legTo]
          car.phase = 'open'
          car.t = 0
          car.door = 0
        }
        return
      }
      case 'open': {
        if (car.door < 1) {
          car.door = Math.min(1, car.door + dt / LIFT_DOOR_S)
          return
        }
        car.t += dt
        this.liftExchange(s, car)
        if (car.t >= LIFT_DWELL_S) {
          car.phase = 'close'
          car.t = 0
        }
        return
      }
      case 'close': {
        car.door = Math.max(0, car.door - dt / LIFT_DOOR_S)
        if (car.door <= 0) {
          car.phase = 'idle'
          car.t = 0
        }
        return
      }
    }
  }

  /** Begin travelling to `target` from the car's current stop. */
  private startLiftMove(car: NonNullable<ServerDef['lift']>, target: number): void {
    car.legFrom = car.at
    car.legTo = target
    car.moveT = 0
    const dist = Math.abs(car.stopZ[target] - car.stopZ[car.at])
    car.moveTotal = Math.max(1.5, dist / LIFT_SPEED)
    car.phase = 'move'
  }

  /**
   * The stop a waiting passenger wants the car to collect them at. The queue is
   * scanned front to back — first come, first served — so the car never starves
   * the passenger who has waited longest. -1 when nobody is waiting.
   */
  private nextLiftCall(s: ServerDef, car: NonNullable<ServerDef['lift']>): number {
    const pool = this.pool.all()
    for (let i = 0; i < s.queue.length; i++) {
      const a = pool.get(s.queue[i])
      if (!a || a.dead) continue
      const idx = car.stops.indexOf(a.liftBoard)
      if (idx >= 0) return idx
    }
    return -1
  }

  /** The next stop a rider aboard wants, or the current stop if none. */
  private nextRiderStop(car: NonNullable<ServerDef['lift']>): number {
    const pool = this.pool.all()
    for (const id of car.riders) {
      const a = pool.get(id)
      if (!a || a.dead) continue
      const idx = car.stops.indexOf(a.liftDest)
      if (idx >= 0 && idx !== car.at) return idx
    }
    return car.at
  }

  /**
   * With the doors open at a stop: let every rider bound here step out (they
   * walk to the landing, then continue their path), then let the waiting crowd
   * at this floor step in, up to the car's batch.
   */
  private liftExchange(s: ServerDef, car: NonNullable<ServerDef['lift']>): void {
    const g = this.graph
    const stop = car.stops[car.at]
    const pool = this.pool.all()
    const remaining: number[] = []
    for (const id of car.riders) {
      const a = pool.get(id)
      if (!a || a.dead) continue
      if (a.liftDest !== stop) {
        remaining.push(id)
        continue
      }
      // Start the step-out: interpolate from the cabin to the landing node.
      a.liftPhase = 2
      a.liftT = 0
      a.activity = 0
      a.rideWalking = true
      a.server = -1
      a.rideFromX = a.x
      a.rideFromY = a.y
      a.rideFromZ = a.z
      a.rideToX = g.nodeX[stop]
      a.rideToY = g.nodeY[stop]
      a.rideToZ = g.nodeZ[stop]
    }
    car.riders = remaining
    let filled = car.riders.length
    for (let i = 0; i < s.queue.length && filled < s.batch; ) {
      const a = pool.get(s.queue[i])
      if (!a || a.dead) {
        s.queue.splice(i, 1)
        continue
      }
      if (a.liftBoard !== stop) {
        i++
        continue
      }
      s.queue.splice(i, 1)
      // The first boarding rider for a new destination selects it; following
      // riders to that floor simply board. One press does not delay the car.
      const selects = !car.riders.some(id => pool.get(id)?.liftDest === a.liftDest)
      car.riders.push(a.id)
      if (selects && filled === 0 && !passengerIsChild(a.id)) {
        a.activity = 8
        a.activityStart = this.tick + Math.max(1, Math.ceil(LIFT_BOARD_S))
        a.activityTotal = 5
        a.activityYaw = this.liftDoorOutYaw(car, a.liftDest >= 0 ? a.liftDest : a.liftBoard)
      }
      a.liftServer = s.id
      a.liftPhase = 0
      a.liftT = 0
      a.liftSlot = filled
      a.rideFromX = a.x
      a.rideFromY = a.y
      a.rideFromZ = a.z
      a.server = s.id
      a.state = STATE_RIDING
      a.rideWalking = true
      filled++
    }
  }

  /** Pin a rider to the cabin, or walk the passenger in/out of it. */
  private stepLiftRide(a: Agent): void {
    const s = this.graph.servers[a.liftServer]
    const car = s?.lift
    if (!car) {
      a.state = STATE_WALKING
      a.rideWalking = false
      a.server = -1
      a.liftServer = -1
      return
    }
    const [slotX, slotY] = liftSlotOffset(a.liftSlot, car.size)
    const [sx, sy] = rotateLocal(car.rot + (car.axis ?? 0) / 90, slotX, slotY)
    // The carriage is centred in its own plan footprint: 1.5 m inside the
    // 2 × 2 小 assembly, 2.25 m inside the 3 × 3 大 one.
    const [cabinCx, cabinCy] = orientedModulePoint(car, car.x + car.size / 2, car.y + car.size / 2)
    const cabinX = cabinCx + sx
    const cabinY = cabinCy + sy
    if (a.liftPhase === 0) {
      // Stepping in: walk forward from the landing into the assigned cabin slot.
      a.rideWalking = true
      a.liftT += SIM_DT
      const k = clamp(a.liftT / LIFT_BOARD_S, 0, 1)
      a.x = a.rideFromX + (cabinX - a.rideFromX) * k
      a.y = a.rideFromY + (cabinY - a.rideFromY) * k
      a.z = car.z
      if (k >= 1) a.liftPhase = 1
      return
    }
    if (a.liftPhase === 1) {
      a.rideWalking = false
      a.x = cabinX
      a.y = cabinY
      a.z = car.z
      return
    }
    // Stepping out: walk forward from the cabin to the landing node, then resume.
    a.rideWalking = true
    a.liftT += SIM_DT
    const k = clamp(a.liftT / LIFT_BOARD_S, 0, 1)
    a.x = a.rideFromX + (a.rideToX - a.rideFromX) * k
    a.y = a.rideFromY + (a.rideToY - a.rideFromY) * k
    a.z = a.rideFromZ + (a.rideToZ - a.rideFromZ) * k
    if (k >= 1) {
      a.server = -1
      a.liftServer = -1
      a.liftBoard = -1
      a.liftDest = -1
      a.liftPhase = 0
      a.rideWalking = false
      a.state = STATE_WALKING
      this.onArrive(a)
    }
  }

  /** Render state of every elevator car; see `World.liftRenderState`. */

  private serve(a: Agent, s: ServerDef): void {
    s.waitAccum += a.wait
    s.waitCount++
    a.server = -1
    a.rampApproach = undefined
    a.wait = 0
    a.patienceWait = 0
    a.gateSlotX = Number.NaN
    a.gateSlotY = Number.NaN
    a.gateSideBlocked = false
    if (s.exitNode >= 0) {
      const g = this.graph
      a.state = STATE_RIDING
      a.rideWalking = s.kind === 'stair'
      if (a.rideWalking) a.activity = 0
      a.rideFromX = a.x
      a.rideFromY = a.y
      a.rideFromZ = a.z
      a.rideToX = g.nodeX[s.exitNode]
      a.rideToY = g.nodeY[s.exitNode]
      a.rideToZ = g.nodeZ[s.exitNode]
      a.rideEndNodeZ = g.nodeZ[s.exitNode]
      a.rideInset = 0
      a.rideTotal = Math.max(0.2, s.ride)
      a.rideT = a.rideTotal
      if (s.ramp) {
        const dx = g.nodeX[s.exitNode] - g.nodeX[s.node]
        const dy = g.nodeY[s.exitNode] - g.nodeY[s.node]
        const length = Math.hypot(dx, dy)
        let column: number
        if (s.kind === 'stair') {
          const opp = s.pair !== undefined ? g.servers[s.pair] : undefined
          const oppositeBusy = !!opp && (
            opp.queue.length > 0 ||
            (opp.lastRideTime !== undefined && (this.simTime - opp.lastRideTime) < opp.ride)
          )
          column = stairColumnOffset(s.ramp.columns, s.ramp.next++, a.id, oppositeBusy)
          s.lastRideTime = this.simTime
        } else {
          column = s.ramp.columns === 1 ? 0
            : (s.ramp.next++ % s.ramp.columns - (s.ramp.columns - 1) / 2) * RAMP_PASSENGER_COLUMN_SPACING
        }
        const ox = s.ramp.dx + (length > 0 ? dy / length * column : 0)
        const oy = s.ramp.dy - (length > 0 ? dx / length * column : 0)
        a.rideFromX = g.nodeX[s.node] + ox
        a.rideFromY = g.nodeY[s.node] + oy
        a.rideFromZ = g.nodeZ[s.node] + (s.ramp.fromLift ?? 0)
        a.rideToX += ox
        a.rideToY += oy
        a.rideToZ = g.nodeZ[s.exitNode] + (s.ramp.toLift ?? 0)
        a.rideInset = s.ramp.inset ?? 0
        // stepRide advances a full tick after boarding. Preserve each service's
        // time within that tick so single-file riders never stack (§5.1).
        a.rideT += SIM_DT + s.cooldown
        a.x = a.rideFromX
        a.y = a.rideFromY
        a.z = a.rideFromZ
        if (s.kind === 'escalator') {
          // `(dy/length, -dx/length)` points to the passenger's right, so `column > 0`
          // stands beside the right handrail (`7`) and `column < 0` beside the left (`14`).
          // The middle column (`column === 0`) of a 3 m run cannot reach either rail.
          a.activity = s.ramp.columns === 1 ? (activityChoice(a.id,0x62a3)<.5?14:7)
            : column > 0 ? 7 : column < 0 ? 14 : 0
          a.activityVariant = (s.ramp.columns > 1 ? 1 : 0) + (a.rideToZ < a.rideFromZ ? 2 : 0)
          a.activityStart = this.tick; a.activityTotal = a.rideTotal
          a.activityYaw = Math.atan2(a.rideToY-a.rideFromY,a.rideToX-a.rideFromX)
        }
      }
    } else if (s.kind === 'door') {
      // Boarded: the passenger steps into the car and rides (§1.13), drawn in
      // the cabin until the consist leaves the world.
      this.metrics.boarded++
      this.boardRider(a, s)
    } else if (s.kind === 'stop') {
      a.state = s.stop && s.stop.kind!=='tvm' && s.stop.kind!=='vending' ? STATE_BROWSING : STATE_BUYING
      a.timer = (s.stop?.duration ?? 30) * (.8 + activityChoice(a.id, 0x3461) * .4)
      if (s.stop) {
        s.activeCustomer = a.id
        a.activeStop = s.stop.id
        a.x = s.stop.x!; a.y = s.stop.y!
        a.activity = s.stop.activity ?? 2; a.activityStart = this.tick
        a.activityTotal = a.timer; a.activityYaw = s.stop.yaw ?? 0
      }
    } else {
      a.state = STATE_WALKING
      if (s.kind === 'gate') {
        a.activity = activityChoice(a.id,0x23ad) < .4 ? 5 : 6
        a.activityStart = this.tick; a.activityTotal = 2
        a.activityYaw = this.readerYaw(a, s)
        a.activityVariant = s.gateReader && (-Math.sin(a.activityYaw)*s.gateReader.x+Math.cos(a.activityYaw)*s.gateReader.y)<0 ? 1 : 0
      }
    }
  }

  private joinServer(a: Agent, serverId: number): void {
    const s = this.graph.servers[serverId]
    this.sparseRouter?.claims.release(a.id)
    a.wait = 0
    a.rampApproach = undefined
    a.patienceWait = 0
    if (s.kind === 'gate') {
      this.gateTraffic.join(a, s)
      a.gateSlotX = Number.NaN
      a.gateSlotY = Number.NaN
      a.gateSideBlocked = false
    }
    a.server = serverId
    a.state = STATE_QUEUING
    a.timer = 0
    a.stopQueueRank = s.queue.length + (s.activeCustomer === undefined ? 0 : 1)
    s.queue.push(a.id)
    if (s.kind === 'gate') {
      this.assignGateQueueSlotsFor(s)
    }
    if (s.kind === 'door') {
      const nodes = this.waitingFloor(serverId)
      a.platformWaitNode = nodes.length > 0 ? nodes[(s.queue.length - 1) % nodes.length] : s.node
    }
  }

  private waitingFloor(server: number): Int32Array {
    let nodes = this.doorWaiting.get(server)
    if (!nodes) {
      const s = this.graph.servers[server]
      nodes = platformWaitingNodes(this.graph, s.node, s.platformInward)
      this.doorWaiting.set(server, nodes)
    }
    return nodes
  }

  /**
   * The neighbour node a queued passenger at a gate should wait beside: the one
   * whose direction from the gate best matches where the passenger is standing.
   * This holds the queue one cell out — outside the turnstile footprint — no
   * matter how a collision shove or a fare-line re-path placed the body.
   */
  private waitSideNode(a: Agent, gateNode: number): number {
    const g = this.graph
    const gx = g.nodeX[gateNode]
    const gy = g.nodeY[gateNode]
    const gz = g.nodeZ[gateNode]
    let best = -1
    let bestDot = 0
    for (let e = g.adjStart[gateNode]; e < g.adjStart[gateNode + 1]; e++) {
      const nb = g.adjTo[e]
      if (Math.abs(g.nodeZ[nb] - gz) > 0.01) continue
      const vx = g.nodeX[nb] - gx
      const vy = g.nodeY[nb] - gy
      const len = Math.hypot(vx, vy)
      if (len < 1e-6) continue
      const dot = ((a.x - gx) * vx + (a.y - gy) * vy) / len
      if (dot > bestDot) {
        bestDot = dot
        best = nb
      }
    }
    return best >= 0 ? best : gateNode
  }

  /**
   * A queued agent keeps wanting the entrance: it walks straight at the server
   * node on the shortest line to it, at its density-derated speed, and holds a
   * small standoff so it does not stand exactly on the node. It is the collision
   * pass, not a scripted lane, that turns the crowd into a disc of bodies pressed
   * toward the entrance — each blocked by the ones in front.
   *
   * A fare gate is the one server whose node is *inside* the thing being entered:
   * the node is the middle of the turnstile, so a queue pressed onto it would
   * stand in the lane. A gate queue is therefore anchored to the cell the
   * passenger approached from (`gateWaitNode`), so it forms just outside the
   * gate footprint and the leaf can cycle without anyone waiting inside it.
   */
  private stepQueue(a: Agent): void {
    a.vx = 0
    a.vy = 0
    if (a.server < 0) return
    const g = this.graph
    const s = g.servers[a.server]
    const node = s.kind === 'gate' && a.gateWaitNode >= 0 ? a.gateWaitNode : s.node
    // A lift queue waits on the landing, just in front of the cabin doors, so
    // the crowd visibly walks in when the car opens.
    let tx = s.kind === 'lift' && a.liftBoard >= 0 ? a.liftWaitX : g.nodeX[node]
    let ty = s.kind === 'lift' && a.liftBoard >= 0 ? a.liftWaitY : g.nodeY[node]
    let gateSlotActive = false
    if (s.kind === 'gate') {
      if (!Number.isFinite(a.gateSlotX) || !Number.isFinite(a.gateSlotY)) {
        this.assignGateQueueSlotsFor(s)
      }
      if (Number.isFinite(a.gateSlotX) && Number.isFinite(a.gateSlotY)) {
        tx = a.gateSlotX
        ty = a.gateSlotY
        gateSlotActive = true
      }
    }
    if (s.stop) {
      const rank = a.stopQueueRank
      const yaw = s.stop.yaw ?? 0
      // Follow connected walk cells behind the customer. A wall ends the line;
      // it never projects a queue through walls or off the platform.
      const sign = s.stop.kind === 'bench' || s.stop.kind === 'cubicle' ? 1 : -1
      const desiredX = s.stop.x! + sign * Math.cos(yaw) * rank * .75
      const desiredY = s.stop.y! + sign * Math.sin(yaw) * rank * .75
      if (clearWalkSegment(g,a.x,a.y,desiredX,desiredY,a.z)) { tx = desiredX; ty = desiredY }
      else {
        const places=this.waitingFloor(s.id),place=rank>0&&places.length?places[(rank-1)%places.length]:node
        tx=g.nodeX[place];ty=g.nodeY[place]
      }
    }
    let doorTargetNode = node
    if (s.kind === 'door' && a.platformWaitNode >= 0) {
      // Once this doorway's alighting wave has cleared (`s.rate > 0`), the whole
      // queued stream advances toward the open door rather than walking up 1-by-1.
      // While closed (`s.rate <= 0`), refresh each waiter's slot by live queue rank
      // so earlier boardings or departures pull the queue forward to the front slots.
      let wait = s.node
      if (s.rate <= 0) {
        const nodes = this.waitingFloor(s.id)
        const rank = s.queue.indexOf(a.id)
        if (rank >= 0 && nodes.length > 0) a.platformWaitNode = nodes[rank % nodes.length]
        wait = a.platformWaitNode
      }
      if (clearWalkSegment(g, g.nodeX[s.node], g.nodeY[s.node], g.nodeX[wait], g.nodeY[wait], g.nodeZ[s.node])) {
        tx = g.nodeX[wait]
        ty = g.nodeY[wait]
        doorTargetNode = wait
      }
    }
    let detouring = false
    const queueFloorZ = floorZOf(a.z)
    const barrierBlocked = (s.ramp || s.kind === 'door') && (
      !rampMoveClear(g.rampWalls, a.x, a.y, tx, ty, queueFloorZ) ||
      !rampMoveClear(g.glassWalls, a.x, a.y, tx, ty, queueFloorZ)
    )
    if (barrierBlocked) {
      const goalNode = s.kind === 'door' ? doorTargetNode : node
      if (!a.rampApproach ||
        !rampMoveClear(g.rampWalls, a.x, a.y, g.nodeX[a.rampApproach[0]], g.nodeY[a.rampApproach[0]], queueFloorZ) ||
        !rampMoveClear(g.glassWalls, a.x, a.y, g.nodeX[a.rampApproach[0]], g.nodeY[a.rampApproach[0]], queueFloorZ)) {
        a.rampApproach = this.recoverRampRoute(a, goalNode) ?? undefined
      }
      if (!a.rampApproach) return
      while (a.rampApproach.length > 1 && Math.hypot(g.nodeX[a.rampApproach[0]] - a.x, g.nodeY[a.rampApproach[0]] - a.y) < 0.05) {
        a.rampApproach = a.rampApproach.subarray(1)
      }
      tx = g.nodeX[a.rampApproach[0]]
      ty = g.nodeY[a.rampApproach[0]]
      detouring = true
    } else {
      a.rampApproach = undefined
    }
    const dist = Math.hypot(tx - a.x, ty - a.y)
    const standoff = detouring ? 0 : (s.stop || gateSlotActive) ? .04 : PERSONAL_SPACE * 0.3
    if (dist > standoff) {
      const n = this.localDensity(a)
      const m2PerPax = n > 0 ? 12.57 / (n + 1) : 12.57
      const speed = a.speed * densityDerate(m2PerPax)
      const step = Math.min(speed * SIM_DT, dist - standoff)
      const inv = step / dist
      this.tryMove(a, a.x + (tx - a.x) * inv, a.y + (ty - a.y) * inv)
      a.z += (g.nodeZ[node] - a.z) * inv
    }
  }

  /**
   * One positional-relaxation pass over the whole crowd (§10.3). Every pair
   * closer than PERSONAL_SPACE pushes apart, so no body stands inside another;
   * a body pushed toward a wall is stopped at the edge and slides along it.
   * Walking, queuing and waiting agents are all included — the crowd resolves
   * itself the same way wherever it is.
   */
  private resolveCollisions(): void {
    const live = this.pool.live
    const W = this.cGridW
    const H = this.cGridH
    const band = W * H
    const ps2 = PERSONAL_SPACE * PERSONAL_SPACE
    const head = this.cHead
    const headStamp = this.cHeadStamp
    const next = this.cNext
    const stamp = this.cStamp
    for (let i = 0; i < live.length; i++) {
      const a = live[i]
      // A rider is inside a train, not standing on the floor: it neither pushes
      // the crowd nor is pushed by it (its consist holds it in place).
      // A passenger inside a narrow turnstile throat is shielded from lateral
      // crowd shoves so neighbouring crowds cannot push it into the steel cabinet.
      if (a.dead || a.state === STATE_RIDING || a.train >= 0 || a.activeStop || a.inGateThroat) continue
      const ax = a.x
      const ay = a.y
      const gx = Math.floor((ax - this.cGridMinX) / COLLISION_CELL)
      const gy = Math.floor((ay - this.cGridMinY) / COLLISION_CELL)
      const lz = this.levelBucket(a.z)
      let px = 0
      let py = 0
      for (let oy = -1; oy <= 1; oy++) {
        const yy = gy + oy
        if (yy < 0 || yy >= H) continue
        for (let ox = -1; ox <= 1; ox++) {
          const xx = gx + ox
          if (xx < 0 || xx >= W) continue
          const c = lz * band + yy * W + xx
          if (headStamp[c] !== stamp) continue
          for (let k = head[c]; k >= 0; k = next[k]) {
            const b = live[k]
            if (b === a || b.dead || b.state === STATE_RIDING || b.train >= 0) continue
            const dx = ax - b.x
            const dy = ay - b.y
            const d2 = dx * dx + dy * dy
            if (d2 >= ps2) continue
            if (d2 < 1e-8) {
              // Perfectly coincident: spread along a fixed, id-derived angle.
              const ang = a.id * 2.399963229728653
              px += Math.cos(ang) * PERSONAL_SPACE * SEPARATION_RELAX
              py += Math.sin(ang) * PERSONAL_SPACE * SEPARATION_RELAX
              continue
            }
            const d = Math.sqrt(d2)
            const push = ((PERSONAL_SPACE - d) / d) * SEPARATION_RELAX
            px += dx * push
            py += dy * push
          }
        }
      }
      if (px === 0 && py === 0) continue
      const pm = Math.hypot(px, py)
      if (pm > SEPARATION_MAX) {
        px = (px / pm) * SEPARATION_MAX
        py = (py / pm) * SEPARATION_MAX
      }
      this.tryMove(a, ax + px, ay + py, true)
    }
  }

  /** Crowd shoves stay on floor and cannot push a body through a ramp rail (§10.3). */
  private tryMove(a: Agent, nx: number, ny: number, preserveApproach = false): void {
    const g = this.graph
    const floorZ = floorZOf(a.z)
    const node = g.nodeIndex.get(cellKey(Math.floor(nx), Math.floor(ny), floorZ))
    if (preserveApproach && g.screeningDirections.size) {
      const screening = a.screening
      if (screening && (screening.phase !== 'approach' ||
        Math.hypot(a.x - g.nodeX[screening.entry], a.y - g.nodeY[screening.entry]) < 1.25)) return
      const from = g.nodeIndex.get(cellKey(Math.floor(a.x), Math.floor(a.y), floorZ))
      if ((from !== undefined && g.screeningDirections.has(from)) || (node !== undefined && g.screeningDirections.has(node))) return
    }
    const inward = node === undefined ? undefined : this.platformFloor.get(node)
    if (inward && node !== undefined) {
      // A walkable edge tile includes floor beyond the rendered screen (0.34 m
      // from its centre). Keep ordinary bodies at the centre or further inland,
      // leaving that clearance for their shoulders. Train riders use their own
      // controlled threshold crossing, never this crowd movement path.
      const depth = (nx - g.nodeX[node]) * inward[0] + (ny - g.nodeY[node]) * inward[1]
      if (depth < 0) { nx -= depth * inward[0]; ny -= depth * inward[1] }
    }
    const target = a.server >= 0 && (g.servers[a.server].kind === 'escalator' || g.servers[a.server].kind === 'walkway' || g.servers[a.server].kind === 'stair')
      ? g.servers[a.server].node : a.state === STATE_WALKING ? a.path[a.pathIdx] : undefined
    const holdApproach = preserveApproach && target !== undefined &&
      rampMoveClear(g.rampWalls, a.x, a.y, g.nodeX[target], g.nodeY[target], floorZ)
    const staffDoorWalls = g.staffDoorWalls.get(floorZ)
    const clear = (x: number, y: number): boolean => this.onFloor(x, y, a.z) &&
      gateCabinetMoveClear(this.gateField, a.x, a.y, x, y, floorZ) &&
      roadMoveClear(this.roads, a.x, a.y, x, y, floorZ) &&
      rampMoveClear(g.rampWalls, a.x, a.y, x, y, floorZ) &&
      rampMoveClear(g.glassWalls, a.x, a.y, x, y, floorZ) &&
      (!staffDoorWalls || rampMoveClear(staffDoorWalls, a.x, a.y, x, y, floorZ)) &&
      (!holdApproach || rampMoveClear(g.rampWalls, x, y, g.nodeX[target!], g.nodeY[target!], floorZ))
    if (clear(nx, ny)) {
      a.x = nx
      a.y = ny
    } else if (clear(nx, a.y)) {
      a.x = nx
    } else if (clear(a.x, ny)) {
      a.y = ny
    }
  }

  /** True when the cell containing a point is walkable floor on its level. */
  private onFloor(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x), iy = Math.floor(y)
    // Turning stairs in a five-metre storey have a walkable half-storey landing
    // (2.5 m). Its graph node is keyed by the supporting floor at a half-integer
    // height, so match the agent's exact half-metre floor first.
    const floorZ = floorZOf(z)
    if (this.graph.nodeIndex.has(cellKey(ix, iy, floorZ))) return true
    const intZ = Math.round(z) - 1
    return floorZ !== intZ && this.graph.nodeIndex.has(cellKey(ix, iy, intZ))
  }

  /* --------------------------------------------------------------- agents */

  private moveAgents(): void {
    const live = this.pool.live
    // Grid and per-cell density from where the crowd stands at the top of the
    // tick; movement reads the density, the collision pass rebuilds the grid.
    this.buildCollisionGrid(live)
    this.computeCellDensity()
    // Price that crowd onto the graph before anything plans against it, so every
    // search this tick sees the same station.
    this.priceCongestion()
    this.gateTraffic.refresh(this.pool)
    this.refreshGateQueues(live)
    this.gateReplans = 0
    this.rerouteReplans = 0
    this.crowdReplans = 0
    this.doorLoads.fill(0)
    for (const a of live) {
      if (!a.dead && a.train < 0 && a.door >= 0 && a.legs[a.legIdx]?.kind === 'line') this.doorLoads[a.door]++
    }
    // Resolve path requests first, in agent id order (or sparse routeTick).
    if (this.useSparseRouting()) {
      this.sparseRouter!.routeTick(
        this.tick,
        live,
        this.path.gateWait,
        (a) => a.walker ?? undefined,
        (a) => this.nearestNode(a.x, a.y, a.z),
        (a) => {
          a.awaitingPath = false
          a.walker = null
          if (a.legs[a.legIdx]?.kind === 'stop') this.advanceLeg(a)
          else { a.dead = true; this.metrics.stuck++ }
        },
        (a, walker, candidate) => this.adoptSparseServiceSwitch(a, walker, candidate),
      )
    } else {
      this.processRepaths()
    }

    for (let i = 0; i < live.length; i++) {
      const a = live[i]
      if (a.dead) continue
      if (a.awaitingPath) {
        a.vx = 0
        a.vy = 0
        continue
      }
      // A passenger aboard a consist moves with its train, never with the crowd:
      // stepping in, standing in the cabin, or stepping out onto the platform.
      if (a.train >= 0) {
        this.stepTrainRider(a)
        continue
      }
      switch (a.state) {
        case STATE_RIDING:
          this.stepRide(a)
          break
        case STATE_QUEUING:
        case STATE_WAITING:
          if (a.screening?.phase === 'queue') {
            this.stepScreeningQueue(a)
            break
          }
          this.stepQueue(a)
          this.queueTime(a)
          break
        case STATE_BUYING:
        case STATE_BROWSING:
          a.vx = 0
          a.vy = 0
          a.timer -= SIM_DT
          if (a.timer <= 0) this.resumeLeg(a)
          break
        default:
          this.stepWalk(a)
          break
      }
    }
    // One collision pass over the whole crowd, after everyone has moved.
    this.buildCollisionGrid(live)
    this.resolveCollisions()
    this.holdPlatformQueuesClear()
    // The collision press can shove a gate queue into the turnstile itself; a
    // final pass holds it clear of the footprint.
    this.holdGateQueuesClear()
  }

  /**
   * Refresh per-tick turnstile pass states and assign calm, non-blocking queue
   * slots to every passenger queued at a fare gate. Waiters on an active side
   * space cleanly behind their lane; waiters on a side receiving exiting
   * opposing traffic step laterally aside or hold back past the exit runway.
   */
  private refreshGateQueues(live: readonly Agent[]): void {
    const field = this.gateField
    if (field.byServer.size === 0) return
    for (const geo of field.byServer.values()) {
      geo.passingPos = false
      geo.passingNeg = false
      geo.countPos = 0
      geo.countNeg = 0
      geo.tailDepthPos = 0
      geo.tailDepthNeg = 0
    }
    const g = this.graph
    for (let i = 0; i < live.length; i++) {
      const a = live[i]
      a.inGateThroat = false
      if (a.dead || a.train >= 0 || a.state !== STATE_WALKING || a.servedFor < 0) continue
      const geo = field.byServer.get(a.servedFor)
      if (!geo || Math.abs(a.z - geo.gz) > 0.25) continue
      const dx = a.x - geo.gx
      const dy = a.y - geo.gy
      const v = dx * geo.fx + dy * geo.fy
      const u = dx * geo.lx + dy * geo.ly
      if (Math.abs(v) > 1.75 || Math.abs(u - geo.laneCenterU) > 0.85) continue
      // Determine which side this passing passenger is moving toward.
      let travelSign = 0
      if (a.pathIdx < a.path.length) {
        let exitN = a.path[a.pathIdx]
        if (exitN === geo.node && a.pathIdx + 1 < a.path.length) exitN = a.path[a.pathIdx + 1]
        if (exitN !== geo.node) {
          const dot = (g.nodeX[exitN] - geo.gx) * geo.fx + (g.nodeY[exitN] - geo.gy) * geo.fy
          if (Math.abs(dot) > 0.1) travelSign = dot > 0 ? 1 : -1
        }
      }
      if (travelSign === 0 && a.gateWaitNode >= 0 && a.gateWaitNode !== geo.node) {
        const dot = (g.nodeX[a.gateWaitNode] - geo.gx) * geo.fx + (g.nodeY[a.gateWaitNode] - geo.gy) * geo.fy
        if (Math.abs(dot) > 0.1) travelSign = dot > 0 ? -1 : 1
      }
      if (travelSign > 0) geo.passingPos = true
      else if (travelSign < 0) geo.passingNeg = true
      if (Math.abs(v) <= GATE_THROAT_HALF && u > -0.35 && u < 0.65) {
        a.inGateThroat = true
      }
    }
    const servers = g.servers
    for (let i = 0; i < servers.length; i++) {
      const s = servers[i]
      if (s.kind !== 'gate' || s.queue.length === 0) continue
      this.assignGateQueueSlotsFor(s)
    }
  }

  /** Assign non-blocking per-side queue slots for all agents currently queued at gate `s`. */
  private assignGateQueueSlotsFor(s: ServerDef): void {
    const geo = this.gateField.byServer.get(s.id)
    if (!geo) return
    const g = this.graph
    const pool = this.pool.all()
    const pos: Agent[] = []
    const neg: Agent[] = []
    for (let q = 0; q < s.queue.length; q++) {
      const a = pool.get(s.queue[q])
      if (!a || a.dead) continue
      const side = gateWaitSideSign(g, geo, a.gateWaitNode, a.x, a.y, a.gateDir)
      a.gateSideSign = side
      if (side > 0) pos.push(a)
      else neg.push(a)
    }
    const mode = s.gateMode ?? 'both'
    const lane = s.lane ?? 0
    const posOpposing = mode === 'both' && lane !== 0 && pos.some((a) => a.gateDir !== 0 && a.gateDir !== lane)
    const negOpposing = mode === 'both' && lane !== 0 && neg.some((a) => a.gateDir !== 0 && a.gateDir !== lane)
    const assignSide = (list: Agent[], sideSign: 1 | -1, blocked: boolean): number => {
      if (list.length === 0) return 0
      const slots = gateWaitingSlots(g, this.gateField, this.roads, geo, sideSign, blocked)
      const count = slots.length >> 1
      if (count === 0) return 0
      let maxDepth = 0
      for (let r = 0; r < list.length; r++) {
        const a = list[r]
        const slotIndex = r < count
          ? r
          : Math.min(count - 1, Math.floor(count / 2) + ((r - count) % Math.max(1, count - Math.floor(count / 2))))
        const idx = slotIndex * 2
        const [sx, sy] = applySlotOrganicOffset(g, this.gateField, geo, sideSign, blocked, a.id, slots[idx], slots[idx + 1])
        a.gateSlotX = sx
        a.gateSlotY = sy
        a.gateSideBlocked = blocked
        const d = ((sx - geo.gx) * geo.fx + (sy - geo.gy) * geo.fy) * sideSign
        if (d > maxDepth) maxDepth = d
      }
      return maxDepth
    }
    geo.countPos = pos.length
    geo.countNeg = neg.length
    geo.tailDepthPos = assignSide(pos, 1, geo.passingPos || posOpposing)
    geo.tailDepthNeg = assignSide(neg, -1, geo.passingNeg || negOpposing)
  }

  /**
   * Keep fare-gate queues out of turnstile throats, cabinets, active exit
   * runways, and neighbouring turnstiles' passage corridors after crowd
   * separation. The passenger being served is WALKING, not queued, so it
   * passes through freely.
   */
  private holdGateQueuesClear(): void {
    const g = this.graph
    const field = this.gateField
    const pool = this.pool.all()
    for (let i = 0; i < g.servers.length; i++) {
      const s = g.servers[i]
      if (s.kind !== 'gate' || s.queue.length === 0) continue
      const geo = field.byServer.get(s.id)
      const gx = g.nodeX[s.node]
      const gy = g.nodeY[s.node]
      const floorGates = geo ? field.byFloor.get(geo.floorZ)?.gates : undefined
      for (let q = 0; q < s.queue.length; q++) {
        const a = pool.get(s.queue[q])
        if (!a || a.dead) continue
        if (!geo) {
          let dx = a.x - gx
          let dy = a.y - gy
          let d = Math.hypot(dx, dy)
          if (d >= GATE_CLEAR_RADIUS) continue
          if (d < 1e-4) {
            const wn = a.gateWaitNode
            dx = wn >= 0 ? g.nodeX[wn] - gx : 1
            dy = wn >= 0 ? g.nodeY[wn] - gy : 0
            d = Math.hypot(dx, dy) || 1
          }
          const k = GATE_CLEAR_RADIUS / d
          this.tryMove(a, gx + dx * k, gy + dy * k)
          continue
        }
        const side = a.gateSideSign
        let blockedPassage = false
        let inOwnThroat = inGateThroat(geo, a.x, a.y)
        let inOwnExit = a.gateSideBlocked && inGateExitRunway(geo, side, a.x, a.y)
        if (!inOwnThroat && !inOwnExit && floorGates) {
          for (let j = 0; j < floorGates.length; j++) {
            const other = floorGates[j]
            if (other.serverId === geo.serverId) continue
            if (inGateThroat(other, a.x, a.y) || inGateCorridor(other, a.x, a.y, GATE_CORRIDOR_REACH, 0.44)) {
              blockedPassage = true
              break
            }
          }
        }
        const inCab = insideGateCabinet(field, a.x, a.y, geo.floorZ) !== null
        if (!inOwnThroat && !inOwnExit && !blockedPassage && !inCab) continue

        if (inOwnThroat && !blockedPassage && !inOwnExit) {
          // Ease back out along the waiting axis past the cabinet nose (0.95 m),
          // keeping the body centred in its own lane rather than pushing sideways
          // into a cabinet or neighbouring gate.
          const targetDepth = GATE_THROAT_HALF + 0.04
          const curU = (a.x - geo.gx) * geo.lx + (a.y - geo.gy) * geo.ly
          const safeU = geo.rotAligned ? clamp(curU, -0.02, 0.42) : curU
          const nx = geo.gx + geo.lx * safeU + geo.fx * side * targetDepth
          const ny = geo.gy + geo.ly * safeU + geo.fy * side * targetDepth
          this.tryMove(a, nx, ny)
          if (!inGateThroat(geo, a.x, a.y) && insideGateCabinet(field, a.x, a.y, geo.floorZ) === null) continue
        }

        // Fall back to easing back onto the agent's own verified non-blocking slot.
        if (Number.isFinite(a.gateSlotX) && Number.isFinite(a.gateSlotY)) {
          const sx = a.gateSlotX
          const sy = a.gateSlotY
          const dist = Math.hypot(sx - a.x, sy - a.y)
          if (dist > 1e-4) {
            const step = (inOwnThroat || inCab || blockedPassage || inOwnExit) ? dist : Math.min(dist, 1.2)
            const inv = step / dist
            this.tryMove(a, a.x + (sx - a.x) * inv, a.y + (sy - a.y) * inv)
            if (inGateThroat(geo, a.x, a.y) || insideGateCabinet(field, a.x, a.y, geo.floorZ) !== null) {
              this.tryMove(a, sx, sy)
            }
          }
        }
      }
    }
  }

  /** Keep closed-door queues behind the screen after crowd separation. */
  private holdPlatformQueuesClear(): void {
    const g = this.graph
    for (const s of g.servers) {
      if (s.kind !== 'door' || !s.platformInward) continue
      // Once boarding is open (`s.rate > 0`), alighting at this door has finished
      // and the whole queue is stepping forward to board.
      if (s.rate > 0) continue
      const [ix, iy] = s.platformInward
      const x = g.nodeX[s.node], y = g.nodeY[s.node]
      for (const id of s.queue) {
        const a = this.pool.all().get(id)
        if (!a || a.dead) continue
        const depth = (a.x - x) * ix + (a.y - y) * iy
        if (depth < 0.9) this.tryMove(a, a.x + ix * (0.9 - depth), a.y + iy * (0.9 - depth))
      }
    }
  }

  private queueTime(a: Agent): void {
    a.wait += SIM_DT
    a.patienceWait += SIM_DT
    if (a.patienceWait <= a.patience) return
    const s = a.server >= 0 ? this.graph.servers[a.server] : null
    if (s && s.kind === 'door') {
      // Re-pick the cheapest door (§5.9).
      const idx = s.queue.indexOf(a.id)
      if (idx >= 0) s.queue.splice(idx, 1)
      a.server = -1
      a.wait = 0
      const leg = a.legs[a.legIdx]
      if (leg) {
        leg.node = -1
        a.door = -1
      }
      this.startLeg(a)
      return
    }
    if (s && s.kind === 'stop') {
      // Drop the stop, walk on.
      const idx = s.queue.indexOf(a.id)
      if (idx >= 0) s.queue.splice(idx, 1)
      a.server = -1
      a.comfort -= 0.1
      this.advanceLeg(a)
      return
    }
    // §7.2's other re-path trigger: a wait past patience re-picks the next-cheapest
    // edge. Keep the place when there is nothing better, and let the patience clock
    // start again rather than asking a synchronous search every tick.
    // A skipped search retries next tick; a completed check restarts patience
    // while preserving the total wait if the passenger keeps its queue place.
    if (s && (s.kind === 'gate' || s.kind === 'lift') && this.rerouteReplans >= REROUTE_REPLAN_PER_TICK) return
    const moved = this.reRouteAroundQueue(a, s)
    a.patienceWait = 0
    if (moved) a.wait = 0
  }

  /**
   * Take the next-cheapest edge instead of the queue the passenger is standing in
   * (§7.2). For a gate that is the next lane along the line, for a lift it is the
   * stair or the escalator beside it — the search the passenger would have run had
   * it known the queue when it set out (`chooseGate` runs it 8 m earlier; this is
   * the second chance for the queue that only formed once the crowd arrived).
   *
   * It only ever *moves* an agent whose new route queues at a different server. A
   * passenger that finds nothing better keeps its place in the queue it is already
   * in, instead of walking to the back of it: a step-free passenger in a lift
   * queue has nowhere else to be, and a lane whose neighbour is just as long is
   * not a reason to lose your spot.
   */
  /** Adopt a better coarse itinerary discovered by gate lookahead or queue-patience rechoice (§4.3). */
  private adoptSparseServiceSwitch(a: Agent, walker: SparseWalkerState, candidate: CoarseItinerary, originNode = -1): void {
    const g = this.graph
    if (a.server >= 0) {
      const s = g.servers[a.server]
      if (s) {
        const idx = s.queue.indexOf(a.id)
        if (idx >= 0) s.queue.splice(idx, 1)
        if (s.kind === 'gate') this.gateTraffic.leave(a, s)
      }
      a.server = -1
      a.liftBoard = -1
      a.liftDest = -1
      a.wait = 0
      a.patienceWait = 0
      a.gateChosen = false
    } else {
      this.gateTraffic.release(a)
    }
    this.sparseRouter?.claims.release(a.id)
    walker.itinerary = candidate
    walker.stepIdx = 0
    walker.segmentEndsAtGoal = false
    walker.segmentEndsAtService = false
    walker.blockedSinceTick = -1
    a.path = EMPTY_PATH
    a.pathIdx = 0
    a.awaitingPath = false
    a.state = STATE_WALKING
    const from = originNode >= 0 ? originNode : this.nearestNode(a.x, a.y, a.z)
    if (from >= 0 && this.sparseRouter) {
      this.sparseRouter.refillWalker(a, walker, this.tick, from, 0)
    }
    this.gateTraffic.reserve(a)
  }

  private reRouteAroundQueue(a: Agent, s: ServerDef | null): boolean {
    if (!s || (s.kind !== 'gate' && s.kind !== 'lift')) return false
    // The lift is the only way down for a step-free passenger: re-planning would
    // hand back the same cabin every time.
    if (s.kind === 'lift' && a.needs.stepFree) return false
    if (a.destNode < 0 || a.awaitingPath) return false
    // Bound the synchronous searches (§7.2). A skipped passenger keeps its place
    // and its overdue patience clock, so the next tick can give it a turn.
    if (this.rerouteReplans >= REROUTE_REPLAN_PER_TICK) return false
    let from = this.nearestNode(a.x, a.y, a.z)
    if (s.kind === 'gate' && a.gateWaitNode >= 0) {
      const nearSrv = from >= 0 ? this.graph.serverForNode.get(from) : undefined
      if (from < 0 || (nearSrv !== undefined && this.graph.servers[nearSrv].kind === 'gate') ||
          this.graph.nodeZone[from] !== this.graph.nodeZone[a.gateWaitNode]) {
        from = a.gateWaitNode
      }
    }
    if (from < 0 || from === a.destNode) return false
    this.rerouteReplans++
    if (this.useSparseRouting() && a.walker) {
      const router = this.sparseRouter!
      router.captureCostSnapshot(this.path.gateWait)
      const res = router.startCoarseSearch(from, a.destNode, a.needs, -1, 0, this.tick)
      let cand: CoarseItinerary | null = res.status === 'ready' ? (res.itinerary ?? null) : null
      if (res.status === 'pending' && res.jobId !== undefined) {
        const stepped = router.stepCoarseJobNow(res.jobId, 2000, 8000)
        if (stepped?.status === 'ready' && stepped.result) cand = stepped.result
        else if (stepped?.status === 'running') {
          a.walker.candidateCoarseId = res.jobId
          a.walker.candidateExcludedServer = s.id
          a.walker.candidateOriginNode = from
          return false
        }
      }
      if (!cand) return false
      if (cand.nextGateServer === s.id || cand.nextServiceServer === s.id) return false
      this.adoptSparseServiceSwitch(a, a.walker, cand, from)
      return true
    }
    const path = this.findPassengerPath(a, from, a.destNode)
    if (!path || path.length === 0) return false
    if (this.firstQueueServer(path) === s.id) return false
    const idx = s.queue.indexOf(a.id)
    if (idx >= 0) s.queue.splice(idx, 1)
    if (s.kind === 'gate') this.gateTraffic.leave(a, s)
    a.server = -1
    a.liftBoard = -1
    a.liftDest = -1
    // The new approach is its own fare-line decision: let it re-choose a lane too.
    a.gateChosen = false
    a.path = path
    a.pathIdx = 0
    if (path.length === 1) this.onArrive(a)
    else a.state = STATE_WALKING
    return true
  }

  /**
   * The first server a route queues at — the gate, lane or ramp it is committed
   * to. `-1` when the walk queues nowhere.
   */
  private firstQueueServer(path: Int32Array): number {
    const g = this.graph
    for (let i = 0; i < path.length; i++) {
      const srv = g.serverForNode.get(path[i])
      if (srv === undefined) continue
      const kind = g.servers[srv].kind
      if (kind === 'gate' || kind === 'lift' || kind === 'escalator' || kind === 'walkway' || kind === 'stair') return srv
    }
    return -1
  }

  private stepRide(a: Agent): void {
    if (a.liftServer >= 0) {
      this.stepLiftRide(a)
      return
    }
    a.rideT -= SIM_DT
    const k = 1 - clamp(a.rideT / a.rideTotal, 0, 1)
    const dx = a.rideToX - a.rideFromX
    const dy = a.rideToY - a.rideFromY
    const dz = a.rideToZ - a.rideFromZ
    const h = Math.hypot(dx, dy)
    const inset = a.rideInset > 1e-6 && h > 2 * a.rideInset ? a.rideInset : 0
    if (inset > 0) {
      const inclineH = h - 2 * inset
      const inclineLen = Math.hypot(inclineH, dz)
      const totalLen = 2 * inset + inclineLen
      const d = k * totalLen
      let hFrac: number
      let vFrac: number
      if (d <= inset) {
        hFrac = d / h
        vFrac = 0
      } else if (d < inset + inclineLen && inclineLen > 1e-6) {
        const t = (d - inset) / inclineLen
        hFrac = (inset + t * inclineH) / h
        vFrac = t
      } else {
        hFrac = (h - (totalLen - d)) / h
        vFrac = 1
      }
      a.x = a.rideFromX + dx * hFrac
      a.y = a.rideFromY + dy * hFrac
      a.z = a.rideFromZ + dz * vFrac
    } else {
      a.x = a.rideFromX + dx * k
      a.y = a.rideFromY + dy * k
      a.z = a.rideFromZ + dz * k
    }
    if (a.rideT <= 0) {
      if (a.activity === 7 || a.activity === 14) a.activity = 0
      a.z = a.rideEndNodeZ
      a.rideInset = 0
      a.rideWalking = false
      a.state = STATE_WALKING
      this.onArrive(a)
    }
  }

  private stepWalk(a: Agent): void {
    const g = this.graph
    const startX = a.x
    const startY = a.y
    const startFloorZ = floorZOf(a.z)
    let timeLeft = SIM_DT
    let guard = 0
    while (guard++ < 16 && timeLeft > 1e-6) {
      if (a.dead || a.awaitingPath || a.train >= 0) return
      if (a.path.length === 0 || a.pathIdx >= a.path.length) {
        if (a.walker && this.useSparseRouting()) {
          // Rolling segment ended while waiting on a pending field/coarse job: hold safely.
          a.vx = 0
          a.vy = 0
          return
        }
        if (a.server < 0) {
          a.state = STATE_ARRIVING
          this.startLeg(a)
        }
        return
      }
      if (!a.screening && this.chooseGate(a)) return
      if (a.gateChosen && !a.screening && this.tryJoinGateQueueTail(a)) return
      if (guard === 1 && !a.walker && !a.screening && !a.screened) this.avoidCrowdedWalk(a)
      if (a.path.length === 0 || a.pathIdx >= a.path.length) return
      const target = a.path[a.pathIdx]
      // Sparse rolling walker already spreads across legal floor tiles via live density + claims;
      // avoid conflicting pull from legacy lateral lane offsets (§2.4).
      let steering = a.walker || a.screening || a.screened ? target : walkingLaneNode(g, a.path, a.pathIdx, a.id)
      const walkFloorZ = floorZOf(a.z)
      if (steering !== target && (!clearWalkSegment(g, a.x, a.y, g.nodeX[steering], g.nodeY[steering], a.z) ||
        !rampMoveClear(g.rampWalls, a.x, a.y, g.nodeX[steering], g.nodeY[steering], walkFloorZ) ||
        !roadMoveClear(this.roads, a.x, a.y, g.nodeX[steering], g.nodeY[steering], walkFloorZ))) steering = target
      let tx = g.nodeX[steering]
      let ty = g.nodeY[steering]
      const tz = g.nodeZ[target]
      const previous = a.pathIdx > 0 ? a.path[a.pathIdx - 1] : target
      // Centre passengers walking into or out of a turnstile on the 0.70 m clear
      // channel (+0.15 m away from the stainless cabinet) so they pass straight
      // through the wing leaves without grazing the housing. If a served waiter
      // fanned out laterally beside a neighbouring gate, align with the approach
      // mouth first so it never cuts diagonally into an adjacent cabinet.
      let gateApproachRedirect = false
      if (steering === target) {
        const targetSrv = g.serverForNode.get(target)
        const prevSrv = g.serverForNode.get(previous)
        const enteringServedGate = targetSrv !== undefined && g.servers[targetSrv].kind === 'gate' && a.servedFor === targetSrv
        const passGateId = enteringServedGate
          ? targetSrv
          : prevSrv !== undefined && g.servers[prevSrv].kind === 'gate' && a.servedFor === prevSrv
            ? prevSrv
            : -1
        if (passGateId >= 0) {
          const geo = this.gateField.byServer.get(passGateId)
          if (geo && geo.rotAligned) {
            tx += geo.lx * geo.laneCenterU
            ty += geo.ly * geo.laneCenterU
            if (enteringServedGate) {
              const u = (a.x - tx) * geo.lx + (a.y - ty) * geo.ly
              const directClear = gateCabinetMoveClear(this.gateField, a.x, a.y, tx, ty, walkFloorZ)
              if (Math.abs(u) > 0.25 || !directClear) {
                const sideSign = gateWaitSideSign(g, geo, a.gateWaitNode, a.x, a.y, a.gateDir)
                const v = (a.x - geo.gx) * geo.fx + (a.y - geo.gy) * geo.fy
                if (v * sideSign < 0.72) {
                  // Step back outside the neighbouring gate's throat before sliding laterally.
                  const back = 0.95 * sideSign - v
                  tx = a.x + back * geo.fx
                  ty = a.y + back * geo.fy
                } else {
                  tx += sideSign * geo.fx * 0.90
                  ty += sideSign * geo.fy * 0.90
                }
                gateApproachRedirect = true
              }
            }
          }
        }
      }
      const floorCorridor = !gateApproachRedirect && !g.serverForNode.has(target) && !g.serverForNode.has(previous) &&
        g.nodeZone[target] === g.nodeZone[previous] && Number.isInteger(tz) && Math.abs(a.z - tz) < 0.01
      // Crowd displacement (or a station edit) can put a rail between a body and
      // its next waypoint. Rejoin the graph on the reachable side (§7.2 / §10.3).
      if ((floorCorridor && !clearWalkSegment(g, a.x, a.y, tx, ty, a.z)) ||
        !roadMoveClear(this.roads, a.x, a.y, tx, ty, walkFloorZ) ||
        !rampMoveClear(g.rampWalls, a.x, a.y, tx, ty, walkFloorZ) ||
        !rampMoveClear(g.glassWalls, a.x, a.y, tx, ty, walkFloorZ)) {
        if (a.walker && this.useSparseRouting()) {
          this.sparseRouter?.claims.release(a.id)
          a.path = EMPTY_PATH
          a.pathIdx = 0
          a.walker.itinerary = null
          a.walker.stepIdx = 0
          a.walker.segmentEndsAtGoal = false
          a.walker.segmentEndsAtService = false
          a.vx = 0
          a.vy = 0
          return
        }
        const path = this.recoverRampRoute(a, a.destNode)
        if (path) {
          a.path = path
          a.pathIdx = 0
          a.fromNode = path[0]
        }
        a.vx = 0
        a.vy = 0
        return
      }
      const dist = Math.hypot(tx - a.x, ty - a.y)

      // Density derate from the live neighbour count (§10.3). localDensity
      // counts within 2 m, so the area a single agent commands is pi*r^2.
      const n = this.localDensity(a)
      const m2PerPax = n > 0 ? 12.57 / (n + 1) : 12.57
      const screeningFactor = g.screeningDirections.has(previous) || g.screeningDirections.has(target) ? SCREENING_WALK_FACTOR : 1
      const speed = a.speed * densityDerate(m2PerPax) * screeningFactor
      const budget = speed * timeLeft

      if (gateApproachRedirect) {
        if (dist <= budget || dist < 0.02) {
          const moveX = tx - a.x
          const moveY = ty - a.y
          this.tryMove(a, tx, ty)
          if (Math.hypot(tx - a.x, ty - a.y) > 1e-6) return
          if (dist > 1e-4) {
            a.vx = (moveX / dist) * speed
            a.vy = (moveY / dist) * speed
          }
          if (speed > 1e-6) timeLeft = Math.max(0, timeLeft - dist / speed)
          else return
          continue
        }
        const inv = budget / dist
        this.tryMove(a, a.x + (tx - a.x) * inv, a.y + (ty - a.y) * inv)
        a.vx = ((tx - a.x) / Math.max(dist, 1e-6)) * speed
        a.vy = ((ty - a.y) / Math.max(dist, 1e-6)) * speed
        return
      }

      const srv = this.graph.serverForNode.get(target)
      const unservedGate = srv !== undefined && this.graph.servers[srv].kind === 'gate' && a.servedFor !== srv
      if (dist <= budget || dist < 0.02 || (unservedGate && dist < ARRIVE)) {
        // An unserved arrival joins the gate queue from outside the turnstile
        // footprint, so a waiting passenger is never snapped onto the node in the
        // middle of the lane. Once served (`a.servedFor === srv`), the passenger
        // walks straight into the lane centre and advances immediately.
        const moveX = tx - a.x
        const moveY = ty - a.y
        if (!unservedGate) {
          if (guard > 1 && (
            !rampMoveClear(g.rampWalls, startX, startY, tx, ty, startFloorZ) ||
            !rampMoveClear(g.glassWalls, startX, startY, tx, ty, startFloorZ) ||
            !roadMoveClear(this.roads, startX, startY, tx, ty, startFloorZ) ||
            !gateCabinetMoveClear(this.gateField, startX, startY, tx, ty, startFloorZ)
          )) return
          this.tryMove(a, tx, ty)
          if (Math.hypot(tx - a.x, ty - a.y) > 1e-6) return
          a.z = tz
          if (dist > 1e-4) {
            a.vx = (moveX / dist) * speed
            a.vy = (moveY / dist) * speed
          }
          if (speed > 1e-6) timeLeft = Math.max(0, timeLeft - dist / speed)
          else timeLeft = 0
        } else {
          a.vx = 0
          a.vy = 0
        }
        const stopped = this.onArrive(a)
        if (stopped || g.screeningDirections.has(target) || a.dead || a.awaitingPath || a.train >= 0 || a.server >= 0 || a.state !== STATE_WALKING) {
          if (unservedGate || (stopped && !(srv !== undefined && this.graph.servers[srv].kind === 'gate'))) {
            a.vx = 0
            a.vy = 0
          }
          return
        }
        continue
      }
      const inv = budget / dist
      const nx = a.x + (tx - a.x) * inv
      const ny = a.y + (ty - a.y) * inv
      if (guard > 1 && (
        !rampMoveClear(g.rampWalls, startX, startY, nx, ny, startFloorZ) ||
        !rampMoveClear(g.glassWalls, startX, startY, nx, ny, startFloorZ) ||
        !roadMoveClear(this.roads, startX, startY, nx, ny, startFloorZ) ||
        !gateCabinetMoveClear(this.gateField, startX, startY, nx, ny, startFloorZ)
      )) return
      this.tryMove(a, nx, ny)
      a.z += (tz - a.z) * inv
      a.vx = ((tx - a.x) / Math.max(dist, 1e-6)) * speed
      a.vy = ((ty - a.y) / Math.max(dist, 1e-6)) * speed
      return
    }
  }

  /**
   * When an already-committed walker approaches a turnstile that already has a
   * queue on its approach side, join smoothly at the back of that queue instead
   * of pushing past queued bodies to touch the turnstile nose and walking back.
   */
  private tryJoinGateQueueTail(a: Agent): boolean {
    const g = this.graph
    const path = a.path
    const startIdx = a.pathIdx
    const startZ = g.nodeZ[path[startIdx]]
    const maxScan = Math.min(path.length - 1, startIdx + 8)
    for (let i = startIdx; i <= maxScan; i++) {
      const n = path[i]
      if (Math.abs(g.nodeZ[n] - startZ) > 0.05) return false
      const srv = g.serverForNode.get(n)
      if (srv === undefined) continue
      const s = g.servers[srv]
      if (s.kind !== 'gate' || a.servedFor === srv) return false
      if (s.queue.length === 0 || i === 0) return false
      const geo = this.gateField.byServer.get(srv)
      if (!geo || Math.abs(a.z - geo.gz) > 0.1) return false
      const prev = path[i - 1]
      if (Math.abs(g.nodeZ[prev] - geo.gz) > 0.05) return false
      const sideSign = gateWaitSideSign(g, geo, prev, g.nodeX[prev], g.nodeY[prev], 0)
      const sideCount = sideSign > 0 ? geo.countPos : geo.countNeg
      const tailDepth = sideSign > 0 ? geo.tailDepthPos : geo.tailDepthNeg
      if (sideCount <= 0 || tailDepth <= 0) return false
      const dx = a.x - geo.gx
      const dy = a.y - geo.gy
      const depth = (dx * geo.fx + dy * geo.fy) * sideSign
      const lat = Math.abs(dx * geo.lx + dy * geo.ly - geo.laneCenterU)
      if (depth > 0.5 && depth <= tailDepth + 1.05 && lat <= 0.55 &&
          clearWalkSegment(g, a.x, a.y, g.nodeX[prev], g.nodeY[prev], a.z)) {
        a.pathIdx = i
        a.vx = 0
        a.vy = 0
        this.onArrive(a)
        return true
      }
      return false
    }
    return false
  }

  private avoidCrowdedWalk(a: Agent): void {
    if (this.tick < a.crowdCheckTick || this.crowdReplans >= CROWD_REPLAN_PER_TICK) return
    const g = this.graph
    let start = a.pathIdx
    let node = a.path[start]
    // Turn only at a reached waypoint, so a new route never pulls a body
    // backwards through a wall or a handrail to its old start node.
    if (Math.hypot(a.x - g.nodeX[node], a.y - g.nodeY[node], a.z - g.nodeZ[node]) > ARRIVE) {
      if (start === 0) return
      node = a.path[--start]
      if (Math.hypot(a.x - g.nodeX[node], a.y - g.nodeY[node], a.z - g.nodeZ[node]) > ARRIVE) return
    }
    a.crowdCheckTick = this.tick + Math.ceil(CROWD_RECHECK_S / SIM_DT)
    const end = crowdedWalkEnd(this.path, a.path, start)
    if (end <= start + 1) return
    this.crowdReplans++
    const route = spreadWalkRoute(this.path, a.path, start, end, a.needs)
    if (!route) return
    a.path = route
    a.pathIdx = 0
    a.fromNode = route[0]
  }

  private recoverRampRoute(a: Agent, destination: number): Int32Array | null {
    if (destination < 0 || this.rerouteReplans >= REROUTE_REPLAN_PER_TICK) return null
    const g = this.graph
    const cx = Math.floor(a.x), cy = Math.floor(a.y), cz = floorZOf(a.z)
    let from = -1, best = Infinity
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const node = g.nodeIndex.get(cellKey(cx + dx, cy + dy, cz))
      if (node === undefined) continue
      const distance = Math.hypot(g.nodeX[node] - a.x, g.nodeY[node] - a.y)
      if (distance >= best || !roadMoveClear(this.roads, a.x, a.y, g.nodeX[node], g.nodeY[node], cz) || !rampMoveClear(g.rampWalls, a.x, a.y, g.nodeX[node], g.nodeY[node], cz) || !rampMoveClear(g.glassWalls, a.x, a.y, g.nodeX[node], g.nodeY[node], cz)) continue
      best = distance
      from = node
    }
    if (from < 0) return null
    this.rerouteReplans++
    return this.findPassengerPath(a, from, destination)
  }

  /**
   * The fare line is a decision point, not a waypoint. A cached path commits a
   * whole wave to the gate nearest the escalator while the queues it should
   * balance are still empty, so that gate jams and the rest of the line idles.
   *
   * The moment an agent *approaches* a gate it re-plans the rest of the leg
   * against the live queues and the live crowd, because walking a few metres
   * along the concourse beats queueing behind everyone else (§7.2) — and a
   * decision left to the last metre is not a decision at all: by the time the
   * gate is the very next node, the passenger is standing in the crush it should
   * have walked around. `GATE_LOOKAHEAD` metres out is where the choice is still
   * free, and `GATE_REPLAN_PER_TICK` rations the synchronous searches that buys;
   * an agent the ration skips retries next tick (`gateChosen` stays false) —
   * at the gate's own cell too, where a wave arriving together used to choose
   * all at once — so the wave spreads over ticks instead of stalling one.
   *
   * The re-plan deliberately skips the cache — it has to see the queues as they
   * are — and happens once per crossing, which the escalators already pace.
   */
  private chooseGate(a: Agent): boolean {
    if (a.gateChosen || a.destNode < 0) return false
    const g = this.graph
    // How far the passenger still has to walk before it is standing at a gate.
    let lead = 0
    let px = a.x
    let py = a.y
    let gateAt = -1
    for (let i = a.pathIdx; i < a.path.length; i++) {
      const n = a.path[i]
      lead += Math.hypot(g.nodeX[n] - px, g.nodeY[n] - py)
      px = g.nodeX[n]
      py = g.nodeY[n]
      const srv = g.serverForNode.get(n)
      if (srv !== undefined && g.servers[srv].kind === 'gate') {
        gateAt = i
        break
      }
      if (lead > GATE_LOOKAHEAD) break
    }
    if (gateAt < 0) return false
    if (gateAt !== a.pathIdx && lead > GATE_LOOKAHEAD) return false
    // Rationed for agents standing at the gate too: a wave arriving together
    // used to skip this check via `atGate` and run one synchronous search per
    // agent in the same tick. A skipped agent retries next tick (`gateChosen`
    // stays false), so the wave spreads over ticks instead of stalling one.
    if (this.gateReplans >= GATE_REPLAN_PER_TICK) {
      // Keep walking toward the decision point, but never join a stale gate
      // queue before the budget gives this passenger a live route check.
      if (gateAt === a.pathIdx) { a.vx = 0; a.vy = 0; return true }
      return false
    }
    this.gateReplans++
    a.gateChosen = true
    this.gateTraffic.release(a)
    let from = this.nearestNode(a.x, a.y, a.z)
    // Collision pressure can put the body nearest the gate node itself. Starting
    // A* there would skip its arrival charge and make that lane look free.
    const nearServer = this.graph.serverForNode.get(from)
    if (gateAt > 0 && nearServer !== undefined && this.graph.servers[nearServer].kind === 'gate') {
      from = a.path[gateAt - 1]
    }
    if (from < 0 || a.destNode < 0 || from === a.destNode) return true
    if (this.useSparseRouting() && a.walker) {
      const router = this.sparseRouter!
      router.captureCostSnapshot(this.path.gateWait)
      const res = router.startCoarseSearch(from, a.destNode, a.needs, -1, 0, this.tick)
      let cand: CoarseItinerary | null = res.status === 'ready' ? (res.itinerary ?? null) : null
      if (res.status === 'pending' && res.jobId !== undefined) {
        const stepped = router.stepCoarseJobNow(res.jobId, 2000, 8000)
        if (stepped?.status === 'ready' && stepped.result) cand = stepped.result
        else if (stepped?.status === 'running') {
          a.walker.candidateCoarseId = res.jobId
          a.walker.candidateExcludedServer = -1
          a.walker.candidateOriginNode = from
          if (gateAt === a.pathIdx) { a.vx = 0; a.vy = 0; return true }
          return false
        }
      }
      if (cand) {
        this.adoptSparseServiceSwitch(a, a.walker, cand, from)
      }
      return false
    }
    const path = this.findPassengerPath(a, from, a.destNode)
    if (path && path.length > 0) {
      a.path = path
      a.pathIdx = 0
      if (path.length === 1) {
        this.onArrive(a)
        return true
      }
      a.state = STATE_WALKING
      this.gateTraffic.reserve(a)
      return false
    }
    return true
  }

  /**
   * Crowd count around an agent, read from the precomputed cell density. The
   * per-cell value is the number of bodies within ~2 m of the cell centre, so
   * this is O(1) instead of a scan of every body in a 6 m square — which is
   * what made a crush expensive.
   */
  private localDensity(a: Agent): number {
    const band = this.cGridW * this.cGridH
    const c = this.collisionCellIndex(a.x, a.y, a.z, band)
    return this.cellDensityStamp[c] === this.densStamp ? this.cellDensity[c] : 0
  }

  /**
   * Precompute the crowd count within 2 m of every collision cell's centre,
   * from the current grid. Only occupied cells are visited, and per-tick
   * stamping avoids clearing the full grid.
   */
  private computeCellDensity(): void {
    const W = this.cGridW
    const H = this.cGridH
    const band = W * H
    const dens = this.cellDensity
    const densStampArr = this.cellDensityStamp
    let dStamp = ++this.densStamp
    if (dStamp >= 0x7fffffff) {
      densStampArr.fill(0)
      dStamp = this.densStamp = 1
    }
    const head = this.cHead
    const headStamp = this.cHeadStamp
    const next = this.cNext
    const cStamp = this.cStamp
    const active = this.cActiveCells
    const activeCount = this.cActiveCount
    const live = this.pool.live
    const minX = this.cGridMinX
    const minY = this.cGridMinY
    for (let ai = 0; ai < activeCount; ai++) {
      const c = active[ai]
      const lz = Math.floor(c / band)
      const base = lz * band
      const rem = c - base
      const gy = Math.floor(rem / W)
      const gx = rem - gy * W
      const cx = minX + (gx + 0.5) * COLLISION_CELL
      const cy = minY + (gy + 0.5) * COLLISION_CELL
      let n = -1 // the agents in this cell count themselves out
      for (let oy = -2; oy <= 2; oy++) {
        const yy = gy + oy
        if (yy < 0 || yy >= H) continue
        const row = base + yy * W
        for (let ox = -2; ox <= 2; ox++) {
          const xx = gx + ox
          if (xx < 0 || xx >= W) continue
          const nc = row + xx
          if (headStamp[nc] !== cStamp) continue
          for (let k = head[nc]; k >= 0; k = next[k]) {
            const b = live[k]
            const dx = b.x - cx
            const dy = b.y - cy
            if (dx * dx + dy * dy < 4) n++
          }
        }
      }
      dens[c] = n
      densStampArr[c] = dStamp
    }
  }

  /**
   * Price the crowd into the graph, node by node (§7.3). Only cells touched by
   * a standing body's 5×5 neighborhood and nodes touched on the previous tick
   * are updated, producing exact congestion values without scanning all nodes.
   */
  private priceCongestion(): void {
    const W = this.cGridW
    const H = this.cGridH
    const band = W * H
    const near = this.crowdNear
    const nearStampArr = this.crowdNearStamp
    let nStamp = ++this.nearStamp
    if (nStamp >= 0x7fffffff) {
      nearStampArr.fill(0)
      nStamp = this.nearStamp = 1
    }
    const out = this.path.congestion
    const priced = this.pricedNodes
    for (let i = 0; i < this.pricedNodesCount; i++) out[priced[i]] = 0
    this.pricedNodesCount = 0

    const live = this.pool.live
    const maxTouched = live.length * 25
    if (this.touchedNearCells.length < maxTouched) {
      this.touchedNearCells = new Int32Array(Math.max(maxTouched, this.touchedNearCells.length * 2))
    }
    const touched = this.touchedNearCells
    let touchedCount = 0
    const minX = this.cGridMinX
    const minY = this.cGridMinY
    for (let i = 0; i < live.length; i++) {
      const a = live[i]
      // A rider is in a car, not on the floor: the platform beside a berthed
      // train must not be priced as a crush because the train is full.
      if (a.dead || a.train >= 0) continue
      const gx = Math.floor((a.x - minX) / COLLISION_CELL)
      const gy = Math.floor((a.y - minY) / COLLISION_CELL)
      const base = this.levelBucket(a.z) * band
      for (let oy = -2; oy <= 2; oy++) {
        const yy = gy + oy
        if (yy < 0 || yy >= H) continue
        const row = base + yy * W
        for (let ox = -2; ox <= 2; ox++) {
          const xx = gx + ox
          if (xx < 0 || xx >= W) continue
          const nc = row + xx
          if (nearStampArr[nc] !== nStamp) {
            nearStampArr[nc] = nStamp
            near[nc] = 1
            touched[touchedCount++] = nc
          } else {
            near[nc]++
          }
        }
      }
    }
    const starts = this.cellNodesStart
    const nodes = this.cellNodes
    let pCount = 0
    for (let t = 0; t < touchedCount; t++) {
      const c = touched[t]
      const start = starts[c]
      const end = starts[c + 1]
      if (start === end) continue
      const bodies = near[c]
      const price = (bodies > CONGESTION_CAP ? CONGESTION_CAP : bodies) * CONGESTION_S
      for (let k = start; k < end; k++) {
        const node = nodes[k]
        out[node] = price
        priced[pCount++] = node
      }
    }
    this.pricedNodesCount = pCount
  }

  private levelBucket(z: number): number {
    const span = Math.max(4, NEIGHBOUR_CELL * 2)
    let lz = Math.floor((z - this.gridMinZ) / span)
    if (lz < 0) lz = 0
    else if (lz >= this.gridL) lz = this.gridL - 1
    return lz
  }

  /**
   * Rebuild the fine collision grid from the current positions using stamped
   * per-cell linked lists. Preserves ascending agent index traversal order
   * while avoiding full-grid clears and prefix sums.
   */
  private buildCollisionGrid(live: readonly Agent[]): void {
    const n = live.length
    if (this.cNext.length < n) this.cNext = new Int32Array(Math.max(n, this.cNext.length * 2))
    if (this.cActiveCells.length < n) this.cActiveCells = new Int32Array(Math.max(n, this.cActiveCells.length * 2))
    const head = this.cHead
    const tail = this.cTail
    const headStamp = this.cHeadStamp
    const next = this.cNext
    const active = this.cActiveCells
    let stamp = ++this.cStamp
    if (stamp >= 0x7fffffff) {
      headStamp.fill(0)
      stamp = this.cStamp = 1
    }
    const band = this.cGridW * this.cGridH
    let activeCount = 0
    for (let i = 0; i < n; i++) {
      const a = live[i]
      if (a.train >= 0) continue
      const c = this.collisionCellIndex(a.x, a.y, a.z, band)
      next[i] = -1
      if (headStamp[c] !== stamp) {
        headStamp[c] = stamp
        head[c] = i
        tail[c] = i
        active[activeCount++] = c
      } else {
        next[tail[c]] = i
        tail[c] = i
      }
    }
    this.cActiveCount = activeCount
  }

  private collisionCellIndex(x: number, y: number, z: number, band: number): number {
    let gx = Math.floor((x - this.cGridMinX) / COLLISION_CELL)
    let gy = Math.floor((y - this.cGridMinY) / COLLISION_CELL)
    const W = this.cGridW
    const H = this.cGridH
    if (gx < 0) gx = 0
    else if (gx >= W) gx = W - 1
    if (gy < 0) gy = 0
    else if (gy >= H) gy = H - 1
    return this.levelBucket(z) * band + gy * W + gx
  }

  /* --------------------------------------------------------- path & legs */

  private screeningApproachAllowed = (node: number): boolean => {
    const server = this.graph.serverForNode.get(node)
    return !this.graph.screeningDirections.has(node) && (server === undefined || this.graph.servers[server].kind !== 'gate')
  }

  private screeningExitAllowed = (node: number): boolean => !this.graph.screeningDirections.has(node)

  private findPassengerPath(a: Agent, from: number, to: number): Int32Array | null {
    if (from < 0 || to < 0) return null
    const screening = a.screening
    if (screening?.phase === 'approach')
      return this.path.astar(from, to, a.needs, false, this.screeningApproachAllowed)
    if (screening?.phase === 'cross')
      return this.path.astar(from, to, a.needs, false, node => node === screening.entry || node === screening.node || node === screening.exit)
    if (a.screened && this.graph.screeningDirections.size)
      return this.path.astar(from, to, a.needs, false, this.screeningExitAllowed)
    return this.path.search(from, to, a.needs)
  }

  private startScreening(a: Agent): void {
    const g = this.graph
    const from = this.nearestNode(a.x, a.y, a.z)
    const key = `${from}:${a.needs.stepFree}:${a.needs.luggage}:${a.trip.dest}`
    let choices = this.screeningRoutes.get(key)
    if (!choices) {
      choices = []
      const doors = a.trip.dest.startsWith('line:') ? this.boardDoorsByLine.get(a.trip.dest.slice(5)) ?? [] : []
      const exitGoal = g.exits.find(exit => 'exit:' + exit.id === a.trip.dest)
      const goals = doors.length ? doors.map(id => g.servers[id].node) : exitGoal ? [exitGoal.node] : g.exits.map(exit => exit.node)
      if (from >= 0) for (const [node, [fx, fy]] of g.screeningDirections) {
        const z = floorZOf(g.nodeZ[node])
        const x = Math.floor(g.nodeX[node]), y = Math.floor(g.nodeY[node])
        const entry = g.nodeIndex.get(cellKey(x - fx, y - fy, z))
        const exit = g.nodeIndex.get(cellKey(x + fx, y + fy, z))
        if (entry === undefined || exit === undefined || !this.screeningApproachAllowed(entry) || !this.screeningExitAllowed(exit) ||
          this.findEdge(entry, node) < 0 || this.findEdge(node, exit) < 0) continue
        const path = this.path.astar(from, entry, a.needs, false, this.screeningApproachAllowed)
        if (!path) continue
        let onwardCost = 0
        if (goals.length) {
          const ex = g.nodeX[exit], ey = g.nodeY[exit], ez = g.nodeZ[exit]
          const ordered = goals.length > 1
            ? [...goals].sort((ga, gb) =>
              (Math.abs(g.nodeX[ga] - ex) + Math.abs(g.nodeY[ga] - ey) + Math.abs(g.nodeZ[ga] - ez) * 4) -
              (Math.abs(g.nodeX[gb] - ex) + Math.abs(g.nodeY[gb] - ey) + Math.abs(g.nodeZ[gb] - ez) * 4) || ga - gb)
            : goals
          let onward: Int32Array | null = null
          for (const goal of ordered) {
            onward = this.path.astar(exit, goal, a.needs, false, this.screeningExitAllowed)
            if (onward) break
          }
          if (!onward) continue
          for (let i = 1; i < onward.length; i++) {
            const edge = this.findEdge(onward[i - 1], onward[i])
            if (edge >= 0) onwardCost += g.adjCost[edge]
          }
        }
        let cost = onwardCost
        for (let i = 1; i < path.length; i++) {
          const edge = this.findEdge(path[i - 1], path[i])
          if (edge >= 0) cost += g.adjCost[edge]
        }
        choices.push({ node, entry, exit, path, cost })
      }
      if (this.screeningRoutes.size >= 128) this.screeningRoutes.clear()
      this.screeningRoutes.set(key, choices)
    }
    let best: typeof choices[number] | undefined
    let bestCost = Infinity
    for (const choice of choices) {
      const workload = this.screeningLanes.get(choice.node)?.committed.size ?? 0
      const cost = choice.cost + workload * 4
      if (cost < bestCost) { best = choice; bestCost = cost }
    }
    if (!best) {
      a.dead = true
      this.metrics.stuck++
      return
    }
    let lane = this.screeningLanes.get(best.node)
    if (!lane) {
      lane = { committed: new Set(), queue: [] }
      this.screeningLanes.set(best.node, lane)
    }
    lane.committed.add(a.id)
    this.sparseRouter?.claims.release(a.id)
    a.walker = null
    a.screening = { node: best.node, entry: best.entry, exit: best.exit, phase: 'approach' }
    a.fromNode = from
    a.destNode = best.entry
    a.path = best.path
    a.pathIdx = 0
    a.awaitingPath = false
    a.state = STATE_WALKING
  }

  private stepScreeningQueue(a: Agent): void {
    const screening = a.screening!
    const lane = this.screeningLanes.get(screening.node)!
    const rank = lane.queue.indexOf(a.id)
    if (rank === 0 && lane.crossing === undefined) {
      lane.queue.shift()
      lane.crossing = a.id
      screening.phase = 'cross'
      a.path = Int32Array.of(screening.entry, screening.node, screening.exit)
      a.pathIdx = 0
      a.destNode = screening.exit
      a.state = STATE_WALKING
      return
    }
    const g = this.graph
    const entry = screening.entry, node = screening.node
    const distance = Math.max(0, rank) * 0.65
    const tx = g.nodeX[entry] + (g.nodeX[entry] - g.nodeX[node]) * distance
    const ty = g.nodeY[entry] + (g.nodeY[entry] - g.nodeY[node]) * distance
    const dx = tx - a.x, dy = ty - a.y
    const length = Math.hypot(dx, dy)
    const progress = length > 0 ? Math.min(1, a.speed * SIM_DT / length) : 0
    a.vx = 0
    a.vy = 0
    const nx = a.x + dx * progress, ny = a.y + dy * progress
    if (progress > 0 && clearWalkSegment(g, a.x, a.y, nx, ny, a.z)) this.tryMove(a, nx, ny)
  }

  private startLeg(a: Agent): void {
    if (!a.screened && a.trip.origin.startsWith('exit:') && this.screeningRequired) {
      this.startScreening(a)
      return
    }
    if (a.legs.length === 0) {
      // Build the leg list: stops, then the destination.
      a.legs = []
      for (const s of a.trip.stops) a.legs.push({ node: -1, kind: 'stop', ref: s })
      const destKind = a.trip.dest.startsWith('line:') ? 'line' : 'exit'
      a.legs.push({ node: -1, kind: destKind, ref: a.trip.dest })
      a.legIdx = 0
    }
    const leg = a.legs[a.legIdx]
    if (!leg) {
      a.dead = true
      return
    }
    this.ensureLegNode(a, leg)
    a.fromNode = this.nearestNode(a.x, a.y, a.z)
    a.destNode = leg.node
    a.gateChosen = false
    if (a.fromNode < 0 || leg.node < 0) {
      // Unreachable or off-graph: give up on the trip.
      this.advanceLeg(a)
      return
    }
    if (a.fromNode === leg.node) {
      // Already standing on the destination (e.g. an agent spawned at its own
      // door): the leg is complete without a search.
      a.path = EMPTY_PATH
      a.pathIdx = 0
      a.awaitingPath = false
      a.walker = null
      this.onLegEnd(a)
      return
    }
    if (a.screened && this.graph.screeningDirections.size) {
      const path = this.findPassengerPath(a, a.fromNode, leg.node)
      if (!path) {
        if (leg.kind === 'stop') this.advanceLeg(a)
        else { a.dead = true; this.metrics.stuck++ }
        return
      }
      a.path = path
      a.pathIdx = 0
      a.awaitingPath = false
      a.state = STATE_WALKING
      return
    }
    a.state = STATE_ARRIVING
    a.awaitingPath = true
    if (this.useSparseRouting()) {
      const router = this.sparseRouter!
      this.sparseRouter!.claims.release(a.id)
      if (!router.topology.canReach(a.fromNode, leg.node, a.needs.stepFree)) {
        // Statically proven unreachable: skip optional stop legs or mark the trip stuck immediately.
        a.awaitingPath = false
        a.walker = null
        if (leg.kind === 'stop') this.advanceLeg(a)
        else { a.dead = true; this.metrics.stuck++ }
        return
      }
      const walker = router.createWalker(leg.node, a.walker?.legGen ?? 0)
      a.walker = walker
      a.path = EMPTY_PATH
      a.pathIdx = 0
      // Adopt immediately when the active snapshot already cached this route; otherwise defer
      // job creation to the next tick's `routeTick` so the entire arrival wave shares one fresh
      // cost snapshot and its suffix caches instead of running under a stale prior-tick snapshot.
      const cached = router.tryCachedCoarseSearch(a.fromNode, leg.node, a.needs, -1)
      if (cached) {
        walker.itinerary = cached
        walker.stepIdx = 0
        const outcome = router.refillWalker(a, walker, this.tick, a.fromNode, 1)
        if (outcome === 'ok' && a.path.length > a.pathIdx) {
          a.awaitingPath = false
          a.state = STATE_WALKING
        }
      }
      return
    }
    const path = this.path.request(a.id, a.fromNode, leg.node, a.needs)
    if (path) {
      a.path = path
      a.pathIdx = 0
      a.awaitingPath = false
      a.state = STATE_WALKING
      if (a.path.length === 1) this.onArrive(a)
    }
  }

  private ensureLegNode(a: Agent, leg: { node: number; kind: 'stop' | 'exit' | 'line'; ref: string }): void {
    if (leg.node >= 0) return
    const g = this.graph
    if (leg.kind === 'exit') {
      const id = leg.ref.startsWith('exit:') ? leg.ref.slice(5) : ''
      const e = g.exits.find((x) => x.id === id)
      leg.node = e ? e.node : g.nodeCount > 0 ? 0 : -1
    } else if (leg.kind === 'stop') {
      const id = leg.ref.startsWith('stop:') ? leg.ref.slice(5) : ''
      const s = g.stops.find((x) => x.id === id)
      leg.node = s ? s.node : -1
    } else {
      const lineId = leg.ref.startsWith('line:') ? leg.ref.slice(5) : ''
      const doors = this.boardDoorsByLine.get(lineId) ?? []
      if (doors.length === 0) {
        leg.kind = 'exit'
        leg.ref = 'exit:' + this.pickExitId()
        const e = g.exits.find((x) => x.id === leg.ref.slice(5))
        leg.node = e ? e.node : -1
        return
      }
      let best = -1
      let bestScore = Infinity
      let bestReachable = -1
      let bestReachableScore = Infinity
      const from = this.nearestNode(a.x, a.y, a.z)
      const sparseTopo = this.useSparseRouting() && !a.screened ? this.sparseRouter!.topology : null
      for (const d of doors) {
        const s = g.servers[d]
        const dist = from >= 0 ? Math.hypot(g.nodeX[from] - g.nodeX[s.node], g.nodeY[from] - g.nodeY[s.node]) : 0
        // Include walkers already committed to a door: otherwise a whole wave
        // chooses the nearest door while every queue still looks empty (§5.9).
        const score = PLATFORM_DOOR_WALK_WEIGHT * dist + PLATFORM_DOOR_COMMIT_WEIGHT * this.doorLoads[d]
        const canReach = from >= 0 && (a.screened
          ? this.findPassengerPath(a, from, s.node) !== null
          : sparseTopo?.canReach(from, s.node, a.needs.stepFree))
        if (canReach) {
          if (score < bestReachableScore || (score === bestReachableScore && d < bestReachable)) {
            bestReachableScore = score
            bestReachable = d
          }
        }
        if (score < bestScore || (score === bestScore && d < best)) {
          bestScore = score
          best = d
        }
      }
      if (bestReachable >= 0) best = bestReachable
      if (best < 0) {
        leg.node = -1
        return
      }
      a.door = best
      this.doorLoads[best]++
      leg.node = g.servers[best].node
      a.servedFor = -1
    }
  }

  private advanceLeg(a: Agent): void {
    this.sparseRouter?.claims.release(a.id)
    a.walker = null
    a.legIdx++
    a.path = EMPTY_PATH
    a.pathIdx = 0
    a.server = -1
    a.awaitingPath = false
    // If this is a new leg, the source is wherever we are now.
    this.startLeg(a)
  }

  private resumeLeg(a: Agent): void {
    if (a.activeStop) {
      const stop = this.graph.stops.find(s => s.id === a.activeStop)
      if (stop?.server !== undefined) this.graph.servers[stop.server].activeCustomer = undefined
    }
    this.sparseRouter?.claims.release(a.id)
    a.walker = null
    a.activeStop = ''; a.activity = 0
    a.legIdx++
    a.path = EMPTY_PATH
    a.pathIdx = 0
    a.server = -1
    a.awaitingPath = false
    a.state = STATE_ARRIVING
    this.startLeg(a)
  }

  private onArrive(a: Agent): boolean {
    const g = this.graph
    const cur = a.path[a.pathIdx]
    if (cur === undefined) return true
    const screening = a.screening
    if (screening?.phase === 'approach' && cur === screening.entry) {
      screening.phase = 'queue'
      this.screeningLanes.get(screening.node)!.queue.push(a.id)
      a.state = STATE_QUEUING
      return true
    }
    if (screening?.phase === 'cross' && cur === screening.exit) {
      const lane = this.screeningLanes.get(screening.node)!
      lane.crossing = undefined
      lane.committed.delete(a.id)
      a.screening = undefined
      a.screened = true
      this.startLeg(a)
      return true
    }
    const gate = g.serverForNode.get(cur)
    if (gate !== undefined && a.servedFor !== gate && g.servers[gate].kind === 'gate') {
      a.servedFor = gate
      // Which way this walker crosses the fare line: from the zone it left to
      // the zone it is heading into, read off the path around the gate node.
      const prev = a.pathIdx > 0 ? a.path[a.pathIdx - 1] : -1
      const next = a.pathIdx + 1 < a.path.length ? a.path[a.pathIdx + 1] : -1
      const srv = g.servers[gate]
      if (srv.gateMode && srv.gateMode !== 'both') {
        // One-way gate: the walk graph restricts travel to the gate's physical
        // allowed direction, so any arriving walker is served regardless of floor zones.
        a.gateDir = srv.gateMode === 'in' ? 1 : -1
      } else {
        const zoneCross = crossingDir(
          ZONES[prev >= 0 ? g.nodeZone[prev] : g.nodeZone[cur]],
          ZONES[next >= 0 ? g.nodeZone[next] : g.nodeZone[cur]],
        )
        if (zoneCross !== 0) {
          a.gateDir = zoneCross
        } else {
          const fromN = prev >= 0 ? prev : cur
          const toN = next >= 0 ? next : cur
          a.gateDir = gateTravelDir(srv.gateRot, Math.round(g.nodeX[toN] - g.nodeX[fromN]), Math.round(g.nodeY[toN] - g.nodeY[fromN]))
        }
      }
      // Wait outside the gate on the physical side the passenger approached from.
      // Prefer the path's own predecessor cell when it is an adjacent non-server
      // floor node so a last-tick lateral collision shove cannot pick a neighbouring
      // turnstile cell instead of the true approach side.
      const prevAdj = prev >= 0 && Math.abs(g.nodeZ[prev] - g.nodeZ[cur]) < 0.01 &&
        Math.hypot(g.nodeX[prev] - g.nodeX[cur], g.nodeY[prev] - g.nodeY[cur]) < 1.1 &&
        !g.serverForNode.has(prev)
      a.gateWaitNode = prevAdj ? prev : this.waitSideNode(a, cur)
      this.joinServer(a, gate)
      return true
    }
    a.pathIdx++
    if (a.pathIdx >= a.path.length) {
      if (a.walker && this.useSparseRouting()) {
        a.walker.segmentEndsAtService = false
        if (cur === a.destNode || a.walker.segmentEndsAtGoal) {
          this.sparseRouter!.claims.release(a.id)
          this.onLegEnd(a)
          return true
        }
        // Rolling segment ended before final goal (e.g. after a ride/gate or waiting on a field).
        // Hold safely at `cur` and immediately try a warm refill so steady walking never pauses.
        a.path = EMPTY_PATH
        a.pathIdx = 0
        a.state = STATE_WALKING
        const router = this.sparseRouter!
        if (a.walker.itinerary) {
          const outcome = router.refillWalker(a, a.walker, this.tick, cur, 0)
          if (outcome === 'repair') {
            a.walker.itinerary = null
            a.walker.stepIdx = 0
          }
        }
        return false
      }
      this.onLegEnd(a)
      return true
    }
    if (a.walker && this.useSparseRouting()) {
      this.sparseRouter!.refreshWalkerClaims(a, this.tick)
    }
    const next = a.path[a.pathIdx]
    const e = this.findEdge(cur, next)
    if (e >= 0) {
      const kind = g.adjKind[e]
      const server = g.adjServer[e]
      if ((kind === EDGE_KIND.escalator || kind === EDGE_KIND.walkway || kind === EDGE_KIND.stair || kind === EDGE_KIND.lift) && server >= 0) {
        if (kind === EDGE_KIND.lift) {
          // Remember where this passenger boards and where the car should drop
          // them; a lift's car delivers each rider to its own floor.
          a.liftBoard = cur
          a.liftDest = next
          const car = g.servers[server].lift
          // The stop node is the landing tile in front of a door (0.5 m outside the
          // door face along outward `(ox, oy)`). Stand the queue slightly outward
          // from the threshold (0.65 m outside the door, inside the landing cell)
          // so bodies never press into the closed door glass and visibly walk in.
          const [fx, fy] = liftDoorDir(car?.rot ?? 0)
          const front = liftLandingSide(car ?? { x: 0, y: 0 }, g.nodeX[cur], g.nodeY[cur]) === 1
          const ox = front ? fx : -fx
          const oy = front ? fy : -fy
          a.liftWaitX = g.nodeX[cur] + ox * 0.15
          a.liftWaitY = g.nodeY[cur] + oy * 0.15
        }
        this.joinServer(a, server)
        return true
      }
    }
    a.state = STATE_WALKING
    return false
  }

  private onLegEnd(a: Agent): void {
    this.sparseRouter?.claims.release(a.id)
    a.walker = null
    const leg = a.legs[a.legIdx]
    if (!leg) {
      a.dead = true
      return
    }
    if (leg.kind === 'exit') {
      a.dead = true
      this.metrics.exited++
      return
    }
    if (leg.kind === 'line') {
      if (a.door >= 0) {
        this.joinServer(a, a.door)
      } else {
        a.dead = true
      }
      return
    }
    // A stop: queue at a service point, or just dwell.
    const g = this.graph
    const stop = g.stops.find(s => 'stop:'+s.id === leg.ref)
    if (!stop) { this.advanceLeg(a); return }
    const srv = stop?.server ?? g.serverForNode.get(leg.node)
    if (srv !== undefined && g.servers[srv].kind === 'stop') {
      a.servedFor = srv
      this.joinServer(a, srv)
    } else {
      a.state = STATE_BROWSING
      a.timer = this.rng.range(45, 180)
    }
  }

  private processRepaths(): void {
    const done = this.path.process()
    for (const req of done) {
      const a = this.pool.all().get(req.agentId)
      if (!a || a.dead || !a.awaitingPath) continue
      if (a.destNode !== req.to || a.fromNode !== req.from) continue
      const path = this.path.cache.get(`${req.from}|${req.to}|${req.needs.stepFree ? 'S' : req.needs.luggage ? 'L' : 'N'}`)
      if (path) {
        a.path = path
        a.pathIdx = 0
        a.awaitingPath = false
        if (path.length === 1) this.onArrive(a)
        else a.state = STATE_WALKING
      } else {
        // No route exists: the agent cannot complete this trip.
        a.awaitingPath = false
        if (a.legs[a.legIdx]?.kind === 'stop') this.advanceLeg(a)
        else { a.dead = true; this.metrics.stuck++ }
      }
    }
  }

  private findEdge(from: number, to: number): number {
    const g = this.graph
    for (let e = g.adjStart[from]; e < g.adjStart[from + 1]; e++) {
      if (g.adjTo[e] === to) return e
    }
    return -1
  }

  /**
   * The walking route still ahead of one agent, as [x, y, z] waypoints, for the
   * 选择 tool's floor line: where the passenger stands now, the remaining nodes of
   * the leg it is walking, then every later leg it will **walk**.
   *
   * The chain stops at a train. Everything past a ride is another station's floor
   * — or the same station reached through a tunnel — and a line drawn straight
   * across the map would be a lie about a journey the floor cannot carry. So the
   * preview shows the walk, and ends where the passenger boards.
   *
   * Returns null when the agent is not in the world (it has left the station),
   * which is how the worker knows to drop the preview rather than draw an empty
   * one. Reading a route changes nothing: no agent field, no queue, no RNG, and
   * the A* searches it runs do not touch the shared path cache.
   */
  routeOf(agentId: number): Float32Array | null {
    const a = this.pool.all().get(agentId)
    if (!a || a.dead) return null
    const g = this.graph
    const head: number[] = [a.x, a.y, a.z]
    if (a.pathIdx < a.path.length) {
      for (let i = a.pathIdx; i < a.path.length; i++) {
        const n = a.path[i]
        head.push(g.nodeX[n], g.nodeY[n], g.nodeZ[n])
      }
      if (a.walker && this.sparseRouter && !a.walker.segmentEndsAtGoal) {
        this.sparseRouter.previewContinuation(a, a.walker, this.path, head)
      }
    } else if ((a.awaitingPath || a.walker) && a.destNode >= 0) {
      // A leg the sim has not handed a path for yet — the per-tick A* budget, which
      // a wave can spend over several ticks. The preview runs the same search itself
      // so the line does not blink off at the start of every leg; a read-only search,
      // neither cached nor queued nor counted against the budget.
      const from = this.nearestNode(a.x, a.y, a.z)
      const path = from >= 0 && from !== a.destNode ? this.findPassengerPath(a, from, a.destNode) : null
      if (path) {
        for (let i = path[0] === from ? 1 : 0; i < path.length; i++) {
          const n = path[i]
          head.push(g.nodeX[n], g.nodeY[n], g.nodeZ[n])
        }
      }
    }
    const tail = this.routeTail(a)
    const out = new Float32Array(head.length + tail.length)
    out.set(head, 0)
    out.set(tail, head.length)
    return out
  }

  /**
   * The walk legs after the one being walked, chained node to node. Every later
   * leg starts where the one before it ended, so the pieces join as one line; a
   * leg with no route to it ends the preview rather than jumping the gap.
   */
  private routeTail(a: Agent): Float32Array {
    if (this.routeTailGraph !== this.graph) {
      this.routeTails.clear()
      this.routeTailGraph = this.graph
    }
    const key = `${a.id}|${a.legIdx}`
    const hit = this.routeTails.get(key)
    if (hit) return hit
    // The memo is a per-leg saving for the one passenger being watched, not a
    // cache of the station: past this many legs it is dropped whole, because the
    // oldest entries belong to passengers who have long since left the world.
    if (this.routeTails.size >= ROUTE_TAIL_MEMO_MAX) this.routeTails.clear()
    const g = this.graph
    const out: number[] = []
    // The leg being walked ends at `destNode` — the last node of its path, or the
    // node it is standing on when that path is already spent at a queue.
    let from = a.destNode >= 0 ? a.destNode : this.nearestNode(a.x, a.y, a.z)
    for (let li = a.legIdx + 1; from >= 0 && li < a.legs.length; li++) {
      const leg = a.legs[li]
      if (leg.kind === 'line') break
      const node = this.legEndNode(leg)
      if (node < 0) break
      if (node !== from) {
        const path = this.findPassengerPath(a, from, node)
        if (!path || path.length === 0) break
        // A* answers start → goal, and the start is where the previous leg ended —
        // already the line's last waypoint, so it is not written twice.
        for (let i = path[0] === from ? 1 : 0; i < path.length; i++) {
          const n = path[i]
          out.push(g.nodeX[n], g.nodeY[n], g.nodeZ[n])
        }
      }
      from = node
    }
    const tail = Float32Array.from(out)
    this.routeTails.set(key, tail)
    return tail
  }

  /**
   * Where a leg the agent has not reached yet ends, read off the graph without
   * committing anything. `ensureLegNode` is the walking agent's own business — it
   * picks a platform door from the live queue lengths and writes the choice onto
   * the agent — so the preview resolves the leg kinds by lookup alone.
   */
  private legEndNode(leg: { node: number; kind: 'stop' | 'exit' | 'line'; ref: string }): number {
    if (leg.node >= 0) return leg.node
    const g = this.graph
    if (leg.kind === 'exit') {
      const id = leg.ref.startsWith('exit:') ? leg.ref.slice(5) : ''
      return g.exits.find((x) => x.id === id)?.node ?? -1
    }
    if (leg.kind === 'stop') {
      const id = leg.ref.startsWith('stop:') ? leg.ref.slice(5) : ''
      return g.stops.find((x) => x.id === id)?.node ?? -1
    }
    return -1
  }

  nearestNode(x: number, y: number, z: number): number {
    const g = this.graph
    const cx = Math.round(x - 0.5)
    const cy = Math.round(y - 0.5)
    const halfZ = floorZOf(z)
    const intZ = Math.round(z - 1)
    const zs = halfZ !== intZ ? [halfZ, intZ] : [intZ]
    for (const cz of zs) {
      for (let r = 0; r <= 2; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
            const n = g.nodeIndex.get(cellKey(cx + dx, cy + dy, cz))
            if (n !== undefined) return n
          }
        }
      }
    }
    return -1
  }

  /* ------------------------------------------------------------- metrics */

  private computeMetrics(period: 'peak' | 'offpeak' | 'late'): void {
    const g = this.graph
    this.nodePop.fill(0)
    // Everybody standing in the station, over the station's own floor area
    // (§7.3). One pass, two jobs: `nodePop` feeds the per-node density overlay,
    // and `standing` is the numerator of the status bar's crowd level. Bodies on
    // the street plane are left out of the numerator because they are already
    // out of `stationArea`, and a rider is aboard a consist rather than standing
    // on the floor under its car.
    let standing = 0
    for (const a of this.pool.live) {
      if (a.train >= 0) continue
      // A queued body stands in its lane but is logically at the server, so
      // count it there — and skip the ring search, which is what makes a lane
      // that reaches past the station expensive.
      const n = a.server >= 0 ? g.servers[a.server].node : this.nearestNode(a.x, a.y, a.z)
      if (n < 0) continue
      this.nodePop[n]++
      if (ZONES[g.nodeZone[n]] !== 'outside') standing++
    }
    let gateQ = 0
    let escQ = 0
    let liftQ = 0
    let doorQ = 0
    for (const s of g.servers) {
      if (s.kind === 'gate') gateQ += s.queue.length
      else if (s.kind === 'escalator' || s.kind === 'walkway' || s.kind === 'stair') escQ += s.queue.length
      else if (s.kind === 'lift') liftQ += s.queue.length
      else if (s.kind === 'door') doorQ += s.queue.length
    }
    this.metrics.tick = this.tick
    this.metrics.simTime = this.simTime
    this.metrics.population = this.pool.count
    // An empty station, or one with no floor to stand on, is free flow rather
    // than a crush: guard the ratio rather than letting 0/0 fall through `losOf`.
    this.metrics.crowdLos = standing > 0 && g.stationArea > 0 ? losOf(g.stationArea / standing) : 'A'
    this.metrics.gateQueue = gateQ
    this.metrics.escalatorQueue = escQ
    this.metrics.liftQueue = liftQ
    this.metrics.doorQueue = doorQ
    this.metrics.period = period
    this.metrics.trainsLate = this.trains.length
  }

  /** Aggregate throughput counters for the HUD and charts. */
  get totals(): { boarded: number; alighted: number; exited: number; leftBehind: number } {
    return {
      boarded: this.metrics.boarded,
      alighted: this.metrics.alighted,
      exited: this.metrics.exited,
      leftBehind: this.metrics.leftBehind,
    }
  }
}

const EMPTY_PATH = new Int32Array(0)

/**
 * Where a rider stands inside the cabin, by boarding order. The cabin is just
 * under a metre across, so riders line up in three loose columns rather than
 * piling on the centre; the offset is small but keeps them from occupying the
 * exact same point, which the renderer would draw as one body.
 */
function liftSlotOffset(slot: number, size: 2 | 3 = 2): [number, number] {
  const k = size / 2
  if (slot === 0) return [.245 * k, 0]
  const cols = [-0.45, 0, 0.45]
  const row = Math.floor(slot / cols.length) % 4
  const col = cols[slot % cols.length] * k
  const rowY = (-0.45 + row * 0.3) * k
  return [col, rowY]
}

function performanceNowMs(): number {
  // Works in both the browser and Node without importing either.
  const p = (globalThis as { performance?: { now(): number } }).performance
  return p ? p.now() : Date.now()
}

export { STATE_ARRIVING, STATE_WALKING, STATE_QUEUING, STATE_BUYING, STATE_BROWSING, STATE_WAITING, STATE_RIDING, STATE_LEAVING, STOCK, LANE_SLOT, WALK_SPEED }
