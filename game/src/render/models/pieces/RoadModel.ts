import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import { PieceBuilder, ownedMaterial } from '../PieceBuilder.ts'
import { roadFrame, roadLayout, roadPoint, type Road, type RoadFrame } from '../../../sim/roads.ts'
import { getRoadNetwork, roadLaneSign } from '../../../sim/roadNetwork.ts'
import { planRoadDetails, ROAD_CURB_HEIGHT, ROAD_CURB_WIDTH, ROAD_DOUBLE_YELLOW_OFFSET, ROAD_DOUBLE_YELLOW_WIDTH, ROAD_LINE_WIDTH } from '../../../sim/roadDetails.ts'
import { TrafficLightModel } from './TrafficLightModel.ts'
import { StreetLampModel } from './StreetLampModel.ts'
import { outdoorSurfaceLift } from '../../../sim/placement.ts'
import { roadArrowMarking, roadWarningDiamondMarking } from './RoadArrowMarking.ts'
import {
  getRoadMaterialKit,
  ROAD_ASPHALT_TILE_METRES,
  ROAD_CONCRETE_TILE_METRES,
  ROAD_CURB_TILE_METRES,
  ROAD_PAINT_TILE_METRES,
} from './RoadSurfaceTextures.ts'

/** Lightweight indexed BufferGeometry builder for batched road layers (Z-up world space). */
class RoadMeshBuilder {
  private readonly pos: number[] = []
  private readonly norm: number[] = []
  private readonly uv: number[] = []
  private readonly idx: number[] = []

  get empty(): boolean { return this.idx.length === 0 }

