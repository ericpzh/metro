import type { Material } from 'three'
import { setAnimeMaterialCity } from './animeCrowdMaterial.ts'

/** Update the active city's baked anime staff uniform sheet on a staff/driver material. */
export function setStaffUniformCity(material: Material, city: unknown): boolean {
  return setAnimeMaterialCity(material, city)
}
