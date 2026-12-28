// Blender 5.3 exit canopy & portal loader for Web (`game/`).
//
// Serves the same 30 Blender-authored exit models promoted to Unity from
// `game/public/exits/{high,balanced,low}/` as Z-up, material-merged, Draco-compressed
// GLBs. Keeps runtime concrete wellway pads (`exit-concrete-base`), attached lift
// bays, and live bilingual station/exit header signage procedural while replacing
// the static head-house canopy/threshold geometry with the canonical Blender mesh.
//
// In headless Node unit tests (`typeof window === 'undefined'`), `tryBuildBlenderExitShell`
// returns `null` so synchronous procedural tests stay intact.

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import type { ModelDetail } from './detailPolicy.ts'
import { cityStyleFor, isReferenceCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import { EXIT_LENGTH_PIVOT } from '../sim/exits.ts'
import type { ModelMaterials, ModuleContext } from './models/PieceBuilder.ts'
import { ownedMaterial } from './models/PieceBuilder.ts'

const EXITS_BASE_URL = './exits/'
const DRACO_DECODER_PATH = './draco/'

type ReadyListener = () => void

interface BlenderExitTemplate {
  slug: string
  root: THREE.Group
  canonicalBays: number
  canonicalWidth: number
  ownedMaterials: THREE.Material[]
  ownedTextures: THREE.Texture[]
  ownedGeometries: THREE.BufferGeometry[]
}

export function resolveBlenderExitSlug(
  cityStyle: CityStyle | undefined,
  covered: boolean,
  bays: number,
): { slug: string; canonicalBays: number } {
  const clampedBays = Math.max(1, Math.min(4, Math.round(bays || 2)))
  if (!covered) {
    const b = Math.max(1, Math.min(3, clampedBays))
    return { slug: `exit-uncovered-${b}`, canonicalBays: b }
  }
  const entrance = cityStyleFor(cityStyle).entrance
  if (isReferenceCityStyle(entrance)) {
    return { slug: `city-exit-${entrance}-${clampedBays}`, canonicalBays: clampedBays }
  }
  if (entrance === 'guangzhou') {
    const b = Math.max(1, Math.min(3, clampedBays))
    return { slug: b === 2 ? 'exit' : `exit-covered-${b}`, canonicalBays: b }
  }
  return { slug: `city-exit-${entrance}`, canonicalBays: 2 }
}

function collectTemplateResources(root: THREE.Group): {
  ownedMaterials: THREE.Material[]
  ownedTextures: THREE.Texture[]
  ownedGeometries: THREE.BufferGeometry[]
} {
  const mats = new Set<THREE.Material>()
  const texs = new Set<THREE.Texture>()
  const geos = new Set<THREE.BufferGeometry>()
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    if (o.geometry) geos.add(o.geometry)
    const list = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of list) {
      if (!m) continue
      mats.add(m)
      const std = m as THREE.MeshStandardMaterial
      for (const t of [std.map, std.emissiveMap, std.normalMap, std.roughnessMap, std.metalnessMap, std.alphaMap]) {
        if (t) texs.add(t)
      }
    }
  })
  return {
    ownedMaterials: [...mats],
    ownedTextures: [...texs],
    ownedGeometries: [...geos],
  }
}

function disposeTemplate(t: BlenderExitTemplate): void {
  for (const g of t.ownedGeometries) g.dispose()
  for (const m of t.ownedMaterials) m.dispose()
  for (const tx of t.ownedTextures) tx.dispose()
}

class BlenderExitAssetStore {
  private loader: GLTFLoader | null = null
  private draco: DRACOLoader | null = null
  private tiers = new Map<ModelDetail, Map<string, BlenderExitTemplate>>()
  private inflight = new Map<string, Promise<BlenderExitTemplate | null>>()
  private failed = new Set<string>()
  private listeners = new Set<ReadyListener>()

  canFetchInBrowser(): boolean {
    return typeof window !== 'undefined' && typeof fetch === 'function'
  }

  private getLoader(): GLTFLoader {
    if (!this.loader) {
      this.loader = new GLTFLoader()
      this.draco = new DRACOLoader()
      this.draco.setDecoderPath(DRACO_DECODER_PATH)
      this.loader.setDRACOLoader(this.draco)
    }
    return this.loader
  }

