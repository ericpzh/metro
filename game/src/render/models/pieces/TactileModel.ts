import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import type { Module } from '../../../sim/types.ts'
import { PieceBuilder } from '../PieceBuilder.ts'
import { tactileAngledArms, tactileAngledJunctionPolygon, tactileArmBoxes, tactileColourOf, tactileGuideTrim, tactileJunctionDots, triangulateSimplePolygon } from '../../../sim/floorDecor.ts'
import { isHighDetail, isLowDetail, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'

function customJunctionSlabGeometry(poly: readonly [number, number][], includeSides: boolean, zTop = 0.006): THREE.BufferGeometry | null {
  const tris = triangulateSimplePolygon(poly)
  if (tris.length === 0) return null
  const positions: number[] = []
  const normals: number[] = []
  const pushTri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, nx: number, ny: number, nz: number): void => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz)
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz)
  }
  for (let i = 0; i < tris.length; i += 3) {
    const a = poly[tris[i]], b = poly[tris[i + 1]], c = poly[tris[i + 2]]
    pushTri(a[0], a[1], zTop, b[0], b[1], zTop, c[0], c[1], zTop, 0, 0, 1)
  }
  if (includeSides) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      const ex = b[0] - a[0], ey = b[1] - a[1]
      const len = Math.hypot(ex, ey)
      if (len < 1e-5) continue
      const nx = ey / len, ny = -ex / len
      pushTri(a[0], a[1], 0, b[0], b[1], 0, b[0], b[1], zTop, nx, ny, 0)
      pushTri(a[0], a[1], 0, b[0], b[1], zTop, a[0], a[1], zTop, nx, ny, 0)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geo
}

/** One instanced dot field, shared by the square junction and the full-width strip. */
function dotField(parent: THREE.Object3D, material: THREE.Material, positions: Array<[number, number]>): void {
  if (isLowDetail() || positions.length === 0) return
  const dots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.025, 0.006, tierSegments(8, 4, 3)), material, positions.length)
  const pose = new THREE.Object3D()
  pose.rotation.x = Math.PI / 2
  for (const [i, [x, y]] of positions.entries()) {
    pose.position.set(x, y, 0.009)
    pose.updateMatrix()
    dots.setMatrixAt(i, pose.matrix)
  }
  dots.instanceMatrix.needsUpdate = true
  parent.add(dots)
}

