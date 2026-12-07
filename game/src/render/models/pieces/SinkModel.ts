import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { PieceBuilder, slab, placeLocalWithEdgeInset, ownedMaterial } from '../PieceBuilder.ts'
import type { Module } from '../../../sim/types.ts'
import { blackMarbleMaterial, ceramicMaterial, turnedFixture } from './RestroomFixtures.ts'
import { omitModelDetail, setModelDetail } from '../../modelDetail.ts'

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
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(sx, sy, sz)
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
function buildCutoutDeckGeometry(): THREE.BufferGeometry {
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
    curveSegments: 32,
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
    const marble = blackMarbleMaterial(this.ctx)
    const porcelain = ceramicMaterial(this.ctx)
    const chrome = ownedMaterial(this.ctx, createCommonStainless('chrome', { color: 0xd0d8de }))
    const darkMetal = mats.darkSteel
    const sensorMat = mats.black ?? mats.darkSteel

    // 1. Cantilevered black marble slab (exact 1.000 m width, flush ±0.500 ends, real oval cutout).
    const deck = new THREE.Mesh(buildCutoutDeckGeometry(), marble)
    deck.name = 'sink-marble-deck'
    g.add(deck)
    setModelDetail(deck, buildLowSlabGeometry())

    const apron = marbleBox(
      g, marble, 0, HALF_D - APRON_THICK * 0.5, APRON_BOT + APRON_H * 0.5,
      SLAB_W, APRON_THICK, APRON_H, 'sink-marble-apron',
    )
    omitModelDetail(apron)

    const sideD = SLAB_D - APRON_THICK
    const sideCy = -HALF_D + sideD * 0.5
    for (const sign of [-1, 1] as const) {
      const cheek = marbleBox(
        g, marble, sign * (SLAB_W * 0.5 - SIDE_THICK * 0.5), sideCy, APRON_BOT + APRON_H * 0.5,
        SIDE_THICK, sideD, APRON_H,
      )
      omitModelDetail(cheek)
    }

    const soffit = marbleBox(
      g, marble, 0, sideCy, APRON_BOT + SOFFIT_THICK * 0.5,
      SLAB_W - SIDE_THICK * 2, sideD, SOFFIT_THICK, 'sink-marble-soffit',
    )
    omitModelDetail(soffit)

    // Continuous 1.000 m black marble backsplash upstand flush against the -y wall.
    marbleBox(
      g, marble, 0, -HALF_D + BACKSPLASH_THICK * 0.5, DECK_TOP + BACKSPLASH_H * 0.5,
      SLAB_W, BACKSPLASH_THICK, BACKSPLASH_H, 'sink-marble-backsplash',
    )

    // Concealed cantilevered steel wall brackets and compact bottle trap under the floating slab.
    for (const bx of [-0.34, 0.34]) {
      omitModelDetail(slab(g, darkMetal, bx, -HALF_D + 0.011, 0.575, 0.036, 0.022, 0.130))
      omitModelDetail(slab(g, darkMetal, bx, -HALF_D + 0.120, 0.627, 0.032, 0.210, 0.026))
    }
    const trapGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.135, 14)
    trapGeo.rotateX(Math.PI / 2)
    const trap = new THREE.Mesh(trapGeo, chrome)
    trap.position.set(0, -0.02, 0.575)
    g.add(trap)
    omitModelDetail(trap)
    const tailGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.265, 12)
    const tail = new THREE.Mesh(tailGeo, chrome)
    tail.position.set(0, -0.155, 0.555)
    g.add(tail)
    omitModelDetail(tail)

    // 2. Recessed white glazed porcelain oval basin with slim modern drop-in rim.
    const basin = turnedFixture(g, porcelain, BASIN_PROFILE, 0, BOWL_CY, 1.0, BOWL_SY)
    basin.name = 'sink-basin'
    const lowBasinGeo = new THREE.LatheGeometry(BASIN_LOW_PROFILE.map(([r, z]) => new THREE.Vector2(r, z)), 8)
    lowBasinGeo.rotateX(Math.PI / 2)
    setModelDetail(basin, lowBasinGeo)

    // Chrome drain ring, inner dark drain well, center cap, and rear overflow slot.
    const drainRing = turnedFixture(g, chrome, [[0.030, 0.668], [0.015, 0.668]], 0, BOWL_CY)
    omitModelDetail(drainRing)
    const drainWell = turnedFixture(g, darkMetal, [[0.015, 0.670], [0, 0.670]], 0, BOWL_CY)
    omitModelDetail(drainWell)
    const drainCap = turnedFixture(g, chrome, [[0.010, 0.672], [0, 0.672]], 0, BOWL_CY)
    omitModelDetail(drainCap)
    const overflow = slab(g, darkMetal, 0, BOWL_CY - 0.139, 0.785, 0.028, 0.008, 0.011)
    omitModelDetail(overflow)

    // 3. Modern commercial chrome sensor faucet seated on the marble deck behind the oval bowl.
    const faucetY = -0.205
    const collarGeo = new THREE.CylinderGeometry(0.024, 0.026, 0.010, 18)
    collarGeo.rotateX(Math.PI / 2)
    const collar = new THREE.Mesh(collarGeo, chrome)
    collar.position.set(0, faucetY, DECK_TOP + 0.005)
    g.add(collar)
    omitModelDetail(collar)

    const faucetPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, faucetY, DECK_TOP + 0.004),
      new THREE.Vector3(0, faucetY + 0.004, 0.905),
      new THREE.Vector3(0, faucetY + 0.032, 0.954),
      new THREE.Vector3(0, faucetY + 0.080, 0.968),
      new THREE.Vector3(0, faucetY + 0.112, 0.946),
    ])
    const faucet = new THREE.Mesh(new THREE.TubeGeometry(faucetPath, 24, 0.0155, 12, false), chrome)
    faucet.name = 'sink-faucet'
    g.add(faucet)
    setModelDetail(faucet, new THREE.TubeGeometry(faucetPath, 4, 0.0155, 4, false))

    // Infrared sensor eye on front lower faucet body + recessed dark aerator at spout tip.
    const sensor = slab(g, sensorMat, 0, faucetY + 0.016, 0.862, 0.016, 0.006, 0.013)
    omitModelDetail(sensor)
    const aerator = slab(g, darkMetal, 0, faucetY + 0.112, 0.935, 0.020, 0.020, 0.006)
    omitModelDetail(aerator)

    // 4. Hidden activity water stream aligned directly from the faucet aerator down into the drain.
    const water = ownedMaterial(this.ctx, new THREE.MeshBasicMaterial({ color: 0x6ebcd2, transparent: true, opacity: 0.7 }))
    const stream = slab(g, water, 0, faucetY + 0.112, 0.802, 0.009, 0.009, 0.268)
    stream.name = 'sink-water'
    stream.visible = false
    omitModelDetail(stream)
    g.userData.activityWater = stream

    // Marble back sits at local y = -0.290; shift -0.210 so it sits flush against the -y wall edge (-0.500).
    return placeLocalWithEdgeInset(g, mod, -(0.5 - HALF_D), this.ctx.data?.modules)
  }
}
