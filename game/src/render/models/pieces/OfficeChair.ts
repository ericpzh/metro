import * as THREE from 'three'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import {
  isHighDetail,
  isLowDetail,
  tierBoxGeometry,
  tierCylinderGeometry,
  tierPanelGeometry,
  tierRoundedBoxGeometry,
  tierSegments,
} from '../tierGeometry.ts'

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  parent.add(mesh)
  return mesh
}

function chairBolt(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  axis: 'x' | 'y' | 'z' = 'z',
  radius = 0.0055,
): void {
  const head = new THREE.CylinderGeometry(radius, radius, 0.005, 6)
  if (axis === 'x') head.rotateZ(Math.PI / 2)
  else if (axis === 'z') head.rotateX(Math.PI / 2)
  addMesh(parent, head, mat, x, y, z, 'chair-bolt')
}

export function officeChair(mats: ModelMaterials): THREE.Group {
  const g = new THREE.Group()
  const high = isHighDetail()
  const low = isLowDetail()
  // An open mesh task chair with contoured seat, pneumatic lift, tilt mechanism,
  // armrests, hooded twin-wheel casters, lumbar support, and visible fasteners.
  const chairY = 0
  const cylSegs = tierSegments(14, 8, 6)

  // Central gas-lift column (telescoping outer sleeve + chrome inner piston on High/Balanced).
  if (low) {
    const column = new THREE.Mesh(tierBoxGeometry(0.055, 0.055, 0.39), mats.darkSteel)
    column.position.set(0, chairY, 0.28)
    column.name = 'chair-column'
    g.add(column)
  } else {
    const outerCol = tierCylinderGeometry(0.028, 0.032, 0.22, cylSegs)
    outerCol.rotateX(Math.PI / 2)
    addMesh(g, outerCol, mats.darkSteel, 0, chairY, 0.205, 'chair-column')

    const piston = tierCylinderGeometry(0.017, 0.017, 0.16, cylSegs)
    piston.rotateX(Math.PI / 2)
    addMesh(g, piston, mats.steel, 0, chairY, 0.34, 'chair-piston')

    // Base hub collar where the 5-star spokes converge.
    const hub = tierCylinderGeometry(0.044, 0.05, 0.068, cylSegs)
    hub.rotateX(Math.PI / 2)
    addMesh(g, hub, mats.darkSteel, 0, chairY, 0.095, 'chair-hub')

    if (high) {
      const collar = tierCylinderGeometry(0.034, 0.038, 0.022, cylSegs)
      collar.rotateX(Math.PI / 2)
      addMesh(g, collar, mats.rubber, 0, chairY, 0.312)
      const capRing = tierCylinderGeometry(0.031, 0.031, 0.008, cylSegs)
      capRing.rotateX(Math.PI / 2)
      addMesh(g, capRing, mats.black, 0, chairY, 0.132)
    }
  }

  // Contoured seat cushion (top at z ≈ 0.485 to match the seated hip height).
  const seatGeo = low
    ? tierBoxGeometry(0.36, 0.34, 0.068)
    : tierRoundedBoxGeometry(0.37, 0.345, 0.058, 1, 0.02)
  const seat = addMesh(g, seatGeo, mats.rubber, 0, chairY, 0.456, 'chair-seat')
  void seat

  if (low) {
    const backGeo = tierPanelGeometry(0.32, 0.012, 0.378, 'y', 'low').translate(0, 0, 0.18)
    const backMesh = new THREE.Mesh(backGeo, mats.darkSteel)
    backMesh.position.set(0, chairY + 0.185, 0.535)
    backMesh.name = 'chair-mesh'
    g.add(backMesh)
    return g
  }

  // Molded under-seat shell & tilt-control mechanism box.
  slab(g, mats.darkSteel, 0, chairY + 0.005, 0.422, 0.33, 0.30, 0.016).name = 'chair-seat-pan'
  slab(g, mats.darkSteel, 0, chairY + 0.01, 0.398, 0.14, 0.16, 0.044).name = 'chair-tilt-box'
  if (high) {
    // Four corner mounting bolts fixing the tilt box to the seat pan.
    for (const bx of [-0.055, 0.055]) {
      for (const by of [-0.06, 0.06]) {
        chairBolt(g, mats.steel, bx, chairY + 0.01 + by, 0.374, 'z', 0.005)
      }
    }
    // Front tilt-tension adjustment knob.
    const knobStem = tierCylinderGeometry(0.009, 0.009, 0.045, 8)
    knobStem.rotateX(Math.PI / 2)
    addMesh(g, knobStem, mats.steel, 0, chairY - 0.06, 0.36)
    const knob = tierCylinderGeometry(0.022, 0.02, 0.032, 10)
    knob.rotateX(Math.PI / 2)
    addMesh(g, knob, mats.rubber, 0, chairY - 0.06, 0.335, 'chair-tension-knob')

    // Height-adjustment pneumatic lever & paddle handle on operator's right (-x in chair local space).
    const lever = tierCylinderGeometry(0.005, 0.005, 0.14, 8)
    lever.rotateZ(Math.PI / 2)
    addMesh(g, lever, mats.steel, -0.115, chairY - 0.015, 0.398)
    addMesh(
      g,
      tierRoundedBoxGeometry(0.052, 0.032, 0.012, 1, 0.004),
      mats.rubber,
      -0.185,
      chairY - 0.015,
      0.398,
      'chair-height-lever',
    )
  }

  // Five-star base spokes and hooded twin-wheel casters.
  for (let i = 0; i < 5; i++) {
    const angle = (i * Math.PI * 2) / 5
    const sinA = Math.sin(angle)
    const cosA = Math.cos(angle)
    const spoke = slab(
      g,
      mats.darkSteel,
      sinA * 0.108,
      chairY + cosA * 0.108,
      0.088,
      0.032,
      0.195,
      0.028,
    )
    spoke.rotation.z = -angle
    spoke.name = 'chair-spoke'

    const tipX = sinA * 0.195
    const tipY = chairY + cosA * 0.195

    if (high) {
      // Raised reinforcement rib along each spoke & cylindrical end boss.
      const rib = slab(g, mats.darkSteel, sinA * 0.105, chairY + cosA * 0.105, 0.104, 0.014, 0.175, 0.008)
      rib.rotation.z = -angle
      const boss = tierCylinderGeometry(0.018, 0.02, 0.034, 10)
      boss.rotateX(Math.PI / 2)
      addMesh(g, boss, mats.darkSteel, tipX, tipY, 0.082)

      // Chrome swivel stem pin.
      const stem = tierCylinderGeometry(0.006, 0.006, 0.026, 8)
      stem.rotateX(Math.PI / 2)
      addMesh(g, stem, mats.steel, tipX, tipY, 0.058)

      // Caster hood & steel axle.
      const hood = slab(g, mats.black, tipX, tipY, 0.044, 0.044, 0.038, 0.018)
      hood.rotation.z = -angle
      const axle = tierCylinderGeometry(0.004, 0.004, 0.052, 6)
      axle.rotateZ(Math.PI / 2)
      const axleMesh = addMesh(g, axle, mats.steel, tipX, tipY, 0.025)
      axleMesh.rotation.z = -angle

      // Cylindrical caster wheel (keep exactly 5 meshes named 'chair-caster').
      const wheel = tierCylinderGeometry(0.025, 0.025, 0.044, 12)
      wheel.rotateZ(Math.PI / 2)
      const casterMesh = addMesh(g, wheel, mats.rubber, tipX, tipY, 0.025, 'chair-caster')
      casterMesh.rotation.z = -angle
    } else {
      const wheel = tierCylinderGeometry(0.025, 0.025, 0.04, 6)
      wheel.rotateZ(Math.PI / 2)
      const casterMesh = addMesh(g, wheel, mats.rubber, tipX, tipY, 0.025, 'chair-caster')
      casterMesh.rotation.z = -angle
    }
  }

  // J-bar structural spine connecting the under-seat tilt box to the backrest frame.
  slab(g, mats.darkSteel, 0, chairY + 0.12, 0.402, 0.056, 0.145, 0.022).name = 'chair-spine-lower'
  slab(g, mats.darkSteel, 0, chairY + 0.194, 0.56, 0.056, 0.024, 0.32).name = 'chair-spine-upper'
  if (high) {
    // Corner gusset and visible stainless spine bolts.
    slab(g, mats.darkSteel, 0, chairY + 0.175, 0.415, 0.052, 0.042, 0.032)
    for (const bx of [-0.017, 0.017]) {
      chairBolt(g, mats.steel, bx, chairY + 0.208, 0.46, 'y', 0.0055)
      chairBolt(g, mats.steel, bx, chairY + 0.208, 0.54, 'y', 0.0055)
      chairBolt(g, mats.steel, bx, chairY + 0.208, 0.66, 'y', 0.0055)
    }
    // Adjustable ergonomic lumbar support pad across the lower backrest.
    addMesh(
      g,
      tierRoundedBoxGeometry(0.28, 0.022, 0.068, 1, 0.008),
      mats.darkSteel,
      0,
      chairY + 0.194,
      0.625,
      'chair-lumbar',
    )
    for (const lx of [-0.11, 0.11]) {
      chairBolt(g, mats.steel, lx, chairY + 0.207, 0.625, 'y', 0.005)
    }
  }

  // Armrest brackets, upright posts, height-adjust buttons, and soft contoured pads.
  for (const x of [-0.185, 0.185]) {
    const sign = Math.sign(x)
    // Backrest side stiles.
    addMesh(
      g,
      tierRoundedBoxGeometry(0.026, 0.028, 0.48, 1, 0.008),
      mats.rubber,
      sign * 0.17,
      chairY + 0.185,
      0.73,
    )
    // Under-seat armrest mounting arm + vertical T-post.
    slab(g, mats.darkSteel, sign * 0.135, chairY + 0.005, 0.422, 0.11, 0.03, 0.016)
    slab(g, mats.darkSteel, x, chairY + 0.005, 0.525, 0.022, 0.032, 0.21)
    if (high) {
      // Mounting bolts where armrest bracket joins under-seat pan & top pad.
      chairBolt(g, mats.steel, sign * 0.11, chairY + 0.005, 0.412, 'z', 0.005)
      chairBolt(g, mats.steel, x + sign * 0.012, chairY + 0.005, 0.46, 'x', 0.005)
      // Height-release trigger button under the pad.
      slab(g, mats.black, x + sign * 0.013, chairY + 0.005, 0.612, 0.008, 0.036, 0.016)
    }
    addMesh(
      g,
      tierRoundedBoxGeometry(0.052, 0.235, 0.026, 1, 0.009),
      mats.rubber,
      x,
      chairY - 0.005,
      0.642,
      'chair-armrest',
    )
  }

  // Backrest top/bottom cross-rails and 10 tensioned mesh ribs.
  if (high) {
    for (const z of [0.5, 0.96]) {
      addMesh(
        g,
        tierRoundedBoxGeometry(0.365, 0.032, 0.034, 1, 0.01),
        mats.rubber,
        0,
        chairY + 0.185,
        z,
      )
    }
    for (let i = 0; i < 10; i++) {
      slab(g, mats.darkSteel, 0, chairY + 0.185, 0.535 + i * 0.04, 0.32, 0.012, 0.018).name = 'chair-mesh'
    }
  } else {
    slab(g, mats.darkSteel, 0, chairY + 0.185, 0.715, 0.32, 0.012, 0.378).name = 'chair-mesh'
  }
  return g
}
