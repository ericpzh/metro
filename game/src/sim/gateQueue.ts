// Turnstile queueing, cabinet clearance, and passage-corridor protection.
//
// A fare gate's stainless cabinet is 1.50 m long along its passage axis (±0.75 m
// from the cell centre) and 0.30 m wide on its local -x edge ([-0.50, -0.20]),
// leaving a 0.70 m clear channel ([-0.20, +0.50], centred at local x = +0.15).
//
// Waiters form calm, spaced slots outside the turnstile throat (pitch > PERSONAL_SPACE
// so collision relaxation does not churn them), gently staggered so they read as a
// natural crowd rather than a rigid ruler line, while keeping:
//  1. Every turnstile cabinet solid against crowd shoves.
//  2. Every turnstile's throat and active passage runway clear — neither a gate's
//     own fan-out nor a neighbouring gate's queue may block entering or exiting
//     passengers.
//  3. Opposing-direction waiters on a two-way gate stepped laterally aside (when
//     non-gate flanking floor exists) or held back past the exit runway while
//     traffic streams out toward them.

import { PERSONAL_SPACE } from './constants.ts'
import { moduleRot } from './blockAxis.ts'
import { gateHasLane } from './gates.ts'
import { rampMoveClear } from './rampCollision.ts'
import { roadContainsPoint, roadMoveClear, type Road } from './roads.ts'
import { EDGE_KIND, walkNodeAtWorld, type ServerDef, type StationGraph } from './station.ts'
import { rotateLocal } from './track.ts'
import type { Module } from './types.ts'
import { clearWalkSegment } from './walkingSpace.ts'

/** Centre of the 0.70 m clear channel ([-0.20, +0.50]) in gate-local x. */
export const GATE_LANE_CENTER_U = 0.15
/** Half-length along passage axis that stays strictly clear of waiting bodies (cabinet ±0.75 + 0.17 m). */
export const GATE_THROAT_HALF = 0.92
/** Protected approach/exit passage corridor length from a working gate's centre. */
export const GATE_CORRIDOR_REACH = 2.20
/** Rank-0 staging depth along the waiting axis (0.40 m clear of the 0.75 m cabinet nose). */
export const GATE_QUEUE_FIRST_DEPTH = 1.15
/** Longitudinal spacing between queued passengers (> PERSONAL_SPACE = 0.80 so collisions stay quiet). */
export const GATE_QUEUE_PITCH = 0.88
/** Minimum stand-back depth when opposing traffic is actively exiting toward this side in a bank. */
export const GATE_QUEUE_BLOCKED_DEPTH = 2.05
/** Exit runway length kept clear of opposing waiters while people stream out. */
export const GATE_EXIT_RUNWAY = 1.90
/** Solid cabinet collision box in gate-local (u, v) — never covers any cell centre. */
export const GATE_CABINET_U_MIN = -0.62
export const GATE_CABINET_U_MAX = -0.08
export const GATE_CABINET_V_HALF = 0.82

const MAX_CACHED_SLOTS = 36
const SLOT_MIN_SEP = Math.max(PERSONAL_SPACE + 0.04, 0.84)

export interface GateCabinetBox {
  gx: number
  gy: number
  floorZ: number
  fx: number
  fy: number
  lx: number
  ly: number
}

export interface GateGeometry {
  serverId: number
  node: number
  gx: number
  gy: number
  gz: number
  floorZ: number
  /** Passage forward axis (unit cardinal vector). */
  fx: number
  fy: number
  /** Lateral axis from cabinet toward lane (unit cardinal vector). */
  lx: number
  ly: number
  /** True when the physical cabinet orientation matches the graph crossing axis. */
  rotAligned: boolean
  /** Lane centreline offset along [lx, ly] (+0.15 m when aligned, 0 otherwise). */
  laneCenterU: number
  /** Cached non-blocking slot pools keyed by `(sideSign > 0 ? 2 : 0) | (blocked ? 1 : 0)`. */
  slots: Array<Float32Array | null>
  /** Per-tick dynamic pass flags refreshed before stepping agents. */
  passingPos: boolean
  passingNeg: boolean
  /** Current queue count and farthest queued depth per side (for tail-joining). */
  countPos: number
  countNeg: number
  tailDepthPos: number
  tailDepthNeg: number
}

