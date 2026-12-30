import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tierSegments } from '../tierGeometry.ts'

export type Textile = 'cotton' | 'knit' | 'denim'
const textiles: readonly Textile[] = ['cotton', 'knit', 'denim']
const tileSize = 128
export const textileAtlasSize = [tileSize, tileSize * 4] as const
const tau = 2 * Math.PI
const crease = (distance: number, width: number) => Math.exp(-((distance / width) ** 2))

/** Neutral yarn colour and tangent-space relief, embedded as ordinary glTF textures. */
export function drawTextileAtlas(g: CanvasRenderingContext2D, normalMap: boolean): void {
  const [width, height] = textileAtlasSize
  const image = g.createImageData?.(width, height)
  if (!image) return
  const threadHeight = (fabric: Textile, x: number, y: number): number => {
    const u = x / tileSize * tau, v = y / tileSize * tau
    if (fabric === 'knit') {
      const stitch = Math.cos(17 * u + .8 * Math.sin(20 * v))
      return .63 * stitch + .37 * Math.cos(20 * v) * (.6 + .4 * stitch)
    }
    if (fabric === 'denim') return .65 * Math.cos(29 * u - 25 * v) + .35 * Math.cos(27 * u)
    const warp = Math.cos(34 * u), weft = Math.cos(36 * v)
    return .43 * (warp + weft) + .26 * warp * weft
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const fabric = textiles[Math.min(Math.floor(y / tileSize), textiles.length - 1)]!
    const i = (y * width + x) * 4
    if (normalMap) {
      const dx = threadHeight(fabric, x - 1, y) - threadHeight(fabric, x + 1, y)
      const dy = threadHeight(fabric, x, y + 1) - threadHeight(fabric, x, y - 1)
      const relief = fabric === 'knit' ? .24 : .14
      const length = Math.hypot(dx * relief, dy * relief, 1)
      image.data[i] = 127.5 + 127.5 * dx * relief / length
      image.data[i + 1] = 127.5 + 127.5 * dy * relief / length
      image.data[i + 2] = 127.5 + 127.5 / length
    } else {
      const slub = Math.sin(x * .11 + Math.cos(y * .2)) * Math.sin(y * .16 - x * .037)
      const grain = ((Math.imul(x + 177, 7151) ^ Math.imul(y + 89, 3167)) & 15) / 15 - .5
      const shade = 234 + (fabric === 'knit' ? 15 : 10) * threadHeight(fabric, x, y) + 7 * slub + 11 * grain
      image.data.fill(shade, i, i + 3)
    }
    image.data[i + 3] = 255
  }
  g.putImageData(image, 0, 0)
}

type ClothPoint = [x: number, y: number, z: number, shade: number]

