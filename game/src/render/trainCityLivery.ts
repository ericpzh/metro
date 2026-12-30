import { bindSections, trainSection } from './trainSection.ts'
import * as THREE from 'three'
import type { CityStyle } from '../sim/cityStyles.ts'
import { STOCK, type StockClass } from '../sim/stock.ts'
import type { ModelMaterials } from './models/PieceBuilder.ts'
import { bindCityFront } from './trainCityFront.ts'
import profiles from '../../../unity/Assets/StationDesigner/Resources/TrainCityLiveries.json' with { type: 'json' }
import detailSlots from '../../../unity/Assets/StationDesigner/Resources/TrainDetailSlots.json' with { type: 'json' }

// Exact exterior-photo matches only. Heights are metres above the car origin.
// The original lineLivery, moving leaves, glazing and insignia retain their own slots.
type Detail = 'seat' | 'expressSeat' | 'grip' | 'strap' | 'floor' | 'aisle' | 'frame' | 'lamp'
type Slot = 'body' | 'door' | 'mask' | Detail
type Band = [number, number, string] | [number, number, string, 'doors']
interface Profile extends Partial<Record<Detail, string>> {
  body: string
  door: string
  mask?: string
  frontAccent?: string
  frontPanel?: string
  hideSideLivery?: boolean
  bands: Band[]
  noseCurve?: [number, number, number] // [startDistFromNose, endDistFromNose, dropMetres]
  cabStyle?: 'gzA'
  divider?: number // Type B windscreen post offset from centre, in metres
}

// Blender merges by slot for the game. Studio keeps the original names
// (GLTFLoader strips the dot from Blender's numeric duplicate suffix).
function detailSlot(name: string): Detail | 'front' | undefined {
  if (name.startsWith('static_front_')) return 'front'
  const key = name.replace(/[.\d]+$/, '')
  return (key.startsWith('static_city_') ? key.slice(12) :
    detailSlots[key as keyof typeof detailSlots]) as Detail | 'front' | undefined
}

export function trainCityLivery(city: CityStyle, stock: StockClass): Profile | undefined {
  return (profiles[city] as Partial<Record<StockClass, Profile>> | undefined)?.[stock]
}

const WIDTH = 512, ROWS = 16, CURVE_WIDTH = 1024, CURVE_ROWS = 1024
const CAB_SPAN = 2.0, OUTER_BASE = 0.125, OUTER_SPAN = 0.355
const projected = new WeakSet<THREE.BufferGeometry>()

