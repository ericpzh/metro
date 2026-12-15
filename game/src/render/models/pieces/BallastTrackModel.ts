import * as THREE from 'three'
import { RAIL_HEAD_Z, RAIL_CENTRE_OFFSET, TRACK_BED_DROP } from '../../../sim/constants.ts'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierBeamGeometry, tierBoxGeometry } from '../tierGeometry.ts'

type ProfilePoint = readonly [yOff: number, z: number]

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
  uva: readonly [number, number],
  uvb: readonly [number, number],
  uvc: readonly [number, number],
  uvd: readonly [number, number],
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
  uv.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1], uvd[0], uvd[1])
  if (flipped) idx.push(base, base + 2, base + 1, base, base + 3, base + 2)
  else idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

/** Shared cross-section profile of the trapezoidal crushed-stone ballast prism (hardware frame). */
export function ballastBedProfile(d: number): ProfilePoint[] {
  const baseHalf = Math.max(1.08, d / 2 - 0.05)
  const sleeperSpan = Math.min(2.38, Math.max(1.86, d - 0.34))
  const shoulderOuterHalf = Math.min(baseHalf - 0.19, sleeperSpan / 2 + 0.08)
  const shoulderInnerHalf = Math.min(shoulderOuterHalf - 0.07, sleeperSpan / 2 - 0.03)
  const gauge = Math.min(RAIL_CENTRE_OFFSET, shoulderInnerHalf - 0.08)
  return [
    [-baseHalf, 0.448],
    [-baseHalf + 0.025, 0.466],
    [-shoulderOuterHalf, 0.556],
    [-shoulderInnerHalf, 0.541],
    [-gauge, 0.537],
    [0, 0.546],
    [gauge, 0.537],
    [shoulderInnerHalf, 0.541],
    [shoulderOuterHalf, 0.556],
    [baseHalf - 0.025, 0.466],
    [baseHalf, 0.448],
  ]
}

/** Linear interpolation of the ballast surface Z at local across-bed offset `yOff`. */
function sampleBallastZ(profile: readonly ProfilePoint[], yOff: number): number {
  if (yOff <= profile[0]![0]) return profile[0]![1]
  for (let i = 0; i + 1 < profile.length; i++) {
    const [y0, z0] = profile[i]!
    const [y1, z1] = profile[i + 1]!
    if (yOff <= y1) {
      const span = y1 - y0
      const t = span > 1e-6 ? (yOff - y0) / span : 0
      return z0 + (z1 - z0) * t
    }
  }
  return profile[profile.length - 1]![1]
}

/**
 * Trapezoidal crushed-stone ballast prism running the full length `w` of the track,
 * with world-metric UVs (1:1 m) across the sloped shoulders and top crown.
 */
function createBallastBedGeometry(w: number, cy: number, profile: readonly ProfilePoint[]): THREE.BufferGeometry {
  const pos: number[] = []
  const norm: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const x0 = -0.5
  const x1 = w - 0.5

  // Top crown and sloped shoulders.
  let arc = 0
  for (let i = 0; i + 1 < profile.length; i++) {
    const [y0Off, z0] = profile[i]!
    const [y1Off, z1] = profile[i + 1]!
    const dy = y1Off - y0Off
    const dz = z1 - z0
    const len = Math.hypot(dy, dz)
    if (len < 1e-6) continue
    const ny = -dz / len
    const nz = dy / len
    const y0 = cy + y0Off
    const y1 = cy + y1Off
    pushQuad(
      pos, norm, uv, idx,
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1],
      0, ny, nz,
      [0, arc], [w, arc], [w, arc + len], [0, arc + len],
    )
    arc += len
  }

  // Underside closing quad.
  const left = profile[0]!
  const right = profile[profile.length - 1]!
  pushQuad(
    pos, norm, uv, idx,
    [x0, cy + right[0], right[1]], [x1, cy + right[0], right[1]],
    [x1, cy + left[0], left[1]], [x0, cy + left[0], left[1]],
    0, 0, -1,
    [0, 0], [w, 0], [w, right[0] - left[0]], [0, right[0] - left[0]],
  )

  // End caps at x0 (-x) and x1 (+x): triangle fan from the base midpoint.
  const midY = cy
  const midZ = left[1]
  for (const cap of [{ x: x0, nx: -1 }, { x: x1, nx: 1 }] as const) {
    const centerIndex = pos.length / 3
    pos.push(cap.x, midY, midZ)
    norm.push(cap.nx, 0, 0)
    uv.push(0, 0)
    for (let i = 0; i < profile.length; i++) {
      const [yOff, z] = profile[i]!
      pos.push(cap.x, cy + yOff, z)
      norm.push(cap.nx, 0, 0)
      uv.push(yOff - left[0], z - midZ)
    }
    for (let i = 0; i + 1 < profile.length; i++) {
      const a = centerIndex
      const b = centerIndex + 1 + i
      const c = centerIndex + 2 + i
      if (cap.nx > 0) idx.push(a, c, b)
      else idx.push(a, b, c)
    }
  }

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
 * Prestressed concrete ballasted sleeper (III型混凝土轨枕) with trapezoidal ballast-shedding
 * flanks, full rail-seat bearing pads, narrowed recessed centre waist, and chamfered ends.
 */
