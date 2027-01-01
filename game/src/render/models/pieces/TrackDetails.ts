import * as THREE from 'three'
import { RAIL_HEAD_Z, RAIL_CENTRE_OFFSET, TRACK_BED_DROP } from '../../../sim/constants.ts'
import { slab, finishSlab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierBeamGeometry, tierBoxGeometry } from '../tierGeometry.ts'

/** Shared UIC60 / CHN60 rail & sleeper elevation constants in the detail frame (before `-TRACK_BED_DROP`). */
export const SLEEPER_TOP_DETAIL_Z = 0.518
export const RAIL_BASE_DETAIL_Z = 0.528
export const RAIL_HEAD_BOT_DETAIL_Z = 0.614

/** Append one outward-wound quad (two triangles) with explicit normal and UVs. */
function pushQuad(
  pos: number[],
  norm: number[],
  uv: number[],
  idx: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  c: readonly [number, number, number],
  d: readonly [number, number, number],
  nx: number,
  ny: number,
  nz: number,
): void {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
  const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2]
  const cx = aby * acz - abz * acy
  const cy = abz * acx - abx * acz
  const cz = abx * acy - aby * acx
  const flipped = cx * nx + cy * ny + cz * nz < 0
  const base = pos.length / 3
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2])
  norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz)
  uv.push(0, 0, 1, 0, 1, 1, 0, 1)
  if (flipped) idx.push(base, base + 2, base + 1, base, base + 3, base + 2)
  else idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

/**
 * Prestressed concrete monoblock sleeper (III型混凝土轨枕) with trapezoidal flanks,
 * full rail-seat bearing pads, narrowed recessed centre waist, and chamfered ends.
 */
export function createTaperedSleeperGeometry(
  span: number,
  baseZ = 0.450,
  topZ = SLEEPER_TOP_DETAIL_Z,
): THREE.BufferGeometry {
  const half = span / 2
  const endInset = Math.min(0.11, half * 0.14)
  const seatInner = Math.min(0.48, half * 0.45)
  const waist = Math.min(0.33, seatInner - 0.08)
  const endTop = topZ - 0.016
  const waistTop = topZ - 0.010
  // Stations: [y, halfXBottom, halfXTop, zBottom, zTop]
  const stations: readonly (readonly [number, number, number, number, number])[] = [
    [-half, 0.112, 0.074, baseZ + 0.004, endTop],
    [-(half - endInset), 0.125, 0.090, baseZ, topZ],
    [-seatInner, 0.125, 0.090, baseZ, topZ],
    [-waist, 0.104, 0.074, baseZ + 0.006, waistTop],
    [waist, 0.104, 0.074, baseZ + 0.006, waistTop],
    [seatInner, 0.125, 0.090, baseZ, topZ],
    [half - endInset, 0.125, 0.090, baseZ, topZ],
    [half, 0.112, 0.074, baseZ + 0.004, endTop],
  ]

  const pos: number[] = []
  const norm: number[] = []
  const uv: number[] = []
  const idx: number[] = []

  const ring = (s: readonly [number, number, number, number, number]): readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ] => {
    const [y, xb, xt, zb, zt] = s
    return [[-xb, y, zb], [xb, y, zb], [xt, y, zt], [-xt, y, zt]]
  }

  const faceNormal = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    hintX: number,
    hintY: number,
    hintZ: number,
  ): readonly [number, number, number] => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2]
    let nx = aby * acz - abz * acy
    let ny = abz * acx - abx * acz
    let nz = abx * acy - aby * acx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len; ny /= len; nz /= len
    if (nx * hintX + ny * hintY + nz * hintZ < 0) { nx = -nx; ny = -ny; nz = -nz }
    return [nx, ny, nz]
  }

  for (let i = 0; i + 1 < stations.length; i++) {
    const r0 = ring(stations[i]!)
    const r1 = ring(stations[i + 1]!)
    const faces: readonly (readonly [number, number, number, number, number])[] = [
      [0, 1, 0, 0, -1],
      [1, 2, 1, 0, 0.4],
      [2, 3, 0, 0, 1],
      [3, 0, -1, 0, 0.4],
    ]
    for (const [k0, k1, hx, hy, hz] of faces) {
      const a = r0[k0]!, b = r0[k1]!, c = r1[k1]!, d = r1[k0]!
      const [nx, ny, nz] = faceNormal(a, b, c, hx, hy, hz)
      pushQuad(pos, norm, uv, idx, a, b, c, d, nx, ny, nz)
    }
  }

  const rStart = ring(stations[0]!)
  pushQuad(pos, norm, uv, idx, rStart[0], rStart[3], rStart[2], rStart[1], 0, -1, 0)
  const rEnd = ring(stations[stations.length - 1]!)
  pushQuad(pos, norm, uv, idx, rEnd[0], rEnd[1], rEnd[2], rEnd[3], 0, 1, 0)

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  return geo
}

/**
 * Append both UIC60 / CHN60 Vignoles running rails at standard gauge (`1.435 m` inner faces).
 * High/Balanced extrude a continuous filleted oxide foot+web (`railWeb`) beneath a 36 mm
 * crowned bright-steel rail head (`mats.steel`) that houses the 31.5 mm wheel flange cleanly.
 */
