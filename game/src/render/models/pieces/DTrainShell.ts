import * as THREE from 'three'
import { openRoofUnderside } from './CarShellProfile.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { registerDoorLeaf, slab } from '../PieceBuilder.ts'
import { setModelDetail } from '../../modelDetail.ts'
import { CABIN_FLOOR_Z, DOOR_SILL_Z, DOOR_HEAD_Z, trainRoofSection } from '../../../sim/stock.ts'
import { PANTOGRAPH_MOUNT_Z, PANTOGRAPH_WELL_HALF_LENGTH } from './TrainPantograph.ts'
import { buildDLeafTrim } from './TrainDoorInterior.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'

export const D_BOTTOM = 0.45
export const D_ROOF = trainRoofSection('D').crown
export const D_CROWN_HALF = 0.50
const D_BASE_HALF = 0.90
/** Broad continuous arcs carry the head's rounded profile through every car. */
export function dHalfWidth(z: number): number {
  if (z >= 2.30) return D_CROWN_HALF + 1.15 * Math.sqrt(Math.max(0, 1 - ((z - 2.30) / 0.95) ** 2))
  if (z <= 1.05) return D_BASE_HALF + 0.72 * Math.sqrt(Math.max(0, 1 - ((1.05 - z) / 0.60) ** 2))
  const t = THREE.MathUtils.smoothstep(z, 1.05, 1.85)
  return 1.62 + 0.03 * t
}

/** Concentrate shared section vertices at the curved roof and sill turns. */
export function dSideLevel(t: number): number {
  return D_BOTTOM + (D_ROOF - D_BOTTOM) * (1 - Math.cos(t * Math.PI)) / 2
}

