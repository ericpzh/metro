import type { GraphicsQuality } from '../../detailPolicy.ts'
import { CONTACT_WIRE_Z, RAIL_CENTRE_OFFSET } from '../../../sim/constants.ts'
import { exitFootprintCells } from '../../../sim/exits.ts'
import { moduleFootprint } from '../../../sim/placement.ts'
import { roadLayout, type Road } from '../../../sim/roads.ts'
import { GROUND_TRACK_MAX_Z, bridgeBarrierTop } from '../../../sim/structures.ts'
import {
  bridgeStopperEnd,
  normRot,
  thirdRailSide,
  trackBedStyle,
  trackCatenaryStyle,
  trackHeadroom,
  trackSide,
  trackSideFixtureOffset,
  type TrackModule,
} from '../../../sim/track.ts'
import type { BridgeRailing, StationData, TrackCatenaryStyle } from '../../../sim/types.ts'

// Use only authored surface occupancy. Tunnels can extend hundreds of metres
// beyond an entrance, and the chunk window also includes unbuilt ground.
const MARGIN = 14
const GROUND_CORRIDOR_MERGE_GAP = 4
type Span = { lo: number; hi: number }
export type FrontageProp = {
  kind: 'ash' | 'oak' | 'camphor' | 'bench' | 'bush' | 'grass'
  x: number; y: number; z: number; scale: number; angle: number
  start: number; end: number; depth?: number
}
type Link = Span & { length: number; lanes: number }

export type TrackExtension = {
  vertical: boolean
  high: boolean
  lo: number
  hi: number
  cap: number
  length: number
  z: number
  d: number
  span: number
  ballast: boolean
  power: 'third-rail' | 'catenary'
  catenaryStyle: TrackCatenaryStyle
  railing: BridgeRailing
  mastSign: 1 | -1
}

export type TrackBoxEmitter = (
  uCenter: number,
  distStart: number,
  distLen: number,
  widthU: number,
  zBottom: number,
  heightZ: number,
  rgb: number,
  paint?: number,
) => void

export function trackCorridorBounds(t: Pick<TrackExtension, 'lo' | 'hi' | 'span'>): [number, number] {
  const center = (t.lo + t.hi) / 2
  const half = Math.max(t.hi - t.lo, t.span) / 2
  return [center - half, center + half]
}

export function mergeSpans(spans: readonly [number, number][], gap = 0): [number, number][] {
  if (spans.length === 0) return []
  const sorted = [...spans].sort((a, b) => a[0] - b[0])
  const out: [number, number][] = [[sorted[0]![0], sorted[0]![1]]]
  for (let i = 1; i < sorted.length; i++) {
    const [lo, hi] = sorted[i]!
    const prev = out[out.length - 1]!
    if (lo <= prev[1] + gap) prev[1] = Math.max(prev[1], hi)
    else out.push([lo, hi])
  }
  return out
}

function splitInterval(start: number, end: number, cutouts: readonly [number, number][]): [number, number][] {
  let segs: [number, number][] = [[start, end]]
  for (const [c0, c1] of cutouts) {
    if (c1 <= start || c0 >= end) continue
    const next: [number, number][] = []
    for (const [s0, s1] of segs) {
      if (c1 <= s0 || c0 >= s1) { next.push([s0, s1]); continue }
      if (c0 > s0 + 0.05) next.push([s0, c0])
      if (c1 < s1 - 0.05) next.push([c1, s1])
    }
    segs = next
  }
  return segs
}

/**
 * Emit centimetre-grid boxes for a single extended ground or bridge track over
 * `[distStart, distEnd]` measured outward from the player track's open end (`cap`).
 * Shared by StationFrontage (inside the 14 m border) and CityBlocks (out to the horizon).
 */
