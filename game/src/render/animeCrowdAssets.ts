import * as THREE from 'three'
import { unzlibSync } from 'three/addons/libs/fflate.module.js'
import { ANIME_META as meta } from './animeCrowdMeta.ts'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import type { ModelDetail } from './detailPolicy.ts'

export const ANIME_META = meta
export const ANIME_CLIPS_MAGIC = 0x434d4e41 // "ANMC"
export const ANIME_MESHES_MAGIC = 0x474d4e41 // "ANMG"
export const ANIME_ATLAS_WIDTH = 1024

export interface ParsedClipsPack {
  totalFrames: number
  boneCount: number
  /** IEEE-754 float16 bit patterns: totalFrames * boneCount * 12 (3 vec4 rows per bone). */
  halfMatrices: Uint16Array
}

export interface ParsedMeshPool {
  partCount: number
  totalVertices: number
  maxCorners: number
  partVertexOffsets: Uint32Array
  partTriangleCounts: Uint32Array
  /** 16 int16 values (4 RGBA16I texels) per vertex. */
  vertices: Int16Array
  /** Unpadded uint16 local vertex indices for each part back-to-back. */
  indices: Uint16Array
}

export interface GpuMeshPool {
  partCount: number
  totalVertices: number
  maxCorners: number
  drawCorners: Uint32Array
  vertTex: THREE.DataTexture
  indexTex: THREE.DataTexture
  offsetTex: THREE.DataTexture
  dispose(): void
}

export interface GpuCrowdTier {
  detail: ModelDetail
  outfits: GpuMeshPool
  hairs: GpuMeshPool
  bags: GpuMeshPool
  dispose(): void
}

export interface GpuStaffTier {
  detail: ModelDetail
  staff: GpuMeshPool
  dispose(): void
}

/** Decode a zlib-compressed clips.bin buffer into half-float skinning matrices. */
export function parseAnimeClipsBinary(compressed: Uint8Array): ParsedClipsPack {
  const raw = unzlibSync(compressed)
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const magic = view.getUint32(0, true)
  if (magic !== ANIME_CLIPS_MAGIC) throw new Error(`Invalid anime clips magic: 0x${magic.toString(16)}`)
  const version = view.getUint32(4, true)
  if (version !== 1) throw new Error(`Unsupported anime clips version: ${version}`)
  const totalFrames = view.getUint32(8, true)
  const boneCount = view.getUint32(12, true)
  const count = totalFrames * boneCount * 12
  const halfMatrices = new Uint16Array(count)
  const src = new Uint16Array(raw.buffer, raw.byteOffset + 16, count)
  halfMatrices.set(src)
  return { totalFrames, boneCount, halfMatrices }
}

/** Decode a zlib-compressed meshes-<tier>-{crowd|staff}.bin buffer into quantized mesh pools. */
export function parseAnimeMeshPack(compressed: Uint8Array): ParsedMeshPool[] {
  const raw = unzlibSync(compressed)
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const magic = view.getUint32(0, true)
  if (magic !== ANIME_MESHES_MAGIC) throw new Error(`Invalid anime mesh pack magic: 0x${magic.toString(16)}`)
  const version = view.getUint32(4, true)
  if (version !== 1) throw new Error(`Unsupported anime mesh pack version: ${version}`)
  const poolCount = view.getUint32(8, true)

  let offset = 12
  const pools: ParsedMeshPool[] = []
  for (let p = 0; p < poolCount; p++) {
    const partCount = view.getUint32(offset, true)
    const totalVertices = view.getUint32(offset + 4, true)
    const maxCorners = view.getUint32(offset + 8, true)
    const totalIndexCount = view.getUint32(offset + 12, true)
    offset += 16

    const partVertexOffsets = new Uint32Array(partCount)
    for (let i = 0; i < partCount; i++) partVertexOffsets[i] = view.getUint32(offset + i * 4, true)
    offset += partCount * 4

    const partTriangleCounts = new Uint32Array(partCount)
    for (let i = 0; i < partCount; i++) partTriangleCounts[i] = view.getUint32(offset + i * 4, true)
    offset += partCount * 4

    const vertCountShorts = totalVertices * 16
    const vertices = new Int16Array(vertCountShorts)
    if ((raw.byteOffset + offset) % 2 === 0) {
      vertices.set(new Int16Array(raw.buffer, raw.byteOffset + offset, vertCountShorts))
    } else {
      for (let i = 0; i < vertCountShorts; i++) vertices[i] = view.getInt16(offset + i * 2, true)
    }
    offset += vertCountShorts * 2

    const indices = new Uint16Array(totalIndexCount)
    if ((raw.byteOffset + offset) % 2 === 0) {
      indices.set(new Uint16Array(raw.buffer, raw.byteOffset + offset, totalIndexCount))
    } else {
      for (let i = 0; i < totalIndexCount; i++) indices[i] = view.getUint16(offset + i * 2, true)
    }
    offset += totalIndexCount * 2

    pools.push({ partCount, totalVertices, maxCorners, partVertexOffsets, partTriangleCounts, vertices, indices })
  }
  return pools
}

