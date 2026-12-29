import * as THREE from 'three'
import { registerDoorLeaf, slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail } from '../tierGeometry.ts'
import { buildChamferedBoxGeometry, type ChamferCapMode } from './HalfPsdWarningLight.ts'

// Like Unity's PsdMechanics, measure from the doorway centre, positive depth
// towards the train, height above the sill. Only the leaf fittings travel.
// Emit only externally visible track-side and sill hardware; internal drive
// machinery sealed behind opaque transom/pocket covers is omitted.
// Exposed sheet-metal/extruded/cast edges are chamfered on High & Balanced tiers
// while flush structural mounting surfaces stay flat to seat cleanly.
export function addPsdMechanics(group: THREE.Group, mats: ModelMaterials, leaves: THREE.Mesh[],
  wall: number, toward: number, floor: number, half: boolean, h: number,
  start: number, end: number, openings: readonly number[], widthAt: (x: number) => number): void {
  const high = isHighDetail()
  const low = isLowDetail()
  const { steel, black, darkSteel, glass, exitRed: red } = mats
  const box = (name: string, mat: THREE.Material, x: number, d: number, z: number, w: number, depth: number, height: number) => {
    const mesh = slab(group, mat, x, wall + toward * d, floor + z, w, depth, height)
    mesh.name = 'psd-' + name
    return mesh
  }
  const chamferedBox = (
    name: string,
    mat: THREE.Material,
    x: number,
    d: number,
    z: number,
    w: number,
    depth: number,
    height: number,
    bevel: number,
    capMode: ChamferCapMode = 'both',
  ) => {
    if (low) return box(name, mat, x, d, z, w, depth, height)
    // Each release frame is backed by its own moving housing. Never use
    // a fixed pocket to hide any part of a sliding leaf (or vice versa).
    const backed = name === 'transom-door' || name === 'inspection-cover' ||
      name === 'release-rim' || name === 'release-end'
    const seated = name === 'sill-guide' || (name === 'pocket-lid' && capMode === 'top')
    const mount = seated ? 'floor' : backed ? toward : 0
    const mesh = new THREE.Mesh(buildChamferedBoxGeometry(w, depth, height, bevel, bevel, capMode, mount), mat)
    mesh.position.set(x, wall + toward * d, floor + z)
    mesh.name = 'psd-' + name
    group.add(mesh)
    return mesh
  }
  const disc = (name: string, mat: THREE.Material, x: number, d: number, z: number, r: number, depth: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, depth, high ? 16 : 8), mat)
    mesh.position.set(x, wall + toward * d, floor + z)
    mesh.name = 'psd-' + name
    group.add(mesh)
    return mesh
  }

  if (!half) {
    const mid = (start + end) / 2
    const span = end - start - .04
    // Continuous backing behind the panel seams, with a slot for the hangers.
    box('transom-housing', black, mid, .124, h + .30, end - start, .008, .60)
    if (low) {
      box('transom-soffit', black, mid, .05, h + .009, span, .14, .018)
      return
    }
    box('transom-soffit', black, mid, .025, h + .009, span, .09, .018)
    box('transom-seal', black, mid, .116, h + .009, span, .008, .018)
    // Extruded sill guide track lips: flat on the sill with chamfered top shoulders.
    for (const s of [-1, 1]) chamferedBox('sill-guide', black, mid, .121 + s * .006, .002, span, .004, .004, .0015, 'top')
  }

  for (const [i, x] of openings.entries()) {
    const t = widthAt(x) / 2
    // Limit the fixed equipment to its own bay, including partial platform edges.
    const left = i ? (x - openings[i - 1]) / 2 : x - start
    const right = i + 1 < openings.length ? (openings[i + 1] - x) / 2 : end - x
    if (!half) {
      const panel = left + right
      // Folded overhead maintenance hatches with crisp perimeter bevels.
      chamferedBox('transom-door', black, x + (right - left) / 2, .131, h + .30, panel - .012, .006, .58, .0025, 'both')
      if (high) for (const k of [-1, 1]) {
        box('cover-catch', darkSteel, x + k * t, .136, h + .065, .095, .004, .024)
      }
      // Escape panel beside the right jamb, recessed into the fixed glazing
      // so the train-side push bar clears the sliding door even when parked.
      const width = right - t - (i + 1 < openings.length ? .12 : .20)
      if (width >= .75 && width <= 1.85) {
        const mid = x + t + .04 + width / 2
        chamferedBox('panic-bar', black, mid, .051, .935, width - .14, .026, .056, .008, 'both')
        for (const k of [-1, 1]) {
          chamferedBox('panic-bracket', black, mid + k * (width / 2 - .092), .022, .935, .072, .032, .119, .007, 'both')
          chamferedBox('escape-hinge', black, mid + width / 2 - .042, .035, h / 2 + k * .84, .084, .054, .134, .010, 'both')
        }
      }
    }
    for (const s of [-1, 1]) {
      const jamb = x + s * t
      if (half) {
        const width = Math.min(t + .18, (s < 0 ? left : right) - t - .14)
        if (width > .16) {
          const mid = jamb + s * (.05 + width / 2)
          // Split the cabinet at the sliding lane: solid black pocket mask
          // behind the fixed glass and removable train-side service covers.
          // Lower cabinets seat flat on the sill/bottom rail with chamfered free top & side edges;
          // upper pocket masks seat flat under the top rail with chamfered free bottom & side edges.
          for (const k of [-1, 1]) {
            const bottom = k < 0 ? 0 : 1.16
            const height = k < 0 ? .30 : .29
            const centre = bottom + height / 2
            chamferedBox('pocket-lid', black, mid, .122, centre, width, .014, height, .005, k < 0 ? 'top' : 'both')
            // Keep pocket-mask strictly between the fixed bottom (0.06) and top (1.33) rails.
            const maskBottom = k < 0 ? .06 : 1.16
            const maskHeight = k < 0 ? .24 : .17
            chamferedBox('pocket-mask', black, mid, .028, maskBottom + maskHeight / 2, width, .042, maskHeight, .006, k < 0 ? 'top' : 'bottom')
            if (high) {
              chamferedBox('inspection-cover', black, mid, .1305, centre, width - .028, .003, height - .028, .0025, 'both')
              box('cover-catch', darkSteel, mid, .133, centre, .074, .002, .018)
            }
          }
        }
      }

      if (low) continue
      const move = (mesh: THREE.Mesh) => registerDoorLeaf(mesh, s, t, leaves)
      const nose = x + s * .046
      const lane = half ? .05 : .07
      // Keep track-side nose trim and emergency release strictly behind the recessed
      // moving glass plane (lane + 0.022), clear of each other along X, and within
      // 60 mm for Type A plug clearance. Inset the transparent glass lid cleanly
      // inside the black rim/end frame so transparent & opaque faces never Z-fight.
      move(chamferedBox('nose-trim', black, nose, lane + .035, h / 2, .032, .012, h - .12, .004, 'both'))
      const releaseZ = half ? .55 : .92
      const releaseX = x + s * .18
      move(box('release-housing', black, releaseX, lane + .0305, releaseZ, .218, .004, .104))
      move(box('release-lid', glass, releaseX, lane + .053, releaseZ, .200, .004, .086))
      for (const k of [-1, 1]) {
        move(chamferedBox('release-rim', black, releaseX, lane + .04425, releaseZ + k * .048, .218, .0235, .008, .0025, 'both'))
        move(chamferedBox('release-end', black, releaseX + k * .105, lane + .04425, releaseZ, .008, .0235, .088, .0025, 'both'))
      }
      move(chamferedBox('release-lever', red, releaseX, lane + .040, releaseZ, .186, .012, .042, .004, 'both'))
      if (high) move(disc('release-pivot', steel, releaseX - s * .065, lane + .0475, releaseZ, .014, .005))

      if (!half) {
        // Bottom guide shoe rides along the sill slot: flat bottom, chamfered noses & top edge.
        move(chamferedBox('guide-shoe', black, jamb + s * .071, .116, .03, .128, .014, .048, .006, 'top'))
      }
    }
  }
}
