// Centralized equipment contact-shadow manager.
//
// Single source of truth for floor contact-shadow eligibility, build-time exact
// top-down XY projection (across every model variant, size, rotation, in-cell
// offset, and city style), and feathered quad sizing.
//
// Every eligible floor-standing model captures its exact local-space top-down
// projection once at module build time (before static batching merges child
// meshes). Tall/cantilevered poles and walkthrough turnstiles project their
// ground-contact base so overhead bars, banners, and open lanes do not darken
// clear walkways; every other eligible model projects its full top-down
// geometry regardless of size.

import * as THREE from 'three'
import { isTwoWheelerVariant } from '../sim/parkedVehicles.ts'
import { isCeilingHung, isWallMounted } from '../sim/placement.ts'
import type { Module } from '../sim/types.ts'

export const CONTACT_SHADOW_QUAD_SIZE = 1.24
export const CONTACT_SHADOW_LIFT_Z = 0.012
export const CONTACT_SHADOW_TIGHT_PAD = 0.12
export const CONTACT_SHADOW_STANDARD_PAD = 0.35
export const CONTACT_SHADOW_COMPACT_MAX_SPAN = 1.1

const GUIDEPOST_FOOT_NAMES: readonly string[] = [
  'guide-triangular-base',
  'beijing-guide-base',
  'shanghai-guide-mast',
  'shenzhen-guide-grey-column',
  'chengdu-guide-triangular-base',
  'chongqing-guide-round-shaft',
  'wuhan-guide-square-shaft',
  'nanjing-guide-white-pylon',
  'hangzhou-guide-plinth',
  'tianjin-guide-plinth',
  'xian-guide-plinth',
  'zhengzhou-guide-plinth',
]

const TIGHT_SHADOW_TYPES = new Set<Module['type']>([
  'pillar',
  'gate',
  'bench',
  'shelf',
  'bin',
  'extinguisher',
  'sink',
  'tvm',
  'vending',
  'desk',
  'metal-detector',
  'checkout',
  'cubicle',
  'tunnel-fixture',
])

const EXCLUDED_SHADOW_SUBTREE_NAMES = new Set<string>([
  'preview-direction-arrow',
])

export type ContactShadowBlob = [number, number, number, number, number?, number?]

export interface ContactShadowFootprint {
  /** Exact local-space top-down XY projection bounds relative to the module root. */
  readonly localBounds: THREE.Box3
  /** True when the projection came from a dedicated ground-contact base submesh. */
  readonly fromFoot: boolean
}

export interface ContactShadowSpec {
  readonly key: string
  readonly levelZ: number
  readonly ground: number | undefined
  readonly blob: ContactShadowBlob
}

/** Contact-blob fallback radius per module; 0 excludes the family from floor shadows. */
export function blobRadius(target: Module['type'] | Module): number {
  if (typeof target !== 'string') {
    if (target.type === 'exit' && target.cfg.style === 'virtual') return blobRadius('guidepost')
    return blobRadius(target.type)
  }
  switch (target) {
    case 'roof': return 0
    // Fence panels are thin or open; a filled footprint darkens the whole aisle.
    case 'fence':
    case 'door':
    case 'court': return 0
    // Flush floor decoration must not cast an equipment contact blob over itself.
    case 'tactile':
    case 'floor-mark':
    case 'exit-light':
    case 'track':
    case 'platform-edge':
    case 'psd-end': // Fixed infill and elevated covers belong to the PSD, without floor blobs.
    case 'escalator':
    case 'walkway':
    case 'stair':
    case 'sidewalk': // Raised paving is a floor finish, never equipment.
    case 'lawn':
    case 'road':
    case 'parking-lot':
      return 0
    case 'tree': return 0.4
    case 'guidepost': return 0.5
    case 'exit':
    case 'lift':
      return 1.5
    case 'shop':
    case 'booth':
    case 'retail':
    case 'billboard':
    // Wall/ceiling pieces and rooms do not cast a floor equipment contact blob.
    case 'glass':
    case 'mirror':
    case 'calligraphy':
    case 'linemap':
    case 'sign':
    case 'tv':
      return 0
    default:
      return 0.8
  }
}

/** True when a placed module casts an equipment floor contact shadow. */
export function isContactShadowEligible(mod: Module): boolean {
  if (isCeilingHung(mod) || isWallMounted(mod)) return false
  return blobRadius(mod) > 0
}

/** Foot submesh names for cantilevered poles, pylons, and walkthrough gates. */
export function footSubmeshNamesFor(mod: Module): readonly string[] | undefined {
  switch (mod.type) {
    case 'gate': return ['gate-plinth']
    case 'hanger': return ['hanger-base']
    case 'cctv': return ['cctv-post-base']
    case 'traffic-light': return ['traffic-light-base']
    case 'street-lamp': return ['street-lamp-base']
    case 'rail-signal': return ['signal-concrete-base']
    case 'guidepost': return GUIDEPOST_FOOT_NAMES
    case 'exit': return mod.cfg.style === 'virtual' ? GUIDEPOST_FOOT_NAMES : undefined
    default: return undefined
  }
}