export function appendUic60Rails(
  g: THREE.Group,
  mats: ModelMaterials,
  railWeb: THREE.Material,
  w: number,
  cx: number,
  cy: number,
  gauge: number,
  segments = 1,
): void {
  const railTop = RAIL_HEAD_Z + TRACK_BED_DROP
  for (const sign of [-1, 1]) {
    const y = cy + sign * gauge
    if (isLowDetail() && segments===1) {
      const foot = new THREE.Mesh(tierBeamGeometry(w, 0.15, 0.014, 'x'), railWeb)
      foot.position.set(cx, y, RAIL_BASE_DETAIL_Z + 0.007)
      g.add(foot)
      const webH = RAIL_HEAD_BOT_DETAIL_Z - (RAIL_BASE_DETAIL_Z + 0.014)
      const web = new THREE.Mesh(tierBeamGeometry(w, 0.02, webH, 'x'), railWeb)
      web.position.set(cx, y, RAIL_BASE_DETAIL_Z + 0.014 + webH / 2)
      g.add(web)
      const headH = railTop - RAIL_HEAD_BOT_DETAIL_Z
      const head = new THREE.Mesh(tierBeamGeometry(w, 0.072, headH, 'x'), mats.steel)
      head.position.set(cx, y, RAIL_HEAD_BOT_DETAIL_Z + headH / 2)
      g.add(head)
    } else {
      const xform = new THREE.Matrix4().set(0, 0, 1, -0.5, 1, 0, 0, y, 0, 1, 0, 0, 0, 0, 0, 1)

      // Continuous filleted Vignoles lower rail body (foot + web + fishing slope).
      const webShape = new THREE.Shape()
      webShape.moveTo(-0.075, RAIL_BASE_DETAIL_Z)
      webShape.lineTo(0.075, RAIL_BASE_DETAIL_Z)
      webShape.lineTo(0.075, RAIL_BASE_DETAIL_Z + 0.012)
      webShape.lineTo(0.012, RAIL_BASE_DETAIL_Z + 0.026)
      webShape.lineTo(0.009, RAIL_BASE_DETAIL_Z + 0.036)
      webShape.lineTo(0.009, RAIL_HEAD_BOT_DETAIL_Z - 0.008)
      webShape.lineTo(0.030, RAIL_HEAD_BOT_DETAIL_Z)
      webShape.lineTo(-0.030, RAIL_HEAD_BOT_DETAIL_Z)
      webShape.lineTo(-0.009, RAIL_HEAD_BOT_DETAIL_Z - 0.008)
      webShape.lineTo(-0.009, RAIL_BASE_DETAIL_Z + 0.036)
      webShape.lineTo(-0.012, RAIL_BASE_DETAIL_Z + 0.026)
      webShape.lineTo(-0.075, RAIL_BASE_DETAIL_Z + 0.012)
      webShape.closePath()
      const webGeo = new THREE.ExtrudeGeometry(webShape, { depth: w, bevelEnabled: false, steps: segments, curveSegments: 1 })
      webGeo.applyMatrix4(xform)
      g.add(new THREE.Mesh(webGeo, railWeb))

      // Crowned 72 mm × 36 mm bright steel rail head.
      const headShape = new THREE.Shape()
      headShape.moveTo(-0.030, RAIL_HEAD_BOT_DETAIL_Z)
      headShape.lineTo(0.030, RAIL_HEAD_BOT_DETAIL_Z)
      headShape.lineTo(0.036, RAIL_HEAD_BOT_DETAIL_Z + 0.006)
      headShape.lineTo(0.036, railTop - 0.008)
      headShape.lineTo(0.030, railTop - 0.002)
      headShape.lineTo(0.016, railTop)
      headShape.lineTo(-0.016, railTop)
      headShape.lineTo(-0.030, railTop - 0.002)
      headShape.lineTo(-0.036, railTop - 0.008)
      headShape.lineTo(-0.036, RAIL_HEAD_BOT_DETAIL_Z + 0.006)
      headShape.closePath()
      const headGeo = new THREE.ExtrudeGeometry(headShape, { depth: w, bevelEnabled: false, steps: segments, curveSegments: 1 })
      headGeo.applyMatrix4(xform)
      g.add(new THREE.Mesh(headGeo, mats.steel))
    }
  }
}

/**
 * Append instanced rail fastening hardware per sleeper: elastomeric pad + base tie plate
 * (`rail seats`), dual shoulder gauge blocks (`rail shoulders`), curved Pandrol/WJ-8 spring
 * clips (`spring clips`), and hexagonal anchor bolts (`anchor bolts`).
 */
