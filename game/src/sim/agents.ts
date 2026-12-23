// The agent pool. Agents are objects (not struct-of-arrays) because at the
// 3,000-agent target the object form is negligible, and removal with stable ids
// is what keeps queue membership and determinism simple. The numeric state
// arrays and the tick loop still avoid per-tick allocation.

import { PATIENCE_MAX, PATIENCE_MIN } from './constants.ts'
import type { Rng } from './rng.ts'
import type { SparseWalkerState } from './sparseRouter.ts'
import { AgentState, type GateDir, type Trip } from './types.ts'
import { passengerWalkSpeed } from './walking.ts'

export interface Needs {
  stepFree: boolean
  luggage: boolean
}

export interface Agent {
  id: number
  seed: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  state: number
  /** Free-flow speed, m/s. */
  speed: number
  screened: boolean
  screening?: { node: number; entry: number; exit: number; phase: 'approach' | 'queue' | 'cross' }
  /** Dwell/service countdown, seconds. */
  timer: number
  /** Presentation follows a real service/ride; randomness is identity based. */
  activity: number
  activityStart: number
  activityTotal: number
  activityYaw: number
  activityVariant: number
  activeStop: string
  stopQueueRank: number
  /** Total seconds waited in the current queue; never reset by a failed re-route. */
  wait: number
  /** Seconds since the last patience check, separate from measured wait. */
  patienceWait: number
  patience: number
  trip: Trip
  legs: Array<{ node: number; kind: 'stop' | 'exit' | 'line'; ref: string }>
  legIdx: number
  path: Int32Array
  pathIdx: number
  /** Node the current path starts from (for re-path decisions). */
  fromNode: number
  destNode: number
  needs: Needs
  group: number
  comfort: number
  /** Server the agent is queued in, or -1. */
  server: number
  /** Temporary floor approach after crowd displacement behind a ramp rail. */
  rampApproach?: Int32Array
  /** Gate/stop server already handled on this leg. */
  servedFor: number
  /**
   * For a fare gate: the node the passenger approached from, so its wait holds
   * just outside the gate footprint instead of on the gate node in the lane.
   */
  gateWaitNode: number
  /** Assigned non-blocking waiting slot for a fare-gate queue (NaN when unset). */
  gateSlotX: number
  gateSlotY: number
  /** Physical waiting side sign along the gate's passage axis (+1 or -1). */
  gateSideSign: 1 | -1
  /** True while opposing traffic is actively exiting through this waiter's side. */
  gateSideBlocked: boolean
  /** True while actively passing inside a turnstile throat (shielded from lateral shoves). */
  inGateThroat: boolean
  /** Direction this agent crosses the fare line at the gate it is queued at. */
  gateDir: GateDir
  /** True once this leg has re-chosen a gate at the fare line. */
  gateChosen: boolean
  /** Earliest tick for another live walking-corridor crowd check. */
  crowdCheckTick: number
  /** Vertical ride interpolation. */
  rideFromX: number
  rideFromY: number
  rideFromZ: number
  rideToX: number
  rideToY: number
  rideToZ: number
  /** Flat terminal inset at each end of an inclined ramp ride, metres. */
  rideInset: number
  /** Graph floor z of the arrival node, restored when the ride finishes. */
  rideEndNodeZ: number
  rideT: number
  rideTotal: number
  /** Stairs are capacity-controlled rides in the sim, but animated as walking. */
  rideWalking: boolean
  /** Lift car handling: the shaft's server, the boarding stop and the target. */
  liftServer: number
  liftBoard: number
  liftDest: number
  /** 0 stepping in, 1 aboard and pinned to the cabin, 2 stepping out. */
  liftPhase: number
  liftT: number
  /** Slot index inside the cabin, so riders keep stable positions. */
  liftSlot: number
  /** Wait position for a lift queue (offset from the node toward the landing). */
  liftWaitX: number
  liftWaitY: number
  /** Chosen platform door server, or -1. */
  door: number
  /** Assigned connected floor cell while waiting for a platform door. */
  platformWaitNode: number
  /** Chosen exit id for a leaving leg. */
  exitId: string
  /**
   * The consist this passenger is aboard, or -1 (§1.13). A rider is pinned to
   * its train's own pose, so it rides in with the consist and steps out at the
   * platform — it is never a body the station's crowd has to route around.
   */
  train: number
  /** Its doorway's index in `Train.doors`. */
  trainDoor: number
  /** Which of the two abreast that doorway passes: −1 / +1 off the door centre. */
  trainFile: number
  /** Its row in the cabin, counted from the doorway inboard. */
  trainRow: number
  /** 0 stepping in, 1 standing in the cabin, 2 stepping out onto the platform. */
  trainPhase: number
  trainT: number
  spawnedTick: number
  /** Set when this agent should be removed after the tick. */
  dead: boolean
  /** True while an A* request for this leg is in the per-tick budget queue. */
  awaitingPath: boolean
  /** Sparse coarse itinerary + rolling 16-step walking state (null in legacy mode). */
  walker: SparseWalkerState | null
}

