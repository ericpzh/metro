import {
  ROAD_STEP,
  ROAD_MAX_CATCHUP,
  ROAD_CROSSWALK_DEPTH,
  ROAD_FOLLOW_GAP_MOTOR,
  ROAD_FOLLOW_GAP_HEAVY,
  ROAD_FOLLOW_GAP_MIXED,
  ROAD_FOLLOW_GAP_BIKE,
  ROAD_BIKE_TRAFFIC_SPACING,
  ROAD_BIKE_TRAFFIC_DENSITY,
  ROAD_BIKE_SPAWN_PERIOD,
  ROAD_BIKE_SPEED,
  ROAD_HEAVY_SPEED,
  ROAD_TRAFFIC_SPEED,
  ROAD_TRAFFIC_CAPACITY,
  ROAD_TRAFFIC_SPACING,
  ROAD_TRAFFIC_DENSITY,
  ROAD_SIGNAL_AMBER,
  ROAD_SIGNAL_CLEAR,
} from './constants.ts'
import { movingTrafficSpec, type MovingTrafficVariant } from './parkedVehicles.ts'
import { roadHash, roadLayout } from './roads.ts'
import { roadSignal, type RoadEdge, type RoadNetwork } from './roadNetwork.ts'

export interface RoadCar {
  odometer: number
  id: number
  edge: number
  distance: number
  previousEdge: number
  previousDistance: number
  size: number
  kind: 'car' | 'bus' | 'scooter'
  variant: MovingTrafficVariant
  speed: number
  /** Perpendicular lateral offset in metres (+ toward driver's right curb, - toward left). */
  lateralOffset: number
  /** Independent sub-stream within a dedicated bike lane (0 = left/inner, 1 = right/outer; always 0 on motor lanes). */
  subStream: number
  held: number
  tails: Array<{ junction: number; remaining: number }>
}

const BUS_LENGTH = 10.15
const DEFAULT_SPAWN_PERIOD = Math.round(ROAD_TRAFFIC_SPACING / (ROAD_TRAFFIC_SPEED * ROAD_STEP) / ROAD_TRAFFIC_DENSITY)

type WeightedEntry = readonly [MovingTrafficVariant, number]

// 100-weight deterministic tables (mirrored 1:1 in Unity StationRoadTraffic.cs).
export const TWO_WHEELER_WEIGHTS: readonly WeightedEntry[] = [
  ['moped-rider', 22],
  ['moped-mint-rider', 22],
  ['moped-yellow-rider', 18],
  ['bicycle-rider', 15],
  ['bicycle-yellow-rider', 13],
  ['bicycle-red-rider', 10],
]

// Standard & outer motor lanes (carriageWidth >= 6 m): ~76% cars, ~13% buses, ~7% box trucks, ~4% heavy trucks.
export const MOTOR_STANDARD_WEIGHTS: readonly WeightedEntry[] = [
  ['sedan', 16],
  ['sedan-red', 7],
  ['suv', 14],
  ['suv-blue', 7],
  ['taxi', 8],
  ['taxi-yellow', 6],
  ['mpv', 6],
  ['mpv-black', 4],
  ['offroad', 3],
  ['offroad-green', 2],
  ['minivan', 2],
  ['minivan-blue', 1],
  ['bus-orange', 6],
  ['bus-mosaic', 4],
  ['bus-red', 3],
  ['box-truck', 5],
  ['box-truck-orange', 2],
  ['flatbed', 2],
  ['flatbed-blue', 1],
  ['mixer', 1],
]

// Innermost fast lane on 3+ lane-per-direction arterials: 0% buses, 0% mixers.
export const MOTOR_FAST_WEIGHTS: readonly WeightedEntry[] = [
  ['sedan', 20],
  ['sedan-red', 10],
  ['suv', 17],
  ['suv-blue', 9],
  ['taxi', 10],
  ['taxi-yellow', 7],
  ['mpv', 7],
  ['mpv-black', 4],
  ['offroad', 3],
  ['offroad-green', 2],
  ['minivan', 1],
  ['box-truck', 5],
  ['box-truck-orange', 2],
  ['flatbed', 2],
  ['flatbed-blue', 1],
]