export function emitTrackExtensionParts(
  emit: TrackBoxEmitter,
  uc: number,
  t: Pick<TrackExtension, 'z' | 'd' | 'span' | 'ballast' | 'power' | 'catenaryStyle' | 'railing' | 'mastSign'>,
  distStart: number,
  distEnd: number,
  quality: GraphicsQuality,
  roadCrossings: readonly [number, number][] = [],
  skipPierAt?: (dist: number) => boolean,
): void {
  const len = distEnd - distStart
  if (len <= 0.05) return
  const low = quality === 'low'
  const balanced = quality === 'balanced'
  const elevated = t.z > GROUND_TRACK_MAX_Z
  const flushGround = t.z <= 1
  const baseZ = t.z - 1
  const d = t.d
  const span = t.span

  const inCrossing = (dist: number): boolean => {
    for (const [r0, r1] of roadCrossings) if (dist >= r0 && dist <= r1) return true
    return false
  }

  let bedTop: number
  let railFootZ: number
  let railTop: number
  if (flushGround) {
    bedTop = t.ballast ? 0.13 : 0.09
    railFootZ = bedTop + 0.05
    railTop = railFootZ + 0.10
    const trackSegs = splitInterval(distStart, distEnd, roadCrossings)
    for (const [s0, s1] of trackSegs) {
      const segLen = s1 - s0
      if (t.ballast) {
        emit(uc, s0, segLen, d, 0.03, 0.05, 0x6b6d6a, 8)
        emit(uc, s0, segLen, Math.max(1.6, d - 0.36), 0.08, 0.05, 0x7b7c78, 8)
      } else {
        emit(uc, s0, segLen, d, 0.03, 0.04, 0x90928d, 6)
        emit(uc, s0, segLen, Math.max(0.8, d - 0.52), 0.07, 0.02, 0x9b9d98, 6)
      }
    }
    for (const [r0, r1] of roadCrossings) {
      const c0 = Math.max(distStart, r0), c1 = Math.min(distEnd, r1)
      if (c1 > c0 + 0.05) emit(uc, c0, c1 - c0, d, 0.04, 0.08, 0x7d8084, 6)
    }
  } else {
    const deckBottom = baseZ - 1
    bedTop = baseZ - 0.46
    const deckH = bedTop - deckBottom
    railFootZ = bedTop + 0.07
    railTop = baseZ - 0.264
    // Concrete deck slab matching TrackModel's bridge-deck.
    emit(uc, distStart, len, span, deckBottom, deckH, 0xa8aaa6, 6)
    if (t.ballast) {
      emit(uc, distStart, len, Math.max(1.6, d - 0.16), bedTop, 0.08, 0x767774, 8)
    } else if (!low) {
      emit(uc, distStart, len, Math.max(0.8, d - 0.52), bedTop, 0.04, 0x9b9d98, 6)
    }
    // Concrete viaduct piers (1 x 1 m matching BridgePillars.ts) every 8 m near / 16 m far (24 m on Low).
    if (elevated && deckBottom > 0.05) {
      const emitPiers = (from: number, to: number, pitch: number) => {
        const first = Math.ceil((from + 0.5) / pitch) * pitch
        for (let p = first; p <= to - 0.5; p += pitch) {
          if (skipPierAt?.(p) || inCrossing(p)) continue
          emit(uc, p - 0.5, 1.0, 1.0, 0, deckBottom, 0x9fa19c, 6)
        }
      }
      if (low) {
        emitPiers(distStart, distEnd, 24)
      } else {
        const split = Math.min(distEnd, 144)
        if (split > distStart) emitPiers(distStart, split, 8)
        if (distEnd > split) emitPiers(Math.max(distStart, split), distEnd, 16)
      }
    }
    // Side concrete shoulders and railings / sound barriers.
    if (t.railing !== 'none') {
      const supportOffset = trackSideFixtureOffset(d, 0)
      const shoulderDepth = Math.max(0.18, (span - d) / 2)
      const soundBarrier = t.railing === 'sound-barrier' || t.railing === 'sound-barrier-half'
      const shoulderTop = baseZ + (soundBarrier ? 0.5 : 0.55)
      const top = baseZ + bridgeBarrierTop(t.railing)
      for (const s of [-1, 1]) {
        const sy = uc + s * supportOffset
        const shY = uc + s * (d / 2 + shoulderDepth / 2)
        if (!low) emit(shY, distStart, len, shoulderDepth, bedTop, shoulderTop - bedTop, 0xa8aaa6, 6)
        if (soundBarrier) {
          const mid = shoulderTop + (top - shoulderTop) * 2 / 3
          if (low) {
            emit(sy, distStart, len, 0.14, bedTop, mid - bedTop, 0xd0d3cf, 0)
            emit(sy, distStart, len, 0.09, mid, top - mid, 0x7b97a8, 0)
          } else {
            emit(sy, distStart, len, 0.09, shoulderTop, mid - shoulderTop - 0.04, 0xd6d8d4, 0)
            emit(sy, distStart, len, 0.12, mid - 0.04, 0.08, 0x6f7780, 0)
            emit(sy, distStart, len, 0.07, mid + 0.04, top - mid - 0.12, 0x7b97a8, 0)
            emit(sy, distStart, len, 0.12, top - 0.08, 0.08, 0x6f7780, 0)
          }
        } else if (low) {
          emit(sy, distStart, len, 0.12, bedTop, top - bedTop, 0x82888e, 0)
        } else {
          emit(sy, distStart, len, 0.08, top - 0.07, 0.07, 0x707880, 0)
          emit(sy, distStart, len, 0.06, (shoulderTop + top) / 2, 0.05, 0x707880, 0)
        }
        if (!low) {
          const postPitch = balanced ? 8 : 4
          const postLimit = Math.min(distEnd, 104)
          if (postLimit > distStart) {
            const first = Math.ceil((distStart + 0.5) / postPitch) * postPitch
            for (let p = first; p <= postLimit - 0.5; p += postPitch) {
              emit(sy, p - 0.05, 0.10, soundBarrier ? 0.13 : 0.08, shoulderTop, top - shoulderTop, 0x565e66, 0)
            }
          }
        }
      }
    }
  }

  // Twin steel running rails at standard gauge (+/-0.7525 m).
  for (const s of [-1, 1]) {
    const ry = uc + s * RAIL_CENTRE_OFFSET
    if (low) {
      emit(ry, distStart, len, 0.10, railFootZ, Math.max(0.08, railTop - railFootZ), 0x9fa6ad, 0)
    } else {
      const webH = Math.max(0.04, (railTop - railFootZ) * 0.5)
      emit(ry, distStart, len, 0.13, railFootZ, webH, 0x534c46, 0)
      emit(ry, distStart, len, 0.07, railFootZ + webH, Math.max(0.04, railTop - railFootZ - webH), 0xb8bec4, 0)
    }
  }

  // Sleepers (detail-scaled with distance so Low stays lean and near views stay crisp).
  if (!low) {
    const sleeperSpan = Math.min(2.36, Math.max(1.86, d - 0.36))
    const sleeperZ = railFootZ - 0.05
    const emitSleepers = (from: number, to: number, pitch: number) => {
      const first = Math.ceil((from + 0.25) / pitch) * pitch
      for (let p = first; p <= to - 0.25; p += pitch) {
        if (flushGround && inCrossing(p)) continue
        emit(uc, p - 0.11, 0.22, sleeperSpan, sleeperZ, 0.05, 0xb0aea6, 0)
      }
    }
    if (balanced) {
      const nearEnd = Math.min(distEnd, 88)
      if (nearEnd > distStart) emitSleepers(distStart, nearEnd, 1.4)
      const midEnd = Math.min(distEnd, 180)
      if (midEnd > Math.max(distStart, nearEnd)) emitSleepers(Math.max(distStart, nearEnd), midEnd, 3.6)
    } else {
      const nearEnd = Math.min(distEnd, 88)
      if (nearEnd > distStart) emitSleepers(distStart, nearEnd, 0.8)
      const midEnd = Math.min(distEnd, 190)
      if (midEnd > Math.max(distStart, nearEnd)) emitSleepers(Math.max(distStart, nearEnd), midEnd, 2.4)
    }
  }

  // Power supply: third rail or overhead catenary gantries.
  if (t.power === 'third-rail') {
    const ty = uc + t.mastSign * 1.05
    const segs = flushGround ? splitInterval(distStart, distEnd, roadCrossings) : [[distStart, distEnd] as [number, number]]
    for (const [s0, s1] of segs) {
      if (!low) emit(ty, s0, s1 - s0, 0.10, railFootZ, 0.12, 0x464a4f, 0)
      emit(ty + t.mastSign * 0.08, s0, s1 - s0, 0.28, railTop + 0.05, 0.06, 0xd8b83d, 0)
    }
  } else if (t.catenaryStyle !== 'none') {
    const wireZ = Math.max(railTop + 2.5, baseZ + CONTACT_WIRE_Z)
    const gantryTop = wireZ + 0.72
    const messengerZ = wireZ + 0.38
    emit(uc, distStart, len, 0.04, wireZ, 0.04, 0x8c7058, 0)
    if (!low) emit(uc, distStart, len, 0.03, messengerZ, 0.03, 0x767c82, 0)
    const postU = uc + t.mastSign * trackSideFixtureOffset(d, 0)
    const armLo = Math.min(postU, uc - t.mastSign * 0.35)
    const armHi = Math.max(postU, uc - t.mastSign * 0.35)
    const mastBottom = flushGround ? 0.03 : bedTop
    const emitMasts = (from: number, to: number, pitch: number, regArm: boolean) => {
      const first = Math.ceil((from + 0.5) / pitch) * pitch
      for (let p = first; p <= to - 0.5; p += pitch) {
        if (flushGround && inCrossing(p)) continue
        emit(postU, p - 0.06, 0.12, 0.12, mastBottom, gantryTop + 0.08 - mastBottom, 0x4b5158, 0)
        emit((armLo + armHi) / 2, p - 0.04, 0.08, armHi - armLo, gantryTop - 0.04, 0.08, 0x4b5158, 0)
        if (regArm) {
          emit((postU + uc) / 2, p - 0.03, 0.06, Math.abs(postU - uc), wireZ + 0.14, 0.05, 0x626970, 0)
        }
      }
    }
    if (low) {
      const lim = Math.min(distEnd, 144)
      if (lim > distStart) emitMasts(distStart, lim, 24, false)
    } else {
      const split = Math.min(distEnd, 144)
      if (split > distStart) emitMasts(distStart, split, 8, !balanced || split <= 96)
      const farLim = Math.min(distEnd, 288)
      if (farLim > Math.max(distStart, split)) emitMasts(Math.max(distStart, split), farLim, 16, false)
    }
  }
}