  /** Upward-facing (+Z) rectangle centred at (cx, cy, z) with explicit world/local UVs. */
  topQuad(
    cx: number,
    cy: number,
    z: number,
    sx: number,
    sy: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
  ): void {
    const hx = sx / 2, hy = sy / 2
    const base = this.pos.length / 3
    this.pos.push(
      cx - hx, cy - hy, z,
      cx + hx, cy - hy, z,
      cx + hx, cy + hy, z,
      cx - hx, cy + hy, z,
    )
    this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** Upward-facing (+Z) rectangle with 90°-rotated UVs (maps local V along +X for E-W roads). */
  topQuadRotated(cx: number, cy: number, z: number, sx: number, sy: number): void {
    const hx = sx / 2, hy = sy / 2
    const base = this.pos.length / 3
    this.pos.push(
      cx - hx, cy - hy, z,
      cx + hx, cy - hy, z,
      cx + hx, cy + hy, z,
      cx - hx, cy + hy, z,
    )
    this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    this.uv.push(0, 0, 0, 1, 1, 1, 1, 0)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** World-UV upward quad tiled at `tileMetres` per texture repeat. */
  worldTopQuad(cx: number, cy: number, z: number, sx: number, sy: number, tileMetres: number): void {
    const hx = sx / 2, hy = sy / 2
    this.topQuad(
      cx, cy, z, sx, sy,
      (cx - hx) / tileMetres, (cy - hy) / tileMetres,
      (cx + hx) / tileMetres, (cy + hy) / tileMetres,
    )
  }

  /**
   * Hollow rectangular perimeter frame around an inner `(innerSx × innerSy)` cutout.
   * Leaves the interior empty so seam borders never Z-fight against patches, collars,
   * or drain grates in WebGL's 24-bit forward-Z depth buffer.
   */
  worldTopFrame(
    cx: number,
    cy: number,
    z: number,
    innerSx: number,
    innerSy: number,
    border: number,
    tileMetres: number,
  ): void {
    if (border <= 1e-4) return
    const outerSx = innerSx + border * 2
    this.worldTopQuad(cx, cy - (innerSy + border) / 2, z, outerSx, border, tileMetres)
    this.worldTopQuad(cx, cy + (innerSy + border) / 2, z, outerSx, border, tileMetres)
    this.worldTopQuad(cx - (innerSx + border) / 2, cy, z, border, innerSy, tileMetres)
    this.worldTopQuad(cx + (innerSx + border) / 2, cy, z, border, innerSy, tileMetres)
  }

  /** Flat upward-facing (+Z) hollow circular annulus between `innerR` and `outerR`. */
  ring(cx: number, cy: number, z: number, innerR: number, outerR: number, segments = 18): void {
    if (outerR <= innerR + 1e-4) return
    const base = this.pos.length / 3
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      this.pos.push(
        cx + ca * innerR, cy + sa * innerR, z,
        cx + ca * outerR, cy + sa * outerR, z,
      )
      this.norm.push(0, 0, 1, 0, 0, 1)
      this.uv.push(i / segments, 0, i / segments, 1)
    }
    for (let i = 0; i < segments; i++) {
      const k = base + i * 2
      this.idx.push(k, k + 1, k + 3, k, k + 3, k + 2)
    }
  }

  /** Arbitrary oriented upward-facing ribbon segment from (x0, y0) to (x1, y1) of width `w`. */
  ribbon(x0: number, y0: number, x1: number, y1: number, z: number, w: number, tileMetres = 1): void {
    const dx = x1 - x0, dy = y1 - y0
    const len = Math.hypot(dx, dy)
    if (len < 1e-4) return
    const nx = (-dy / len) * (w / 2)
    const ny = (dx / len) * (w / 2)
    const base = this.pos.length / 3
    this.pos.push(
      x0 - nx, y0 - ny, z,
      x1 - nx, y1 - ny, z,
      x1 + nx, y1 + ny, z,
      x0 + nx, y0 + ny, z,
    )
    this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    this.uv.push(0, 0, len / tileMetres, 0, len / tileMetres, w / tileMetres, 0, w / tileMetres)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** Axis-aligned 3D slab (closed box) with metric UVs on top and sides. */
  box(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    sx: number,
    sy: number,
    alongX: boolean,
    tileAlong: number,
    tileAcross = tileAlong,
  ): void {
    const x0 = cx - sx / 2, x1 = cx + sx / 2
    const y0 = cy - sy / 2, y1 = cy + sy / 2
    const uA0 = (alongX ? x0 : y0) / tileAlong
    const uA1 = (alongX ? x1 : y1) / tileAlong
    const vC0 = (alongX ? y0 : x0) / tileAcross
    const vC1 = (alongX ? y1 : x1) / tileAcross

    const quad = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
      c: readonly [number, number, number],
      d: readonly [number, number, number],
      nx: number,
      ny: number,
      nz: number,
      ua: readonly [number, number],
      ub: readonly [number, number],
      uc: readonly [number, number],
      ud: readonly [number, number],
    ) => {
      const base = this.pos.length / 3
      this.pos.push(...a, ...b, ...c, ...d)
      this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz)
      this.uv.push(...ua, ...ub, ...uc, ...ud)
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }

    // Top (+Z)
    quad(
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1,
      alongX ? [uA0, vC0] : [vC0, uA0],
      alongX ? [uA1, vC0] : [vC1, uA0],
      alongX ? [uA1, vC1] : [vC1, uA1],
      alongX ? [uA0, vC1] : [vC0, uA1],
    )
    // -Y side
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0,
      [x0 / tileAlong, 0], [x1 / tileAlong, 0], [x1 / tileAlong, 1], [x0 / tileAlong, 1])
    // +Y side
    quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], 0, 1, 0,
      [x1 / tileAlong, 0], [x0 / tileAlong, 0], [x0 / tileAlong, 1], [x1 / tileAlong, 1])
    // -X side
    quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], -1, 0, 0,
      [y1 / tileAlong, 0], [y0 / tileAlong, 0], [y0 / tileAlong, 1], [y1 / tileAlong, 1])
    // +X side
    quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 1, 0, 0,
      [y0 / tileAlong, 0], [y1 / tileAlong, 0], [y1 / tileAlong, 1], [y0 / tileAlong, 1])
  }

  /** Circular upward-facing disc centred at (cx, cy, z) with UV-mapped [0..1] face & optional low rim. */
  disc(cx: number, cy: number, zTop: number, zBase: number, radius: number, rot: number, segments = 18): void {
    const cosR = Math.cos(rot), sinR = Math.sin(rot)
    const center = this.pos.length / 3
    this.pos.push(cx, cy, zTop)
    this.norm.push(0, 0, 1)
    this.uv.push(0.5, 0.5)
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      const lx = ca * radius, ly = sa * radius
      this.pos.push(cx + lx, cy + ly, zTop)
      this.norm.push(0, 0, 1)
      const ux = ca * cosR - sa * sinR
      const uy = ca * sinR + sa * cosR
      this.uv.push(0.5 + ux * 0.5, 0.5 + uy * 0.5)
    }
    for (let i = 0; i < segments; i++) {
      this.idx.push(center, center + 1 + i, center + 2 + i)
    }
    // Thin cast-iron bevel side rim so the cover has tangible 3D thickness up close.
    if (zTop > zBase + 1e-4) {
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2
        const a1 = ((i + 1) / segments) * Math.PI * 2
        const c0 = Math.cos(a0), s0 = Math.sin(a0)
        const c1 = Math.cos(a1), s1 = Math.sin(a1)
        const base = this.pos.length / 3
        this.pos.push(
          cx + c0 * radius, cy + s0 * radius, zBase,
          cx + c1 * radius, cy + s1 * radius, zBase,
          cx + c1 * radius, cy + s1 * radius, zTop,
          cx + c0 * radius, cy + s0 * radius, zTop,
        )
        this.norm.push(c0, s0, 0, c1, s1, 0, c1, s1, 0, c0, s0, 0)
        this.uv.push(0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02)
        this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
      }
    }
  }

  /** Oriented upward-facing (+Z) quad in a road's local (across, along) basis. */
  orientedTopQuad(
    cx: number,
    cy: number,
    z: number,
    acrossSize: number,
    alongSize: number,
    frame: RoadFrame,
    tileMetres: number,
    localUv = false,
  ): void {
    const ha = acrossSize * 0.5, hl = alongSize * 0.5
    const ax = frame.acrossVecX * ha, ay = frame.acrossVecY * ha
    const lx = frame.alongX * hl, ly = frame.alongY * hl
    const p0x = cx - ax - lx, p0y = cy - ay - ly
    const p1x = cx + ax - lx, p1y = cy + ay - ly
    const p2x = cx + ax + lx, p2y = cy + ay + ly
    const p3x = cx - ax + lx, p3y = cy - ay + ly
    const cross = (p1x - p0x) * (p2y - p0y) - (p1y - p0y) * (p2x - p0x)
    const base = this.pos.length / 3
    if (cross >= 0) {
      this.pos.push(p0x, p0y, z, p1x, p1y, z, p2x, p2y, z, p3x, p3y, z)
      if (localUv) this.uv.push(0, 0, 1, 0, 1, 1, 0, 1)
      else this.uv.push(p0x / tileMetres, p0y / tileMetres, p1x / tileMetres, p1y / tileMetres, p2x / tileMetres, p2y / tileMetres, p3x / tileMetres, p3y / tileMetres)
    } else {
      this.pos.push(p0x, p0y, z, p3x, p3y, z, p2x, p2y, z, p1x, p1y, z)
      if (localUv) this.uv.push(0, 0, 0, 1, 1, 1, 1, 0)
      else this.uv.push(p0x / tileMetres, p0y / tileMetres, p3x / tileMetres, p3y / tileMetres, p2x / tileMetres, p2y / tileMetres, p1x / tileMetres, p1y / tileMetres)
    }
    this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** Hollow oriented perimeter frame around an inner (innerAcross × innerAlong) cutout. */
  orientedTopFrame(
    cx: number,
    cy: number,
    z: number,
    innerAcross: number,
    innerAlong: number,
    border: number,
    frame: RoadFrame,
    tileMetres: number,
  ): void {
    if (border <= 1e-4) return
    const outerAcross = innerAcross + border * 2
    const offL = (innerAlong + border) * 0.5
    const offA = (innerAcross + border) * 0.5
    this.orientedTopQuad(cx - frame.alongX * offL, cy - frame.alongY * offL, z, outerAcross, border, frame, tileMetres)
    this.orientedTopQuad(cx + frame.alongX * offL, cy + frame.alongY * offL, z, outerAcross, border, frame, tileMetres)
    this.orientedTopQuad(cx - frame.acrossVecX * offA, cy - frame.acrossVecY * offA, z, border, innerAlong, frame, tileMetres)
    this.orientedTopQuad(cx + frame.acrossVecX * offA, cy + frame.acrossVecY * offA, z, border, innerAlong, frame, tileMetres)
  }

  /** Oriented closed 3D curb slab with outward normals and metric UVs. */
  orientedCurbBox(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    acrossSize: number,
    alongSize: number,
    frame: RoadFrame,
    tileAlong: number,
    tileAcross = tileAlong,
  ): void {
    const ha = acrossSize * 0.5, hl = alongSize * 0.5
    const ax = frame.acrossVecX * ha, ay = frame.acrossVecY * ha
    const lx = frame.alongX * hl, ly = frame.alongY * hl
    const c0: [number, number] = [cx - ax - lx, cy - ay - ly]
    const c1: [number, number] = [cx + ax - lx, cy + ay - ly]
    const c2: [number, number] = [cx + ax + lx, cy + ay + ly]
    const c3: [number, number] = [cx - ax + lx, cy - ay + ly]
    const cross = (c1[0] - c0[0]) * (c2[1] - c0[1]) - (c1[1] - c0[1]) * (c2[0] - c0[0])
    const ring: Array<[number, number]> = cross >= 0 ? [c0, c1, c2, c3] : [c0, c3, c2, c1]
    const quad = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
      c: readonly [number, number, number],
      d: readonly [number, number, number],
      nx: number,
      ny: number,
      nz: number,
      ua: readonly [number, number],
      ub: readonly [number, number],
      uc: readonly [number, number],
      ud: readonly [number, number],
    ) => {
      const base = this.pos.length / 3
      this.pos.push(...a, ...b, ...c, ...d)
      this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz)
      this.uv.push(...ua, ...ub, ...uc, ...ud)
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    const u0 = 0, u1 = alongSize / tileAlong, v0 = 0, v1 = acrossSize / tileAcross
    quad(
      [ring[0]![0], ring[0]![1], z1],
      [ring[1]![0], ring[1]![1], z1],
      [ring[2]![0], ring[2]![1], z1],
      [ring[3]![0], ring[3]![1], z1],
      0, 0, 1,
      cross >= 0 ? [v0, u0] : [u0, v0],
      cross >= 0 ? [v1, u0] : [u1, v0],
      cross >= 0 ? [v1, u1] : [u1, v1],
      cross >= 0 ? [v0, u1] : [u0, v1],
    )
    for (let i = 0; i < 4; i++) {
      const p = ring[i]!, q = ring[(i + 1) % 4]!
      const ex = q[0] - p[0], ey = q[1] - p[1]
      const len = Math.hypot(ex, ey) || 1
      const nx = ey / len, ny = -ex / len
      quad(
        [p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1],
        nx, ny, 0,
        [0, 0], [len / tileAlong, 0], [len / tileAlong, 1], [0, 1],
      )
    }
  }

  /** Circular sector asphalt fan filling the outside corner of an angled road bend (C1 smoothstep radius). */
  arcFan(
    cx: number,
    cy: number,
    z: number,
    startAngle: number,
    sweepAngle: number,
    radiusA: number,
    radiusB: number,
    tileMetres: number,
    segments = 10,
  ): void {
    const steps = Math.max(2, segments)
    const center = this.pos.length / 3
    this.pos.push(cx, cy, z)
    this.norm.push(0, 0, 1)
    this.uv.push(cx / tileMetres, cy / tileMetres)
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const sm = t * t * (3 - 2 * t)
      const a = startAngle + sweepAngle * t
      const r = radiusA + (radiusB - radiusA) * sm
      const px = cx + Math.cos(a) * r
      const py = cy + Math.sin(a) * r
      this.pos.push(px, py, z)
      this.norm.push(0, 0, 1)
      this.uv.push(px / tileMetres, py / tileMetres)
    }
    const ccw = sweepAngle >= 0
    for (let i = 0; i < steps; i++) {
      if (ccw) this.idx.push(center, center + 1 + i, center + 2 + i)
      else this.idx.push(center, center + 2 + i, center + 1 + i)
    }
  }

  /** Smooth curved ribbon (white edge line or yellow arc) around an angled road bend (C1 smoothstep radius). */
  arcRibbon(
    cx: number,
    cy: number,
    z: number,
    startAngle: number,
    sweepAngle: number,
    rInnerA: number,
    rInnerB: number,
    rOuterA: number,
    rOuterB: number,
    tileMetres: number,
    segments = 10,
  ): void {
    const steps = Math.max(2, segments)
    const ccw = sweepAngle >= 0
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps, t1 = (i + 1) / steps
      const s0m = t0 * t0 * (3 - 2 * t0), s1m = t1 * t1 * (3 - 2 * t1)
      const a0 = startAngle + sweepAngle * t0, a1 = startAngle + sweepAngle * t1
      const ri0 = rInnerA + (rInnerB - rInnerA) * s0m, ri1 = rInnerA + (rInnerB - rInnerA) * s1m
      const ro0 = rOuterA + (rOuterB - rOuterA) * s0m, ro1 = rOuterA + (rOuterB - rOuterA) * s1m
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1)
      const p0x = cx + c0 * ri0, p0y = cy + s0 * ri0
      const p1x = cx + c0 * ro0, p1y = cy + s0 * ro0
      const p2x = cx + c1 * ro1, p2y = cy + s1 * ro1
      const p3x = cx + c1 * ri1, p3y = cy + s1 * ri1
      const base = this.pos.length / 3
      if (ccw) {
        this.pos.push(p0x, p0y, z, p1x, p1y, z, p2x, p2y, z, p3x, p3y, z)
        this.uv.push(p0x / tileMetres, p0y / tileMetres, p1x / tileMetres, p1y / tileMetres, p2x / tileMetres, p2y / tileMetres, p3x / tileMetres, p3y / tileMetres)
      } else {
        this.pos.push(p0x, p0y, z, p3x, p3y, z, p2x, p2y, z, p1x, p1y, z)
        this.uv.push(p0x / tileMetres, p0y / tileMetres, p3x / tileMetres, p3y / tileMetres, p2x / tileMetres, p2y / tileMetres, p1x / tileMetres, p1y / tileMetres)
      }
      this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }

  /** Smooth curved 3D granite curb around the outside of an angled road bend (C1 smoothstep radius). */
  arcCurb(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    startAngle: number,
    sweepAngle: number,
    rOuterA: number,
    rOuterB: number,
    curbWidth: number,
    tileAlong: number,
    segments = 10,
  ): void {
    const rInnerA = Math.max(0.05, rOuterA - curbWidth)
    const rInnerB = Math.max(0.05, rOuterB - curbWidth)
    this.arcRibbon(cx, cy, z1, startAngle, sweepAngle, rInnerA, rInnerB, rOuterA, rOuterB, tileAlong, segments)
    const steps = Math.max(2, segments)
    const ccw = sweepAngle >= 0
    let acc = 0
    const addSide = (
      x0: number, y0: number, x1: number, y1: number,
      nx: number, ny: number, u0: number, u1: number,
    ) => {
      const base = this.pos.length / 3
      this.pos.push(x0, y0, z0, x1, y1, z0, x1, y1, z1, x0, y0, z1)
      this.norm.push(nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0)
      this.uv.push(u0, 0, u1, 0, u1, 1, u0, 1)
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps, t1 = (i + 1) / steps
      const s0m = t0 * t0 * (3 - 2 * t0), s1m = t1 * t1 * (3 - 2 * t1)
      const a0 = startAngle + sweepAngle * t0, a1 = startAngle + sweepAngle * t1
      const ro0 = rOuterA + (rOuterB - rOuterA) * s0m, ro1 = rOuterA + (rOuterB - rOuterA) * s1m
      const ri0 = rInnerA + (rInnerB - rInnerA) * s0m, ri1 = rInnerA + (rInnerB - rInnerA) * s1m
      const ox0 = cx + Math.cos(a0) * ro0, oy0 = cy + Math.sin(a0) * ro0
      const ox1 = cx + Math.cos(a1) * ro1, oy1 = cy + Math.sin(a1) * ro1
      const ix0 = cx + Math.cos(a0) * ri0, iy0 = cy + Math.sin(a0) * ri0
      const ix1 = cx + Math.cos(a1) * ri1, iy1 = cy + Math.sin(a1) * ri1
      const segLen = Math.hypot(ox1 - ox0, oy1 - oy0)
      const u0 = acc / tileAlong, u1 = (acc + segLen) / tileAlong
      acc += segLen
      const mx = Math.cos((a0 + a1) * 0.5), my = Math.sin((a0 + a1) * 0.5)
      if (ccw) {
        addSide(ox0, oy0, ox1, oy1, mx, my, u0, u1)
        addSide(ix1, iy1, ix0, iy0, -mx, -my, u1, u0)
      } else {
        addSide(ox1, oy1, ox0, oy0, mx, my, u1, u0)
        addSide(ix0, iy0, ix1, iy1, -mx, -my, u0, u1)
      }
    }
  }

  /** Watertight upward-facing (+Z) triangle fan from (anchorX, anchorY) across polyline `points`. */
  polyFan(
    anchorX: number,
    anchorY: number,
    z: number,
    points: readonly (readonly [number, number])[],
    tileMetres: number,
    baseTri?: readonly [number, number, number, number, number, number],
  ): void {
    const addTri = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
      const cross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      if (Math.abs(cross) < 1e-7) return
      const base = this.pos.length / 3
      if (cross > 0) {
        this.pos.push(ax, ay, z, bx, by, z, cx, cy, z)
        this.uv.push(ax / tileMetres, ay / tileMetres, bx / tileMetres, by / tileMetres, cx / tileMetres, cy / tileMetres)
      } else {
        this.pos.push(ax, ay, z, cx, cy, z, bx, by, z)
        this.uv.push(ax / tileMetres, ay / tileMetres, cx / tileMetres, cy / tileMetres, bx / tileMetres, by / tileMetres)
      }
      this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1)
      this.idx.push(base, base + 1, base + 2)
    }
    if (baseTri) addTri(baseTri[0], baseTri[1], baseTri[2], baseTri[3], baseTri[4], baseTri[5])
    for (let i = 0; i + 1 < points.length; i++) {
      const p0 = points[i]!, p1 = points[i + 1]!
      addTri(anchorX, anchorY, p0[0], p0[1], p1[0], p1[1])
    }
  }

  /** Continuous mitered flat upward ribbon along a 2D polyline (white edge line along tapers/flares). */
  polyRibbon(
    points: readonly (readonly [number, number])[],
    z: number,
    width: number,
    tileMetres: number,
  ): void {
    if (points.length < 2) return
    const half = width * 0.5
    const base = this.pos.length / 3
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!
      const prev = points[Math.max(0, i - 1)]!
      const next = points[Math.min(points.length - 1, i + 1)]!
      const dx = next[0] - prev[0], dy = next[1] - prev[1]
      const len = Math.hypot(dx, dy) || 1
      const nx = (-dy / len) * half, ny = (dx / len) * half
      const lx = p[0] + nx, ly = p[1] + ny
      const rx = p[0] - nx, ry = p[1] - ny
      this.pos.push(rx, ry, z, lx, ly, z)
      this.norm.push(0, 0, 1, 0, 0, 1)
      this.uv.push(rx / tileMetres, ry / tileMetres, lx / tileMetres, ly / tileMetres)
    }
    for (let i = 0; i + 1 < points.length; i++) {
      const k = base + i * 2
      this.idx.push(k, k + 2, k + 3, k, k + 3, k + 1)
    }
  }

  /** Watertight 3D granite curb swept between paired `outerPoints` and `innerPoints`. */
  polyCurb(
    outerPoints: readonly (readonly [number, number])[],
    innerPoints: readonly (readonly [number, number])[],
    z0: number,
    z1: number,
    tileAlong: number,
  ): void {
    const n = Math.min(outerPoints.length, innerPoints.length)
    if (n < 2) return
    let acc = 0
    const addSide = (
      x0: number, y0: number, x1: number, y1: number,
      nx: number, ny: number, u0: number, u1: number,
    ) => {
      const base = this.pos.length / 3
      this.pos.push(x0, y0, z0, x1, y1, z0, x1, y1, z1, x0, y0, z1)
      this.norm.push(nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0)
      this.uv.push(u0, 0, u1, 0, u1, 1, u0, 1)
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    for (let i = 0; i + 1 < n; i++) {
      const o0 = outerPoints[i]!, o1 = outerPoints[i + 1]!
      const i0 = innerPoints[i]!, i1 = innerPoints[i + 1]!
      const base = this.pos.length / 3
      const cross = (o0[0] - i0[0]) * (o1[1] - i0[1]) - (o0[1] - i0[1]) * (o1[0] - i0[0])
      if (cross >= 0) {
        this.pos.push(i0[0], i0[1], z1, o0[0], o0[1], z1, o1[0], o1[1], z1, i1[0], i1[1], z1)
        this.uv.push(i0[0] / tileAlong, i0[1] / tileAlong, o0[0] / tileAlong, o0[1] / tileAlong, o1[0] / tileAlong, o1[1] / tileAlong, i1[0] / tileAlong, i1[1] / tileAlong)
      } else {
        this.pos.push(i0[0], i0[1], z1, i1[0], i1[1], z1, o1[0], o1[1], z1, o0[0], o0[1], z1)
        this.uv.push(i0[0] / tileAlong, i0[1] / tileAlong, i1[0] / tileAlong, i1[1] / tileAlong, o1[0] / tileAlong, o1[1] / tileAlong, o0[0] / tileAlong, o0[1] / tileAlong)
      }
      this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)

      const segLen = Math.hypot(o1[0] - o0[0], o1[1] - o0[1])
      const u0 = acc / tileAlong, u1 = (acc + segLen) / tileAlong
      acc += segLen
      const ex = o1[0] - o0[0], ey = o1[1] - o0[1]
      const el = Math.hypot(ex, ey) || 1
      let nx = ey / el, ny = -ex / el
      const outCheck = (o0[0] - i0[0]) * nx + (o0[1] - i0[1]) * ny
      if (outCheck < 0) { nx = -nx; ny = -ny }
      if (outCheck >= 0) {
        addSide(o0[0], o0[1], o1[0], o1[1], nx, ny, u0, u1)
        addSide(i1[0], i1[1], i0[0], i0[1], -nx, -ny, u1, u0)
      } else {
        addSide(o1[0], o1[1], o0[0], o0[1], nx, ny, u1, u0)
        addSide(i0[0], i0[1], i1[0], i1[1], -nx, -ny, u0, u1)
      }
    }
  }

  /** Build geometry (returns null if empty). */
  build(): THREE.BufferGeometry | null {
    if (this.empty) return null
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geo.setIndex(this.idx)
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
    return geo
  }
}