/** Thin 盲道 tiles in dark grey-green, safety yellow, or concrete-like grey, with lengthwise ribs or a warning dot field (§9.5). */
export class TactileModel extends PieceBuilder {
  readonly kind = 'tactile'
  build(mod: Extract<Module, { type: 'tactile' }>): THREE.Group {
    const g = new THREE.Group()
    const colour = tactileColourOf(mod.cfg.colour)
    const tactile = colour === 'yellow'
      ? (this.ctx.mats.tactileYellow ?? this.ctx.mats.tactile ?? this.ctx.mats.psu)
      : colour === 'grey'
        ? (this.ctx.mats.tactileGrey ?? this.ctx.mats.tactile ?? this.ctx.mats.psu)
        : (this.ctx.mats.tactile ?? this.ctx.mats.psu)
    const topSlab = (parent: THREE.Object3D, x: number, y: number, z: number, sx: number, sy: number, sz: number, detail = this.detail, sign: 1 | undefined = 1): void => {
      const m = new THREE.Mesh(tierPanelGeometry(sx, sy, sz, 'z', detail, sign), tactile)
      m.position.set(x, y, z)
      parent.add(m)
    }
    const neighbours = modelNeighbours(this.ctx, 'tactile')
    const angledArms = tactileAngledArms(mod, neighbours)
    if (mod.cfg.variant === 'guide') {
      const trim = tactileGuideTrim(mod, neighbours)
      const x0 = trim ? trim.x0 : -0.5
      const x1 = trim ? trim.x1 : 0.5
      const len = x1 - x0
      const cx = (x0 + x1) * 0.5
      topSlab(g, cx, 0, 0.003, len, 0.45, 0.006)
      // In Balanced keep double-sided rib strips (4 tris each); in Low keep single top face (2 tris each).
      const ribDetail = isHighDetail(this.detail) ? 'high' : 'low'
      const ribSign = this.isBalanced ? undefined : 1
      const ribLen = Math.max(0.04, len - 0.1)
      for (const y of [-0.15, -0.05, 0.05, 0.15]) topSlab(g, cx, y, 0.009, ribLen, 0.028, 0.006, ribDetail, ribSign)
      for (const arm of angledArms) {
        const sub = new THREE.Group()
        sub.rotation.z = arm.angle
        topSlab(sub, arm.reach / 2, 0, 0.0028, arm.reach, 0.45, 0.0056)
        const ribLen = Math.max(0.1, arm.reach - 0.08)
        for (const y of [-0.15, -0.05, 0.05, 0.15]) topSlab(sub, arm.reach / 2, y, 0.0086, ribLen, 0.028, 0.0056, ribDetail, ribSign)
        g.add(sub)
      }
    } else {
      const junctionPoly = tactileAngledJunctionPolygon(mod, neighbours)
      if (junctionPoly) {
        const slabGeo = customJunctionSlabGeometry(junctionPoly, !this.isLow, 0.006)
        if (slabGeo) g.add(new THREE.Mesh(slabGeo, tactile))
        if (!this.isLow) dotField(g, tactile, tactileJunctionDots(junctionPoly))
        return this.placeLocal(g, mod)
      }
      const arms = tactileArmBoxes(mod, neighbours)
      const strip = mod.cfg.variant === 'warning-strip'
      // A full one-metre tile top meets its run neighbours at both cell ends;
      // only a crosswise connection grows an arm to the adjoining band.
      topSlab(g, 0, 0, 0.003, strip ? 1 : 0.45, 0.45, 0.006)
      for (const arm of arms) topSlab(g, arm.cx, arm.cy, 0.003, arm.sx, arm.sy, 0.006)
      if (!this.isLow) {
        const positions: Array<[number, number]> = []
        const inBase = (x: number, y: number): boolean =>
          strip ? (Math.abs(x) < 0.45 && Math.abs(y) < 0.2) : (Math.abs(x) < 0.2 && Math.abs(y) < 0.2)
        if (strip) {
          for (let x = -0.44; x < 0.45; x += 0.08) for (const y of [-0.16, -0.08, 0, 0.08, 0.16]) positions.push([x, y])
          for (const arm of arms) {
            if (Math.abs(arm.cx) < 1e-4 && Math.abs(arm.sy - 0.275) < 1e-4) {
              for (const across of [-0.16, -0.08, 0, 0.08, 0.16]) for (const along of [0.24, 0.32, 0.4]) {
                positions.push(arm.dx ? [arm.dx * along, across] : [across, arm.dy * along])
              }
            } else {
              const x0 = arm.cx - arm.sx / 2 + 0.065
              const x1 = arm.cx + arm.sx / 2 - 0.06
              const y0 = arm.cy - arm.sy / 2 + 0.065
              const y1 = arm.cy + arm.sy / 2 - 0.015
              for (let x = x0; x <= x1 + 1e-4; x += 0.08) {
                for (let y = y0; y <= y1 + 1e-4; y += 0.08) {
                  if (!inBase(x, y)) positions.push([x, y])
                }
              }
            }
          }
        } else {
          for (let x = -0.44; x < 0.45; x += 0.08) for (let y = -0.76; y < 0.45; y += 0.08) {
            if (inBase(x, y) || arms.some((arm) =>
              x >= arm.cx - arm.sx / 2 + 0.04 && x <= arm.cx + arm.sx / 2 - 0.04 &&
              y >= arm.cy - arm.sy / 2 + 0.04 && y <= arm.cy + arm.sy / 2 - 0.04
            )) positions.push([x, y])
          }
        }
        dotField(g, tactile, positions)
      }
    }
    return this.placeLocal(g, mod)
  }
}
