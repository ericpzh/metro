import * as THREE from 'three'
import { outdoorSurfaceHidden } from '../sim/placement.ts'
import { isFlatOutdoorSurface, lawnVariant, sidewalkVariant } from '../sim/outdoorSurfaces.ts'
import type { LawnVariant, Module, SidewalkVariant, StationData } from '../sim/types.ts'
import type { ModelDetail } from './detailPolicy.ts'
import { StaticInstances } from './staticInstances.ts'
import { outdoorSurfaceClippedGeometry, outdoorSurfaceCoarseGeometry, outdoorSurfaceGeometry } from './models/pieces/OutdoorSurfaceModel.ts'
import { outdoorClippedGrassGeometry, outdoorGrassGeometry } from './models/pieces/OutdoorGrassGeometry.ts'

// Outdoor paving (草坪 / 人行道) used to be one `Group` + `Mesh` per tile — one
// source object for the equipment batcher, one pick target, one contact blob.
// A real station carries tens of thousands of identical 1 × 1 m tiles: that was
// ~8 KB of JS heap and two scene objects per square metre, while the drawing
// itself was already a handful of instanced batches. This layer builds those
// batches directly from the document. Tiles keep a bare root only for the level
// slice / selection bookkeeping; there is no mesh, no batch source and no blob.

export type SurfaceType = 'sidewalk' | 'lawn'

/** Paving is flat and huge: 64 m buckets keep the instance count sane. */
export const SURFACE_BUCKET_SIZE = 64

/** One visible tile: its transform, for the instanced bucket. */
export interface SurfaceSource {
  id: string
  type: SurfaceType
  variant?: SidewalkVariant | LawnVariant
  flat?: boolean
  patches?: readonly (readonly number[])[]
  /** The storey the tile stands on: 显示其他层 dresses a ghosted storey's paving. */
  level: number
  matrix: THREE.Matrix4
}

/** The slice the paving layer dresses its buckets for. */
export interface SurfaceSlice {
  activeZ: number
  /** 显示其他层, as the slice resolved it; 隐藏界面/剖切 pass `straight`. */
  ghost: boolean
  straight: boolean
  /** The 35% ghost of a base material, cached by the scene's material set. */
  ghostMaterial: (base: THREE.Material) => THREE.Material
}

interface Entry {
  ids: string[]
  level: number
  material: THREE.Material
  mesh: StaticInstances
  patchesKey?: string
  ownedPickSlab?: THREE.BufferGeometry
}

/** Group visible tiles by finish, storey and bucket width, in document order. */
export function surfaceBuckets(sources: readonly SurfaceSource[], bucketSize: number): Map<string, SurfaceSource[]> {
  const buckets = new Map<string, SurfaceSource[]>()
  for (const source of sources) {
    if (source.patches && source.patches.length > 0) {
      buckets.set(`patched:${source.id}`, [source])
      continue
    }
    const x = source.matrix.elements[12], y = source.matrix.elements[13]
    // The storey and variant are part of the key: one bucket wears one geometry
    // and one material, and a ghosted storey's paving needs the 35% ghost.
    const finishKey = source.type === 'sidewalk'
      ? `sidewalk:${sidewalkVariant(source.variant)}${source.flat ? ':flat' : ''}`
      : (() => {
        const v = lawnVariant(source.variant)
        return v === 'standard' && !source.flat ? 'lawn' : `lawn:${v}${source.flat ? ':flat' : ''}`
      })()
    const key = `${finishKey}|${source.level}|${Math.floor(x / bucketSize)},${Math.floor(y / bucketSize)}`
    const bucket = buckets.get(key)
    if (bucket) bucket.push(source)
    else buckets.set(key, [source])
  }
  return buckets
}

/**
 * The visible outdoor sources of one document view: every tile root the level
 * slice kept visible, minus the tiles an exit wellway / ramp opening now covers.
 * `roots` are the bare per-tile roots `ModuleSystem` keeps.
 */
