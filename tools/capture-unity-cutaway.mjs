import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { connectUnityCapture, resolveUnityExe } from './demo-video/unity-capture.mjs'

const { values: { save }, positionals: [exePath] } = parseArgs({
  options: { save: { type: 'string' } },
  allowPositionals: true,
})
const output = resolve(save ? '.preview/unity-cutaway-edited' : '.preview/unity-cutaway')
const width = 2480, height = 1600
const cells = [], modules = []
const cell = (x, y, z, finish, zone) => cells.push({ x, y, z, fill: 'solid', finish, zone })
const slab = (x0, x1, y0, y1, z, material, zone) => {
  for (let x = x0; x < x1; x++)
    for (let y = y0; y < y1; y++) cell(x, y, z, { top: material }, zone)
}
const module = (type, x, y, z, rot, cfg, extra = {}) => {
  const id = type + '-' + (modules.length + 1)
  modules.push({ id, type, x, y, z, rot, cfg, ...extra })
  return id
}

slab(0, 32, 0, 12, 6, 'floor.concrete')
slab(0, 32, 12, 24, 1, 'floor.tile', 'platform')
slab(-5, 37, 24, 28, 0, 'floor.track')
slab(0, 32, 8, 12, 0, 'floor.track')
slab(0, 5, 12, 16, 6, 'floor.concrete')
slab(27, 32, 12, 16, 6, 'floor.concrete')

const wall = (x, y) => {
  for (let z = 7; z <= 10; z++) {
    const material = z === 10 ? 'wall.enamel#d7a32f' : 'wall.enamel#e5e3dc'
    cell(x, y, z, { n: material, e: material, s: material, w: material, top: 'floor.concrete' })
  }
}
for (let x = 0; x < 32; x++) wall(x, 0)
for (let y = 1; y < 12; y++) wall(31, y)

for (let x = 7; x < 11; x++) module('tvm', x, 1, 6, 2, {})
for (let x = 21; x < 24; x++) module('vending', x, 1, 6, 2, {})
module('booth', 17, 3, 6, 0, { variant: 'info' }, { w: 3, d: 2 })
module('bench', 4, 3, 6, 0, { variant: 'steel-1' }, { w: 2 })
module('bench', 24, 4, 6, 0, { variant: 'steel-1' }, { w: 2 })
module('bin', 20, 1, 6, 2, {})
module('linemap', 14, 2, 6, 0, { variant: 'stand' })
module('exit', 27, 4, 6, 2, { name: 'A', inRate: 600, open: true, covered: true, bays: 1 })
for (let x = 0; x < 31; x++) {
  if (x >= 12 && x < 18) module('gate', x, 7, 6, 0, { dir: 'both', door: 'lane', variant: 'new' })
  else module('fence', x, 7, 6, 0, { variant: 'glass' })
  if (x < 12 || x > 16) module('fence', x, x < 5 || x >= 27 ? 15 : 11, 6, 0, { variant: 'glass' })
}
for (const [x, type, cfg] of [
  [12, 'stair', { width: 1, style: 'straight' }],
  [14, 'escalator', { incline: 30, dir: 'up' }],
  [16, 'escalator', { incline: 30, dir: 'down' }],
]) module(type, x, 20, 1, 2, cfg, {
  from: { x, y: 20, z: 1 }, to: { x, y: 11, z: 6 }, storeyHeight: 5,
})
module('lift', 28, 13, 1, 0, { style: 'glass', rises: [5] }, {
  from: { x: 28, y: 13, z: 1 }, to: { x: 28, y: 13, z: 6 }, storeyHeight: 5,
})
for (const x of [6, 23]) {
  module('bench', x, 17, 1, 0, { variant: 'steel-1' }, { w: 2 })
  module('bin', x + 2, 17, 1, 0, {})
}
for (const [y, edge, side, dir] of [[24, 23, 'right', 'up'], [9, 12, 'left', 'down']]) {
  const from = module('track', y === 24 ? -5 : 0, y, 1, 0, { line: '1', power: 'third-rail', dir }, { w: y === 24 ? 42 : 32, d: 3 })
  module('platform-edge', 1, edge, 1, 0, { line: '1', side, dir, from, psd: 'full' }, { w: 30 })
}

