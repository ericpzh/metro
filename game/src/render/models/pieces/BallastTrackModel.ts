import * as THREE from 'three'
import { RAIL_CENTRE_OFFSET, TRACK_BED_DROP } from '../../../sim/constants.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry } from '../tierGeometry.ts'
import {
  SLEEPER_TOP_DETAIL_Z,
  appendRailFastenings,
  appendUic60Rails,
  createTaperedSleeperGeometry,
} from './TrackDetails.ts'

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
    [-baseHalf + 0.025, 0.464],
    [-shoulderOuterHalf, 0.532],
    [-shoulderInnerHalf, 0.512],
    [-gauge, 0.504],
    [0, 0.510],
    [gauge, 0.504],
    [shoulderInnerHalf, 0.512],
    [shoulderOuterHalf, 0.532],
    [baseHalf - 0.025, 0.464],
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

  const left = profile[0]!
  const right = profile[profile.length - 1]!
  pushQuad(
    pos, norm, uv, idx,
    [x0, cy + right[0], right[1]], [x1, cy + right[0], right[1]],
    [x1, cy + left[0], left[1]], [x0, cy + left[0], left[1]],
    0, 0, -1,
    [0, 0], [w, 0], [w, right[0] - left[0]], [0, right[0] - left[0]],
  )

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
 * sleepers, heavy tie plates, shoulder blocks, Pandrol/WJ-8 spring clips, hex anchor bolts,
 * and full UIC60 / CHN60 Vignoles running rails.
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
        [-shoulderOuterHalf, 0.532],
        [shoulderOuterHalf, 0.532],
        [baseHalf, 0.448],
      ]
    : profile
  const bedMesh = new THREE.Mesh(createBallastBedGeometry(w, cy, bedProfile), mats.ballast)
  bedMesh.name = 'ballast-bed'
  g.add(bedMesh)

  // 2. UIC60 / CHN60 running rails — identical datum to slab track.
  appendUic60Rails(g, mats, railWeb, w, cx, cy, gauge)

  // 3. Shaped prestressed concrete sleepers embedded in the ballast.
  const n = Math.max(2, Math.round(w / 0.6))
  const positions = Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * w - 0.5)
  const sleeperGeo = isLowDetail()
    ? tierBoxGeometry(0.22, sleeperSpan, 0.062).translate(0, 0, SLEEPER_TOP_DETAIL_Z - 0.031)
    : createTaperedSleeperGeometry(sleeperSpan, 0.460, SLEEPER_TOP_DETAIL_Z)
  const sleepersMesh = new THREE.InstancedMesh(sleeperGeo, mats.ballastSleeper, positions.length)
  sleepersMesh.name = 'ballast-sleepers'
  const pose = new THREE.Matrix4()
  positions.forEach((x, i) => sleepersMesh.setMatrixAt(i, pose.makeTranslation(x, cy, 0)))
  sleepersMesh.instanceMatrix.needsUpdate = true
  g.add(sleepersMesh)

  // 4. Elastomeric rail seats, shoulder blocks, curved spring clips & hex anchor bolts.
  appendRailFastenings(g, mats, positions, cy, gauge, true)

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
      const band = (i + rand()) / targetCount
      const sx = -0.45 + band * Math.max(0.1, w - 0.1)
      let yOff: number
      let x = sx
      if (i % 5 < 3) {
        const side = (i & 1) === 0 ? 1 : -1
        const alongSlope = rand()
        const minY = shoulderOuterHalf - 0.06
        const maxY = baseHalf - 0.04
        yOff = side * (minY + alongSlope * (maxY - minY))
      } else {
        const cribIdx = Math.min(n - 1, Math.max(0, Math.floor((sx + 0.5) / sleeperPitch)))
        const cribCentre = cribIdx * sleeperPitch - 0.5
        x = Math.max(-0.46, Math.min(w - 0.54, cribCentre + (rand() - 0.5) * Math.min(0.24, sleeperPitch * 0.45)))
        yOff = (rand() * 2 - 1) * (shoulderOuterHalf - 0.12)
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
