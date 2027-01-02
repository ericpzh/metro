import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  MOVING_TRAFFIC_VARIANTS,
  paintForMaterial,
  vehicleBody,
  hasVehicleMesh,
  type ParkedVariant,
} from '../sim/parkedVehicles.ts'
import type { CityStyle } from '../sim/cityStyles.ts'
import type { ModelDetail } from './detailPolicy.ts'
import { streetReflections } from './models/pieces/vehicles/VehicleKit.ts'
import { createLicensePlateTexture } from './licensePlate.ts'

type Part = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
const templates = new Map<string, Part[]>()
const moving = new Map<string, Part[]>()
const atlases = new Map<string, Promise<THREE.Texture>>()
const loads = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()

/**
 * On sedan & SUV Blender models, `amber` colors brake calipers inside the wheels;
 * on box-truck models, `amber` is shared by the painted steel side underride guard.
 * Keep those metallic/painted parts non-emissive at dusk/night.
 */
export function vehicleAmberIsNonEmissive(variant: string): boolean {
  return (
    variant === 'sedan' || variant === 'sedan-red' ||
    variant === 'suv' || variant === 'suv-blue' ||
    variant === 'box-truck' || variant === 'box-truck-orange'
  )
}

export function subscribeBlenderVehicles(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function mergeStaticGroup(group: Part[]): Part {
  if (group.length === 1) {
    const geometry = group[0]!.geometry.clone()
    delete geometry.userData.axle
    return { material: group[0]!.material, geometry }
  }
  const hasUv = group.every(p => !!p.geometry.attributes.uv)
  const sources = group.map(p => {
    if (hasUv || !p.geometry.attributes.uv) return p.geometry
    const copy = p.geometry.clone()
    copy.deleteAttribute('uv')
    return copy
  })
  const merged = mergeGeometries(sources)
  for (let i = 0; i < sources.length; i++) {
    if (sources[i] !== group[i]!.geometry) sources[i]!.dispose()
  }
  if (!merged) {
    const fallback = group[0]!.geometry.clone()
    delete fallback.userData.axle
    return { material: group[0]!.material, geometry: fallback }
  }
  delete merged.userData.axle
  return { material: group[0]!.material, geometry: merged }
}

// pack.mjs bakes world transforms, Z up and metre units. Unity reads the
// same buffers. Each placed module owns its copies, including the material.
export async function registerParkedModel(key: string, bytes: ArrayBuffer) {
  const gltf = await new GLTFLoader().parseAsync(bytes, '')
  const variant = key.split('/')[1]!
  let atlas: THREE.Texture | undefined
  if (variant.endsWith('-rider') && typeof window !== 'undefined') {
    let task = atlases.get(variant)
    if (!task) {
      task = new THREE.TextureLoader().loadAsync('./vehicles/' + variant + '.png')
      atlases.set(variant, task)
    }
    try {
      atlas = await task
    } catch (error) {
      atlases.delete(variant)
      throw error
    }
    atlas.colorSpace = THREE.SRGBColorSpace
    atlas.userData.sharedVehicleAtlas = true
  }
  const parts: Part[] = []
  gltf.scene.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return
    const material = mesh.material as THREE.MeshStandardMaterial
    if (mesh.userData.axle) mesh.geometry.userData.axle = mesh.userData.axle
    if (material.name === 'rider' && atlas) {
      material.map = atlas
      // Runtime UVs are in glTF orientation.
      atlas.flipY = false
    }
    material.emissiveIntensity = 0
    if (['paint', 'pale', 'accent', 'contrast', 'glass'].includes(material.name)) material.onBeforeCompile = streetReflections
    parts.push({ geometry: mesh.geometry, material })
  })
  if (!parts.length) throw new Error('No geometry in ' + key)
  moving.set(key, parts)
  const hasAxleSplit = parts.some(p => !!p.geometry.userData.axle)
  if (hasAxleSplit) {
    const groups = new Map<string, Part[]>()
    for (const part of parts) {
      const group = groups.get(part.material.name) ?? []
      group.push(part)
      groups.set(part.material.name, group)
    }
    templates.set(key, Array.from(groups.values(), mergeStaticGroup))
  } else {
    templates.set(key, parts)
  }
  for (const notify of listeners) notify()
}

export function preloadParkedModel(variant: ParkedVariant, detail: ModelDetail) {
  const key = detail + '/' + vehicleBody(variant)
  if (!hasVehicleMesh(variant, detail) || templates.has(key) || typeof window === 'undefined') return Promise.resolve()
  let load = loads.get(key)
  if (!load) {
    load = fetch('./vehicles/' + key + '.glb').then(async response => {
      if (!response.ok) throw new Error(response.statusText)
      await registerParkedModel(key, await response.arrayBuffer())
    }).catch(error => {
      loads.delete(key)
      console.warn('Using procedural parked vehicle', key, error)
    })
    loads.set(key, load)
  }
  return load
}

/** Preload all 14 unique Blender base meshes used by live moving traffic for `detail`. */
export function preloadMovingFleet(detail: ModelDetail) {
  if (typeof window === 'undefined') return Promise.resolve()
  const bodies = new Set<ParkedVariant>()
  for (const variant of MOVING_TRAFFIC_VARIANTS) bodies.add(vehicleBody(variant))
  return Promise.all(Array.from(bodies, body => preloadParkedModel(body, detail))).then(() => undefined)
}

export function parkedModelReady(variant: ParkedVariant, detail: ModelDetail) {
  return templates.has(detail + '/' + vehicleBody(variant))
}

export function parkedModelParts(variant: ParkedVariant, detail: ModelDetail, rolling = false, plateSeed?: string | number, city?: CityStyle) {
  const parts = (rolling ? moving : templates).get(detail + '/' + vehicleBody(variant))
  if (!parts) {
    void preloadParkedModel(variant, detail)
    return undefined
  }
  const isBicycle = variant.startsWith('bicycle')
  const nonEmissiveAmber = vehicleAmberIsNonEmissive(variant)
  return parts.map(part => {
    const material = part.material.clone()
    material.onBeforeCompile = part.material.onBeforeCompile
    const color = paintForMaterial(variant, material.name, city)
    if (color !== undefined) material.color.setHex(color)
    if (material.name === 'plate') {
      const tex = createLicensePlateTexture(variant, plateSeed, city)
      if (tex) {
        material.map = tex
        material.color.setHex(0xffffff)
        material.needsUpdate = true
      }
    }
    const geometry = part.geometry.clone()
    if (rolling) {
      const axle = part.geometry.userData.axle
      if (axle) {
        geometry.translate(0, -axle.y, -axle.radius)
        geometry.userData.axle = { y: axle.y, radius: axle.radius }
      }
      if (!isBicycle) {
        if (material.name === 'tail' || material.name === 'lamp') {
          material.emissive.copy(material.color)
          material.emissiveIntensity = material.name === 'lamp' ? 1.35 : .55
        } else if (material.name === 'amber' && !nonEmissiveAmber) {
          material.emissive.copy(material.color)
          material.emissiveIntensity = 0
        }
      }
    } else {
      delete geometry.userData.axle
    }
    return { geometry, material }
  })
}
