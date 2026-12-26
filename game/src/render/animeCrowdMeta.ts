import { ANIME_CROWD_META_JSON } from '../assets/anime-crowd-meta.ts'

export interface AnimeHairColorSwatch {
  readonly key: string
  readonly label: string
  readonly dyed: boolean
  readonly shadow: readonly [number, number, number]
  readonly mid: readonly [number, number, number]
  readonly highlight: readonly [number, number, number]
  readonly shadowHex: string
  readonly midHex: string
  readonly highlightHex: string
}

export interface AnimeClipMeta {
  readonly wallStart?: number
  readonly kioskStart?: number
  readonly modernStart?: number
  readonly startFrame: number
  readonly frames: number
  readonly duration: number
  readonly loop: boolean
}

export interface AnimeStaffClipMeta extends AnimeClipMeta {
  readonly seated: boolean
  readonly sitDrape: number
}

export interface AnimeWalkProfileMeta {
  readonly name: string
  readonly speed: number
  readonly cycleSeconds: number
  readonly stride: number
}

export interface AnimeBodyMeta {
  readonly stairs: { readonly start: number; readonly frames: number }
  readonly wristOrigins: readonly (readonly number[])[]
  readonly key: 'woman' | 'man' | 'boy' | 'girl'
  readonly name: string
  readonly isMale: boolean
  readonly isChild: boolean
  readonly baseHeightMetres: number
  readonly eyeHeightMetres: number
  readonly walkProfiles: readonly AnimeWalkProfileMeta[]
  readonly clips: Readonly<Record<string, AnimeClipMeta>>
  readonly sitDrapeCurves: Readonly<Record<string, readonly number[]>>
  readonly seatedPelvisOffsets: Readonly<Record<string, readonly (readonly [number, number, number])[]>>
}

export interface AnimeOutfitDefMeta {
  readonly id: string
  readonly label: string
  readonly kind: 'daywear' | 'streetwear'
  readonly supportsBags: boolean
  readonly bagColorHex: string
  readonly hasHat: boolean
  readonly flared: boolean
  readonly eligible: Readonly<Record<'woman' | 'man' | 'boy' | 'girl', boolean>>
}

export interface AnimeOutfitEntryMeta {
  readonly body: 'woman' | 'man' | 'boy' | 'girl'
  readonly bodyIndex: number
  readonly outfitId: string
  readonly sheet: number
  readonly tileX: number
  readonly tileY: number
  readonly hasDrape: boolean
  readonly highTriangles: number
  readonly balancedTriangles: number
  readonly lowTriangles: number
}

export interface AnimeHairEntryMeta {
  readonly body: 'woman' | 'man' | 'boy' | 'girl'
  readonly bodyIndex: number
  readonly cutIndex: number
  readonly code: string
  readonly label: string
  readonly hatCompressed: boolean
  readonly sheet?: number
  readonly tileX?: number
  readonly tileY?: number
  readonly highTriangles: number
  readonly balancedTriangles: number
  readonly lowTriangles: number
}

export interface AnimeBagEntryMeta {
  readonly body: 'woman' | 'man' | 'boy' | 'girl'
  readonly bodyIndex: number
  readonly bagId: string
  readonly highTriangles: number
  readonly balancedTriangles: number
  readonly lowTriangles: number
}

export interface AnimeStaffCityRoleMeta {
  readonly hasHat: boolean
  readonly hat: string
  readonly woman: { readonly meshIndex: number; readonly tileX: number; readonly tileY: number }
  readonly man: { readonly meshIndex: number; readonly tileX: number; readonly tileY: number }
}

export interface AnimeTierPoolMeta {
  readonly parts: number
  readonly vertices: number
  readonly maxTriangles: number
}

export interface AnimeTierMeta {
  readonly crowdFile: string
  readonly hairsFile?: string
  readonly staffFile: string
  readonly crowdBytes: number
  readonly hairsBytes?: number
  readonly staffBytes: number
  readonly bytes: number
  readonly outfits: AnimeTierPoolMeta
  readonly hairs: AnimeTierPoolMeta
  readonly bags: AnimeTierPoolMeta
  readonly staff: AnimeTierPoolMeta
}

export interface AnimeCrowdMeta {
  readonly schemaVersion: number
  readonly style: string
  readonly rights: string
  readonly sourceSha256: string
  readonly recipeSha256: string
  readonly boneCount: number
  readonly totalFrames: number
  readonly walkFrames: number
  readonly activitySamples: number
  readonly staffSamples: number
  readonly tileSize: number
  readonly sheetTiles: number
  readonly clipsFile: string
  readonly sharedTextures: {
    readonly hairRamp: string
    readonly bagAtlas: string
  }
  readonly outfitSheets: readonly string[]
  readonly hairSheets?: readonly string[]
  readonly staffCitySheets: Readonly<Record<string, string>>
  readonly hairColors: readonly AnimeHairColorSwatch[]
  readonly hairLabels: {
    readonly female: readonly string[]
    readonly male: readonly string[]
    readonly staffFemaleTucked: readonly number[]
    readonly staffMaleShort: readonly number[]
  }
  readonly bags: readonly string[]
  readonly cities: readonly string[]
  readonly staffRoles: readonly { readonly key: string; readonly label: string }[]
  readonly staffClipNames: readonly string[]
  readonly staffClips: Readonly<Record<'woman' | 'man', Readonly<Record<string, AnimeStaffClipMeta>>>>
  readonly bodies: readonly AnimeBodyMeta[]
  readonly outfitDefs: readonly AnimeOutfitDefMeta[]
  readonly outfits: readonly AnimeOutfitEntryMeta[]
  readonly hairs: readonly AnimeHairEntryMeta[]
  readonly bagMeshes: readonly AnimeBagEntryMeta[]
  readonly staffMeshCount: number
  readonly staffCities: Readonly<Record<string, Readonly<Record<string, AnimeStaffCityRoleMeta>>>>
  readonly tiers: Readonly<Record<'high' | 'balanced' | 'low', AnimeTierMeta>>
}

export const ANIME_META: AnimeCrowdMeta = JSON.parse(ANIME_CROWD_META_JSON) as AnimeCrowdMeta
