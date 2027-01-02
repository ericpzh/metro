import * as THREE from 'three'
import type { Module } from '../../../sim/types.ts'
import {
  PARKING_LOT_HEIGHT,
  parkingLotLinesEnabled,
  parkingLotWorldPoint,
  planParkingDriveways,
  planParkingLot,
} from '../../../sim/parkingLot.ts'
import { ROAD_CURB_HEIGHT, ROAD_CURB_WIDTH } from '../../../sim/roadDetails.ts'
import { PieceBuilder } from '../PieceBuilder.ts'
import {
  getRoadMaterialKit,
  ROAD_ASPHALT_TILE_METRES,
  ROAD_PAINT_TILE_METRES,
} from './RoadSurfaceTextures.ts'

class ParkingMeshBuilder {
  private readonly pos: number[] = []
  private readonly norm: number[] = []
  private readonly uv: number[] = []
  private readonly idx: number[] = []

  get empty(): boolean { return this.idx.length === 0 }

  quad(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    ua: number, va: number, ub: number, vb: number, uc: number, vc: number, ud: number, vd: number,
  ): void {
    const base = this.pos.length / 3
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
    this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz)
    this.uv.push(ua, va, ub, vb, uc, vc, ud, vd)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  tri(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    nx: number, ny: number, nz: number,
    ua: number, va: number, ub: number, vb: number, uc: number, vc: number,
  ): void {
    const base = this.pos.length / 3
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz)
    this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz)
    this.uv.push(ua, va, ub, vb, uc, vc)
    this.idx.push(base, base + 1, base + 2)
  }

  /** Flat upward ribbon from `(x0, y0)` to `(x1, y1)` of width `w` in local space. */
  ribbon(x0: number, y0: number, x1: number, y1: number, z: number, w: number, tileMetres: number): void {
    const dx = x1 - x0
    const dy = y1 - y0
    const len = Math.hypot(dx, dy)
    if (len < 1e-4) return
    const nx = (-dy / len) * (w * 0.5)
    const ny = (dx / len) * (w * 0.5)
    this.quad(
      x0 - nx, y0 - ny, z,
      x1 - nx, y1 - ny, z,
      x1 + nx, y1 + ny, z,
      x0 + nx, y0 + ny, z,
      0, 0, 1,
      0, 0, len / tileMetres, 0, len / tileMetres, w / tileMetres, 0, w / tileMetres,
    )
  }

  /** Oriented 3D box on XY plane rotated by `angleRad`, spanning `[z0, z1]`. */
  orientedBox(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    sx: number,
    sy: number,
    angleRad: number,
  ): void {
    const c = Math.cos(angleRad)
    const s = Math.sin(angleRad)
    const hx = sx * 0.5
    const hy = sy * 0.5
    const pt = (lx: number, ly: number): [number, number] => [cx + lx * c - ly * s, cy + lx * s + ly * c]
    const [x0, y0] = pt(-hx, -hy)
    const [x1, y1] = pt(hx, -hy)
    const [x2, y2] = pt(hx, hy)
    const [x3, y3] = pt(-hx, hy)
    // Top face (+Z)
    this.quad(x0, y0, z1, x1, y1, z1, x2, y2, z1, x3, y3, z1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1)
    // 4 perimeter sides
    this.quad(x0, y0, z0, x1, y1, z0, x1, y1, z1, x0, y0, z1, s, -c, 0, 0, 0, 1, 0, 1, 1, 0, 1)
    this.quad(x1, y1, z0, x2, y2, z0, x2, y2, z1, x1, y1, z1, c, s, 0, 0, 0, 1, 0, 1, 1, 0, 1)
    this.quad(x2, y2, z0, x3, y3, z0, x3, y3, z1, x2, y2, z1, -s, c, 0, 0, 0, 1, 0, 1, 1, 0, 1)
    this.quad(x3, y3, z0, x0, y0, z0, x0, y0, z1, x3, y3, z1, -c, -s, 0, 0, 0, 1, 0, 1, 1, 0, 1)
  }

  /** Crisp painted directional arrow centred at `(cx, cy, z)` pointing along `angleRad`. */
  arrow(cx: number, cy: number, z: number, length: number, angleRad: number): void {
    const c = Math.cos(angleRad)
    const s = Math.sin(angleRad)
    const pt = (lx: number, ly: number): [number, number] => [cx + lx * c - ly * s, cy + lx * s + ly * c]
    const shaftLen = length * 0.58
    const headLen = length * 0.42
    const shaftHalf = length * 0.08
    const headHalf = length * 0.24
    const tailX = -length * 0.5
    const neckX = tailX + shaftLen
    const tipX = neckX + headLen

    const [a0x, a0y] = pt(tailX, -shaftHalf)
    const [a1x, a1y] = pt(neckX, -shaftHalf)
    const [a2x, a2y] = pt(neckX, shaftHalf)
    const [a3x, a3y] = pt(tailX, shaftHalf)
    this.quad(a0x, a0y, z, a1x, a1y, z, a2x, a2y, z, a3x, a3y, z, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1)

    const [h0x, h0y] = pt(neckX, -headHalf)
    const [h1x, h1y] = pt(tipX, 0)
    const [h2x, h2y] = pt(neckX, headHalf)
    this.tri(h0x, h0y, z, h1x, h1y, z, h2x, h2y, z, 0, 0, 1, 0, 0, 1, 0.5, 0, 1)
  }

  build(): THREE.BufferGeometry {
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

/**
 * Street decor parking lot (`type: 'parking-lot'`): reuses the road AC-13 asphalt
 * material with seamless world-space 6 m UVs, thermoplastic white/yellow markings,
 * directional driving-aisle arrows, subtle tire wear, and yellow-black wheel stops.
 */
export class ParkingLotModel extends PieceBuilder {
  readonly kind = 'parking-lot'

  build(mod: Extract<Module, { type: 'parking-lot' }>): THREE.Group {
    const g = new THREE.Group()
    const kit = getRoadMaterialKit(this.ctx.mats, (m) => this.ownedMaterial(m))
    const plan = planParkingLot(mod.w, mod.d, mod.cfg.arrangement, parkingLotLinesEnabled(mod.cfg))
    const W = plan.w
    const D = plan.d
    const deckZ = PARKING_LOT_HEIGHT

    const addMesh = (builder: ParkingMeshBuilder, material: THREE.Material, name: string) => {
      if (builder.empty) return
      const mesh = new THREE.Mesh(builder.build(), material)
      mesh.name = name
      mesh.receiveShadow = true
      g.add(mesh)
    }

    // 1. Asphalt deck (world-aligned 6 m AC-13 UVs matching RoadModel & floor.asphalt).
    const deck = new ParkingMeshBuilder()
    const [w00x, w00y] = parkingLotWorldPoint(mod, 0, 0)
    const [w10x, w10y] = parkingLotWorldPoint(mod, W, 0)
    const [w11x, w11y] = parkingLotWorldPoint(mod, W, D)
    const [w01x, w01y] = parkingLotWorldPoint(mod, 0, D)
    const x0 = -0.5, x1 = W - 0.5
    const y0 = -0.5, y1 = D - 0.5
    deck.quad(
      x0, y0, deckZ,
      x1, y0, deckZ,
      x1, y1, deckZ,
      x0, y1, deckZ,
      0, 0, 1,
      w00x / ROAD_ASPHALT_TILE_METRES, w00y / ROAD_ASPHALT_TILE_METRES,
      w10x / ROAD_ASPHALT_TILE_METRES, w10y / ROAD_ASPHALT_TILE_METRES,
      w11x / ROAD_ASPHALT_TILE_METRES, w11y / ROAD_ASPHALT_TILE_METRES,
      w01x / ROAD_ASPHALT_TILE_METRES, w01y / ROAD_ASPHALT_TILE_METRES,
    )
    if (!this.isLow) {
      // Thin asphalt slab side skirts flush to floor top so edges read cleanly.
      const hUv = deckZ / ROAD_ASPHALT_TILE_METRES
      deck.quad(x0, y0, 0, x1, y0, 0, x1, y0, deckZ, x0, y0, deckZ, 0, -1, 0, 0, 0, W / ROAD_ASPHALT_TILE_METRES, 0, W / ROAD_ASPHALT_TILE_METRES, hUv, 0, hUv)
      deck.quad(x1, y1, 0, x0, y1, 0, x0, y1, deckZ, x1, y1, deckZ, 0, 1, 0, 0, 0, W / ROAD_ASPHALT_TILE_METRES, 0, W / ROAD_ASPHALT_TILE_METRES, hUv, 0, hUv)
      deck.quad(x0, y1, 0, x0, y0, 0, x0, y0, deckZ, x0, y1, deckZ, -1, 0, 0, 0, 0, D / ROAD_ASPHALT_TILE_METRES, 0, D / ROAD_ASPHALT_TILE_METRES, hUv, 0, hUv)
      deck.quad(x1, y0, 0, x1, y1, 0, x1, y1, deckZ, x1, y0, deckZ, 1, 0, 0, 0, 0, D / ROAD_ASPHALT_TILE_METRES, 0, D / ROAD_ASPHALT_TILE_METRES, hUv, 0, hUv)
    }

    // 1b. Seamless asphalt driveway aprons & flare curbs bridging into angled or ~90° roads.
    const driveways = this.ctx.data?.modules?.length ? planParkingDriveways(mod, this.ctx.data.modules) : []
    if (driveways.length > 0) {
      const yawRad = (((mod.rot ?? 0) * 90) + (mod.axis ?? 0)) * (Math.PI / 180)
      const cosY = Math.cos(yawRad)
      const sinY = Math.sin(yawRad)
      const ox = mod.railOffset?.[0] ?? 0
      const oy = mod.railOffset?.[1] ?? 0
      const toLocal = (wx: number, wy: number): [number, number] => {
        const rx = wx - (mod.x + 0.5 + ox)
        const ry = wy - (mod.y + 0.5 + oy)
        return [rx * cosY + ry * sinY, -rx * sinY + ry * cosY]
      }
      const apronZ = deckZ + 0.0004
      const curbMesh = new ParkingMeshBuilder()
      for (const dw of driveways) {
        const [w0, w1, w2, w3] = dw.corners
        const l0 = toLocal(w0[0], w0[1])
        const l1 = toLocal(w1[0], w1[1])
        const l2 = toLocal(w2[0], w2[1])
        const l3 = toLocal(w3[0], w3[1])
        const cross = (l1[0] - l0[0]) * (l2[1] - l0[1]) - (l1[1] - l0[1]) * (l2[0] - l0[0])
        if (cross >= 0) {
          deck.quad(
            l0[0], l0[1], apronZ, l1[0], l1[1], apronZ, l2[0], l2[1], apronZ, l3[0], l3[1], apronZ,
            0, 0, 1,
            w0[0] / ROAD_ASPHALT_TILE_METRES, w0[1] / ROAD_ASPHALT_TILE_METRES,
            w1[0] / ROAD_ASPHALT_TILE_METRES, w1[1] / ROAD_ASPHALT_TILE_METRES,
            w2[0] / ROAD_ASPHALT_TILE_METRES, w2[1] / ROAD_ASPHALT_TILE_METRES,
            w3[0] / ROAD_ASPHALT_TILE_METRES, w3[1] / ROAD_ASPHALT_TILE_METRES,
          )
        } else {
          deck.quad(
            l0[0], l0[1], apronZ, l3[0], l3[1], apronZ, l2[0], l2[1], apronZ, l1[0], l1[1], apronZ,
            0, 0, 1,
            w0[0] / ROAD_ASPHALT_TILE_METRES, w0[1] / ROAD_ASPHALT_TILE_METRES,
            w3[0] / ROAD_ASPHALT_TILE_METRES, w3[1] / ROAD_ASPHALT_TILE_METRES,
            w2[0] / ROAD_ASPHALT_TILE_METRES, w2[1] / ROAD_ASPHALT_TILE_METRES,
            w1[0] / ROAD_ASPHALT_TILE_METRES, w1[1] / ROAD_ASPHALT_TILE_METRES,
          )
        }
        if (!this.isLow) {
          for (const curb of dw.curbs) {
            const a = toLocal(curb.x0, curb.y0)
            const b = toLocal(curb.x1, curb.y1)
            const dx = b[0] - a[0], dy = b[1] - a[1]
            const len = Math.hypot(dx, dy)
            if (len < 0.2) continue
            curbMesh.orientedBox(
              (a[0] + b[0]) * 0.5,
              (a[1] + b[1]) * 0.5,
              0,
              ROAD_CURB_HEIGHT,
              len,
              ROAD_CURB_WIDTH,
              Math.atan2(dy, dx),
            )
          }
        }
      }
      addMesh(curbMesh, kit.curbGranite, 'parking-lot-driveway-curbs')
    }
    addMesh(deck, kit.asphalt, 'parking-lot-asphalt')

    // 2. Subtle wheel-track wear inside driving aisles (High detail only).
    if (this.isHigh && !this.ctx.preview && plan.aisles.length > 0) {
      const wear = new ParkingMeshBuilder()
      const wearZ = deckZ + 0.0014
      for (const a of plan.aisles) {
        const aw = a.v1 - a.v0
        const al = a.u1 - a.u0
        if (al < 2 || aw < 2.5) continue
        const midV = (a.v0 + a.v1) * 0.5
        const offsets = aw >= 5.5 ? [-aw * 0.28 - 0.55, -aw * 0.28 + 0.55, aw * 0.28 - 0.55, aw * 0.28 + 0.55] : [-0.62, 0.62]
        for (const off of offsets) {
          const ly = midV + off - 0.5
          wear.ribbon(a.u0 - 0.5 + 0.3, ly, a.u1 - 0.5 - 0.3, ly, wearZ, 0.44, ROAD_ASPHALT_TILE_METRES)
        }
      }
      addMesh(wear, kit.wheelWear, 'parking-lot-wear')
    }

    // 3. Thermoplastic white & yellow parking lines and driving-aisle arrows.
    if (plan.lines) {
      const white = new ParkingMeshBuilder()
      const whiteZ = deckZ + 0.004
      for (const l of plan.whiteLines) {
        white.ribbon(l.x0 - 0.5, l.y0 - 0.5, l.x1 - 0.5, l.y1 - 0.5, whiteZ, l.width, ROAD_PAINT_TILE_METRES)
      }
      if (!this.isLow) {
        for (const ar of plan.arrows) {
          white.arrow(ar.cx - 0.5, ar.cy - 0.5, whiteZ + 0.0005, ar.length, (ar.angleDeg * Math.PI) / 180)
        }
      }
      addMesh(white, kit.paintWhite, 'parking-lot-lines-white')

      if (plan.yellowLines.length > 0) {
        const yellow = new ParkingMeshBuilder()
        const yellowZ = deckZ + 0.0045
        for (const l of plan.yellowLines) {
          yellow.ribbon(l.x0 - 0.5, l.y0 - 0.5, l.x1 - 0.5, l.y1 - 0.5, yellowZ, l.width, ROAD_PAINT_TILE_METRES)
        }
        addMesh(yellow, kit.paintYellow, 'parking-lot-lines-yellow')
      }

      // 4. Yellow-black rubber/concrete wheel stops (车轮挡车器) on High/Balanced detail.
      if (!this.isLow && plan.wheelStops.length > 0) {
        const stopBlack = new ParkingMeshBuilder()
        const stopYellow = new ParkingMeshBuilder()
        const stopH = 0.095
        const stopDepth = 0.14
        const segCount = this.isHigh ? 5 : 3
        for (const ws of plan.wheelStops) {
          const rad = (ws.angleDeg * Math.PI) / 180
          const c = Math.cos(rad)
          const s = Math.sin(rad)
          const segLen = ws.length / segCount
          for (let i = 0; i < segCount; i++) {
            const offset = -ws.length * 0.5 + (i + 0.5) * segLen
            const sx = ws.cx - 0.5 + c * offset
            const sy = ws.cy - 0.5 + s * offset
            const target = (i & 1) === 0 ? stopBlack : stopYellow
            target.orientedBox(sx, sy, deckZ, deckZ + stopH, segLen, stopDepth, rad)
          }
        }
        addMesh(stopBlack, kit.curbBlack, 'parking-lot-wheel-stops-black')
        addMesh(stopYellow, kit.curbYellow, 'parking-lot-wheel-stops-yellow')
      }
    }

    return this.placeLocal(g, mod)
  }
}