export class RoadModel extends PieceBuilder {
  readonly kind = 'road'

  build(r: Road): THREE.Group {
    const g = new THREE.Group()
    const kit = getRoadMaterialKit(this.ctx.mats, (m) => ownedMaterial(this.ctx, m))
    // Keep one lightweight untextured owned material per road so retention & disposal
    // lifecycle checks stay exact without touching shared textures on `kit`.
    const tarMat = ownedMaterial(
      this.ctx,
      new THREE.MeshStandardMaterial({
        color: 0x16191e,
        roughness: 0.62,
        metalness: 0.0,
        polygonOffset: kit.tarCrack.polygonOffset,
        polygonOffsetFactor: kit.tarCrack.polygonOffsetFactor,
        polygonOffsetUnits: kit.tarCrack.polygonOffsetUnits,
      }),
    )
    tarMat.name = 'roadTarCrack'

    const frame = roadFrame(r)
    const { aligned, lanes, laneWidth, acrossX, carriageStart } = roadLayout(r)
    const neighbours = modelNeighbours(this.ctx, 'road')
    const network = this.ctx.preview ? null : getRoadNetwork(this.ctx.data.modules)
    const plan = planRoadDetails(r, neighbours, network, !!this.ctx.preview)

    // Tiny elevation tie-break by orientation prevents overlapping intersection decks
    // from Z-fighting while sharing continuous world-space asphalt UVs.
    const angleTie = aligned ? (acrossX ? 0 : 0.0005) : (0.0002 + ((((frame.angle * 180) / Math.PI) % 90 + 90) % 90) * 0.00001)
    const deckZ = r.z + 1.025 + angleTie
    const addMesh = (
      builder: RoadMeshBuilder,
      material: THREE.Material,
      name: string,
    ): THREE.Mesh | null => {
      const geo = builder.build()
      if (!geo) return null
      const mesh = new THREE.Mesh(geo, material)
      mesh.name = name
      g.add(mesh)
      return mesh
    }

    const emitTopQuad = (
      builder: RoadMeshBuilder,
      across: number,
      along: number,
      acrossSize: number,
      alongSize: number,
      z: number,
      tileMetres: number,
      localUv = false,
    ) => {
      const [cx, cy] = roadPoint(r, across, along)
      if (aligned) {
        const sx = acrossX ? acrossSize : alongSize
        const sy = acrossX ? alongSize : acrossSize
        if (localUv) {
          if (acrossX) builder.topQuad(cx, cy, z, sx, sy, 0, 0, 1, 1)
          else builder.topQuadRotated(cx, cy, z, sx, sy)
        } else {
          builder.worldTopQuad(cx, cy, z, sx, sy, tileMetres)
        }
      } else {
        builder.orientedTopQuad(cx, cy, z, acrossSize, alongSize, frame, tileMetres, localUv)
      }
    }

    const emitTopFrame = (
      builder: RoadMeshBuilder,
      across: number,
      along: number,
      innerAcross: number,
      innerAlong: number,
      border: number,
      z: number,
      tileMetres: number,
    ) => {
      const [cx, cy] = roadPoint(r, across, along)
      if (aligned) {
        builder.worldTopFrame(cx, cy, z, acrossX ? innerAcross : innerAlong, acrossX ? innerAlong : innerAcross, border, tileMetres)
      } else {
        builder.orientedTopFrame(cx, cy, z, innerAcross, innerAlong, border, frame, tileMetres)
      }
    }

    // 1. Textured AC-13 urban asphalt deck with continuous world-metre UVs (trimmed cleanly at angled bends).
    const deck = new RoadMeshBuilder()
    const deckLen = Math.max(0.05, plan.deckHi - plan.deckLo)
    emitTopQuad(deck, frame.width * 0.5, (plan.deckLo + plan.deckHi) * 0.5, frame.width, deckLen, deckZ, ROAD_ASPHALT_TILE_METRES)
    for (const bend of plan.bendJoints) {
      if (bend.outerPoints && bend.anchorX !== undefined && bend.anchorY !== undefined) {
        deck.polyFan(bend.anchorX, bend.anchorY, deckZ - 0.00015, bend.outerPoints, ROAD_ASPHALT_TILE_METRES, bend.baseTri)
      } else {
        deck.arcFan(bend.cx, bend.cy, deckZ - 0.00015, bend.startAngle, bend.sweepAngle, bend.radiusA, bend.radiusB, ROAD_ASPHALT_TILE_METRES, 12)
      }
    }
    for (const taper of plan.taperJoints) {
      deck.polyFan(taper.anchorX, taper.anchorY, deckZ - 0.00015, taper.outerPoints, ROAD_ASPHALT_TILE_METRES)
    }
    addMesh(deck, kit.asphalt, 'road-deck')

    // 2. Granite curbstones (花岗岩立缘石), barrier-free crosswalk ramps, and
    //    yellow-black no-parking approach curbs.
    if (!this.isLow) {
      const curbGranite = new RoadMeshBuilder()
      const curbYellow = new RoadMeshBuilder()
      const curbBlack = new RoadMeshBuilder()
      for (const c of plan.curbs) {
        const len = c.hi - c.lo
        if (len < 0.02) continue
        const [cx, cy] = roadPoint(r, c.across, (c.lo + c.hi) * 0.5)
        const z0 = r.z + 1.0
        const z1 = c.kind === 'ramp' ? deckZ + 0.007 : r.z + 1.0 + ROAD_CURB_HEIGHT
        const target = c.kind === 'no-parking-yellow' ? curbYellow
          : c.kind === 'no-parking-black' ? curbBlack
          : curbGranite
        if (aligned) {
          target.box(cx, cy, z0, z1, acrossX ? c.width : len, acrossX ? len : c.width, !acrossX, ROAD_CURB_TILE_METRES, 0.25)
        } else {
          target.orientedCurbBox(cx, cy, z0, z1, c.width, len, frame, ROAD_CURB_TILE_METRES, 0.25)
        }
      }
      for (const bend of plan.bendJoints) {
        if (bend.curbSegments) {
          for (const seg of bend.curbSegments) {
            curbGranite.polyCurb(seg.outer, seg.inner, r.z + 1.0, r.z + 1.0 + ROAD_CURB_HEIGHT, ROAD_CURB_TILE_METRES)
          }
        } else if (bend.outerPoints && bend.innerPoints) {
          curbGranite.polyCurb(bend.outerPoints, bend.innerPoints, r.z + 1.0, r.z + 1.0 + ROAD_CURB_HEIGHT, ROAD_CURB_TILE_METRES)
        } else {
          curbGranite.arcCurb(
            bend.cx, bend.cy, r.z + 1.0, r.z + 1.0 + ROAD_CURB_HEIGHT,
            bend.startAngle, bend.sweepAngle, bend.radiusA, bend.radiusB,
            ROAD_CURB_WIDTH, ROAD_CURB_TILE_METRES, 12,
          )
        }
      }
      for (const taper of plan.taperJoints) {
        if (taper.curbSegments) {
          for (const seg of taper.curbSegments) {
            curbGranite.polyCurb(seg.outer, seg.inner, r.z + 1.0, r.z + 1.0 + ROAD_CURB_HEIGHT, ROAD_CURB_TILE_METRES)
          }
        } else {
          curbGranite.polyCurb(taper.outerPoints, taper.innerPoints, r.z + 1.0, r.z + 1.0 + ROAD_CURB_HEIGHT, ROAD_CURB_TILE_METRES)
        }
      }
      addMesh(curbGranite, kit.curbGranite, 'road-curb')
      addMesh(curbYellow, kit.curbYellow, 'road-curb-yellow')
      addMesh(curbBlack, kit.curbBlack, 'road-curb-black')
    }

    // 2b. Optional curbside non-motorized lanes (非机动车道).
    if (plan.bikeLanes.length > 0) {
      const bikeMesh = new RoadMeshBuilder()
      const bikeZ = deckZ + 0.0028
      for (const s of plan.bikeLanes) {
        const len = s.hi - s.lo
        if (len < 0.1) continue
        emitTopQuad(bikeMesh, s.across, (s.lo + s.hi) * 0.5, s.width, len, bikeZ, ROAD_ASPHALT_TILE_METRES)
      }
      addMesh(bikeMesh, kit.bikeLane, 'road-bike-lane')
    }

    // 3. Longitudinal GB 5768.3 thermoplastic paint markings (white + yellow).
    const whitePaint = new RoadMeshBuilder()
    const whiteZ = deckZ + 0.0105
    for (const s of plan.whiteStrips) {
      const len = s.hi - s.lo
      if (len < 0.04) continue
      emitTopQuad(whitePaint, s.across, (s.lo + s.hi) * 0.5, s.width, len, whiteZ, ROAD_PAINT_TILE_METRES)
    }
    for (const bend of plan.bendJoints) {
      if (bend.edgeSegments) {
        for (const seg of bend.edgeSegments) {
          whitePaint.polyRibbon(seg, whiteZ, ROAD_LINE_WIDTH, ROAD_PAINT_TILE_METRES)
        }
      } else if (bend.edgePoints) {
        whitePaint.polyRibbon(bend.edgePoints, whiteZ, ROAD_LINE_WIDTH, ROAD_PAINT_TILE_METRES)
      } else {
        const rOuterA = Math.max(0.2, bend.radiusA - bend.edgeInsetA + ROAD_LINE_WIDTH * 0.5)
        const rInnerA = Math.max(0.05, rOuterA - ROAD_LINE_WIDTH)
        const rOuterB = Math.max(0.2, bend.radiusB - bend.edgeInsetB + ROAD_LINE_WIDTH * 0.5)
        const rInnerB = Math.max(0.05, rOuterB - ROAD_LINE_WIDTH)
        whitePaint.arcRibbon(bend.cx, bend.cy, whiteZ, bend.startAngle, bend.sweepAngle, rInnerA, rInnerB, rOuterA, rOuterB, ROAD_PAINT_TILE_METRES, 12)
      }
    }
    for (const taper of plan.taperJoints) {
      if (taper.edgeSegments) {
        for (const seg of taper.edgeSegments) {
          whitePaint.polyRibbon(seg, whiteZ, ROAD_LINE_WIDTH, ROAD_PAINT_TILE_METRES)
        }
      } else {
        whitePaint.polyRibbon(taper.edgePoints, whiteZ, ROAD_LINE_WIDTH, ROAD_PAINT_TILE_METRES)
      }
    }
    for (const arc of plan.guideArcs) {
      whitePaint.ribbon(arc.x0, arc.y0, arc.x1, arc.y1, whiteZ + 0.001, arc.width, ROAD_PAINT_TILE_METRES)
    }
    addMesh(whitePaint, kit.paintWhite, 'road-markings-white')

    const yellowPaint = new RoadMeshBuilder()
    const yellowZ = deckZ + 0.011
    for (const s of plan.yellowStrips) {
      const len = s.hi - s.lo
      if (len < 0.04) continue
      emitTopQuad(yellowPaint, s.across, (s.lo + s.hi) * 0.5, s.width, len, yellowZ, ROAD_PAINT_TILE_METRES)
    }
    for (const bend of plan.bendJoints) {
      if (!bend.doubleYellow) continue
      const rOuter = ROAD_DOUBLE_YELLOW_OFFSET + ROAD_DOUBLE_YELLOW_WIDTH * 0.5
      const rInner = Math.max(0.02, ROAD_DOUBLE_YELLOW_OFFSET - ROAD_DOUBLE_YELLOW_WIDTH * 0.5)
      yellowPaint.arcRibbon(bend.cx, bend.cy, yellowZ, bend.startAngle, bend.sweepAngle, rInner, rInner, rOuter, rOuter, ROAD_PAINT_TILE_METRES, 4)
    }
    addMesh(yellowPaint, kit.paintYellow, 'road-markings-yellow')

    // 4. Surface wear & tear, concrete/asphalt patches, tar cracks, utility covers & storm drains.
    if (!this.ctx.preview && !this.isLow) {
      const wearOuter = new RoadMeshBuilder()
      const wearCore = new RoadMeshBuilder()
      for (const w of plan.wheelTracks) {
        const len = w.hi - w.lo
        emitTopQuad(wearOuter, w.across, (w.lo + w.hi) * 0.5, w.width, len, deckZ + 0.0014, ROAD_ASPHALT_TILE_METRES)
        if (this.isHigh) {
          emitTopQuad(wearCore, w.across, (w.lo + w.hi) * 0.5, w.width * 0.54, len, deckZ + 0.0020, ROAD_ASPHALT_TILE_METRES)
        }
      }
      addMesh(wearOuter, kit.wheelWear, 'road-wheel-wear')
      if (this.isHigh) {
        addMesh(wearCore, kit.wheelWearCore, 'road-wheel-wear-core')

        const brakeWear = new RoadMeshBuilder()
        for (const b of plan.brakingPads) {
          const len = b.hi - b.lo
          emitTopQuad(brakeWear, b.across, (b.lo + b.hi) * 0.5, b.width, len, deckZ + 0.0024, ROAD_ASPHALT_TILE_METRES)
        }
        addMesh(brakeWear, kit.brakeWear, 'road-brake-wear')
      }

      const concretePatches = new RoadMeshBuilder()
      const asphaltPatches = new RoadMeshBuilder()
      const tarSeams = new RoadMeshBuilder()
      for (const p of plan.patches) {
        const border = p.kind === 'concrete' ? 0.036 : 0.045
        // Dark tar-sealed cut perimeter framing every CJJ 36 square repair patch (hollow cutout).
        if (this.isHigh) emitTopFrame(tarSeams, p.across, p.along, p.acrossSize, p.alongSize, border, deckZ + 0.0034, 1)
        if (p.kind === 'concrete') {
          emitTopQuad(concretePatches, p.across, p.along, p.acrossSize, p.alongSize, deckZ + 0.0035, ROAD_CONCRETE_TILE_METRES)
          // Subtle expansion-joint groove across wider utility trench restoration slabs.
          if (this.isHigh && p.acrossSize >= 2.2) {
            const [jx0, jy0] = roadPoint(r, p.across, p.along - p.alongSize / 2)
            const [jx1, jy1] = roadPoint(r, p.across, p.along + p.alongSize / 2)
            tarSeams.ribbon(jx0, jy0, jx1, jy1, deckZ + 0.0041, 0.024, 1)
          }
        } else {
          emitTopQuad(asphaltPatches, p.across, p.along, p.acrossSize, p.alongSize, deckZ + 0.0034, ROAD_ASPHALT_TILE_METRES)
        }
      }
      if (this.isHigh) {
        for (const crack of plan.cracks) {
          tarSeams.ribbon(crack.x0, crack.y0, crack.x1, crack.y1, deckZ + 0.0040, crack.width, 1)
        }
      }

      // Concrete reinforcement collars & cast-iron utility covers (市政井盖).
      const manholeRound = new RoadMeshBuilder()
      const manholeRect = new RoadMeshBuilder()
      for (const mh of plan.manholes) {
        if (mh.hasConcreteCollar) {
          if (this.isHigh) emitTopFrame(tarSeams, mh.across, mh.along, mh.collarAcross, mh.collarAlong, 0.0275, deckZ + 0.0044, 1)
          emitTopQuad(concretePatches, mh.across, mh.along, mh.collarAcross, mh.collarAlong, deckZ + 0.0044, ROAD_CONCRETE_TILE_METRES)
        } else if (this.isHigh) {
          tarSeams.ring(mh.x, mh.y, deckZ + 0.0042, mh.coverAcross / 2, mh.coverAcross / 2 + 0.065, 18)
        }
        if (mh.kind === 'round') {
          manholeRound.disc(
            mh.x,
            mh.y,
            deckZ + 0.0085,
            this.isHigh ? deckZ + 0.0042 : deckZ + 0.0085,
            mh.coverAcross / 2,
            mh.rot,
            this.isHigh ? 18 : 8,
          )
        } else {
          emitTopQuad(manholeRect, mh.across, mh.along, mh.coverAcross, mh.coverAlong, deckZ + 0.0080, 1, true)
        }
      }

      // Roadside gutter stormwater drain grates (路边雨水篦子).
      const grates = new RoadMeshBuilder()
      for (const gr of plan.drainGrates) {
        if (this.isHigh) emitTopFrame(tarSeams, gr.across, gr.along, gr.acrossSize, gr.alongSize, 0.025, deckZ + 0.0040, 1)
        emitTopQuad(grates, gr.across, gr.along, gr.acrossSize, gr.alongSize, deckZ + 0.0062, 1, true)
      }

      addMesh(tarSeams, tarMat, 'road-tar-seams')
      addMesh(asphaltPatches, kit.asphaltPatch, 'road-asphalt-patches')
      addMesh(concretePatches, kit.concretePatch, 'road-concrete-patches')
      addMesh(manholeRound, kit.manholeRound, 'road-manholes')
      addMesh(manholeRect, kit.manholeRect, 'road-handholes')
      addMesh(grates, kit.drainGrate, 'road-drain-grates')
    }

    // 5. Preview direction arrows (read only the candidate, no topology rebuild).
    const arrows = new THREE.Group()
    arrows.name = 'road-direction-arrows'
    g.userData.roadArrows = []
    if (this.ctx.preview) {
      const midAlong = (plan.deckLo + plan.deckHi) * 0.5
      const trimmedLen = Math.max(0.1, plan.deckHi - plan.deckLo)
      for (let lane = 0; lane < lanes; lane++) {
        const sign = roadLaneSign(r, lane)
        const [x, y] = roadPoint(r, carriageStart + (lane + 0.5) * laneWidth, midAlong)
        const scale = Math.min(1, laneWidth / 3, trimmedLen / 3.2)
        const angleRad = aligned ? undefined : Math.atan2(-(frame.alongX * sign), frame.alongY * sign)
        arrows.add(roadArrowMarking(kit.paintWhite, ['straight'], x, y, deckZ + 0.022, acrossX, sign, scale, angleRad))
        g.userData.roadArrows.push({ lane, sign, axis: acrossX, turns: ['straight'], x, y, scale })
      }
      batchStaticParts(arrows)
      g.add(arrows)
      return g
    }

    // 6. Controlled intersection markings: zebra crosswalks, bold stop lines,
    //    GB 5768.3 directional arrows, warning diamonds (◇) and roadside signals.
    g.userData.roadSignals = []
    g.userData.roadPedestrianSignals = []
    g.userData.roadStreetLamps = []
    g.userData.roadStopLines = []
    g.userData.roadCrosswalks = []

    const crossingMeshBuilder = new RoadMeshBuilder()
    const crossingZ = deckZ + 0.014
    for (const cw of plan.crosswalks) {
      for (const st of cw.stripes) {
        emitTopQuad(crossingMeshBuilder, st.across, st.alongLocal, st.width, st.depth, crossingZ, ROAD_PAINT_TILE_METRES)
      }
      g.userData.roadCrosswalks.push({
        axis: cw.axis,
        out: cw.out,
        along: cw.along,
        across: cw.across,
        width: cw.width,
      })
    }

    for (const st of plan.stopLines) {
      emitTopQuad(crossingMeshBuilder, st.drawAcrossLocal, st.drawAlongLocal, st.drawWidth, st.drawDepth, crossingZ + 0.0005, ROAD_PAINT_TILE_METRES)
      g.userData.roadStopLines.push({
        axis: st.axis,
        sign: st.sign,
        across: st.across,
        width: st.width,
        along: st.along,
      })
    }
    addMesh(crossingMeshBuilder, kit.paintWhite, 'road-crosswalk')

    for (const a of plan.arrows) {
      arrows.add(roadArrowMarking(kit.paintWhite, a.turns, a.x, a.y, deckZ + 0.017, a.axis, a.sign, a.scale, a.angleRad))
      if (a.primary) {
        g.userData.roadArrows.push({
          lane: a.lane,
          sign: a.sign,
          axis: a.axis,
          turns: a.turns,
          x: a.x,
          y: a.y,
          scale: a.scale,
        })
      }
    }
    for (const d of plan.diamonds) {
      arrows.add(roadWarningDiamondMarking(kit.paintWhite, d.x, d.y, deckZ + 0.017, d.axis, d.sign, d.scale, d.angleRad))
    }
    if (arrows.children.length) {
      batchStaticParts(arrows)
      g.add(arrows)
    }

    if (network) {
      for (const sig of plan.signals) {
        const sigMod = {
          id: `auto-${r.id}-${sig.key}`,
          type: 'traffic-light' as const,
          x: sig.x,
          y: sig.y,
          z: r.z,
          rot: sig.rot,
          cfg: sig.variant === 'pole' ? {} : { variant: sig.variant },
        }
        const light = new TrafficLightModel(this.ctx).build(sigMod)
        delete light.userData.standaloneTrafficSignal
        light.name = 'road-traffic-light'
        light.userData.roadFixture = { roadId: r.id, key: sig.fixtureKey, module: sigMod }
        g.add(light)
        const lenses: THREE.Mesh[] = []
        const countdowns: THREE.Mesh[] = []
        light.traverse(o => {
          if (!(o as THREE.Mesh).isMesh) return
          if (o.name.startsWith('traffic-lens-')) lenses.push(o as THREE.Mesh)
          else if (o.name.startsWith('traffic-countdown')) countdowns.push(o as THREE.Mesh)
        })
        g.userData.roadSignals.push({
          junction: network.junctions[sig.junctionIndex],
          axis: sig.axis,
          role: 'vehicle',
          lenses,
          countdowns,
        })
      }
      for (const ped of plan.pedestrianSignals) {
        const pedMod = {
          id: `auto-${r.id}-${ped.key}`,
          type: 'traffic-light' as const,
          x: ped.x,
          y: ped.y,
          z: r.z,
          rot: ped.rot,
          cfg: { variant: 'pedestrian' as const },
        }
        const pedLight = new TrafficLightModel(this.ctx).build(pedMod)
        delete pedLight.userData.standaloneTrafficSignal
        pedLight.name = 'road-pedestrian-light'
        pedLight.userData.roadFixture = { roadId: r.id, key: ped.fixtureKey, module: pedMod }
        g.add(pedLight)
        const countdowns: THREE.Mesh[] = []
        let pedRed: THREE.Mesh | undefined
        let pedGreen: THREE.Mesh | undefined
        pedLight.traverse(o => {
          if (!(o as THREE.Mesh).isMesh) return
          if (o.name.startsWith('traffic-countdown')) countdowns.push(o as THREE.Mesh)
          else if (o.name === 'traffic-ped-red') pedRed = o as THREE.Mesh
          else if (o.name === 'traffic-ped-green') pedGreen = o as THREE.Mesh
        })
        g.userData.roadPedestrianSignals.push({
          junction: network.junctions[ped.junctionIndex],
          axis: ped.axis,
          role: 'pedestrian',
          countdowns,
          pedRed,
          pedGreen,
        })
      }
    }

    if (plan.streetLamps.length && this.ctx.mats.streetLampPole) {
      const lampBuilder = this.isLow ? null : new StreetLampModel(this.ctx)
      for (const lp of plan.streetLamps) {
        if (lampBuilder) {
          const lampMod = {
            id: `auto-${r.id}-${lp.key}`,
            type: 'street-lamp' as const,
            x: lp.x - 0.5,
            y: lp.y - 0.5,
            z: r.z,
            rot: lp.rot,
            cfg: {},
          }
          const lamp = lampBuilder.build(lampMod)
          lamp.position.z += outdoorSurfaceLift(this.ctx.data.modules, {
            ...lampMod,
            x: Math.floor(lp.x),
            y: Math.floor(lp.y),
          })
          lamp.name = 'road-street-lamp'
          lamp.userData.roadFixture = { roadId: r.id, key: lp.key, module: lampMod }
          g.add(lamp)
        }
        g.userData.roadStreetLamps.push({ key: lp.key, x: lp.x, y: lp.y, rot: lp.rot })
      }
    }

    return g
  }
}
