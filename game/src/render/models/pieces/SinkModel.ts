import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { PieceBuilder, slab, placeLocalWithEdgeInset, ownedMaterial } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { blackMarbleMaterial, ceramicMaterial, turnedFixture } from './RestroomFixtures.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry, tierSegments } from '../tierGeometry.ts'

/**
 * Modern cantilevered black-marble vanity slab with recessed white oval basin and
 * chrome sensor faucet. Spans exactly 1.000 m in local X (`[-0.50, +0.50]`) with
 * flat flush end faces and continuous metric UVs so adjacent sinks join seamlessly
 * into one unbroken wall-hung marble vanity run.
 */
const SLAB_W = 1.0
const SLAB_D = 0.58
const HALF_D = SLAB_D / 2 // 0.29 m; back flush at y = -0.29, front at y = +0.29
const DECK_TOP = 0.82
const DECK_THICK = 0.035
const DECK_BOT = DECK_TOP - DECK_THICK // 0.785
const APRON_BOT = 0.64
const APRON_H = DECK_BOT - APRON_BOT // 0.145 (total front slab height = 0.180 m)
const APRON_THICK = 0.032
const SIDE_THICK = 0.028
const SOFFIT_THICK = 0.014
const BACKSPLASH_THICK = 0.028
const BACKSPLASH_H = 0.115 // top at 0.935 m (< 1.00 m so wall mirrors sit cleanly above)

const BOWL_CY = 0.025
const CUTOUT_RX = 0.252
const CUTOUT_RY = 0.168
const BOWL_SY = 0.67

/** Project box UVs in continuous metre space so marble veins tile seamlessly across 1 m joins. */
function marbleBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  name?: string,
  slimInLow = false,
): THREE.Mesh {
  const geo = slimInLow ? tierBoxGeometry(sx, sy, sz) : new THREE.BoxGeometry(sx, sy, sz)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + x + 0.5
    const wy = pos.getY(i) + y + HALF_D
    const wz = pos.getZ(i) + z
    const ax = Math.abs(norm.getX(i))
    const ay = Math.abs(norm.getY(i))
    if (ax > 0.5) uv.setXY(i, wy, wz)
    else if (ay > 0.5) uv.setXY(i, wx, wz)
    else uv.setXY(i, wx, wy)
  }
  uv.needsUpdate = true
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  parent.add(mesh)
  return mesh
}

/** Countertop deck (`z = DECK_BOT..DECK_TOP`) with a real oval cutout for the recessed ceramic basin. */
function buildCutoutDeckGeometry(curveSegments: number): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  const hx = SLAB_W / 2
  shape.moveTo(-hx, -HALF_D)
  shape.lineTo(hx, -HALF_D)
  shape.lineTo(hx, HALF_D)
  shape.lineTo(-hx, HALF_D)
  shape.closePath()

  const hole = new THREE.Path()
  hole.absellipse(0, BOWL_CY, CUTOUT_RX, CUTOUT_RY, 0, Math.PI * 2, true, 0)
  shape.holes.push(hole)

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: DECK_THICK,
    bevelEnabled: false,
    curveSegments,
  })
  geo.translate(0, 0, DECK_BOT)
  geo.computeVertexNormals()

  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) + 0.5
    const py = pos.getY(i) + HALF_D
    const pz = pos.getZ(i)
    const ax = Math.abs(norm.getX(i))
    const ay = Math.abs(norm.getY(i))
    const az = Math.abs(norm.getZ(i))
    if (az > 0.5) uv.setXY(i, px, py)
    else if (ay >= ax) uv.setXY(i, px, pz)
    else uv.setXY(i, py, pz)
  }
  uv.needsUpdate = true
  return geo
}

/** Simplified closed 12-triangle hanging slab used by Low LOD while keeping exact 1.000 m width. */
function buildLowSlabGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(SLAB_W, SLAB_D, DECK_TOP - APRON_BOT)
  geo.translate(0, 0, (DECK_TOP + APRON_BOT) * 0.5)
  return geo
}

