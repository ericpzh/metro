import { Rng } from '../sim/rng.ts'

export const MARBLE_METRES = 4
export const MARBLE_RESOLUTION = 1024

export function isMarbleLook(look: string): look is 'marble' {
  return look === 'marble'
}

/** Interpolate a periodic noise grid in texture pixels, wrapping cleanly across all edges. */
function periodicNoise(random: Rng, cells: number): (x: number, y: number) => number {
  const values = Float32Array.from({ length: cells * cells }, () => random.next() * 2 - 1)
  const mask = cells - 1
  const scale = cells / MARBLE_RESOLUTION
  return (x, y) => {
    const gx = x * scale
    const gy = y * scale
    const ix = Math.floor(gx)
    const iy = Math.floor(gy)
    const u = gx - ix
    const v = gy - iy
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

/** Deterministic crystalline mineral noise field shared by every marble colour. */
let cachedToneField: Float32Array | null = null

export function marbleToneField(): Float32Array {
  if (cachedToneField) return cachedToneField
  const random = new Rng(0x5a7c19e3)
  const macro = periodicNoise(random, 8)
  const cloud = periodicNoise(random, 32)
  const crystal = periodicNoise(random, 128)
  const fine = periodicNoise(random, 256)
  const grit = periodicNoise(random, 512)
  const micro = periodicNoise(random, 1024)
  const field = new Float32Array(MARBLE_RESOLUTION * MARBLE_RESOLUTION)

  for (let y = 0; y < MARBLE_RESOLUTION; y++) {
    const py = y + 0.5
    const row = y * MARBLE_RESOLUTION
    for (let x = 0; x < MARBLE_RESOLUTION; x++) {
      const px = x + 0.5
      // Fine, even salt-and-pepper crystalline stone matching modern metro floor tiles:
      // very subtle macro variation (no blotchy patches) + crisp fine quartz/mica flecks.
      const m = macro(px, py)
      const c = cloud(px, py)
      const k = crystal(px, py)
      const f = fine(px, py)
      const g = grit(px, py)
      const u = micro(px, py)
      const grain = k * 0.24 + f * 0.42 + g * 0.52 + u * 0.34
      const mica = Math.max(0, -grain - 0.18)
      const quartz = Math.max(0, grain - 0.14)
      // Multiplicative factor kept strictly in [0.64, 1.00] so any tint color (from
      // light silver-gray and warm cream to deep charcoal) retains the exact same pattern.
      const value = 0.915 + m * 0.008 + c * 0.009 + k * 0.012 + f * 0.022 + g * 0.028 + u * 0.018 - mica * 0.28 + quartz * 0.12
      field[row + x] = value < 0.64 ? 0.64 : value > 1.0 ? 1.0 : value
    }
  }
  cachedToneField = field
  return field
}

/**
 * Colour-invariant polished metro stone sampler (`floor.marble`).
 * Multiplies the chosen tint by the shared crystalline speckle field so light gray,
 * warm beige, and dark charcoal tiles all share the exact same mineral pattern.
 */
export function marbleSampler(tint: number) {
  const field = marbleToneField()
  const red = (tint >> 16) & 255
  const green = (tint >> 8) & 255
  const blue = tint & 255

  return (pixels: Uint8ClampedArray, offset: number, x: number, y: number): void => {
    const ix = ((Math.floor(x) % MARBLE_RESOLUTION) + MARBLE_RESOLUTION) % MARBLE_RESOLUTION
    const iy = ((Math.floor(y) % MARBLE_RESOLUTION) + MARBLE_RESOLUTION) % MARBLE_RESOLUTION
    const tone = field[iy * MARBLE_RESOLUTION + ix]!
    // Subtle neutral mineral glint keeps dark charcoal flecked without washing it out.
    const sparkle = Math.max(0, tone - 0.945) * 1.45
    const r = red * tone + (238 - red) * sparkle * 0.30
    const g = green * tone + (236 - green) * sparkle * 0.30
    const b = blue * tone + (232 - blue) * sparkle * 0.30
    pixels[offset] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r)
    pixels[offset + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g)
    pixels[offset + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b)
    pixels[offset + 3] = 255
  }
}
