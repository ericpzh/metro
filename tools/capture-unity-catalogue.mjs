import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { connectUnityCapture, resolveUnityExe } from './demo-video/unity-capture.mjs'
import { benchSeatXs, benchSpec } from '../game/src/sim/benches.ts'
import { readArtReference } from './unity-art-reference.mjs'

const { values: { save, exe, '4k': uhd }, positionals: requested } = parseArgs({
  options: { save: { type: 'string', default: '.preview/art-demo-saves/04-module-catalogue.metro.json' },
    exe: { type: 'string' }, '4k': { type: 'boolean' } },
  allowPositionals: true,
})
const output = resolve(uhd ? '.preview/art-demo-saves/unity-catalogue-4k' : '.preview/art-demo-saves/unity-catalogue')
const frames = resolve(output, 'frames')
mkdirSync(frames, { recursive: true })
const document = JSON.parse(readFileSync(save, 'utf8').replace(/^\uFEFF/, ''))
const { modules } = document.static
const order = [
  'gate', 'fence', 'tvm', 'vending', 'exit', 'escalator',
  'lift', 'stair', 'bench', 'shelf', 'checkout', 'bin',
  'guidepost', 'busstop', 'extinguisher', 'clock', 'cctv', 'billboard',
  'tv', 'sign', 'rail-signal', 'ac-unit', 'electrical-cabinet', 'desk',
]
const cards = new Map(order.map(type => {
  const matches = modules.filter(module => module.type === type)
  if (matches.length !== 1) throw new Error('Expected exactly one ' + type)
  return [type, matches[0]]
}))
for (const type of requested) if (!cards.has(type)) throw new Error('Unknown card ' + type)

const width = uhd ? 3840 : 980, height = uhd ? 2160 : 800
const background = '#0d141d'
// The vectors reproduce the original catalogue's directional conventions in document axes.
const defaultView = [1, -1.2, .85]
const readableWall = [1, 1.15, .8]
const views = {
  exit: [-1, 1.2, .85],
  escalator: [1, -.45, .72],
  stair: [1, -.45, .72],
  tvm: [.52, -1, .3],
  vending: [.48, -1, .24],
  shelf: [.45, -1, .24],
  clock: [.9, .75, -.55],
  billboard: readableWall,
  sign: readableWall,
  'rail-signal': [.4, -1, .45],
  'electrical-cabinet': [.36, -1, .33],
}
const spans = { escalator: 7.8, stair: 7.8, exit: 6.0, lift: 5.5, busstop: 4.6 }
const centres = { clock: .4, sign: .3, billboard: .4, tv: .4, cctv: 1.5, exit: 1.1 }

async function cropCard(path, type) {
  const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const rgb = [...data.subarray(0, 3)]
  let left = info.width, top = info.height, right = -1, bottom = -1
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * 3
    if (Math.max(Math.abs(rgb[0] - data[i]), Math.abs(rgb[1] - data[i + 1]), Math.abs(rgb[2] - data[i + 2])) < 12) continue
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (right - left < 10 || bottom - top < 10) throw new Error('Model missing from ' + type + ' capture')
  if (left === 0 || top === 0 || right === info.width - 1 || bottom === info.height - 1)
    throw new Error(type + ' is clipped by the capture frame')
  const margin = 5
  left = Math.max(0, left - margin)
  top = Math.max(0, top - margin)
  right = Math.min(info.width - 1, right + margin)
  bottom = Math.min(info.height - 1, bottom + margin)
  const colour = { r: rgb[0], g: rgb[1], b: rgb[2] }
  const scale = uhd ? 2.5 : 1
  return sharp(path).extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .resize(352 * scale, 284 * scale, { fit: 'contain', background: colour })
    .extend({ left: 20 * scale, right: 20 * scale, top: 18 * scale, bottom: 18 * scale, background: colour }).png().toBuffer()
}

const capture = await connectUnityCapture({
  exePath: resolveUnityExe(exe), language: 'zh', width: 1600, height: 900, output, fullscreen4k: uhd,
})
try {
  for (const type of requested.length ? requested : order) {
    const module = cards.get(type)
    // Use the saved module and its rotation. Omit the display pads and other
    // modules from the temporary capture document to match the original cards.
    const specimen = {
      ...document,
      static: { ...document.static, cells: [], modules: [module], lines: [] },
    }
    const loaded = await capture.call('openDocument', {
      document: JSON.stringify(specimen), sourceId: 'catalogue-' + type,
    })
    if (loaded.modules !== 1) throw new Error('Unity dropped the ' + type + ' record')
    await capture.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', theme: 'blueprint', hideUi: false, hideUiCanvas: true,
      gridVisible: false, hideGround: true, hideRoof: false, hideWalls: false, voidColor: background,
    })
    await capture.call('setSection', {
      cutaway: true, hideSurface: true, anchor: [0, 240, 0], azimuth: 0,
    })
    const { from, to, x, y, z, rot } = module
    const midpoint = from && to
    const target = midpoint
      ? [(from.x + to.x) / 2 + .5, (from.y + to.y) / 2 + .5, (from.z + to.z) / 2 + .6]
      : [x + .5, y + .5, z + (centres[type] ?? 1)]
    const [dx, dy, dz] = views[type] ?? defaultView
    const yaw = (type === 'lift' ? 0 : rot ?? 0) * Math.PI / 2
    const offset = [dx * Math.cos(yaw) - dy * Math.sin(yaw), dx * Math.sin(yaw) + dy * Math.cos(yaw), dz]
    const distance = midpoint || type === 'exit' ? 13 : 5
    const position = target.map((value, i) => value + offset[i] * distance)
    const pose = { target, position, ortho: true, aspect: width / height }
    const measured = await capture.call('setCamera', { ...pose, orthoZoom: 1 })
    const orthoZoom = Math.max(.06, (spans[type] ?? 3.4) / measured.orthoSize)
    const path = resolve(frames, type + '-raw.png')
    for (const factor of [1, 1.6, 2.4]) {
      await capture.call('setCamera', { ...pose, orthoZoom: orthoZoom * factor })
      await capture.call('capture.still', { path, width, height })
      try {
        writeFileSync(resolve(frames, type + '.png'), await cropCard(path, type))
        break
      } catch (error) {
        if (factor === 2.4 || !error.message.includes('clipped')) throw error
      }
    }
    console.log('Captured ' + type)
  }
} finally {
  await capture.close()
}

for (const suffix of ['', '-en']) {
  const file = '04-module-catalogue' + suffix + '.svg'
  const reference = readArtReference(file)
  const images = /(<image\b[^>]*?href=")data:image\/png;base64,[^"]+/g
  const count = [...reference.matchAll(images)].length
  if (count !== order.length) throw new Error('Unexpected image count in ' + file + ': ' + count)
  let i = 0
  const sheet = reference.replace(images, (_, start) => {
    const data = readFileSync(resolve(frames, order[i++] + '.png')).toString('base64')
    return start + 'data:image/png;base64,' + data
  })
  const seats = benchSeatXs(benchSpec(cards.get('bench').cfg?.variant)).length
  const captions = sheet
    .replace(/<text\b[^>]*>\s*\d[^<]*(?: cells| 格)<\/text>/gu, '')
    .replace('可坐 1 人', `可坐 ${seats} 人`)
    .replace('Seating for 1 person', `Seating for ${seats} ${seats === 1 ? 'person' : 'people'}`)
  writeFileSync(resolve(output, file), captions)
}