function clothSurface(
  fabric: Textile, segments: [number, number, number], radii: [number, number, number],
  shape: (x: number, y: number, z: number) => ClothPoint,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(1, 1, 1, ...segments)
  const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv')
  const colors = new Float32Array(position.count * 3)
  const seams = new Map<string, number[]>()
  const fabricRow = textiles.indexOf(fabric)
  const inner = new THREE.Vector3(...radii).negate().addScalar(.5)
  const offset = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    offset.set(Math.max(Math.abs(x) - inner.x, 0) / radii[0], Math.max(Math.abs(y) - inner.y, 0) / radii[1],
      Math.max(Math.abs(z) - inner.z, 0) / radii[2]).normalize()
    const [px, py, pz, shade] = shape(
      Math.sign(x) * Math.min(Math.abs(x), inner.x + offset.x * radii[0]),
      Math.sign(y) * Math.min(Math.abs(y), inner.y + offset.y * radii[1]),
      Math.sign(z) * Math.min(Math.abs(z), inner.z + offset.z * radii[2]),
    )
    position.setXYZ(i, px, py, pz)
    colors.fill(shade, i * 3, i * 3 + 3)
    uv.setXY(i, .065 + uv.getX(i) * .87, 1 - (fabricRow + .065 + uv.getY(i) * .87) / 4)
    const key = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`.replaceAll('-0.00000', '0.00000')
    const vertices = seams.get(key)
    if (vertices) vertices.push(i)
    else seams.set(key, [i])
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const normals = geometry.getAttribute('normal'), sum = new THREE.Vector3(), sample = new THREE.Vector3()
  for (const vertices of seams.values()) {
    if (vertices.length < 2) continue
    sum.set(0, 0, 0)
    for (const i of vertices) sum.add(sample.fromBufferAttribute(normals, i))
    sum.normalize()
    for (const i of vertices) normals.setXYZ(i, sum.x, sum.y, sum.z)
  }
  geometry.computeTangents()
  return geometry
}

/** A compressed underside, rolled front fold, and oblique creases on the exposed top. */
export function foldedClothingGeometry(fabric: Textile): THREE.BufferGeometry {
  const phase = textiles.indexOf(fabric) * 1.9
  const segs: [number, number, number] = [tierSegments(6, 4, 2), tierSegments(5, 3, 2), tierSegments(4, 2, 1)]
  return clothSurface(fabric, segs, [.14, .16, .29], (x, y, z) => {
    const top = z + .5
    const front = 1 - THREE.MathUtils.smoothstep(y, -.48, -.29)
    const roll = crease(z - .07 - .08 * Math.sin(8 * x + phase), .19)
    const ripple = crease(y + .32 + x * .17, .073) - .6 * crease(y + .22 + x * .22, .11)
    const returnFold = crease(x - .24 + .06 * Math.sin(6 * y + phase), .115)
    const edgeWave = Math.sin(x * 18 + phase) * .014 + Math.sin(x * 7 - phase) * .015
    return [
      x * (1 + .04 * Math.sin(9 * y + phase) * top),
      y + (front * (edgeWave - .037 * roll) + .014 * Math.sin(7 * x + phase)) * top,
      z + top * (-.07 + .16 * ripple + .12 * returnFold + .045 * Math.sin(11 * x + 4 * y + phase)),
      1 - .12 * front * crease(z + .19, .12) - .07 * top * returnFold,
    ]
  })
}

/** Draped torso and sleeves, with a knit neckband or a tailored neckline. Local +z is up. */
export function hangingClothingGeometry(fabric: Textile): THREE.BufferGeometry {
  const knit = fabric === 'knit', jacket = fabric === 'denim'
  const torsoSegs: [number, number, number] = [tierSegments(7, 5, 3), tierSegments(2, 1, 1), tierSegments(8, 5, 3)]
  const torso = clothSurface(fabric, torsoSegs, [.12, .19, .11], (x, y, z) => {
    const t = z + .5, front = .5 - y
    const neck = crease(x, jacket ? .36 : .27)
    const hem = (jacket ? -.06 : .012) + .004 * Math.sin(13 * x + 1)
    const shoulder = .683 - .126 * x * x - (jacket ? .133 : .071) * neck
    const width = .428 + .037 * t - .017 * crease(t - .48, .25)
    const drape = .008 * Math.sin(21 * x + .75 * t) + .004 * Math.sin(35 * x - 2 * t)
    const chestFold = crease(x + .28 - .15 * t, .09) * crease(t - .73, .2)
    const lapel = crease(Math.abs(x) - .43 * (t - .4), .047) * THREE.MathUtils.smoothstep(t, .43, .7)
    const band = (1 - THREE.MathUtils.smoothstep(t, .035, .1)) * (knit ? .14 : .06)
    const neckBand = neck * THREE.MathUtils.smoothstep(t, .88, .99)
    return [
      x * width + .004 * t,
      y * (.039 + .023 * t + .026 * crease(t - .78, .31)) + drape * (1 - .67 * t) - front * (.008 * chestFold + (jacket ? .009 * lapel : 0)),
      THREE.MathUtils.lerp(hem, shoulder, t),
      1 - band - .13 * neckBand - (jacket ? .26 * front * lapel : .07 * chestFold),
    ]
  })
  const sleeves = [-1, 1].map(side => sleeveGeometry(fabric, side))
  const geometry = mergeGeometries([torso, ...sleeves])!
  for (const part of [torso, ...sleeves]) part.dispose()
  return geometry
}

/** The long sleeves hang almost plumb. The first rings turn inside the open cuff. */
function sleeveGeometry(fabric: Textile, side: number): THREE.BufferGeometry {
  const knit = fabric === 'knit', jacket = fabric === 'denim', short = fabric === 'cotton'
  const row = textiles.indexOf(fabric)
  const cuff = (jacket ? .035 : knit ? .081 : .412) + side * .008
  const shoulder = .629
  const rings = [
    [.068, .72, .43], [.008, .73, .57], [0, .94, .85], [.022, 1, .91],
    [.095, 1, knit ? .9 : .95], [.17, 1, 1], [.36, 1, 1], [.6, 1, 1], [.81, 1, 1], [.935, .82, .98], [1, .48, .94], [1.01, .04, .94],
  ] as const
  const sides = tierSegments(8, 6, 4), positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = []
  for (const [ring, [t, rim, shade]] of rings.entries()) for (let i = 0; i <= sides; i++) {
    const a = (i % sides) * tau / sides
    const s = Math.sin(a), c = Math.cos(a)
    const width = THREE.MathUtils.lerp(short ? .071 : knit ? .049 : .043, .078, t)
    const depth = THREE.MathUtils.lerp(short ? .031 : .025, .042, t)
    const center = short
      ? THREE.MathUtils.lerp(.333, .182, t)
      : THREE.MathUtils.lerp(.268, .249, t) + .007 * Math.sin(t * Math.PI) - .067 * THREE.MathUtils.smoothstep(t, .68, 1)
    const fold = .004 * Math.sin(3 * a + t * 1.8 + side) * Math.sin(t * Math.PI)
    positions.push(side * center + rim * width * s, -rim * (depth + fold) * c - .004 * (1 - t),
      THREE.MathUtils.lerp(cuff + s * side * (short ? -.035 : .01), shoulder - .013 * s * side, t))
    colors.push(shade, shade, shade)
    uvs.push(.065 + .87 * i / sides, 1 - (row + .065 + .87 * ring / (rings.length - 1)) / 4)
    if (ring > 0 && i < sides) {
      const a = (ring - 1) * (sides + 1) + i, b = a + sides + 1
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const normals = geometry.getAttribute('normal'), left = new THREE.Vector3(), right = new THREE.Vector3()
  for (let row = 0; row < rings.length; row++) {
    const seam = row * (sides + 1)
    left.fromBufferAttribute(normals, seam).add(right.fromBufferAttribute(normals, seam + sides)).normalize()
    normals.setXYZ(seam, left.x, left.y, left.z)
    normals.setXYZ(seam + sides, left.x, left.y, left.z)
  }
  geometry.computeTangents()
  return geometry
}

export function garmentHangerGeometry(hook: boolean): THREE.BufferGeometry {
  const points = hook
    ? [[0, 0, -.059], [0, 0, -.021], [.009, 0, -.006], [.008, 0, .009], [-.005, 0, .013], [-.019, 0, .009], [-.02, 0, 0]]
    : [[-.136, 0, -.112], [-.115, 0, -.095], [-.057, 0, -.069], [0, 0, -.052], [.057, 0, -.069], [.115, 0, -.095], [.136, 0, -.112]]
  const path = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
  const tubular = hook ? tierSegments(8, 5, 4) : tierSegments(10, 6, 4)
  return new THREE.TubeGeometry(path, tubular, hook ? .0025 : .006, tierSegments(4, 3, 3), false)
}
