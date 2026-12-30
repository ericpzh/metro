import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { tierSegments } from '../tierGeometry.ts'
import { stockBatch, type StockPart } from './ShopStock.ts'

export type ShoeStyle = 'sneakers' | 'loafers' | 'boots'
export type BagStyle = 'tote' | 'flap' | 'bucket' | 'saddle' | 'pouch'
type Point = [x: number, y: number, z: number]
type Ring = (angle: number) => Point
const mix = THREE.MathUtils.lerp
const arc = Math.PI * 2

/** Sections run counterclockwise from the sole or base into the lined opening. */
function loft(rings: Ring[], segments: number, shades?: number[]): THREE.BufferGeometry {
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [], colors: number[] = []
  for (let row = 0; row < rings.length; row++) for (let step = 0; step <= segments; step++) {
    const fraction = step / segments
    positions.push(...rings[row]!((step % segments) / segments * arc))
    uvs.push(fraction, row / (rings.length - 1))
    const shade = shades?.[row] ?? 1
    colors.push(shade, shade, shade)
    if (row > 0 && step < segments) {
      const a = (row - 1) * (segments + 1) + step, b = a + segments + 1
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const normals = geometry.getAttribute('normal'), first = new THREE.Vector3(), last = new THREE.Vector3()
  for (let row = 0; row < rings.length; row++) {
    const start = row * (segments + 1), end = start + segments
    first.fromBufferAttribute(normals, start).add(last.fromBufferAttribute(normals, end)).normalize()
    normals.setXYZ(start, first.x, first.y, first.z)
    normals.setXYZ(end, first.x, first.y, first.z)
  }
  return geometry
}

function tubing(points: Point[], radius: number, steps = 10): THREE.BufferGeometry {
  const segs = tierSegments(Math.max(5, Math.round(steps * 0.65)), Math.max(4, Math.round(steps * 0.45)), 3)
  const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point))), segs, radius, tierSegments(4, 3, 3), false)
  const colors = new Float32Array(geometry.getAttribute('position').count * 3).fill(1)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

function combine(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts)!
  parts.forEach(part => part.dispose())
  return geometry
}

function recolor(parts: StockPart[], tint: number | ((color: number) => number)): StockPart[] {
  return parts.map(part => ({ ...part, color: typeof tint === 'number' ? tint : tint(part.color) }))
}

const darker = (factor: number) => (color: number) => new THREE.Color(color).multiplyScalar(factor).getHex()

function footprint(style: ShoeStyle, a: number): [number, number] {
  const c = Math.cos(a), s = Math.sin(a)
  const toeWidth = style === 'boots' ? .047 : style === 'loafers' ? .042 : .044
  const toeBox = 1 + .31 * c - .15 * Math.exp(-((c + .23) ** 2) / .075)
  const softToe = style === 'loafers' ? .82 : .9
  return [toeWidth * Math.sign(s) * Math.abs(s) ** softToe * toeBox, -.114 * c]
}

function soleGeometry(style: ShoeStyle, bottom: number, top: number): THREE.BufferGeometry {
  const rocker: Ring = a => {
    const [x, y] = footprint(style, a)
    const raisedToe = .0035 * THREE.MathUtils.smoothstep(-y, .071, .115)
    const arch = style === 'loafers' ? .005 * Math.exp(-((y - .025) ** 2) / .0016) : 0
    return [x, y, raisedToe + arch]
  }
  const bevel = Math.min(.003, (top - bottom) * .28)
  const points: [number, number][] = [[.02, bottom], [.91, bottom], [1, bottom + bevel], [1, top - bevel], [.94, top], [.012, top]]
  return loft(points.map(([scale, height]) => a => {
    const [x, y, rise] = rocker(a)
    return [x * scale, y * scale, height + rise]
  }), tierSegments(12, 8, 6))
}