function trackBounds(m: TrackModule): { vertical: boolean; x0: number; x1: number; y0: number; y1: number } {
  const rot = normRot(m.rot)
  const d = m.d ?? 1
  if (rot === 0) return { vertical: false, x0: m.x, x1: m.x + m.w, y0: m.y, y1: m.y + d }
  if (rot === 1) return { vertical: true, x0: m.x - d + 1, x1: m.x + 1, y0: m.y, y1: m.y + m.w }
  if (rot === 2) return { vertical: false, x0: m.x - m.w + 1, x1: m.x + 1, y0: m.y - d + 1, y1: m.y + 1 }
  return { vertical: true, x0: m.x, x1: m.x + d, y0: m.y - m.w + 1, y1: m.y + 1 }
}

function moduleVerticalRange(m: StationData['modules'][number]): [number, number] {
  if (m.type === 'track') return [Math.max(0, m.z - 1), m.z + trackHeadroom(m)]
  if (m.type === 'road') return [m.z, m.z + 4]
  if (m.type === 'sidewalk' || m.type === 'lawn' || m.type === 'tactile') return [m.z, m.z]
  if (m.type === 'pillar') return [m.z, m.z + (m.cfg.height ?? 5)]
  if (m.type === 'roof') return [m.z + 1, m.z + (m.cfg.variant === 'canopy' ? 5 : 10)]
  if (m.type === 'tree' || m.type === 'exit' || m.type === 'lift') return [m.z, m.z + 5]
  if (m.type === 'platform-edge') return [m.z, m.z + 3]
  const from = 'from' in m ? m.from : undefined
  const to = 'to' in m ? m.to : undefined
  if (from && to) return [Math.min(from.z, to.z), Math.max(from.z, to.z) + 3]
  return [m.z, m.z + 2]
}