// Narrow 1-lane street (carriageWidth < 6 m): <= 5% buses, 0% heavy flatbed/mixer.
export const MOTOR_NARROW_WEIGHTS: readonly WeightedEntry[] = [
  ['sedan', 19],
  ['sedan-red', 9],
  ['suv', 16],
  ['suv-blue', 8],
  ['taxi', 10],
  ['taxi-yellow', 7],
  ['mpv', 6],
  ['mpv-black', 4],
  ['offroad', 3],
  ['offroad-green', 2],
  ['minivan', 2],
  ['minivan-blue', 1],
  ['bus-orange', 2],
  ['bus-mosaic', 2],
  ['bus-red', 1],
  ['box-truck', 5],
  ['box-truck-orange', 3],
]

function pickWeighted(table: readonly WeightedEntry[], roll100: number): MovingTrafficVariant {
  let acc = 0
  for (let i = 0; i < table.length; i++) {
    acc += table[i]![1]
    if (roll100 < acc) return table[i]![0]
  }
  return table[table.length - 1]![0]
}

/** Deterministic lane- and road-aware traffic variant selection (identical in Web & Unity). */
export function pickTrafficVariant(edge: RoadEdge, id: number, seed: number): MovingTrafficVariant {
  const roll = roadHash(`${seed}:variant:${id}`) % 100
  if (edge.laneKind === 'bike') {
    return pickWeighted(TWO_WHEELER_WEIGHTS, roll)
  }
  const layout = roadLayout(edge.road)
  // On roads without a dedicated bike lane, the outermost curb lane carries a modest curbside share of two-wheelers.
  if (layout.roadside !== 'bike-lane' && edge.outerLane) {
    const twoWheelerPct = layout.roadside === 'parking' ? 10 : 16
    if (roadHash(`${seed}:twowheel:${id}`) % 100 < twoWheelerPct) {
      return pickWeighted(TWO_WHEELER_WEIGHTS, roll)
    }
  }
  if (layout.carriageWidth < 6) {
    return pickWeighted(MOTOR_NARROW_WEIGHTS, roll)
  }
  if (edge.innerFastLane) {
    return pickWeighted(MOTOR_FAST_WEIGHTS, roll)
  }
  return pickWeighted(MOTOR_STANDARD_WEIGHTS, roll)
}

/**
 * Pair-aware bumper-to-bumper following gap in metres:
 * - two-wheeler behind two-wheeler: 0.75 m (tight pack riding & queuing)
 * - mixed motor / two-wheeler: 1.40 m
 * - motor behind motor: 2.20 m (cars/light vans) or 2.50 m (buses & heavy trucks)
 */
export function roadFollowGap(
  leader: Pick<RoadCar, 'kind' | 'variant'>,
  follower: Pick<RoadCar, 'kind' | 'variant'>,
): number {
  const lBike = leader.kind === 'scooter'
  const fBike = follower.kind === 'scooter'
  if (lBike && fBike) return ROAD_FOLLOW_GAP_BIKE
  if (lBike || fBike) return ROAD_FOLLOW_GAP_MIXED
  if (movingTrafficSpec(leader.variant).heavy || movingTrafficSpec(follower.variant).heavy) {
    return ROAD_FOLLOW_GAP_HEAVY
  }
  return ROAD_FOLLOW_GAP_MOTOR
}

/** Perpendicular lateral offset in metres (+ toward right curb, - toward left). */
export function trafficLateralOffset(
  edge: RoadEdge,
  kind: RoadCar['kind'],
  id: number,
  seed: number,
  subStream = id % 2,
): number {
  if (edge.laneKind === 'bike') {
    const side = subStream === 0 ? -1 : 1
    const jitter = ((roadHash(`${seed}:lat:${id}`) % 11) - 5) * 0.01
    return Math.round((side * 0.44 + jitter) * 1000) / 1000
  }
  if (kind === 'scooter') return 0.72
  return 0
}

