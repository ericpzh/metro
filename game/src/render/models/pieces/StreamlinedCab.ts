import { buildTrainWiper } from './TrainWiper.ts'
import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import type { Stock } from '../../../sim/stock.ts'
import { isLowDetail, tierSegments, tierValue } from '../tierGeometry.ts'
import { trainMarkAtlasUV } from '../../trainMarkAtlas.ts'
import { dSection, dCrown, dSurface, D_CROWN_HALF } from './DTrainShell.ts'
import { cutCabApertures } from './CabApertures.ts'
import { CabFrontSurface } from './CabFrontSurface.ts'
import { buildDriverCab } from './DriverCab.ts'
import { buildDTrainCabFace, dCabPaintAt, D_CAB_MASK_INSET, D_CAB_TRIM_WIDTH } from './DTrainCabFace.ts'
import { trainCabinRefitFor } from './TrainCabinRefit.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'

const NOSE_Z = 0.78
const cabPaintLift = () => tierValue(.010, .012, .016)

/** Low rounded tip, continuously lofted back into the D carriage section. */
export function dCabPoint(section: THREE.Vector2, distance: number, length: number, lift = 0): THREE.Vector3 {
  const t = distance / length
  const width = Math.sqrt(Math.max(0, t * (2 - t)))
  const ny = section.x / 1.65, nz = (section.y - 1.85) / 1.4
  const radius = Math.hypot(ny, nz)
  const blend = THREE.MathUtils.smoothstep(t, 0.48, 0.96)
  const y = THREE.MathUtils.lerp(ny / radius * 1.65, section.x, blend)
  const roundZ = THREE.MathUtils.lerp(1.85 + nz / radius * 1.4, section.y, blend)
  // Bring only the lower skirt down to the car sill; keep the crown and nose tip.
  const skirt = (1 - THREE.MathUtils.smoothstep(section.y, 0.7, 1.5)) * (1 - blend)
  const z = THREE.MathUtils.lerp(roundZ, section.y, skirt)
  const point = new THREE.Vector3(-distance, y * width, NOSE_Z + (z - NOSE_Z) * width)
  const normal = new THREE.Vector3((length - distance) / (length * length), point.y / (1.65 * 1.65),
    (point.z - NOSE_Z - (1.85 - NOSE_Z) * width) / (1.4 * 1.4)).normalize()
  return point.addScaledVector(normal, lift)
}

/** Sample the very triangles used by the cab skin, including their chord error. */
function cabSurface(q: number, distance: number, length: number, lift = 0): THREE.Vector3 {
  const section = dCrown(q)
  const sideT = Math.acos(THREE.MathUtils.clamp(1 - 2 * (section.y - 0.45) / 2.8, -1, 1)) / Math.PI
  const v = Math.abs(q) <= 0.5 ? 0.25 + (D_CROWN_HALF - section.x) / (D_CROWN_HALF * 2) * 0.25
    : q > 0 ? sideT * 0.25 : 0.75 - sideT * 0.25
  const row = THREE.MathUtils.clamp(distance / length * 64, 0, 64)
  const column = THREE.MathUtils.clamp(v * 128, 0, 128)
  const i = Math.min(63, Math.floor(row)), j = Math.min(127, Math.floor(column))
  const u = row - i, w = column - j
  const a = dCabPoint(dSection(j / 128), i / 64 * length, length)
  const b = dCabPoint(dSection(j / 128), (i + 1) / 64 * length, length)
  const c = dCabPoint(dSection((j + 1) / 128), i / 64 * length, length)
  const d = dCabPoint(dSection((j + 1) / 128), (i + 1) / 64 * length, length)
  const point = u + w <= 1
    ? a.clone().addScaledVector(b.clone().sub(a), u).addScaledVector(c.clone().sub(a), w)
    : d.clone().addScaledVector(c.clone().sub(d), 1 - u).addScaledVector(b.clone().sub(d), 1 - w)
  const t = distance / length, width = Math.sqrt(Math.max(0, t * (2 - t)))
  const normal = new THREE.Vector3((length - distance) / (length * length), point.y / (1.65 * 1.65),
    (point.z - NOSE_Z - (1.85 - NOSE_Z) * width) / (1.4 * 1.4)).normalize()
  return point.addScaledVector(normal, lift)
}