  subscribe(listener: ReadyListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    for (const fn of this.listeners) fn()
  }

  getPart(detail: ModelDetail, slug: string): BlenderExitTemplate | undefined {
    return this.tiers.get(detail)?.get(slug)
  }

  ensurePart(detail: ModelDetail, slug: string, canonicalBays: number): Promise<BlenderExitTemplate | null> {
    const existing = this.tiers.get(detail)?.get(slug)
    if (existing) return Promise.resolve(existing)
    if (!this.canFetchInBrowser()) return Promise.resolve(null)
    const key = `${detail}/${slug}`
    if (this.failed.has(key)) return Promise.resolve(null)
    let promise = this.inflight.get(key)
    if (!promise) {
      const url = `${EXITS_BASE_URL}${detail}/${slug}.glb`
      promise = new Promise<BlenderExitTemplate | null>((resolve) => {
        this.getLoader().load(
          url,
          (gltf) => {
            const root = gltf.scene
            root.updateMatrixWorld(true)
            const res = collectTemplateResources(root)
            const template: BlenderExitTemplate = {
              slug,
              root,
              canonicalBays,
              canonicalWidth: canonicalBays + 2,
              ...res,
            }
            let tierMap = this.tiers.get(detail)
            if (!tierMap) {
              tierMap = new Map()
              this.tiers.set(detail, tierMap)
            }
            tierMap.set(slug, template)
            this.inflight.delete(key)
            this.notify()
            resolve(template)
          },
          undefined,
          () => {
            this.failed.add(key)
            this.inflight.delete(key)
            resolve(null)
          },
        )
      })
      this.inflight.set(key, promise)
    }
    return promise
  }

  releaseOtherTiers(keep: ModelDetail): void {
    for (const [tier, map] of [...this.tiers.entries()]) {
      if (tier === keep) continue
      for (const tmpl of map.values()) disposeTemplate(tmpl)
      this.tiers.delete(tier)
    }
  }
}

export const blenderExitStore = new BlenderExitAssetStore()

export function subscribeBlenderExits(listener: ReadyListener): () => void {
  return blenderExitStore.subscribe(listener)
}

export function releaseOtherBlenderExitTiers(keep: ModelDetail): void {
  blenderExitStore.releaseOtherTiers(keep)
}

export function preloadBlenderExitsForCity(
  detail: ModelDetail,
  cityStyle: CityStyle | undefined,
): Promise<void> {
  if (!blenderExitStore.canFetchInBrowser()) return Promise.resolve()
  const entries = new Map<string, number>()
  for (const bays of [1, 2, 3, 4]) {
    const cov = resolveBlenderExitSlug(cityStyle, true, bays)
    entries.set(cov.slug, cov.canonicalBays)
    const unc = resolveBlenderExitSlug(cityStyle, false, bays)
    entries.set(unc.slug, unc.canonicalBays)
  }
  return Promise.all([...entries.entries()].map(([slug, b]) => blenderExitStore.ensurePart(detail, slug, b)))
    .then(() => undefined)
}

function bindSharedMaterial(
  mat: THREE.Material,
  mats: ModelMaterials,
  ctx: ModuleContext,
): THREE.Material {
  const name = (mat.name || '').trim()
  if (name === 'glass') return mats.glass
  if (name === 'steel') return mats.steel
  if (name === 'darkSteel') return mats.darkSteel
  if (name === 'glow') return mats.glow
  if (name === 'exitRed') return mats.exitRed
  if (name === 'blue') return mats.blue
  if (name === 'black') return mats.black
  if (name === 'white') return mats.white
  return ownedMaterial(ctx, mat.clone())
}

export interface BlenderExitMountOptions {
  ctx: ModuleContext
  cityStyle: CityStyle | undefined
  covered: boolean
  bays: number
  targetCentreX: number
  targetWidth: number
  lengthScale: number
  detail: ModelDetail
  bindHeaderTexture: (width: number, height: number) => THREE.CanvasTexture
  bindNanjingPortalLabel?: () => THREE.CanvasTexture | null
}

