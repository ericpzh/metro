// Pure deterministic Chinese urban road markings (GB 5768.3) and municipal
// street-surface detail planner (CJJ 36 / GB/T 23858). Shared layout oracle
// for Web (`RoadModel.ts`) and Unity (`StationRoadDetails.cs`).
// Zero Three.js, zero DOM, zero passenger RNG consumption.

import { ROAD_CROSSWALK_DEPTH } from './constants.ts'
import type { Module } from './types.ts'
import {
  roadClipSegmentToPolygon,
  roadFrame,
  roadHash,
  roadInkIntervals,
  roadLayout,
  roadLocalCoords,
  roadPoint,
  roadTrimBounds,
  type Road,
} from './roads.ts'
import { roadEdgeMovements, roadJunctionSides, type RoadNetwork } from './roadNetwork.ts'
import { roadTurn2D, type RoadTurn } from './roadLaneMovements.ts'
import { roadApproachTrafficLightVariant, type TrafficLightVariant } from './trafficLights.ts'
import { createCentredParkedVehicle, PARKING_CAR_POOL, parkingHash, parkingRoadEdgeIntervals } from './parkingLot.ts'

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
  /** Exact travel heading angle in radians (0 = +Y, -π/2 = +X); omitted on aligned roads. */
  angleRad?: number
}

export interface RoadDiamondPlan {
  lane: number
  sign: number
  axis: boolean
  x: number
  y: number
  scale: number
  /** Exact travel heading angle in radians (0 = +Y, -π/2 = +X); omitted on aligned roads. */
  angleRad?: number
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

export interface RoadParkingBay {
  x: number
  y: number
  angleDeg: number
  sideIdx: 0 | 1
}

export interface RoadCurbPolyline {
  outer: Array<[number, number]>
  inner: Array<[number, number]>
}

export interface RoadBendJointPlan {
  cx: number
  cy: number
  /** Starting angle on outer arc (radians, CCW from +X). */
  startAngle: number
  /** Signed sweep angle from arm A outer edge to arm B outer edge (radians). */
  sweepAngle: number
  radiusA: number
  radiusB: number
  edgeInsetA: number
  edgeInsetB: number
  /** Emit a small double-yellow corner arc when a 4+ lane two-way road bends. */
  doubleYellow: boolean
  /** Optional smooth pulled-back transition fan when widths differ across the outer bend. */
  anchorX?: number
  anchorY?: number
  baseTri?: [number, number, number, number, number, number]
  outerPoints?: Array<[number, number]>
  innerPoints?: Array<[number, number]>
  edgePoints?: Array<[number, number]>
  /** Exterior granite curb sub-polylines clipped clear of all overlapping road decks. */
  curbSegments?: RoadCurbPolyline[]
  /** Exterior white edge-line sub-polylines clipped clear of all overlapping road decks. */
  edgeSegments?: Array<Array<[number, number]>>
}

/** Smooth C1 width-transition fill for unequal-width inner corners and collinear width steps. */
export interface RoadTaperJointPlan {
  anchorX: number
  anchorY: number
  outerPoints: Array<[number, number]>
  innerPoints: Array<[number, number]>
  edgePoints: Array<[number, number]>
  /** Exterior granite curb sub-polylines clipped clear of all overlapping road decks. */
  curbSegments?: RoadCurbPolyline[]
  /** Exterior white edge-line sub-polylines clipped clear of all overlapping road decks. */
  edgeSegments?: Array<Array<[number, number]>>
}

export interface RoadPlan {
  deckLo: number
  deckHi: number
  bendJoints: RoadBendJointPlan[]
  taperJoints: RoadTaperJointPlan[]
  whiteStrips: RoadStrip[]
  yellowStrips: RoadStrip[]
  bikeLanes: RoadStrip[]
  roadsideParkingBays: RoadParkingBay[]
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
  const frame = roadFrame(r)
  const { aligned, acrossX, width, length, lanes, laneWidth, roadside, shoulder, carriageStart, carriageEnd } = roadLayout(r)
  const trim = roadTrimBounds(r, neighbours)
  const deckLo = trim.lo
  const deckHi = trim.hi
  const worldOrigin = aligned ? (acrossX ? r.y : r.x) : (frame.originX * frame.alongX + frame.originY * frame.alongY)
  const worldCross = aligned ? (acrossX ? r.x : r.y) : (frame.originX * frame.acrossVecX + frame.originY * frame.acrossVecY)
  const inkTrimLo = !aligned || trim.lo > 1e-6 || trim.hi < length - 1e-6 ? deckLo : undefined
  const inkTrimHi = inkTrimLo !== undefined ? deckHi : undefined
  const ink = (across: number, margin = 0): Interval[] =>
    roadInkIntervals(r, neighbours, across, margin, inkTrimLo, inkTrimHi)

  const bendJoints: RoadBendJointPlan[] = []
  const taperJoints: RoadTaperJointPlan[] = []
  const taperCutLow: Interval[] = []
  const taperCutHigh: Interval[] = []
  const whiteStrips: RoadStrip[] = []
  const yellowStrips: RoadStrip[] = []
  const bikeLanes: RoadStrip[] = []
  const roadsideParkingBays: RoadParkingBay[] = []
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

  // Precompute trimmed slabs of all roads on this elevation for exact curb/edge clipping.
  const sameLevelSlabs: Array<{
    road: Road
    frame: ReturnType<typeof roadFrame>
    trim: ReturnType<typeof roadTrimBounds>
  }> = []
  const seenSlabIds = new Set<string>()
  sameLevelSlabs.push({ road: r, frame, trim })
  seenSlabIds.add(r.id)
  for (const m of neighbours) {
    if (m.type !== 'road' || m.z !== r.z || seenSlabIds.has(m.id)) continue
    seenSlabIds.add(m.id)
    sameLevelSlabs.push({ road: m, frame: roadFrame(m), trim: roadTrimBounds(m, neighbours) })
  }

  const clipSegToSlab = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    slab: (typeof sameLevelSlabs)[number],
    inset: number,
  ): [number, number] | null => {
    const sf = slab.frame
    const uMin = inset, uMax = sf.width - inset
    const vMin = slab.trim.lo + inset, vMax = slab.trim.hi - inset
    if (uMax <= uMin || vMax <= vMin) return null
    const [u0, v0] = roadLocalCoords(sf, ax, ay)
    const [u1, v1] = roadLocalCoords(sf, bx, by)
    let t0 = 0, t1 = 1
    const axes: ReadonlyArray<[number, number, number, number]> = [
      [u0, u1, uMin, uMax],
      [v0, v1, vMin, vMax],
    ]
    for (const [s, e, lo, hi] of axes) {
      const d = e - s
      if (Math.abs(d) < 1e-12) {
        if (s < lo || s > hi) return null
      } else {
        const a = (lo - s) / d, b = (hi - s) / d
        t0 = Math.max(t0, Math.min(a, b))
        t1 = Math.min(t1, Math.max(a, b))
      }
    }
    return t1 > t0 + 1e-5 ? [t0, t1] : null
  }

