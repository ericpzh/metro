// Pure deterministic Chinese urban road markings (GB 5768.3) and municipal
// street-surface detail planner (CJJ 36 / GB/T 23858). Shared layout oracle
// for Web (`RoadModel.ts`) and Unity (`StationRoadDetails.cs`).
// Zero Three.js, zero DOM, zero passenger RNG consumption.

import { ROAD_CROSSWALK_DEPTH } from './constants.ts'
import type { Module } from './types.ts'
import { roadHash, roadInkIntervals, roadLayout, roadPoint, type Road } from './roads.ts'
import { roadEdgeMovements, roadJunctionSides, type RoadNetwork } from './roadNetwork.ts'
import type { RoadTurn } from './roadLaneMovements.ts'
import { roadApproachTrafficLightVariant, type TrafficLightVariant } from './trafficLights.ts'

export const ROAD_CURB_WIDTH = 0.14
export const ROAD_CURB_HEIGHT = 0.07
export const ROAD_EDGE_INSET = 0.26
export const ROAD_LINE_WIDTH = 0.15
export const ROAD_DOUBLE_YELLOW_WIDTH = 0.14
export const ROAD_DOUBLE_YELLOW_OFFSET = 0.14
/** GB 5768.3 urban (< 60 km/h) dashed lane marking: 2 m dash, 4 m gap. */
export const ROAD_DASH_LEN = 2.0
export const ROAD_DASH_GAP = 4.0
export const ROAD_DASH_PITCH = ROAD_DASH_LEN + ROAD_DASH_GAP
/** GB 5768.3 channelizing solid approach line (导向车道线) length bounds. */
export const ROAD_APPROACH_SOLID_MIN = 6.0
export const ROAD_APPROACH_SOLID_MAX = 18.0
/** Minimum mid-block span for 2-lane single yellow line to turn dashed. */
export const ROAD_SINGLE_YELLOW_DASH_MIN_SPAN = 24.0
/** GB 5768.3 zebra bar width (42 cm on 1.0 m pitch) and depth (2.10 m). */
export const ROAD_CROSSWALK_BAR_WIDTH = 0.42
export const ROAD_CROSSWALK_BAR_DEPTH = 2.10
/** GB 5768.3 bold stop line (36 cm) aligned with vehicle stop distance (3.5 m). */
export const ROAD_STOP_LINE_WIDTH = 0.36
export const ROAD_STOP_LINE_OFFSET = ROAD_CROSSWALK_DEPTH / 2 + 0.62 // 1.62 m behind crosswalk centre -> 3.42 m from junction
export const ROAD_JUNCTION_MARGIN = ROAD_CROSSWALK_DEPTH + 1.5 // 3.5 m
/** CJJ 45 municipal street lamp pole cadence along road curbs, metres. */
export const ROAD_STREET_LAMP_PITCH = 18.0
/** Curbside setback outside the carriageway edge for street lamp pole origin, metres (0.75 - 0.30 local shift = 0.45 m pole centre). */
export const ROAD_STREET_LAMP_SETBACK = 0.75

export interface RoadStrip {
  across: number
  lo: number
  hi: number
  width: number
}

export interface RoadCurbStrip {
  across: number
  lo: number
  hi: number
  width: number
  kind: 'granite' | 'ramp' | 'no-parking-yellow' | 'no-parking-black'
}

export interface RoadArrowPlan {
  lane: number
  sign: number
  axis: boolean
  turns: RoadTurn[]
  x: number
  y: number
  scale: number
  primary: boolean
}

export interface RoadDiamondPlan {
  lane: number
  sign: number
  axis: boolean
  x: number
  y: number
  scale: number
}

export interface RoadCrosswalkPlan {
  axis: boolean
  out: number
  along: number
  across: number
  width: number
  stripes: Array<{ across: number; alongLocal: number; width: number; depth: number }>
}

export interface RoadStopLinePlan {
  axis: boolean
  sign: number
  across: number
  width: number
  along: number
  /** Visual bar centre & width trimmed clear of the granite curb. */
  drawAcrossLocal: number
  drawAlongLocal: number
  drawWidth: number
  drawDepth: number
}

export interface RoadSignalPlan {
  junctionIndex: number
  axis: boolean
  key: string
  /** World-coordinate stable key persisted in `road.cfg.removedFixtures`. */
  fixtureKey: string
  variant: TrafficLightVariant
  x: number
  y: number
  rot: number
}

export interface RoadPedestrianSignalPlan {
  junctionIndex: number
  axis: boolean
  key: string
  /** World-coordinate stable key persisted in `road.cfg.removedFixtures`. */
  fixtureKey: string
  x: number
  y: number
  rot: number
}

export interface RoadStreetLampPlan {
  key: string
  x: number
  y: number
  rot: number
}

export interface RoadPatchPlan {
  across: number
  along: number
  acrossSize: number
  alongSize: number
  kind: 'concrete' | 'asphalt'
  tone: number
}

export interface RoadCrackSegment {
  x0: number
  y0: number
  x1: number
  y1: number
  width: number
}

export interface RoadManholePlan {
  across: number
  along: number
  x: number
  y: number
  kind: 'round' | 'rect'
  /** Whether a pale square concrete reinforcement collar surrounds the cover. */
  hasConcreteCollar: boolean
  /** Collar outer size (diameter/width) in metres. */
  collarAcross: number
  collarAlong: number
  coverAcross: number
  coverAlong: number
  rot: number
}

export interface RoadGuideArcDash {
  x0: number
  y0: number
  x1: number
  y1: number
  width: number
}

export interface RoadDrainGratePlan {
  across: number
  along: number
  acrossSize: number
  alongSize: number
}

export interface RoadWearStrip {
  across: number
  lo: number
  hi: number
  width: number
  strength: number
}