export function visibleSurfaceSources(
  roots: Iterable<THREE.Object3D>,
  data: Pick<StationData, 'cells' | 'modules'>,
): SurfaceSource[] {
  const sources: SurfaceSource[] = []
  for (const root of roots) {
    if (root.userData.surfaceTile !== true || root.visible !== true) continue
    const mod = root.userData.module as Module | undefined
    if (!mod || (mod.type !== 'sidewalk' && mod.type !== 'lawn')) continue
    // The tile's open/unsupported verdict is resolved when its root is built or
    // rebuilt (`retainedModuleIds` invalidates exactly those roots); reading the
    // cached flag keeps a view rebuild from re-querying the station per tile.
    const hidden = root.userData.surfaceHidden ?? outdoorSurfaceHidden(data.cells, data.modules, mod)
    if (hidden) continue
    // `StaticInstances` clones the matrices it instances. Composing the local
    // matrix here is cheaper than walking the parent chain per tile, and a bare
    // tile root never carries a parent transform of its own.
    root.updateMatrix()
    const variant = mod.type === 'sidewalk' ? sidewalkVariant(mod.cfg?.variant) : lawnVariant(mod.cfg?.variant)
    const flat = isFlatOutdoorSurface(mod)
    const patches = mod.cfg?.patches
    sources.push({
      id: mod.id,
      type: mod.type,
      ...(variant ? { variant } : {}),
      ...(flat ? { flat: true } : {}),
      ...(patches && patches.length > 0 ? { patches } : {}),
      level: (root.userData.levelZs as number[] | undefined)?.[0] ?? mod.z,
      matrix: root.matrix,
    })
  }
  return sources
}

/** The instanced paving layer. Buckets are rebuilt per view change. */
export class SurfaceBatches {
  readonly root = new THREE.Group()
  private entries = new Map<string, Entry>()
  private idToEntry = new Map<string, { entry: Entry; index: number }>()
  private hiddenIds: ReadonlySet<string> | null = null
  private maskedEntries = new Set<Entry>()
  private key: string | null = null
  private material: THREE.Material | null = null
  private sliceKey = ''

  /** Instance meshes the pointer and the section clip walk. */
  meshes(): THREE.Mesh[] {
    return [...this.entries.values()].map(entry => entry.mesh)
  }