function shoeUpperGeometry(style: ShoeStyle, soleHeight: number): THREE.BufferGeometry {
  const boot = style === 'boots', loafer = style === 'loafers'
  const outer: Ring = a => {
    const [x, y] = footprint(style, a)
    return [x * .93, y * .974, soleHeight + .0035 * THREE.MathUtils.smoothstep(-y, .071, .115)]
  }
  const opening: Ring = a => [
    (boot ? .031 : .022) * Math.sin(a),
    (boot ? .053 : loafer ? .043 : .051) - (boot ? .037 : .044) * Math.cos(a),
    boot ? .139 - .01 * Math.cos(a) : loafer ? .048 - .004 * Math.cos(a) : .074 - .01 * Math.cos(a),
  ]
  const blend = (inset: number, rise: number, ankle: number): Ring => a => {
    const [x, y, z] = outer(a), [ox, oy, oz] = opening(a)
    const heel = THREE.MathUtils.smoothstep(y, -.035, .06)
    const vamp = THREE.MathUtils.smoothstep(y, -.11, -.006)
    const upperZ = z + (oz - z) * (boot ? mix(.24 + vamp * .2, .88, heel) : .43 + vamp * .3)
    return [mix(x, ox, inset), mix(y, oy, inset), mix(z, upperZ, rise) + ankle * (oz - upperZ)]
  }
  const lining = (scale: number, height: number): Ring => a => {
    const [x, y, z] = opening(a)
    return [scale * x, .055 + scale * (y - .055), z - height]
  }
  return loft([
    outer, blend(.045, .65, 0), blend(.23, .95, boot ? .01 : .22),
    ...(boot ? [blend(.65, .95, .18), blend(.92, 1, .63)] : [blend(.58, 1, .73)]),
    opening, lining(.82, .002), lining(.75, boot ? .063 : .028), lining(.015, boot ? .092 : .036),
  ], tierSegments(12, 8, 6), [.85, .98, 1, 1, ...(boot ? [1] : []), .8, .49, .18, .13])
}

function shoeTrim(style: ShoeStyle): THREE.BufferGeometry {
  if (style === 'sneakers') {
    const laces: THREE.BufferGeometry[] = []
    for (const [y, z] of [[-.049, .0565], [-.037, .059], [-.025, .0608], [-.013, .0624]] as const) {
      laces.push(tubing([[-.019, y, z - .001], [0, y + .002, z + .0014], [.019, y + .005, z]], .0017, 6))
    }
    return combine(laces)
  }
  if (style === 'loafers') {
    const strap = new THREE.PlaneGeometry(.054, .017, 10, 2)
    const vertices = strap.getAttribute('position')
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i), y = vertices.getY(i)
      vertices.setXYZ(i, x, y - .021 + Math.abs(x) * .09, .044 + y * .09 - .004 * (Math.abs(x) / .027) ** 2)
    }
    strap.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertices.count * 3).fill(1), 3))
    strap.computeVertexNormals()
    return strap
  }
  return combine([-1, 1].map(side => tubing([
    [side * .014, .087, .132], [side * .019, .099, .116], [side * .023, .103, .086],
    [side * .026, .096, .058], [side * .031, .083, .035],
  ], .0015, 9)))
}

export function stockShoes(g: THREE.Group, mats: ModelMaterials, style: ShoeStyle, stock: StockPart[]): void {
  if (!stock.length) return
  const sneaker = style === 'sneakers'
  const soleHeight = sneaker ? .022 : style === 'boots' ? .022 : .013
  stockBatch(g, sneaker ? mats.shelfGoodsMatte : mats.shelfGoodsLeather, `stock-${style}`, stock, shoeUpperGeometry(style, soleHeight))
  stockBatch(g, mats.shelfGoodsMatte, `stock-${style}-outsoles`, recolor(stock, sneaker ? 0x6a5140 : style === 'boots' ? 0x242324 : 0x352923),
    soleGeometry(style, 0, sneaker ? .007 : soleHeight + .002))
  if (sneaker) stockBatch(g, mats.shelfGoodsMatte, 'stock-sneakers-midsoles', recolor(stock, 0xebe1cc), soleGeometry(style, .007, soleHeight + .002))
  stockBatch(g, mats.shelfGoodsMatte, `stock-${style}-trim`, recolor(stock,
    sneaker ? 0xf1ebe0 : style === 'loafers' ? darker(.7) : darker(.65)), shoeTrim(style))
}

function bagBodyGeometry(style: BagStyle): THREE.BufferGeometry {
  const shaped = (width: number, depth: number, height: number): Ring => a => {
    const s = Math.sin(a), c = Math.cos(a)
    const roundness = style === 'bucket' ? .89 : .43
    const x = width * Math.sign(s) * Math.abs(s) ** roundness
    const y = -depth * Math.sign(c) * Math.abs(c) ** roundness
    const curvedBase = style === 'saddle' ? .14 * Math.abs(s) ** 2 * (1 - height) : 0
    const drape = style === 'bucket' ? .016 * Math.sin(7 * a + .4) * height : 0
    return [x + drape, y, height + curvedBase + drape]
  }
  const sections: Point[] = style === 'tote'
    ? [[.04, .03, 0], [.378, .35, 0], [.43, .43, .025], [.47, .455, .15], [.49, .405, .7],
      [.495, .343, .956], [.465, .327, 1], [.417, .258, .96], [.401, .241, .83], [.02, .012, .78]]
    : style === 'bucket'
      ? [[.04, .03, 0], [.421, .38, 0], [.463, .448, .06], [.478, .462, .45], [.38, .355, .81],
        [.425, .397, .98], [.392, .35, 1], [.334, .292, .94], [.307, .266, .78], [.025, .02, .72]]
      : [[.03, .02, 0], [.354, .31, 0], [.444, .409, .058], [.474, .452, .2], [.482, .45, .62],
        [.461, .393, .87], [.418, .281, .973], [.372, .118, 1], [.32, .047, .988], [.015, .01, .982]]
  return loft(sections.map(([w, d, z]) => shaped(w, d, z)), tierSegments(14, 8, 6), [.94, .9, .92, 1, 1, .91, .87, .56, .34, .23])
}