export interface FloorGateData {
  gates: GateGeometry[]
  cabinets: GateCabinetBox[]
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface GateField {
  byServer: Map<number, GateGeometry>
  byFloor: Map<number, FloorGateData>
}

function floorZOf(z: number): number {
  return Math.round((z - 1) * 2) / 2
}

/** Deterministic [0, 1) hash from agent id and salt — never touches Rng. */
export function gateAgentHash(id: number, salt: number): number {
  let h = (Math.imul(id | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b)) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

/**
 * Determine whether a gate's crossing axis matches `gateRot`, or if a legacy/test
 * two-way gate crosses perpendicular to its default rotation.
 */
function resolveGateAxes(g: StationGraph, s: ServerDef): {
  fx: number; fy: number; lx: number; ly: number; rotAligned: boolean
} {
  const [rfx, rfy] = rotateLocal(s.gateRot, 0, 1)
  const [rlx, rly] = rotateLocal(s.gateRot, 1, 0)
  if (s.gateMode && s.gateMode !== 'both') {
    return { fx: rfx, fy: rfy, lx: rlx, ly: rly, rotAligned: true }
  }
  const n = s.node
  const gx = g.nodeX[n], gy = g.nodeY[n], gz = g.nodeZ[n]
  const nz = g.nodeZone[n]
  let zoneAlongF = false
  let zoneAlongL = false
  let walkAlongF = false
  let walkAlongL = false
  for (let e = g.adjStart[n]; e < g.adjStart[n + 1]; e++) {
    if (g.adjKind[e] !== EDGE_KIND.walk) continue
    const nb = g.adjTo[e]
    if (Math.abs(g.nodeZ[nb] - gz) > 0.01) continue
    const dx = g.nodeX[nb] - gx
    const dy = g.nodeY[nb] - gy
    const len = Math.hypot(dx, dy)
    if (len < 1e-4) continue
    const ux = dx / len, uy = dy / len
    const isF = Math.abs(ux * rfx + uy * rfy) > 0.7 && Math.abs(ux * rlx + uy * rly) < 0.35
    const isL = Math.abs(ux * rlx + uy * rly) > 0.7 && Math.abs(ux * rfx + uy * rfy) < 0.35
    if (isF) {
      walkAlongF = true
      if (g.nodeZone[nb] !== nz) zoneAlongF = true
    } else if (isL) {
      walkAlongL = true
      if (g.nodeZone[nb] !== nz) zoneAlongL = true
    }
  }
  if ((zoneAlongL && !zoneAlongF) || (!walkAlongF && walkAlongL)) {
    return { fx: rlx, fy: rly, lx: -rfx, ly: -rfy, rotAligned: false }
  }
  return { fx: rfx, fy: rfy, lx: rlx, ly: rly, rotAligned: true }
}

/** Build the precomputed per-floor turnstile geometry and solid cabinet boxes. */
export function buildGateField(g: StationGraph, modules: readonly Module[]): GateField {
  const byServer = new Map<number, GateGeometry>()
  const byFloor = new Map<number, FloorGateData>()

  const getFloor = (fz: number): FloorGateData => {
    let data = byFloor.get(fz)
    if (!data) {
      data = { gates: [], cabinets: [], minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
      byFloor.set(fz, data)
    }
    return data
  }

  const expand = (data: FloorGateData, gx: number, gy: number): void => {
    const pad = GATE_CORRIDOR_REACH + 1.0
    if (gx - pad < data.minX) data.minX = gx - pad
    if (gx + pad > data.maxX) data.maxX = gx + pad
    if (gy - pad < data.minY) data.minY = gy - pad
    if (gy + pad > data.maxY) data.maxY = gy + pad
  }

  for (const s of g.servers) {
    if (s.kind !== 'gate') continue
    const n = s.node
    const gx = g.nodeX[n], gy = g.nodeY[n], gz = g.nodeZ[n]
    const fz = floorZOf(gz)
    const { fx, fy, lx, ly, rotAligned } = resolveGateAxes(g, s)
    const geo: GateGeometry = {
      serverId: s.id,
      node: n,
      gx,
      gy,
      gz,
      floorZ: fz,
      fx,
      fy,
      lx,
      ly,
      rotAligned,
      laneCenterU: rotAligned ? GATE_LANE_CENTER_U : 0,
      slots: [null, null, null, null],
      passingPos: false,
      passingNeg: false,
      countPos: 0,
      countNeg: 0,
      tailDepthPos: 0,
      tailDepthNeg: 0,
    }
    byServer.set(s.id, geo)
    const floor = getFloor(fz)
    floor.gates.push(geo)
    expand(floor, gx, gy)
    if (rotAligned) {
      floor.cabinets.push({ gx, gy, floorZ: fz, fx, fy, lx, ly })
    }
  }

  // Also register solid steel cabinets for doorless fence-gates at the ends of turnstile rows.
  for (const m of modules) {
    if (m.type !== 'gate' || gateHasLane(m)) continue
    const rot = moduleRot(m)
    const [fx, fy] = rotateLocal(rot, 0, 1)
    const [lx, ly] = rotateLocal(rot, 1, 0)
    const gx = m.x + 0.5 + (m.railOffset?.[0] ?? 0)
    const gy = m.y + 0.5 + (m.railOffset?.[1] ?? 0)
    const fz = m.z
    const floor = getFloor(fz)
    floor.cabinets.push({ gx, gy, floorZ: fz, fx, fy, lx, ly })
    expand(floor, gx, gy)
  }

  return { byServer, byFloor }
}

/** True when `(x, y)` lies inside a turnstile cabinet box on `floorZ`. */
export function insideGateCabinet(field: GateField, x: number, y: number, floorZ: number): GateCabinetBox | null {
  const floor = field.byFloor.get(floorZ)
  if (!floor || floor.cabinets.length === 0) return null
  if (x < floor.minX || x > floor.maxX || y < floor.minY || y > floor.maxY) return null
  const cabs = floor.cabinets
  for (let i = 0; i < cabs.length; i++) {
    const c = cabs[i]
    const dx = x - c.gx
    const dy = y - c.gy
    if (dx > 1.2 || dx < -1.2 || dy > 1.2 || dy < -1.2) continue
    const u = dx * c.lx + dy * c.ly
    if (u <= GATE_CABINET_U_MIN || u >= GATE_CABINET_U_MAX) continue
    const v = dx * c.fx + dy * c.fy
    if (v > -GATE_CABINET_V_HALF && v < GATE_CABINET_V_HALF) return c
  }
  return null
}

/** True when movement `(ax, ay) -> (nx, ny)` stays out of turnstile cabinets (allowing escape if already inside). */
export function gateCabinetMoveClear(
  field: GateField,
  ax: number,
  ay: number,
  nx: number,
  ny: number,
  floorZ: number,
): boolean {
  const hit = insideGateCabinet(field, nx, ny, floorZ)
  if (!hit) return true
  // If the agent is already trapped inside this same cabinet (e.g. after a live edit),
  // allow steps that move it closer to the lane/outside rather than freezing it in place.
  const prev = insideGateCabinet(field, ax, ay, floorZ)
  if (prev !== hit) return false
  const prevU = (ax - hit.gx) * hit.lx + (ay - hit.gy) * hit.ly
  const prevV = (ax - hit.gx) * hit.fx + (ay - hit.gy) * hit.fy
  const nextU = (nx - hit.gx) * hit.lx + (ny - hit.gy) * hit.ly
  const nextV = (ny - hit.gy) * hit.fx + (ny - hit.gy) * hit.fy
  const prevPen = Math.min(prevU - GATE_CABINET_U_MIN, GATE_CABINET_U_MAX - prevU, GATE_CABINET_V_HALF - Math.abs(prevV))
  const nextPen = Math.min(nextU - GATE_CABINET_U_MIN, GATE_CABINET_U_MAX - nextU, GATE_CABINET_V_HALF - Math.abs(nextV))
  return nextPen < prevPen
}

/** True when `(x, y)` lies inside gate `g`'s throat or protected passage corridor. */
export function inGateCorridor(
  geo: GateGeometry,
  x: number,
  y: number,
  reach: number,
  laneHalfWidth = 0.43,
): boolean {
  const dx = x - geo.gx
  const dy = y - geo.gy
  const v = dx * geo.fx + dy * geo.fy
  if (Math.abs(v) >= reach) return false
  const u = dx * geo.lx + dy * geo.ly
  return Math.abs(u - geo.laneCenterU) < laneHalfWidth
}

/** True when `(x, y)` lies inside gate `g`'s hard throat (cabinet + wing leaves + nose clearance). */
export function inGateThroat(geo: GateGeometry, x: number, y: number): boolean {
  const dx = x - geo.gx
  const dy = y - geo.gy
  const v = dx * geo.fx + dy * geo.fy
  if (Math.abs(v) >= GATE_THROAT_HALF) return false
  const u = dx * geo.lx + dy * geo.ly
  return u > -0.55 && u < 0.55
}

/** True when `(x, y)` lies inside the active exit runway on `sideSign` of `geo`. */
export function inGateExitRunway(geo: GateGeometry, sideSign: 1 | -1, x: number, y: number): boolean {
  const dx = x - geo.gx
  const dy = y - geo.gy
  const depth = (dx * geo.fx + dy * geo.fy) * sideSign
  if (depth <= -GATE_THROAT_HALF || depth >= GATE_EXIT_RUNWAY) return false
  const u = dx * geo.lx + dy * geo.ly
  return Math.abs(u - geo.laneCenterU) < 0.46
}

/**
 * Determine which physical side (`+1` or `-1` along `[geo.fx, geo.fy]`) a queued
 * passenger is waiting on. Uses `gateWaitNode` first, then live position, then `gateDir`.
 */
export function gateWaitSideSign(
  g: StationGraph,
  geo: GateGeometry,
  gateWaitNode: number,
  ax: number,
  ay: number,
  gateDir: number,
): 1 | -1 {
  if (gateWaitNode >= 0 && gateWaitNode !== geo.node) {
    const dot = (g.nodeX[gateWaitNode] - geo.gx) * geo.fx + (g.nodeY[gateWaitNode] - geo.gy) * geo.fy
    if (Math.abs(dot) > 0.25) return dot > 0 ? 1 : -1
  }
  const posDot = (ax - geo.gx) * geo.fx + (ay - geo.gy) * geo.fy
  if (Math.abs(posDot) > 0.05) return posDot > 0 ? 1 : -1
  return gateDir > 0 ? -1 : 1
}

/**
 * Return (and lazily cache) ordered, non-blocking waiting slots `[x0, y0, ...]`
 * on `sideSign` of `geo`.
 *
 * - Every slot lies on walkable floor in the same zone, clear of walls, ramps,
 *   roads, and steel cabinets.
 * - No slot ever enters any turnstile's throat or any OTHER turnstile's protected
 *   passage corridor (`GATE_CORRIDOR_REACH`).
 * - When `blocked` is true (opposing traffic is actively exiting through this
 *   side), slots avoid THIS gate's exit runway too — preferring non-gate flanking
 *   space beside the lane, or holding back beyond `GATE_QUEUE_BLOCKED_DEPTH` in a
 *   bank of adjacent turnstiles.
 */
export function gateWaitingSlots(
  g: StationGraph,
  field: GateField,
  roads: readonly Road[],
  geo: GateGeometry,
  sideSign: 1 | -1,
  blocked: boolean,
): Float32Array {
  const key = (sideSign > 0 ? 2 : 0) | (blocked ? 1 : 0)
  const cached = geo.slots[key]
  if (cached) return cached

  const ax = geo.fx * sideSign
  const ay = geo.fy * sideSign
  const lx = geo.lx
  const ly = geo.ly
  const fz = geo.floorZ
  const gz = geo.gz
  const floorGates = field.byFloor.get(fz)?.gates ?? []
  const staffDoorWalls = g.staffDoorWalls.get(fz)

  // Anchor cell directly outside the gate on this waiting side.
  const waitNode = walkNodeAtWorld(g, geo.gx + ax, geo.gy + ay, fz)
  const waitZone = waitNode !== undefined ? g.nodeZone[waitNode] : g.nodeZone[geo.node]
  const anchorX = waitNode !== undefined ? g.nodeX[waitNode] + lx * geo.laneCenterU : geo.gx + ax
  const anchorY = waitNode !== undefined ? g.nodeY[waitNode] + ly * geo.laneCenterU : geo.gy + ay
  const anchorNode = walkNodeAtWorld(g, anchorX, anchorY, fz)
  const refX = anchorNode !== undefined ? anchorX : waitNode !== undefined ? g.nodeX[waitNode] : geo.gx + ax
  const refY = anchorNode !== undefined ? anchorY : waitNode !== undefined ? g.nodeY[waitNode] : geo.gy + ay

  const out: number[] = []
  const pointAt = (u: number, depth: number): [number, number] => [
    geo.gx + lx * u + ax * depth,
    geo.gy + ly * u + ay * depth,
  ]

  const isPointClear = (x: number, y: number, fromX: number, fromY: number): boolean => {
    const n = walkNodeAtWorld(g, x, y, fz)
    if (n === undefined) return false
    if (g.nodeZone[n] !== waitZone) return false
    if (g.serverForNode.has(n) || g.screeningDirections.has(n)) return false
    if (roadContainsPoint(roads, x, y, fz)) return false
    if (insideGateCabinet(field, x, y, fz)) return false
    // Must stay outside every turnstile's throat and every OTHER turnstile's passage corridor.
    for (let i = 0; i < floorGates.length; i++) {
      const other = floorGates[i]
      if (inGateThroat(other, x, y)) return false
      if (other.serverId !== geo.serverId) {
        if (inGateCorridor(other, x, y, GATE_CORRIDOR_REACH, 0.46)) return false
      } else if (blocked) {
        if (inGateExitRunway(geo, sideSign, x, y)) return false
      }
    }
    if (!clearWalkSegment(g, fromX, fromY, x, y, gz)) return false
    if (!roadMoveClear(roads, fromX, fromY, x, y, fz)) return false
    if (!rampMoveClear(g.rampWalls, fromX, fromY, x, y, fz)) return false
    if (staffDoorWalls && !rampMoveClear(staffDoorWalls, fromX, fromY, x, y, fz)) return false
    for (let i = 0; i < out.length; i += 2) {
      if (Math.hypot(x - out[i], y - out[i + 1]) < SLOT_MIN_SEP) return false
    }
    return true
  }

  const tryAdd = (x: number, y: number, fromX = refX, fromY = refY): boolean => {
    if (out.length >= MAX_CACHED_SLOTS * 2) return false
    if (isPointClear(x, y, fromX, fromY)) {
      out.push(x, y)
      return true
    }
    // Allow queues to bend around a pillar or booth wall from an already-accepted slot.
    for (let i = out.length - 2; i >= 0 && i >= out.length - 12; i -= 2) {
      if (Math.hypot(x - out[i], y - out[i + 1]) <= 2.2 && isPointClear(x, y, out[i], out[i + 1])) {
        out.push(x, y)
        return true
      }
    }
    return false
  }

  if (!blocked) {
    // Phase 1: Calm spaced column straight behind this gate's lane (up to 8 deep).
    let prevX = refX, prevY = refY
    for (let k = 0; k < 8; k++) {
      const [x, y] = pointAt(geo.laneCenterU, GATE_QUEUE_FIRST_DEPTH + k * GATE_QUEUE_PITCH)
      if (!isPointClear(x, y, prevX, prevY)) break
      out.push(x, y)
      prevX = x
      prevY = y
    }
    const clearOfNeighbourQueues = (x: number, y: number): boolean => {
      for (let i = 0; i < floorGates.length; i++) {
        const other = floorGates[i]
        if (other.serverId === geo.serverId) continue
        if (inGateCorridor(other, x, y, 6.8, 0.50)) return false
      }
      return true
    }
    // Phase 2a: Fan out into genuinely open concourse floor outside every
    // neighbouring turnstile's queue column (e.g. beyond the end of a gate bank
    // or behind the whole bank's queues).
    const fanDepths = [
      GATE_CORRIDOR_REACH + 0.12,
      GATE_CORRIDOR_REACH + 0.12 + GATE_QUEUE_PITCH,
      GATE_CORRIDOR_REACH + 0.12 + GATE_QUEUE_PITCH * 2,
      GATE_CORRIDOR_REACH + 0.12 + GATE_QUEUE_PITCH * 3,
      GATE_CORRIDOR_REACH + 0.12 + GATE_QUEUE_PITCH * 4,
      GATE_CORRIDOR_REACH + 0.12 + GATE_QUEUE_PITCH * 5,
      GATE_CORRIDOR_REACH + 0.12 + GATE_QUEUE_PITCH * 6,
      GATE_QUEUE_FIRST_DEPTH,
      GATE_QUEUE_FIRST_DEPTH + GATE_QUEUE_PITCH,
    ]
    const latSteps = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]
    for (const d of fanDepths) {
      for (const m of latSteps) {
        if (out.length >= MAX_CACHED_SLOTS * 2) break
        const [x, y] = pointAt(geo.laneCenterU + m * 0.92, d)
        if (!clearOfNeighbourQueues(x, y)) continue
        tryAdd(x, y)
      }
    }
    // Phase 2b: Overflow behind deep queues if concourse space is tight, still
    // strictly outside every turnstile's GATE_CORRIDOR_REACH passage runway.
    for (const d of fanDepths) {
      if (d < GATE_CORRIDOR_REACH + 0.1) continue
      for (const m of latSteps) {
        if (out.length >= MAX_CACHED_SLOTS * 2) break
        const [x, y] = pointAt(geo.laneCenterU + m * 0.92, d)
        tryAdd(x, y)
      }
    }
  } else {
    // Blocked side (opposing traffic is streaming OUT through this mouth):
    // Phase 1: Polite flanking positions beside the exit lane when non-gate floor exists
    // (isolated gate or outer edge of a turnstile bank).
    for (const d of [GATE_QUEUE_FIRST_DEPTH, GATE_QUEUE_FIRST_DEPTH + GATE_QUEUE_PITCH]) {
      for (const m of [1, -1, 2, -2]) {
        if (out.length >= MAX_CACHED_SLOTS * 2) break
        const [x, y] = pointAt(geo.laneCenterU + m * 0.95, d)
        tryAdd(x, y)
      }
    }
    // Phase 2: Stand back behind the exit runway (for middle gates in a turnstile bank),
    // keeping 0..GATE_EXIT_RUNWAY wide open for exiting passengers to disperse.
    const backDepths = [
      GATE_QUEUE_BLOCKED_DEPTH,
      GATE_QUEUE_BLOCKED_DEPTH + GATE_QUEUE_PITCH,
      GATE_QUEUE_BLOCKED_DEPTH + GATE_QUEUE_PITCH * 2,
      GATE_QUEUE_BLOCKED_DEPTH + GATE_QUEUE_PITCH * 3,
      GATE_QUEUE_BLOCKED_DEPTH + GATE_QUEUE_PITCH * 4,
      GATE_QUEUE_BLOCKED_DEPTH + GATE_QUEUE_PITCH * 5,
    ]
    for (const d of backDepths) {
      for (const m of [0, 1, -1, 2, -2, 3, -3]) {
        if (out.length >= MAX_CACHED_SLOTS * 2) break
        const [x, y] = pointAt(geo.laneCenterU + m * 0.92, d)
        tryAdd(x, y)
      }
    }
  }

  // Fallback for tiny 1-cell vestibules where no deeper floor exists: still hold clear of throat.
  if (out.length === 0) {
    const [fx, fy] = pointAt(geo.laneCenterU, Math.max(GATE_THROAT_HALF + 0.06, 0.98))
    if (walkNodeAtWorld(g, fx, fy, fz) !== undefined) {
      out.push(fx, fy)
    } else {
      out.push(refX, refY)
    }
  }

  const packed = Float32Array.from(out)
  geo.slots[key] = packed
  return packed
}

/**
 * Small, deterministic organic stagger (±0.07 m lateral, ±0.03 m longitudinal) so a
 * turnstile queue looks natural rather than ruler-straight, while keeping neighbouring
 * ranks (>= 0.82 m) and neighbouring lanes (>= 0.86 m) strictly outside PERSONAL_SPACE (0.80 m).
 */
export function applySlotOrganicOffset(
  g: StationGraph,
  field: GateField,
  geo: GateGeometry,
  sideSign: 1 | -1,
  blocked: boolean,
  agentId: number,
  baseX: number,
  baseY: number,
): [number, number] {
  const jU = (gateAgentHash(agentId, 1) - 0.5) * 0.14
  const jD = (gateAgentHash(agentId, 2) - 0.5) * 0.06
  const x = baseX + geo.lx * jU + geo.fx * sideSign * jD
  const y = baseY + geo.ly * jU + geo.fy * sideSign * jD
  const n = walkNodeAtWorld(g, x, y, geo.floorZ)
  if (n === undefined || g.serverForNode.has(n) || insideGateCabinet(field, x, y, geo.floorZ)) {
    return [baseX, baseY]
  }
  const floorGates = field.byFloor.get(geo.floorZ)?.gates
  if (floorGates) {
    for (let i = 0; i < floorGates.length; i++) {
      const other = floorGates[i]
      if (inGateThroat(other, x, y)) return [baseX, baseY]
      if (other.serverId !== geo.serverId) {
        if (inGateCorridor(other, x, y, GATE_CORRIDOR_REACH, 0.44)) return [baseX, baseY]
      } else if (blocked && inGateExitRunway(geo, sideSign, x, y)) {
        return [baseX, baseY]
      }
    }
  }
  return [x, y]
}
