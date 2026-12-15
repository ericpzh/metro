import * as THREE from 'three'
import { PieceBuilder, slab, placeLocal, ownedMaterial } from '../PieceBuilder.ts'
import { rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'
import { ceramicMaterial, roundedFixture, turnedFixture, fixtureRing } from './RestroomFixtures.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'

type Cubicle = Extract<Module, { type: 'cubicle' }>
const WALLS = [[-0.5, 0], [0.5, 0], [0, 0.5]] as const

function wallCentre(mod: Cubicle, x: number, y: number): [number, number] {
  const [dx, dy] = rotateLocal(mod.rot, x, y)
  return [mod.x + 0.5 + dx, mod.y + 0.5 + dy]
}

function tierTurned(g: THREE.Group, mat: THREE.Material, profile: number[][], x: number, y: number, sx = 1, sy = 1): THREE.Mesh {
  if (isHighDetail()) return turnedFixture(g, mat, profile, x, y, sx, sy)
  const segs = tierSegments(40, 18, 6)
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), segs).rotateX(Math.PI / 2), mat)
  mesh.scale.set(sx, sy, 1)
  mesh.position.set(x, y, 0)
  g.add(mesh)
  return mesh
}

function tierRing(g: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, radius: number, tube: number, sx = 1, sy = 1): THREE.Mesh {
  if (isHighDetail()) return fixtureRing(g, mat, x, y, z, radius, tube, sx, sy)
  const geo = isLowDetail()
    ? new THREE.TorusGeometry(radius, tube, 4, 8)
    : new THREE.TorusGeometry(radius, tube, 6, 20)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.scale.set(sx, sy, 0.65)
  mesh.position.set(x, y, z)
  g.add(mesh)
  return mesh
}

function tierRounded(g: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number, radius: number): THREE.Mesh {
  if (isHighDetail()) return roundedFixture(g, mat, x, y, z, w, d, h, radius)
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), mat)
  mesh.position.set(x, y, z)
  g.add(mesh)
  return mesh
}

/**
 * Bright 3D door-direction arrow placed just outside a toilet cubicle's
 * doorway (or standalone toilet front, `local -y`) pointing outward onto the
 * approach cell. Used for placement previews and hover/selection overlays.
 */
export function buildCubicleDoorDirectionArrow(mat: THREE.Material): THREE.Group {
  const arrow = new THREE.Group()
  arrow.name = 'preview-direction-arrow'
  const arrowZ = 0.32
  const shaft = slab(arrow, mat, 0, -0.80, arrowZ, 0.14, 0.36, 0.07)
  shaft.name = 'preview-direction-arrow'
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.32, 4), mat)
  head.name = 'preview-direction-arrow'
  head.position.set(0, -1.14, arrowZ)
  head.rotation.z = Math.PI
  arrow.add(head)
  return arrow
}