/** Symmetric feather padding around the projected footprint for this model. */
export function contactShadowPadding(mod: Module, width: number, depth: number, fromFoot: boolean): number {
  if (TIGHT_SHADOW_TYPES.has(mod.type)) return CONTACT_SHADOW_TIGHT_PAD
  if (mod.type === 'parked-vehicle' && isTwoWheelerVariant(mod.cfg.variant)) return CONTACT_SHADOW_TIGHT_PAD
  if (fromFoot) return CONTACT_SHADOW_STANDARD_PAD
  return Math.max(width, depth) <= CONTACT_SHADOW_COMPACT_MAX_SPAN
    ? CONTACT_SHADOW_TIGHT_PAD
    : CONTACT_SHADOW_STANDARD_PAD
}

const _invRoot = new THREE.Matrix4()
const _rel = new THREE.Matrix4()
const _inst = new THREE.Matrix4()
const _instRel = new THREE.Matrix4()
const _corner = new THREE.Vector3()
const _vertex = new THREE.Vector3()

/**
 * True when the upper-left 3x3 of `m` maps each basis axis onto a single
 * coordinate axis (translation, scale, and 90° rotations). In that common case
 * projecting the 8 corners of `geometry.boundingBox` is mathematically identical
 * to projecting every vertex.
 */
function isAxisAligned3x3(m: THREE.Matrix4): boolean {
  const e = m.elements
  for (let col = 0; col < 3; col++) {
    const a = Math.abs(e[col * 4])
    const b = Math.abs(e[col * 4 + 1])
    const c = Math.abs(e[col * 4 + 2])
    let nonZero = 0
    if (a > 1e-5) nonZero++
    if (b > 1e-5) nonZero++
    if (c > 1e-5) nonZero++
    if (nonZero > 1) return false
  }
  return true
}

function expandBoxByBBox(target: THREE.Box3, bbox: THREE.Box3, matrix: THREE.Matrix4): void {
  const min = bbox.min
  const max = bbox.max
  for (let c = 0; c < 8; c++) {
    _corner.set(
      (c & 1) === 0 ? min.x : max.x,
      (c & 2) === 0 ? min.y : max.y,
      (c & 4) === 0 ? min.z : max.z,
    ).applyMatrix4(matrix)
    target.expandByPoint(_corner)
  }
}

function expandBoxByGeometry(target: THREE.Box3, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
  const pos = geometry.attributes.position as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined
  if (!pos || pos.count === 0) return
  if (isAxisAligned3x3(matrix)) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
      expandBoxByBBox(target, geometry.boundingBox, matrix)
      return
    }
  }
  for (let i = 0; i < pos.count; i++) {
    _vertex.fromBufferAttribute(pos, i).applyMatrix4(matrix)
    target.expandByPoint(_vertex)
  }
}

/**
 * Measure the exact top-down local-space projection of `source` expressed in
 * `root`'s coordinate frame. Handles nested groups, rotated meshes, and
 * `InstancedMesh`es while ignoring hidden subtrees and non-shadow helpers.
 */
function measureLocalProjection(
  root: THREE.Object3D,
  source: THREE.Object3D,
  excludeExitLiftBay: boolean,
): THREE.Box3 {
  root.updateWorldMatrix(true, true)
  _invRoot.copy(root.matrixWorld).invert()
  const localBox = new THREE.Box3()

  const visit = (node: THREE.Object3D): void => {
    if (!node.visible) return
    if (EXCLUDED_SHADOW_SUBTREE_NAMES.has(node.name)) return
    if (excludeExitLiftBay && (node.name === 'exit-elevator-bay' || typeof node.userData.exitLiftId === 'string')) {
      return
    }
    if (node instanceof THREE.Mesh && node.geometry) {
      _rel.multiplyMatrices(_invRoot, node.matrixWorld)
      if (node instanceof THREE.InstancedMesh) {
        const count = node.count
        if (count > 0) {
          for (let i = 0; i < count; i++) {
            node.getMatrixAt(i, _inst)
            _instRel.multiplyMatrices(_rel, _inst)
            expandBoxByGeometry(localBox, node.geometry, _instRel)
          }
        }
      } else {
        expandBoxByGeometry(localBox, node.geometry, _rel)
      }
    }
    for (let i = 0; i < node.children.length; i++) {
      visit(node.children[i]!)
    }
  }

  visit(source)
  return localBox
}

function findFootObject(root: THREE.Object3D, names: readonly string[]): THREE.Object3D | undefined {
  for (let i = 0; i < names.length; i++) {
    const found = root.getObjectByName(names[i]!)
    if (found) return found
  }
  return undefined
}