export class AgentPool {
  private free: Agent[] = []
  private liveList: Agent[] = []
  private byId = new Map<number, Agent>()
  nextId = 1
  private rng: Rng

  constructor(rng: Rng) {
    this.rng = rng
  }

  get count(): number {
    return this.liveList.length
  }

  get live(): readonly Agent[] {
    return this.liveList
  }

  all(): Map<number, Agent> {
    return this.byId
  }

  spawn(trip: Trip, x: number, y: number, z: number, tick: number): Agent | null {
    const a = this.free.pop() ?? ({} as Agent)
    a.screened = false
    a.screening = undefined
    const seed = this.rng.int(0x7fffffff)
    a.id = this.nextId++
    a.seed = seed
    a.x = x
    a.y = y
    a.z = z
    a.vx = 0
    a.vy = 0
    a.state = AgentState.Arriving
    a.speed = passengerWalkSpeed(a.id)
    a.timer = 0
    a.activity = 0
    a.activityStart = tick
    a.activityTotal = 0
    a.activityYaw = 0
    a.activityVariant = 0
    a.activeStop = ''
    a.stopQueueRank = 0
    a.wait = 0
    a.patienceWait = 0
    a.patience = this.rng.range(PATIENCE_MIN, PATIENCE_MAX)
    a.trip = trip
    a.legs = []
    a.legIdx = 0
    a.path = EMPTY
    a.pathIdx = 0
    a.fromNode = -1
    a.destNode = -1
    a.needs = { stepFree: this.rng.chance(0), luggage: this.rng.chance(0.08) }
    a.group = 1
    a.comfort = 1
    a.server = -1
    a.rampApproach = undefined
    a.servedFor = -1
    a.gateWaitNode = -1
    a.gateSlotX = Number.NaN
    a.gateSlotY = Number.NaN
    a.gateSideSign = 1
    a.gateSideBlocked = false
    a.inGateThroat = false
    a.gateDir = 0
    a.gateChosen = false
    a.crowdCheckTick = tick
    a.rideInset = 0
    a.rideEndNodeZ = z
    a.rideT = 0
    a.rideTotal = 0
    a.rideWalking = false
    a.liftServer = -1
    a.liftBoard = -1
    a.liftDest = -1
    a.liftPhase = 0
    a.liftT = 0
    a.liftSlot = 0
    a.liftWaitX = 0
    a.liftWaitY = 0
    a.door = -1
    a.platformWaitNode = -1
    a.exitId = ''
    a.train = -1
    a.trainDoor = -1
    a.trainFile = -1
    a.trainRow = 0
    a.trainPhase = 0
    a.trainT = 0
    a.spawnedTick = tick
    a.dead = false
    a.awaitingPath = false
    a.walker = null
    this.liveList.push(a)
    this.byId.set(a.id, a)
    return a
  }

  kill(a: Agent): void {
    if (a.dead) return
    a.dead = true
    this.byId.delete(a.id)
  }

  /** Remove dead agents and return them to the free list. O(n). */
  compact(): void {
    if (this.liveList.length === 0) return
    let w = 0
    for (let i = 0; i < this.liveList.length; i++) {
      const a = this.liveList[i]
      if (a.dead) {
        // **The id index has to let go with the agent.** `spawn` recycles this very
        // object under a *new* id, so a stale entry left here would answer for a
        // live agent at an id nobody holds any more — and the map grew by one entry
        // per spawn for the whole session. Every reader tests `!a || a.dead`, so an
        // absent id reads exactly like a dead one.
        if (this.byId.get(a.id) === a) this.byId.delete(a.id)
        this.free.push(a)
      } else {
        this.liveList[w++] = a
      }
    }
    this.liveList.length = w
  }

  forEach(fn: (a: Agent) => void): void {
    for (let i = 0; i < this.liveList.length; i++) fn(this.liveList[i])
  }

  sorted(): Agent[] {
    return this.liveList.slice().sort((p, q) => p.id - q.id)
  }
}

const EMPTY = new Int32Array(0)
