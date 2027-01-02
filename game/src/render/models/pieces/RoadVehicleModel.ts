import * as THREE from 'three'
import { parkedModelParts, parkedModelReady, vehicleAmberIsNonEmissive } from '../../blenderVehicles.ts'
import { buildFastback } from './vehicles/Fastback.ts'
import {
  MOVING_TRAFFIC_VARIANTS,
  VEHICLE_PAINTS,
  paintForMaterial,
  type MovingTrafficVariant,
  type ParkedVariant,
} from '../../../sim/parkedVehicles.ts'
import { normalizeCityStyle, type CityStyle } from '../../../sim/cityStyles.ts'
import { buildRoadTruck } from './vehicles/RoadTruck.ts'
import type { Module } from '../../../sim/types.ts'
import { ownedMaterial, placeLocal, type ModuleContext } from '../PieceBuilder.ts'
import { roadHash } from '../../../sim/roads.ts'
import { VehicleKit } from './vehicles/VehicleKit.ts'
import { buildRoadCar } from './vehicles/RoadCar.ts'
import { buildRoadBus } from './vehicles/RoadBus.ts'
import { buildRoadCycle } from './vehicles/RoadCycle.ts'

import type { ModelDetail } from '../../detailPolicy.ts'

export { MOVING_TRAFFIC_VARIANTS, vehicleAmberIsNonEmissive }
export type { MovingTrafficVariant }

export type RoadVehicleKind = 'car' | 'bus' | 'bike' | 'scooter'
export const ROAD_VEHICLE_VARIANTS = ['suv', 'sedan', 'bus-orange', 'bus-mosaic', 'moped', 'bicycle'] as const
export type RoadVehicleVariant = typeof ROAD_VEHICLE_VARIANTS[number]
export type RoadVehicleDetail = ModelDetail

/** Appearance is stable across frames/seeks and never consumes the traffic RNG (§4.1). */
export function roadVehicleVariant(kind: RoadVehicleKind, id: number, seed: number): RoadVehicleVariant {
  const alternate = roadHash(`${seed}:vehicle:${id}`) % 2 === 1
  if (kind === 'car') return alternate ? 'sedan' : 'suv'
  if (kind === 'bus') return alternate ? 'bus-mosaic' : 'bus-orange'
  return kind === 'bike' || alternate ? 'bicycle' : 'moped'
}

/** Map legacy traffic aliases (`moped`/`bicycle`) to their moving rider Blender variants. */
export function movingBlenderVariant(variant: ParkedVariant): MovingTrafficVariant {
  if (variant === 'moped') return 'moped-rider'
  if (variant === 'moped-yellow') return 'moped-yellow-rider'
  if (variant === 'bicycle') return 'bicycle-rider'
  if (variant === 'bicycle-red') return 'bicycle-red-rider'
  return variant as MovingTrafficVariant
}

/** Models face +Y, Z up. Uses Blender GLBs for parked & moving traffic with procedural fallback while streaming. */
export function roadVehicleParts(kind: RoadVehicleKind | ParkedVariant, detail: RoadVehicleDetail = 'high', mode: 'still' | 'traffic' | 'parked' = 'still', plateSeed?: string | number, city?: CityStyle) {
  const variant = kind === 'car' ? 'suv' : kind === 'bus' ? 'bus-orange' : kind === 'bike' ? 'bicycle' : kind === 'scooter' ? 'moped' : kind
  if (mode === 'parked') {
    const parts = parkedModelParts(variant, detail, false, plateSeed, city)
    if (parts) return parts
  }
  if (mode === 'traffic') {
    const movingVariant = movingBlenderVariant(variant)
    const parts = parkedModelParts(movingVariant, detail, true, plateSeed, city)
    if (parts) return parts
  }
  const paintOption = VEHICLE_PAINTS[variant]
  const base = paintOption?.body ?? variant
  const paint = paintOption?.color ?? ({
    sedan: mode === 'parked' ? 0xdce5ed : 0x148da3, suv: mode === 'parked' ? 0x3a716b : 0x146ba1, 'bus-orange': 0xf47726, 'bus-mosaic': 0xb91b32,
    moped: 0x14bcaa, bicycle: 0xffbb09, 'box-truck': 0xeef0f3, flatbed: 0xf6ad16,
    taxi: 0x20a574, mpv: 0xf0f1ec, minivan: 0xe4e6eb, offroad: 0xb79f7f, mixer: 0xf1f3f5,
    'bus-red': 0xdf3444, 'moped-rider': 0xe94339, 'bicycle-rider': 0x259bde,
  } as Partial<Record<ParkedVariant, number>>)[base]
  const kit = new VehicleKit(detail, paint, mode === 'traffic')
  if (base === 'sedan' || base === 'taxi') buildFastback(kit)
  else if (['suv', 'mpv', 'minivan', 'offroad'].includes(base)) buildRoadCar(kit)
  else if (base.startsWith('bus-')) buildRoadBus(kit, variant === 'bus-mosaic')
  else if (['box-truck', 'flatbed', 'mixer'].includes(base)) buildRoadTruck(kit, base !== 'flatbed')
  else buildRoadCycle(kit, base.startsWith('bicycle'), mode === 'parked')
  const parts = kit.finish()
  if (base.startsWith('bus-') && city && normalizeCityStyle(city) !== 'guangzhou') {
    for (const { material } of parts) {
      const override = paintForMaterial(variant as ParkedVariant, material.name, city)
      if (override !== undefined) material.color.setHex(override)
    }
  }
  if (base === 'sedan' || base === 'taxi') {
    // Include projecting lenses and grille trim in the published length without moving the axles.
    for (const { geometry } of parts) {
      const p = geometry.attributes.position
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i)
        const inset = y > 0 ? .003 : .015
        p.setY(i, y - Math.sign(y) * inset * THREE.MathUtils.smoothstep(Math.abs(y), 1.94, 2.5))
      }
    }
  }
  if (mode === 'parked') for (const { material } of parts) material.emissiveIntensity = 0
  return parts
}

export function buildParkedVehicle(mod: Extract<Module, { type: 'parked-vehicle' }>, ctx: ModuleContext) {
  const group = new THREE.Group()
  const city = normalizeCityStyle(ctx.data.cityStyle ?? ctx.data.city)
  group.userData.vehicleCityStyle = city
  if (parkedModelReady(mod.cfg.variant, ctx.detail ?? 'high')) group.name = 'blender-parked-vehicle'
  for (const { geometry, material } of roadVehicleParts(mod.cfg.variant, ctx.detail, 'parked', mod.id, city)) {
    const mesh = new THREE.Mesh(geometry, ownedMaterial(ctx, material))
    mesh.rotation.z = -Math.PI / 2
    mesh.position.set((mod.w - 1) / 2, (mod.d - 1) / 2, 0)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  return placeLocal(group, mod)
}
