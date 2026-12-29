import * as THREE from 'three'
import { PSD_HALF_HEIGHT } from '../../../sim/constants.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'

export type ChamferCapMode = 'top' | 'bottom' | 'both'

/**
 * Build a rectangular housing with 2-step chamfered vertical corners and
 * chamfered top, bottom, or both horizontal edge loops, centered at origin.
 * Attaches BoxGeometry-compatible `parameters` (`width`, `height`, `depth`)
 * so bounding/clearance probes work uniformly across box and chamfered parts.
 */
export function buildChamferedBoxGeometry(
  w: number,
  d: number,
  h: number,
  cornerBevel: number,
  zBevel: number,
  capMode: ChamferCapMode = 'top',
  mount: 'floor' | number = 0,
): THREE.BufferGeometry {
  const hx = w / 2
  const hy = d / 2
  const hz = h / 2
  const cb = Math.min(cornerBevel, hx * 0.45, hy * 0.45)
  const tb = Math.min(zBevel, h * (capMode === 'both' ? 0.35 : 0.45), hx * 0.45, hy * 0.45)

  // 12-point 2-step chamfered rectangle loop (CCW in XY) for a given inset `t`.
  const ring = (inset: number): Array<[number, number]> => {
    const rx = Math.max(0.0005, hx - inset)
    const ry = Math.max(0.0005, hy - inset)
    const c = Math.min(Math.max(0.0005, cb - inset * 0.45), rx * 0.45, ry * 0.45)
    const c1 = c * 0.38
    return [
      [rx - c, -ry],
      [rx - c1, -ry + c1],
      [rx, -ry + c],
      [rx, ry - c],
      [rx - c1, ry - c1],
      [rx - c, ry],
      [-rx + c, ry],
      [-rx + c1, ry - c1],
      [-rx, ry - c],
      [-rx, -ry + c],
      [-rx + c1, -ry + c1],
      [-rx + c, -ry],
    ]
  }

  let layers: Array<{ z: number; inset: number }>
  if (capMode === 'top') {
    layers = [
      { z: -hz, inset: 0 },
      { z: hz - tb, inset: 0 },
      { z: hz - tb * 0.32, inset: tb * 0.42 },
      { z: hz, inset: tb },
    ]
  } else if (capMode === 'bottom') {
    layers = [
      { z: -hz, inset: tb },
      { z: -hz + tb * 0.32, inset: tb * 0.42 },
      { z: -hz + tb, inset: 0 },
      { z: hz, inset: 0 },
    ]
  } else {
    layers = [
      { z: -hz, inset: tb },
      { z: -hz + tb * 0.32, inset: tb * 0.42 },
      { z: -hz + tb, inset: 0 },
      { z: hz - tb, inset: 0 },
      { z: hz - tb * 0.32, inset: tb * 0.42 },
      { z: hz, inset: tb },
    ]
  }
  const rings = layers.map(l => ({ z: l.z, pts: ring(l.inset) }))
  const n = rings[0].pts.length

  const pos: number[] = []
  const uv: number[] = []
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz)
    uv.push(
      ax / w + 0.5, ay / d + 0.5,
      bx / w + 0.5, by / d + 0.5,
      cx / w + 0.5, cy / d + 0.5,
    )
  }

  // Side walls & chamfer bands (outward CCW)
  for (let li = 0; li < rings.length - 1; li++) {
    const lo = rings[li]
    const hi = rings[li + 1]
    for (let i = 0; i < n; i++) {
      // Only the straight back touches the backing. Both bevel bands stay exposed.
      if (mount && mount !== 'floor' && !layers[li].inset && !layers[li + 1].inset &&
          i === (mount > 0 ? 11 : 5)) continue
      const j = (i + 1) % n
      const [x0, y0] = lo.pts[i]
      const [x1, y1] = lo.pts[j]
      const [x2, y2] = hi.pts[j]
      const [x3, y3] = hi.pts[i]
      pushTri(x0, y0, lo.z, x1, y1, lo.z, x2, y2, hi.z)
      pushTri(x0, y0, lo.z, x2, y2, hi.z, x3, y3, hi.z)
    }
  }

  // Convex planar caps have affine UVs. Fan from a boundary vertex.
  const top = rings[rings.length - 1], bot = rings[0]
  for (let i = 1; i < n - 1; i++) {
    pushTri(...top.pts[0], top.z, ...top.pts[i], top.z, ...top.pts[i + 1], top.z)
    if (mount !== 'floor') pushTri(...bot.pts[0], bot.z, ...bot.pts[i + 1], bot.z, ...bot.pts[i], bot.z)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  ;(geo as THREE.BufferGeometry & { parameters?: { width: number; height: number; depth: number } }).parameters = {
    width: w,
    height: d,
    depth: h,
  }
  return geo
}

/**
 * Half-height PSD jamb-mounted doorway warning light: a separate slim chamfered
 * dark mounting collar carrying a chamfered rectangular plastic diffuser housing
 * on both sides of every doorway opening.
 */
export function addHalfPsdWarningLights(
  group: THREE.Group,
  mats: ModelMaterials,
  indicatorMat: THREE.Material,
  ownsIndicatorMat: boolean,
  yWall: number,
  floorZ: number,
  openings: readonly number[],
  widthAt: (dx: number) => number,
): void {
  const capTop = floorZ + PSD_HALF_HEIGHT
  const collarGeo = buildChamferedBoxGeometry(0.088, 0.094, 0.008, 0.005, 0.002, 'top')
  const lensGeo = buildChamferedBoxGeometry(0.084, 0.088, 0.032, 0.009, 0.007, 'top')
  let first = true
  for (const dx of openings) {
    const doorW = widthAt(dx)
    for (const s of [-1, 1]) {
      const lampX = dx + s * (doorW / 2 + 0.045)
      // Slim dark mounting collar seated flush on top of psd-fixed-cap.
      const collar = new THREE.Mesh(first ? collarGeo : collarGeo.clone(), mats.darkSteel)
      collar.position.set(lampX, yWall, capTop + 0.004)
      collar.name = 'psd-station-light-bezel'
      group.add(collar)
      // Chamfered rectangular plastic diffuser housing (flashes identically to full-height PSD).
      const housing = new THREE.Mesh(first ? lensGeo : lensGeo.clone(), indicatorMat)
      housing.position.set(lampX, yWall, capTop + 0.024)
      housing.name = 'psd-station-light'
      if (ownsIndicatorMat) housing.userData.psdIndicator = true
      group.add(housing)
      first = false
    }
  }
}