// Both edges of this texture carry the same paint. Fade to plain body colour
// inboard, keeping the cab front, ceiling and display housings clear. Using
// car-local metres keeps bands level around curves and on reversed cars, while
// encoding distance from the cab nose into the outer-band V range lets a city
// profile sweep its lower waist stripe smoothly down across the cab flank.
function projectBody(mesh: THREE.Mesh, inverse: THREE.Matrix4, halfWidth: number, yUp: boolean, noses: readonly number[], isCabFront: boolean) {
  const geometry = mesh.geometry
  if (projected.has(geometry)) return
  const local = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
  const p = new THREE.Vector3(), posAttr = geometry.getAttribute('position')
  const baseCount = posAttr.count

  // Compute car-local (x, side, height) for every vertex once.
  const xs = new Float32Array(baseCount)
  const sides = new Float32Array(baseCount)
  const heights = new Float32Array(baseCount)
  let hasRoofCrown = false
  for (let i = 0; i < baseCount; i++) {
    p.fromBufferAttribute(posAttr, i).applyMatrix4(local)
    xs[i] = p.x
    sides[i] = yUp ? p.z : p.y
    heights[i] = yUp ? p.y : p.z
    if (heights[i] >= 3.149) hasRoofCrown = true
  }

  // Separate flat roof-crown triangles (all 3 vertices at Z >= 3.149) and roof-mounted
  // equipment triangles rising above the crown (max Z > 3.152 on non-cab-front meshes,
  // e.g. train-roof-ac-housing whose skirt is buried to Z = 3.13) from adjacent curved
  // shoulder triangles so roof-wrap UVs never interpolate across shoulders or leak onto AC shells
  // (including single roof/mid modules with no cab noses).
  const roofVert = new Uint8Array(baseCount)
  let finalCount = baseCount
  let dupMap: Map<number, number> | undefined
  if (hasRoofCrown) {
    const idx = geometry.getIndex()
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(baseCount / 3)
    const usedByRoof = new Uint8Array(baseCount)
    const usedBySide = new Uint8Array(baseCount)
    const isRoofTri = new Uint8Array(triCount)
    let anyRoofTri = false
    for (let t = 0; t < triCount; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3
      const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      const isCrown = heights[a] >= 3.149 && heights[b] >= 3.149 && heights[c] >= 3.149
      const aboveCrown = !isCabFront && (heights[a] > 3.152 || heights[b] > 3.152 || heights[c] > 3.152)
      if (isCrown || aboveCrown) {
        isRoofTri[t] = 1
        usedByRoof[a] = usedByRoof[b] = usedByRoof[c] = 1
        anyRoofTri = true
      } else {
        usedBySide[a] = usedBySide[b] = usedBySide[c] = 1
      }
    }
    if (anyRoofTri) {
      if (idx) {
        dupMap = new Map()
        for (let i = 0; i < baseCount; i++) {
          if (usedByRoof[i] && usedBySide[i]) dupMap.set(i, finalCount++)
          else if (usedByRoof[i]) roofVert[i] = 1
        }
        if (dupMap.size > 0) {
          // Clone shared seam vertices across all geometry attributes (typically 4–6 verts).
          for (const [name, attr] of Object.entries(geometry.attributes)) {
            if (!(attr instanceof THREE.BufferAttribute)) continue
            const itemSize = attr.itemSize
            const Ctor = attr.array.constructor as new (len: number) => THREE.TypedArray
            const next = new Ctor(finalCount * itemSize)
            next.set(attr.array)
            for (const [src, dst] of dupMap) {
              for (let k = 0; k < itemSize; k++) next[dst * itemSize + k] = attr.array[src * itemSize + k]
            }
            geometry.setAttribute(name, new THREE.BufferAttribute(next, itemSize, attr.normalized))
          }
          const idxArr = finalCount > 65535 && idx.array instanceof Uint16Array
            ? new Uint32Array(idx.array)
            : idx.array.slice()
          for (let t = 0; t < triCount; t++) {
            if (!isRoofTri[t]) continue
            for (let k = 0; k < 3; k++) {
              const vi = idxArr[t * 3 + k]
              const mapped = dupMap.get(vi)
              if (mapped !== undefined) idxArr[t * 3 + k] = mapped
            }
          }
          geometry.setIndex(new THREE.BufferAttribute(idxArr, 1))
        }
      } else {
        for (let i = 0; i < baseCount; i++) if (usedByRoof[i]) roofVert[i] = 1
      }
    }
  }

  const uv = new THREE.BufferAttribute(new Float32Array(finalCount * 2), 2)
  const roofHalf = Math.max(0.4, halfWidth - 0.42)
  const writeUv = (dst: number, src: number, isRoof: boolean) => {
    const x = xs[src], side = sides[src], height = heights[src]
    let dist = Infinity
    for (let n = 0; n < noses.length; n++) dist = Math.min(dist, Math.abs(x - noses[n]))
    const t = THREE.MathUtils.clamp(1 - dist / CAB_SPAN, 0, 1)
    if (isRoof) {
      if (isCabFront) {
        const vRoof = 0.5 + THREE.MathUtils.clamp(side / roofHalf, -1, 1) * 0.43
        uv.setXY(dst, 0.986 - 0.18 * t, vRoof)
      } else {
        uv.setXY(dst, 0.995, 0.5)
      }
      return
    }
    const sillT = height < 0.91 ? (0.91 - Math.max(height, 0.49)) / 0.42 : 0
    const roofT = height > 2.73 ? Math.min((height - 2.73) / 0.415, 1) : 0
    const effHalf = halfWidth - 0.34 * sillT * sillT - 0.34 * roofT * roofT
    const outer = THREE.MathUtils.clamp((Math.abs(side) - effHalf + 0.14) / 0.04, 0, 1)
    const v = 0.5 + Math.sign(side) * outer * (OUTER_BASE + OUTER_SPAN * (1 - t))
    uv.setXY(dst, Math.min(height, 3.152) / 4, v)
  }
  for (let i = 0; i < baseCount; i++) writeUv(i, i, roofVert[i] === 1)
  if (dupMap) for (const [src, dst] of dupMap) writeUv(dst, src, true)
  geometry.setAttribute('uv', uv)
  projected.add(geometry)
}

