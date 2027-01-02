import * as THREE from 'three'
import { fenceTube, ownedMaterial, slab } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import type { FenceArms } from '../../../sim/fences.ts'
import { isHighDetail, isLowDetail, tierBeamGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'

/** Road median hoops and municipal pickets, mirrored by OutdoorModuleViews in Unity. */
export function drawRoadsideFence(g: THREE.Group, ctx: ModuleContext, arms: FenceArms,
  variant: 'road-hoop' | 'street-picket', centrePost = true): void {
  const hoop = variant === 'road-hoop'
  const low = isLowDetail(), high = isHighDetail()
  const steel = ownedMaterial(ctx, new THREE.MeshStandardMaterial({
    color: hoop ? 0xf2f2ee : 0x343638, metalness: 0.18, roughness: 0.48,
  }))
  const foot = hoop ? ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color: 0x27282a, roughness: 0.8 })) : steel

  const rail = (lo: number, hi: number, north: boolean): void => {
    const at = (s: number, z: number): [number, number, number] => north ? [0, s, z] : [s, 0, z]
    const box = (s: number, z: number, width: number, height: number, depth: number, asPanel = false): void => {
      if (!low) {
        slab(g, steel, ...at(s, z), north ? depth : width, north ? width : depth, height)
        return
      }
      const sx = north ? depth : width, sy = north ? width : depth
      const geo = asPanel
        ? tierPanelGeometry(sx, sy, height, north ? 'x' : 'y', 'low')
        : tierBeamGeometry(sx, sy, height, north ? 'y' : 'x', 'low')
      const mesh = new THREE.Mesh(geo, steel)
      mesh.position.set(...at(s, z))
      g.add(mesh)
    }
    for (const z of hoop ? [0.13, 0.57] : [0.13, 0.71, 0.9]) {
      box((lo + hi) / 2, z, hi - lo, z === 0.57 ? 0.022 : 0.042, 0.041, !hoop)
    }

    // Start a fresh set of pickets on each side of the centre post.
    const archSteps = tierSegments(16, 4, 3)
    for (const [start, end] of [[lo, 0], [0, hi]]) {
      const left = start + 0.055, right = end - 0.055
      const span = right - left
      if (span <= 0) continue
      const count = Math.max(1, Math.round(span / (hoop ? 0.13 : 0.085)))
      for (let i = 0; i < count; i++) {
        const center = left + (i + 0.5) * span / count
        if (!hoop) {
          if (low && i % 2 !== 0) continue
          box(center, 0.42, 0.024, 0.58, 0.027, true)
          continue
        }
        const radius = Math.min(0.048, span / count * 0.36)
        let previous = at(center + radius, 0.88)
        fenceTube(g, steel, at(center + radius, 0.13), previous, 0.009)
        for (let step = 1; step <= archSteps; step++) {
          const angle = step * Math.PI / archSteps
          const next = at(center + radius * Math.cos(angle), 0.88 + radius * Math.sin(angle))
          fenceTube(g, steel, previous, next, 0.009)
          previous = next
        }
        fenceTube(g, steel, previous, at(center - radius, 0.13), 0.009)
      }
    }
  }
  if (arms.x1 > arms.x0) rail(arms.x0, arms.x1, false)
  if (arms.y1 > arms.y0) rail(arms.y0, arms.y1, true)

  const post = (x: number, y: number): void => {
    const height = hoop ? 0.96 : 0.94
    if (low) {
      if (hoop) {
        const upright = new THREE.Mesh(tierBeamGeometry(0.072, 0.072, height, 'z', 'low'), steel)
        upright.position.set(x, y, height / 2)
        g.add(upright)
      } else {
        fenceTube(g, steel, [x, y, 0], [x, y, height], 0.036)
      }
      return
    }
    slab(g, steel, x, y, height / 2, 0.072, 0.072, height)
    slab(g, foot, x, y, 0.018, hoop ? 0.15 : 0.095, hoop ? 0.19 : 0.095, 0.036)
    slab(g, steel, x, y, height, 0.084, 0.084, 0.018)
    if (!hoop) {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.033, high ? 20 : 6, high ? 12 : 4), steel)
      finial.position.set(x, y, 0.967)
      g.add(finial)
    }
  }
  if (centrePost) post(0, 0)
  const cappedAt = (position: number | undefined, reach: number, footRadius: number): number =>
    hoop && reach < 0.5 ? Math.min(position ?? 0.46, reach - footRadius) : position ?? 0.46
  if (arms.capE) post(cappedAt(arms.postE, arms.x1, 0.075), 0)
  if (arms.capW) post(-cappedAt(arms.postW, -arms.x0, 0.075), 0)
  if (arms.capN) post(0, cappedAt(arms.postN, arms.y1, 0.095))
  if (arms.capS) post(0, -cappedAt(arms.postS, -arms.y0, 0.095))
}