export function appendRailFastenings(
  g: THREE.Group,
  mats: ModelMaterials,
  positions: readonly number[],
  cy: number,
  gauge: number,
  ballasted: boolean,
): void {
  if (!atLeastBalanced()) return
  const pose = new THREE.Matrix4()
  const rotZ = new THREE.Matrix4()
  const addWhiteColor = (geo: THREE.BufferGeometry) => {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3))
  }
  const batch = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, entries: Array<[number, number, number, number?]>) => {
    addWhiteColor(geo)
    const mesh = new THREE.InstancedMesh(geo, mat, entries.length)
    mesh.name = name
    entries.forEach(([x, y, z, yaw], i) => {
      pose.makeTranslation(x, y, z)
      if (yaw) {
        rotZ.makeRotationZ(yaw)
        pose.multiply(rotZ)
      }
      mesh.setMatrixAt(i, pose)
    })
    mesh.instanceMatrix.needsUpdate = true
    g.add(mesh)
  }

  const seats: Array<[number, number, number]> = []
  const shoulders: Array<[number, number, number]> = []
  const clips: Array<[number, number, number, number]> = []
  const bolts: Array<[number, number, number]> = []
  for (const x of positions) {
    for (const sign of [-1, 1]) {
      const y = cy + sign * gauge
      seats.push([x, y, SLEEPER_TOP_DETAIL_Z + 0.006])
      for (const side of [-1, 1]) {
        shoulders.push([x, y + side * 0.098, SLEEPER_TOP_DETAIL_Z + 0.013])
        if (isHighDetail()) {
          clips.push([x, y + side * 0.064, RAIL_BASE_DETAIL_Z, side > 0 ? 0 : Math.PI])
          bolts.push([x, y + side * 0.104, SLEEPER_TOP_DETAIL_Z + 0.025])
        }
      }
    }
  }

  batch('rail seats', new THREE.BoxGeometry(ballasted ? 0.21 : 0.19, ballasted ? 0.36 : 0.34, ballasted ? 0.014 : 0.012), mats.darkSteel, seats)
  batch('rail shoulders', new THREE.BoxGeometry(0.145, 0.048, 0.024), mats.darkSteel, shoulders)
  if (isHighDetail()) {
    // Curved Pandrol / WJ-8 elastic spring clip loop clamping onto the rail foot flange.
    const clipCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.045, 0.002, 0.014),
      new THREE.Vector3(-0.055, 0.022, 0.034),
      new THREE.Vector3(0, 0.042, 0.040),
      new THREE.Vector3(0.055, 0.022, 0.034),
      new THREE.Vector3(0.045, 0.002, 0.014),
    ])
    batch('spring clips', new THREE.TubeGeometry(clipCurve, 10, 0.0075, 5, false), mats.darkSteel, clips)
    const boltGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.032, 6)
    boltGeo.rotateX(Math.PI / 2)
    batch('anchor bolts', boltGeo, mats.steel, bolts)
  }
}

/** Slab-track hardware (§5.4), batched so a long platform costs the same draw calls. */
export function buildTrackDetails(g: THREE.Group, mats: ModelMaterials, concrete: THREE.Material, railWeb: THREE.Material, w: number, d: number, segments = 1): void {
  const firstPart = g.children.length
  const cx = (w - 1) / 2
  const cy = (d - 1) / 2
  const gauge = RAIL_CENTRE_OFFSET // 1.435 m between the inside faces of the rail heads.

  appendUic60Rails(g, mats, railWeb, w, cx, cy, gauge, segments)

  const n = Math.max(2, Math.round(w / 0.6))
  const positions = Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * w - 0.5)
  const sleeperSpan = Math.min(2.42, Math.max(1.9, d - 0.3))
  const sleeperGeo = isLowDetail()
    ? tierBoxGeometry(0.23, sleeperSpan, SLEEPER_TOP_DETAIL_Z - 0.450).translate(0, 0, (0.450 + SLEEPER_TOP_DETAIL_Z) / 2)
    : createTaperedSleeperGeometry(sleeperSpan, 0.450, SLEEPER_TOP_DETAIL_Z)
  sleeperGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(sleeperGeo.attributes.position.count * 3).fill(1), 3))
  const sleepersMesh = new THREE.InstancedMesh(sleeperGeo, concrete, positions.length)
  sleepersMesh.name = 'concrete sleepers'
  const pose = new THREE.Matrix4()
  positions.forEach((x, i) => sleepersMesh.setMatrixAt(i, pose.makeTranslation(x, cy, 0)))
  sleepersMesh.instanceMatrix.needsUpdate = true
  g.add(sleepersMesh)

  appendRailFastenings(g, mats, positions, cy, gauge, false)

  if (d >= 3 && segments===1) {
    for (const sign of [-1, 1]) {
      const y = cy + sign * (d / 2 - 0.15)
      if (isLowDetail()) {
        const channel = new THREE.Mesh(tierBeamGeometry(w, 0.16, 0.025, 'x'), mats.black)
        channel.position.set(cx, y, 0.466)
        g.add(channel)
      } else {
        slab(g, mats.black, cx, y, 0.466, w, 0.16, 0.025)
        for (const side of [-1, 1]) finishSlab(g, concrete, cx, y + side * 0.095, 0.48, w, 0.025, 0.035)
      }
    }
  }
  for (const part of g.children.slice(firstPart)) part.position.z -= TRACK_BED_DROP
}
