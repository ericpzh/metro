// Fence joint geometry (围栏, §5.2). Pure: the renderer builds a fence panel
// from the arms this returns, and the tests can check every joint shape without
// three. A fence cell draws a half panel from its centre post to each edge a
// neighbour touches; a dead end caps to its far edge, and a lone panel caps both
// ends of its rotation axis. A junction never caps, so nothing overhangs past an
// L, T or + turn — which is what makes a clean 90° corner.
//
// A neighbour may also be a 闸机, but only on the side its machine body stands on
// (`gateSolidFaces` in `sim/gates.ts`): that is the face a run butts into, while
// the lane side is a doorway the run must end at. The caller resolves that — the
// booleans here are just "this side holds something a panel may meet".

import { stairFlights, stairFlightSlides, stairTreadWidth } from './stairs.ts'
import { escalatorLandings } from './escalators.ts'
import { walkwayLandings } from './walkways.ts'
import { gateHasLane, gateSolidFaces } from './gates.ts'
import { noiseBarrierVariant } from './noiseBarriers.ts'
import { axisStep } from './blockAxis.ts'
import { moduleAlignWorldOffset } from './moduleAlign.ts'
import type { Module } from './types.ts'
import { registerDocumentCache } from './documentCaches.ts'

type Fence = Extract<Module, { type: 'fence' }>
type Gate = Extract<Module, { type: 'gate' }>

/** Canonical sub-variant key for an ordinary (non-noise-barrier) fence; legacy unset/`glass` normalizes to `'glass'`. */
export function fenceSubVariant(m: { cfg?: { variant?: string } } | string | undefined): string {
  const v = typeof m === 'string' || m === undefined ? m : m.cfg?.variant
  if (v === 'gate' || v === 'iron' || v === 'steel-blue' || v === 'road-hoop' || v === 'street-picket') return v
  return 'glass'
}

/** An angled fence arm bridging from a fence's centre post `(0, 0)` across an axis transition. */
export interface AngledFenceLink {
  /** Local CCW angle in radians from the fence's axis `+x` direction. */
  angle: number
  /** Arm length in metres from `(0, 0)` to the midpoint / target face. */
  reach: number
  /** Target module id (for diagnostics/tests). */
  targetId?: string
}

export interface FenceConnectionIndex {
  fencesAt(x: number, y: number, z: number): readonly Fence[]
  gatesAt(x: number, y: number, z: number): readonly Gate[]
  hasRailLanding(x: number, y: number, z: number): boolean
  /**
   * The sides of a stair landing cell whose edge carries the flight's own
   * balustrade (its newel return and glazing stand on that edge). A fence on
   * such a cell must stop at the rail instead of running through it.
   */
  railSides(x: number, y: number, z: number): FenceNeighbours | undefined
  /** Direction from the neighbouring cell back to the fence being drawn. */
  connects(x: number, y: number, z: number, dx: number, dy: number, excludeId?: string, axis?: number, variant?: string): boolean
  /** Cross-angle fence/gate links from `mod` to nearby neighbours on a different construction axis. */
  crossAngleLinks(mod: Fence, excludeId?: string): AngledFenceLink[]
}
const connectionIndexes = new WeakMap<readonly Module[], FenceConnectionIndex>()

const CROSS_ANGLE_MIN_DIST = 0.40
const CROSS_ANGLE_MAX_DIST = 1.35

export function fenceWorldCentre(m: Pick<Module, 'x' | 'y' | 'rot' | 'axis' | 'railOffset' | 'type' | 'cfg'>): [number, number] {
  const [ax, ay] = moduleAlignWorldOffset(m)
  return [m.x + 0.5 + (m.railOffset?.[0] ?? 0) + ax, m.y + 0.5 + (m.railOffset?.[1] ?? 0) + ay]
}

function sameAxisFenceNeighbours(
  index: Pick<FenceConnectionIndex, 'fencesAt'>,
  m: Fence,
  excludeId?: string,
): Fence[] {
  const axis = m.axis ?? 0
  const variant = fenceSubVariant(m)
  const out: Fence[] = []
  for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const [nx, ny] = axis ? axisStep(m.x, m.y, m.z, axis, du, dv) : [m.x + du, m.y + dv]
    for (const f of index.fencesAt(nx, ny, m.z)) {
      if ((excludeId === undefined || f.id !== excludeId) && f.id !== m.id && !noiseBarrierVariant(f) && (f.axis ?? 0) === axis && fenceSubVariant(f) === variant) {
        out.push(f)
      }
    }
  }
  return out
}