const document = {
  format: 'metro-save', formatVersion: 1, gameVersion: '0.2.0',
  name: '五丝广场站', nameEn: 'Wusi Square', city: 'guangzhou', seed: 101,
  levelBase: 1, storeyHeight: 5,
  service: { from: 23400, to: 84600 },
  static: { cells, modules, lines: [{
    id: '1', name: '1号线', colour: '#198386', stock: 'B', cars: 1,
    power: 'third-rail', psd: 'full', direction: 'both', terminus: 'through',
    travelSign: 1, stations: [], alightPerTrain: 34,
    headwayProfile: { peak: 150, offpeak: 240, late: 480 },
  }] },
}
const source = save ? readFileSync(save, 'utf8').replace(/^\uFEFF/, '') : JSON.stringify(document, null, 2)
const records = save ? JSON.parse(source).static : document.static
mkdirSync(output, { recursive: true })
writeFileSync(resolve(output, 'wusi-square.metro.json'), source)

const client = await connectUnityCapture({
  exePath: resolveUnityExe(exePath), language: 'en', width, height, output,
})
try {
  const loaded = await client.call('openDocument', { document: source, sourceId: 'sheet-01-unity' })
  if (loaded.cells !== records.cells.length || loaded.modules !== records.modules.length)
    throw new Error('Unity loaded an unexpected number of station records: ' + JSON.stringify(loaded))
  await client.call('setPresentation', {
    quality: 'ultra', upscaling: 'native', theme: 'blueprint', hideUi: false, hideUiCanvas: true, gridVisible: false, voidColor: '#141c28',
    activeLevel: 6, hideRoof: false, hideGround: true, hideWalls: false, autoCeiling: false,
  })
  // Park the section plane beyond the model so both storeys render opaque.
  await client.call('setSection', { cutaway: true, hideSurface: true, anchor: [0, 60, 0], azimuth: 0 })
  const camera = await client.call('setCamera', {
    position: [-29, 59, 40.7], target: [16, 14, 4],
    ortho: true, orthoZoom: 0.55, aspect: width / height,
  })
  const simulation = await client.call('simFastForward', {
    maxSimSeconds: 180, stepSimSeconds: 1, openDoorZ: 1, openDoorYCenter: 25.5, openDoorYTol: 2, pauseAfter: true,
  })
  if (!simulation.matched) throw new Error('The foreground train did not reach its capture position.')
  const capture = await client.call('capture.still', { path: resolve(output, 'cutaway.png'), width, height })
  writeFileSync(resolve(output, 'capture.json'), JSON.stringify({ loaded, camera, simulation, capture }, null, 2))
  writeFileSync(resolve(output, 'index.html'), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wusi Square | Unity cutaway</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; background: #0e151f; color: #eff3f8; font: 16px/1.5 system-ui, sans-serif }
  main { width: min(100% - 2rem, 1180px); margin: 2.5rem auto }
  h1 { font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.05; margin: 0 0 .5rem }
  p { color: #aebdcd; margin: .5rem 0 1.25rem }
  figure { margin: 0 0 1.25rem }
  img { display: block; width: 100%; height: auto; border-radius: .5rem }
  a { color: #a9d8ff }
  nav { display: flex; flex-wrap: wrap; gap: 1.25rem; margin-bottom: 2rem }
  summary { cursor: pointer; margin-bottom: 1rem }
</style>
<main>
  <h1>Wusi Square</h1>
  <p>Unity gameplay capture · Concourse and island platform</p>
  <figure>
    <img src="cutaway.png" width="${width}" height="${height}"
      alt="Isometric cutaway of Wusi Square with fare gates, escalators, a lift, and a train at the island platform">
  </figure>
  <nav aria-label="Downloads">
    <a href="cutaway.png">Full-resolution capture</a>
    <a href="wusi-square.metro.json" download>Station save</a>
  </nav>
  <details>
    <summary>Original concept sheet</summary>
    <img src="../../art/01-isometric-cutaway.svg" alt="Original Station Designer cutaway concept sheet" loading="lazy">
  </details>
</main>
</html>
`)
  console.log(JSON.stringify({ loaded, camera, simulation, capture }, null, 2))
} finally {
  await client.close()
}
