import * as THREE from 'three'
import type { Module } from '../../../sim/types.ts'
import { parkingGateWidth } from '../../../sim/parkingLot.ts'
import { PieceBuilder } from '../PieceBuilder.ts'
import { tierBoxGeometry } from '../tierGeometry.ts'
import { getRoadMaterialKit } from './RoadSurfaceTextures.ts'

/**
 * Street decor smart parking barrier gate (`type: 'parking-gate'`).
 * Supports 3 widths matching road/aisle standards:
 * - `3 m` (narrow): compact 1-lane barrier
 * - `4 m` (standard): full single-lane barrier with safety island & end-rest fork
 * - `6 m` (wide): 2-lane Entry + Exit dual barrier on a central safety island
 * And two boom states toggled via `Tab`: `closed` (horizontal) / `open` (raised 82°).
 */
export class ParkingGateModel extends PieceBuilder {
  readonly kind = 'parking-gate'

  build(mod: Extract<Module, { type: 'parking-gate' }>): THREE.Group {
    const g = new THREE.Group()
    const w = parkingGateWidth(mod.w)
    const isOpen = mod.cfg?.open === true
    const mats = this.ctx.mats
    const kit = getRoadMaterialKit(mats, (m) => this.ownedMaterial(m))

    const islandMat = kit.curbGranite
    const cabinetMat = mats.steel
    const cabinetDarkMat = mats.darkSteel
    const cabinetAccentMat = mats.blue
    const yellowMat = mats.psu
    const blackMat = mats.black
    const redMat = mats.exitRed
    const whiteMat = mats.white
    const ledMat = isOpen ? mats.green : mats.exitRed
    const lprScreenMat = mats.gateNavy

    const box = (
      parent: THREE.Object3D,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      name?: string,
    ) => {
      const m = new THREE.Mesh(tierBoxGeometry(sx, sy, sz), mat)
      m.position.set(x, y, z)
      if (name) m.name = name
      parent.add(m)
      return m
    }

    const addIsland = (cx: number, sx: number, sy: number, sz: number) => {
      box(g, islandMat, cx, 0, sz * 0.5, sx, sy, sz, 'parking-gate-island')
      if (this.isHigh) {
        // Yellow-black hazard bumper trim along front & back edges of the concrete safety island.
        const stripes = Math.max(3, Math.round(sx / 0.16))
        const sw = sx / stripes
        for (let i = 0; i < stripes; i++) {
          const x = cx - sx * 0.5 + (i + 0.5) * sw
          const mat = (i & 1) === 0 ? yellowMat : blackMat
          box(g, mat, x, -sy * 0.5 - 0.008, sz * 0.5, sw, 0.016, sz * 0.72)
          box(g, mat, x, sy * 0.5 + 0.008, sz * 0.5, sw, 0.016, sz * 0.72)
        }
      }
    }

    const addBarrierUnit = (
      cabX: number,
      baseZ: number,
      dirX: 1 | -1,
      boomLen: number,
      restX: number,
    ) => {
      // Main industrial barrier cabinet.
      const cabW = 0.34
      const cabD = 0.30
      const cabH = 1.04
      box(g, cabinetMat, cabX, 0, baseZ + cabH * 0.5, cabW, cabD, cabH, 'parking-gate-cabinet')
      if (!this.isLow) {
        // Dark plinth collar, top bevel hood, and red/green status LED bar.
        box(g, cabinetDarkMat, cabX, 0, baseZ + 0.04, cabW + 0.04, cabD + 0.04, 0.08)
        box(g, cabinetAccentMat, cabX, 0, baseZ + cabH + 0.035, cabW + 0.02, cabD + 0.02, 0.07)
        box(g, ledMat, cabX, 0, baseZ + cabH + 0.08, cabW * 0.72, cabD * 0.78, 0.025, 'parking-gate-led')
        if (this.isHigh) {
          // Recessed front/back service access panel & boom hinge hub.
          box(g, cabinetDarkMat, cabX, -cabD * 0.5 - 0.005, baseZ + cabH * 0.48, cabW * 0.78, 0.01, cabH * 0.74)
          box(g, cabinetDarkMat, cabX + dirX * (cabW * 0.5 + 0.025), 0, baseZ + 0.84, 0.05, 0.14, 0.14)
        }
      }

      // Pivoting boom arm (horizontal at 0° when closed, raised 82° when open).
      const pivot = new THREE.Group()
      pivot.name = 'parking-gate-boom-pivot'
      pivot.position.set(cabX + dirX * (cabW * 0.5 + 0.03), 0, baseZ + 0.84)
      pivot.rotation.y = isOpen ? -dirX * (82 * Math.PI / 180) : 0
      g.add(pivot)

      const boomH = 0.085
      const boomT = 0.045
      if (this.isLow) {
        // Ultra-compact Low-LOD boom: 2 alternating colour segments (24 tris total).
        box(pivot, redMat, dirX * boomLen * 0.25, 0, 0, boomLen * 0.5, boomT, boomH, 'parking-gate-boom')
        box(pivot, whiteMat, dirX * boomLen * 0.75, 0, 0, boomLen * 0.5, boomT, boomH, 'parking-gate-boom')
      } else {
        const segs = this.isHigh ? 8 : 6
        const segLen = boomLen / segs
        for (let i = 0; i < segs; i++) {
          const lx = dirX * ((i + 0.5) * segLen)
          box(pivot, (i & 1) === 0 ? redMat : whiteMat, lx, 0, 0, segLen, boomT, boomH, 'parking-gate-boom')
        }
        if (this.isHigh) {
          // Black rubber anti-smash strip along boom underside & root clamp bracket.
          box(pivot, blackMat, dirX * boomLen * 0.5, 0, -boomH * 0.5 - 0.01, boomLen * 0.96, boomT * 0.72, 0.02)
          box(pivot, cabinetDarkMat, dirX * 0.08, 0, 0, 0.16, boomT + 0.03, boomH + 0.03)
        }
      }

      // Far-side end-rest support fork (托叉).
      if (!this.isLow) {
        const restH = baseZ + 0.79
        box(g, cabinetDarkMat, restX, 0, restH * 0.5, 0.055, 0.055, restH, 'parking-gate-rest')
        box(g, cabinetDarkMat, restX, 0, 0.02, 0.16, 0.16, 0.04)
        if (this.isHigh) {
          // U-shaped rubber cradle at the top of the end-rest post.
          box(g, yellowMat, restX, 0, restH + 0.01, 0.07, 0.12, 0.025)
          box(g, yellowMat, restX, -0.05, restH + 0.05, 0.07, 0.02, 0.07)
          box(g, yellowMat, restX, 0.05, restH + 0.05, 0.07, 0.02, 0.07)
        }
      }
    }

    const addLprColumn = (cx: number, cy: number, baseZ: number, faceDirY: 1 | -1) => {
      if (this.isLow) return
      // Smart LPR camera & dual-line LED display column (车牌识别一体机).
      const colH = 1.38
      box(g, cabinetDarkMat, cx, cy, baseZ + colH * 0.5, 0.22, 0.16, colH, 'parking-gate-lpr')
      box(g, cabinetAccentMat, cx, cy, baseZ + colH + 0.02, 0.24, 0.18, 0.04)
      // LED fee/plate matrix screen & top camera lens hood facing approaching vehicles.
      box(g, lprScreenMat, cx, cy + faceDirY * 0.085, baseZ + 0.98, 0.17, 0.012, 0.34)
      box(g, ledMat, cx, cy + faceDirY * 0.09, baseZ + 1.07, 0.14, 0.008, 0.055)
      if (this.isHigh) {
        box(g, whiteMat, cx, cy + faceDirY * 0.09, baseZ + 0.95, 0.13, 0.008, 0.035)
        // Camera lens housing & fill-light ring near top.
        box(g, blackMat, cx, cy + faceDirY * 0.10, baseZ + 1.24, 0.10, 0.06, 0.08)
        box(g, whiteMat, cx, cy + faceDirY * 0.135, baseZ + 1.24, 0.05, 0.01, 0.05)
      }
    }

    if (w === 6) {
      // 6 m 2-lane Entry + Exit dual barrier on a central safety island (matches 6 m roads & 6 m aisles).
      const islandZ = 0.11
      if (!this.isLow) addIsland(2.5, 0.86, 0.62, islandZ)
      const baseZ = this.isLow ? 0 : islandZ
      addBarrierUnit(2.28, baseZ, -1, 2.44, -0.34)
      addBarrierUnit(2.72, baseZ, 1, 2.44, 5.34)
      addLprColumn(2.26, -0.22, baseZ, -1)
      addLprColumn(2.74, 0.22, baseZ, 1)
    } else if (w === 3) {
      // 3 m compact 1-lane barrier (matches 3 m 1-lane road / parallel aisle).
      const islandZ = 0.08
      if (!this.isLow) addIsland(-0.22, 0.50, 0.44, islandZ)
      const baseZ = this.isLow ? 0 : islandZ
      addBarrierUnit(-0.22, baseZ, 1, 2.38, 2.36)
      addLprColumn(-0.22, -0.24, baseZ, -1)
    } else {
      // 4 m standard 1-lane barrier with full safety island & LPR display column.
      const islandZ = 0.11
      if (!this.isLow) addIsland(-0.08, 0.78, 0.54, islandZ)
      const baseZ = this.isLow ? 0 : islandZ
      addBarrierUnit(-0.06, baseZ, 1, 3.16, 3.30)
      addLprColumn(-0.06, -0.26, baseZ, -1)
    }

    return this.placeLocal(g, mod)
  }
}