function makeNearestInt16Tex(data: Int16Array, width: number, height: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAIntegerFormat, THREE.ShortType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

function makeNearestUint16Tex(data: Uint16Array, width: number, height: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAIntegerFormat, THREE.UnsignedShortType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

function makeNearestInt32Tex(data: Int32Array, width: number, height: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAIntegerFormat, THREE.IntType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

export function buildGpuClipsTexture(pack: ParsedClipsPack): THREE.DataTexture {
  const texels = pack.totalFrames * pack.boneCount * 3
  const rows = Math.ceil(texels / ANIME_ATLAS_WIDTH)
  const padded = new Uint16Array(ANIME_ATLAS_WIDTH * rows * 4)
  padded.set(pack.halfMatrices)
  const tex = new THREE.DataTexture(padded, ANIME_ATLAS_WIDTH, rows, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

export function buildGpuMeshPool(pool: ParsedMeshPool): GpuMeshPool {
  const vertTexels = pool.totalVertices * 4
  const vertRows = Math.max(1, Math.ceil(vertTexels / ANIME_ATLAS_WIDTH))
  const vertBuf = new Int16Array(ANIME_ATLAS_WIDTH * vertRows * 4)
  vertBuf.set(pool.vertices)
  const vertTex = makeNearestInt16Tex(vertBuf, ANIME_ATLAS_WIDTH, vertRows)

  // Expand compact per-part indices into a fixed-stride padded RGBA16UI index table
  // so one InstancedMesh draw can index any variant in the pool with O(1) texelFetch.
  const paddedCorners = pool.partCount * pool.maxCorners
  const idxTexels = Math.ceil(paddedCorners / 4)
  const idxRows = Math.max(1, Math.ceil(idxTexels / ANIME_ATLAS_WIDTH))
  const idxBuf = new Uint16Array(ANIME_ATLAS_WIDTH * idxRows * 4)
  // Web forward pass only. Keep the original texture stride and vertex IDs.
  // Position depends on bind XYZ, all drape deltas, joints, weights and prop
  // mode. Never use this for an outline pass that extrudes along normals.
  const v = pool.vertices
  function sameMotion(a: number, b: number): boolean {
    return v[a] === v[b] && v[a+1] === v[b+1] && v[a+2] === v[b+2]
      && v[a+3] === v[b+3] && v[a+7] === v[b+7] && v[a+10] === v[b+10]
      && v[a+11] === v[b+11] && v[a+12] === v[b+12] && v[a+13] === v[b+13]
      && v[a+14] === v[b+14] && v[a+15] === v[b+15]
  }
  const drawCorners = new Uint32Array(pool.partCount)
  let srcCursor = 0
  for (let p = 0; p < pool.partCount; p++) {
    const count = pool.partTriangleCounts[p] * 3
    const rowStart = p * pool.maxCorners
    const fillV = count > 0 ? pool.indices[srcCursor] : 0
    idxBuf.fill(fillV, rowStart, rowStart + pool.maxCorners)
    let dst = rowStart
    const end = srcCursor + count
    const base = pool.partVertexOffsets[p] * 16
    while (srcCursor < end) {
      const i = pool.indices[srcCursor++], j = pool.indices[srcCursor++], k = pool.indices[srcCursor++]
      const a = base + i * 16, b = base + j * 16, c = base + k * 16
      if (sameMotion(a, b) || sameMotion(b, c) || sameMotion(c, a)) continue
      idxBuf[dst++] = i
      idxBuf[dst++] = j
      idxBuf[dst++] = k
    }
    drawCorners[p] = dst - rowStart
  }
  const indexTex = makeNearestUint16Tex(idxBuf, ANIME_ATLAS_WIDTH, idxRows)

  const offWidth = Math.max(1, Math.ceil(pool.partCount / 4))
  const offBuf = new Int32Array(offWidth * 4)
  for (let p = 0; p < pool.partCount; p++) offBuf[p] = pool.partVertexOffsets[p]
  const offsetTex = makeNearestInt32Tex(offBuf, offWidth, 1)

  return {
    partCount: pool.partCount,
    totalVertices: pool.totalVertices,
    maxCorners: pool.maxCorners,
    drawCorners,
    vertTex,
    indexTex,
    offsetTex,
    dispose() {
      vertTex.dispose()
      indexTex.dispose()
      offsetTex.dispose()
    },
  }
}

// ============================================================================
// Runtime Asset Store (lazy browser fetching, single-active-tier LOD retention)
// ============================================================================

const BASE_URL = './anime-crowd/'

function createPlaceholderRgbaTex(r = 220, g = 224, b = 230, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.colorSpace = THREE.NoColorSpace
  tex.generateMipmaps = false
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

function createPlaceholderClipsTex(): THREE.DataTexture {
  // 1x1 identity-ish half-float placeholder until clips.bin finishes loading
  const data = new Uint16Array(ANIME_ATLAS_WIDTH * 4)
  const one = THREE.DataUtils.toHalfFloat(1)
  for (let b = 0; b < meta.boneCount; b++) {
    const o = b * 12
    data[o + 0] = one
    data[o + 5] = one
    data[o + 10] = one
  }
  const tex = new THREE.DataTexture(data, ANIME_ATLAS_WIDTH, 1, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

function createPlaceholderPool(): GpuMeshPool {
  const vertTex = makeNearestInt16Tex(new Int16Array(4 * 4), 4, 1)
  const indexTex = makeNearestUint16Tex(new Uint16Array(4), 1, 1)
  const offsetTex = makeNearestInt32Tex(new Int32Array(4), 1, 1)
  return {
    partCount: 1,
    totalVertices: 1,
    maxCorners: 3,
    drawCorners: new Uint32Array(0),
    vertTex,
    indexTex,
    offsetTex,
    dispose() {
      vertTex.dispose()
      indexTex.dispose()
      offsetTex.dispose()
    },
  }
}

type ReadyListener = () => void

class AnimeCrowdAssetStore {
  private clipsTex: THREE.DataTexture | null = null
  private clipsPromise: Promise<THREE.DataTexture> | null = null
  private placeholderClips: THREE.DataTexture | null = null

  private crowdTiers = new Map<ModelDetail, GpuCrowdTier>()
  private crowdTierPromises = new Map<ModelDetail, Promise<GpuCrowdTier>>()
  private staffTiers = new Map<ModelDetail, GpuStaffTier>()
  private staffTierPromises = new Map<ModelDetail, Promise<GpuStaffTier>>()
  private placeholderPool: GpuMeshPool | null = null

  private outfitSheets: (THREE.Texture | null)[] = Array(meta.outfitSheets.length).fill(null)
  private outfitSheetPromise: Promise<void> | null = null
  private hairSheets: (THREE.Texture | null)[] = Array(meta.hairSheets?.length ?? 0).fill(null)
  private hairSheetPromise: Promise<void> | null = null
  private hairRampTex: THREE.Texture | null = null
  private bagAtlasTex: THREE.Texture | null = null
  private sharedTexPromise: Promise<void> | null = null
  private staffCityTextures = new Map<CityStyle, THREE.Texture>()
  private staffCityPromises = new Map<CityStyle, Promise<THREE.Texture>>()
  private placeholderRgba: THREE.DataTexture | null = null

  private listeners = new Set<ReadyListener>()
  private loader: THREE.TextureLoader | null = null
  private activeUsers = 0

  retain(): void {
    this.activeUsers++
  }

  release(): void {
    if (this.activeUsers > 0) this.activeUsers--
    if (this.activeUsers === 0) this.disposeAll()
  }

  getActiveUserCount(): number {
    return this.activeUsers
  }

  private canFetchInBrowser(): boolean {
    return typeof window !== 'undefined' && typeof fetch === 'function'
  }

  private getLoader(): THREE.TextureLoader {
    if (!this.loader) this.loader = new THREE.TextureLoader()
    return this.loader
  }

  subscribe(listener: ReadyListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    for (const fn of this.listeners) fn()
  }

  getPlaceholderRgba(): THREE.DataTexture {
    if (!this.placeholderRgba) this.placeholderRgba = createPlaceholderRgbaTex()
    return this.placeholderRgba
  }

  getPlaceholderPool(): GpuMeshPool {
    if (!this.placeholderPool) this.placeholderPool = createPlaceholderPool()
    return this.placeholderPool
  }

  getClipsTexture(): THREE.DataTexture {
    if (this.clipsTex) return this.clipsTex
    if (!this.placeholderClips) this.placeholderClips = createPlaceholderClipsTex()
    return this.placeholderClips
  }

  isClipsReady(): boolean {
    return this.clipsTex !== null
  }

  getCrowdTier(detail: ModelDetail): GpuCrowdTier | undefined {
    return this.crowdTiers.get(detail)
  }

  getStaffTier(detail: ModelDetail): GpuStaffTier | undefined {
    return this.staffTiers.get(detail)
  }

  getOutfitSheet(index: number): THREE.Texture {
    return this.outfitSheets[index] ?? this.getPlaceholderRgba()
  }

  getHairSheet(index: number): THREE.Texture {
    return this.hairSheets[index] ?? this.getPlaceholderRgba()
  }

  getHairRamp(): THREE.Texture {
    return this.hairRampTex ?? this.getPlaceholderRgba()
  }

  getBagAtlas(): THREE.Texture {
    return this.bagAtlasTex ?? this.getPlaceholderRgba()
  }

  getStaffCitySheet(city: CityStyle): THREE.Texture {
    return this.staffCityTextures.get(city) ?? this.getPlaceholderRgba()
  }

  private loadPngTexture(relPath: string): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      this.getLoader().load(
        `${BASE_URL}${relPath}`,
        tex => {
          tex.flipY = false
          // Preserve raw sRGB pigment values and alpha = 0.5 hair dye mask
          tex.colorSpace = THREE.NoColorSpace
          tex.wrapS = THREE.ClampToEdgeWrapping
          tex.wrapT = THREE.ClampToEdgeWrapping
          // Atlases pack patches with 2 px padding; disable mipmaps to prevent seam bleeding
          tex.generateMipmaps = false
          tex.minFilter = THREE.LinearFilter
          tex.magFilter = THREE.LinearFilter
          tex.needsUpdate = true
          resolve(tex)
        },
        undefined,
        err => reject(err instanceof Error ? err : new Error(`Failed to load ${relPath}`)),
      )
    })
  }

  private async fetchBytes(relPath: string): Promise<Uint8Array> {
    const res = await fetch(`${BASE_URL}${relPath}`)
    if (!res.ok) throw new Error(`Anime asset fetch failed (${res.status}): ${relPath}`)
    return new Uint8Array(await res.arrayBuffer())
  }

  ensureClips(): Promise<THREE.DataTexture | null> {
    if (this.clipsTex) return Promise.resolve(this.clipsTex)
    if (!this.canFetchInBrowser()) return Promise.resolve(null)
    if (!this.clipsPromise) {
      this.clipsPromise = this.fetchBytes(meta.clipsFile).then(bytes => {
        const pack = parseAnimeClipsBinary(bytes)
        this.clipsTex = buildGpuClipsTexture(pack)
        this.notify()
        return this.clipsTex
      })
    }
    return this.clipsPromise
  }

  ensureCrowdTier(detail: ModelDetail): Promise<GpuCrowdTier | null> {
    const existing = this.crowdTiers.get(detail)
    if (existing) return Promise.resolve(existing)
    if (!this.canFetchInBrowser()) return Promise.resolve(null)
    let promise = this.crowdTierPromises.get(detail)
    if (!promise) {
      const tierMeta = meta.tiers[detail]
      const load = tierMeta.hairsFile
        ? Promise.all([this.fetchBytes(tierMeta.crowdFile), this.fetchBytes(tierMeta.hairsFile)]).then(([cb, hb]) => {
            const [outfits] = parseAnimeMeshPack(cb)
            const [hairs, bags] = parseAnimeMeshPack(hb)
            return [outfits, hairs, bags] as const
          })
        : this.fetchBytes(tierMeta.crowdFile).then(bytes => {
            const [outfits, hairs, bags] = parseAnimeMeshPack(bytes)
            return [outfits, hairs, bags] as const
          })
      promise = load.then(([outfits, hairs, bags]) => {
        const gpuOutfits = buildGpuMeshPool(outfits)
        const gpuHairs = buildGpuMeshPool(hairs)
        const gpuBags = buildGpuMeshPool(bags)
        const tier: GpuCrowdTier = {
          detail,
          outfits: gpuOutfits,
          hairs: gpuHairs,
          bags: gpuBags,
          dispose() {
            gpuOutfits.dispose()
            gpuHairs.dispose()
            gpuBags.dispose()
          },
        }
        this.crowdTiers.set(detail, tier)
        this.crowdTierPromises.delete(detail)
        this.notify()
        return tier
      })
      this.crowdTierPromises.set(detail, promise)
    }
    return promise
  }

  ensureStaffTier(detail: ModelDetail): Promise<GpuStaffTier | null> {
    const existing = this.staffTiers.get(detail)
    if (existing) return Promise.resolve(existing)
    if (!this.canFetchInBrowser()) return Promise.resolve(null)
    let promise = this.staffTierPromises.get(detail)
    if (!promise) {
      const file = meta.tiers[detail].staffFile
      promise = this.fetchBytes(file).then(bytes => {
        const [staff] = parseAnimeMeshPack(bytes)
        const gpuStaff = buildGpuMeshPool(staff)
        const tier: GpuStaffTier = {
          detail,
          staff: gpuStaff,
          dispose() {
            gpuStaff.dispose()
          },
        }
        this.staffTiers.set(detail, tier)
        this.staffTierPromises.delete(detail)
        this.notify()
        return tier
      })
      this.staffTierPromises.set(detail, promise)
    }
    return promise
  }

  ensureSharedTextures(): Promise<void> {
    if (!this.canFetchInBrowser()) return Promise.resolve()
    if (!this.sharedTexPromise) {
      this.sharedTexPromise = Promise.all([
        this.loadPngTexture(meta.sharedTextures.hairRamp).then(t => { this.hairRampTex = t }),
        this.loadPngTexture(meta.sharedTextures.bagAtlas).then(t => { this.bagAtlasTex = t }),
      ]).then(() => this.notify())
    }
    return this.sharedTexPromise
  }

  ensureOutfitSheets(): Promise<void> {
    if (!this.canFetchInBrowser()) return Promise.resolve()
    if (!this.outfitSheetPromise) {
      this.outfitSheetPromise = Promise.all(
        meta.outfitSheets.map((rel, i) =>
          this.loadPngTexture(rel).then(tex => {
            this.outfitSheets[i] = tex
            this.notify()
          }),
        ),
      ).then(() => undefined)
    }
    return this.outfitSheetPromise
  }

  ensureHairSheets(): Promise<void> {
    const sheets = meta.hairSheets
    if (!sheets || sheets.length === 0 || !this.canFetchInBrowser()) return Promise.resolve()
    if (!this.hairSheetPromise) {
      this.hairSheetPromise = Promise.all(
        sheets.map((rel, i) =>
          this.loadPngTexture(rel).then(tex => {
            this.hairSheets[i] = tex
            this.notify()
          }),
        ),
      ).then(() => undefined)
    }
    return this.hairSheetPromise
  }

  ensureStaffCitySheet(city: unknown): Promise<THREE.Texture | null> {
    const normalized = normalizeCityStyle(city)
    const cached = this.staffCityTextures.get(normalized)
    if (cached) return Promise.resolve(cached)
    if (!this.canFetchInBrowser()) return Promise.resolve(null)
    let promise = this.staffCityPromises.get(normalized)
    if (!promise) {
      const rel = meta.staffCitySheets[normalized] ?? meta.staffCitySheets.guangzhou
      promise = this.loadPngTexture(rel).then(tex => {
        this.staffCityTextures.set(normalized, tex)
        this.staffCityPromises.delete(normalized)
        this.notify()
        return tex
      })
      this.staffCityPromises.set(normalized, promise)
    }
    return promise
  }

  /** Preload everything needed for the active LOD tier and city style. */
  async preload(detail: ModelDetail, city: unknown = 'guangzhou'): Promise<void> {
    if (!this.canFetchInBrowser()) return
    await Promise.all([
      this.ensureClips(),
      this.ensureCrowdTier(detail),
      this.ensureStaffTier(detail),
      this.ensureSharedTextures(),
      this.ensureOutfitSheets(),
      this.ensureHairSheets(),
      this.ensureStaffCitySheet(city),
    ])
  }

  /** Release an unloaded LOD tier's GPU vertex/index tables while keeping shared clips & textures alive. */
  releaseTier(detail: ModelDetail): void {
    const crowd = this.crowdTiers.get(detail)
    if (crowd) {
      crowd.dispose()
      this.crowdTiers.delete(detail)
    }
    const staff = this.staffTiers.get(detail)
    if (staff) {
      staff.dispose()
      this.staffTiers.delete(detail)
    }
  }

  /** Dispose all GPU resources owned by the anime crowd store. */
  disposeAll(): void {
    this.clipsTex?.dispose()
    this.clipsTex = null
    this.clipsPromise = null
    this.placeholderClips?.dispose()
    this.placeholderClips = null
    for (const tier of this.crowdTiers.values()) tier.dispose()
    this.crowdTiers.clear()
    this.crowdTierPromises.clear()
    for (const tier of this.staffTiers.values()) tier.dispose()
    this.staffTiers.clear()
    this.staffTierPromises.clear()
    this.placeholderPool?.dispose()
    this.placeholderPool = null
    for (let i = 0; i < this.outfitSheets.length; i++) {
      this.outfitSheets[i]?.dispose()
      this.outfitSheets[i] = null
    }
    this.outfitSheetPromise = null
    for (let i = 0; i < this.hairSheets.length; i++) {
      this.hairSheets[i]?.dispose()
      this.hairSheets[i] = null
    }
    this.hairSheetPromise = null
    this.hairRampTex?.dispose()
    this.hairRampTex = null
    this.bagAtlasTex?.dispose()
    this.bagAtlasTex = null
    this.sharedTexPromise = null
    for (const tex of this.staffCityTextures.values()) tex.dispose()
    this.staffCityTextures.clear()
    this.staffCityPromises.clear()
    this.placeholderRgba?.dispose()
    this.placeholderRgba = null
  }
}

export const animeCrowdAssets = new AnimeCrowdAssetStore()

export function preloadAnimeCrowdAssets(detail: ModelDetail = 'high', city: unknown = 'guangzhou'): Promise<void> {
  return animeCrowdAssets.preload(detail, city)
}

export function releaseAnimeCrowdTier(detail: ModelDetail): void {
  animeCrowdAssets.releaseTier(detail)
}

export function disposeAnimeCrowdAssets(): void {
  animeCrowdAssets.disposeAll()
}

export function retainAnimeCrowdAssets(): void {
  animeCrowdAssets.retain()
}

export function releaseAnimeCrowdAssets(): void {
  animeCrowdAssets.release()
}

export function animeCrowdActiveUsers(): number {
  return animeCrowdAssets.getActiveUserCount()
}