function createBallastSleeperGeometry(span: number): THREE.BufferGeometry {
  const half = span / 2
  const endInset = Math.min(0.11, half * 0.14)
  const seatInner = Math.min(0.48, half * 0.45)
  const waist = Math.min(0.33, seatInner - 0.08)
  // Stations: [y, halfXBottom, halfXTop, zBottom, zTop]
  const stations: readonly (readonly [number, number, number, number, number])[] = [
    [-half, 0.112, 0.074, 0.494, 0.546],
    [-(half - endInset), 0.125, 0.090, 0.490, 0.562],
    [-seatInner, 0.125, 0.090, 0.490, 0.562],
    [-waist, 0.104, 0.074, 0.496, 0.553],
    [waist, 0.104, 0.074, 0.496, 0.553],
    [seatInner, 0.125, 0.090, 0.490, 0.562],
    [half - endInset, 0.125, 0.090, 0.490, 0.562],
    [half, 0.112, 0.074, 0.494, 0.546],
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
    return [
      [-xb, y, zb],
      [xb, y, zb],
      [xt, y, zt],
      [-xt, y, zt],
    ]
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
      [0, 1, 0, 0, -1], // bottom
      [1, 2, 1, 0, 0.4], // +x flank
      [2, 3, 0, 0, 1], // top
      [3, 0, -1, 0, 0.4], // -x flank
    ]
    for (const [k0, k1, hx, hy, hz] of faces) {
      const a = r0[k0]!, b = r0[k1]!, c = r1[k1]!, d = r1[k0]!
      const [nx, ny, nz] = faceNormal(a, b, c, hx, hy, hz)
      pushQuad(pos, norm, uv, idx, a, b, c, d, nx, ny, nz, [0, 0], [1, 0], [1, 1], [0, 1])
    }
  }

  // Left (-y) and right (+y) chamfered end caps.
  const rStart = ring(stations[0]!)
  pushQuad(pos, norm, uv, idx, rStart[0], rStart[3], rStart[2], rStart[1], 0, -1, 0, [0, 0], [0, 1], [1, 1], [1, 0])
  const rEnd = ring(stations[stations.length - 1]!)
  pushQuad(pos, norm, uv, idx, rEnd[0], rEnd[1], rEnd[2], rEnd[3], 0, 1, 0, [0, 0], [1, 0], [1, 1], [0, 1])

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  return geo
}