function noseDropAndSlope(dist: number, curve: readonly [number, number, number]): [number, number] {
  const [startDist, endDist, maxDrop] = curve
  if (dist >= startDist) return [0, 0]
  const span = Math.max(1e-4, startDist - endDist)
  const s = (startDist - dist) / span
  if (s <= 1) {
    const drop = maxDrop * Math.pow(s, 1.6)
    const slope = (1.6 * maxDrop / span) * Math.pow(s, 0.6)
    return [drop, slope]
  }
  const slope = 1.6 * maxDrop / span
  return [maxDrop * (1 + 1.6 * (s - 1)), slope]
}

const STOCK_SIDE_BAND: Band = [0.88, 1.22, 'line']

// Smooth cubic Bezier sampling for Guangzhou Type A's sweeping front-strip wrap:
// matches cab-livery-paint's exact aft edge (dist=0.5585..0.5826, Z=1.6697..1.8035, gentle upward tangent),
// sweeps across the driver cab door and up the rear slanted edge of the dark cab head
// all the way to the roof shoulder (dist=1.72, Z=3.16).
const GZA_WRAP_POINTS: readonly [number, number][] = (() => {
  const pts: [number, number][] = []
  const p0 = [0.48, 1.724], p1 = [1.02, 1.762], p2 = [1.38, 2.36], p3 = [1.72, 3.16]
  const n = 28
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t
    const d = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0]
    const z = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
    pts.push([d, z])
  }
  return pts
})()

function gzaWrapDistAtZ(z: number): number {
  const pts = GZA_WRAP_POINTS
  if (z <= pts[0][1]) return pts[0][0]
  if (z >= pts[pts.length - 1][1]) return pts[pts.length - 1][0]
  for (let i = 0; i < pts.length - 1; i++) {
    const [d0, z0] = pts[i], [d1, z1] = pts[i + 1]
    if (z >= z0 && z <= z1) {
      const f = (z - z0) / Math.max(1e-5, z1 - z0)
      return d0 + (d1 - d0) * f
    }
  }
  return pts[pts.length - 1][0]
}

function gzaWrapZAtDist(d: number): number {
  const pts = GZA_WRAP_POINTS
  if (d <= pts[0][0]) return pts[0][1]
  if (d >= pts[pts.length - 1][0]) return pts[pts.length - 1][1]
  for (let i = 0; i < pts.length - 1; i++) {
    const [d0, z0] = pts[i], [d1, z1] = pts[i + 1]
    if (d >= d0 && d <= d1) {
      const f = (d - d0) / Math.max(1e-5, d1 - d0)
      return z0 + (z1 - z0) * f
    }
  }
  return pts[pts.length - 1][1]
}

function distToPolyline(d: number, z: number, pts: readonly [number, number][]): number {
  let bestSq = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]
    const dx = x1 - x0, dy = y1 - y0
    const lenSq = dx * dx + dy * dy
    const proj = lenSq > 0 ? THREE.MathUtils.clamp(((d - x0) * dx + (z - y0) * dy) / lenSq, 0, 1) : 0
    const px = x0 + proj * dx - d
    const py = y0 + proj * dy - z
    const sq = px * px + py * py
    if (sq < bestSq) bestSq = sq
  }
  return Math.sqrt(bestSq)
}

