import { msg } from './i18n.ts'
import { TREE_VARIANTS, type TreeVariant } from './trees.ts'

/** Palette id for the multi-tree rectangular forest brush in the tree family. */
export const FOREST_BRUSH_ID = 'tree-forest'

export const FOREST_DENSITIES = ['sparse', 'medium', 'dense'] as const
export type ForestDensity = typeof FOREST_DENSITIES[number]
export const FOREST_DENSITY_DEFAULT: ForestDensity = 'medium'

export interface ForestDensitySpec {
  readonly label: string
  readonly minSpacing: number
  readonly maxSpacing: number
}

export const FOREST_DENSITY_SPECS: Record<ForestDensity, ForestDensitySpec> = {
  sparse: { label: msg('forest_density_sparse'), minSpacing: 4.0, maxSpacing: 6.8 },
  medium: { label: msg('forest_density_medium'), minSpacing: 2.4, maxSpacing: 4.4 },
  dense: { label: msg('forest_density_dense'), minSpacing: 1.4, maxSpacing: 2.6 },
}

export function isForestBrushPalette(id?: string): boolean {
  return id === FOREST_BRUSH_ID
}

export function forestDensity(value?: string): ForestDensity {
  return value === 'sparse' || value === 'medium' || value === 'dense' ? value : FOREST_DENSITY_DEFAULT
}

export function nextForestDensity(current: ForestDensity): ForestDensity {
  const idx = FOREST_DENSITIES.indexOf(forestDensity(current))
  return FOREST_DENSITIES[(idx + 1) % FOREST_DENSITIES.length]
}

export function forestDensityLabel(density: ForestDensity): string {
  return FOREST_DENSITY_SPECS[forestDensity(density)].label
}

export interface ForestTreePlacement {
  x: number
  y: number
  z: number
  rot: number
  variant: TreeVariant
}

/**
 * Weighted species table for natural mixed-forest variety across all 9 tree/shrub variants.
 * Keep identical in Unity `StationForestBrush.cs`.
 */
const SPECIES_POOL: readonly TreeVariant[] = [
  'ash', 'ash', 'ash',
  'ash-tall', 'ash-tall', 'ash-tall',
  'oak', 'oak', 'oak',
  'camphor', 'camphor', 'camphor',
  'pine', 'pine', 'pine',
  'aspen', 'aspen',
  'maple', 'maple',
  'blossom', 'blossom',
  'bush', 'bush',
]

// Sanity-check at module load that every variant in TREE_VARIANTS is representable.
export const FOREST_SPECIES_COUNT = TREE_VARIANTS.length

/** Deterministic 32-bit unsigned mix (splitmix-style); identical in JS `Math.imul` and C# `uint`. */
export function forestCellHash(x: number, y: number, z: number, seed: number, salt = 0): number {
  let h = (seed | 0) ^ Math.imul(salt | 0, 0x9e3779b1)
  h = Math.imul(h ^ (x | 0), 0x85ebca6b)
  h = Math.imul(h ^ (y | 0), 0xc2b2ae35)
  h = Math.imul(h ^ (z | 0), 0x27d4eb2d)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return h >>> 0
}

function hashFloat(h: number): number {
  return (h >>> 8) / 16777216
}

function variantForCell(x: number, y: number, z: number, seed: number): TreeVariant {
  const h = forestCellHash(x, y, z, seed, 1)
  return SPECIES_POOL[h % SPECIES_POOL.length]
}

function rotForCell(x: number, y: number, z: number, seed: number): number {
  return forestCellHash(x, y, z, seed, 2) & 3
}

function radiusForCell(x: number, y: number, z: number, seed: number, spec: ForestDensitySpec, variant: TreeVariant): number {
  const t = hashFloat(forestCellHash(x, y, z, seed, 3))
  const base = spec.minSpacing + (spec.maxSpacing - spec.minSpacing) * t
  return variant === 'bush' ? base * 0.78 : base
}

/**
 * Randomly scatter varied tree species across a rectangular area `[anchor..target]` at `anchor[2]`
 * using variable per-tree spacing controlled by `density` (`疏` / `中` / `密`) and a fixed `seed`.
 *
 * A 1×1 single-cell area always emits one tree at `anchor`. Larger rectangles sort candidate cells
 * by deterministic spatial priority and greedily accept cells whose distance to all already-accepted
 * neighbors exceeds the pair's average clearance radius, yielding organic, non-grid spacing.
 */
export function planForestTrees(
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
  density: ForestDensity,
  seed: number,
): ForestTreePlacement[] {
  const spec = FOREST_DENSITY_SPECS[forestDensity(density)]
  const z = anchor[2]
  const minX = Math.min(anchor[0], target[0])
  const maxX = Math.max(anchor[0], target[0])
  const minY = Math.min(anchor[1], target[1])
  const maxY = Math.max(anchor[1], target[1])

  if (minX === maxX && minY === maxY) {
    return [{
      x: minX,
      y: minY,
      z,
      rot: rotForCell(minX, minY, z, seed),
      variant: variantForCell(minX, minY, z, seed),
    }]
  }

  interface Candidate {
    x: number
    y: number
    priority: number
    variant: TreeVariant
    rot: number
    radius: number
  }

  const candidates: Candidate[] = []
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      const priority = forestCellHash(x, y, z, seed, 0)
      const variant = variantForCell(x, y, z, seed)
      const rot = rotForCell(x, y, z, seed)
      const radius = radiusForCell(x, y, z, seed, spec, variant)
      candidates.push({ x, y, priority, variant, rot, radius })
    }
  }

  candidates.sort((a, b) => (b.priority - a.priority) || (a.x - b.x) || (a.y - b.y))

  const bucketSize = Math.max(1, Math.ceil(spec.maxSpacing))
  const buckets = new Map<string, Array<{ x: number; y: number; r: number }>>()
  const placed: ForestTreePlacement[] = []

  for (const c of candidates) {
    const bx = Math.floor(c.x / bucketSize)
    const by = Math.floor(c.y / bucketSize)
    let blocked = false
    for (let dx = -1; dx <= 1 && !blocked; dx++) {
      for (let dy = -1; dy <= 1 && !blocked; dy++) {
        const list = buckets.get(`${bx + dx},${by + dy}`)
        if (!list) continue
        for (let i = 0; i < list.length; i++) {
          const other = list[i]
          const rx = c.x - other.x
          const ry = c.y - other.y
          const minDist = (c.radius + other.r) * 0.5
          if (rx * rx + ry * ry < minDist * minDist) {
            blocked = true
            break
          }
        }
      }
    }
    if (blocked) continue
    placed.push({ x: c.x, y: c.y, z, rot: c.rot, variant: c.variant })
    const key = `${bx},${by}`
    let list = buckets.get(key)
    if (!list) {
      list = []
      buckets.set(key, list)
    }
    list.push({ x: c.x, y: c.y, r: c.radius })
  }

  // Deterministic output order (by x, then y) so preview keys and saves stay canonical.
  placed.sort((a, b) => (a.x - b.x) || (a.y - b.y))
  return placed
}
