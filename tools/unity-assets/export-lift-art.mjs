#!/usr/bin/env node
// Generate deterministic 2048x2048 Chinese/English elevator signage, LED, and
// round push-button atlas for Unity from the shared Three.js LiftDetail drawer:
//   unity/Assets/StationDesigner/Resources/LiftArt/lift-atlas.png
//
// Usage:
//   node tools/unity-assets/export-lift-art.mjs
//   node tools/unity-assets/export-lift-art.mjs --check
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { LIFT_ATLAS_LOGICAL, LIFT_ATLAS_SIZE, drawLiftAtlas } from '../../game/src/render/models/pieces/LiftDetail.ts'

const root = join(import.meta.dirname, '../..')
const outDir = join(root, 'unity/Assets/StationDesigner/Resources/LiftArt')
const outFile = join(outDir, 'lift-atlas.png')
const checkOnly = process.argv.includes('--check')

const canvas = createCanvas(LIFT_ATLAS_SIZE, LIFT_ATLAS_SIZE)
const g = canvas.getContext('2d')
g.scale(LIFT_ATLAS_SIZE / LIFT_ATLAS_LOGICAL, LIFT_ATLAS_SIZE / LIFT_ATLAS_LOGICAL)
drawLiftAtlas(g)

const buf = canvas.toBuffer('image/png')
const sha = (b) => createHash('sha256').update(b).digest('hex')

if (checkOnly) {
  if (!existsSync(outFile)) throw new Error(`Missing staged lift atlas: ${outFile}`)
  const actual = readFileSync(outFile)
  if (sha(actual) !== sha(buf)) {
    throw new Error(`Lift atlas out of date: lift-atlas.png (expected ${sha(buf).slice(0, 12)}, got ${sha(actual).slice(0, 12)})`)
  }
  console.log(`ok lift-atlas.png (${buf.length} bytes, sha256=${sha(buf).slice(0, 12)})`)
} else {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(outFile, buf)
  console.log(`wrote lift-atlas.png (${buf.length} bytes, sha256=${sha(buf).slice(0, 12)})`)
}