export function buildStreamlinedCab(root: THREE.Group, mats: ModelMaterials, stock: Stock, nose: number, outward: number, head: boolean,
  livery: THREE.Material, chongqing?: THREE.Material, refit: TrainCabinRefit = trainCabinRefitFor(mats)): void {
  const cab = new THREE.Group()
  cab.name = 'streamlined-cab'
  cab.position.x = nose
  cab.rotation.z = outward > 0 ? 0 : Math.PI
  root.add(cab)
  const length = stock.cabLength!
  const shellPoint = (u: number, v: number) => dCabPoint(dSection(v), u * length, length)
  const smoothShell = (geometry: THREE.BufferGeometry) => {
    const { position, normal } = geometry.attributes
    const smooth = new THREE.Vector3(), original = new THREE.Vector3()
    for (let i = 0; i < position.count; i++) {
      const distance = -position.getX(i), t = distance / length
      const width = Math.sqrt(Math.max(0, t * (2 - t)))
      smooth.set((length - distance) / (length * length), position.getY(i) / (1.65 * 1.65),
        (position.getZ(i) - NOSE_Z - (1.85 - NOSE_Z) * width) / (1.4 * 1.4)).normalize()
      original.fromBufferAttribute(normal, i)
      smooth.lerp(original, THREE.MathUtils.smoothstep(t, 0.36, 0.85)).normalize()
      normal.setXYZ(i, smooth.x, smooth.y, smooth.z)
    }
    return geometry
  }
  // Concentrate Low samples at the tip where the gold band crosses the tight bend.
  const lowShellPoint = (u: number, v: number) => shellPoint(u ** 1.45, v)
  const activeShellPoint = isLowDetail() ? lowShellPoint : shellPoint
  const shell = new THREE.Mesh(
    smoothShell(dSurface(activeShellPoint, tierSegments(64, 32, 16), tierSegments(128, 64, 40), true)),
    mats.trainBody)
  shell.name = 'd-cab-shell'; cab.add(shell)
  // Fit details to the active tier's shell triangles. The plan projection
  // rotates the crown toward the existing +x fitting ray.
  const front = new CabFrontSurface(shell.geometry)
  const rotatedShell = shell.geometry.clone().rotateY(Math.PI / 2)
  const crown = new CabFrontSurface(rotatedShell)
  rotatedShell.dispose()
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(-1, 0, 0))
  const hit = new THREE.Vector3()
  const project = (fitting: CabFrontSurface, a: number, b: number) => {
    ray.origin.set(5, a, b)
    const point = fitting.intersect(ray, hit)
    if (!point) throw new Error(`Cab fitting outside the shell at ${a}, ${b}`)
    return point
  }
  const paintLift = cabPaintLift()
  const frontPoint = (y: number, z: number, lift: number) => {
    const skin = project(front, y, z).x
    // Translate the crown paint's height into the front projection.
    // This also gives the small brow lights clearance on the raked roof.
    const paint = z > 1.4 ? project(front, y, z - paintLift).x : skin
    return new THREE.Vector3(Math.min(0, Math.max(skin, paint) + lift), y, z)
  }
  const planPoint = (x: number, y: number, lift: number) =>
    new THREE.Vector3(x, y, project(crown, y, -x).x + lift)
  const mesh = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const part = new THREE.Mesh(geometry, material); part.name = name; cab.add(part); return part
  }
  /** A lofted cab face sampled for the active detail tier. */
  const surface = (name: string, material: THREE.Material, point: (u: number, v: number) => THREE.Vector3,
    rows: number, columns: number, reverse: boolean, lowRows: number, lowColumns: number) => {
    const r = tierSegments(rows, Math.max(lowRows, Math.round(rows * 0.5)), lowRows)
    const c = tierSegments(columns, Math.max(lowColumns, Math.round(columns * 0.5)), lowColumns)
    return mesh(name, dSurface(point, r, c, reverse), material)
  }
  // The line colour wraps the side panes and lamps and reaches down the nose.
  // Adjacent rings share boundaries, keeping the paint against the skin.
  const face = (name: string, material: THREE.Material, contour: (u: number, angle: number) => THREE.Vector2, lowRows: number, lowColumns = 60) => {
    const point = (u: number, v: number) => {
      const { x, y } = contour(u, v * Math.PI * 2)
      return planPoint(x, y, paintLift)
    }
    const r = tierSegments(48, Math.max(lowRows, Math.round(lowRows * 2.5)), lowRows)
    const c = tierSegments(128, Math.max(lowColumns, 72), lowColumns)
    mesh(name, dSurface(point, r, c, true), material)
  }
  face('d-cab-gold-trim', mats.trainTrim, (u, angle) => dCabPaintAt(angle, -D_CAB_TRIM_WIDTH * u), 2, 60)
  face('d-cab-livery', livery, (u, angle) => dCabPaintAt(angle, D_CAB_MASK_INSET * (1 - u)), 6, 60)
  const paintCentre = dCabPaintAt(0, 0).add(dCabPaintAt(Math.PI, 0)).multiplyScalar(.5)
  face('d-cab-mask', mats.trainDark, (u, angle) => dCabPaintAt(angle, D_CAB_MASK_INSET).lerp(paintCentre, 1 - u), 6, 60)
  // Continue the passenger-window band as solid paint over the cab side,
  // and sweep the low car stripes down toward the skirt.
  const sidePoint = (distance: number, z: number, side: number, paintLift = 0.008) => {
    let low = 0, high = 1.805
    for (let i = 0; i < 24; i++) {
      const q = (low + high) / 2
      if (cabSurface(q, distance, length).z > z) low = q
      else high = q
    }
    // Keep paint height and longitudinal position exact at the join. A normal
    // offset would lift/drop the band edges and shift them along the cab.
    const point = cabSurface(side * (low + high) / 2, distance, length)
    point.y += side * paintLift
    point.z = z
    return point
  }
  for (const side of [-1, 1]) {
    surface('d-cab-side-black-taper', mats.trainDark, (u, v) => {
      const distance = THREE.MathUtils.lerp(length, 2.65, u)
      const fall = THREE.MathUtils.smoothstep(u, 0, 1)
      const middle = THREE.MathUtils.lerp(2.075, 2.08, fall)
      const halfHeight = 0.555 * Math.pow(1 - fall, 0.75)
      return sidePoint(distance, middle + (v * 2 - 1) * halfHeight, side)
    }, 48, 24, side < 0, 12, 6)
    const stripe = (name: string, material: THREE.Material, low: number, high: number) => {
      surface(name, material, (u, v) => {
        const distance = THREE.MathUtils.lerp(length, 2.55, u)
        const fall = THREE.MathUtils.smoothstep(u, 0, 1)
        const bottom = THREE.MathUtils.lerp(low, 0.55, fall)
        const top = bottom + (high - low) * (1 - fall)
        return sidePoint(distance, THREE.MathUtils.lerp(bottom, top, v), side)
      }, 48, 8, side < 0, 12, 2)
    }
    stripe('d-cab-side-livery-sweep', livery, 1.05, 1.16)
    stripe('d-cab-side-gold-sweep', mats.trainTrim, 1.01, 1.045)
    // Nanjing's emblem sits on the black taper ahead of the single doorway.
    const markRows = tierSegments(2, 1, 1), markCols = tierSegments(2, 1, 1)
    const sideMark = mesh('d-nanjing-side-mark', dSurface((u, v) =>
      sidePoint(4.15 + (u - .5) * .38, 2.08 + (v - .5) * .43, side, .016), markRows, markCols, side > 0), mats.nanjingTrainMark)
    const uv = sideMark.geometry.getAttribute('uv')
    for (let i = 0; i <= markRows; i++) for (let j = 0; j <= markCols; j++) uv.setXY(i * (markCols + 1) + j, i / markRows, j / markCols)
  }
  const windshield = (u: number, v: number, extra: number): THREE.Vector2 => {
    const across = v * 2 - 1
    const halfWidth = 0.414 + 0.232 * Math.sin(u * Math.PI / 2) - 0.045 * THREE.MathUtils.smoothstep(u, 0.85, 1)
    return new THREE.Vector2(across * (halfWidth + extra),
      2.075 - extra + (.755 + 2 * extra) * u + .165 * across ** 4 * (1 - u) ** 3 - .060 * across ** 8 * u ** 4)
  }
  const shield = (name: string, material: THREE.Material, extra: number, lift: number, lowRows = 16, lowCols = 18) => {
    const point = (u: number, v: number) => {
      const target = windshield(u, v, extra)
      return frontPoint(target.x, target.y, lift)
    }
    const r = tierSegments(32, Math.max(lowRows, 16), lowRows)
    const c = tierSegments(36, Math.max(lowCols, 20), lowCols)
    mesh(name, dSurface(point, r, c), material)
  }
  shield('d-windscreen-seal', mats.rubber, 0.032, 0.014, 6, 10)
  shield('d-cab-windscreen', mats.glass, 0, 0.023)
  buildTrainWiper(cab, mats, (y, z, lift) => frontPoint(y, z, 0.025 + lift),
    0.08, 1.948, 0.37, 2.430, 0.43, 2.775, 2.195)
  const quarterWindows = buildDTrainCabFace(cab, mats, planPoint, frontPoint, head, mats.glass)
  trainMarkAtlasUV(surface('d-metro-mark', mats.trainMark, (u, v) =>
    frontPoint((v - .5) * .20, 1.756 + u * .142, .020), 8, 12, false, 4, 6))
  const lamps = new THREE.Box3()
  for (const part of cab.children) if (part.name === 'd-cab-lamp-housing') {
    const geometry = (part as THREE.Mesh).geometry; geometry.computeBoundingBox(); lamps.union(geometry.boundingBox!)
  }
  const centreZ = lamps.getCenter(new THREE.Vector3()).z
  trainMarkAtlasUV(surface('d-beijing-cab-mark', mats.trainMark, (u, v) =>
    frontPoint((v - .5) * .30, centreZ + (u - .5) * .195, .020), 4, 8, false, 2, 4), true)
  // Follow the middle of the livery ring, with a margin from both paint edges.
  trainMarkAtlasUV(surface('d-chengdu-cab-mark', mats.trainMark, (u, v) => {
    const { x, y } = dCabPaintAt((v - .5) * .32, D_CAB_MASK_INSET * (.25 + .5 * u))
    return planPoint(x, y, .018)
  }, 4, 8, false, 2, 4), 'chengdu')
  if (chongqing) surface('d-chongqing-cab-mark', chongqing, (u, v) => {
    const { x, y } = dCabPaintAt((v - .5) * .62, D_CAB_MASK_INSET * (.32 + .36 * u))
    return planPoint(x, y, .020)
  }, 4, 12, false, 2, 4)
  const perimeter: THREE.Vector2[] = []
  for (let i = 0; i < 12; i++) perimeter.push(windshield(0, i / 12, -.019))
  for (let i = 0; i < 12; i++) perimeter.push(windshield(i / 12, 1, -.019))
  for (let i = 0; i < 12; i++) perimeter.push(windshield(1, 1 - i / 12, -.019))
  for (let i = 0; i < 12; i++) perimeter.push(windshield(1 - i / 12, 0, -.019))
  const lowQuarterWindows: THREE.Vector2[][] = []
  const perSide = quarterWindows.length / 2
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < perSide; i += 4) {
      const first = quarterWindows[side * perSide + i]
      const last = quarterWindows[side * perSide + Math.min(perSide - 1, i + 3)]
      lowQuarterWindows.push([first[0], last[1], last[2], first[3]])
    }
  }
  for (const part of cab.children as THREE.Mesh[]) {
    if (['d-cab-shell', 'd-cab-mask', 'd-windscreen-seal'].includes(part.name)) cutCabApertures(part, [perimeter])
    if (['d-cab-shell', 'd-cab-livery', 'd-cab-quarter-window-seal'].includes(part.name))
      cutCabApertures(part, quarterWindows, 1, 1.55, 'plan', lowQuarterWindows)
  }
  buildDriverCab(cab, mats, refit, stock, 0, 1,
    dSurface(activeShellPoint, tierSegments(24, 14, 10), tierSegments(64, 36, 24), true),
    [perimeter],
    undefined, { contours: quarterWindows, lowContours: lowQuarterWindows, above: 1.55 })
}