function effectiveBands(profile: Profile | undefined, stock: StockClass, forDoors: boolean): Band[] {
  const list: Band[] = []
  // Replace the door-broken physical side lineLivery mesh on all A/B/C trains (both
  // city-profiled and stock fallback) with a continuous painted band covering body & doors
  // unless the profile explicitly hides it.
  if (!profile?.hideSideLivery && stock !== 'D' && stock !== 'L') list.push(STOCK_SIDE_BAND)
  if (!profile) return list
  for (const band of profile.bands) {
    // Every strip below the window band (end <= 1.60) or explicitly tagged 'doors' covers doors;
    // dark window bands (~1.57..2.65) and above-door headers (>= 2.63) stay body-only.
    if (!forDoors || band[3] === 'doors' || band[1] <= 1.60) list.push(band)
  }
  return list
}

function paintBands(
  map: THREE.DataTexture,
  baseHex: string,
  bands: readonly Band[],
  line: string,
  noseCurve?: readonly [number, number, number],
  cabStyle?: 'gzA',
  maskHex?: string,
  forDoors = false,
) {
  const pixels = map.image.data as Uint8Array
  const width = map.image.width
  const rows = map.image.height
  const hiRes = Boolean(noseCurve || cabStyle)
  const baseRgb = Number.parseInt(baseHex.slice(1), 16)
  const br = baseRgb >> 16, bg = (baseRgb >> 8) & 255, bb = baseRgb & 255
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = br
    pixels[i + 1] = bg
    pixels[i + 2] = bb
    pixels[i + 3] = 255
  }
  const parsed = bands.map(([start, end, paint]) => {
    const rgb = Number.parseInt((paint === 'line' ? line : paint).slice(1), 16)
    return [start, end, rgb >> 16, (rgb >> 8) & 255, rgb & 255] as const
  })
  const lineRgb = Number.parseInt(line.slice(1), 16)
  const lr = lineRgb >> 16, lg = (lineRgb >> 8) & 255, lb = lineRgb & 255
  const maskRgb = Number.parseInt((maskHex ?? '#30353e').slice(1), 16)
  const mr = maskRgb >> 16, mg = (maskRgb >> 8) & 255, mb = maskRgb & 255

  const blend = (idx: number, r: number, g: number, b: number, cov: number) => {
    if (cov <= 0) return
    if (cov >= 0.999) {
      pixels[idx] = r; pixels[idx + 1] = g; pixels[idx + 2] = b
    } else {
      pixels[idx] = Math.round(pixels[idx] * (1 - cov) + r * cov)
      pixels[idx + 1] = Math.round(pixels[idx + 1] * (1 - cov) + g * cov)
      pixels[idx + 2] = Math.round(pixels[idx + 2] * (1 - cov) + b * cov)
    }
  }

  const dzPerPx = 4 / width
  const dxPerRow = CAB_SPAN / (OUTER_SPAN * rows)
  const pxDiag = 0.5 * Math.hypot(dzPerPx, dxPerRow)

  for (let y = 0; y < rows; y++) {
    const v = (y + 0.5) / rows
    const dv = Math.abs(v - 0.5)
    if (hiRes ? dv < 0.09 : y >= 6 && y < rows - 6) continue
    const t = hiRes ? THREE.MathUtils.clamp(1 - (dv - OUTER_BASE) / OUTER_SPAN, 0, 1) : 0
    const dist = CAB_SPAN * (1 - t)
    const [drop, slope] = noseCurve ? noseDropAndSlope(dist, noseCurve) : [0, 0]
    const rowOff = y * width

    if (cabStyle === 'gzA') {
      // 1. Horizontal window band (and any non-lower bands), clipped above the front
      // nose wrap curve on the cheek (dist < 1.15) so no dark sliver pokes below the yellow strip.
      const wrapMinZ = dist < 1.15 ? gzaWrapZAtDist(dist) : 0
      for (const [start, end, r, g, b] of parsed) {
        if (end < 1.55) continue
        const effStart = Math.max(start, wrapMinZ)
        const x0 = Math.max(0, Math.floor((effStart - dzPerPx) * width / 4))
        const x1 = Math.min(width - 1, Math.ceil((end + dzPerPx) * width / 4))
        for (let x = x0; x <= x1; x++) {
          const z = (x + 0.5) * dzPerPx
          const cov = Math.min(
            THREE.MathUtils.clamp((z - effStart) / dzPerPx + 0.5, 0, 1),
            THREE.MathUtils.clamp((end - z) / dzPerPx + 0.5, 0, 1),
          )
          blend((rowOff + x) * 4, r, g, b, cov)
        }
      }

      // 2. Two parallel waist strips with crisp C1 ~56° downward bend right before the cab door,
      // exact 0 drop on the passenger car (dist >= bendDist), and constant perpendicular width & gap.
      const bendDist = 1.90, bendSlope = 1.50, cornerLen = 0.14
      const u = bendDist - dist
      let gzaDrop = 0, gzaSl = 0
      if (u > 0) {
        if (u < cornerLen) {
          gzaDrop = 0.5 * bendSlope * u * u / cornerLen
          gzaSl = bendSlope * u / cornerLen
        } else {
          gzaDrop = bendSlope * (u - 0.5 * cornerLen)
          gzaSl = bendSlope
        }
      }
      const sec = Math.hypot(1, gzaSl)
      const zMid = 1.23 - gzaDrop
      const aaPerp = 0.5 * Math.hypot(dzPerPx, gzaSl * dxPerRow) / sec
      for (const [start, end, r, g, b] of parsed) {
        if (end >= 1.55) continue
        const pLo = start - 1.23, pHi = end - 1.23
        const zLo = zMid + pLo * sec, zHi = zMid + pHi * sec
        if (zHi + dzPerPx <= 0.505) continue
        const x0 = Math.max(0, Math.floor((Math.max(zLo, 0.505) - 2 * dzPerPx) * width / 4))
        const x1 = Math.min(width - 1, Math.ceil((zHi + 2 * dzPerPx) * width / 4))
        for (let x = x0; x <= x1; x++) {
          const z = (x + 0.5) * dzPerPx
          const perp = (z - zMid) / sec
          const c0 = THREE.MathUtils.clamp((perp - pLo) / (2 * aaPerp) + 0.5, 0, 1)
          const c1 = THREE.MathUtils.clamp((pHi - perp) / (2 * aaPerp) + 0.5, 0, 1)
          const cMin = THREE.MathUtils.clamp((z - 0.505) / dzPerPx + 0.5, 0, 1)
          blend((rowOff + x) * 4, r, g, b, Math.min(c0, c1, cMin))
        }
      }

      // 3. Dark upper cab head fill bridging the triangular side gap above the cab door up to Z=3.152.
      if (!forDoors && dist >= 0.48 && dist <= 1.78) {
        const x0 = Math.max(0, Math.floor(2.61 * width / 4))
        const x1 = Math.min(width - 1, Math.floor(3.152 * width / 4))
        for (let x = x0; x <= x1; x++) {
          const z = (x + 0.5) * dzPerPx
          const dEdge = gzaWrapDistAtZ(z)
          const cBack = THREE.MathUtils.clamp((dEdge - dist) / (2 * pxDiag) + 0.5, 0, 1)
          const cBot = THREE.MathUtils.clamp((z - 2.625) / dzPerPx + 0.5, 0, 1)
          blend((rowOff + x) * 4, mr, mg, mb, Math.min(cBack, cBot))
        }
      }

      // 4. Front nose strip continuation sweeping flush out of cab-livery-paint (halfW=0.0634 -> 0.058),
      // across the driver cab door & up the rear slanted edge of the dark cab head to Z=3.152.
      // Clip cleanly at cab-livery-paint's slanted aft seam (d_seam = 0.258 + 0.18 * z, Z >= 1.6697)
      // so the painted texture never bleeds onto the white cab-shell nose underneath cab-livery-paint.
      if (dist >= 0.54 && dist <= 1.86) {
        const x0 = Math.max(0, Math.floor(1.66 * width / 4))
        const x1 = Math.min(width - 1, Math.floor(3.152 * width / 4))
        for (let x = x0; x <= x1; x++) {
          const z = (x + 0.5) * dzPerPx
          if (z < 1.6697 && dist < 0.5585) continue
          if (dist < 0.2580 + 0.1800 * z - 0.006) continue
          const halfW = THREE.MathUtils.lerp(0.0634, 0.058, THREE.MathUtils.clamp((z - 1.74) / 1.40, 0, 1))
          const dCurve = distToPolyline(dist, z, GZA_WRAP_POINTS)
          const cLine = THREE.MathUtils.clamp((halfW - dCurve) / (2 * pxDiag) + 0.5, 0, 1)
          blend((rowOff + x) * 4, lr, lg, lb, cLine)
        }
      }
      continue
    }

    for (const [start, end, r, g, b] of parsed) {
      const curved = Boolean(noseCurve && end < 1.55)
      const shift = curved ? drop : 0
      if (noseCurve) {
        // Analytic 2D edge anti-aliasing over the (dzPerPx, dxPerRow) texel footprint.
        const edgeHalf = 0.5 * Math.hypot(dzPerPx, curved ? slope * dxPerRow : 0)
        const lo = start - shift
        const hi = end - shift
        // Stop curved lower bands cleanly at the bottom edge of the side skirt (Z = 0.505)
        // so they never spill onto the flat Z = 0.49 under-cab belly plate.
        const minZ = curved ? 0.505 : 0
        if (hi + edgeHalf <= minZ) continue
        const x0 = Math.max(0, Math.floor((Math.max(lo, minZ) - edgeHalf) * width / 4))
        const x1 = Math.min(width - 1, Math.ceil((hi + edgeHalf) * width / 4))
        const inv = 0.5 / edgeHalf
        for (let x = x0; x <= x1; x++) {
          const z = (x + 0.5) * dzPerPx
          const c0 = THREE.MathUtils.clamp((z - lo) * inv + 0.5, 0, 1)
          const c1 = THREE.MathUtils.clamp((hi - z) * inv + 0.5, 0, 1)
          const cMin = curved ? THREE.MathUtils.clamp((z - minZ) / dzPerPx + 0.5, 0, 1) : 1
          blend((rowOff + x) * 4, r, g, b, Math.min(c0, c1, cMin))
        }
      } else {
        const x0 = Math.max(0, Math.round(start * width / 4))
        const x1 = Math.min(width, Math.round(end * width / 4))
        for (let x = x0; x < x1; x++) {
          const i = (rowOff + x) * 4
          pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b
        }
      }
    }
  }
  if (cabStyle === 'gzA' && !forDoors) {
    // 5. Wrap the dark cab head & yellow/line arch cleanly over the flat cab roof crown
    // using [0.806..0.986] (strictly separated from side U <= 0.788 because flat roof
    // triangles have unshared seam vertices).
    const uRear = 0.986, uSpan = 0.18
    const xStart = Math.ceil(0.800 * width)
    const xEnd = Math.min(width - 1, Math.ceil(0.990 * width))
    const archHalfW = 0.058
    const dxRoofPx = CAB_SPAN / (uSpan * width)
    for (let y = 0; y < rows; y++) {
      const v = (y + 0.5) / rows
      const ny = THREE.MathUtils.clamp((v - 0.5) / 0.43, -1, 1)
      const dArch = 1.72 + 0.18 * (1 - ny * ny)
      const rowOff = y * width
      for (let x = xStart; x <= xEnd; x++) {
        const u = (x + 0.5) / width
        const tRoof = (uRear - u) / uSpan
        const dRoof = CAB_SPAN * (1 - tRoof)
        const cFill = THREE.MathUtils.clamp((dArch - dRoof) / (2 * dxRoofPx) + 0.5, 0, 1)
        blend((rowOff + x) * 4, mr, mg, mb, cFill)
        const cArch = THREE.MathUtils.clamp((archHalfW - Math.abs(dRoof - dArch)) / (2 * dxRoofPx) + 0.5, 0, 1)
        blend((rowOff + x) * 4, lr, lg, lb, cArch)
      }
    }
  }
  map.needsUpdate = true
}

