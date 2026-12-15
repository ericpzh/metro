import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, tierBeamGeometry } from '../tierGeometry.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'
import type { NoiseBarrierCaps } from '../../../sim/noiseBarriers.ts'

/** Shared bridge and ground-decor railing profile (§5.4). */
export function buildBridgeRailing(
  g: THREE.Group,
  mats: ModelMaterials,
  width: number,
  y: number,
  catenary = false,
  caps: Partial<NoiseBarrierCaps> = {},
  neighborPosts: readonly { x: number; y: number }[] = [],
): void {
  const cx = (width - 1) / 2
  const minX = -0.5
  const maxX = width - 0.5
  const postHalf = 0.04
  const blockedByNeighbor = (px: number): boolean => neighborPosts.some(
    post => Math.abs(post.y - y) < 0.12 - 1e-6 && post.x - 0.06 < px + postHalf - 1e-6 && post.x + 0.06 > px - postHalf + 1e-6,
  )
  const capStart = !!caps.start && !blockedByNeighbor(minX + postHalf)
  const capEnd = !!caps.end && !blockedByNeighbor(maxX - postHalf)
  const railLo = capStart ? minX + postHalf * 2 : minX
  const railHi = capEnd ? maxX - postHalf * 2 : maxX
  const railW = railHi - railLo
  const railCX = (railLo + railHi) / 2

  const top = new THREE.Mesh(tierBeamGeometry(width, 0.08, 0.08, 'x'), mats.steel)
  top.position.set(cx, y, 1.25)
  top.name = 'bridge-railing-top'
  g.add(top)

  const hw = new DisplayFrameHardware()
  if (atLeastBalanced()) {
    // Handrail twin side anodized grip rails (flush at z = 1.29, zero coplanar top-face overlap),
    // underside shadow reveal, & side grooves.
    if (isHighDetail()) {
      for (const side of [-1, 1]) {
        hw.box('darkSteel', cx, y + side * 0.044, 1.281, width, 0.008, 0.018)
      }
      if (railW > 0.01) {
        hw.box('black', railCX, y, 1.208, railW, 0.062, 0.004)
      }
      for (const face of ['-y', '+y'] as const) {
        hw.seam(face, cx, y + (face === '-y' ? -0.04 : 0.04), 1.25, width, 0.009, 0.003)
      }
    }

    // Mid knee rail, lower toe rail, and evenly spaced vertical infill balusters (0.25 m pitch).
    if (railW > 0.01) {
      hw.box('steel', railCX, y, 0.92, railW, 0.044, 0.044)
      hw.box('darkSteel', railCX, y, 0.64, railW, 0.040, 0.036)
    }
    for (let bx = -0.375; bx < width - 0.5; bx += 0.25) {
      if (bx - 0.016 < railLo - 1e-6 || bx + 0.016 > railHi + 1e-6) continue
      hw.box('darkSteel', bx, y, 0.934, 0.022, 0.022, 0.552)
      if (isHighDetail()) hw.box('darkSteel', bx, y, 0.92, 0.032, 0.052, 0.022)
    }
  }

  const addPost = (x: number, cap: 'start' | 'end' | false): void => {
    // Inset an end-cap post's outer face by 4 mm from minX/maxX so the clamped baseplate,
    // collar sleeves, rail clamps, and handrail saddle wrap proudly around it without
    // coplanar z-fighting, while keeping the inner face flush with railLo/railHi.
    const inset = cap ? 0.004 : 0
    const postW = 0.08 - inset
    const postX = cap === 'start' ? x + inset / 2 : cap === 'end' ? x - inset / 2 : x
    const post = new THREE.Mesh(tierBeamGeometry(postW, 0.08, cap ? 0.66 : 0.7, 'z'), mats.steel)
    post.position.set(postX, y, cap ? 0.88 : 0.9)
    post.name = 'bridge-railing-post'
    g.add(post)

    if (!atLeastBalanced()) return
    // Bolted structural baseplate (bottom strictly flush at z = 0.55), collar sleeve, & 4 anchor bolts.
    const bp0 = Math.max(minX, x - 0.086)
    const bp1 = Math.min(maxX, x + 0.086)
    const bpW = bp1 - bp0
    const bpCX = (bp0 + bp1) / 2
    hw.box('darkSteel', bpCX, y, 0.560, bpW, 0.132, 0.020)
    if (isHighDetail()) {
      const col0 = Math.max(minX, x - 0.052)
      const col1 = Math.min(maxX, x + 0.052)
      hw.box('darkSteel', (col0 + col1) / 2, y, 0.590, col1 - col0, 0.104, 0.040)
      const blk0 = Math.max(minX, x - 0.047)
      const blk1 = Math.min(maxX, x + 0.047)
      hw.box('black', (blk0 + blk1) / 2, y, 0.613, blk1 - blk0, 0.094, 0.006)
      for (const sx of [-0.064, 0.064]) {
        if (x + sx < bp0 + 0.010 || x + sx > bp1 - 0.010) continue
        for (const sy of [-0.046, 0.046]) {
          hw.cyl('steel', x + sx, y + sy, 0.573, 0.009, 0.005, 'z', 8)
          hw.cyl('steel', x + sx, y + sy, 0.580, 0.006, 0.009, 'z', 6)
        }
      }

      // Mid knee-rail & lower toe-rail bolted post clamp collars.
      const cl0 = Math.max(minX, x - 0.049)
      const cl1 = Math.min(maxX, x + 0.049)
      const clW = cl1 - cl0
      const clCX = (cl0 + cl1) / 2
      hw.box('darkSteel', clCX, y, 0.92, clW, 0.096, 0.064)
      hw.box('darkSteel', clCX, y, 0.64, clW, 0.096, 0.052)
      for (const face of ['-y', '+y'] as const) {
        const fy = y + (face === '-y' ? -0.048 : 0.048)
        hw.screw(face, x, fy, 0.92, 0.005, 0.003)
        hw.screw(face, x, fy, 0.64, 0.0045, 0.0028)
      }
    }

    // Top handrail bolted saddle bracket + flanking bolt studs.
    const sad0 = Math.max(minX, x - 0.074)
    const sad1 = Math.min(maxX, x + 0.074)
    hw.box('darkSteel', (sad0 + sad1) / 2, y, 1.198, sad1 - sad0, 0.096, 0.024)
    if (isHighDetail()) {
      for (const sx of [-0.054, 0.054]) {
        if (x + sx >= sad0 + 0.010 && x + sx <= sad1 - 0.010) {
          hw.cyl('steel', x + sx, y, 1.182, 0.0055, 0.010, 'z', 6)
        }
      }
    }
  }

  for (let x = 0; x < width; x += 2) {
    if (catenary && x % 8 === 0) continue
    addPost(x, false)
  }
  if (capStart) addPost(minX + postHalf, 'start')
  if (capEnd) addPost(maxX - postHalf, 'end')

  hw.flush(g, {
    darkSteel: mats.darkSteel ?? mats.steel,
    steel: mats.steel,
    black: mats.black ?? mats.darkSteel ?? mats.steel,
  }, { prefix: 'bridge-railing-hardware' })
}