  const clipPairedOutsideRoads = (
    outer: readonly [number, number][],
    inner: readonly [number, number][],
    inset = 0.05,
  ): RoadCurbPolyline[] => {
    const outSegs: RoadCurbPolyline[] = []
    const n = Math.min(outer.length, inner.length)
    for (let i = 0; i + 1 < n; i++) {
      const oa = outer[i]!, ob = outer[i + 1]!
      const ia = inner[i]!, ib = inner[i + 1]!
      let spans: Interval[] = [[0, 1]]
      for (const slab of sameLevelSlabs) {
        const cut = clipSegToSlab(oa[0], oa[1], ob[0], ob[1], slab, inset)
        if (!cut) continue
        spans = subtractIntervals(spans, [cut])
        if (!spans.length) break
      }
      for (const [t0, t1] of spans) {
        if (t1 - t0 < 1e-4) continue
        const po0: [number, number] = [oa[0] + (ob[0] - oa[0]) * t0, oa[1] + (ob[1] - oa[1]) * t0]
        const po1: [number, number] = [oa[0] + (ob[0] - oa[0]) * t1, oa[1] + (ob[1] - oa[1]) * t1]
        const pi0: [number, number] = [ia[0] + (ib[0] - ia[0]) * t0, ia[1] + (ib[1] - ia[1]) * t0]
        const pi1: [number, number] = [ia[0] + (ib[0] - ia[0]) * t1, ia[1] + (ib[1] - ia[1]) * t1]
        const last = outSegs.length ? outSegs[outSegs.length - 1]! : null
        if (last && Math.hypot(last.outer[last.outer.length - 1]![0] - po0[0], last.outer[last.outer.length - 1]![1] - po0[1]) < 1e-3) {
          last.outer.push(po1)
          last.inner.push(pi1)
        } else {
          outSegs.push({ outer: [po0, po1], inner: [pi0, pi1] })
        }
      }
    }
    return outSegs
  }