function trafficSchedule({ edges, junctions, entries }: RoadNetwork) {
  const approaches = junctions.flatMap(junction => [junction, junction].map(() => ({ junction, feeders: 0, longest: 0 })))
  const approachIndex = (edge: RoadNetwork['edges'][number]) =>
    edge.junction * 2 + (edge.axis && !junctions[edge.junction].uncontrolled ? 1 : 0)
  const routes = entries.map(entry => {
    const reachable = new Set<number>()
    if (edges[entry]!.laneKind === 'bike') return reachable
    const visited = new Set<number>()
    const pending = [entry]
    while (pending.length) {
      const index = pending.pop()!
      if (visited.has(index)) continue
      visited.add(index)
      const edge = edges[index]!
      if (edge.laneKind === 'bike') continue
      if (edge.junction >= 0) {
        const approach = approachIndex(edge)
        reachable.add(approach)
        approaches[approach]!.longest = Math.max(approaches[approach]!.longest, edge.length)
      }
      for (const next of edge.next) pending.push(next)
    }
    for (const approach of reachable) approaches[approach]!.feeders++
    return reachable
  })

  const periods = approaches.map(({ junction, feeders, longest }, index) => {
    // One motor reservation serves the crossing from the stop line until the rear clears.
    const heavyHeadway = (longest + BUS_LENGTH + ROAD_CROSSWALK_DEPTH + 1.5 + ROAD_FOLLOW_GAP_HEAVY) / ROAD_HEAVY_SPEED + 2 * ROAD_STEP
    const bikeHeadway = (longest + 1.9 + ROAD_CROSSWALK_DEPTH + 1.5 + ROAD_FOLLOW_GAP_MIXED) / ROAD_BIKE_SPEED + 2 * ROAD_STEP
    const headway = Math.max(heavyHeadway, bikeHeadway)
    const { verticalGreen, horizontalGreen } = junction
    const green = index % 2 === 1 ? verticalGreen : horizontalGreen
    const continuous = junction.uncontrolled || verticalGreen === 0 || horizontalGreen === 0
    const cycle = verticalGreen + horizontalGreen + 2 * (ROAD_SIGNAL_AMBER + ROAD_SIGNAL_CLEAR)
    const secondsPerVehicle = continuous ? headway : cycle / Math.max(1, Math.floor(green / headway))
    // Leave headroom for uneven arrivals and vehicles clearing at a phase change.
    return Math.ceil(1.25 * feeders * secondsPerVehicle / ROAD_STEP)
  })

  const groups = new Map<number, number[]>()
  routes.forEach((route, index) => {
    const entryEdge = edges[entries[index]!]!
    let period = entryEdge.laneKind === 'bike' ? ROAD_BIKE_SPAWN_PERIOD : DEFAULT_SPAWN_PERIOD
    if (entryEdge.laneKind !== 'bike') {
      for (const approach of route) period = Math.max(period, periods[approach]!)
    }
    const group = groups.get(period) ?? []
    group.push(index)
    groups.set(period, group)
  })
  const spawns: Array<{ period: number; offset: number }> = []
  for (const [period, group] of groups) {
    const stagger = Math.max(1, Math.floor(period / group.length))
    group.forEach((index, order) => { spawns[index] = { period, offset: (order * stagger) % period } })
  }
  // Match the initial spacing on junction approaches to their metered arrival rate.
  const seedSpacing = edges.map(edge => {
    if (edge.laneKind === 'bike') return ROAD_BIKE_TRAFFIC_SPACING
    let period = DEFAULT_SPAWN_PERIOD
    for (const next of edge.next) {
      const connector = edges[next]!
      if (connector.junction >= 0) period = Math.max(period, periods[approachIndex(connector)]!)
    }
    return ROAD_TRAFFIC_SPACING * period / DEFAULT_SPAWN_PERIOD
  })
  return { spawns, seedSpacing }
}

/** Small lane queues, fixed steps and exclusive junction reservations (§4.1).
 * Draw frequency never changes choices. Clock seeks reset within a bounded interval. */
