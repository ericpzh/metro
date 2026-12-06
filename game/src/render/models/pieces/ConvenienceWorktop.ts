import type { Group } from 'three'
import { slab, type ModelMaterials } from '../PieceBuilder.ts'

/** The finished surface and front edge join flush at each cell boundary. */
export function convenienceWorktop(group: Group, mats: ModelMaterials, width: number, x: number, name: string): void {
  slab(group, mats.white, x, -.015, .96, width, .79, .06).name = name
  slab(group, mats.steel, x, -.412, .961, width, .008, .034).name = 'checkout-edge-trim'
}