export function dSurface(point: (u: number, v: number) => THREE.Vector3, rows = 24, columns = 24, reverse = false): THREE.BufferGeometry {
  const positions: number[] = [], uv: number[] = [], indices: number[] = []
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) {
    positions.push(...point(i / rows, j / columns).toArray())
    uv.push(j / columns, i / rows)
    if (i < rows && j < columns) {
      const a = i * (columns + 1) + j, b = a + columns + 1
      indices.push(...(reverse ? [a, b, a + 1, a + 1, b, b + 1] : [a, a + 1, b, a + 1, b + 1, b]))
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** Clockwise cross-section, including the flat crown and underfloor closure. */
export function dSection(v: number): THREE.Vector2 {
  const q = v * 4
  if (q < 1) { const z = dSideLevel(q); return new THREE.Vector2(dHalfWidth(z), z) }
  if (q < 2) return new THREE.Vector2(THREE.MathUtils.lerp(D_CROWN_HALF, -D_CROWN_HALF, q - 1), D_ROOF)
  if (q < 3) { const z = dSideLevel(3 - q); return new THREE.Vector2(-dHalfWidth(z), z) }
  return new THREE.Vector2(THREE.MathUtils.lerp(-D_BASE_HALF, D_BASE_HALF, q - 3), D_BOTTOM)
}

/** Across the crown and down each shoulder, for the cab's wraparound glazing. */
export function dCrown(q: number): THREE.Vector2 {
  const a = Math.abs(q), sign = Math.sign(q)
  if (a <= 0.5) return new THREE.Vector2(q * D_CROWN_HALF * 2, D_ROOF)
  if (a <= 1) {
    const angle = (a - 0.5) * Math.PI
    return new THREE.Vector2(sign * (D_CROWN_HALF + 1.15 * Math.sin(angle)), 2.30 + 0.95 * Math.cos(angle))
  }
  const z = 2.30 - (a - 1) * 2.3
  return new THREE.Vector2(sign * dHalfWidth(z), z)
}

/**
 * A car-side patch between two heights. `steps` is the section sampling the patch
 * is lofted on: the full model uses the cab's own 32 intervals so both sides of a
 * join share chords, while the Low approximation samples fewer rows of the same
 * curve. The patch's own `low`/`high` ends stay exact either way, so a reduced
 * patch still meets its neighbours.
 */
export function dSideGeometry(a: number, b: number, low: number, high: number, side: number, lift = 0, steps = 32): THREE.BufferGeometry {
  const levels = [low]
  for (let i = 1; i < steps; i++) {
    const z = dSideLevel(i / steps)
    if (z > low + 1e-6 && z < high - 1e-6) levels.push(z)
  }
  levels.push(high)
  return dSurface((u, v) => {
    const k = v * (levels.length - 1), index = Math.min(levels.length - 2, Math.floor(k))
    const z = THREE.MathUtils.lerp(levels[index], levels[index + 1], k - index)
    let n = 0
    while (n < 31 && dSideLevel((n + 1) / 32) < z) n++
    const base = dSideLevel(n / 32), next = dSideLevel((n + 1) / 32)
    const width = THREE.MathUtils.lerp(dHalfWidth(base), dHalfWidth(next), (z - base) / (next - base))
    return new THREE.Vector3(THREE.MathUtils.lerp(a, b, u), side * (width + lift), z)
  }, 1, levels.length - 1, side < 0)
}

type DoorOutline = { width: number; low: number; high: number; radius: number; centre?: number; half?: number }

function doorEdges(outline: DoorOutline, z: number): [number, number] {
  const depth = Math.max(0, outline.radius - Math.min(z - outline.low, outline.high - z))
  const extent = outline.width / 2 - outline.radius + Math.sqrt(Math.max(0, outline.radius ** 2 - depth ** 2))
  const centre = outline.centre ?? 0
  return [outline.half === 1 ? centre : centre - extent, outline.half === -1 ? centre : centre + extent]
}

function doorArcLevels(bottom: number, top: number, profiles: DoorOutline[], low: boolean): number[] {
  const count = low ? 2 : 6
  const raw: number[] = Array.from({ length: count + 1 }, (_, i) => THREE.MathUtils.lerp(bottom, top, i / count))
  for (const bend of [1.05, 2.30]) if (bend > bottom + 1e-5 && bend < top - 1e-5) raw.push(bend)
  const arcSteps = low ? 4 : 10
  for (const profile of profiles) {
    if (profile.radius <= 0) continue
    for (let k = 0; k <= arcSteps; k++) {
      const sin = Math.sin(k / arcSteps * Math.PI / 2)
      for (const at of [profile.low + profile.radius * (1 - sin), profile.high - profile.radius * (1 - sin)]) {
        if (at > bottom + 1e-5 && at < top - 1e-5) raw.push(at)
      }
    }
  }
  raw.sort((a, b) => a - b)
  const levels: number[] = []
  for (const z of raw) if (!levels.length || z - levels[levels.length - 1] > 1e-5) levels.push(z)
  if (levels[levels.length - 1] < top - 1e-6) levels.push(top)
  else levels[levels.length - 1] = top
  return levels
}

/** Sweep strips around a real curved aperture. Angular cap sampling keeps windows round at both LODs. */
function dDoorFrame(outline: DoorOutline, aperture: DoorOutline, side: number, lift: number, inward: boolean, low: boolean): THREE.BufferGeometry {
  const positions: number[] = [], indices: number[] = [], uv: number[] = []
  const add = (bottom: number, top: number, segment: 'full' | 'left' | 'right') => {
    const levels = doorArcLevels(bottom, top, [outline, aperture], low)
    const first = positions.length / 3
    for (const [row, z] of levels.entries()) {
      let [left, right] = doorEdges(outline, z)
      if (segment === 'left') right = doorEdges(aperture, z)[0]
      if (segment === 'right') left = doorEdges(aperture, z)[1]
      for (const x of [left, right]) {
        positions.push(x, side * (dHalfWidth(z) + lift), z)
        uv.push(x / outline.width + .5, (z - outline.low) / (outline.high - outline.low))
      }
      if (row === 0) continue
      const a = first + (row - 1) * 2
      indices.push(...((side > 0) !== inward ? [a, a + 2, a + 1, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a + 1, a + 3, a + 2]))
    }
  }
  add(outline.low, aperture.low, 'full')
  add(aperture.low, aperture.high, 'left')
  add(aperture.low, aperture.high, 'right')
  add(aperture.high, outline.high, 'full')
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** Smooth rounded capsule pane following the curved D flank without hexagonal end chords. */
function dDoorPane(outline: DoorOutline, side: number, lift: number, low: boolean): THREE.BufferGeometry {
  const levels = doorArcLevels(outline.low, outline.high, [outline], low)
  const positions: number[] = [], indices: number[] = [], uv: number[] = []
  for (const [row, z] of levels.entries()) {
    const [left, right] = doorEdges(outline, z)
    for (const x of [left, right]) {
      positions.push(x, side * (dHalfWidth(z) + lift), z)
      uv.push((x - (outline.centre ?? 0)) / outline.width + .5, (z - outline.low) / (outline.high - outline.low))
    }
    if (row === 0) continue
    const a = (row - 1) * 2
    indices.push(...(side > 0 ? [a, a + 2, a + 1, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a + 1, a + 3, a + 2]))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** Continuous inner rubber channel lining the rounded D window thickness between exterior and interior gaskets. */
function dDoorWindowEdge(aperture: DoorOutline, side: number, outerLift: number, innerLift: number, low: boolean): THREE.BufferGeometry {
  const levels = doorArcLevels(aperture.low, aperture.high, [aperture], low)
  const ring: Array<[number, number]> = []
  for (let i = 0; i < levels.length; i++) {
    const [, right] = doorEdges(aperture, levels[i])
    ring.push([right, levels[i]])
  }
  for (let i = levels.length - 2; i >= 1; i--) {
    const [left] = doorEdges(aperture, levels[i])
    ring.push([left, levels[i]])
  }
  const positions: number[] = [], indices: number[] = []
  for (const [x, z] of ring) {
    const base = dHalfWidth(z)
    positions.push(x, side * (base + outerLift), z, x, side * (base + innerLift), z)
  }
  for (let i = 0; i < ring.length; i++) {
    const next = (i + 1) % ring.length
    const o0 = i * 2, i0 = o0 + 1, o1 = next * 2, i1 = o1 + 1
    indices.push(...(side > 0 ? [o0, i0, o1, o1, i0, i1] : [o0, o1, i0, o1, i1, i0]))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** Curved plug doors: single at the cab end, paired elsewhere. */
export function buildDDoor(g: THREE.Group, mats: ModelMaterials, x: number, side: number, width: number, doors: THREE.Mesh[], single: boolean, refit?: TrainCabinRefit): void {
  // The leaf, its seal and the pane are each a lofted rounded panel: 12 rows by
  // 64 columns full, three by eight at Low — a plug door is 1.3 m tall and reads
  // by its silhouette, so the fine rows cost triangles nobody can see.
  const rounded = (w: number, low: number, height: number, radius: number, lift: number, half = 0, rows = 12, columns = 64) => dSurface((u, v) => {
    const depth = Math.max(0, radius - Math.min(v * height, (1 - v) * height))
    const inset = radius - Math.sqrt(Math.max(0, radius * radius - depth * depth))
    const z = low + v * height
    const edge = w / 2 - inset
    const x = half < 0 ? THREE.MathUtils.lerp(-edge, 0, u)
      : half > 0 ? THREE.MathUtils.lerp(0, edge, u) : (u - 0.5) * edge * 2
    return new THREE.Vector3(x, side * (dHalfWidth(z) + lift), z)
  }, rows, columns, side < 0)
  // Stationary corner infills close the rectangular opening around the
  // rounded moving leaf, including when the plug door is open.
  for (const top of [false, true]) for (const jamb of [-1, 1]) {
    const infillPoint = (u: number, v: number) => {
      const radius = 0.14
      const z = top ? DOOR_HEAD_Z - radius + v * radius : DOOR_SILL_Z + v * radius
      const depth = top ? z - (DOOR_HEAD_Z - radius) : DOOR_SILL_Z + radius - z
      const inset = radius - Math.sqrt(Math.max(0, radius * radius - depth * depth))
      const edge = width / 2 - inset
      return new THREE.Vector3(x + jamb * THREE.MathUtils.lerp(edge - 0.008, width / 2 + 0.012, u),
        side * (dHalfWidth(z) + 0.014), z)
    }
    const infill = new THREE.Mesh(dSurface(infillPoint, 1, 24, side * jamb < 0), top ? mats.trainDark : mats.trainBody)
    infill.name = top ? 'd-door-upper-corner-infill' : 'd-door-lower-corner-infill'
    setModelDetail(infill, dSurface(infillPoint, 1, 6, side * jamb < 0))
    g.add(infill)
  }
  if (refit) {
    // Stationary cabin doorway surround: inward corner infills, curved jamb reveals,
    // and top/bottom soffits seal the 54 mm wall recess around the curved plug leaves.
    for (const top of [false, true]) for (const jamb of [-1, 1]) {
      const radius = 0.14
      const cornerPoint = (u: number, v: number) => {
        const angle = v * Math.PI / 2
        const depth = radius * Math.sin(angle)
        const inset = radius * (1 - Math.cos(angle))
        const z = top ? DOOR_HEAD_Z - radius + depth : DOOR_SILL_Z + radius - depth
        const edge = width / 2 - inset
        return new THREE.Vector3(x + jamb * THREE.MathUtils.lerp(edge - 0.008, width / 2 + 0.004, u),
          side * (dHalfWidth(z) - 0.0155), z)
      }
      const reverse = top ? side * jamb > 0 : side * jamb < 0
      const corner = new THREE.Mesh(dSurface(cornerPoint, 1, 10, reverse), refit.lining)
      corner.name = top ? 'd-door-interior-upper-corner' : 'd-door-interior-lower-corner'
      setModelDetail(corner, dSurface(cornerPoint, 1, 4, reverse))
      g.add(corner)
    }
    for (const jamb of [-1, 1]) {
      const jambX = x + jamb * width / 2
      const jambGeometry = (steps: number) => {
        const low = CABIN_FLOOR_Z - 0.01, high = DOOR_HEAD_Z + 0.004
        const levels = [low]
        for (let i = 1; i < steps; i++) {
          const z = dSideLevel(i / steps)
          if (z > low + 1e-6 && z < high - 1e-6) levels.push(z)
        }
        levels.push(high)
        return dSurface((u, v) => {
          const k = v * (levels.length - 1), idx = Math.min(levels.length - 2, Math.floor(k))
          const z = THREE.MathUtils.lerp(levels[idx], levels[idx + 1], k - idx)
          return new THREE.Vector3(jambX, side * (dHalfWidth(z) + THREE.MathUtils.lerp(-0.056, 0.006, u)), z)
        }, 1, levels.length - 1, side * jamb < 0)
      }
      const reveal = new THREE.Mesh(jambGeometry(32), refit.lining)
      reveal.name = 'd-door-interior-jamb'
      setModelDetail(reveal, jambGeometry(6))
      g.add(reveal)
    }
    const headBase = dHalfWidth(DOOR_HEAD_Z)
    const header = new THREE.Mesh(dSurface((u, v) => new THREE.Vector3(
      THREE.MathUtils.lerp(x - width / 2 - 0.004, x + width / 2 + 0.004, u),
      side * (headBase + THREE.MathUtils.lerp(-0.022, 0.006, v)), DOOR_HEAD_Z), 1, 1, side < 0), refit.lining)
    header.name = 'd-door-interior-header'
    g.add(header)
    const sillBase = dHalfWidth(CABIN_FLOOR_Z)
    const sill = new THREE.Mesh(dSurface((u, v) => new THREE.Vector3(
      THREE.MathUtils.lerp(x - width / 2 - 0.004, x + width / 2 + 0.004, u),
      side * (sillBase + THREE.MathUtils.lerp(-0.060, 0.004, v)), CABIN_FLOOR_Z - 0.002), 1, 1, side > 0), refit.aisle)
    sill.name = 'd-door-interior-sill'
    g.add(sill)
  }
  for (const half of single ? [0] : [-1, 1]) {
    const centre = half * width / 4
    const slideSign = half || 1, travel = single ? width + .03 : width / 2 + .02, plugTravel = .09
    const paint = { width: width - .04, low: DOOR_SILL_Z + .015, high: DOOR_HEAD_Z - .015, radius: .13, half }
    const rubber = { width, low: DOOR_SILL_Z, high: DOOR_HEAD_Z, radius: .14, half }
    const paneCut = { width: .242, low: 1.253, high: 2.437, radius: .121, centre }
    const glassRim = { width: .288, low: 1.230, high: 2.460, radius: .144, centre }
    const leaf = new THREE.Mesh(refit ? dDoorFrame(paint, paneCut, side, 0, false, false)
      : rounded(width - 0.04, DOOR_SILL_Z + 0.015, DOOR_HEAD_Z - DOOR_SILL_Z - 0.03, 0.13, 0, half), mats.trainBody)
    leaf.name = single ? 'd-passenger-single-door' : 'd-passenger-double-door'
    leaf.position.x = x
    setModelDetail(leaf, refit ? dDoorFrame(paint, paneCut, side, 0, false, true)
      : rounded(width - 0.04, DOOR_SILL_Z + 0.015, DOOR_HEAD_Z - DOOR_SILL_Z - 0.03, 0.13, 0, half, 3, 8))
    const seal = new THREE.Mesh(refit ? dDoorFrame(rubber, paneCut, side, -.012, false, false)
      : rounded(width, DOOR_SILL_Z, DOOR_HEAD_Z - DOOR_SILL_Z, 0.14, -0.012, half), mats.rubber)
    seal.name = 'd-passenger-door-seal'; seal.userData.doorPerimeter = true; leaf.add(seal)
    setModelDetail(seal, refit ? dDoorFrame(rubber, paneCut, side, -.012, false, true)
      : rounded(width, DOOR_SILL_Z, DOOR_HEAD_Z - DOOR_SILL_Z, 0.14, -0.012, half, 3, 8))
    if (half) {
      const meeting = new THREE.Mesh(dSideGeometry(half < 0 ? -.018 : 0, half > 0 ? .018 : 0, DOOR_SILL_Z, DOOR_HEAD_Z, side, .005), mats.rubber)
      meeting.name = 'train-door-meeting-seal'
      setModelDetail(meeting,dSideGeometry(half < 0 ? -.018 : 0, half > 0 ? .018 : 0, DOOR_SILL_Z, DOOR_HEAD_Z, side, .005, 6))
      leaf.add(meeting)
    }
    if (refit) {
      // The leaf's pivot is on the aisle centreline. Keep its signed motion in
      // local axes so Unity can recover the closed pose even from the open review prefab.
      const motion = new THREE.Object3D()
      motion.name = 'd-door-motion'
      motion.position.set(slideSign * travel, side * plugTravel, 0)
      leaf.add(motion)
      for (const [name, material, outline, lift, inward] of [
        ['d-door-window-exterior-gasket', mats.rubber, glassRim, .013, false],
        ['d-door-interior-seal', mats.rubber, rubber, -.014, true],
        ['d-door-interior-panel', refit.lining, paint, -.017, true],
        ['cabin-door-window-gasket', mats.rubber, glassRim, -.022, true],
      ] as const) {
        const face = new THREE.Mesh(dDoorFrame(outline, paneCut, side, lift, inward, false), material)
        face.name = name
        setModelDetail(face, dDoorFrame(outline, paneCut, side, lift, inward, true))
        leaf.add(face)
      }
      const windowEdge = new THREE.Mesh(dDoorWindowEdge(paneCut, side, .013, -.022, false), mats.rubber)
      windowEdge.name = 'd-door-window-reveal-edge'
      setModelDetail(windowEdge, dDoorWindowEdge(paneCut, side, .013, -.022, true))
      leaf.add(windowEdge)
      if (half) {
        const meeting = new THREE.Mesh(dSideGeometry(half < 0 ? -.014 : 0, half > 0 ? .014 : 0,
          DOOR_SILL_Z, DOOR_HEAD_Z, side, -.027), refit.aisle)
        meeting.name = 'cabin-door-meeting-seal'
        leaf.add(meeting)
      }
      buildDLeafTrim(leaf, mats, refit, side, half, width, dHalfWidth)
    } else {
      const paneSeal = new THREE.Mesh(rounded(0.29, 1.23, 1.23, 0.14, 0.013), mats.rubber)
      paneSeal.position.x = centre; leaf.add(paneSeal)
      setModelDetail(paneSeal, rounded(0.29, 1.23, 1.23, 0.14, 0.013, 0, 3, 6))
    }
    const paneOutline = { width: .244, low: 1.252, high: 2.438, radius: .122 }
    const pane = new THREE.Mesh(refit ? dDoorPane(paneOutline, side, .023, false)
      : rounded(0.25, 1.25, 1.19, 0.124, 0.023), refit ? mats.glass : mats.trainGlass)
    pane.position.x = centre; pane.name = 'train-door-window'; leaf.add(pane)
    setModelDetail(pane, refit ? dDoorPane(paneOutline, side, .023, true)
      : rounded(0.25, 1.25, 1.19, 0.124, 0.023, 0, 3, 6))
    if (single) slab(leaf, mats.darkSteel, -width * 0.32, side * (dHalfWidth(1.2) + 0.035), 1.2, 0.025, 0.025, 0.34).name = 'd-passenger-door-handle'
    registerDoorLeaf(leaf, slideSign, travel, doors, side)
    leaf.userData.closedY = 0
    leaf.userData.plugTravel = plugTravel
    g.add(leaf)
  }
}

/** A dedicated D car skin: curved flanks, inset individual windows and rolled roof. */
export function buildDCarShell(g: THREE.Group, mats: ModelMaterials, start: number, end: number, runs: Array<[number, number]>, livery: THREE.Material, pantographX?: number, lining?: THREE.Material): void {
  const sidePatch = (name: string, mat: THREE.Material, a: number, b: number, low: number, high: number, side: number, lift = 0) => {
    const lifted = lift + (mat === mats.trainDark ? 0.008 : 0)
    const mesh = new THREE.Mesh(dSideGeometry(a, b, low, high, side, lifted), mat)
    mesh.name = name
    // The same patch on six section intervals: the arc keeps its silhouette at a
    // sixth of the columns, and both end heights stay exact.
    setModelDetail(mesh, dSideGeometry(a, b, low, high, side, lifted, 6))
    g.add(mesh)
  }
  for (const side of [-1, 1]) {
    sidePatch('d-car-sill', mats.trainBody, start, end, D_BOTTOM, 0.57, side)
    sidePatch('d-car-shoulder', mats.trainBody, start, end, trainRoofSection('D').shoulder, D_ROOF, side)
    for (const [a, b] of runs) {
      sidePatch('d-car-lower-skin', mats.trainBody, a, b, 0.57, 1.52, side)
      sidePatch('d-car-window-surround', mats.trainDark, a, b, 1.52, 1.85, side)
      sidePatch('d-car-window-surround', mats.trainDark, a, b, 2.35, 2.63, side)
      // §1.12: two small panes in each inter-door bay; end bays stay painted.
      const panes = a > start + 1e-6 && b < end - 1e-6 ? 2 : 0
      if (lining) {
        sidePatch('cabin-wall-lining', lining, a, b, CABIN_FLOOR_Z, 1.85, side, -.054)
        sidePatch('cabin-wall-lining', lining, a, b, 2.35, DOOR_HEAD_Z, side, -.054)
        if (!panes) sidePatch('cabin-wall-lining', lining, a, b, 1.85, 2.35, side, -.054)
        const headBase = dHalfWidth(DOOR_HEAD_Z)
        const wallHeader = new THREE.Mesh(dSurface((u, v) => new THREE.Vector3(
          THREE.MathUtils.lerp(a, b, u), side * (headBase + THREE.MathUtils.lerp(-0.056, -0.018, v)), DOOR_HEAD_Z), 1, 1, side < 0), lining)
        wallHeader.name = 'cabin-wall-header'
        g.add(wallHeader)
      }
      if (!panes) sidePatch('d-car-window-pillar', mats.trainDark, a, b, 1.85, 2.35, side)
      for (let i = 0; i < panes; i++) {
        const x0 = a + (b - a) * i / panes, x1 = a + (b - a) * (i + 1) / panes
        const centre = (x0 + x1) / 2, halfPane = Math.min(0.39, (x1 - x0) / 2 - 0.12)
        sidePatch('d-car-window-pillar', mats.trainDark, x0, centre - halfPane, 1.85, 2.35, side)
        sidePatch('d-car-window', mats.glass, centre - halfPane, centre + halfPane, 1.85, 2.35, side)
        sidePatch('d-car-window-pillar', mats.trainDark, centre + halfPane, x1, 1.85, 2.35, side)
        if (lining) {
          sidePatch('cabin-wall-lining', lining, x0, centre - halfPane + .012, 1.85, 2.35, side, -.054)
          sidePatch('cabin-wall-lining', lining, centre + halfPane - .012, x1, 1.85, 2.35, side, -.054)
        }
      }
      sidePatch('d-car-livery', livery, a, b, 1.05, 1.16, side, 0.008)
      sidePatch('d-car-gold-line', mats.trainTrim, a, b, 1.01, 1.045, side, 0.008)
    }
  }
  const roofRuns: Array<[number, number]> = pantographX === undefined ? [[start, end]]
    : [[start, pantographX - PANTOGRAPH_WELL_HALF_LENGTH], [pantographX + PANTOGRAPH_WELL_HALF_LENGTH, end]]
  for (const [a, b] of roofRuns) {
    const roof = new THREE.Mesh(dSurface((u, v) => new THREE.Vector3(THREE.MathUtils.lerp(a, b, u), THREE.MathUtils.lerp(-D_CROWN_HALF, D_CROWN_HALF, v), D_ROOF), 1, 1, true), mats.trainBody)
    roof.name = 'd-car-roof'
    g.add(roof)
  }
  if (pantographX !== undefined) {
    if (lining) {
      buildDCollectorWell(g, mats, pantographX)
      return
    }
    const width = D_CROWN_HALF * 2, length = PANTOGRAPH_WELL_HALF_LENGTH * 2
    const height = D_ROOF - PANTOGRAPH_MOUNT_Z
    const well = slab(g, mats.trainBody, pantographX, 0, PANTOGRAPH_MOUNT_Z - 0.01, length, width, 0.02)
    well.name = 'pantograph-roof-well'
    openRoofUnderside(well.geometry)
    for (const side of [-1, 1]) {
      slab(g, mats.trainBody, pantographX, side * D_CROWN_HALF, (D_ROOF + PANTOGRAPH_MOUNT_Z) / 2, length, 0.02, height)
      slab(g, mats.trainBody, pantographX + side * PANTOGRAPH_WELL_HALF_LENGTH, 0, (D_ROOF + PANTOGRAPH_MOUNT_Z) / 2, 0.02, width, height)
    }
  }
}

/** Keep the exposed roof recess and its four inward-facing walls above the cabin lining. */
export function buildDCollectorWell(g: THREE.Group, mats: ModelMaterials, x: number): void {
  const bottom = PANTOGRAPH_MOUNT_Z, height = D_ROOF - bottom, centre = bottom + height / 2
  const length = PANTOGRAPH_WELL_HALF_LENGTH * 2, width = D_CROWN_HALF * 2
  const floor = slab(g, mats.trainBody, x, 0, bottom - .01, length, width, .02)
  floor.name = 'pantograph-roof-well'
  openRoofUnderside(floor.geometry)
  for (const side of [-1, 1]) {
    const wall = new THREE.PlaneGeometry(length, height)
    wall.rotateX(side * Math.PI / 2)
    const flank = new THREE.Mesh(wall, mats.trainBody)
    flank.position.set(x, side * D_CROWN_HALF, centre)
    g.add(flank)

    const end = new THREE.PlaneGeometry(width, height)
    end.rotateY(-side * Math.PI / 2)
    end.rotateX(-side * Math.PI / 2)
    const panel = new THREE.Mesh(end, mats.trainBody)
    panel.position.set(x + side * PANTOGRAPH_WELL_HALF_LENGTH, 0, centre)
    g.add(panel)
  }
}

/** An enclosed flexible gangway fills the space between adjacent car shells. */
export function buildDGangway(g: THREE.Group, mats: ModelMaterials, centre: number): void {
  const bellowsPoint = (u: number, v: number) => {
    const section = dSection(v)
    const fold = 0.977 + 0.016 * Math.cos(u * Math.PI * 8)
    return new THREE.Vector3(centre + (u - 0.5) * 0.29, section.x * fold, 1.85 + (section.y - 1.85) * fold)
  }
  const bellows = new THREE.Mesh(dSurface(bellowsPoint, 32, 128), mats.rubber)
  bellows.name = 'd-intercar-gangway'
  // Eight rings keep the bellows' three fold crests; 16 columns keep its section.
  setModelDetail(bellows, dSurface(bellowsPoint, 8, 16))
  g.add(bellows)
}