function applyBandMap(
  mat: THREE.MeshStandardMaterial,
  baseHex: string | undefined,
  bands: readonly Band[],
  line: string,
  noseCurve: readonly [number, number, number] | undefined,
  cabStyle: 'gzA' | undefined,
  maskHex: string | undefined,
  forDoors: boolean,
  originalColor: THREE.Color,
) {
  if (!baseHex || (!bands.length && !cabStyle)) {
    mat.color.set(baseHex ?? originalColor)
    if (!mat.map) return
    mat.map.dispose()
    mat.map = null
    mat.needsUpdate = true
    return
  }
  const hiRes = Boolean(noseCurve || cabStyle)
  const width = hiRes ? CURVE_WIDTH : WIDTH
  const rows = hiRes ? CURVE_ROWS : ROWS
  const img = mat.map?.image as { width?: number; height?: number } | undefined
  if (mat.map && (img?.width !== width || img?.height !== rows)) {
    mat.map.dispose()
    mat.map = null
  }
  if (!mat.map) {
    mat.map = new THREE.DataTexture(new Uint8Array(width * rows * 4), width, rows)
    mat.map.colorSpace = THREE.SRGBColorSpace
    mat.map.magFilter = THREE.LinearFilter
    mat.map.minFilter = THREE.LinearMipmapLinearFilter
    mat.map.anisotropy = hiRes ? 8 : 1
    mat.map.generateMipmaps = true
    mat.needsUpdate = true
  }
  mat.color.setHex(0xffffff)
  paintBands(mat.map as THREE.DataTexture, baseHex, bands, line, noseCurve, cabStyle, maskHex, forDoors)
}

