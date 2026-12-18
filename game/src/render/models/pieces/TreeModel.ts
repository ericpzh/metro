import * as THREE from 'three'
import ashFull from '../../../assets/trees/street-ash.json' with { type: 'json' }
import ashLod from '../../../assets/trees/street-ash-lod.json' with { type: 'json' }
import ashFar from '../../../assets/trees/street-ash-far.json' with { type: 'json' }
import ashTallFull from '../../../assets/trees/street-ash-tall.json' with { type: 'json' }
import ashTallLod from '../../../assets/trees/street-ash-tall-lod.json' with { type: 'json' }
import ashTallFar from '../../../assets/trees/street-ash-tall-far.json' with { type: 'json' }
import oakFull from '../../../assets/trees/street-oak.json' with { type: 'json' }
import oakLod from '../../../assets/trees/street-oak-lod.json' with { type: 'json' }
import oakFar from '../../../assets/trees/street-oak-far.json' with { type: 'json' }
import camphorFull from '../../../assets/trees/street-camphor.json' with { type: 'json' }
import camphorLod from '../../../assets/trees/street-camphor-lod.json' with { type: 'json' }
import camphorFar from '../../../assets/trees/street-camphor-far.json' with { type: 'json' }
import aspenFull from '../../../assets/trees/street-aspen.json' with { type: 'json' }
import aspenLod from '../../../assets/trees/street-aspen-lod.json' with { type: 'json' }
import aspenFar from '../../../assets/trees/street-aspen-far.json' with { type: 'json' }
import pineFull from '../../../assets/trees/street-pine.json' with { type: 'json' }
import pineLod from '../../../assets/trees/street-pine-lod.json' with { type: 'json' }
import pineFar from '../../../assets/trees/street-pine-far.json' with { type: 'json' }
import blossomFull from '../../../assets/trees/street-blossom.json' with { type: 'json' }
import blossomLod from '../../../assets/trees/street-blossom-lod.json' with { type: 'json' }
import blossomFar from '../../../assets/trees/street-blossom-far.json' with { type: 'json' }
import mapleFull from '../../../assets/trees/street-maple.json' with { type: 'json' }
import mapleLod from '../../../assets/trees/street-maple-lod.json' with { type: 'json' }
import mapleFar from '../../../assets/trees/street-maple-far.json' with { type: 'json' }
import bushFull from '../../../assets/trees/street-bush.json' with { type: 'json' }
import bushLod from '../../../assets/trees/street-bush-lod.json' with { type: 'json' }
import bushFar from '../../../assets/trees/street-bush-far.json' with { type: 'json' }
import type { Module } from '../../../sim/types.ts'
import type { ModelDetail } from '../../detailPolicy.ts'
import { TREE_VARIANTS, treeSpec, treeVariant, type TreeLeafKind, type TreeVariant } from '../../../sim/trees.ts'
import { PieceBuilder, placeLocal, type ModelMaterials } from '../PieceBuilder.ts'

type MeshData = { position: number[]; normal: number[]; uv: number[]; index: number[] }
type TreeAssetBundle = {
  high: { branches: MeshData; leaves: MeshData }
  balanced: { branches: MeshData; leaves: MeshData }
  low: { branches: MeshData; leaves: MeshData }
}
type BuiltTreeGeometries = {
  branches: THREE.BufferGeometry
  leaves: THREE.BufferGeometry
}

const TREE_ASSETS: Record<TreeVariant, TreeAssetBundle> = {
  ash: { high: ashFull, balanced: ashLod, low: ashFar },
  'ash-tall': { high: ashTallFull, balanced: ashTallLod, low: ashTallFar },
  oak: { high: oakFull, balanced: oakLod, low: oakFar },
  camphor: { high: camphorFull, balanced: camphorLod, low: camphorFar },
  aspen: { high: aspenFull, balanced: aspenLod, low: aspenFar },
  pine: { high: pineFull, balanced: pineLod, low: pineFar },
  blossom: { high: blossomFull, balanced: blossomLod, low: blossomFar },
  maple: { high: mapleFull, balanced: mapleLod, low: mapleFar },
  bush: { high: bushFull, balanced: bushLod, low: bushFar },
}

const VARIANT_INDEX = new Map<TreeVariant, number>(TREE_VARIANTS.map((variant, index) => [variant, index]))