  const clipLineOutsideRoads = (
    pts: readonly [number, number][],
    inset = 0.03,
  ): Array<Array<[number, number]>> => {
    const outSegs: Array<Array<[number, number]>> = []
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!, b = pts[i + 1]!
      let spans: Interval[] = [[0, 1]]
      for (const slab of sameLevelSlabs) {
        const cut = clipSegToSlab(a[0], a[1], b[0], b[1], slab, inset)
        if (!cut) continue
        spans = subtractIntervals(spans, [cut])
        if (!spans.length) break
      }
      for (const [t0, t1] of spans) {
        if (t1 - t0 < 1e-4) continue
        const p0: [number, number] = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]
        const p1: [number, number] = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]
        const last = outSegs.length ? outSegs[outSegs.length - 1]! : null
        if (last && Math.hypot(last[last.length - 1]![0] - p0[0], last[last.length - 1]![1] - p0[1]) < 1e-3) {
          last.push(p1)
        } else {
          outSegs.push([p0, p1])
        }
      }
    }
    return outSegs
  }

  const sampleSmoothstepArc = (
    cx: number,
    cy: number,
    startAngle: number,
    sweepAngle: number,
    rA: number,
    rB: number,
    edgeInsetA: number,
    edgeInsetB: number,
  ) => {
    const steps = Math.max(12, Math.min(28, Math.ceil(Math.abs(sweepAngle) / 0.1)))
    const outerPoints: Array<[number, number]> = []
    const innerPoints: Array<[number, number]> = []
    const edgePoints: Array<[number, number]> = []
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const sm = t * t * (3 - 2 * t)
      const a = startAngle + sweepAngle * t
      const ca = Math.cos(a), sa = Math.sin(a)
      const rad = rA + (rB - rA) * sm
      const eInset = edgeInsetA + (edgeInsetB - edgeInsetA) * sm
      outerPoints.push([cx + ca * rad, cy + sa * rad])
      innerPoints.push([cx + ca * Math.max(0.05, rad - ROAD_CURB_WIDTH), cy + sa * Math.max(0.05, rad - ROAD_CURB_WIDTH)])
      edgePoints.push([cx + ca * Math.max(0.05, rad - eInset), cy + sa * Math.max(0.05, rad - eInset)])
    }
    return { outerPoints, innerPoints, edgePoints }
  }

  // Track every nearby joint deck fan (from r's nodes AND adjacent crossing nodes) so straight
  // curbs & edge lines never poke into another road's curved asphalt wedge.
  const nearbyJointFans: Array<{
    anchorX: number
    anchorY: number
    outerPoints: Array<[number, number]>
    baseTri?: [number, number, number, number, number, number]
  }> = []

  // Emit smooth outer corner wedges (reflex Δθ > π) and C1 inner/collinear width tapers
  // at any trimmed node — covers 2-arm bends, 3-arm curved T/Y junctions, N-arm oblique
  // intersections, and unequal-width higher-lane transitions (12 m ↔ 18 m / 24 m).
  const hasAnyAngledSlab = sameLevelSlabs.some(s => !s.frame.aligned)
  if (hasAnyAngledSlab) {
    const nearNode = (a: readonly [number, number], b: readonly [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05
    const isPlaced = neighbours.some(m => m.type === 'road' && m.id === r.id)
    const candidateEnds: Array<[number, number]> = []
    const seenEndKeys = new Set<string>()
    const addCandidateEnd = (pt: readonly [number, number]) => {
      const k = `${Math.round(pt[0] * 20)},${Math.round(pt[1] * 20)}`
      if (seenEndKeys.has(k)) return
      seenEndKeys.add(k)
      candidateEnds.push([pt[0], pt[1]])
    }
    if (trim.trimFrom) addCandidateEnd(frame.from)
    if (trim.trimTo) addCandidateEnd(frame.to)
    // Also inspect trimmed endpoints of nearby roads overlapping r's padded bounds so straight
    // curbs on through-roads clip cleanly against adjacent curved wedges.
    const pad = Math.max(frame.width, 24) + 4
    for (const slab of sameLevelSlabs) {
      if (slab.road.id === r.id) continue
      const sr = slab.road
      if (sr.x > r.x + r.w + pad || sr.x + sr.w < r.x - pad || sr.y > r.y + r.d + pad || sr.y + sr.d < r.y - pad) continue
      if (slab.trim.trimFrom) addCandidateEnd(slab.frame.from)
      if (slab.trim.trimTo) addCandidateEnd(slab.frame.to)
    }

    // Sample a C1 cubic Bézier outer curb curve along with exact inward-offset inner curb and white edge line.
    const sampleCubic = (
      p0: readonly [number, number],
      p1: readonly [number, number],
      p2: readonly [number, number],
      p3: readonly [number, number],
      t0x: number,
      t0y: number,
      t1x: number,
      t1y: number,
      edgeInset0: number,
      edgeInset1: number,
      segments = 12,
    ) => {
      const outerPoints: Array<[number, number]> = []
      const innerPoints: Array<[number, number]> = []
      const edgePoints: Array<[number, number]> = []
      for (let s = 0; s <= segments; s++) {
        const t = s / segments
        const u = 1 - t
        const px = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0]
        const py = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
        let tx: number, ty: number
        if (s === 0) {
          tx = t0x; ty = t0y
        } else if (s === segments) {
          tx = t1x; ty = t1y
        } else {
          tx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0])
          ty = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1])
          const tl = Math.hypot(tx, ty)
          if (tl > 1e-6) { tx /= tl; ty /= tl } else { tx = t0x; ty = t0y }
        }
        // Curve runs CCW around the road interior, so left normal (-ty, tx) always points inward.
        const inX = -ty, inY = tx
        const sm = t * t * (3 - 2 * t)
        const eInset = edgeInset0 + (edgeInset1 - edgeInset0) * sm
        outerPoints.push([px, py])
        innerPoints.push([px + inX * ROAD_CURB_WIDTH, py + inY * ROAD_CURB_WIDTH])
        edgePoints.push([px + inX * eInset, py + inY * eInset])
      }
      return { outerPoints, innerPoints, edgePoints }
    }

    const recordArmCut = (
      armRoad: Road,
      pt: readonly [number, number],
      dx: number,
      dy: number,
      nx: number,
      ny: number,
      dist: number,
    ) => {
      if (armRoad.id !== r.id || dist <= 0.02) return
      const [, a0] = roadLocalCoords(frame, pt[0], pt[1])
      const [, a1] = roadLocalCoords(frame, pt[0] + dx * dist, pt[1] + dy * dist)
      const lo = Math.min(a0, a1), hi = Math.max(a0, a1)
      const dot = nx * frame.acrossVecX + ny * frame.acrossVecY
      if (dot >= 0) taperCutHigh.push([lo, hi])
      else taperCutLow.push([lo, hi])
    }

    const armAvailLen = (armRoad: Road, pt: readonly [number, number], dx: number, dy: number): number => {
      const af = roadFrame(armRoad)
      const aTrim = roadTrimBounds(armRoad, neighbours)
      const [, ptAlong] = roadLocalCoords(af, pt[0], pt[1])
      const dirSign = dx * af.alongX + dy * af.alongY >= 0 ? 1 : -1
      const endAlong = dirSign > 0 ? aTrim.hi : aTrim.lo
      let avail = Math.max(0, (endAlong - ptAlong) * dirSign) * 0.65
      if (network) {
        const [p0x, p0y] = roadPoint(armRoad, af.width * 0.5, 0)
        const [p1x, p1y] = roadPoint(armRoad, af.width * 0.5, af.length)
        for (const j of network.junctions) {
          if (j.uncontrolled || j.z !== armRoad.z) continue
          const jPoly = j.poly ?? [[j.x0, j.y0], [j.x1, j.y0], [j.x1, j.y1], [j.x0, j.y1]]
          const clipped = roadClipSegmentToPolygon(p0x, p0y, p1x, p1y, jPoly)
          if (!clipped) continue
          const jLo = clipped[0] * af.length
          const jHi = clipped[1] * af.length
          const distToJ = dirSign > 0 ? jLo - ptAlong : ptAlong - jHi
          if (distToJ > 0.5) {
            avail = Math.min(avail, Math.max(0, distToJ - (ROAD_JUNCTION_MARGIN + 1.8)))
          }
        }
      }
      return Math.max(0, avail)
    }

    for (const pt of candidateEnds) {
      interface ArmInfo {
        road: Road
        theta: number
        dx: number
        dy: number
        width: number
        edgeInset: number
        lanes: number
        twoWay: boolean
      }
      const arms: ArmInfo[] = []
      const pushArm = (road: Road, dx: number, dy: number) => {
        const len = Math.hypot(dx, dy)
        if (len < 1e-6) return
        const l = roadLayout(road)
        const ux = dx / len, uy = dy / len
        arms.push({
          road,
          theta: Math.atan2(uy, ux),
          dx: ux,
          dy: uy,
          width: l.width,
          edgeInset: l.shoulder > 0 ? l.carriageStart : ROAD_EDGE_INSET,
          lanes: l.lanes,
          twoWay: road.cfg.direction === 'two-way',
        })
      }
      const addRoadArms = (road: Road) => {
        const rf = roadFrame(road)
        const atFrom = nearNode(pt, rf.from)
        const atTo = nearNode(pt, rf.to)
        if (atFrom && atTo) return
        if (atFrom) {
          pushArm(road, rf.to[0] - rf.from[0], rf.to[1] - rf.from[1])
          return
        }
        if (atTo) {
          pushArm(road, rf.from[0] - rf.to[0], rf.from[1] - rf.to[1])
          return
        }
        // Through-road passing across pt contributes two opposite outgoing arms.
        const [u, v] = roadLocalCoords(rf, pt[0], pt[1])
        const rMin = Math.min(rf.fromAlong, rf.toAlong)
        const rMax = Math.max(rf.fromAlong, rf.toAlong)
        if (Math.abs(u - rf.width * 0.5) < 0.15 && v > rMin + 0.05 && v < rMax - 0.05) {
          pushArm(road, rf.alongX, rf.alongY)
          pushArm(road, -rf.alongX, -rf.alongY)
        }
      }
      addRoadArms(r)
      for (const m of neighbours) {
        if (m.type !== 'road' || m.id === r.id || m.z !== r.z) continue
        addRoadArms(m)
      }
      if (arms.length < 2) continue
      arms.sort((a, b) => a.theta - b.theta)
      for (let i = 0; i < arms.length; i++) {
        const armA = arms[i]!
        const armB = arms[(i + 1) % arms.length]!
        let delta = armB.theta - armA.theta
        if (delta <= 0) delta += Math.PI * 2
        if (roadFrame(armA.road).aligned && roadFrame(armB.road).aligned) continue
        const rA = armA.width * 0.5
        const rB = armB.width * 0.5
        const nAx = -armA.dy, nAy = armA.dx // left normal of armA (into CCW sector)
        const nBx = armB.dy, nBy = -armB.dx // right normal of armB (into CW sector)
        const a0x = pt[0] + nAx * rA, a0y = pt[1] + nAy * rA
        const b0x = pt[0] + nBx * rB, b0y = pt[1] + nBy * rB
        const owns = isPlaced
          ? armA.road.id === r.id
          : (armA.road.id === r.id || armB.road.id === r.id)

        if (delta > Math.PI + 0.03) {
          // Reflex outer sector: smooth circular arc (equal width) or C1 pulled-back flare (unequal width).
          const sweep = delta - Math.PI
          const widthDiff = Math.abs(rA - rB)
          const midArc = (rA + rB) * 0.5 * sweep
          let sBackA = 0, sBackB = 0
          if (widthDiff > 0.05) {
            const wantBack = Math.max(0, widthDiff * 1.6 - midArc * 0.5)
            if (wantBack > 0.25) {
              if (rA < rB) {
                sBackA = Math.min(armAvailLen(armA.road, pt, armA.dx, armA.dy), wantBack)
                if (sBackA > 0.25) recordArmCut(armA.road, pt, armA.dx, armA.dy, nAx, nAy, sBackA)
                else sBackA = 0
              } else {
                sBackB = Math.min(armAvailLen(armB.road, pt, armB.dx, armB.dy), wantBack)
                if (sBackB > 0.25) recordArmCut(armB.road, pt, armB.dx, armB.dy, nBx, nBy, sBackB)
                else sBackB = 0
              }
            }
          }
          const isNodeOnR = (trim.trimFrom && nearNode(pt, frame.from)) || (trim.trimTo && nearNode(pt, frame.to))
          const sampledArc = sBackA > 0 || sBackB > 0
            ? (() => {
              const p0: [number, number] = [a0x + armA.dx * sBackA, a0y + armA.dy * sBackA]
              const p3: [number, number] = [b0x + armB.dx * sBackB, b0y + armB.dy * sBackB]
              const chord = Math.hypot(p3[0] - p0[0], p3[1] - p0[1])
              const lA = sBackA > 0 ? Math.min(sBackA * 0.9, chord * 0.36) : Math.min(rA * (4 / 3) * Math.tan(sweep * 0.25), chord * 0.36)
              const lB = sBackB > 0 ? Math.min(sBackB * 0.9, chord * 0.36) : Math.min(rB * (4 / 3) * Math.tan(sweep * 0.25), chord * 0.36)
              const p1: [number, number] = [p0[0] - armA.dx * lA, p0[1] - armA.dy * lA]
              const p2: [number, number] = [p3[0] - armB.dx * lB, p3[1] - armB.dy * lB]
              return sampleCubic(p0, p1, p2, p3, -armA.dx, -armA.dy, armB.dx, armB.dy, armA.edgeInset, armB.edgeInset, 14)
            })()
            : sampleSmoothstepArc(pt[0], pt[1], armA.theta + Math.PI * 0.5, sweep, rA, rB, armA.edgeInset, armB.edgeInset)
          const fanAnchorX = (sBackA > 0 || sBackB > 0) ? (sBackA > 0 ? a0x : b0x) : pt[0]
          const fanAnchorY = (sBackA > 0 || sBackB > 0) ? (sBackA > 0 ? a0y : b0y) : pt[1]
          const fanBaseTri: [number, number, number, number, number, number] | undefined =
            (sBackA > 0 || sBackB > 0) ? [pt[0], pt[1], a0x, a0y, b0x, b0y] : undefined
          nearbyJointFans.push({
            anchorX: fanAnchorX,
            anchorY: fanAnchorY,
            outerPoints: sampledArc.outerPoints,
            baseTri: fanBaseTri,
          })
          if (!isNodeOnR || !owns) continue
          const ptInControlled = network ? network.junctions.some(j => {
            if (j.uncontrolled || j.z !== r.z) return false
            const jPoly = j.poly ?? [[j.x0, j.y0], [j.x1, j.y0], [j.x1, j.y1], [j.x0, j.y1]]
            for (let pi = 0; pi < jPoly.length; pi++) {
              const pa = jPoly[pi]!, pb = jPoly[(pi + 1) % jPoly.length]!
              if ((pb[0] - pa[0]) * (pt[1] - pa[1]) - (pb[1] - pa[1]) * (pt[0] - pa[0]) < -0.1) return false
            }
            return true
          }) : false
          const joint: RoadBendJointPlan = {
            cx: pt[0],
            cy: pt[1],
            startAngle: armA.theta + Math.PI * 0.5,
            sweepAngle: sweep,
            radiusA: rA,
            radiusB: rB,
            edgeInsetA: armA.edgeInset,
            edgeInsetB: armB.edgeInset,
            doubleYellow: !ptInControlled && arms.length === 2 && armA.twoWay && armA.lanes >= 4 && armB.twoWay && armB.lanes >= 4,
            curbSegments: clipPairedOutsideRoads(sampledArc.outerPoints, sampledArc.innerPoints, 0.05),
            edgeSegments: clipLineOutsideRoads(sampledArc.edgePoints, 0.03),
          }
          if (sBackA > 0 || sBackB > 0) {
            joint.anchorX = fanAnchorX
            joint.anchorY = fanAnchorY
            joint.baseTri = fanBaseTri
            joint.outerPoints = sampledArc.outerPoints
            joint.innerPoints = sampledArc.innerPoints
            joint.edgePoints = sampledArc.edgePoints
          }
          bendJoints.push(joint)
          continue
        }

        // Non-reflex inner sector or collinear width transition: eliminate raw square cliffs when widths differ.
        if (Math.abs(rA - rB) <= 0.05) continue
        const isNodeOnRTaper = (trim.trimFrom && nearNode(pt, frame.from)) || (trim.trimTo && nearNode(pt, frame.to))
        const emitTaper = (anchorX: number, anchorY: number, sampled: ReturnType<typeof sampleCubic>) => {
          nearbyJointFans.push({ anchorX, anchorY, outerPoints: sampled.outerPoints })
          if (!isNodeOnRTaper || !owns) return
          taperJoints.push({
            anchorX,
            anchorY,
            ...sampled,
            curbSegments: clipPairedOutsideRoads(sampled.outerPoints, sampled.innerPoints, 0.05),
            edgeSegments: clipLineOutsideRoads(sampled.edgePoints, 0.03),
          })
        }
        const sinD = Math.sin(delta), cosD = Math.cos(delta)
        const isCollinear = Math.abs(Math.PI - delta) <= 0.05
        if (isCollinear) {
          if (rA > rB) {
            const avail = armAvailLen(armB.road, pt, armB.dx, armB.dy)
            const tTap = Math.min(avail, Math.max(2.0, (rA - rB) * 2.2))
            if (tTap < 0.8) continue
            recordArmCut(armB.road, pt, armB.dx, armB.dy, nBx, nBy, tTap)
            const p0: [number, number] = [a0x, a0y]
            const p3: [number, number] = [b0x + armB.dx * tTap, b0y + armB.dy * tTap]
            const l = tTap * 0.45
            const p1: [number, number] = [p0[0] - armA.dx * l, p0[1] - armA.dy * l]
            const p2: [number, number] = [p3[0] - armB.dx * l, p3[1] - armB.dy * l]
            emitTaper(b0x, b0y, sampleCubic(p0, p1, p2, p3, -armA.dx, -armA.dy, armB.dx, armB.dy, armA.edgeInset, armB.edgeInset, 12))
          } else {
            const avail = armAvailLen(armA.road, pt, armA.dx, armA.dy)
            const sTap = Math.min(avail, Math.max(2.0, (rB - rA) * 2.2))
            if (sTap < 0.8) continue
            recordArmCut(armA.road, pt, armA.dx, armA.dy, nAx, nAy, sTap)
            const p0: [number, number] = [a0x + armA.dx * sTap, a0y + armA.dy * sTap]
            const p3: [number, number] = [b0x, b0y]
            const l = sTap * 0.45
            const p1: [number, number] = [p0[0] - armA.dx * l, p0[1] - armA.dy * l]
            const p2: [number, number] = [p3[0] - armB.dx * l, p3[1] - armB.dy * l]
            emitTaper(a0x, a0y, sampleCubic(p0, p1, p2, p3, -armA.dx, -armA.dy, armB.dx, armB.dy, armA.edgeInset, armB.edgeInset, 12))
          }
          continue
        }
        if (sinD <= 0.05) continue
        const sStar = (rB + rA * cosD) / sinD
        const tStar = (rA + rB * cosD) / sinD
        if (sStar >= -0.02 && tStar >= -0.02) continue // curbs already intersect cleanly inside both decks
        if (sStar < -0.02) {
          // Arm A is wider and its cut corner A0 pokes past Arm B's right curb; smoothly taper into Arm B.
          const avail = armAvailLen(armB.road, pt, armB.dx, armB.dy)
          const tCut = cosD < -1e-4 ? Math.min(avail * 0.8, -rB * sinD / cosD) : 0
          const targetT = Math.min(tStar, Math.max(tCut + 2.5, (rA - rB) * 2.8))
          const tTap = Math.min(avail, Math.max(tCut + 1.2, targetT))
          if (tTap <= tCut + 0.15) continue
          recordArmCut(armB.road, pt, armB.dx, armB.dy, nBx, nBy, tTap)
          const qx = b0x + armB.dx * tCut, qy = b0y + armB.dy * tCut
          const p0: [number, number] = [a0x, a0y]
          const p3: [number, number] = [b0x + armB.dx * tTap, b0y + armB.dy * tTap]
          const vx = p3[0] - p0[0], vy = p3[1] - p0[1]
          const chord = Math.hypot(vx, vy)
          const d0 = vx * (-armA.dx) + vy * (-armA.dy)
          const d1 = vx * armB.dx + vy * armB.dy
          let p1: [number, number], p2: [number, number]
          if (d0 > 0.2 && d1 > 0.2) {
            const l0 = Math.min(chord * 0.40, d0 * 0.65)
            const l1 = Math.min(chord * 0.40, d1 * 0.65)
            p1 = [p0[0] - armA.dx * l0, p0[1] - armA.dy * l0]
            p2 = [p3[0] - armB.dx * l1, p3[1] - armB.dy * l1]
          } else {
            p1 = [p0[0] + vx / 3, p0[1] + vy / 3]
            p2 = [p0[0] + (vx * 2) / 3, p0[1] + (vy * 2) / 3]
          }
          emitTaper(qx, qy, sampleCubic(p0, p1, p2, p3, -armA.dx, -armA.dy, armB.dx, armB.dy, armA.edgeInset, armB.edgeInset, 12))
        } else if (tStar < -0.02) {
          // Arm B is wider and its cut corner B0 pokes past Arm A's left curb; smoothly taper into Arm A.
          const avail = armAvailLen(armA.road, pt, armA.dx, armA.dy)
          const sCut = cosD < -1e-4 ? Math.min(avail * 0.8, -rA * sinD / cosD) : 0
          const targetS = Math.min(sStar, Math.max(sCut + 2.5, (rB - rA) * 2.8))
          const sTap = Math.min(avail, Math.max(sCut + 1.2, targetS))
          if (sTap <= sCut + 0.15) continue
          recordArmCut(armA.road, pt, armA.dx, armA.dy, nAx, nAy, sTap)
          const qx = a0x + armA.dx * sCut, qy = a0y + armA.dy * sCut
          const p0: [number, number] = [a0x + armA.dx * sTap, a0y + armA.dy * sTap]
          const p3: [number, number] = [b0x, b0y]
          const vx = p3[0] - p0[0], vy = p3[1] - p0[1]
          const chord = Math.hypot(vx, vy)
          const d0 = vx * (-armA.dx) + vy * (-armA.dy)
          const d1 = vx * armB.dx + vy * armB.dy
          let p1: [number, number], p2: [number, number]
          if (d0 > 0.2 && d1 > 0.2) {
            const l0 = Math.min(chord * 0.40, d0 * 0.65)
            const l1 = Math.min(chord * 0.40, d1 * 0.65)
            p1 = [p0[0] - armA.dx * l0, p0[1] - armA.dy * l0]
            p2 = [p3[0] - armB.dx * l1, p3[1] - armB.dy * l1]
          } else {
            p1 = [p0[0] + vx / 3, p0[1] + vy / 3]
            p2 = [p0[0] + (vx * 2) / 3, p0[1] + (vy * 2) / 3]
          }
          emitTaper(qx, qy, sampleCubic(p0, p1, p2, p3, -armA.dx, -armA.dy, armB.dx, armB.dy, armA.edgeInset, armB.edgeInset, 12))
        }
      }
    }
  }
  const mergedTaperCutLow = mergeIntervals(taperCutLow)
  const mergedTaperCutHigh = mergeIntervals(taperCutHigh)

  // Clip straight road curbs & white edge lines against nearby curved bend/taper asphalt fans
  // so no straight curb stub pokes inside another road's curved corner deck.
  const jointDeckCuts = (across: number, shrink = 0.05): Interval[] => {
    if (!nearbyJointFans.length) return []
    const [p0x, p0y] = roadPoint(r, across, 0)
    const [p1x, p1y] = roadPoint(r, across, length)
    const cuts: Interval[] = []
    const clipTri = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
      const cr = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      if (Math.abs(cr) < 1e-6) return
      const tri: Array<[number, number]> = cr > 0
        ? [[ax, ay], [bx, by], [cx, cy]]
        : [[ax, ay], [cx, cy], [bx, by]]
      // Shrink slightly toward triangle centroid so curbs flush on the outer edge stay intact.
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3
      const shrunk: Array<[number, number]> = tri.map(([vx, vy]) => {
        const dx = mx - vx, dy = my - vy
        const d = Math.hypot(dx, dy)
        if (d < 1e-6) return [vx, vy]
        const f = Math.min(0.25, shrink / d)
        return [vx + dx * f, vy + dy * f]
      })
      const hit = roadClipSegmentToPolygon(p0x, p0y, p1x, p1y, shrunk)
      if (hit) cuts.push([hit[0] * length, hit[1] * length])
    }
    for (const fan of nearbyJointFans) {
      if (fan.baseTri) clipTri(fan.baseTri[0], fan.baseTri[1], fan.baseTri[2], fan.baseTri[3], fan.baseTri[4], fan.baseTri[5])
      for (let i = 0; i + 1 < fan.outerPoints.length; i++) {
        const a = fan.outerPoints[i]!, b = fan.outerPoints[i + 1]!
        clipTri(fan.anchorX, fan.anchorY, a[0], a[1], b[0], b[1])
      }
    }
    return mergeIntervals(cuts)
  }

  // Collect controlled junction footprints touching this road so half-depth T-stems
  // still clear interior lane markings, centreline, wear and utility covers across
  // the full junction box (while leaving the continuous far-side curb & edge line intact).
  const controlledJunctionCuts = (margin: number): Interval[] => {
    if (!network) return []
    const cuts: Interval[] = []
    const [p0x, p0y] = roadPoint(r, width * 0.5, 0)
    const [p1x, p1y] = roadPoint(r, width * 0.5, length)
    for (const j of network.junctions) {
      if (j.uncontrolled || j.z !== r.z) continue
      if (aligned && !j.poly) {
        const c0 = acrossX ? j.x0 : j.y0
        const c1 = acrossX ? j.x1 : j.y1
        if (c1 <= worldCross + 0.01 || c0 >= worldCross + width - 0.01) continue
        const a0 = (acrossX ? j.y0 : j.x0) - worldOrigin - margin
        const a1 = (acrossX ? j.y1 : j.x1) - worldOrigin + margin
        if (a1 > 0 && a0 < length) cuts.push([Math.max(0, a0), Math.min(length, a1)])
      } else {
        const poly = j.poly ?? [[j.x0, j.y0], [j.x1, j.y0], [j.x1, j.y1], [j.x0, j.y1]]
        const clipped = roadClipSegmentToPolygon(p0x, p0y, p1x, p1y, poly)
        if (!clipped) continue
        const a0 = clipped[0] * length - margin
        const a1 = clipped[1] * length + margin
        if (a1 > 0 && a0 < length) cuts.push([Math.max(0, a0), Math.min(length, a1)])
      }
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

  const rotFromFacing = (vx: number, vy: number): number => {
    const theta = Math.atan2(vx, -vy)
    const turns = ((theta / (Math.PI / 2)) % 4 + 4) % 4
    return Math.abs(turns - Math.round(turns)) < 1e-4 ? Math.round(turns) % 4 : turns
  }

  const allSides = !preview && network ? roadJunctionSides(network) : []
  const sideByJunctionOut = new Map<string, (typeof allSides)[number]>()

  if (!preview && network) {
    for (const side of allSides) {
      const junction = network.junctions[side.junction]
      if (junction.uncontrolled || junction.z !== r.z || side.road !== r.id) continue
      sideByJunctionOut.set(`${side.junction}:${side.out}`, side)
      const useLocal = !aligned || !!junction.poly
      const localAlong = useLocal && side.boundaryLocal !== undefined
        ? side.boundaryLocal + side.out * (ROAD_CROSSWALK_DEPTH / 2 + 0.8)
        : side.boundary + side.out * (ROAD_CROSSWALK_DEPTH / 2 + 0.8) - worldOrigin
      const along = aligned ? localAlong + worldOrigin : localAlong
      crosswalkMouths.push([localAlong - 1.25, localAlong + 1.25])
      const roadAcross = aligned ? (acrossX ? r.x : r.y) : 0
      const roadWidth = width
      const stripes: RoadCrosswalkPlan['stripes'] = []
      for (let across = 0.4; across < roadWidth - 0.3; across += 1) {
        stripes.push({ across, alongLocal: localAlong, width: ROAD_CROSSWALK_BAR_WIDTH, depth: ROAD_CROSSWALK_BAR_DEPTH })
      }
      crosswalks.push({ axis: acrossX, out: side.out, along, across: roadAcross, width: roadWidth, stripes })
      // Paired Chinese pedestrian crossing signals (人行横道灯) flanking each controlled zebra crossing.
      for (let end = 0; end < 2; end++) {
        let cx: number, cy: number, pedRot: number
        if (aligned) {
          const pedSide = end === 0 ? roadAcross - 0.5 : roadAcross + roadWidth + 0.5
          pedRot = acrossX ? (end === 0 ? 1 : 3) : (end === 0 ? 2 : 0)
          cx = acrossX ? pedSide : along
          cy = acrossX ? along : pedSide
        } else {
          const acrossPos = end === 0 ? -0.5 : roadWidth + 0.5
          ;[cx, cy] = roadPoint(r, acrossPos, localAlong)
          pedRot = end === 0
            ? rotFromFacing(frame.acrossVecX, frame.acrossVecY)
            : rotFromFacing(-frame.acrossVecX, -frame.acrossVecY)
        }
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

      const dirX = e.dir ? e.dir[0] : (acrossX ? 0 : e.sign)
      const dirY = e.dir ? e.dir[1] : (acrossX ? e.sign : 0)
      const headingRad = aligned ? undefined : Math.atan2(-dirX, dirY)
      const matchedSide = sideByJunctionOut.get(`${connector.junction}:${-e.sign}`)
      const useLocal = !aligned || !!junction.poly
      const rawEndLocal = aligned
        ? (acrossX ? e.end[1] : e.end[0]) - worldOrigin
        : roadLocalCoords(frame, e.end[0], e.end[1])[1]
      const junctionAlong = useLocal && matchedSide?.boundaryLocal !== undefined
        ? matchedSide.boundaryLocal
        : rawEndLocal
      const startLocal = aligned
        ? (acrossX ? e.start[1] : e.start[0]) - worldOrigin
        : roadLocalCoords(frame, e.start[0], e.start[1])[1]
      const approachLen = useLocal
        ? Math.max(0, (junctionAlong - startLocal) * e.sign)
        : e.length
      const stopEdgeAlong = junctionAlong - e.sign * ROAD_JUNCTION_MARGIN
      const usableLen = approachLen - ROAD_JUNCTION_MARGIN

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
          across: carriageStart + (e.lane + 0.5) * laneWidth,
          lo: Math.min(b0, b1),
          hi: Math.max(b0, b1),
          width: Math.min(1.75, laneWidth * 0.58),
          strength: 1,
        })
      }

      // Directional arrows (GB 5768.3 导向箭头) + repeat upstream arrow + warning diamond (◇).
      const turns = roadEdgeMovements(network, e)
      const laneAcross = carriageStart + (e.lane + 0.5) * laneWidth
      if (approachLen > ROAD_CROSSWALK_DEPTH + 3) {
        const setback = Math.min(7.2, approachLen - 1.5)
        const distance = Math.min(setback, (approachLen + ROAD_CROSSWALK_DEPTH + 1.5) / 2)
        const arrowLocal = junctionAlong - e.sign * distance
        const [x, y] = useLocal
          ? roadPoint(r, laneAcross, arrowLocal)
          : [e.end[0] - dirX * distance, e.end[1] - dirY * distance]
        const scale = Math.min(1, laneWidth / 3, (approachLen - ROAD_CROSSWALK_DEPTH - 1.5) / 3.2)
        arrows.push({ lane: e.lane, sign: e.sign, axis: acrossX, turns, x, y, scale, primary: true, ...(headingRad !== undefined ? { angleRad: headingRad } : {}) })
        arrowKeepouts.push({ lane: e.lane, lo: arrowLocal - 2.4, hi: arrowLocal + 2.4 })

        let lastArrowDist = distance
        if (approachLen > 26 && distance + 10.5 <= approachLen - 6.0) {
          const repeatDist = distance + 10.5
          const rLocal = junctionAlong - e.sign * repeatDist
          const [rx, ry] = useLocal
            ? roadPoint(r, laneAcross, rLocal)
            : [e.end[0] - dirX * repeatDist, e.end[1] - dirY * repeatDist]
          const rScale = Math.min(1, laneWidth / 3)
          arrows.push({ lane: e.lane, sign: e.sign, axis: acrossX, turns, x: rx, y: ry, scale: rScale, primary: false, ...(headingRad !== undefined ? { angleRad: headingRad } : {}) })
          arrowKeepouts.push({ lane: e.lane, lo: rLocal - 2.4, hi: rLocal + 2.4 })
          lastArrowDist = repeatDist
        }

        // GB 5768.3 crosswalk advance warning diamond (人行横道预告标线 ◇).
        if (approachLen > 20) {
          const diamondDist = Math.min(approachLen - 4.8, Math.max(15.5, lastArrowDist + 6.8))
          if (diamondDist >= lastArrowDist + 5.2 && diamondDist <= approachLen - 4.2) {
            const dLocal = junctionAlong - e.sign * diamondDist
            const [dx, dy] = useLocal
              ? roadPoint(r, laneAcross, dLocal)
              : [e.end[0] - dirX * diamondDist, e.end[1] - dirY * diamondDist]
            const dScale = Math.min(1, laneWidth / 3)
            diamonds.push({ lane: e.lane, sign: e.sign, axis: acrossX, x: dx, y: dy, scale: dScale, ...(headingRad !== undefined ? { angleRad: headingRad } : {}) })
            arrowKeepouts.push({ lane: e.lane, lo: dLocal - 2.2, hi: dLocal + 2.2 })
          }
        }
      }

      const key = `${connector.junction}:${acrossX ? 1 : 0}:${e.sign}`
      if (approaches.has(key)) continue
      approaches.add(key)

      const stopLocal = junctionAlong - e.sign * (ROAD_CROSSWALK_DEPTH / 2 + 0.8 + ROAD_STOP_LINE_OFFSET)
      const roadAcross = aligned ? (acrossX ? r.x : r.y) : 0
      const roadWidth = width
      const stop = aligned ? stopLocal + worldOrigin : stopLocal
      const stopWidth = r.cfg.direction === 'two-way' ? roadWidth / 2 : roadWidth
      const isHighHalf = r.cfg.direction === 'two-way' && e.lane >= lanes / 2
      const stopAcross = roadAcross + (isHighHalf ? roadWidth / 2 : 0) + stopWidth / 2
      // Visual stop bar trims flush with the white carriageway edge line & yellow centreline.
      const curbTrim = (shoulder > 0 ? carriageStart : ROAD_EDGE_INSET) - ROAD_LINE_WIDTH / 2
      const centreTrim = r.cfg.direction === 'two-way'
        ? (lanes >= 4 ? ROAD_DOUBLE_YELLOW_OFFSET + ROAD_DOUBLE_YELLOW_WIDTH / 2 : ROAD_LINE_WIDTH / 2)
        : curbTrim
      const barLo = isHighHalf ? roadWidth / 2 + centreTrim : curbTrim
      const barHi = r.cfg.direction === 'two-way' && !isHighHalf ? roadWidth / 2 - centreTrim : roadWidth - curbTrim
      stopLines.push({
        axis: acrossX,
        sign: e.sign,
        across: stopAcross,
        width: stopWidth,
        along: stop,
        drawAcrossLocal: (barLo + barHi) / 2,
        drawAlongLocal: stopLocal,
        drawWidth: Math.max(0.5, barHi - barLo),
        drawDepth: ROAD_STOP_LINE_WIDTH,
      })

      // Yellow-black no-parking approach curb on the arriving right-hand roadside.
      const rightSideIsHigh = e.sign * frame.rightSign > 0
      if (usableLen > 3.0) {
        const curbLen = Math.min(9.0, Math.max(3.0, usableLen * 0.35))
        const c0 = junctionAlong - e.sign * 3.05
        const c1 = c0 - e.sign * curbLen
        const interval: Interval = [Math.min(c0, c1), Math.max(c0, c1)]
        if (rightSideIsHigh) noParkingHighCurb.push(interval)
        else noParkingLowCurb.push(interval)
      }

      let cx: number, cy: number, sigRot: number
      if (aligned) {
        const side = roadAcross + (rightSideIsHigh ? roadWidth + 0.5 : -0.5)
        cx = acrossX ? side : stop
        cy = acrossX ? stop : side
        sigRot = acrossX ? (e.sign > 0 ? 0 : 2) : (e.sign > 0 ? 3 : 1)
      } else {
        const sideAcross = rightSideIsHigh ? roadWidth + 0.5 : -0.5
        ;[cx, cy] = roadPoint(r, sideAcross, stopLocal)
        sigRot = rotFromFacing(-dirX, -dirY)
      }
      signals.push({
        junctionIndex: connector.junction,
        axis: e.axis,
        key: `${connector.junction}:${e.axis}:${e.sign}`,
        fixtureKey: `sig:${acrossX ? 1 : 0}:${e.sign}:${Math.round(cx * 100)}:${Math.round(cy * 100)}`,
        variant: roadApproachTrafficLightVariant(stopWidth),
        x: cx - 0.5,
        y: cy - 0.5,
        rot: sigRot,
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
  // controlled boulevards (>= 12 m × 12 m). Emitted once per junction by a single canonical road.
  if (!preview && network) {
    const ownedJunctions = new Set<number>()
    for (const side of allSides) {
      if (side.road !== r.id) continue
      const j = network.junctions[side.junction]
      if (j.uncontrolled || j.z !== r.z || (j.x1 - j.x0) < 11.9 || (j.y1 - j.y0) < 11.9) continue
      if (!j.poly) {
        if (acrossX) ownedJunctions.add(side.junction)
      } else {
        let minId = r.id
        for (const s2 of allSides) {
          if (s2.junction === side.junction && s2.road < minId) minId = s2.road
        }
        if (minId === r.id) ownedJunctions.add(side.junction)
      }
    }
    for (const jIdx of ownedJunctions) {
      const seenConnectors = new Set<string>()
      for (const e of network.edges) {
        if (e.junction !== jIdx || !e.control) continue
        // Only draw guide arcs for left turns (classic Chinese 路口左转导向线).
        const exit = e.next.length ? network.edges[e.next[0]] : null
        if (!exit) continue
        const dIn = e.dir ?? [e.axis ? 0 : e.sign, e.axis ? e.sign : 0]
        const dOut = exit.dir ?? [exit.axis ? 0 : exit.sign, exit.axis ? exit.sign : 0]
        const isLeft = (e.dir || exit.dir)
          ? (roadTurn2D(dIn[0], dIn[1], dOut[0], dOut[1]) === 'left' && (dIn[0] * dOut[0] + dIn[1] * dOut[1]) < 0.7)
          : (e.axis !== exit.axis && (e.axis ? -1 : 1) * e.sign * exit.sign > 0)
        if (!isLeft) continue // skip tight right turns & shallow deflections
        if (Math.hypot(e.end[0] - e.start[0], e.end[1] - e.start[1]) > 42) continue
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

  // Driveway mouths where abutting or cross-angle parking lots/gates meet this road's edge.
  const parkingMouthsLow = mergeIntervals(parkingRoadEdgeIntervals(frame, r.z, deckLo, deckHi, neighbours, 0))
  const parkingMouthsHigh = mergeIntervals(parkingRoadEdgeIntervals(frame, r.z, deckLo, deckHi, neighbours, 1))
  const parkingLampCutsLow = mergeIntervals(parkingMouthsLow.map(([a, b]): Interval => [Math.max(0, a - 1.25), Math.min(length, b + 1.25)]))
  const parkingLampCutsHigh = mergeIntervals(parkingMouthsHigh.map(([a, b]): Interval => [Math.max(0, a - 1.25), Math.min(length, b + 1.25)]))

  // 1. Longitudinal road markings (GB 5768.3).
  const edgeIntervals = (across: number): Interval[] =>
    ink(across, ROAD_JUNCTION_MARGIN)
  const interiorIntervals = (across: number): Interval[] =>
    subtractIntervals(edgeIntervals(across), interiorJunctionCuts)

  const edgeLow = shoulder > 0 ? carriageStart : ROAD_EDGE_INSET
  const edgeHigh = shoulder > 0 ? carriageEnd : width - ROAD_EDGE_INSET
  for (const [edgeAcross, mouths, taperCuts] of [
    [edgeLow, parkingMouthsLow, mergedTaperCutLow],
    [edgeHigh, parkingMouthsHigh, mergedTaperCutHigh],
  ] as const) {
    const base = subtractIntervals(
      subtractIntervals(edgeIntervals(edgeAcross), taperCuts),
      jointDeckCuts(edgeAcross, 0.04),
    )
    for (const [lo, hi] of subtractIntervals(base, mouths)) {
      if (hi - lo > 0.05) whiteStrips.push({ across: edgeAcross, lo, hi, width: ROAD_LINE_WIDTH })
    }
    // GB 5768.3 short dashed driveway entry line across abutting parking lot mouths.
    for (const [lo, hi] of intersectIntervals(base, mouths)) {
      const pitch = 1.6
      const dash = 0.8
      for (let t = lo + 0.2; t < hi - 0.2; t += pitch) {
        const t1 = Math.min(hi - 0.2, t + dash)
        if (t1 - t > 0.15) whiteStrips.push({ across: edgeAcross, lo: t, hi: t1, width: ROAD_LINE_WIDTH })
      }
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
      const across = carriageStart + lane * laneWidth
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
  const curbSides: Array<{ across: number; noPark: Interval[]; parkingMouths: Interval[]; taperCuts: Interval[] }> = [
    { across: ROAD_CURB_WIDTH / 2, noPark: mergedNoParkLow, parkingMouths: parkingMouthsLow, taperCuts: mergedTaperCutLow },
    { across: width - ROAD_CURB_WIDTH / 2, noPark: mergedNoParkHigh, parkingMouths: parkingMouthsHigh, taperCuts: mergedTaperCutHigh },
  ]
  for (const side of curbSides) {
    const rawSpans = subtractIntervals(
      subtractIntervals(subtractIntervals(ink(side.across, 0), side.parkingMouths), side.taperCuts),
      jointDeckCuts(side.across, 0.05),
    )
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

  // 2b. Optional curbside non-motorized lane (非机动车道) or parallel roadside parking bays (路边停车).
  if (shoulder > 0) {
    const innerPad = ROAD_CURB_WIDTH + 0.04
    const outerPad = ROAD_LINE_WIDTH * 0.5 + 0.04
    const bandW = Math.max(0.8, shoulder - innerPad - outerPad)
    const sides: Array<{ sideIdx: 0 | 1; centreAcross: number; curbAcross: number; innerAcross: number; mouths: Interval[]; noPark: Interval[] }> = [
      {
        sideIdx: 0,
        centreAcross: innerPad + bandW * 0.5,
        curbAcross: ROAD_CURB_WIDTH + 0.06,
        innerAcross: carriageStart - 0.08,
        mouths: parkingMouthsLow,
        noPark: mergedNoParkLow,
      },
      {
        sideIdx: 1,
        centreAcross: width - innerPad - bandW * 0.5,
        curbAcross: width - ROAD_CURB_WIDTH - 0.06,
        innerAcross: carriageEnd + 0.08,
        mouths: parkingMouthsHigh,
        noPark: mergedNoParkHigh,
      },
    ]
    for (const s of sides) {
      const base = subtractIntervals(
        subtractIntervals(
          ink(s.centreAcross, ROAD_JUNCTION_MARGIN + 0.5),
          mergedMouths,
        ),
        s.mouths,
      )
      if (roadside === 'bike-lane') {
        for (const [lo, hi] of base) {
          if (hi - lo < 0.8) continue
          bikeLanes.push({ across: s.centreAcross, lo, hi, width: bandW })
          // Subtle white non-motorized guide dashes down the bike-lane centreline.
          const step = 7.0
          for (let t = lo + 1.5; t < hi - 1.5; t += step) {
            const t1 = Math.min(hi - 1.0, t + 1.4)
            if (t1 - t > 0.4) whiteStrips.push({ across: s.centreAcross, lo: t, hi: t1, width: 0.14 })
          }
        }
      } else if (roadside === 'parking') {
        const parkSpans = subtractIntervals(base, s.noPark)
        const bayLen = 6.0
        for (const [lo, hi] of parkSpans) {
          const spanLen = hi - lo
          if (spanLen < bayLen) continue
          const count = Math.floor(spanLen / bayLen)
          const start = lo + (spanLen - count * bayLen) * 0.5
          for (let b = 0; b <= count; b++) {
            const along = start + b * bayLen
            // Transverse stall divider bar from curb to carriage edge.
            const barAcross = (s.curbAcross + s.innerAcross) * 0.5
            const barWidth = Math.abs(s.innerAcross - s.curbAcross)
            whiteStrips.push({ across: barAcross, lo: along - 0.065, hi: along + 0.065, width: barWidth })
            // T/L corner ticks along the carriageway side of each bay.
            if (b < count) {
              whiteStrips.push({ across: s.innerAcross, lo: along, hi: along + 0.85, width: 0.12 })
            }
            if (b > 0) {
              whiteStrips.push({ across: s.innerAcross, lo: along - 0.85, hi: along, width: 0.12 })
            }
          }
          for (let b = 0; b < count; b++) {
            const alongMid = start + (b + 0.5) * bayLen
            const [bx, by] = roadPoint(r, s.centreAcross, alongMid)
            const flowSign = r.cfg.direction === 'two-way'
              ? (s.sideIdx === 0 ? -1 : 1) * frame.rightSign
              : ((r.rot ?? 0) >= 2 ? -1 : 1)
            const angleDeg = aligned
              ? (acrossX ? (flowSign > 0 ? 90 : 270) : (flowSign > 0 ? 0 : 180))
              : (((Math.atan2(frame.alongY * flowSign, frame.alongX * flowSign) * 180) / Math.PI) % 360 + 360) % 360
            roadsideParkingBays.push({ x: bx, y: by, angleDeg, sideIdx: s.sideIdx })
          }
        }
      }
    }
  }

  if (preview) {
    return {
      deckLo, deckHi, bendJoints, taperJoints,
      whiteStrips, yellowStrips, bikeLanes, roadsideParkingBays, guideArcs, curbs, crosswalks, stopLines, arrows, diamonds, signals,
      pedestrianSignals, streetLamps, wheelTracks, brakingPads, patches, cracks, manholes, drainGrates,
    }
  }

  // 3. Lane-aligned tire wheel tracks (车辙轮迹), clipped clear of controlled intersections.
  for (let lane = 0; lane < lanes; lane++) {
    const centre = carriageStart + (lane + 0.5) * laneWidth
    const trackOffset = Math.min(0.74, laneWidth * 0.25)
    const trackWidth = Math.min(0.50, laneWidth * 0.17)
    const spans = subtractIntervals(ink(centre, 0.25), interiorJunctionTightCuts)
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
    const spans = subtractIntervals(
      subtractIntervals(
        ink(across, ROAD_JUNCTION_MARGIN + 0.8),
        sideIdx === 0 ? parkingMouthsLow : parkingMouthsHigh,
      ),
      sideIdx === 0 ? mergedTaperCutLow : mergedTaperCutHigh,
    )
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
    ink(width / 2, ROAD_JUNCTION_MARGIN + 1.2),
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
    const laneCentre = carriageStart + (laneIdx + 0.5) * laneWidth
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
      ink(across, ROAD_JUNCTION_MARGIN + 1.4),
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
    const lane = Math.min(lanes - 1, Math.max(0, Math.floor((across - carriageStart) / laneWidth)))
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
    let across = carriageStart + (laneIdx + 0.5) * laneWidth + sideOffset
    // Keep clear of curbs and the two-way yellow centreline.
    across = Math.max(carriageStart + 0.9, Math.min(carriageEnd - 0.9, across))
    if (r.cfg.direction === 'two-way' && Math.abs(across - width / 2) < 0.78) {
      across = across < width / 2 ? width / 2 - 0.85 : width / 2 + 0.85
    }
    if (across < 0.9 || across > width - 0.9) continue
    if (hitsArrowKeepout(across, along, 0.85)) continue
    if (patches.some(p => Math.abs(p.across - across) < p.acrossSize / 2 + 0.65 && Math.abs(p.along - along) < p.alongSize / 2 + 0.65)) continue
    const spans = subtractIntervals(
      ink(across, ROAD_JUNCTION_MARGIN + 1.4),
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
      ink(across, ROAD_JUNCTION_MARGIN + 1.4),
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
  const lampBlockedByAsphalt = (x: number, y: number): boolean => {
    for (const m of neighbours) {
      if (m.type !== 'road' || m.id === r.id || m.z !== r.z) continue
      const of = roadFrame(m)
      const oTrim = roadTrimBounds(m, neighbours)
      const [u, v] = roadLocalCoords(of, x, y)
      if (u >= -0.45 && u <= of.width + 0.45 && v >= oTrim.lo - 0.45 && v <= oTrim.hi + 0.45) return true
    }
    if (network) {
      for (const j of network.junctions) {
        if (j.uncontrolled || j.z !== r.z) continue
        const poly = j.poly ?? [[j.x0, j.y0], [j.x1, j.y0], [j.x1, j.y1], [j.x0, j.y1]]
        let inside = true
        for (let pi = 0; pi < poly.length; pi++) {
          const a = poly[pi]!, b = poly[(pi + 1) % poly.length]!
          const ex = b[0] - a[0], ey = b[1] - a[1]
          const len = Math.hypot(ex, ey)
          if (len > 1e-9 && ex * (y - a[1]) - ey * (x - a[0]) < -0.5 * len) { inside = false; break }
        }
        if (inside) return true
      }
    }
    return false
  }
  for (const sideIdx of [0, 1]) {
    const curbAcross = sideIdx === 0 ? ROAD_CURB_WIDTH / 2 : width - ROAD_CURB_WIDTH / 2
    const taperLampCuts = (sideIdx === 0 ? mergedTaperCutLow : mergedTaperCutHigh).map(
      ([a, b]): Interval => [Math.max(0, a - 0.8), Math.min(length, b + 0.8)],
    )
    const curbSpans = subtractIntervals(
      subtractIntervals(
        subtractIntervals(
          subtractIntervals(
            ink(curbAcross, ROAD_JUNCTION_MARGIN + 0.8),
            mergedMouths,
          ),
          sideIdx === 0 ? parkingLampCutsLow : parkingLampCutsHigh,
        ),
        taperLampCuts,
      ),
      interiorJunctionCuts,
    )
    const poleAcross = sideIdx === 0 ? -ROAD_STREET_LAMP_SETBACK : width + ROAD_STREET_LAMP_SETBACK
    const rot = aligned
      ? (acrossX ? (sideIdx === 0 ? 1 : 3) : (sideIdx === 0 ? 2 : 0))
      : (sideIdx === 0
        ? rotFromFacing(frame.acrossVecX, frame.acrossVecY)
        : rotFromFacing(-frame.acrossVecX, -frame.acrossVecY))
    const phase = lanes <= 2 ? (sideIdx === 0 ? lampPitch * 0.5 : 0) : lampPitch * 0.5
    for (let b = firstLamp; b <= lastLamp; b++) {
      const along = b * lampPitch + phase - worldOrigin
      if (along < deckLo + 2.0 || along > deckHi - 2.0) continue
      if (!containsInIntervals(curbSpans, along - 1.2, along + 1.2)) continue
      const [x, y] = roadPoint(r, poleAcross, along)
      if (nearSignal(x, y) || lampBlockedByAsphalt(x, y)) continue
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
    deckLo,
    deckHi,
    bendJoints,
    taperJoints,
    whiteStrips,
    yellowStrips,
    bikeLanes,
    roadsideParkingBays,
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

/**
 * Deterministically populate curbside parallel parking bays on a `roadside: 'parking'`
 * road with realistic `parked-vehicle` modules (~55% fill rate).
 */
export function planRoadsideParkedVehicles(
  road: Road,
  neighbours: readonly Module[],
  network: RoadNetwork | null,
  seed: number,
  nextId: (index: number) => string,
  fillRate = 0.55,
): Array<Extract<Module, { type: 'parked-vehicle' }>> {
  if (road.cfg.roadside !== 'parking' || fillRate <= 0) return []
  const plan = planRoadDetails(road, neighbours, network, false)
  if (!plan.roadsideParkingBays.length) return []
  const out: Array<Extract<Module, { type: 'parked-vehicle' }>> = []
  let serial = 0
  for (let i = 0; i < plan.roadsideParkingBays.length; i++) {
    const bay = plan.roadsideParkingBays[i]!
    const roll = ((parkingHash(Math.round(bay.x * 10), Math.round(bay.y * 10), road.z, seed, 11) >>> 8) / 16777216)
    if (roll >= fillRate) continue
    const idx = parkingHash(Math.round(bay.x * 10), Math.round(bay.y * 10), road.z, seed, 12) % PARKING_CAR_POOL.length
    const variant = PARKING_CAR_POOL[idx]!
    out.push(createCentredParkedVehicle(nextId(serial++), variant, 5, 2, road.z, bay.x, bay.y, bay.angleDeg))
  }
  return out
}
