import * as THREE from 'three'
import { PieceBuilder, slab, placeLocal, ownedMaterial } from '../PieceBuilder.ts'
import { rotateLocal } from '../../../sim/track.ts'
import { moduleRot } from '../../../sim/blockAxis.ts'
import type { Module } from '../../../sim/types.ts'
import { ceramicMaterial, roundedFixture, turnedFixture, fixtureRing } from './RestroomFixtures.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'

type Cubicle = Extract<Module, { type: 'cubicle' }>
const WALLS = [[-0.5, 0], [0.5, 0], [0, 0.5]] as const

function wallCentre(mod: Cubicle, x: number, y: number): [number, number] {
  const [dx, dy] = rotateLocal(moduleRot(mod), x, y)
  return [mod.x + 0.5 + (mod.railOffset?.[0] ?? 0) + dx, mod.y + 0.5 + (mod.railOffset?.[1] ?? 0) + dy]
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

function tierRing(g: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, radius: number, tube: number, sx = 1, sy = 1, sz = 0.65): THREE.Mesh {
  if (isHighDetail()) {
    const mesh = fixtureRing(g, mat, x, y, z, radius, tube, sx, sy)
    mesh.scale.set(sx, sy, sz)
    return mesh
  }
  const geo = isLowDetail()
    ? new THREE.TorusGeometry(radius, tube, 4, 8)
    : new THREE.TorusGeometry(radius, tube, 6, 20)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.scale.set(sx, sy, sz)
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
          (other.axis ?? 0) === (mod.axis ?? 0) &&
          (other.x < mod.x || (other.x === mod.x && other.y < mod.y)) &&
          WALLS.some(([ox, oy]) => {
            const [px, py] = wallCentre(other, ox, oy)
            return Math.hypot(px - wx, py - wy) < 0.02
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
      // Close-coupled vitreous-china toilet sized to human proportions
      // (seat top 0.411 m, outer bowl 0.352 x 0.429 m, cistern top 0.745 m, total depth 0.597 m).
      // 1. Single continuous glazed pedestal-to-bowl vitreous-china shell (zero mid-waist seam).
      tierTurned(g, porcelain, [
        [0.124, 0], [0.124, 0.022], [0.115, 0.075], [0.105, 0.145], [0.106, 0.205],
        [0.122, 0.248], [0.148, 0.285], [0.168, 0.330], [0.177, 0.368], [0.178, 0.384],
        [0.166, 0.390], [0.146, 0.388], [0.132, 0.352], [0.102, 0.302], [0.068, 0.270], [0.048, 0.250],
      ], 0, 0.01, 1, 1.20)
      // 2. Rear ceramic tank-support deck (stops cleanly behind the hollow bowl), base flange, flank & trapway.
      tierRounded(g, porcelain, 0, 0.278, 0.354, 0.244, 0.212, 0.064, 0.020)
      if (!low) {
        // Full-length base flange + rear support column + recessed central flank wall.
        tierRounded(g, porcelain, 0, 0.168, 0.015, 0.236, 0.416, 0.030, 0.013)
        tierRounded(g, porcelain, 0, 0.322, 0.180, 0.194, 0.108, 0.320, 0.020)
        tierRounded(g, porcelain, 0, 0.185, 0.176, 0.142, 0.250, 0.310, 0.018)
      }
      if (high) {
        // Smooth glazed S-bend trapway relief tucked into the recessed side flanks + twin floor bolt caps.
        for (const side of [-1, 1]) {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * 0.048, 0.080, 0.268),
            new THREE.Vector3(side * 0.056, 0.140, 0.210),
            new THREE.Vector3(side * 0.058, 0.218, 0.212),
            new THREE.Vector3(side * 0.058, 0.295, 0.244),
            new THREE.Vector3(side * 0.056, 0.316, 0.145),
            new THREE.Vector3(side * 0.054, 0.262, 0.072),
            new THREE.Vector3(side * 0.048, 0.215, 0.030),
          ])
          g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.034, 12, false), porcelain))
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.013, 12), porcelain)
          cap.rotation.x = Math.PI / 2
          cap.position.set(side * 0.092, 0.180, 0.035)
          g.add(cap)
        }
      }
      // 3. Broad contoured oval seat ring (top at z = 0.411 m, compact inner opening) + hinge saddle + raised lid.
      const seatRing = tierRing(g, seat, 0, 0.01, 0.399, 0.138, 0.038, 1, 1.22, 0.32)
      seatRing.name = 'toilet-seat'
      if (!low) {
        tierRounded(g, seat, 0, 0.206, 0.404, 0.190, 0.036, 0.022, 0.008)
        // Raised oval seat cover leaning cleanly against the cistern front without clipping the tank lid.
        const lidGroup = new THREE.Group()
        lidGroup.position.set(0, 0.204, 0.408)
        lidGroup.rotation.x = -0.025
        const lidSegs = high ? 32 : 14
        const lidDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.165, 0.012, lidSegs), seat)
        lidDisc.scale.set(1, 1, 0.98)
        lidDisc.position.set(0, 0, 0.162)
        lidGroup.add(lidDisc)
        if (high) {
          const lidRim = new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.007, 8, 32), seat)
          lidRim.rotation.x = Math.PI / 2
          lidRim.scale.set(1, 0.98, 0.85)
          lidRim.position.set(0, -0.004, 0.162)
          lidGroup.add(lidRim)
          for (const side of [-1, 1]) {
            const bumper = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.006, 10), seat)
            bumper.position.set(side * 0.082, -0.007, 0.258)
            lidGroup.add(bumper)
          }
        }
        g.add(lidGroup)
      }
      // 4. Bowl water pool.
      if (high || standalone) {
        const water = ownedMaterial(this.ctx, new THREE.MeshStandardMaterial({ color: 0xabcdd1, roughness: 0.16 }))
        tierTurned(g, water, [[0.078, 0.282], [0, 0.282]], 0, 0.01, 1, 1.12)
      }
      // 5. Close-coupled cistern tank, subtle base collar reveal and beveled overhanging lid.
      if (high) {
        tierRounded(g, porcelain, 0, 0.305, 0.386, 0.240, 0.130, 0.018, 0.006)
      }
      tierRounded(g, porcelain, 0, 0.305, 0.552, 0.340, 0.162, 0.328, 0.026)
      tierRounded(g, seat, 0, 0.305, 0.730, 0.354, 0.174, 0.030, 0.012)
      // 6. Chrome left-side trip lever (rosette + contoured paddle handle) and hinge pins.
      if (high) {
        const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.012, 12), mats.steel)
        rosette.rotation.z = Math.PI / 2
        rosette.position.set(-0.173, 0.264, 0.672)
        g.add(rosette)
        const lever = tierRounded(g, mats.steel, -0.184, 0.240, 0.668, 0.011, 0.054, 0.018, 0.005)
        lever.rotation.x = 0.18
        for (const x of [-0.072, 0.072]) slab(g, mats.steel, x, 0.212, 0.400, 0.020, 0.026, 0.016)
      } else if (standalone && !low) {
        slab(g, mats.steel, -0.180, 0.248, 0.670, 0.016, 0.048, 0.018)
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