function crossAnglePairId(a: { id?: string; x: number; y: number; axis?: number }): string {
  return a.id || `${a.axis ?? 0}:${a.x},${a.y}`
}

function computeCrossAngleFenceLinks(
  index: Pick<FenceConnectionIndex, 'fencesAt' | 'gatesAt'>,
  mod: Fence,
  excludeId?: string,
): AngledFenceLink[] {
  if (noiseBarrierVariant(mod)) return []
  const axisA = mod.axis ?? 0
  const variantA = fenceSubVariant(mod)
  const [ax, ay] = fenceWorldCentre(mod)
  const radA = (axisA * Math.PI) / 180
  const cosA = Math.cos(radA), sinA = Math.sin(radA)
  const kept = (m: Module): boolean => (excludeId === undefined || m.id !== excludeId) && m.id !== mod.id

  // Collect nearby cross-angle ordinary fences of the same sub-variant grouped by their axis.
  const nearByAxis = new Map<number, Fence[]>()
  const nearGates: Gate[] = []
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      for (const f of index.fencesAt(mod.x + dx, mod.y + dy, mod.z)) {
        if (!kept(f) || noiseBarrierVariant(f) || fenceSubVariant(f) !== variantA) continue
        const fbAxis = f.axis ?? 0
        if (fbAxis === axisA) continue
        const list = nearByAxis.get(fbAxis)
        if (list) list.push(f)
        else nearByAxis.set(fbAxis, [f])
      }
      for (const g of index.gatesAt(mod.x + dx, mod.y + dy, mod.z)) {
        if (!kept(g) || (g.axis ?? 0) === axisA) continue
        nearGates.push(g)
      }
    }
  }

  const out: AngledFenceLink[] = []
  if (nearByAxis.size > 0) {
    const aNbs = sameAxisFenceNeighbours(index, mod, excludeId)
    const aGroup: Fence[] = [mod, ...aNbs]
    for (const [, candidates] of nearByAxis) {
      for (const b of candidates) {
        const [bx, by] = fenceWorldCentre(b)
        const dAB = Math.hypot(bx - ax, by - ay)
        if (dAB < CROSS_ANGLE_MIN_DIST || dAB > CROSS_ANGLE_MAX_DIST) continue
        const bNbs = sameAxisFenceNeighbours(index, b, excludeId)
        const bGroup: Fence[] = [b, ...bNbs]
        // Symmetric local-minimum test over {A, A's same-axis neighbours} x {B, B's same-axis neighbours}:
        // connects only the true corner/junction pair and prevents triangles or acute-angle ladder rungs.
        let isLocalMin = true
        const idAB = `${crossAnglePairId(mod)}|${crossAnglePairId(b)}`
        const idBA = `${crossAnglePairId(b)}|${crossAnglePairId(mod)}`
        const pairKey = idAB < idBA ? idAB : idBA
        for (const a2 of aGroup) {
          const [a2x, a2y] = fenceWorldCentre(a2)
          for (const b2 of bGroup) {
            if (a2 === mod && b2 === b) continue
            const [b2x, b2y] = fenceWorldCentre(b2)
            const d2 = Math.hypot(b2x - a2x, b2y - a2y)
            if (d2 < dAB - 1e-4) { isLocalMin = false; break }
            if (Math.abs(d2 - dAB) <= 1e-4) {
              const k1 = `${crossAnglePairId(a2)}|${crossAnglePairId(b2)}`
              const k2 = `${crossAnglePairId(b2)}|${crossAnglePairId(a2)}`
              const otherKey = k1 < k2 ? k1 : k2
              if (otherKey < pairKey) { isLocalMin = false; break }
            }
          }
          if (!isLocalMin) break
        }
        if (!isLocalMin) continue
        const wx = bx - ax, wy = by - ay
        const lx = wx * cosA + wy * sinA
        const ly = -wx * sinA + wy * cosA
        out.push({ angle: Math.atan2(ly, lx), reach: dAB * 0.5, targetId: b.id })
      }
    }
  }

  // Cross-angle fence-to-gate seal on the gate's solid machine face (or doorless gate).
  if (nearGates.length > 0) {
    const aNbs = sameAxisFenceNeighbours(index, mod, excludeId)
    for (const g of nearGates) {
      const [gx, gy] = fenceWorldCentre(g)
      const d = Math.hypot(gx - ax, gy - ay)
      if (d < 0.50 || d > CROSS_ANGLE_MAX_DIST) continue
      // Only the closest fence on axisA seals to this gate.
      if (aNbs.some(nb => {
        const [nx, ny] = fenceWorldCentre(nb)
        return Math.hypot(gx - nx, gy - ny) < d - 1e-4
      })) continue
      const gRad = (((((g.rot ?? 0) % 4) + 4) % 4) * 90 + (g.axis ?? 0)) * Math.PI / 180
      const gc = Math.cos(gRad), gs = Math.sin(gRad)
      const vx = ax - gx, vy = ay - gy
      const glx = vx * gc + vy * gs
      const gly = -vx * gs + vy * gc
      const doorless = !gateHasLane(g)
      if (!doorless && !(glx < -0.25 && Math.abs(gly) <= 0.65)) continue
      const wx = gx - ax, wy = gy - ay
      const lx = wx * cosA + wy * sinA
      const ly = -wx * sinA + wy * cosA
      const reach = doorless ? d : Math.max(0.25, d - 0.488)
      out.push({ angle: Math.atan2(ly, lx), reach, targetId: g.id })
    }
  }
  return out
}

