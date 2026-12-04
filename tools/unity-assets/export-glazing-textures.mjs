// Build the two UV-space textures shared by Unity's glazed station fittings.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'

const output = join(import.meta.dirname, '../../unity/Assets/StationDesigner/Resources/StationGlazing')
const size = 128
mkdirSync(output, { recursive: true })

function noise(x, y) {
  const n = Math.imul(x + 1, 0x45d9f3b) ^ Math.imul(y + 1, 0x119de1f3)
  return ((Math.imul(n ^ (n >>> 16), 0x45d9f3b) >>> 0) / 0xffffffff) - 0.5
}

function write(name, pixel) {
  const canvas = createCanvas(size, size)
  const ctx = canvas.getContext('2d')
  const image = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [grey, alpha] = pixel(x, y)
      const at = (y * size + x) * 4
      image.data[at] = image.data[at + 1] = image.data[at + 2] = grey
      image.data[at + 3] = alpha
    }
  }
  ctx.putImageData(image, 0, 0)
  writeFileSync(join(output, `${name}.png`), canvas.toBuffer('image/png'))
}

write('pane', (x, y) => {
  const u = (x + .5) / size
  const v = (y + .5) / size
  const edge = Math.exp(-Math.min(u, 1 - u, v, 1 - v) * 48)
  const wipe = Math.exp(-((u - .27 - v * .22) ** 2 / .006 + (v - .66) ** 2 / .12))
  return [255 - 36 * edge - 8 * wipe, 210 + 43 * edge + 11 * wipe]
})

write('brushed-steel', (x, y) => {
  const u = (x + .5) / size
  const shoulders = Math.exp(-Math.min(u, 1 - u) * 25)
  const grain = noise(x, 0) * 31 + noise(x, Math.floor(y / 24) + 2) * 11 + noise(x, y) * 7
  return [223 + grain - 24 * shoulders + 8 * Math.sin(u * Math.PI), 255]
})