export function stationFrontage(data: Pick<StationData, 'cells' | 'modules'>, quality: GraphicsQuality = 'high') {
  const rows = new Map<number,Span>(), cols = new Map<number,Span>()
  const roads: Road[] = []
  const surfaceTracks: TrackModule[] = []
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity
  function span(map: Map<number,Span>, key: number, lo: number, hi: number) {
    const old = map.get(key)
    if (!old) map.set(key,{lo,hi})
    else { old.lo = Math.min(lo,old.lo); old.hi = Math.max(hi,old.hi) }
  }
  function reserve(x: number, y: number, w=1, d=1) {
    const a = Math.floor(x), b = Math.ceil(x+w), c = Math.floor(y), e = Math.ceil(y+d)
    left = Math.min(left,a); right = Math.max(right,b)
    bottom = Math.min(bottom,c); top = Math.max(top,e)
    for (let j=c; j<e; j++) span(rows,j,a,b)
    for (let i=a; i<b; i++) span(cols,i,c,e)
  }
  for (const cell of data.cells) if (cell.z>=0) reserve(cell.x,cell.y)
  for (const m of data.modules) {
    const from = 'from' in m ? m.from : undefined
    const to = 'to' in m ? m.to : undefined
    if (Math.max(m.z,from?.z ?? m.z,to?.z ?? m.z)<0) continue
    if (m.type==='road') {
      reserve(m.x,m.y,m.w,m.d)
      if (m.z===0) roads.push(m)
    } else if (from && to) {
      reserve(Math.min(from.x,to.x)-1,Math.min(from.y,to.y)-1,Math.abs(to.x-from.x)+3,Math.abs(to.y-from.y)+3)
    } else {
      if (m.type==='track' && !m.cfg.tunnel) surfaceTracks.push(m)
      for (const [x,y] of m.type==='exit' ? exitFootprintCells(m) : moduleFootprint(m)) reserve(x,y)
    }
  }
  if (!Number.isFinite(left)) return null

  // Pre-compute axis-aligned envelopes of surface modules only when surface tracks exist.
  type Obstacle = { m: StationData['modules'][number]; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; isTrack: boolean }
  const obstacles: Obstacle[] = []
  if (surfaceTracks.length > 0) {
    for (const m of data.modules) {
      const from = 'from' in m ? m.from : undefined
      const to = 'to' in m ? m.to : undefined
      if (Math.max(m.z, from?.z ?? m.z, to?.z ?? m.z) < 0) continue
      const [z0, z1] = moduleVerticalRange(m)
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
      if (m.type === 'road') {
        x0 = Math.floor(m.x); x1 = Math.ceil(m.x + m.w)
        y0 = Math.floor(m.y); y1 = Math.ceil(m.y + m.d)
      } else if (m.type === 'track') {
        const b = trackBounds(m)
        x0 = b.x0; x1 = b.x1; y0 = b.y0; y1 = b.y1
      } else if (from && to) {
        x0 = Math.floor(Math.min(from.x, to.x)) - 1; x1 = Math.ceil(Math.max(from.x, to.x)) + 2
        y0 = Math.floor(Math.min(from.y, to.y)) - 1; y1 = Math.ceil(Math.max(from.y, to.y)) + 2
      } else {
        for (const [x, y] of m.type === 'exit' ? exitFootprintCells(m) : moduleFootprint(m)) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1)
          y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1)
        }
      }
      if (Number.isFinite(x0)) obstacles.push({ m, x0, x1, y0, y1, z0, z1, isTrack: m.type === 'track' })
    }
  }

  function isTrackEndClear(t: TrackModule, vertical: boolean, high: boolean, lo: number, hi: number, cap: number): boolean {
    const rot = normRot(t.rot)
    const localEnd: 1 | -1 = (rot === 0 || rot === 1) ? (high ? 1 : -1) : (high ? -1 : 1)
    if (bridgeStopperEnd(t) === localEnd) return false
    const ground = t.z <= GROUND_TRACK_MAX_Z
    const headroom = trackHeadroom(t)
    const clearZ0 = ground ? 1 : t.z - 1
    const clearZ1 = t.z + headroom
    for (const cell of data.cells) {
      if (cell.z < 0) continue
      const u = vertical ? cell.x : cell.y
      if (u < lo || u >= hi) continue
      const v = vertical ? cell.y : cell.x
      if (high ? v < cap : v >= cap) continue
      if (ground && cell.z === 0 && cell.fill === 'void') return false
      if (cell.fill === 'solid' && cell.z >= clearZ0 && cell.z <= clearZ1) return false
    }
    for (const o of obstacles) {
      if (o.m === t) continue
      const u0 = vertical ? o.x0 : o.y0, u1 = vertical ? o.x1 : o.y1
      if (u1 <= lo || u0 >= hi) continue
      const v0 = vertical ? o.y0 : o.x0, v1 = vertical ? o.y1 : o.x1
      if (high ? v1 <= cap : v0 >= cap) continue
      if (o.isTrack) {
        if (o.z0 <= clearZ1 && o.z1 >= Math.max(0, t.z - 1)) return false
      } else {
        if (o.z0 <= clearZ1 && o.z1 > clearZ0) return false
      }
    }
    return true
  }

  const parts: number[] = []
  const props: FrontageProp[] = []
  const links: {vertical:boolean; high:boolean; lo:number; hi:number; length:number}[] = []
  const tracks: TrackExtension[] = []
  function side(vertical: boolean, high: boolean, edge: number, start: number, end: number) {
    const sign = high ? -1 : 1
    const spans = vertical ? cols : rows
    // Local U follows the curb, V runs from the generated road into the station.
    function rect(u:number,v:number,w:number,d:number,z:number,h:number,color:number,paint=0) {
      const base = edge + sign*(v+d/2)
      const x = vertical ? u+w/2 : base, y = vertical ? base : u+w/2
      const width = vertical ? w : d, depth = vertical ? d : w
      parts.push(Math.round(x*100),Math.round((y-depth/2)*100),z,Math.round(width*100),Math.round(depth*100),h,color,paint)
    }
    const openRoads: Link[] = []
    for (const r of roads) {
      const {acrossX,width,length,lanes} = roadLayout(r)
      if (acrossX!==vertical) continue
      const lo = vertical ? r.x : r.y, hi = lo+width
      const cap = (vertical ? r.y : r.x)+(high ? length : 0)
      // Only a fully exposed end may continue. This rejects internal seams,
      // junctions and even a single player object or hole across the route.
      let clear = true
      for (let i=lo;i<hi;i++) if (spans.get(i)?.[high?'hi':'lo']!==cap) { clear=false; break }
      if (clear) openRoads.push({lo,hi,length:Math.abs(edge-cap),lanes})
    }

    const sideTracks: TrackExtension[] = []
    for (const t of surfaceTracks) {
      const b = trackBounds(t)
      if (b.vertical !== vertical) continue
      const lo = vertical ? b.x0 : b.y0, hi = vertical ? b.x1 : b.y1
      const cap = vertical ? (high ? b.y1 : b.y0) : (high ? b.x1 : b.x0)
      if (!isTrackEndClear(t, vertical, high, lo, hi, cap)) continue
      const d = t.d ?? 1
      const power = t.cfg.power === 'catenary' ? 'catenary' : 'third-rail'
      const catenaryStyle = trackCatenaryStyle(t)
      const railing: BridgeRailing = t.cfg.bridge ? (t.cfg.bridgeRailing ?? 'railing') : 'none'
      const hasRailing = railing !== 'none'
      const hasGantry = power === 'catenary' && catenaryStyle === 'gantry'
      const supportOffset = trackSideFixtureOffset(d, 0)
      const span = (t.cfg.bridge && (hasRailing || hasGantry || t.z > GROUND_TRACK_MAX_Z)) || t.z > GROUND_TRACK_MAX_Z
        ? Math.max(d, supportOffset * 2 + 0.12) : d
      const [sx, sy] = trackSide(t.rot)
      const s = thirdRailSide(t)
      const mastSign: 1 | -1 = (vertical ? s * sx : s * sy) >= 0 ? 1 : -1
      const ext: TrackExtension = {
        vertical, high, lo, hi, cap,
        length: Math.abs(edge - cap),
        z: t.z, d, span,
        ballast: trackBedStyle(t) === 'ballast',
        power, catenaryStyle, railing, mastSign,
      }
      sideTracks.push(ext)
      tracks.push(ext)
    }

    const groundTracks = sideTracks.filter(t => t.z <= GROUND_TRACK_MAX_Z).sort((a, b) => a.lo - b.lo)
    const bridgeTracks = sideTracks.filter(t => t.z > GROUND_TRACK_MAX_Z)
    const bridgeClearZones = mergeSpans(bridgeTracks.map(t => {
      const [c0, c1] = trackCorridorBounds(t)
      return [c0 - 1.5, c1 + 1.5] as [number, number]
    }))
    const overlapsBridge = (u0: number, u1: number) => bridgeClearZones.some(([b0, b1]) => u1 > b0 && u0 < b1)

    // Group nearby parallel ground tracks (e.g. multi-track yards) into continuous rail corridors.
    type GroundRailGroup = { lo: number; hi: number; tracks: TrackExtension[] }
    const railGroups: GroundRailGroup[] = []
    for (const gt of groundTracks) {
      const [gLo, gHi] = trackCorridorBounds(gt)
      const prev = railGroups[railGroups.length - 1]
      if (prev && gLo <= prev.hi + GROUND_CORRIDOR_MERGE_GAP) {
        prev.hi = Math.max(prev.hi, gHi)
        prev.tracks.push(gt)
      } else {
        railGroups.push({ lo: gLo, hi: gHi, tracks: [gt] })
      }
    }

    function garden(a:number,b:number) {
      if (b-a<.2) return
      rect(a,0,b-a,MARGIN,2,0,0x92938c,10)
      rect(a,0,b-a,.36,3,9,0xc4c4b9)
      const count = Math.max(1,Math.round((b-a)/19))
      const pitch = (b-a)/count
      for (let i=0;i<count;i++) {
        const u = a+i*pitch+1.65, w = pitch-3.3
        if (w<4) continue
        if (overlapsBridge(u, u + w)) continue
        const variant = Math.abs(Math.floor(u*13+edge*17))%3
        const depth = variant===0 ? 4.5 : 7
        rect(u,3,w,depth,3,16,0xb5b6aa)
        rect(u+.2,3.2,w-.4,depth-.4,19,5,0x65804b,8)
        if (quality!=='low') {
          const x = u+w/2, y = edge+sign*(3+depth/2)
          props.push({kind:'grass',x:vertical?x:y,y:vertical?y:x,z:.24,scale:w-.4,depth:depth-.4,
            angle:vertical?0:Math.PI/2,start:0,end:0})
        }
        const shrubs = Math.max(1,Math.round((w-.8)/1.35)), spacing = (w-.8)/shrubs
        rect(u+.4,3.51,w-.8,.58,24,37,0x3d602b,9)
        for (let j=0;j<shrubs;j++) {
          const x = u+.4+(j+.5)*spacing, y = edge+sign*(3.8+.07*Math.sin(x))
          props.push({kind:'bush',x:vertical?x:y,y:vertical?y:x,z:.24,scale:.77+.08*Math.sin(x*5),
            angle:x*2.4,start:0,end:0})
        }
        for (let j=0;j<Math.floor(w/5);j++) {
          const x = u+2.6+j*5, y = 5.3+(variant===0 ? 0 : (i+j)%2*2)
          const h = 4.1+((i*3+j+variant)%5)*.54
          const species = (i+j+variant)%3
          const start = parts.length/8
          rect(x-.12,y-.12,.24,.24,24,Math.round(h*65),0x514638)
          if (quality==='low') {
            parts.push(Math.round((vertical?x:edge+sign*y)*100),Math.round((vertical?edge+sign*y:x)*100),
              Math.round(h*79),204,197,-202,0x54753e,4)
          } else for (let k=0;k<5;k+=quality==='balanced' ? 2 : 1) {
            const cx = x+Math.sin(k*2.4)*.88, cy = y+Math.cos(k*2.4)*.84
            const z = h*(.63+.08*k)
            parts.push(Math.round((vertical?cx:edge+sign*cy)*100),Math.round((vertical?edge+sign*cy:cx)*100),
              Math.round(z*100),136,131,-145,k%2 ? 0x456932 : 0x54753e,4)
          }
          props.push({
            kind: (['ash','oak','camphor'] as const)[species],
            x: vertical ? x : edge+sign*y, y: vertical ? edge+sign*y : x,
            z: .24, angle: (x+y)*2.4, scale: (h+.55)/[4.5,5.2,4.2][species],
            start, end: parts.length/8,
          })
        }
        if (w>8) {
          const x = u+2.5, y = edge+sign*(depth+3.6)
          const start = parts.length/8
          props.push({kind:'bench',x:vertical?x:y,y:vertical?y:x,z:.03,scale:1,
            angle: vertical ? 0 : Math.PI/2,start,end:start+2})
          rect(u+1.6,depth+3.4,1.8,.4,3,38,0x43474a)
          rect(u+1.55,depth+3.35,1.9,.5,41,9,0x9e7650)
        }
      }
    }

    type Opening =
      | { kind: 'road'; lo: number; hi: number; road: Link }
      | { kind: 'rail'; lo: number; hi: number; group: GroundRailGroup }
    const openings: Opening[] = [
      ...openRoads.map(road => ({ kind: 'road' as const, lo: road.lo, hi: road.hi, road })),
      ...railGroups.map(group => ({ kind: 'rail' as const, lo: group.lo, hi: group.hi, group })),
    ].sort((a, b) => a.lo - b.lo)

    const emitForTrack = (t: TrackExtension, skipPierAt?: (dist: number) => boolean) => {
      const uc = (t.lo + t.hi) / 2
      emitTrackExtensionParts(
        (uCenter, distStart, distLen, widthU, zBottom, heightZ, rgb, paint = 0) => {
          const v = t.length - (distStart + distLen)
          rect(uCenter - widthU / 2, v, widthU, distLen, Math.round(zBottom * 100), Math.round(heightZ * 100), rgb, paint)
        },
        uc, t, 0, t.length, quality, [], skipPierAt,
      )
    }

    let cursor = start
    for (const op of openings) {
      if (op.lo < cursor) continue
      garden(cursor, op.lo)
      cursor = op.hi
      if (op.kind === 'road') {
        const {lo,hi,length,lanes} = op.road
        links.push({vertical,high,lo,hi,length})
        // Blend the worn station asphalt towards the lighter city road.
        for (let j=0;j<8;j++) {
          rect(lo,j*length/8,hi-lo,length/8,3,0,0x464c54-j*0x030304,6)
        }
        rect(lo,-1,hi-lo,1.04,8,0,0x464c54)
        for (let j=1;j<lanes;j++) for (let v=5;v<length;v+=6) {
          rect(lo+(hi-lo)*j/lanes-.07,v,.14,Math.min(3,length-v),5,0,0xe8e6d9)
        }
        for (let u=lo+.32;u<hi-.3;u+=.58) rect(u,1,.29,2.3,5,0,0xeceadf)
        rect(lo,4,hi-lo,.2,5,0,0xeceadf)
      } else {
        const { lo, hi, tracks: groupTracks } = op.group
        const maxLen = Math.max(...groupTracks.map(t => t.length))
        const anyFlushBallast = groupTracks.some(t => t.z <= 1 && t.ballast)
        // Continuous rail-corridor bed across the frontage (prevents sidewalk slabs & planters between parallel tracks).
        rect(lo, 0, hi - lo, maxLen, 2, 0, anyFlushBallast ? 0x6b6d6a : 0x8e908b, anyFlushBallast ? 8 : 6)
        for (const gt of groupTracks) emitForTrack(gt)
      }
    }
    garden(cursor,end)

    for (const bt of bridgeTracks) {
      const [bLo, bHi] = trackCorridorBounds(bt)
      const skipPier = (dist: number) => {
        const v = bt.length - dist
        return openRoads.some(r => bHi > r.lo - 0.6 && bLo < r.hi + 0.6 && v >= 0 && v <= r.length)
      }
      emitForTrack(bt, skipPier)
    }
  }
  side(true,false,bottom-MARGIN,left-MARGIN,right+MARGIN)
  side(true,true,top+MARGIN,left-MARGIN,right+MARGIN)
  side(false,false,left-MARGIN,bottom,top)
  side(false,true,right+MARGIN,bottom,top)
  return {parts,props,links,tracks,bounds:{x0:left-MARGIN,x1:right+MARGIN-1,y0:bottom-MARGIN,y1:top+MARGIN-1}}
}