/** Layer transient preview fences over a committed connection index so cross-angle joins preview live. */
export function mergeFenceConnectionIndex(base: FenceConnectionIndex, extra: FenceConnectionIndex): FenceConnectionIndex {
  const merged: FenceConnectionIndex = {
    fencesAt: (x, y, z) => {
      const p = base.fencesAt(x, y, z), a = extra.fencesAt(x, y, z)
      return a.length === 0 ? p : p.length === 0 ? a : [...p, ...a]
    },
    gatesAt: (x, y, z) => {
      const p = base.gatesAt(x, y, z), a = extra.gatesAt(x, y, z)
      return a.length === 0 ? p : p.length === 0 ? a : [...p, ...a]
    },
    hasRailLanding: (...args) => base.hasRailLanding(...args) || extra.hasRailLanding(...args),
    railSides: (...args) => base.railSides(...args) ?? extra.railSides(...args),
    connects: (...args) => base.connects(...args) || extra.connects(...args),
    crossAngleLinks: (mod, excludeId) => computeCrossAngleFenceLinks(merged, mod, excludeId),
  }
  return merged
}

/** Immutable document index: four cell lookups per fence, including ramp landings.
 * The preview layers its small candidate index over this prepared station index. */
export function fenceConnectionIndex(modules: readonly Module[]): FenceConnectionIndex {
  const cached = connectionIndexes.get(modules)
  if (cached) return cached
  const fences = new Map<string, Fence[]>()
  const gates = new Map<string, Extract<Module, { type: 'gate' }>[]>()
  const landings = new Set<string>()
  const rails = new Map<string, FenceNeighbours>()
  const key = (x: number, y: number, z: number): string => `${x},${y},${z}`
  const markRail = (x: number, y: number, z: number, side: keyof FenceNeighbours): void => {
    const k = key(x, y, z)
    const at = rails.get(k) ?? { e: false, w: false, n: false, s: false }
    at[side] = true
    rails.set(k, at)
  }
  for (const mod of modules) {
    if (mod.type === 'fence') {
      const k = key(mod.x, mod.y, mod.z)
      const at = fences.get(k) ?? []
      at.push(mod); fences.set(k, at)
    } else if (mod.type === 'gate') {
      const k = key(mod.x, mod.y, mod.z)
      const at = gates.get(k) ?? []
      at.push(mod); gates.set(k, at)
    } else if (mod.type === 'stair' && !mod.cfg.block) {
      const width = stairTreadWidth(mod)
      const flights = stairFlights(mod)
      const slides = stairFlightSlides(mod)
      // A landing's graph node is the first lane only; its rail spans the full
      // stair width. Read the cells from the band the flight actually draws
      // (`stairFlightSlides`) rather than stepping a fixed "right of the run":
      // a straight stair's band is slid to its own right, while a turning
      // stair's returning leg is slid the other way, so one signed step cannot
      // cover both. The band's centre is the end cell centre plus its slide, and
      // the cells it covers are the whole cells across its tread width.
      // Only the module's own outer ends stand on a floor with newel returns; an
      // interior turn landing carries its rail round the platform instead.
      const outer = new Set([mod.from, mod.to].map((p) => key(p.x, p.y, p.z)))
      const addBand = (p: { x: number; y: number; z: number }, slide: { dx: number; dy: number }, acrossX: boolean): void => {
        const railed = outer.has(key(p.x, p.y, p.z))
        if (acrossX) {
          const centre = p.x + 0.5 + slide.dx
          const lo = Math.floor(centre - width / 2 + 1e-9)
          const hi = Math.ceil(centre + width / 2 - 1e-9) - 1
          for (let x = lo; x <= hi; x++) landings.add(key(x, p.y, p.z))
          // The balustrades stand on the band's outer edges, flush with its cells.
          if (railed) { markRail(lo, p.y, p.z, 'w'); markRail(hi, p.y, p.z, 'e') }
        } else {
          const centre = p.y + 0.5 + slide.dy
          const lo = Math.floor(centre - width / 2 + 1e-9)
          const hi = Math.ceil(centre + width / 2 - 1e-9) - 1
          for (let y = lo; y <= hi; y++) landings.add(key(p.x, y, p.z))
          if (railed) { markRail(p.x, lo, p.z, 's'); markRail(p.x, hi, p.z, 'n') }
        }
      }
      for (const [i, f] of flights.entries()) {
        const runDx = f.to.x - f.from.x
        const runDy = f.to.y - f.from.y
        if (runDx === 0 && runDy === 0) {
          landings.add(key(f.from.x, f.from.y, f.from.z))
          continue
        }
        const slide = slides[i] ?? { dx: 0, dy: 0 }
        // The width runs across the flight, so its own run picks the axis: a
        // flight along x spans cells in y, and one along y spans cells in x.
        const acrossX = Math.abs(runDx) < Math.abs(runDy)
        addBand(f.from, slide, acrossX)
        addBand(f.to, slide, acrossX)
      }
    } else if (mod.type === 'escalator' || mod.type === 'walkway') {
      for (const p of mod.type === 'escalator' ? escalatorLandings(mod) : walkwayLandings(mod)) landings.add(key(p.x, p.y, p.z))
    }
  }
  const index: FenceConnectionIndex = {
    fencesAt: (x, y, z) => fences.get(key(x, y, z)) ?? [],
    gatesAt: (x, y, z) => gates.get(key(x, y, z)) ?? [],
    hasRailLanding: (x, y, z) => landings.has(key(x, y, z)),
    railSides: (x, y, z) => rails.get(key(x, y, z)),
    connects: (x, y, z, dx, dy, excludeId, axis = 0, variant) => {
      const k = key(x, y, z)
      // `excludeId` is the caller's own piece (a hover being extended); unset means
      // nothing is excluded, so an imported module with no id still joins a run.
      const kept = (m: Module): boolean => excludeId === undefined || m.id !== excludeId
      const targetVariant = variant === undefined ? undefined : fenceSubVariant(variant)
      // Ground sound barriers stand at a block edge (`±0.34 m`), not the block
      // centre, so ordinary centre-line fences never snap to them. Ordinary fences
      // only snap to fences of the exact same sub-variant.
      return (fences.get(k)?.some(m => kept(m) && !noiseBarrierVariant(m) && (m.axis ?? 0) === axis
        && (targetVariant === undefined || fenceSubVariant(m) === targetVariant)) ?? false)
        || (axis === 0 && landings.has(k))
        || (gates.get(k)?.some(m => kept(m) && (m.axis ?? 0) === axis && gateSolidFaces(m, dx, dy)) ?? false)
    },
    crossAngleLinks: (mod, excludeId) => computeCrossAngleFenceLinks(index, mod, excludeId),
  }
  connectionIndexes.set(modules, index)
  return index
}