export class CubicleModel extends PieceBuilder {
  readonly kind = 'cubicle'
  build(mod: Cubicle): THREE.Group {
    const g = new THREE.Group()
    const { mats } = this.ctx
    const high = isHighDetail()
    const low = isLowDetail()
    const standalone = mod.cfg.variant === 'toilet'
    const partition = ownedMaterial(this.ctx, new THREE.MeshStandardMaterial({ color: 0xc8d9d6, roughness: 0.55 }))
    const porcelain = ceramicMaterial(this.ctx)
    const seat = ownedMaterial(this.ctx, new THREE.MeshStandardMaterial({ color: 0xfafbf8, roughness: 0.3 }))
    // GAME-SPEC §5.7: independent room furniture. Cell-edge panels have no end
    // caps; the earlier cell owns shared walls, including rotated neighbours.
    if (!standalone) {
      for (const [x, y] of WALLS) {
        const [wx, wy] = wallCentre(mod, x, y)
        const shared = !this.ctx.preview && this.ctx.data?.modules.some((other) =>
          other.type === 'cubicle' && other.cfg.variant !== 'toilet' && other.id !== mod.id && other.z === mod.z &&
          (other.x < mod.x || (other.x === mod.x && other.y < mod.y)) &&
          WALLS.some(([ox, oy]) => {
            const [px, py] = wallCentre(other, ox, oy)
            return px === wx && py === wy
          }))
        if (shared) continue
        const panel = new THREE.Mesh(tierPanelGeometry(x ? 0.04 : 1, x ? 1 : 0.04, 1.8, x ? 'x' : 'y'), partition)
        panel.position.set(x, y, 1.05)
        panel.name = 'cubicle-partition'
        g.add(panel)
        if (!low && x) for (const fy of [-0.36, 0.36]) {
          slab(g, mats.steel, x, fy, 0.075, 0.045, 0.055, 0.15)
          if (high) slab(g, mats.steel, x, fy, 0.015, 0.07, 0.085, 0.03)
        }
      }
      for (const x of [-0.445, 0.445]) {
        const jamb = new THREE.Mesh(tierPanelGeometry(0.07, 0.04, 1.8, 'y'), partition)
        jamb.position.set(x, -0.48, 1.05)
        jamb.name = 'cubicle-jamb'
        g.add(jamb)
      }
      const movingStart = g.children.length
      const door = new THREE.Mesh(tierPanelGeometry(0.802, 0.035, 1.75, 'y'), partition)
      door.position.set(0, -0.48, 1.075)
      door.name = 'cubicle-door'
      g.add(door)
      const header = new THREE.Mesh(tierBoxGeometry(1, 0.055, 0.045), mats.steel)
      header.position.set(0, -0.48, 1.955)
      header.name = 'cubicle-header'
      g.add(header)
      if (!low) {
        if (high) {
          for (const z of [0.5, 1.65]) tierRounded(g, mats.steel, -0.41, -0.505, z, 0.025, 0.03, 0.09, 0.009)
        }
        tierRounded(g, mats.steel, 0.31, -0.509, 1.08, 0.075, 0.025, 0.12, 0.012)
        if (high) slab(g, mats.darkSteel, 0.30, -0.532, 1.055, 0.06, 0.025, 0.018)
        slab(g, mats.green, 0.31, -0.524, 1.11, 0.024, 0.006, 0.014)
      }
      const movingParts = g.children.slice(movingStart).filter(p => p.name !== 'cubicle-header')
      const pivot = new THREE.Group(); pivot.name = 'passenger-swing-door'; pivot.position.set(-.401,-.48,0)
      g.add(pivot); g.updateWorldMatrix(true,true)
      for (const part of movingParts) pivot.attach(part)
      g.userData.swingDoors = [{pivot,sign:-1}]
      g.userData.doors = [pivot]
    }
    // The enclosing panels identify a distant cubicle; its hidden sanitary fit-out does not.
    if (standalone || !low) {
      // Hollow ceramic bowl, pedestal, oval seat and rounded cistern.
      tierTurned(g, porcelain, [[0.14, 0.015], [0.15, 0.05], [0.105, 0.19], [0.13, 0.30]], 0, 0.015, 1, 1.25)
      tierTurned(g, porcelain, [[0.13, 0.25], [0.18, 0.29], [0.205, 0.36], [0.215, 0.405], [0.19, 0.415], [0.16, 0.37], [0.10, 0.30], [0.065, 0.285]], 0, -0.08, 1, 1.38)
      tierRing(g, seat, 0, -0.08, 0.435, 0.197, 0.023, 1, 1.38)
      if (high || standalone) {
        const water = ownedMaterial(this.ctx, new THREE.MeshStandardMaterial({ color: 0xabcdd1, roughness: 0.16 }))
        tierTurned(g, water, [[0.082, 0.301], [0, 0.301]], 0, -0.08, 1, 1.15)
      }
      tierRounded(g, porcelain, 0, 0.295, 0.59, 0.38, 0.19, 0.42, 0.035)
      tierRounded(g, seat, 0, 0.295, 0.812, 0.395, 0.205, 0.035, 0.015)
      if (high) {
        slab(g, mats.steel, 0.115, 0.192, 0.72, 0.075, 0.018, 0.025)
        for (const x of [-0.10, 0.10]) slab(g, mats.steel, x, 0.16, 0.433, 0.04, 0.055, 0.02)
      } else if (standalone && !low) {
        slab(g, mats.steel, 0.115, 0.192, 0.72, 0.075, 0.018, 0.025)
      }
      if (!standalone && high) {
        tierRounded(g, mats.steel, -0.468, -0.12, 0.77, 0.035, 0.15, 0.14, 0.01)
        const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.11, 20), seat)
        roll.position.set(-0.415, -0.12, 0.77)
        g.add(roll)
      }
    }
    if (this.ctx.preview) {
      const arrow = buildCubicleDoorDirectionArrow(mats.ledGreen)
      arrow.traverse(part => {
        if ((part as THREE.Mesh).isMesh) {
          part.userData.previewOpacity = 0.90
          part.userData.previewTint = 0x48e08a
          part.userData.previewBlockedTint = 0xff4b42
        }
      })
      g.add(arrow)
    }
    return placeLocal(g, mod)
  }
}
