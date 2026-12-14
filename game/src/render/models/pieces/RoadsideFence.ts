import * as THREE from 'three'
import { fenceTube, ownedMaterial, slab } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import type { FenceArms } from '../../../sim/fences.ts'

/** Road median hoops and municipal pickets, mirrored by OutdoorModuleViews in Unity. */
export function drawRoadsideFence(g: THREE.Group, ctx: ModuleContext, arms: FenceArms,
  variant: 'road-hoop' | 'street-picket'): void {
  const hoop = variant === 'road-hoop'
  const steel = ownedMaterial(ctx, new THREE.MeshStandardMaterial({
    color: hoop ? 0xf2f2ee : 0x343638, metalness: 0.18, roughness: 0.48,
  }))
  const foot = hoop ? ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color: 0x27282a, roughness: 0.8 })) : steel

  const rail = (lo: number, hi: number, north: boolean): void => {
    const at = (s: number, z: number): [number, number, number] => north ? [0, s, z] : [s, 0, z]
    const box = (s: number, z: number, width: number, height: number, depth: number): void => {
      slab(g, steel, ...at(s, z), north ? depth : width, north ? width : depth, height)
    }
    for (const z of hoop ? [0.13, 0.57] : [0.13, 0.71, 0.9]) {
      box((lo + hi) / 2, z, hi - lo, z === 0.57 ? 0.022 : 0.042, 0.041)
    }

    // Start a fresh set of pickets on each side of the centre post.
    for (const [start, end] of [[lo, 0], [0, hi]]) {
      const left = start + 0.055, right = end - 0.055
      const span = right - left
      if (span <= 0) continue
      const count = Math.max(1, Math.round(span / (hoop ? 0.13 : 0.085)))
      for (let i = 0; i < count; i++) {
        const center = left + (i + 0.5) * span / count
        if (!hoop) {
          box(center, 0.42, 0.024, 0.58, 0.027)
          continue
        }
        const radius = Math.min(0.048, span / count * 0.36)
        let previous = at(center + radius, 0.88)
        fenceTube(g, steel, at(center + radius, 0.13), previous, 0.009)
        for (let step = 1; step <= 8; step++) {
          const angle = step * Math.PI / 8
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
    slab(g, steel, x, y, height / 2, 0.072, 0.072, height)
    slab(g, foot, x, y, 0.018, hoop ? 0.15 : 0.095, hoop ? 0.19 : 0.095, 0.036)
    slab(g, steel, x, y, height, 0.084, 0.084, 0.018)
    if (!hoop) {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 6), steel)
      finial.position.set(x, y, 0.967)
      g.add(finial)
    }
  }
  post(0, 0)
  const cappedAt = (position: number | undefined, reach: number, footRadius: number): number =>
    hoop && reach < 0.5 ? Math.min(position ?? 0.46, reach - footRadius) : position ?? 0.46
  if (arms.capE) post(cappedAt(arms.postE, arms.x1, 0.075), 0)
  if (arms.capW) post(-cappedAt(arms.postW, -arms.x0, 0.075), 0)
  if (arms.capN) post(0, cappedAt(arms.postN, arms.y1, 0.095))
  if (arms.capS) post(0, -cappedAt(arms.postS, -arms.y0, 0.095))
}
