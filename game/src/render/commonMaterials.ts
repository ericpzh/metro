import * as THREE from 'three'
import {
  STAINLESS_MODE_HYBRID_PANEL,
  STAINLESS_MODE_METRIC,
  isStainlessMaterialHook,
  patchStainlessMaterial,
  type StainlessMode,
} from './stainlessSurface.ts'

/**
 * Calibrated physically-based stainless steel presets shared across every web station
 * model, mirroring Unity's `StationCommonMaterials.cs` (`StationStainlessPreset`).
 */
export type StainlessPreset =
  | 'brushed304'
  | 'satinSheet'
  | 'architectural'
  | 'chrome'
  | 'cabinDoubleSided'

export interface StainlessPresetSpec {
  readonly id: StainlessPreset
  readonly sharedName: string
  /** sRGB reflectance tint applied in shader (mirrors Unity `StationCommonMaterials.cs`). */
  readonly tintSrgb: readonly [number, number, number]
  readonly metallic: number
  readonly roughness: number
  readonly anisotropy: number
  readonly tileDensity: number
  readonly strength: number
  readonly doubleSided: boolean
}

export const STAINLESS_PRESETS: Readonly<Record<StainlessPreset, StainlessPresetSpec>> = {
  /** Primary #4 hairline-brushed 304 stainless steel (benches, frames, handrails, gates, posts). */
  brushed304: {
    id: 'brushed304',
    sharedName: 'station-stainless-304',
    tintSrgb: [1.0, 1.0, 1.0],
    metallic: 0.93,
    roughness: 0.23,
    anisotropy: 0.66,
    tileDensity: 3.0,
    strength: 1.0,
    doubleSided: false,
  },
  /** Softer satin 304 stainless sheet (bins, cabinet bodies, escalators, lifts, wall cladding). */
  satinSheet: {
    id: 'satinSheet',
    sharedName: 'station-stainless-satin',
    tintSrgb: [0.96, 0.96, 0.95],
    metallic: 0.89,
    roughness: 0.28,
    anisotropy: 0.58,
    tileDensity: 2.6,
    strength: 0.94,
    doubleSided: false,
  },
  /** Architectural brushed stainless steel (curtain wall mullions, glazing posts, PSD jambs). */
  architectural: {
    id: 'architectural',
    sharedName: 'station-stainless-architectural',
    tintSrgb: [1.0, 1.0, 1.0],
    metallic: 0.91,
    roughness: 0.25,
    anisotropy: 0.62,
    tileDensity: 2.4,
    strength: 0.94,
    doubleSided: false,
  },
  /** Polished bright stainless / chrome fittings (faucets, flush valves, AC chrome, spider bolts). */
  chrome: {
    id: 'chrome',
    sharedName: 'station-stainless-chrome',
    tintSrgb: [1.0, 1.0, 1.0],
    metallic: 0.96,
    roughness: 0.14,
    anisotropy: 0.32,
    tileDensity: 3.4,
    strength: 1.05,
    doubleSided: false,
  },
  /** Double-sided brushed 304 stainless (train cabin interiors, thin double-sided exit trim). */
  cabinDoubleSided: {
    id: 'cabinDoubleSided',
    sharedName: 'station-stainless-cabin',
    tintSrgb: [0.97, 0.98, 0.99],
    metallic: 0.91,
    roughness: 0.25,
    anisotropy: 0.60,
    tileDensity: 3.2,
    strength: 0.96,
    doubleSided: true,
  },
}

export interface ApplyStainlessOptions {
  /**
   * `'metric'` projects both #4 albedo and micro-surface in object space (default).
   * `'hybrid'` keeps the material's authored `map` (e.g. modular welded cladding panels)
   * for albedo while projecting metric #4 micro-grooves and anisotropic IBL.
   */
  readonly mode?: 'metric' | 'hybrid'
  /** Optional shader reflectance tint override (e.g. custom PVD-tinted `wall.stainless#hex`). */
  readonly tint?: THREE.ColorRepresentation
  readonly tileDensity?: number
  readonly doubleSided?: boolean
}

export interface CreateStainlessOptions extends ApplyStainlessOptions {
  readonly name?: string
  /** Authored fallback/exporter hex colour preserved on `material.color` (default `0xb7bdc4`). */
  readonly color?: THREE.ColorRepresentation
  /** Optional authored UV albedo map (automatically enables hybrid mode when set). */
  readonly map?: THREE.Texture | null
  readonly vertexColors?: boolean
  readonly side?: THREE.Side
}

const tmpColor = new THREE.Color()

function resolveTintLinear(
  spec: StainlessPresetSpec,
  override?: THREE.ColorRepresentation,
): readonly [number, number, number] {
  if (override !== undefined) {
    tmpColor.set(override)
  } else {
    tmpColor.setRGB(spec.tintSrgb[0], spec.tintSrgb[1], spec.tintSrgb[2], THREE.SRGBColorSpace)
  }
  return [tmpColor.r, tmpColor.g, tmpColor.b]
}

/**
 * Configure an existing `THREE.MeshStandardMaterial` in place with a calibrated brushed
 * stainless steel preset. Preserves `material.name` and `material.color` so reference
 * identity, GLTF export names (`fixture_<hex>`, `cityExit_<hex>`), and dynamic colour
 * shifts (`ExplodedLayout.select()`) remain intact.
 */
export function applyCommonStainless(
  material: THREE.MeshStandardMaterial,
  preset: StainlessPreset = 'brushed304',
  options: ApplyStainlessOptions = {},
): THREE.MeshStandardMaterial {
  const spec = STAINLESS_PRESETS[preset]
  const hybrid = options.mode === 'hybrid' && material.map != null
  const mode: StainlessMode = hybrid ? STAINLESS_MODE_HYBRID_PANEL : STAINLESS_MODE_METRIC

  material.metalness = spec.metallic
  material.roughness = spec.roughness
  material.envMap = null
  material.roughnessMap = null
  if (!hybrid) material.map = null
  if (options.doubleSided ?? spec.doubleSided) {
    material.side = THREE.DoubleSide
  }

  return patchStainlessMaterial(material, {
    strength: spec.strength,
    anisotropy: spec.anisotropy,
    tileDensity: options.tileDensity ?? spec.tileDensity,
    mode,
    tintLinear: resolveTintLinear(spec, options.tint),
  })
}

/**
 * Mint a caller-owned `THREE.MeshStandardMaterial` configured with a calibrated brushed
 * stainless steel preset. Callers retain disposal ownership of the material and any
 * custom `map` they pass in (shared stainless PBR maps live in shader uniforms and are
 * never disposed per material).
 */
export function createCommonStainless(
  preset: StainlessPreset = 'brushed304',
  options: CreateStainlessOptions = {},
): THREE.MeshStandardMaterial {
  const spec = STAINLESS_PRESETS[preset]
  const mat = new THREE.MeshStandardMaterial({
    name: options.name ?? spec.sharedName,
    color: options.color ?? 0xb7bdc4,
    map: options.map ?? null,
    vertexColors: options.vertexColors ?? false,
    side: options.side ?? ((options.doubleSided ?? spec.doubleSided) ? THREE.DoubleSide : THREE.FrontSide),
  })
  const mode = options.mode ?? (options.map ? 'hybrid' : 'metric')
  return applyCommonStainless(mat, preset, { ...options, mode })
}

/** True when `material` is configured with the station's brushed stainless surface pipeline. */
export function isCommonStainless(material: THREE.Material | null | undefined): boolean {
  return material != null && isStainlessMaterialHook(material)
}
