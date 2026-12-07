import * as THREE from 'three'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { beamModelDetail } from '../../modelDetail.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

/** Shared bridge and ground-decor railing profile (§5.4). */
export function buildBridgeRailing(g: THREE.Group, mats: ModelMaterials, width: number, y: number, catenary = false): void {
  const cx = (width - 1) / 2
  const top = slab(g, mats.steel, cx, y, 1.25, width, 0.08, 0.08)
  top.name = 'bridge-railing-top'
  beamModelDetail(top, 'x')

  const hw = new DisplayFrameHardware()
  // Handrail twin side anodized grip rails (flush at z = 1.29, zero coplanar top-face overlap),
  // underside shadow reveal, & side grooves.
  for (const side of [-1, 1]) {
    hw.box('darkSteel', cx, y + side * 0.044, 1.281, width, 0.008, 0.018)
  }
  hw.box('black', cx, y, 1.208, width, 0.062, 0.004)
  for (const face of ['-y', '+y'] as const) {
    hw.seam(face, cx, y + (face === '-y' ? -0.04 : 0.04), 1.25, width, 0.009, 0.003)
  }

  // Mid knee rail, lower toe rail, and evenly spaced vertical infill balusters (0.25 m pitch).
  hw.box('steel', cx, y, 0.92, width, 0.044, 0.044)
  hw.box('darkSteel', cx, y, 0.64, width, 0.040, 0.036)
  for (let bx = -0.375; bx < width - 0.5; bx += 0.25) {
    hw.box('darkSteel', bx, y, 0.934, 0.022, 0.022, 0.552)
    hw.box('darkSteel', bx, y, 0.92, 0.032, 0.052, 0.022)
  }

  const minX = -0.5
  const maxX = width - 0.5
  for (let x = 0; x < width; x += 2) {
    if (catenary && x % 8 === 0) continue
    const post = slab(g, mats.steel, x, y, 0.9, 0.08, 0.08, 0.7)
    post.name = 'bridge-railing-post'; beamModelDetail(post, 'z')

    // Bolted structural baseplate (bottom strictly flush at z = 0.55), collar sleeve, & 4 anchor bolts.
    const bp0 = Math.max(minX, x - 0.086)
    const bp1 = Math.min(maxX, x + 0.086)
    const bpW = bp1 - bp0
    const bpCX = (bp0 + bp1) / 2
    hw.box('darkSteel', bpCX, y, 0.560, bpW, 0.132, 0.020)
    hw.box('darkSteel', x, y, 0.590, 0.104, 0.104, 0.040)
    hw.box('black', x, y, 0.613, 0.094, 0.094, 0.006)
    for (const sx of [-0.064, 0.064]) {
      if (x + sx < bp0 + 0.010 || x + sx > bp1 - 0.010) continue
      for (const sy of [-0.046, 0.046]) {
        hw.cyl('steel', x + sx, y + sy, 0.573, 0.009, 0.005, 'z', 8)
        hw.cyl('steel', x + sx, y + sy, 0.580, 0.006, 0.009, 'z', 6)
      }
    }

    // Mid knee-rail & lower toe-rail bolted post clamp collars.
    hw.box('darkSteel', x, y, 0.92, 0.098, 0.096, 0.064)
    hw.box('darkSteel', x, y, 0.64, 0.098, 0.096, 0.052)
    for (const face of ['-y', '+y'] as const) {
      const fy = y + (face === '-y' ? -0.048 : 0.048)
      hw.screw(face, x, fy, 0.92, 0.005, 0.003)
      hw.screw(face, x, fy, 0.64, 0.0045, 0.0028)
    }

    // Top handrail bolted saddle bracket + flanking bolt studs.
    const sad0 = Math.max(minX, x - 0.074)
    const sad1 = Math.min(maxX, x + 0.074)
    hw.box('darkSteel', (sad0 + sad1) / 2, y, 1.198, sad1 - sad0, 0.096, 0.024)
    for (const sx of [-0.054, 0.054]) {
      if (x + sx >= sad0 + 0.010 && x + sx <= sad1 - 0.010) {
        hw.cyl('steel', x + sx, y, 1.182, 0.0055, 0.010, 'z', 6)
      }
    }
  }

  hw.flush(g, {
    darkSteel: mats.darkSteel ?? mats.steel,
    steel: mats.steel,
    black: mats.black ?? mats.darkSteel ?? mats.steel,
  }, { prefix: 'bridge-railing-hardware' })
}