/** Deterministic PRNG for 3D crushed ballast stone scatter (never Math.random). */
function ballastRand(seedInit: number): () => number {
  let s = seedInit | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Ballasted track hardware (有砟轨道): trapezoidal crushed-stone ballast prism,
 * instanced 3D angular gravel relief along slopes and cribs, tapered prestressed concrete
 * sleepers, heavy tie plates, spring clips, anchor bolts, and standard running rails.
 */
export function buildBallastTrackDetails(
  g: THREE.Group,
  mats: ModelMaterials,
  railWeb: THREE.Material,
  w: number,
  d: number,
): void {
  const firstPart = g.children.length
  const cx = (w - 1) / 2
  const cy = (d - 1) / 2
  const gauge = RAIL_CENTRE_OFFSET
  const profile = ballastBedProfile(d)
  const baseHalf = Math.abs(profile[0]![0])
  const shoulderOuterHalf = Math.abs(profile[2]![0])
  const sleeperSpan = Math.min(2.38, Math.max(1.86, d - 0.34))

  // 1. Trapezoidal crushed-stone ballast prism.
  const bedProfile: readonly ProfilePoint[] = isLowDetail()
    ? [
        [-baseHalf, 0.448],
        [-shoulderOuterHalf, 0.556],
        [shoulderOuterHalf, 0.556],
        [baseHalf, 0.448],
      ]
    : profile
  const bedMesh = new THREE.Mesh(createBallastBedGeometry(w, cy, bedProfile), mats.ballast)
  bedMesh.name = 'ballast-bed'
  g.add(bedMesh)

  // 2. Running rails — identical datum and bevelled steel head to slab track.
  for (const sign of [-1, 1]) {
    const y = cy + sign * gauge
    if (isLowDetail()) {
      const foot = new THREE.Mesh(tierBeamGeometry(w, 0.15, 0.018, 'x'), railWeb)
      foot.position.set(cx, y, 0.579)
      g.add(foot)
      const web = new THREE.Mesh(tierBeamGeometry(w, 0.022, 0.04, 'x'), railWeb)
      web.position.set(cx, y, 0.608)
      g.add(web)
      const headH = RAIL_HEAD_Z + TRACK_BED_DROP - 0.628
      const head = new THREE.Mesh(tierBeamGeometry(w, 0.07, headH, 'x'), mats.steel)
      head.position.set(cx, y, 0.628 + headH / 2)
      g.add(head)
    } else {
      slab(g, railWeb, cx, y, 0.579, w, 0.15, 0.018)
      slab(g, railWeb, cx, y, 0.608, w, 0.022, 0.04)
      const shape = new THREE.Shape()
      shape.moveTo(-0.029, 0.628)
      shape.lineTo(0.029, 0.628)
      shape.lineTo(0.035, 0.635)
      shape.lineTo(0.035, 0.645)
      shape.lineTo(0.027, RAIL_HEAD_Z + TRACK_BED_DROP)
      shape.lineTo(-0.027, RAIL_HEAD_Z + TRACK_BED_DROP)
      shape.lineTo(-0.035, 0.645)
      shape.lineTo(-0.035, 0.635)
      shape.closePath()
      const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, steps: 1, curveSegments: 1 })
      geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, -0.5, 1, 0, 0, y, 0, 1, 0, 0, 0, 0, 0, 1))
      g.add(new THREE.Mesh(geo, mats.steel))
    }
  }

  // 3. Shaped prestressed concrete sleepers embedded in the ballast.
  const n = Math.max(2, Math.round(w / 0.6))
  const positions = Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * w - 0.5)
  const sleeperGeo = isLowDetail()
    ? tierBoxGeometry(0.22, sleeperSpan, 0.072).translate(0, 0, 0.526)
    : createBallastSleeperGeometry(sleeperSpan)
  const sleepersMesh = new THREE.InstancedMesh(sleeperGeo, mats.ballastSleeper, positions.length)
  sleepersMesh.name = 'ballast-sleepers'
  const pose = new THREE.Matrix4()
  positions.forEach((x, i) => sleepersMesh.setMatrixAt(i, pose.makeTranslation(x, cy, 0)))
  sleepersMesh.instanceMatrix.needsUpdate = true
  g.add(sleepersMesh)

  // 4. Heavier tie plates (High + Balanced), spring clips & anchor bolts (High only).
  if (atLeastBalanced()) {
    const batch = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, points: Array<[number, number, number]>) => {
      const mesh = new THREE.InstancedMesh(geo, mat, points.length)
      mesh.name = name
      points.forEach(([x, y, z], i) => mesh.setMatrixAt(i, pose.makeTranslation(x, y, z)))
      mesh.instanceMatrix.needsUpdate = true
      g.add(mesh)
    }
    const seats: Array<[number, number, number]> = []
    const bolts: Array<[number, number, number]> = []
    const clips: Array<[number, number, number]> = []
    for (const x of positions) {
      for (const sign of [-1, 1]) {
        const y = cy + sign * gauge
        seats.push([x, y, 0.568])
        if (isHighDetail()) {
          for (const side of [-1, 1]) {
            clips.push([x, y + side * 0.088, 0.591])
            bolts.push([x, y + side * 0.142, 0.59])
          }
        }
      }
    }
    batch('rail seats', new THREE.BoxGeometry(0.21, 0.36, 0.016), mats.darkSteel, seats)
    if (isHighDetail()) {
      const clipCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.065, 0.022, 0), new THREE.Vector3(-0.045, -0.012, 0.014),
        new THREE.Vector3(0, -0.025, 0.018), new THREE.Vector3(0.045, -0.012, 0.014), new THREE.Vector3(0.065, 0.022, 0),
      ])
      batch('spring clips', new THREE.TubeGeometry(clipCurve, 8, 0.009, 5, false), mats.darkSteel, clips)
      const boltGeo = new THREE.CylinderGeometry(0.023, 0.023, 0.026, 6)
      boltGeo.rotateX(Math.PI / 2)
      batch('anchor bolts', boltGeo, mats.darkSteel, bolts)
    }
  }

  // 5. 3D angular crushed gravel stones along shoulders and sleeper cribs (High only).
  if (isHighDetail()) {
    const targetCount = Math.min(1400, Math.max(24, Math.round(w * 12)))
    const stoneGeo = new THREE.OctahedronGeometry(1, 0)
    const stonesMesh = new THREE.InstancedMesh(stoneGeo, mats.ballast, targetCount)
    stonesMesh.name = 'ballast-stones'
    const rand = ballastRand((w * 73856093) ^ (Math.round(d * 10) * 19349663) ^ 0x31a9c5)
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const sc = new THREE.Vector3()
    const posV = new THREE.Vector3()
    const colour = new THREE.Color()
    const sleeperPitch = w / n
    for (let i = 0; i < targetCount; i++) {
      // Distribute stones evenly along the track run, placing 60% on sloped shoulders/berms
      // and 40% in the gravel cribs between sleepers.
      const band = (i + rand()) / targetCount
      const sx = -0.45 + band * Math.max(0.1, w - 0.1)
      let yOff: number
      let x = sx
      if (i % 5 < 3) {
        // Shoulder slope & berm crest (alternating left/right sides).
        const side = (i & 1) === 0 ? 1 : -1
        const alongSlope = rand()
        const minY = shoulderOuterHalf - 0.06
        const maxY = baseHalf - 0.04
        yOff = side * (minY + alongSlope * (maxY - minY))
      } else {
        // Crib ballast strictly between adjacent sleepers.
        const cribIdx = Math.min(n - 1, Math.max(0, Math.floor((sx + 0.5) / sleeperPitch)))
        const cribCentre = cribIdx * sleeperPitch - 0.5
        x = Math.max(-0.46, Math.min(w - 0.54, cribCentre + (rand() - 0.5) * Math.min(0.24, sleeperPitch * 0.45)))
        yOff = (rand() * 2 - 1) * (shoulderOuterHalf - 0.12)
        // Keep stones clear of the running rail heads/feet.
        if (Math.abs(Math.abs(yOff) - gauge) < 0.18) {
          yOff = (rand() * 2 - 1) * Math.max(0.2, gauge - 0.22)
        }
      }
      const sz = sampleBallastZ(profile, yOff) + 0.004 + rand() * 0.008
      const rx = 0.028 + rand() * 0.028
      const ry = 0.024 + rand() * 0.024
      const rz = 0.014 + rand() * 0.015
      posV.set(x, cy + yOff, sz)
      e.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI)
      q.setFromEuler(e)
      sc.set(rx, ry, rz)
      pose.compose(posV, q, sc)
      stonesMesh.setMatrixAt(i, pose)
      const shade = 0.78 + rand() * 0.34
      colour.setRGB(shade, shade * 0.99, shade * 0.97)
      stonesMesh.setColorAt(i, colour)
    }
    stonesMesh.instanceMatrix.needsUpdate = true
    if (stonesMesh.instanceColor) stonesMesh.instanceColor.needsUpdate = true
    g.add(stonesMesh)
  }

  for (const part of g.children.slice(firstPart)) part.position.z -= TRACK_BED_DROP
}
