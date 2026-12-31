import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { finishSlab, type ModelMaterials } from '../PieceBuilder.ts'
import type { ModelDetail } from '../../detailPolicy.ts'
import { TRUSS_ROOF_SKIN, bayUnderside, type RoofVariant, type RoofSection } from '../../../sim/structures.ts'

/** Guangzhou elevated halls. Local X repeats every bay, Y follows the station section.
 * Shear each span vertically so adjoining fascias share an exact edge at any width. */
export function buildStationRoof(group: THREE.Group, section: RoofSection, variant: RoofVariant,
  length: number, width: number, sheet: THREE.Material, mats: ModelMaterials, detail: ModelDetail): void {
  const steel = mats.steel ?? sheet
  const dark = mats.darkSteel ?? steel
  const glass = mats.glass ?? dark
  const cells = mats.gateNavy ?? dark
  const high = detail === 'high'
  const low = detail === 'low'
  const cx = (length - 1) / 2
  const parts = new THREE.Group()
  const bins = new Map<THREE.Material, THREE.BufferGeometry[]>()

  function panel(mat: THREE.Material, x: number, y: number, z: number,
    dx: number, dy: number, dz: number, rise = 0): void {
    const run = Math.hypot(dy, rise)
    const geo = finishSlab(parts, mat, 0, 0, 0, dx, run, dz).geometry
    geo.applyMatrix4(new THREE.Matrix4().set(
      1, 0, 0, x, 0, dy / run, 0, y, 0, rise / run, 1, z, 0, 0, 0, 1))
    if (low && dz < .2) geo.setIndex(Array.from(geo.index!.array.slice(24, 36)))
    geo.clearGroups()
    if (!bins.has(mat)) bins.set(mat, [])
    bins.get(mat)!.push(geo)
  }

  // Shiqi's barrel, Haibang's upturned wave, or Shantian's raised lantern.
  for (let i = 1; i < section.length; i++) {
    const [a, za, glazed] = section[i - 1]
    const [b, zb] = section[i]
    const y = (a + b) * width / 2 - .5
    const z = (za + zb) / 2
    const dy = (b - a) * width
    const rise = zb - za
    panel(glazed ? glass : sheet, cx, y, z + .06, length, dy, TRUSS_ROOF_SKIN, rise)
    if (low) continue
    // Deep transverse ribs just inside each bay end and the glazing bars above them.
    for (const x of [-.425, length - .575]) {
      panel(steel, x, y, z - .105, .15, dy, .21, rise)
      panel(dark, x, y, z + .14, .065, dy, .04, rise)
    }
    if (glazed || section[i - 2]?.[2]) {
      panel(dark, cx, a * width - .5, za + .06, length - .08, .055, .18)
    }
    if (glazed) {
      for (let x = .5; x < length - .5; x++) panel(steel, x, y, z + .135, .055, dy, .03, rise)
    } else if (high) {
      for (let x = -.25; x < length - .5; x += .5) panel(steel, x, y, z + .134, .026, dy, .028, rise)
    }
  }

  for (const side of [-1, 1]) {
    const edge = side < 0 ? -.5 : width - .5
    const eave = section[side < 0 ? 0 : section.length - 1][1]
    if (!low) {
      panel(dark, cx, edge - side * .095, eave - .16, length - .04, .12, .18)
      panel(steel, cx, edge - side * .025, eave - .035, length - .30, .05, .07)
      panel(steel, cx, edge - side * .055, eave - .28, length - .04, .11, .06)
    }
    // Continuous bearings meet the standard five-metre pillars. A forked frame
    // springs from each beam to the outer and inner folds of the canopy.
    const seat = edge - side * .5
    panel(dark, cx, seat, 5.15, length, .36, .3)
    if (low) {
      const height = bayUnderside(variant, width, seat) - 5.3
      panel(steel, cx, seat, 5.3 + height / 2, .2, .2, height)
    } else if (variant !== 'vault') {
      for (const inset of [.14, width * .31]) {
        const end = edge - side * inset
        const top = bayUnderside(variant, width, end) - .07
        const dy = end - seat, dz = top - 5.21
        const run = Math.hypot(dy, dz)
        const geo = finishSlab(parts, steel, 0, 0, 0, inset === .14 ? .22 : .18, run, .18).geometry
        geo.rotateX(Math.atan2(dz, dy)).translate(cx, (seat + end) / 2, 5.21 + dz / 2)
        geo.clearGroups()
        bins.get(steel)!.push(geo)
        panel(steel, cx, end, top - .055, length - .3, .16, .20)
      }
      panel(steel, cx, seat, 5.26, .38, .42, .14)
    }
    if (variant === 'vault') {
      // Air gaps between tilted sun blades, held by uprights at the ring frames.
      const count = low ? 3 : high ? 11 : 6
      for (let j = 0; j < count; j++) {
        panel(steel, cx, edge - side * .12, 5.21 + j * 1.69 / (count - 1), length, .22, .052, -.09 * side)
      }
      if (!low) {
        for (const x of [-.425, length - .575]) panel(dark, x, edge - side * .18, 6.17, .13, .12, 2.14)
        panel(steel, cx, edge - side * .205, 5.075, length - .08, .39, .09)
      }
    } else if (variant === 'solar') {
      // Raised photovoltaic racks with an access strip on both sides.
      const depth = width * .25
      const y = edge - side * width * .175
      panel(cells, cx, y, 8.76, length - .18, depth, .08)
      if (!low) {
        for (const s of [-1, 1]) {
          panel(steel, cx, y + s * depth / 2, 8.73, length - .14, .036, .20)
          panel(dark, cx, y + s * width * .14, 8.28, length - .36, .13, .5)
        }
        for (let j = 0; j <= length; j++) panel(steel, -.4 + j * (length - .2) / length, y, 8.809, .024, depth - .04, .018)
        for (let j = 1; j < depth * 2; j++) panel(steel, cx, y - depth / 2 + j * .5, 8.803, length - .20, .012, .010)
      }
    }
  }
  for (const [mat, geometries] of bins) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), mat)
    mesh.name = 'roof-' + variant + (mat === sheet ? '-sheet' : mat === glass ? '-glass' : mat === cells ? '-pv' : '-frame')
    group.add(mesh)
    for (const geo of geometries) geo.dispose()
  }
}
