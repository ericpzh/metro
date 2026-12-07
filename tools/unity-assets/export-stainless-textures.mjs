#!/usr/bin/env node
// Generate deterministic seamless 1024x1024 #4 architectural hairline-brushed
// 304 stainless steel PBR maps for Unity under:
//   unity/Assets/StationDesigner/Resources/StationStainless/
//     brushed-albedo.png   (sRGB, Repeat, Trilinear, 8x aniso)
//     brushed-surface.png  (Linear, Repeat, Trilinear, 8x aniso, uncompressed:
//                           R = slopeU along brush, G = slopeV across brush,
//                           B = perceptual roughness, A = micro-cavity AO)
//
// Usage:
//   node tools/unity-assets/export-stainless-textures.mjs
//   node tools/unity-assets/export-stainless-textures.mjs --check
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'

const root = join(import.meta.dirname, '../..')
const outDir = join(root, 'unity/Assets/StationDesigner/Resources/StationStainless')
const checkOnly = process.argv.includes('--check')

const SIZE = 1024

function mulberry32(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function tileNoise2D(periodX, periodY, seed) {
  const rng = mulberry32(seed)
  const grid = new Float32Array(periodX * periodY)
  for (let i = 0; i < grid.length; i++) grid[i] = rng()
  return (u, v) => {
    const fx = ((u % 1) + 1) % 1 * periodX
    const fy = ((v % 1) + 1) % 1 * periodY
    const x0 = Math.floor(fx) % periodX
    const y0 = Math.floor(fy) % periodY
    const x1 = (x0 + 1) % periodX
    const y1 = (y0 + 1) % periodY
    const tx = fx - Math.floor(fx)
    const ty = fy - Math.floor(fy)
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const n00 = grid[y0 * periodX + x0]
    const n10 = grid[y0 * periodX + x1]
    const n01 = grid[y1 * periodX + x0]
    const n11 = grid[y1 * periodX + x1]
    const nx0 = n00 + (n10 - n00) * sx
    const nx1 = n01 + (n11 - n01) * sx
    return nx0 + (nx1 - nx0) * sy
  }
}

function generateStainlessMaps() {
  const rng = mulberry32(0x30457a19)
  const total = SIZE * SIZE
  const height = new Float32Array(total)
  const roughDelta = new Float32Array(total)
  const toneDelta = new Float32Array(total)

  // Gentle organic mill-finish satin patina clouds (zero visible grid, realistic sheet metal feel).
  const patina1 = tileNoise2D(3, 3, 0x1104a3)
  const patina2 = tileNoise2D(7, 9, 0x2299b7)
  const bandNoise = tileNoise2D(2, 48, 0x3371c5)

  const rowBias = new Float32Array(SIZE)
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE
    const b = bandNoise(0.25, v) - 0.5
    const fine = (rng() - 0.5) * 0.14
    rowBias[y] = b * 0.16 + fine
  }

  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE
    const rb = rowBias[y]
    const rowOff = y * SIZE
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE
      const p1 = patina1(u, v) - 0.5
      const p2 = patina2(u, v) - 0.5
      const cloud = p1 * 0.65 + p2 * 0.35
      height[rowOff + x] = rb * 0.05 + cloud * 0.04
      roughDelta[rowOff + x] = cloud * 0.045 + rb * 0.018
      toneDelta[rowOff + x] = cloud * 0.014 + rb * 0.010
    }
  }

  // Stamp a fine seamless horizontally-brushed #4 hairline micro-scratch.
  function stampHairline(x0, yCenter, len, radiusY, ampHeight, ampRough, ampTone) {
    const yMin = Math.floor(yCenter - radiusY)
    const yMax = Math.ceil(yCenter + radiusY)
    const invLen = 1 / Math.max(1, len)
    const invRad = 1 / Math.max(0.3, radiusY)
    for (let iy = yMin; iy <= yMax; iy++) {
      const dy = (iy - yCenter) * invRad
      if (Math.abs(dy) >= 1) continue
      const wy = 0.5 * (1 + Math.cos(dy * Math.PI))
      const wySq = wy * wy
      const y = ((iy % SIZE) + SIZE) % SIZE
      const rowOff = y * SIZE
      for (let ix = 0; ix < len; ix++) {
        const t = (ix + 0.5) * invLen
        const wx = Math.sin(t * Math.PI)
        const w = wx * wySq
        const x = (x0 + ix) & (SIZE - 1)
        const idx = rowOff + x
        height[idx] += ampHeight * w
        roughDelta[idx] += ampRough * w
        toneDelta[idx] += ampTone * w
      }
    }
  }

  // 1. Soft overlapping satin finishing passes (subtle broad directional lustre, no thick ribs).
  for (let i = 0; i < 2400; i++) {
    const x0 = Math.floor(rng() * SIZE)
    const y = rng() * SIZE
    const len = 180 + Math.floor(rng() * 560)
    const radiusY = 0.75 + rng() * 0.75
    const burnished = rng() < 0.50
    const amp = (0.06 + rng() * 0.09) * (burnished ? 1 : -1)
    stampHairline(x0, y, len, radiusY, amp, -amp * 0.14, amp * 0.024)
  }

  // 2. Dense 240-grit architectural #4 hairline scratches (~55,000 fine 1px micro-hairlines).
  for (let i = 0; i < 55000; i++) {
    const x0 = Math.floor(rng() * SIZE)
    const y = rng() * SIZE
    const len = 18 + Math.floor(rng() * 170)
    const radiusY = 0.48 + rng() * 0.34
    const burnished = rng() < 0.50
    const amp = (0.07 + rng() * 0.14) * (burnished ? 1 : -1)
    stampHairline(x0, y, len, radiusY, amp, -amp * 0.14, amp * 0.018)
  }

  // 3. Delicate micro-burnish glint filaments (creates authentic fine specular sparkle up close).
  for (let i = 0; i < 3600; i++) {
    const x0 = Math.floor(rng() * SIZE)
    const y = rng() * SIZE
    const len = 30 + Math.floor(rng() * 150)
    const amp = 0.14 + rng() * 0.16
    stampHairline(x0, y, len, 0.55, amp, -0.048, 0.015)
  }

  const albedoCanvas = createCanvas(SIZE, SIZE)
  const albedoCtx = albedoCanvas.getContext('2d')
  const albedoImg = albedoCtx.createImageData(SIZE, SIZE)

  const surfaceCanvas = createCanvas(SIZE, SIZE)
  const surfaceCtx = surfaceCanvas.getContext('2d')
  const surfaceImg = surfaceCtx.createImageData(SIZE, SIZE)

  const hAt = (x, y) => height[((y & (SIZE - 1)) * SIZE) + (x & (SIZE - 1))]

  for (let y = 0; y < SIZE; y++) {
    const rowOff = y * SIZE
    for (let x = 0; x < SIZE; x++) {
      const idx = rowOff + x
      const p = idx * 4

      // Clean bright neutral-cool 304 stainless steel base (~#d6dade, F0 ~ 0.67-0.71 linear).
      // Albedo stays silky and restrained; optical realism comes from anisotropic reflections
      // and fine roughness/normal micro-detail rather than painted dark stripes.
      const td = clamp(toneDelta[idx], -0.055, 0.055)
      const base = 216 + td * 96
      const r = Math.round(clamp(base - 1.5, 200, 236))
      const g = Math.round(clamp(base + 0.5, 202, 238))
      const b = Math.round(clamp(base + 2.5, 204, 241))
      albedoImg.data[p] = r
      albedoImg.data[p + 1] = g
      albedoImg.data[p + 2] = b
      albedoImg.data[p + 3] = 255

      // Coherent signed micro-groove normal slopes (gentle and silky, never corrugated).
      const dHdx = (hAt(x - 1, y) - hAt(x + 1, y)) * 0.5
      const dHdy = (hAt(x, y + 1) - hAt(x, y - 1)) * 0.5
      const slopeU = clamp(dHdx * 0.45, -1, 1)
      const slopeV = clamp(dHdy * 0.85, -1, 1)

      // Perceptual roughness centered at 0.23 (sleek #4 brushed 304 stainless steel).
      const rough = clamp(0.23 + roughDelta[idx], 0.14, 0.36)
      // Subtle micro-cavity AO.
      const cavity = clamp(0.96 + height[idx] * 0.07, 0.88, 1.0)

      surfaceImg.data[p] = Math.round(128 + slopeU * 127)
      surfaceImg.data[p + 1] = Math.round(128 + slopeV * 127)
      surfaceImg.data[p + 2] = Math.round(rough * 255)
      surfaceImg.data[p + 3] = Math.round(cavity * 255)
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0)
  surfaceCtx.putImageData(surfaceImg, 0, 0)

  return {
    'brushed-albedo.png': albedoCanvas.toBuffer('image/png'),
    'brushed-surface.png': surfaceCanvas.toBuffer('image/png'),
  }
}

const maps = generateStainlessMaps()
const sha = (buf) => createHash('sha256').update(buf).digest('hex')

if (checkOnly) {
  for (const [name, buf] of Object.entries(maps)) {
    const file = join(outDir, name)
    if (!existsSync(file)) throw new Error(`Missing staged stainless map: ${file}`)
    const actual = readFileSync(file)
    if (sha(actual) !== sha(buf)) {
      throw new Error(`Stainless map out of date: ${name} (expected ${sha(buf).slice(0, 12)}, got ${sha(actual).slice(0, 12)})`)
    }
    console.log(`ok ${name} (${buf.length} bytes, sha256=${sha(buf).slice(0, 12)})`)
  }
} else {
  mkdirSync(outDir, { recursive: true })
  for (const [name, buf] of Object.entries(maps)) {
    const file = join(outDir, name)
    writeFileSync(file, buf)
    console.log(`wrote ${name} (${buf.length} bytes, sha256=${sha(buf).slice(0, 12)})`)
  }
}