function geometry(data: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2))
  g.setIndex(data.index)
  g.computeBoundingBox()
  g.computeBoundingSphere()
  return g
}

const geometryCache = new Map<string, BuiltTreeGeometries>()
export function treeGeometriesFor(variant: TreeVariant, detail: ModelDetail): BuiltTreeGeometries {
  const key = `${detail}:${variant}`
  let cached = geometryCache.get(key)
  if (!cached) {
    const tierData = TREE_ASSETS[variant][detail]
    cached = {
      branches: geometry(tierData.branches),
      leaves: geometry(tierData.leaves),
    }
    geometryCache.set(key, cached)
  }
  return cached
}

/** Dispose cached tree geometries when switching LOD tiers so only the active tier stays resident. */
export function unloadTreeGeometries(detail?: ModelDetail): void {
  for (const [key, entry] of [...geometryCache.entries()]) {
    if (detail !== undefined && !key.startsWith(`${detail}:`)) continue
    entry.branches.dispose()
    entry.leaves.dispose()
    geometryCache.delete(key)
  }
}

let leafTextureOverrides: Partial<Record<TreeLeafKind, THREE.Texture>> | null = null

/** Headless asset exporters can inject decoded leaf textures before building trees. */
export function setTreeLeafTextures(overrides: Partial<Record<TreeLeafKind, THREE.Texture>> | null): void {
  leafTextureOverrides = overrides
}

/** Await full image load & decode for every leaf texture on `mats` so Web scenes and thumbnails draw foliage immediately. */
export async function preloadTreeLeafTextures(mats: ModelMaterials): Promise<void> {
  if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') return
  const seen = new Set<THREE.Texture>()
  const waits: Array<Promise<void>> = []
  const list = mats.treeVariantLeaves ?? (mats.treeLeaves ? [mats.treeLeaves] : [])
  for (const mat of list) {
    const tex = mat?.map
    if (!tex || seen.has(tex)) continue
    seen.add(tex)
    const img = tex.image as HTMLImageElement | undefined
    if (!img) continue
    waits.push(
      (async () => {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true })
            img.addEventListener('error', () => resolve(), { once: true })
          })
        }
        if (typeof img.decode === 'function') await img.decode().catch(() => {})
        tex.needsUpdate = true
      })(),
    )
  }
  await Promise.all(waits)
}

/** §5.8: offline EZ-Tree urban variants; two shared meshes per species, no generation or image decoding per placement. */
export class TreeModel extends PieceBuilder {
  readonly kind = 'tree'
  build(mod: Extract<Module, { type: 'tree' }>): THREE.Group {
    const variant = treeVariant(mod.cfg?.variant)
    const spec = treeSpec(variant)
    const geo = treeGeometriesFor(variant, this.detail)
    const index = VARIANT_INDEX.get(variant) ?? 0
    const group = new THREE.Group()

    const sharedBark =
      variant === 'ash' ? this.ctx.mats.treeBark : this.ctx.mats.treeVariantBark?.[index]
    const sharedLeaves =
      variant === 'ash' ? this.ctx.mats.treeLeaves : this.ctx.mats.treeVariantLeaves?.[index]

    if (sharedLeaves && leafTextureOverrides?.[spec.leaf] && sharedLeaves.map !== leafTextureOverrides[spec.leaf]) {
      sharedLeaves.map = leafTextureOverrides[spec.leaf]!
      sharedLeaves.needsUpdate = true
    }

    const bark =
      sharedBark ??
      this.ownedMaterial(new THREE.MeshStandardMaterial({ color: spec.barkColor, roughness: 1 }))
    const foliage =
      sharedLeaves ??
      this.ownedMaterial(
        new THREE.MeshStandardMaterial({
          map: leafTextureOverrides?.[spec.leaf] ?? null,
          color: variant === 'ash' ? 0x6c9449 : spec.leafTint,
          alphaTest: 0.5,
          side: THREE.DoubleSide,
          roughness: 1,
        }),
      )

    const trunk = new THREE.Mesh(geo.branches, bark)
    const crown = new THREE.Mesh(geo.leaves, foliage)
    trunk.name = 'tree-trunk'
    crown.name = 'tree-crown'
    trunk.userData.sharedGeometry = crown.userData.sharedGeometry = true
    trunk.userData.staticInstances = crown.userData.staticInstances = true
    group.add(trunk, crown)
    return placeLocal(group, mod)
  }
}