export class RoadTraffic {
  cars: RoadCar[] = []
  time = NaN
  private serial = 0
  private tick = 0
  private buckets: RoadCar[][]
  private locks = new Map<number, number>()
  private readonly schedule: ReturnType<typeof trafficSchedule>
  readonly network: RoadNetwork
  readonly seed: number
  constructor(network: RoadNetwork, seed: number) {
    this.network = network
    this.seed = seed
    this.buckets = network.edges.map(() => [])
    this.schedule = trafficSchedule(network)
  }
  private car(edgeIndex: number, distance: number, forcedSubStream = -1): RoadCar {
    const id = this.serial++
    const e = this.network.edges[edgeIndex]!
    const variant = pickTrafficVariant(e, id, this.seed)
    const spec = movingTrafficSpec(variant)
    const subStream = e.laneKind === 'bike' ? (forcedSubStream >= 0 ? forcedSubStream : id % 2) : 0
    const lateralOffset = trafficLateralOffset(e, spec.kind, id, this.seed, subStream)
    return {
      id,
      odometer: 0,
      edge: edgeIndex,
      distance,
      previousEdge: edgeIndex,
      previousDistance: distance,
      kind: spec.kind,
      variant,
      size: spec.size,
      speed: spec.speed,
      lateralOffset,
      subStream,
      held: -1,
      tails: [],
    }
  }
  private reset(time: number): void {
    this.cars = []
    this.locks.clear()
    this.serial = 0
    this.tick = Math.floor(time / ROAD_STEP)
    this.time = this.tick * ROAD_STEP
    const hasBikeEdges = this.network.edges.some(e => e.junction < 0 && e.laneKind === 'bike')
    const motorCap = hasBikeEdges ? Math.floor(ROAD_TRAFFIC_CAPACITY * 0.7) : ROAD_TRAFFIC_CAPACITY

    // Pass 1: seed motor carriageways so dense bike lanes never starve car/bus lanes.
    for (let i = 0; i < this.network.edges.length && this.cars.length < motorCap; i++) {
      const e = this.network.edges[i]!
      if (e.junction >= 0 || e.laneKind === 'bike') continue
      const laneOffset = e.lane * 2
      for (let d = ROAD_TRAFFIC_SPACING / 2 + laneOffset; d < e.length - 5 && this.cars.length < motorCap; d += this.schedule.seedSpacing[i]!) {
        const c = this.car(i, d)
        if (roadHash(`${this.seed}:spawn:${c.id}`) % 100 < ROAD_TRAFFIC_DENSITY * 100) this.cars.push(c)
      }
    }

    // Pass 2: seed dedicated bike lanes across 2 parallel sub-streams (true 2-abreast riding & overtaking).
    if (hasBikeEdges) {
      for (let i = 0; i < this.network.edges.length && this.cars.length < ROAD_TRAFFIC_CAPACITY; i++) {
        const e = this.network.edges[i]!
        if (e.junction >= 0 || e.laneKind !== 'bike') continue
        const laneOffset = (e.lane < 0 ? 0 : 1) * 1.4
        const step = this.schedule.seedSpacing[i]! * 1.4
        for (let d = 2.2 + laneOffset; d < e.length - 2.5 && this.cars.length < ROAD_TRAFFIC_CAPACITY; d += step) {
          for (let sub = 0; sub < 2 && this.cars.length < ROAD_TRAFFIC_CAPACITY; sub++) {
            const jitter = ((roadHash(`${this.seed}:bpos:${i}:${Math.round(d * 10)}:${sub}`) % 15) - 7) * 0.1
            const pos = Math.max(1.2, Math.min(e.length - 1.2, d + sub * 0.6 + jitter))
            const c = this.car(i, pos, sub)
            if (roadHash(`${this.seed}:spawn:${c.id}`) % 100 < ROAD_BIKE_TRAFFIC_DENSITY * 100) this.cars.push(c)
          }
        }
      }
    }
  }
  advance(time: number): void {
    if (!Number.isFinite(this.time) || time < this.time - ROAD_STEP || time - this.time > ROAD_MAX_CATCHUP) this.reset(time)
    const target = Math.floor((time + 1e-7) / ROAD_STEP)
    while (this.tick < target) { this.step(); this.tick++; this.time = this.tick * ROAD_STEP }
  }
  private step(): void {
    const { edges, junctions } = this.network
    for (const b of this.buckets) b.length = 0
    for (const c of this.cars) { c.previousEdge = c.edge; c.previousDistance = c.distance; this.buckets[c.edge]!.push(c) }
    for (const b of this.buckets) if (b.length > 1) b.sort((a, c) => c.distance - a.distance)
    const dead = new Set<RoadCar>()
    const processed = new Set<number>()
    for (const b of this.buckets) {
      let leader: RoadCar | undefined
      const bikeLeaders: [RoadCar | undefined, RoadCar | undefined] = [undefined, undefined]
      // Cars arriving during this bucket's turn are appended. Visit the same
      // original range without copying the lane queue.
      for (let i = 0, count = b.length; i < count; i++) {
        const c = b[i]!
        if (processed.has(c.id)) continue
        processed.add(c.id)
        const e = edges[c.edge]!, old = c.distance
        const isBikeEdge = e.laneKind === 'bike'
        const activeLeader = isBikeEdge ? bikeLeaders[c.subStream] : leader
        let limit = e.length - c.size / 2
        const choice = e.next.length ? e.next[roadHash(`${this.seed}:${c.id}:${c.edge}`) % e.next.length]! : -1
        const next = choice >= 0 ? edges[choice] : undefined
        let canLeave = !next
        if (next) {
          let tail: RoadCar | undefined
          const matchStream = isBikeEdge && next.laneKind === 'bike'
          for (const car of this.buckets[choice]!) {
            if (car.edge === choice && !dead.has(car) && (!matchStream || car.subStream === c.subStream) && (!tail || car.distance < tail.distance)) tail = car
          }
          const nextGap = tail ? roadFollowGap(tail, c) : ROAD_FOLLOW_GAP_BIKE
          const room = !tail || tail.distance - tail.size / 2 > c.size / 2 + nextGap
          const j = next.junction
          const nextIsBike = next.laneKind === 'bike'
          if (j >= 0) limit -= ROAD_CROSSWALK_DEPTH + 1.5
          const signal = j < 0 || c.held === j || roadSignal(junctions[j]!, e.axis, this.time) === 'green'
          // Dedicated bike lanes obey signals cleanly without locking or starving motor intersections.
          const reserved = j < 0 || isBikeEdge || nextIsBike || !this.locks.has(j) || this.locks.get(j) === c.id
          canLeave = room && signal && reserved
          if (canLeave) limit = e.length
        } else limit = e.length + c.size / 2
        if (activeLeader) {
          limit = Math.min(limit, activeLeader.distance - (activeLeader.size + c.size) / 2 - roadFollowGap(activeLeader, c))
        }
        c.distance = Math.max(old, Math.min(old + c.speed * ROAD_STEP, limit))
        if (next && next.junction >= 0 && !isBikeEdge && next.laneKind !== 'bike' && canLeave && c.distance > e.length - c.size / 2 - ROAD_CROSSWALK_DEPTH - 1.5) {
          this.locks.set(next.junction, c.id)
          c.held = next.junction
        }
        const moved = c.distance - old
        c.odometer += moved
        for (const tail of c.tails) {
          tail.remaining -= moved
          if (tail.remaining <= 0 && this.locks.get(tail.junction) === c.id) this.locks.delete(tail.junction)
        }
        if (c.tails.length) c.tails = c.tails.filter(t => t.remaining > 0)
        if (c.distance >= e.length && canLeave) {
          if (!next) {
            dead.add(c)
            if (c.held >= 0) this.locks.delete(c.held)
            for (const tail of c.tails) this.locks.delete(tail.junction)
          } else {
            c.distance -= e.length
            c.edge = choice
            if (e.junction >= 0 && next.junction < 0 && !isBikeEdge) {
              c.tails.push({ junction: e.junction, remaining: c.size / 2 + ROAD_FOLLOW_GAP_MOTOR })
              c.held = -1
            }
            if (next.junction >= 0 && !isBikeEdge && next.laneKind !== 'bike') {
              this.locks.set(next.junction, c.id)
              c.held = next.junction
            }
            this.buckets[choice]!.push(c)
          }
        } else if (isBikeEdge) {
          bikeLeaders[c.subStream] = c
        } else {
          leader = c
        }
      }
    }
    if (dead.size) this.cars = this.cars.filter(c => !dead.has(c))
    // Spawns occur at network boundaries only; interior road seams never emit cars.
    for (let ei = 0; ei < this.network.entries.length; ei++) {
      const entry = this.network.entries[ei]!
      const { period, offset } = this.schedule.spawns[ei]!
      if (this.tick % period !== offset) continue
      if (this.cars.length >= ROAD_TRAFFIC_CAPACITY) break
      const e = edges[entry]!
      const isBike = e.laneKind === 'bike'
      const spawnDist = isBike ? 1.8 : 5
      const c = this.car(entry, spawnDist)
      if (e.length < c.size + (isBike ? 1.0 : 0)) continue
      const entryPad = isBike ? 0.8 : 5
      if (this.cars.some(a => a.edge === entry && (!isBike || a.subStream === c.subStream) && a.distance < (a.size + c.size) / 2 + roadFollowGap(a, c) + entryPad)) continue
      this.cars.push(c)
    }
  }
}