/**
 * Centralized manager for build-time contact-shadow projection capture and
 * world-space shadow quad calculation across all module types, variants, and sizes.
 */
export class ContactShadowManager {
  /**
   * Capture and cache the exact local-space top-down shadow projection on `group`
   * immediately after the model is built and before static batching merges meshes.
   */
  captureModelProjection(mod: Module, group: THREE.Object3D): ContactShadowFootprint | null {
    if (group.userData.surfaceTile === true) return null
    if (!isContactShadowEligible(mod)) return null
    if (mod.type === 'tree') return null

    const footNames = footSubmeshNamesFor(mod)
    const foot = footNames ? findFootObject(group, footNames) : undefined
    const source = foot ?? group
    const fromFoot = foot !== undefined
    const excludeExitLiftBay = mod.type === 'exit' && !fromFoot

    const localBounds = measureLocalProjection(group, source, excludeExitLiftBay)
    if (localBounds.isEmpty()) return null

    const footprint: ContactShadowFootprint = { localBounds, fromFoot }
    group.userData.contactShadowFootprint = footprint
    group.userData.contactShadowLocalBounds = localBounds
    group.userData.contactShadowBounds = localBounds.clone().applyMatrix4(group.matrixWorld)
    group.userData.contactShadowBase = fromFoot
    return footprint
  }

  /**
   * Compute the instanced shadow quad specification for `mod` from its captured
   * build-time top-down projection. Automatically updates world bounds when a
   * retained root is translated or rotated in place.
   */
  computeContactBlob(
    mod: Module,
    group: THREE.Object3D,
    ground: number | undefined,
  ): ContactShadowSpec | null {
    if (group.userData.surfaceTile === true) return null
    const r = isCeilingHung(mod) || isWallMounted(mod) ? 0 : blobRadius(mod)
    if (r <= 0) return null

    const z = mod.z + 1 + CONTACT_SHADOW_LIFT_Z
    const [ox, oy] = mod.railOffset ?? [0, 0]
    if (mod.type === 'tree') {
      return {
        key: `${mod.z}|${ground ?? 'x'}`,
        levelZ: mod.z,
        ground,
        blob: [mod.x + 0.5 + ox, mod.y + 0.5 + oy, z, r],
      }
    }

    let footprint = group.userData.contactShadowFootprint as ContactShadowFootprint | undefined
    if (!footprint) {
      const localBounds = group.userData.contactShadowLocalBounds as THREE.Box3 | undefined
      if (localBounds && !localBounds.isEmpty()) {
        footprint = { localBounds, fromFoot: group.userData.contactShadowBase === true }
        group.userData.contactShadowFootprint = footprint
      } else {
        footprint = this.captureModelProjection(mod, group) ?? undefined
      }
    }

    let blob: ContactShadowBlob = [mod.x + 0.5 + ox, mod.y + 0.5 + oy, z, r]
    if (footprint && !footprint.localBounds.isEmpty()) {
      group.updateWorldMatrix(true, false)
      const bounds = footprint.localBounds.clone().applyMatrix4(group.matrixWorld)
      group.userData.contactShadowBounds = bounds
      const yaw = group.rotation.z
      const angled = Math.abs(Math.sin(yaw * 2)) > 1e-4
      if (angled) {
        const width = footprint.localBounds.max.x - footprint.localBounds.min.x
        const depth = footprint.localBounds.max.y - footprint.localBounds.min.y
        if (Number.isFinite(width + depth) && width > 1e-4 && depth > 1e-4) {
          const padding = contactShadowPadding(mod, width, depth, footprint.fromFoot)
          const center = _corner.set(
            (footprint.localBounds.min.x + footprint.localBounds.max.x) / 2,
            (footprint.localBounds.min.y + footprint.localBounds.max.y) / 2,
            0,
          ).applyMatrix4(group.matrixWorld)
          blob = [
            center.x,
            center.y,
            z,
            (width + padding) / CONTACT_SHADOW_QUAD_SIZE,
            (depth + padding) / CONTACT_SHADOW_QUAD_SIZE,
            yaw,
          ]
        }
      } else {
        const width = bounds.max.x - bounds.min.x
        const depth = bounds.max.y - bounds.min.y
        if (Number.isFinite(width + depth) && width > 1e-4 && depth > 1e-4) {
          const padding = contactShadowPadding(mod, width, depth, footprint.fromFoot)
          blob = [
            (bounds.min.x + bounds.max.x) / 2,
            (bounds.min.y + bounds.max.y) / 2,
            z,
            (width + padding) / CONTACT_SHADOW_QUAD_SIZE,
            (depth + padding) / CONTACT_SHADOW_QUAD_SIZE,
          ]
        }
      }
    }

    return {
      key: `${mod.z}|${ground ?? 'x'}`,
      levelZ: mod.z,
      ground,
      blob,
    }
  }
}
