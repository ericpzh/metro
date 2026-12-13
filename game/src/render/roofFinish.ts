import { Rng } from '../sim/rng.ts'

export const ROOF_GRAIN_METRES = 1
export const ROOF_GRAIN_RESOLUTION = 512

export function isRoofLook(look: string): look is 'aluzinc' | 'roof-tile' {
  return look === 'aluzinc' || look === 'roof-tile'
}

/** Interpolate a periodic noise grid in texture pixels, seamless across both edges. */
function periodicNoise(random: Rng, cells: number): (x: number, y: number) => number {
  const values = Float32Array.from({ length: cells * cells }, () => random.next() * 2 - 1)
  const mask = cells - 1
  const scale = cells / ROOF_GRAIN_RESOLUTION
  return (x, y) => {
    const ix = Math.floor(x * scale)
    const iy = Math.floor(y * scale)
    const u = x * scale - ix
    const v = y * scale - iy
    const sx = u * u * (3 - 2 * u)
    const sy = v * v * (3 - 2 * v)
    const left = ix & mask
    const right = (ix + 1) & mask
    const top = (iy & mask) * cells
    const bottom = ((iy + 1) & mask) * cells
    const a = values[top + left] + (values[top + right] - values[top + left]) * sx
    const b = values[bottom + left] + (values[bottom + right] - values[bottom + left]) * sx
    return a + (b - a) * sy
  }
}

/**
 * Periodic Voronoi-like crystalline spangle field for galvanized aluzinc steel.
 * Each crystal facet reflects light at a slightly different brightness while wrapping
 * seamlessly across the 1 m texture tile.
 */
function spangleField(random: Rng, grid: number): (x: number, y: number) => number {
  const px = new Float32Array(grid * grid)
  const py = new Float32Array(grid * grid)
  const tone = new Float32Array(grid * grid)
  for (let i = 0; i < grid * grid; i++) {
    px[i] = 0.15 + random.next() * 0.70
    py[i] = 0.15 + random.next() * 0.70
    tone[i] = random.next() * 2 - 1
  }
  const scale = grid / ROOF_GRAIN_RESOLUTION
  return (x, y) => {
    const gx = x * scale
    const gy = y * scale
    const ix = Math.floor(gx)
    const iy = Math.floor(gy)
    let bestD2 = 1e9
    let bestTone = 0
    for (let dy = -1; dy <= 1; dy++) {
      const cy = ((iy + dy) % grid + grid) % grid
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ((ix + dx) % grid + grid) % grid
        const idx = cy * grid + cx
        const fx = ix + dx + px[idx] - gx
        const fy = iy + dy + py[idx] - gy
        const d2 = fx * fx + fy * fy
        if (d2 < bestD2) {
          bestD2 = d2
          bestTone = tone[idx]
        }
      }
    }
    return bestTone
  }
}

/**
 * Deterministic isotropic micro-grain samplers for roof materials.
 * Macro geometry (trapezoidal ribs, lap seams, fasteners, barrel tile arches,
 * scalloped overlap shadows) is evaluated analytically in 3D slope space by the
 * shader so orientation stays exact across pitched roof sheets, 45° wedges,
 * flat decks, and walls in both Web and Unity.
 */
export function roofGrainSampler(look: 'aluzinc' | 'roof-tile', tint: number) {
  const random = new Rng(look === 'aluzinc' ? 0x41a7c3d9 : 0x7b3e2915)
  const red = (tint >> 16) & 255
  const green = (tint >> 8) & 255
  const blue = tint & 255

  if (look === 'aluzinc') {
    const spangle = spangleField(random, 48)
    const microSpangle = spangleField(random, 96)
    const coil = periodicNoise(random, 32)
    const fine = periodicNoise(random, 256)
    return (pixels: Uint8ClampedArray, offset: number, x: number, y: number): void => {
      const crystal = spangle(x, y) * 0.022 + microSpangle(x, y) * 0.014
      const sheen = coil(x, y) * 0.016 + fine(x, y) * 0.012
      // Keep neutral white-base brightness close to 1.0 so custom colours stay true.
      const tone = Math.max(0.86, Math.min(1.0, 0.965 + crystal + sheen))
      pixels[offset] = Math.round(red * tone)
      pixels[offset + 1] = Math.round(green * tone)
      pixels[offset + 2] = Math.round(blue * tone)
      pixels[offset + 3] = 255
    }
  }

  // Kiln-fired terracotta clay: warm organic mottling + tactile sandy grog grain.
  const kiln = periodicNoise(random, 16)
  const clay = periodicNoise(random, 64)
  const grog = periodicNoise(random, 256)
  return (pixels: Uint8ClampedArray, offset: number, x: number, y: number): void => {
    const warm = kiln(x, y)
    const body = clay(x, y)
    const grit = grog(x, y)
    const pores = Math.max(0, -grit - 0.35) * 0.16
    const quartz = Math.max(0, grit - 0.45) * 0.24
    const tone = 0.96 + warm * 0.045 + body * 0.038 + grit * 0.045 - pores
    const r = Math.max(0, Math.min(255, red * tone + (236 - red) * quartz + warm * 8))
    const g = Math.max(0, Math.min(255, green * tone + (205 - green) * quartz + warm * 3))
    const b = Math.max(0, Math.min(255, blue * tone + (175 - blue) * quartz - warm * 2))
    pixels[offset] = Math.round(r)
    pixels[offset + 1] = Math.round(g)
    pixels[offset + 2] = Math.round(b)
    pixels[offset + 3] = 255
  }
}
