import { Rng } from '../sim/rng.ts'

export const AGGREGATE_METRES = 4
export const AGGREGATE_RESOLUTION = 2048

export function isAggregateLook(look: string): look is 'concrete' | 'granite' {
  return look === 'concrete' || look === 'granite'
}

/** Interpolate a periodic noise grid in texture pixels, including across the wrap. */
function noiseLayer(random: Rng, cells: number): (x: number, y: number) => number {
  const values = Float32Array.from({ length: cells * cells }, () => random.next() * 2 - 1)
  const mask = cells - 1
  const scale = cells / AGGREGATE_RESOLUTION
  return (x, y) => {
    const ix = Math.floor(x * scale), iy = Math.floor(y * scale)
    const u = x * scale - ix, v = y * scale - iy
    const sx = u * u * (3 - 2 * u), sy = v * v * (3 - 2 * v)
    const left = ix & mask, right = (ix + 1) & mask
    const top = (iy & mask) * cells, bottom = ((iy + 1) & mask) * cells
    const a = values[top + left] + (values[top + right] - values[top + left]) * sx
    const b = values[bottom + left] + (values[bottom + right] - values[bottom + left]) * sx
    return a + (b - a) * sy
  }
}

/** Two stone finishes with the same metre scale and distinct mineral patterns. */
export function aggregateSampler(look: 'concrete' | 'granite', tint: number) {
  const random = new Rng(look === 'concrete' ? 0x2f341f7b : 0x6b04a531)
  const mottling = noiseLayer(random, 16)
  const grains = noiseLayer(random, 256)
  const fine = noiseLayer(random, 512)
  const red = (tint >> 16) & 255, green = (tint >> 8) & 255, blue = tint & 255

  return (pixels: Uint8ClampedArray, offset: number, x: number, y: number): void => {
    const cloud = mottling(x, y)
    const flecks = grains(x, y)
    const grit = fine(x, y)
    let tone: number
    let quartz = 0
    if (look === 'concrete') {
      const pores = Math.max(0, -grit - 0.43) * (0.6 + Math.max(0, -flecks))
      tone = 0.93 + cloud * 0.021 + flecks * 0.025 + grit * 0.021 - pores * 0.15
    } else {
      const mineral = flecks + grit * 0.35
      quartz = Math.max(0, mineral - 0.05) * 1.25
      const mica = Math.max(0, -mineral - 0.32)
      tone = 1 + cloud * 0.025 + grit * 0.048 - mica * 0.36
    }
    // Quartz lightens and desaturates the feldspar tint. Pores darken the concrete.
    pixels[offset] = red * tone + (224 - red) * quartz
    pixels[offset + 1] = green * tone + (212 - green) * quartz
    pixels[offset + 2] = blue * tone + (196 - blue) * quartz
    pixels[offset + 3] = 255
  }
}