/** Bind once before batching. Studio GLBs are Y-up, game consists are Z-up.
 * Only material instances are per consist. The UV projection is city-independent. */
export function bindTrainCityPaint(root: THREE.Group, stock: StockClass, kit?: ModelMaterials) {
  const materials = new Map<Slot, { mat: THREE.MeshStandardMaterial; original: THREE.MeshStandardMaterial }>()
  const originals: THREE.Mesh[] = []
  const toProject: THREE.Mesh[] = []
  const sideLivery: THREE.Mesh[] = []
  const doors = new Set<THREE.Object3D>(root.userData.doors)
  const liveryMat = root.userData.liveryMaterial as THREE.Material | undefined
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  const visit = (node: THREE.Object3D, leaf: boolean) => {
    leaf ||= doors.has(node) || /Door\d+$/.test(node.name) || node.userData.crewPanel || node.name.startsWith('metro-crew-door')
    if ((node as THREE.Mesh).isMesh) {
      const mesh = node as THREE.Mesh
      const role = detailSlot(node.name)
      if (stock !== 'D' && (role === 'front' || role === 'frame' || role === 'lamp')) {
        originals.push(mesh)
        mesh.userData.cabFront = true
      }
      const detail = role === 'front' ? undefined : role
      const bind = (mat: THREE.Material) => {
        if (role !== 'front' && ((liveryMat && mat === liveryMat) || mat.name === 'lineLivery')) {
          if (!sideLivery.includes(mesh)) {
            sideLivery.push(mesh)
            mesh.userData.sideLivery = true
          }
          return mat
        }
        const body = mat === kit?.trainBody || mat.name === 'trainBody'
        const mask = mat === kit?.bCabGraphite || mat.name === 'bCabGraphite'
        if (!detail && !body && !mask) return mat
        const slot = detail ?? (mask ? 'mask' : leaf ? 'door' : 'body')
        if (slot === 'body' || slot === 'door') toProject.push(mesh)
        const cached = materials.get(slot)
        if (cached) return cached.mat
        const original = mat as THREE.MeshStandardMaterial
        const instance = original.clone()
        if (slot === 'body' || slot === 'door') instance.userData.trainCityPaint = true
        if (detail && original.map) {
          // Game templates own their baked textures. Studio unloads the
          // individual GLB, including maps hidden by a painted floor.
          if (kit) instance.userData.sharedMap = true
          else instance.addEventListener('dispose', () => {
            if (!instance.map) original.map?.dispose()
          })
        }
        materials.set(slot, { mat: instance, original })
        root.userData.ownedMats?.push(instance)
        return instance
      }
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(bind) : bind(mesh.material)
    }
    for (const child of node.children) visit(child, leaf)
  }
  visit(root, false)
  const noses: number[] = []
  for (const mesh of originals) {
    if (mesh.name !== 'cab-shell' && mesh.name !== 'static_front_trainBody') continue
    const local = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const bounds = mesh.geometry.boundingBox!.clone().applyMatrix4(local)
    const sign = Math.sign(bounds.max.x + bounds.min.x)
    const depth = 2
    noses.push(sign > 0 ? bounds.min.x + depth : bounds.max.x - depth)
  }
  for (const mesh of toProject) {
    const isCabFront = mesh.name === 'cab-shell' || mesh.name === 'static_front_trainBody'
    projectBody(mesh, inverse, STOCK[stock].width / 2, !kit, noses, isCabFront)
  }
  const reshape = stock==='A' || stock==='L' ? bindSections(root,inverse,!kit) : undefined
  const front = bindCityFront(root,stock,originals,inverse,kit)

  let lastCity: CityStyle | undefined, lastLine: string | undefined
  return (city: CityStyle, line: string) => {
    if (city === lastCity && line === lastLine) return
    lastCity = city
    lastLine = line
    const profile = trainCityLivery(city, stock)
    reshape?.(trainSection(city,stock))
    const hideSide = Boolean(profile?.hideSideLivery || (stock !== 'D' && stock !== 'L'))
    for (const mesh of sideLivery) mesh.visible = !hideSide
    const bodyBands = effectiveBands(profile, stock, false)
    const doorBands = effectiveBands(profile, stock, true)
    const cabStyle = profile?.cabStyle
    for (const [slot, { mat, original }] of materials) {
      if (slot === 'body') {
        const base = profile?.body ?? ('#' + original.color.getHexString())
        applyBandMap(mat, base, bodyBands, line, profile?.noseCurve, cabStyle, profile?.mask, false, original.color)
      } else if (slot === 'door') {
        const base = profile?.door ?? ('#' + original.color.getHexString())
        applyBandMap(mat, base, doorBands, line, doorBands.length ? profile?.noseCurve : undefined, cabStyle, profile?.mask, true, original.color)
      } else {
        const paint = profile?.[slot === 'aisle' ? 'floor' : slot]
        mat.color.set(paint ?? original.color)
        if (slot === 'mask') continue
        if (paint && slot === 'aisle') mat.color.multiplyScalar(.84)
        const map = paint ? null : original.map
        if (mat.map !== map) {
          mat.map = map
          mat.needsUpdate = true
        }
        // Coloured seats are moulded or upholstered. Restore the original
        // brushed-steel shader (not copied by Material.clone) on a city switch.
        const surface = paint ? THREE.Material.prototype : original
        if (mat.onBeforeCompile !== surface.onBeforeCompile) {
          mat.onBeforeCompile = surface.onBeforeCompile
          mat.customProgramCacheKey = surface.customProgramCacheKey
          mat.needsUpdate = true
        }
        mat.metalness = paint ? .03 : original.metalness
        mat.roughness = paint && slot === 'seat' ? .44 : original.roughness
      }
    }
    return front?.(city,profile)
  }
}