/**
 * True when a stair, escalator or 自动步道 has a landing on `(x, y, z)`. Stair
 * landings include every lane under the full-width rail. A fence
 * run may meet a run's balustrade at that cell, so the fence treats it as a
 * neighbour (drops its end cap and butts up to the rail) instead of stopping short.
 */
export function railLandingAt(modules: readonly Module[], x: number, y: number, z: number): boolean {
  return fenceConnectionIndex(modules).hasRailLanding(x, y, z)
}

/** A comparable key of the stair balustrade sides on a cell, for rebuild checks. */
export function fenceRailKey(index: FenceConnectionIndex, x: number, y: number, z: number): string {
  const r = index.railSides(x, y, z)
  return r ? `${+r.e}${+r.w}${+r.n}${+r.s}` : ''
}

/** Which of a fence cell's four same-level sides hold a fence or a gate. */
export interface FenceNeighbours {
  e: boolean
  w: boolean
  n: boolean
  s: boolean
}

/**
 * The X and Y extents a fence panel runs along, in metres from the cell centre
 * (so ±0.5 is a cell edge), plus which ends carry an end post. A single cell
 * (`rot` even = +x axis) is a full panel on that axis; a run end extends to its
 * far edge; a junction has no caps.
 */
export interface FenceArms {
  x0: number
  x1: number
  y0: number
  y1: number
  capE: boolean
  capW: boolean
  capN: boolean
  capS: boolean
  /** Distance of a capped end post from the cell centre; 0.46 m when unset. */
  postE?: number
  postW?: number
  postN?: number
  postS?: number
  /** Angled arms reaching across a construction-axis transition. */
  extraLinks?: readonly AngledFenceLink[]
}