/**
 * Try to instantiate a cached Blender 5.3 exit shell (canopy, glazing, portal,
 * signage, and threshold steps) scaled to the exit's span & stretched length.
 * Returns `null` in Node tests or before the Draco GLB finishes loading (also
 * kicking off an async preload in browsers so `ModuleSystem` can hot-swap it).
 */
export function tryBuildBlenderExitShell(opts: BlenderExitMountOptions): THREE.Group | null {
  if (!blenderExitStore.canFetchInBrowser()) return null
  const { slug, canonicalBays } = resolveBlenderExitSlug(opts.cityStyle, opts.covered, opts.bays)
  const tmpl = blenderExitStore.getPart(opts.detail, slug)
  if (!tmpl) {
    void blenderExitStore.ensurePart(opts.detail, slug, canonicalBays)
    return null
  }

  const clone = tmpl.root.clone(true)
  const canonicalCentreX = (tmpl.canonicalBays - 1) * 0.5
  const scaleX = tmpl.canonicalWidth > 0 ? opts.targetWidth / tmpl.canonicalWidth : 1
  const scaleY = opts.lengthScale || 1

  const wrapper = new THREE.Group()
  wrapper.name = 'blender-exit-shell'
  wrapper.userData.blenderExitSlug = slug
  wrapper.position.set(
    opts.targetCentreX - canonicalCentreX * scaleX,
    EXIT_LENGTH_PIVOT * (1 - scaleY),
    0,
  )
  wrapper.scale.set(scaleX, scaleY, 1)
  wrapper.add(clone)

  // Keep the three 300 mm granite flood treads unstretched along Y (parity with Unity FitExitPrefab).
  if (scaleY !== 1) {
    const threshold = clone.getObjectByName('exit-threshold')
    if (threshold) threshold.scale.y /= scaleY
  }

  // Bind shared station materials and repaint live bilingual entrance signage.
  const clonedMatCache = new Map<THREE.Material, THREE.Material>()
  const headerCache = new Map<string, THREE.MeshBasicMaterial>()
  let nanjingPortalMat: THREE.MeshBasicMaterial | null | undefined

  clone.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const n = o.name.toLowerCase()
    const isPrimarySign = n.includes('entrance-sign') || n.includes('rooftop-front-sign') || n.includes('rooftop-side-sign')
    if (isPrimarySign) {
      o.geometry.computeBoundingBox()
      const size = new THREE.Vector3()
      o.geometry.boundingBox?.getSize(size)
      const pw = Math.max(0.5, (size.x > size.y ? size.x : size.y) * (size.x > size.y ? scaleX : scaleY))
      const ph = Math.max(0.25, size.z)
      const key = `${pw.toFixed(2)}x${ph.toFixed(2)}`
      let headerMat = headerCache.get(key)
      if (!headerMat) {
        // Exported exit sign UVs have v=1 at physical top (+Z) and v=0 at bottom (-Z),
        // matching Three.js CanvasTexture's default flipY=true orientation.
        const map = opts.bindHeaderTexture(pw, ph)
        headerMat = ownedMaterial(opts.ctx, new THREE.MeshBasicMaterial({ map }))
        headerCache.set(key, headerMat)
      }
      o.material = headerMat
      o.renderOrder = 1
      return
    }
    if (n.startsWith('nanjing-portal-live-label') && opts.bindNanjingPortalLabel) {
      if (nanjingPortalMat === undefined) {
        const map = opts.bindNanjingPortalLabel()
        nanjingPortalMat = map ? ownedMaterial(opts.ctx, new THREE.MeshBasicMaterial({ transparent: true, map })) : null
      }
      if (nanjingPortalMat) {
        o.material = nanjingPortalMat
        o.renderOrder = 1
        return
      }
    }
    const mapOne = (m: THREE.Material) => {
      let bound = clonedMatCache.get(m)
      if (!bound) {
        bound = bindSharedMaterial(m, opts.ctx.mats, opts.ctx)
        clonedMatCache.set(m, bound)
      }
      return bound
    }
    o.material = Array.isArray(o.material) ? o.material.map(mapOne) : mapOne(o.material)
  })

  return wrapper
}