export interface RoadPlan {
  whiteStrips: RoadStrip[]
  yellowStrips: RoadStrip[]
  guideArcs: RoadGuideArcDash[]
  curbs: RoadCurbStrip[]
  crosswalks: RoadCrosswalkPlan[]
  stopLines: RoadStopLinePlan[]
  arrows: RoadArrowPlan[]
  diamonds: RoadDiamondPlan[]
  signals: RoadSignalPlan[]
  pedestrianSignals: RoadPedestrianSignalPlan[]
  streetLamps: RoadStreetLampPlan[]
  wheelTracks: RoadWearStrip[]
  brakingPads: RoadWearStrip[]
  patches: RoadPatchPlan[]
  cracks: RoadCrackSegment[]
  manholes: RoadManholePlan[]
  drainGrates: RoadDrainGratePlan[]
}

type Interval = [number, number]

function mergeIntervals(raw: readonly Interval[]): Interval[] {
  if (raw.length <= 1) return raw.filter(([a, b]) => b > a + 1e-4).map(([a, b]) => [a, b])
  const sorted = raw.filter(([a, b]) => b > a + 1e-4).sort((l, r) => l[0] - r[0])
  if (!sorted.length) return []
  const out: Interval[] = [[sorted[0][0], sorted[0][1]]]
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1]
    if (sorted[i][0] <= prev[1] + 1e-4) prev[1] = Math.max(prev[1], sorted[i][1])
    else out.push([sorted[i][0], sorted[i][1]])
  }
  return out
}

function intersectIntervals(aList: readonly Interval[], bList: readonly Interval[]): Interval[] {
  const out: Interval[] = []
  for (const [a0, a1] of aList) {
    for (const [b0, b1] of bList) {
      const lo = Math.max(a0, b0), hi = Math.min(a1, b1)
      if (hi > lo + 1e-4) out.push([lo, hi])
    }
  }
  return out
}

function subtractIntervals(source: readonly Interval[], cuts: readonly Interval[]): Interval[] {
  let spans: Interval[] = source.map(([a, b]) => [a, b])
  for (const [c0, c1] of cuts) {
    if (c1 <= c0 + 1e-4) continue
    const next: Interval[] = []
    for (const [a, b] of spans) {
      if (c1 <= a || c0 >= b) { next.push([a, b]); continue }
      if (a < c0 - 1e-4) next.push([a, c0])
      if (c1 < b - 1e-4) next.push([c1, b])
    }
    spans = next
  }
  return spans
}

function emitDashed(out: RoadStrip[], across: number, width: number, spans: readonly Interval[], worldOrigin: number): void {
  for (const [a, b] of spans) {
    // Phase dashes to world coordinates so collinear road segments stay in step.
    const startWorld = Math.floor((worldOrigin + a) / ROAD_DASH_PITCH) * ROAD_DASH_PITCH
    for (let w = startWorld; w < worldOrigin + b; w += ROAD_DASH_PITCH) {
      const lo = Math.max(a, w - worldOrigin)
      const hi = Math.min(b, w + ROAD_DASH_LEN - worldOrigin)
      if (hi - lo > 0.12) out.push({ across, lo, hi, width })
    }
  }
}

function hashFloat(key: string): number {
  return (roadHash(key) & 0xffffff) / 0x1000000
}

function containsInIntervals(spans: readonly Interval[], lo: number, hi: number): boolean {
  for (const [a, b] of spans) if (lo >= a && hi <= b) return true
  return false
}

/**
 * Derive all GB 5768.3 markings, curbstones, wear/tear, concrete/asphalt patches,
 * municipal utility covers and gutter grates for one road record.
 * When `preview` is true, skips network/surface-detail work for instant drag ghosts.
 */