function bagHandleGeometry(style: BagStyle): THREE.BufferGeometry {
  const tall = style === 'tote', bucket = style === 'bucket'
  const strap = (y: number) => tubing([
    [-.324, y, .8], [-.306, y, 1.02], [-.23, y * .86, 1.28], [0, y * .7, 1.39],
    [.24, y * .86, 1.27], [.306, y, 1.015], [.324, y, .8],
  ], .03, 14)
  if (tall) return combine([strap(-.31), strap(.29)])
  return tubing([
    [-.387, 0, .81], [-.439, 0, 1.02], [-.282, -.06, 1.2], [-.037, -.12, bucket ? 1.38 : 1.28],
    [.26, -.041, 1.27], [.436, 0, 1.04], [.391, 0, .8],
  ], bucket ? .029 : .026, 16)
}

function bagFlapGeometry(style: BagStyle): THREE.BufferGeometry {
  const lower = style === 'pouch' ? .34 : style === 'saddle' ? .35 : .48
  const geometry = new THREE.PlaneGeometry(1, 1, tierSegments(8, 5, 3), tierSegments(5, 3, 2)).rotateX(Math.PI / 2)
  const vertices = geometry.getAttribute('position')
  const shades: number[] = []
  for (let i = 0; i < vertices.count; i++) {
    const u = vertices.getX(i) * 2, v = vertices.getZ(i) + .5
    const quilt = style === 'flap' ? Math.abs(Math.sin((u + v * 1.6) * 9) * Math.sin((u - v * 1.6) * 9)) : 0
    const z = mix(lower + (style === 'saddle' ? .16 : .057) * u ** 2, .979 - .038 * u ** 2, v)
    vertices.setXYZ(i, u * mix(.414 + .032 * v, .392, u ** 6),
      mix(-.466 + .09 * u ** 6, -.222, THREE.MathUtils.smoothstep(v, .62, 1)) - quilt * .016, z)
    const shade = .91 + .09 * quilt
    shades.push(shade, shade, shade)
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3))
  geometry.computeVertexNormals()
  return geometry
}

export function stockHandbags(g: THREE.Group, mats: ModelMaterials, name: string, style: BagStyle, stock: StockPart[]): void {
  if (!stock.length) return
  stockBatch(g, mats.shelfGoodsLeather, name, stock, bagBodyGeometry(style))
  if (style !== 'pouch') stockBatch(g, mats.shelfGoodsLeather, `stock-bag-handles-${style}`, recolor(stock, darker(.65)), bagHandleGeometry(style))
  if (style === 'tote') {
    const seam = [-1, 1].map(side => tubing([
      [side * .305, -.335, .945], [side * .291, -.414, .69], [side * .28, -.456, .34], [side * .264, -.42, .108],
    ], .009))
    stockBatch(g, mats.shelfGoodsLeather, `${name}-seams`, recolor(stock, darker(.66)), combine(seam))
  } else if (style === 'bucket') {
    stockBatch(g, mats.shelfGoodsLeather, `${name}-drawcord`, recolor(stock, darker(.55)), tubing([
      [-.305, -.227, .812], [-.131, -.331, .81], [.006, -.352, .8], [.085, -.43, .67], [.068, -.447, .5],
    ], .019))
  } else {
    stockBatch(g, mats.shelfGoodsLeather, `${name}-front-panels`, recolor(stock, darker(.88)), bagFlapGeometry(style))
    const latch = new THREE.CapsuleGeometry(.047, .071, tierSegments(2, 1, 1), tierSegments(6, 4, 4)).rotateZ(Math.PI / 2)
      .scale(1, .43, .77).translate(0, -.478, style === 'pouch' ? .44 : style === 'saddle' ? .46 : .52)
    stockBatch(g, mats.shelfGoods, `${name}-clasps`, recolor(stock, 0xc6a264), latch)
  }
}