/** Thickness of a stair balustrade standing on a landing cell's edge, metres. */
const STAIR_RAIL_EDGE = 0.07
/** The gap a fence leaves between its end and a stair balustrade face, metres. */
const STAIR_RAIL_GAP = 0.005
/** A capped fence end post stands this far inside the end of its panel, metres. */
const FENCE_END_POST_SETBACK = 0.055

/**
 * Pull a fence panel back from the sides of its cell where a stair balustrade
 * stands (`FenceConnectionIndex.railSides`). A fence standing on a stair landing
 * would otherwise run its rail, glass and end post straight through the
 * balustrade's newel return and glazing at the cell edge. The panel now ends
 * flush against the balustrade's inner face, with its end post seated clear of
 * the newel, so the fence reads as snapped to the stair rather than overlapping.
 */
export function fenceArmsAgainstRails(arms: FenceArms, rails: FenceNeighbours | undefined): FenceArms {
  if (!rails) return arms
  const reach = 0.5 - STAIR_RAIL_EDGE - STAIR_RAIL_GAP
  const out: FenceArms = { ...arms }
  if (rails.e && out.x1 > reach) out.x1 = reach
  if (rails.w && out.x0 < -reach) out.x0 = -reach
  if (rails.n && out.y1 > reach) out.y1 = reach
  if (rails.s && out.y0 < -reach) out.y0 = -reach
  if (rails.e && arms.capE) out.postE = reach - FENCE_END_POST_SETBACK
  if (rails.w && arms.capW) out.postW = reach - FENCE_END_POST_SETBACK
  if (rails.n && arms.capN) out.postN = reach - FENCE_END_POST_SETBACK
  if (rails.s && arms.capS) out.postS = reach - FENCE_END_POST_SETBACK
  return out
}

export function fenceArms(rot: number | undefined, nb: FenceNeighbours, extraLinks?: readonly AngledFenceLink[]): FenceArms {
  const rotEven = ((((rot ?? 0) % 4) + 4) % 4) % 2 === 0
  const sameAxisDeg = (nb.e ? 1 : 0) + (nb.w ? 1 : 0) + (nb.n ? 1 : 0) + (nb.s ? 1 : 0)
  const extraDeg = extraLinks?.length ?? 0
  const degree = sameAxisDeg + extraDeg
  let capE = false
  let capW = false
  let capN = false
  let capS = false
  if (degree === 0) {
    // A lone panel: full length on its rotation axis, a post at each end.
    if (rotEven) capE = capW = true
    else capN = capS = true
  } else if (degree === 1) {
    // A run end: cap the far edge opposite the single neighbour, on that axis.
    if (sameAxisDeg === 1) {
      if (nb.e) capW = true
      else if (nb.w) capE = true
      else if (nb.n) capS = true
      else if (nb.s) capN = true
    } else if (extraLinks && extraLinks.length > 0) {
      const a = extraLinks[0].angle
      if (rotEven) {
        if (Math.cos(a) >= 0) capW = true
        else capE = true
      } else {
        if (Math.sin(a) >= 0) capS = true
        else capN = true
      }
    }
  }
  const res: FenceArms = {
    x0: nb.w || capW ? -0.5 : 0,
    x1: nb.e || capE ? 0.5 : 0,
    y0: nb.s || capS ? -0.5 : 0,
    y1: nb.n || capN ? 0.5 : 0,
    capE,
    capW,
    capN,
    capS,
  }
  if (extraLinks && extraLinks.length > 0) res.extraLinks = extraLinks
  return res
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) connectionIndexes.delete(modules)
})