  /**
   * Rebuild only when the view key moves: surface edits bump the caller's
   * revision, and a level/hide/quality change moves the key. `slice` decides the
   * material per storey — a ghosted storey's paving is the 35% ghost, matching
   * the per-mesh walk; a tile has no mesh of its own for that walk to dress.
   */
  sync(
    roots: Iterable<THREE.Object3D>,
    data: Pick<StationData, 'cells' | 'modules'>,
    material: THREE.Material,
    bucketSize: number,
    key: string,
    slice: SurfaceSlice,
    detail: ModelDetail = 'high',
  ): void {
    const sliceKey = `${slice.activeZ}|${slice.ghost}|${slice.straight}|${detail}`
    if (this.key === key && this.material === material && this.sliceKey === sliceKey) return
    const materialChanged = this.material !== material || !this.sliceKey.endsWith(`|${detail}`)
    const previous = this.entries
    this.key = key
    this.material = material
    this.sliceKey = sliceKey
    const buckets = surfaceBuckets(visibleSurfaceSources(roots, data), bucketSize)
    const next = new Map<string, Entry>()
    const reused = new Set<Entry>()
    for (const [bucketKey, sources] of buckets) {
      const ids = sources.map(source => source.id)
      const level = sources[0].level
      const bucketMaterial = slice.straight || level === slice.activeZ ? material
        : slice.ghost ? slice.ghostMaterial(material) : material
      const { type, variant, flat, patches } = sources[0]
      const patchesKey = patches ? JSON.stringify(patches) : undefined
      // A tile edit touches one bucket; an unchanged composition keeps its
      // instance buffers and geometry instead of rebuilding every bucket.
      const old = materialChanged ? undefined : previous.get(bucketKey)
      if (old && old.level === level && old.material === bucketMaterial && old.patchesKey === patchesKey && old.ids.length === ids.length && old.ids.every((id, i) => id === ids[i])) {
        next.set(bucketKey, old)
        reused.add(old)
        continue
      }
      const lawn = type === 'lawn'
      let drawn: THREE.BufferGeometry
      let pickSlab: THREE.BufferGeometry | null = null
      let disposeDrawn = false
      let ownedPickSlab: THREE.BufferGeometry | undefined
      if (patches && patches.length > 0) {
        if (detail === 'low') {
          drawn = outdoorSurfaceClippedGeometry(type, variant, Boolean(flat), patches, true, false)
          disposeDrawn = true
        } else {
          const slab = outdoorSurfaceClippedGeometry(type, variant, Boolean(flat), patches, false, false)
          if (lawn) {
            drawn = outdoorClippedGrassGeometry(slab, variant, detail, patches)
            pickSlab = slab
            ownedPickSlab = slab
            disposeDrawn = true
          } else {
            drawn = slab
            disposeDrawn = true
          }
        }
      } else if (detail === 'low') {
        drawn = outdoorSurfaceCoarseGeometry(type, variant, flat)
      } else {
        const slab = outdoorSurfaceGeometry(type, variant, flat)
        if (lawn) {
          drawn = outdoorGrassGeometry(slab, variant, detail)
          pickSlab = slab
        } else {
          drawn = slab
        }
      }
      const mesh = new StaticInstances(
        drawn,
        bucketMaterial,
        sources.map(source => source.matrix),
      )
      if (disposeDrawn) drawn.dispose()
      if (pickSlab) {
        const bladeGeometry = mesh.geometry
        const raycast = mesh.raycast.bind(mesh)
        mesh.raycast = (raycaster, hits) => {
          const current = mesh.geometry
          if (current === bladeGeometry) mesh.geometry = pickSlab
          try {
            raycast(raycaster, hits)
          } finally {
            mesh.geometry = current
          }
        }
      }
      mesh.name = `raised-surface:${bucketKey}`
      mesh.userData.surfaceInstance = true
      mesh.userData.surfaceModuleType = sources[0].type
      mesh.userData.surfaceModuleIds = ids
      next.set(bucketKey, { ids, level, material: bucketMaterial, mesh, patchesKey, ownedPickSlab })
    }
    for (const old of previous.values()) if (!reused.has(old)) this.release(old)
    this.entries = next
    this.idToEntry.clear()
    this.maskedEntries.clear()
    this.root.clear()
    for (const entry of this.entries.values()) {
      for (let i = 0; i < entry.ids.length; i++) this.idToEntry.set(entry.ids[i], { entry, index: i })
      this.root.add(entry.mesh)
    }
    if (this.hiddenIds && this.hiddenIds.size > 0) this.applyHiddenIds()
  }

  /** Hide placed surface tiles temporarily during placement previews (e.g. flat grass cutting into raised sidewalk). */
  setHiddenIds(ids: ReadonlySet<string> | null): void {
    const next = ids && ids.size > 0 ? new Set(ids) : null
    if (!next && !this.hiddenIds) return
    if (next && this.hiddenIds && next.size === this.hiddenIds.size) {
      let same = true
      for (const id of next) if (!this.hiddenIds.has(id)) { same = false; break }
      if (same) return
    }
    this.hiddenIds = next
    this.applyHiddenIds()
  }

  private applyHiddenIds(): void {
    const byEntry = new Map<Entry, Set<number>>()
    if (this.hiddenIds) {
      for (const id of this.hiddenIds) {
        const hit = this.idToEntry.get(id)
        if (!hit) continue
        let indices = byEntry.get(hit.entry)
        if (!indices) byEntry.set(hit.entry, indices = new Set())
        indices.add(hit.index)
      }
    }
    for (const entry of this.maskedEntries) {
      if (!byEntry.has(entry)) entry.mesh.setHiddenIndices(null)
    }
    const nextMasked = new Set<Entry>()
    for (const [entry, indices] of byEntry) {
      entry.mesh.setHiddenIndices(indices)
      nextMasked.add(entry)
    }
    this.maskedEntries = nextMasked
  }

  /** Sort transparent instances against the final draw camera. */
  updateDetail(camera: THREE.Camera): void {
    for (const entry of this.entries.values()) entry.mesh.updateDetail(camera)
  }

  private release(entry: Entry): void {
    this.root.remove(entry.mesh)
    entry.mesh.dispose()
    entry.ownedPickSlab?.dispose()
  }

  dispose(): void {
    for (const entry of this.entries.values()) this.release(entry)
    this.entries.clear()
    this.idToEntry.clear()
    this.maskedEntries.clear()
    this.hiddenIds = null
    this.key = null
    this.material = null
  }
}