const BASIN_PROFILE: number[][] = [
  [0.266, DECK_TOP],
  [0.268, DECK_TOP + 0.006],
  [0.260, DECK_TOP + 0.011],
  [0.246, DECK_TOP + 0.009],
  [0.236, DECK_TOP - 0.008],
  [0.214, 0.765],
  [0.168, 0.708],
  [0.105, 0.674],
  [0.024, 0.666],
  [0.000, 0.666],
]

const BASIN_LOW_PROFILE: number[][] = [
  [0.266, DECK_TOP],
  [0.258, DECK_TOP + 0.010],
  [0.220, 0.755],
  [0.105, 0.674],
  [0.000, 0.666],
]

export class SinkModel extends PieceBuilder {
  readonly kind = 'sink'
  build(mod: Extract<Module, { type: 'sink' }>): THREE.Group {
    const g = new THREE.Group()
    const { mats } = this.ctx
    const high = isHighDetail()
    const low = isLowDetail()
    const marble = blackMarbleMaterial(this.ctx)
    const porcelain = ceramicMaterial(this.ctx)
    const chrome = ownedMaterial(this.ctx, createCommonStainless('chrome', { color: 0xd0d8de }))
    const darkMetal = mats.darkSteel
    const sensorMat = mats.black ?? mats.darkSteel

    // 1. Cantilevered black marble slab (exact 1.000 m width, flush ±0.500 ends, real oval cutout).
    const deckGeo = low ? buildLowSlabGeometry() : buildCutoutDeckGeometry(high ? 32 : 14)
    const deck = new THREE.Mesh(deckGeo, marble)
    deck.name = 'sink-marble-deck'
    g.add(deck)

    if (!low) {
      marbleBox(
        g, marble, 0, HALF_D - APRON_THICK * 0.5, APRON_BOT + APRON_H * 0.5,
        SLAB_W, APRON_THICK, APRON_H, 'sink-marble-apron',
      )

      const sideD = SLAB_D - APRON_THICK
      const sideCy = -HALF_D + sideD * 0.5
      for (const sign of [-1, 1] as const) {
        marbleBox(
          g, marble, sign * (SLAB_W * 0.5 - SIDE_THICK * 0.5), sideCy, APRON_BOT + APRON_H * 0.5,
          SIDE_THICK, sideD, APRON_H,
        )
      }

      marbleBox(
        g, marble, 0, sideCy, APRON_BOT + SOFFIT_THICK * 0.5,
        SLAB_W - SIDE_THICK * 2, sideD, SOFFIT_THICK, 'sink-marble-soffit',
      )
    }

    // Continuous 1.000 m black marble backsplash upstand flush against the -y wall.
    marbleBox(
      g, marble, 0, -HALF_D + BACKSPLASH_THICK * 0.5, DECK_TOP + BACKSPLASH_H * 0.5,
      SLAB_W, BACKSPLASH_THICK, BACKSPLASH_H, 'sink-marble-backsplash', true,
    )

    // Concealed cantilevered steel wall brackets and compact bottle trap under the floating slab.
    if (!low) {
      if (high) {
        for (const bx of [-0.34, 0.34]) {
          slab(g, darkMetal, bx, -HALF_D + 0.011, 0.575, 0.036, 0.022, 0.130)
          slab(g, darkMetal, bx, -HALF_D + 0.120, 0.627, 0.032, 0.210, 0.026)
        }
      }
      const trapGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.135, tierSegments(24, 7, 5))
      trapGeo.rotateX(Math.PI / 2)
      const trap = new THREE.Mesh(trapGeo, chrome)
      trap.position.set(0, -0.02, 0.575)
      g.add(trap)
      const tailGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.265, tierSegments(20, 6, 5))
      const tail = new THREE.Mesh(tailGeo, chrome)
      tail.position.set(0, -0.155, 0.555)
      g.add(tail)
    }

    // 2. Recessed white glazed porcelain oval basin with slim modern drop-in rim.
    let basin: THREE.Mesh
    if (high) {
      basin = turnedFixture(g, porcelain, BASIN_PROFILE, 0, BOWL_CY, 1.0, BOWL_SY)
    } else {
      const profile = low ? BASIN_LOW_PROFILE : BASIN_PROFILE
      const segs = low ? 8 : 20
      const basinGeo = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), segs)
      basinGeo.rotateX(Math.PI / 2)
      basin = new THREE.Mesh(basinGeo, porcelain)
      basin.scale.set(1.0, BOWL_SY, 1)
      basin.position.set(0, BOWL_CY, 0)
      g.add(basin)
    }
    basin.name = 'sink-basin'

    // Chrome drain ring, inner dark drain well, center cap, and rear overflow slot.
    if (high) {
      turnedFixture(g, chrome, [[0.030, 0.668], [0.015, 0.668]], 0, BOWL_CY)
      turnedFixture(g, darkMetal, [[0.015, 0.670], [0, 0.670]], 0, BOWL_CY)
      turnedFixture(g, chrome, [[0.010, 0.672], [0, 0.672]], 0, BOWL_CY)
      slab(g, darkMetal, 0, BOWL_CY - 0.139, 0.785, 0.028, 0.008, 0.011)
    } else if (!low) {
      const drainRingGeo = new THREE.LatheGeometry([[0.030, 0.668], [0.015, 0.668]].map(([r, z]) => new THREE.Vector2(r, z)), 12)
      drainRingGeo.rotateX(Math.PI / 2)
      const drainRing = new THREE.Mesh(drainRingGeo, chrome)
      drainRing.position.set(0, BOWL_CY, 0)
      g.add(drainRing)
    }

    // 3. Modern commercial chrome sensor faucet seated on the marble deck behind the oval bowl.
    const faucetY = -0.205
    if (!low) {
      const collarGeo = new THREE.CylinderGeometry(0.024, 0.026, 0.010, tierSegments(24, 8, 5))
      collarGeo.rotateX(Math.PI / 2)
      const collar = new THREE.Mesh(collarGeo, chrome)
      collar.position.set(0, faucetY, DECK_TOP + 0.005)
      g.add(collar)
    }

    const faucetPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, faucetY, DECK_TOP + 0.004),
      new THREE.Vector3(0, faucetY + 0.004, 0.905),
      new THREE.Vector3(0, faucetY + 0.032, 0.954),
      new THREE.Vector3(0, faucetY + 0.080, 0.968),
      new THREE.Vector3(0, faucetY + 0.112, 0.946),
    ])
    const faucetGeo = new THREE.TubeGeometry(
      faucetPath,
      tierSegments(32, 12, 4),
      0.0155,
      tierSegments(20, 6, 4),
      false,
    )
    const faucet = new THREE.Mesh(faucetGeo, chrome)
    faucet.name = 'sink-faucet'
    g.add(faucet)

    // Infrared sensor eye on front lower faucet body + recessed dark aerator aligned with the angled spout tip.
    const spoutTip = faucetPath.getPoint(1)
    const spoutDir = faucetPath.getTangent(1).normalize()
    if (high) {
      slab(g, sensorMat, 0, faucetY + 0.016, 0.862, 0.016, 0.006, 0.013)
      const aeratorGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.006, 16)
      const aerator = new THREE.Mesh(aeratorGeo, darkMetal)
      aerator.name = 'sink-faucet-aerator'
      aerator.position.copy(spoutTip).addScaledVector(spoutDir, -0.0025)
      aerator.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), spoutDir)
      g.add(aerator)
    }

    // 4. Hidden activity water stream aligned directly from the faucet aerator down into the drain.
    const water = ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ color: 0x6ebcd2, transparent: true, opacity: 0.7 }))
    const streamTop = spoutTip.z - 0.004
    const streamBot = 0.668
    const stream = new THREE.Mesh(tierBoxGeometry(0.009, 0.009, streamTop - streamBot), water)
    stream.position.set(0, spoutTip.y, (streamTop + streamBot) * 0.5)
    stream.name = 'sink-water'
    stream.visible = false
    g.add(stream)
    g.userData.activityWater = stream

    // Marble back sits at local y = -0.290; shift -0.210 so it sits flush against the -y wall edge (-0.500).
    return placeLocalWithEdgeInset(g, mod, -(0.5 - HALF_D), this.ctx.data?.modules)
  }
}