export function planRoadDetails(
  r: Road,
  neighbours: readonly Module[],
  network: RoadNetwork | null,
  preview = false,
): RoadPlan {
  const { acrossX, width, length, lanes, laneWidth } = roadLayout(r)
  const worldOrigin = acrossX ? r.y : r.x
  const worldCross = acrossX ? r.x : r.y

  const whiteStrips: RoadStrip[] = []
  const yellowStrips: RoadStrip[] = []
  const guideArcs: RoadGuideArcDash[] = []
  const curbs: RoadCurbStrip[] = []
  const crosswalks: RoadCrosswalkPlan[] = []
  const stopLines: RoadStopLinePlan[] = []
  const arrows: RoadArrowPlan[] = []
  const diamonds: RoadDiamondPlan[] = []
  const signals: RoadSignalPlan[] = []
  const pedestrianSignals: RoadPedestrianSignalPlan[] = []
  const streetLamps: RoadStreetLampPlan[] = []
  const wheelTracks: RoadWearStrip[] = []
  const brakingPads: RoadWearStrip[] = []
  const patches: RoadPatchPlan[] = []
  const cracks: RoadCrackSegment[] = []
  const manholes: RoadManholePlan[] = []
  const drainGrates: RoadDrainGratePlan[] = []

  // Collect controlled junction footprints touching this road so half-depth T-stems
  // still clear interior lane markings, centreline, wear and utility covers across
  // the full junction box (while leaving the continuous far-side curb & edge line intact).
  const controlledJunctionCuts = (margin: number): Interval[] => {
    if (!network) return []
    const cuts: Interval[] = []
    for (const j of network.junctions) {
      if (j.uncontrolled || j.z !== r.z) continue
      const c0 = acrossX ? j.x0 : j.y0
      const c1 = acrossX ? j.x1 : j.y1
      if (c1 <= worldCross + 0.01 || c0 >= worldCross + width - 0.01) continue
      const a0 = (acrossX ? j.y0 : j.x0) - worldOrigin - margin
      const a1 = (acrossX ? j.y1 : j.x1) - worldOrigin + margin
      if (a1 > 0 && a0 < length) cuts.push([Math.max(0, a0), Math.min(length, a1)])
    }
    return mergeIntervals(cuts)
  }
  const interiorJunctionCuts = controlledJunctionCuts(ROAD_JUNCTION_MARGIN)
  const interiorJunctionTightCuts = controlledJunctionCuts(0.25)
  const interiorDetailCuts = controlledJunctionCuts(ROAD_JUNCTION_MARGIN + 1.2)

  // Collect controlled junction approaches and crosswalk mouths first so
  // longitudinal lines (导向车道线), curbs (无障碍坡道 + 禁停黄黑漆) and
  // utility cover keep-out zones all share one exact geometric source.
  const solidApproachLow: Interval[] = []
  const solidApproachHigh: Interval[] = []
  const solidApproachAll: Interval[] = []
  const noParkingLowCurb: Interval[] = []
  const noParkingHighCurb: Interval[] = []
  const crosswalkMouths: Interval[] = []
  const arrowKeepouts: Array<{ lane: number; lo: number; hi: number }> = []

  if (!preview && network) {
    for (const side of roadJunctionSides(network)) {
      const junction = network.junctions[side.junction]
      if (junction.uncontrolled || junction.z !== r.z || side.road !== r.id) continue
      const along = side.boundary + side.out * (ROAD_CROSSWALK_DEPTH / 2 + 0.8)
      const localAlong = along - worldOrigin
      crosswalkMouths.push([localAlong - 1.25, localAlong + 1.25])
      const roadAcross = side.axis ? r.x : r.y
      const roadWidth = side.axis ? r.w : r.d
      const stripes: RoadCrosswalkPlan['stripes'] = []
      for (let across = 0.4; across < roadWidth - 0.3; across += 1) {
        stripes.push({ across, alongLocal: localAlong, width: ROAD_CROSSWALK_BAR_WIDTH, depth: ROAD_CROSSWALK_BAR_DEPTH })
      }
      crosswalks.push({ axis: side.axis, out: side.out, along, across: roadAcross, width: roadWidth, stripes })
      // Paired Chinese pedestrian crossing signals (人行横道灯) flanking each controlled zebra crossing.
      for (let end = 0; end < 2; end++) {
        const pedSide = end === 0 ? roadAcross - 0.5 : roadAcross + roadWidth + 0.5
        const pedRot = side.axis ? (end === 0 ? 1 : 3) : (end === 0 ? 2 : 0)
        const cx = side.axis ? pedSide : along
        const cy = side.axis ? along : pedSide
        pedestrianSignals.push({
          junctionIndex: side.junction,
          axis: !side.axis,
          key: `ped-${side.junction}:${side.axis ? 1 : 0}:${side.out}:${end}`,
          fixtureKey: `ped:${side.axis ? 1 : 0}:${side.out}:${end}:${Math.round(cx * 100)}:${Math.round(cy * 100)}`,
          x: cx - 0.5,
          y: cy - 0.5,
          rot: pedRot,
        })
      }
    }

    const approaches = new Set<string>()
    for (const e of network.edges) {
      if (e.road.id !== r.id || e.junction >= 0) continue
      const connector = e.next.map(n => network.edges[n]).find(n => n.junction >= 0)
      if (!connector) continue
      const junction = network.junctions[connector.junction]
      if (junction.uncontrolled) continue

      const junctionAlong = (e.axis ? e.end[1] : e.end[0]) - worldOrigin
      const stopEdgeAlong = junctionAlong - e.sign * ROAD_JUNCTION_MARGIN
      const usableLen = e.length - ROAD_JUNCTION_MARGIN

      // Channelized approach solid line (导向车道线) & braking wear pad.
      if (usableLen > 3.0) {
        const solidLen = Math.min(
          ROAD_APPROACH_SOLID_MAX,
          Math.max(ROAD_APPROACH_SOLID_MIN, usableLen * 0.45),
          Math.max(0, usableLen - 0.8),
        )
        if (solidLen > 1.0) {
          const a = stopEdgeAlong
          const b = stopEdgeAlong - e.sign * solidLen
          const interval: Interval = [Math.min(a, b), Math.max(a, b)]
          solidApproachAll.push(interval)
          if (r.cfg.direction === 'two-way') {
            if (e.lane < lanes / 2) solidApproachLow.push(interval)
            else solidApproachHigh.push(interval)
          } else {
            solidApproachLow.push(interval)
            solidApproachHigh.push(interval)
          }
        }
        const brakeLen = Math.min(4.5, Math.max(1.8, usableLen - 0.8))
        const b0 = stopEdgeAlong - e.sign * 0.35
        const b1 = b0 - e.sign * brakeLen
        brakingPads.push({
          across: (e.lane + 0.5) * laneWidth,
          lo: Math.min(b0, b1),
          hi: Math.max(b0, b1),
          width: Math.min(1.75, laneWidth * 0.58),
          strength: 1,
        })
      }

      // Directional arrows (GB 5768.3 导向箭头) + repeat upstream arrow + warning diamond (◇).
      const turns = roadEdgeMovements(network, e)
      if (e.length > ROAD_CROSSWALK_DEPTH + 3) {
        const setback = Math.min(7.2, e.length - 1.5)
        const distance = Math.min(setback, (e.length + ROAD_CROSSWALK_DEPTH + 1.5) / 2)
        const x = e.end[0] - (e.axis ? 0 : e.sign * distance)
        const y = e.end[1] - (e.axis ? e.sign * distance : 0)
        const scale = Math.min(1, laneWidth / 3, (e.length - ROAD_CROSSWALK_DEPTH - 1.5) / 3.2)
        arrows.push({ lane: e.lane, sign: e.sign, axis: e.axis, turns, x, y, scale, primary: true })
        const arrowLocal = junctionAlong - e.sign * distance
        arrowKeepouts.push({ lane: e.lane, lo: arrowLocal - 2.4, hi: arrowLocal + 2.4 })

        let lastArrowDist = distance
        if (e.length > 26 && distance + 10.5 <= e.length - 6.0) {
          const repeatDist = distance + 10.5
          const rx = e.end[0] - (e.axis ? 0 : e.sign * repeatDist)
          const ry = e.end[1] - (e.axis ? e.sign * repeatDist : 0)
          const rScale = Math.min(1, laneWidth / 3)
          arrows.push({ lane: e.lane, sign: e.sign, axis: e.axis, turns, x: rx, y: ry, scale: rScale, primary: false })
          const rLocal = junctionAlong - e.sign * repeatDist
          arrowKeepouts.push({ lane: e.lane, lo: rLocal - 2.4, hi: rLocal + 2.4 })
          lastArrowDist = repeatDist
        }

        // GB 5768.3 crosswalk advance warning diamond (人行横道预告标线 ◇).
        if (e.length > 20) {
          const diamondDist = Math.min(e.length - 4.8, Math.max(15.5, lastArrowDist + 6.8))
          if (diamondDist >= lastArrowDist + 5.2 && diamondDist <= e.length - 4.2) {
            const dx = e.end[0] - (e.axis ? 0 : e.sign * diamondDist)
            const dy = e.end[1] - (e.axis ? e.sign * diamondDist : 0)
            const dScale = Math.min(1, laneWidth / 3)
            diamonds.push({ lane: e.lane, sign: e.sign, axis: e.axis, x: dx, y: dy, scale: dScale })
            const dLocal = junctionAlong - e.sign * diamondDist
            arrowKeepouts.push({ lane: e.lane, lo: dLocal - 2.2, hi: dLocal + 2.2 })
          }
        }
      }

      const key = `${connector.junction}:${e.axis}:${e.sign}`
      if (approaches.has(key)) continue
      approaches.add(key)

      const along = (e.axis ? e.end[1] : e.end[0]) - e.sign * (ROAD_CROSSWALK_DEPTH / 2 + 0.8)
      const roadAcross = e.axis ? r.x : r.y
      const roadWidth = e.axis ? r.w : r.d
      const stop = along - e.sign * ROAD_STOP_LINE_OFFSET
      const stopWidth = r.cfg.direction === 'two-way' ? roadWidth / 2 : roadWidth
      const isHighHalf = r.cfg.direction === 'two-way' && e.lane >= lanes / 2
      const stopAcross = roadAcross + (isHighHalf ? roadWidth / 2 : 0) + stopWidth / 2
      // Visual stop bar trims flush with the white carriageway edge line & yellow centreline.
      const curbTrim = ROAD_EDGE_INSET - ROAD_LINE_WIDTH / 2
      const centreTrim = r.cfg.direction === 'two-way'
        ? (lanes >= 4 ? ROAD_DOUBLE_YELLOW_OFFSET + ROAD_DOUBLE_YELLOW_WIDTH / 2 : ROAD_LINE_WIDTH / 2)
        : curbTrim
      const barLo = isHighHalf ? roadWidth / 2 + centreTrim : curbTrim
      const barHi = r.cfg.direction === 'two-way' && !isHighHalf ? roadWidth / 2 - centreTrim : roadWidth - curbTrim
      stopLines.push({
        axis: e.axis,
        sign: e.sign,
        across: stopAcross,
        width: stopWidth,
        along: stop,
        drawAcrossLocal: (barLo + barHi) / 2,
        drawAlongLocal: stop - worldOrigin,
        drawWidth: Math.max(0.5, barHi - barLo),
        drawDepth: ROAD_STOP_LINE_WIDTH,
      })

      // Yellow-black no-parking approach curb on the arriving right-hand roadside.
      if (usableLen > 3.0) {
        const curbLen = Math.min(9.0, Math.max(3.0, usableLen * 0.35))
        const c0 = junctionAlong - e.sign * 3.05
        const c1 = c0 - e.sign * curbLen
        const interval: Interval = [Math.min(c0, c1), Math.max(c0, c1)]
        if (e.sign * (e.axis ? 1 : -1) > 0) noParkingHighCurb.push(interval)
        else noParkingLowCurb.push(interval)
      }

      const side = roadAcross + (e.sign * (e.axis ? 1 : -1) > 0 ? roadWidth + 0.5 : -0.5)
      const cx = e.axis ? side : stop
      const cy = e.axis ? stop : side
      signals.push({
        junctionIndex: connector.junction,
        axis: e.axis,
        key,
        fixtureKey: `sig:${e.axis ? 1 : 0}:${e.sign}:${Math.round(cx * 100)}:${Math.round(cy * 100)}`,
        variant: roadApproachTrafficLightVariant(stopWidth),
        x: cx - 0.5,
        y: cy - 0.5,
        rot: e.axis ? (e.sign > 0 ? 0 : 2) : (e.sign > 0 ? 3 : 1),
      })
    }
  }

  const mergedSolidLow = mergeIntervals(solidApproachLow)
  const mergedSolidHigh = mergeIntervals(solidApproachHigh)
  const mergedSolidAll = mergeIntervals(solidApproachAll)
  const mergedMouths = mergeIntervals(crosswalkMouths)
  const mergedNoParkLow = mergeIntervals(noParkingLowCurb)
  const mergedNoParkHigh = mergeIntervals(noParkingHighCurb)

  // GB 5768.3 路口导向线 (intersection curved dashed left-turn guide arcs) on wide
  // controlled boulevards (>= 12 m × 12 m). Emitted once per junction by the vertical
  // (acrossX) road so intersecting roads never duplicate junction-interior markings.
  if (!preview && network && acrossX) {
    const ownedJunctions = new Set<number>()
    for (const side of roadJunctionSides(network)) {
      if (side.road !== r.id) continue
      const j = network.junctions[side.junction]
      if (!j.uncontrolled && j.z === r.z && (j.x1 - j.x0) >= 11.9 && (j.y1 - j.y0) >= 11.9) {
        ownedJunctions.add(side.junction)
      }
    }
    for (const jIdx of ownedJunctions) {
      const seenConnectors = new Set<string>()
      for (const e of network.edges) {
        if (e.junction !== jIdx || !e.control) continue
        // Only draw guide arcs for left turns (classic Chinese 路口左转导向线).
        const exit = e.next.length ? network.edges[e.next[0]] : null
        if (!exit || e.axis === exit.axis) continue
        const cross = (e.axis ? -1 : 1) * e.sign * exit.sign
        if (cross <= 0) continue // skip tight right turns
        const key = `${e.start[0].toFixed(2)},${e.start[1].toFixed(2)}->${e.end[0].toFixed(2)},${e.end[1].toFixed(2)}`
        if (seenConnectors.has(key)) continue
        seenConnectors.add(key)
        // GB 5768.3 white 路口导向线 connects same-direction lane dividers (outer/right
        // edge of the left-turn lane: +laneWidth/2 to driver's right), creating clean
        // sweeping quarter-arcs that continue directly from the white 导向车道线.
        const shiftRight = laneWidth * 0.5
        const samples = 32
        const pts: Array<[number, number]> = []
        const cum: number[] = [0]
        for (let s = 0; s <= samples; s++) {
          const t = s / samples
          const u = 1 - t
          const px = u * u * e.start[0] + 2 * u * t * e.control[0] + t * t * e.end[0]
          const py = u * u * e.start[1] + 2 * u * t * e.control[1] + t * t * e.end[1]
          const tx = 2 * (u * (e.control[0] - e.start[0]) + t * (e.end[0] - e.control[0]))
          const ty = 2 * (u * (e.control[1] - e.start[1]) + t * (e.end[1] - e.control[1]))
          const tLen = Math.hypot(tx, ty) || 1
          // Driver's right normal = (+ty, -tx) / tLen.
          const gx = px + (ty / tLen) * shiftRight
          const gy = py + (-tx / tLen) * shiftRight
          pts.push([gx, gy])
          if (s > 0) cum.push(cum[s - 1]! + Math.hypot(gx - pts[s - 1]![0], gy - pts[s - 1]![1]))
        }
        const total = cum[samples]!
        const dash = 0.90, gap = 0.90, pitch = dash + gap
        const sampleAt = (dist: number): [number, number] => {
          for (let s = 1; s <= samples; s++) {
            if (cum[s]! >= dist) {
              const seg = cum[s]! - cum[s - 1]!
              const f = seg > 1e-5 ? (dist - cum[s - 1]!) / seg : 0
              return [
                pts[s - 1]![0] + (pts[s]![0] - pts[s - 1]![0]) * f,
                pts[s - 1]![1] + (pts[s]![1] - pts[s - 1]![1]) * f,
              ]
            }
          }
          return pts[samples]!
        }
        for (let d = 1.0; d < total - 1.0; d += pitch) {
          const d0 = d, d1 = Math.min(total - 1.0, d + dash)
          if (d1 - d0 < 0.35) continue
          const dm = (d0 + d1) * 0.5
          const [x0, y0] = sampleAt(d0)
          const [xm, ym] = sampleAt(dm)
          const [x1, y1] = sampleAt(d1)
          guideArcs.push(
            { x0, y0, x1: xm, y1: ym, width: 0.13 },
            { x0: xm, y0: ym, x1, y1, width: 0.13 },
          )
        }
      }
    }
  }

  // 1. Longitudinal road markings (GB 5768.3).
  const edgeIntervals = (across: number): Interval[] =>
    roadInkIntervals(r, neighbours, across, ROAD_JUNCTION_MARGIN)
  const interiorIntervals = (across: number): Interval[] =>
    subtractIntervals(edgeIntervals(across), interiorJunctionCuts)

  for (const edgeAcross of [ROAD_EDGE_INSET, width - ROAD_EDGE_INSET]) {
    for (const [lo, hi] of edgeIntervals(edgeAcross)) {
      if (hi - lo > 0.05) whiteStrips.push({ across: edgeAcross, lo, hi, width: ROAD_LINE_WIDTH })
    }
  }

  for (let lane = 1; lane < lanes; lane++) {
    if (r.cfg.direction === 'two-way' && lane === lanes / 2) {
      if (lanes >= 4) {
        // GB 5768.3 double solid yellow centreline (双黄实线) for 4+ lane two-way roads.
        for (const offset of [-ROAD_DOUBLE_YELLOW_OFFSET, ROAD_DOUBLE_YELLOW_OFFSET]) {
          const across = width / 2 + offset
          for (const [lo, hi] of interiorIntervals(across)) {
            if (hi - lo > 0.05) yellowStrips.push({ across, lo, hi, width: ROAD_DOUBLE_YELLOW_WIDTH })
          }
        }
      } else {
        // GB 5768.3 single yellow centreline (单黄线) for 2-lane two-way roads:
        // solid near controlled intersections or short blocks, 2m/4m dashed mid-block.
        const across = width / 2
        const baseSpans = interiorIntervals(across)
        const solidSpans = intersectIntervals(baseSpans, mergedSolidAll)
        for (const [lo, hi] of solidSpans) {
          yellowStrips.push({ across, lo, hi, width: ROAD_LINE_WIDTH })
        }
        const openSpans = subtractIntervals(baseSpans, mergedSolidAll)
        const dashedSpans: Interval[] = []
        for (const [lo, hi] of openSpans) {
          if (hi - lo < ROAD_SINGLE_YELLOW_DASH_MIN_SPAN) {
            yellowStrips.push({ across, lo, hi, width: ROAD_LINE_WIDTH })
          } else {
            dashedSpans.push([lo, hi])
          }
        }
        emitDashed(yellowStrips, across, ROAD_LINE_WIDTH, dashedSpans, worldOrigin)
      }
    } else {
      // Same-direction lane divider: solid 导向车道线 on controlled arriving approaches,
      // GB 5768.3 2 m / 4 m white dashes everywhere else.
      const across = lane * laneWidth
      const baseSpans = interiorIntervals(across)
      const solidMask = r.cfg.direction === 'two-way'
        ? (lane < lanes / 2 ? mergedSolidLow : mergedSolidHigh)
        : mergedSolidAll
      const solidSpans = intersectIntervals(baseSpans, solidMask)
      for (const [lo, hi] of solidSpans) {
        whiteStrips.push({ across, lo, hi, width: ROAD_LINE_WIDTH })
      }
      const dashedSpans = subtractIntervals(baseSpans, solidMask)
      emitDashed(whiteStrips, across, ROAD_LINE_WIDTH, dashedSpans, worldOrigin)
    }
  }

  // 2. Granite curbstones, barrier-free crosswalk ramps, and approach no-parking stripes.
  const curbSides: Array<{ across: number; noPark: Interval[] }> = [
    { across: ROAD_CURB_WIDTH / 2, noPark: mergedNoParkLow },
    { across: width - ROAD_CURB_WIDTH / 2, noPark: mergedNoParkHigh },
  ]
  for (const side of curbSides) {
    const rawSpans = roadInkIntervals(r, neighbours, side.across, 0)
    const rampSpans = intersectIntervals(rawSpans, mergedMouths)
    for (const [lo, hi] of rampSpans) {
      curbs.push({ across: side.across, lo, hi, width: ROAD_CURB_WIDTH, kind: 'ramp' })
    }
    const raisedSpans = subtractIntervals(rawSpans, mergedMouths)
    const noParkSpans = intersectIntervals(raisedSpans, side.noPark)
    for (const [lo, hi] of noParkSpans) {
      // Alternating 0.75 m yellow / charcoal no-parking curb blocks (禁停黄黑路缘石).
      const step = 0.75
      let cursor = lo
      let index = Math.floor((worldOrigin + lo) / step)
      while (cursor < hi - 0.02) {
        const next = Math.min(hi, cursor + step)
        curbs.push({
          across: side.across,
          lo: cursor,
          hi: next,
          width: ROAD_CURB_WIDTH,
          kind: (index & 1) === 0 ? 'no-parking-yellow' : 'no-parking-black',
        })
        cursor = next
        index++
      }
    }
    const graniteSpans = subtractIntervals(raisedSpans, side.noPark)
    for (const [lo, hi] of graniteSpans) {
      curbs.push({ across: side.across, lo, hi, width: ROAD_CURB_WIDTH, kind: 'granite' })
    }
  }

  if (preview) {
    return {
      whiteStrips, yellowStrips, guideArcs, curbs, crosswalks, stopLines, arrows, diamonds, signals,
      pedestrianSignals, streetLamps, wheelTracks, brakingPads, patches, cracks, manholes, drainGrates,
    }
  }

  // 3. Lane-aligned tire wheel tracks (车辙轮迹), clipped clear of controlled intersections.
  for (let lane = 0; lane < lanes; lane++) {
    const centre = (lane + 0.5) * laneWidth
    const trackOffset = Math.min(0.74, laneWidth * 0.25)
    const trackWidth = Math.min(0.50, laneWidth * 0.17)
    const spans = subtractIntervals(roadInkIntervals(r, neighbours, centre, 0.25), interiorJunctionTightCuts)
    for (const [lo, hi] of spans) {
      if (hi - lo < 1.5) continue
      wheelTracks.push(
        { across: centre - trackOffset, lo, hi, width: trackWidth, strength: 1 },
        { across: centre + trackOffset, lo, hi, width: trackWidth, strength: 1 },
      )
    }
  }

  // 4. Roadside gutter stormwater drain grates (路边雨水篦子).
  const grateSpacing = 16
  for (const sideIdx of [0, 1]) {
    const across = sideIdx === 0 ? ROAD_CURB_WIDTH + 0.22 : width - ROAD_CURB_WIDTH - 0.22
    const spans = roadInkIntervals(r, neighbours, across, ROAD_JUNCTION_MARGIN + 0.8)
    const firstBucket = Math.floor((worldOrigin - 4) / grateSpacing)
    const lastBucket = Math.ceil((worldOrigin + length + 4) / grateSpacing)
    for (let b = firstBucket; b <= lastBucket; b++) {
      // Stagger slightly between left and right curbs for realistic municipal layout.
      const along = b * grateSpacing + (sideIdx === 0 ? 4.5 : 8.5) - worldOrigin
      if (along < 1.2 || along > length - 1.2) continue
      if (!containsInIntervals(spans, along - 0.5, along + 0.5)) continue
      drainGrates.push({ across, along, acrossSize: 0.36, alongSize: 0.68 })
    }
  }

  // Safe interior carriageway spans (clear of crossings, T-junction boxes, crosswalks
  // and stop lines) for repair patches, tar-sealed cracks, and municipal utility covers.
  const openMidSpans = subtractIntervals(
    roadInkIntervals(r, neighbours, width / 2, ROAD_JUNCTION_MARGIN + 1.2),
    interiorDetailCuts,
  )
  const crossBucket = Math.round((worldCross + width / 2) / 4)

  // 5. Concrete utility patches (including cross-lane utility trench restorations) &
  //    dark fresh-asphalt mill-and-fill patches (CJJ 36 方补).
  const patchStep = 15
  const firstPatch = Math.floor((worldOrigin - 6) / patchStep)
  const lastPatch = Math.ceil((worldOrigin + length + 6) / patchStep)
  for (let b = firstPatch; b <= lastPatch; b++) {
    const key = `patch:${r.z}:${acrossX ? 1 : 0}:${crossBucket}:${b}`
    const roll = hashFloat(key)
    if (roll > 0.66) continue
    const isConcrete = roll < 0.34
    const isTrench = isConcrete && roll < 0.14 && width >= 6
    const laneIdx = Math.floor(hashFloat(key + ':lane') * Math.max(1, lanes))
    const laneCentre = (laneIdx + 0.5) * laneWidth
    const alongWorld = b * patchStep + 3.0 + hashFloat(key + ':al') * (patchStep - 6.0)
    const along = alongWorld - worldOrigin
    const acrossSize = isTrench
      ? Math.min(width - 1.2, Math.max(2.6, laneWidth * (lanes >= 4 ? 1.8 : 1.35)))
      : isConcrete
        ? Math.min(width - 1.4, 1.25 + hashFloat(key + ':aw') * 1.05)
        : Math.min(laneWidth - 0.35, 1.45 + hashFloat(key + ':aw') * 1.15)
    const alongSize = isTrench
      ? 0.95 + hashFloat(key + ':ah') * 0.45
      : isConcrete
        ? 1.35 + hashFloat(key + ':ah') * 1.65
        : 2.0 + hashFloat(key + ':ah') * 2.1
    const jitter = (hashFloat(key + ':ac') - 0.5) * Math.max(0, laneWidth - acrossSize - 0.2)
    const across = Math.max(0.55 + acrossSize / 2, Math.min(width - 0.55 - acrossSize / 2, laneCentre + jitter))
    if (along - alongSize / 2 < 1.0 || along + alongSize / 2 > length - 1.0) continue
    const laneSpans = subtractIntervals(
      roadInkIntervals(r, neighbours, across, ROAD_JUNCTION_MARGIN + 1.4),
      interiorDetailCuts,
    )
    if (!containsInIntervals(laneSpans, along - alongSize / 2, along + alongSize / 2)) continue
    patches.push({
      across,
      along,
      acrossSize,
      alongSize,
      kind: isConcrete ? 'concrete' : 'asphalt',
      tone: hashFloat(key + ':tone'),
    })
  }

  // 6. Tar-sealed asphalt cracks (沥青灌缝).
  const crackStep = 14
  const firstCrack = Math.floor((worldOrigin - 4) / crackStep)
  const lastCrack = Math.ceil((worldOrigin + length + 4) / crackStep)
  for (let b = firstCrack; b <= lastCrack; b++) {
    const key = `crack:${r.z}:${acrossX ? 1 : 0}:${crossBucket}:${b}`
    if (hashFloat(key) > 0.56) continue
    const startAlong = b * crackStep + 2.5 + hashFloat(key + ':y') * (crackStep - 5.0) - worldOrigin
    if (!containsInIntervals(openMidSpans, startAlong - 1.2, startAlong + 2.8)) continue
    const startAcross = 0.75 + hashFloat(key + ':x') * Math.max(0.5, width - 1.5)
    // Skip cracks starting inside a freshly mill-and-fill asphalt patch.
    if (patches.some(p => p.kind === 'asphalt' &&
      Math.abs(p.across - startAcross) < p.acrossSize / 2 + 0.3 &&
      Math.abs(p.along - startAlong) < p.alongSize / 2 + 0.3)) continue
    const dirAcross = hashFloat(key + ':dir') < 0.5 ? 1 : -1
    const segs = 3 + (roadHash(key + ':n') % 3)
    let curA = startAcross
    let curL = startAlong
    for (let s = 0; s < segs; s++) {
      const nextA = Math.max(0.45, Math.min(width - 0.45, curA + dirAcross * (0.45 + hashFloat(`${key}:da:${s}`) * 0.75)))
      const nextL = curL + (hashFloat(`${key}:dl:${s}`) - 0.35) * 0.95
      if (!containsInIntervals(openMidSpans, Math.min(curL, nextL), Math.max(curL, nextL))) break
      if (Math.hypot(nextA - curA, nextL - curL) > 0.15) {
        const [x0, y0] = roadPoint(r, curA, curL)
        const [x1, y1] = roadPoint(r, nextA, nextL)
        cracks.push({ x0, y0, x1, y1, width: 0.042 })
      }
      curA = nextA
      curL = nextL
    }
  }

  const hitsArrowKeepout = (across: number, along: number, pad: number): boolean => {
    const lane = Math.min(lanes - 1, Math.max(0, Math.floor(across / laneWidth)))
    for (const k of arrowKeepouts) {
      if (k.lane === lane && along + pad >= k.lo && along - pad <= k.hi) return true
    }
    return false
  }

  // 7. Circular municipal cast-iron manhole covers (Φ720 mm + concrete collar)
  //    and rectangular telecom/power utility handhole covers.
  const manholeStep = 20
  const firstManhole = Math.floor((worldOrigin - 4) / manholeStep)
  const lastManhole = Math.ceil((worldOrigin + length + 4) / manholeStep)
  for (let b = firstManhole; b <= lastManhole; b++) {
    const key = `manhole:${r.z}:${acrossX ? 1 : 0}:${crossBucket}:${b}`
    const roll = hashFloat(key)
    if (roll > 0.72) continue
    const along = b * manholeStep + 5.5 + hashFloat(key + ':al') * (manholeStep - 11.0) - worldOrigin
    if (along < 2.0 || along > length - 2.0) continue
    const laneIdx = roadHash(key + ':lane') % Math.max(1, lanes)
    const sideOffset = (roadHash(key + ':side') & 1) === 0 ? -0.55 : 0.55
    let across = (laneIdx + 0.5) * laneWidth + sideOffset
    // Keep clear of curbs and the two-way yellow centreline.
    across = Math.max(1.05, Math.min(width - 1.05, across))
    if (r.cfg.direction === 'two-way' && Math.abs(across - width / 2) < 0.78) {
      across = across < width / 2 ? width / 2 - 0.85 : width / 2 + 0.85
    }
    if (across < 0.9 || across > width - 0.9) continue
    if (hitsArrowKeepout(across, along, 0.85)) continue
    if (patches.some(p => Math.abs(p.across - across) < p.acrossSize / 2 + 0.65 && Math.abs(p.along - along) < p.alongSize / 2 + 0.65)) continue
    const spans = subtractIntervals(
      roadInkIntervals(r, neighbours, across, ROAD_JUNCTION_MARGIN + 1.4),
      interiorDetailCuts,
    )
    if (!containsInIntervals(spans, along - 0.8, along + 0.8)) continue
    const [x, y] = roadPoint(r, across, along)
    const hasConcreteCollar = hashFloat(key + ':collar') < 0.58
    manholes.push({
      across,
      along,
      x,
      y,
      kind: 'round',
      hasConcreteCollar,
      collarAcross: 1.12,
      collarAlong: 1.12,
      coverAcross: 0.74,
      coverAlong: 0.74,
      rot: hashFloat(key + ':rot') * Math.PI * 2,
    })
  }

  const rectStep = 34
  const firstRect = Math.floor((worldOrigin - 6) / rectStep)
  const lastRect = Math.ceil((worldOrigin + length + 6) / rectStep)
  for (let b = firstRect; b <= lastRect; b++) {
    const key = `handhole:${r.z}:${acrossX ? 1 : 0}:${crossBucket}:${b}`
    if (hashFloat(key) > 0.50) continue
    const along = b * rectStep + 14.0 + hashFloat(key + ':al') * (rectStep - 20.0) - worldOrigin
    if (along < 2.2 || along > length - 2.2) continue
    const side = (roadHash(key + ':s') & 1) === 0
    const across = side ? 0.96 : width - 0.96
    if (across < 0.75 || across > width - 0.75) continue
    if (hitsArrowKeepout(across, along, 0.9)) continue
    if (manholes.some(m => Math.hypot(m.across - across, m.along - along) < 1.9)) continue
    const spans = subtractIntervals(
      roadInkIntervals(r, neighbours, across, ROAD_JUNCTION_MARGIN + 1.4),
      interiorDetailCuts,
    )
    if (!containsInIntervals(spans, along - 0.9, along + 0.9)) continue
    const [x, y] = roadPoint(r, across, along)
    manholes.push({
      across,
      along,
      x,
      y,
      kind: 'rect',
      hasConcreteCollar: true,
      collarAcross: 0.88,
      collarAlong: 1.24,
      coverAcross: 0.64,
      coverAlong: 0.98,
      rot: 0,
    })
  }

  // 8. Roadside municipal street lamps (市政单臂路灯, CJJ 45):
  //    staggered on narrow 1–2 lane streets, opposite pairs on 3+ lane avenues,
  //    aligned to world coordinates and kept clear of intersections, crosswalks, and signals.
  const lampPitch = ROAD_STREET_LAMP_PITCH
  const firstLamp = Math.floor((worldOrigin - 4) / lampPitch)
  const lastLamp = Math.ceil((worldOrigin + length + 4) / lampPitch)
  const nearSignal = (x: number, y: number): boolean => {
    for (const s of signals) {
      if (Math.hypot(x - (s.x + 0.5), y - (s.y + 0.5)) < 3.5) return true
    }
    for (const p of pedestrianSignals) {
      if (Math.hypot(x - (p.x + 0.5), y - (p.y + 0.5)) < 3.5) return true
    }
    return false
  }
  for (const sideIdx of [0, 1]) {
    const curbAcross = sideIdx === 0 ? ROAD_CURB_WIDTH / 2 : width - ROAD_CURB_WIDTH / 2
    const curbSpans = subtractIntervals(
      roadInkIntervals(r, neighbours, curbAcross, ROAD_JUNCTION_MARGIN + 0.8),
      mergedMouths,
    )
    const poleAcross = sideIdx === 0 ? -ROAD_STREET_LAMP_SETBACK : width + ROAD_STREET_LAMP_SETBACK
    const rot = acrossX ? (sideIdx === 0 ? 1 : 3) : (sideIdx === 0 ? 2 : 0)
    const phase = lanes <= 2 ? (sideIdx === 0 ? lampPitch * 0.5 : 0) : lampPitch * 0.5
    for (let b = firstLamp; b <= lastLamp; b++) {
      const along = b * lampPitch + phase - worldOrigin
      if (along < 2.0 || along > length - 2.0) continue
      if (!containsInIntervals(curbSpans, along - 1.2, along + 1.2)) continue
      const [x, y] = roadPoint(r, poleAcross, along)
      if (nearSignal(x, y)) continue
      streetLamps.push({
        key: `lamp:${sideIdx}:${b}`,
        x,
        y,
        rot,
      })
    }
  }

  // Filter out player-deleted auto-generated fixtures after lamp keepout checks so
  // removing a traffic signal never causes a street lamp to spawn in its place.
  // When auto-generated fixtures are disabled on this road, suppress all signals and lamps.
  const autoFixtures = r.cfg.autoFixtures !== false
  const removed = r.cfg.removedFixtures?.length ? new Set(r.cfg.removedFixtures) : null
  const finalSignals = !autoFixtures ? [] : removed ? signals.filter(s => !removed.has(s.fixtureKey)) : signals
  const finalPedestrianSignals = !autoFixtures ? [] : removed ? pedestrianSignals.filter(p => !removed.has(p.fixtureKey)) : pedestrianSignals
  const finalStreetLamps = !autoFixtures ? [] : removed ? streetLamps.filter(l => !removed.has(l.key)) : streetLamps

  return {
    whiteStrips,
    yellowStrips,
    guideArcs,
    curbs,
    crosswalks,
    stopLines,
    arrows,
    diamonds,
    signals: finalSignals,
    pedestrianSignals: finalPedestrianSignals,
    streetLamps: finalStreetLamps,
    wheelTracks,
    brakingPads,
    patches,
    cracks,
    manholes,
    drainGrates,
  }
}
