import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { STOCK, STOCK_CLASSES, trainLength } from '../game/src/sim/stock.ts'
import { finishPaletteGroups } from '../game/src/sim/finishes.ts'
import { gallery } from '../web/src/artworks.js'

const root = resolve('.preview/art-demo-saves')
const { values } = parseArgs({ options: {
  wusi: { type: 'string' }, section: { type: 'string' }, catalogue: { type: 'string' },
  boarding: { type: 'string' }, interchange: { type: 'string' }, park: { type: 'boolean' },
} })
// Approved capture inputs are tracked in art/saves/. The flags override any one
// of them for a one-off retake; the defaults keep the published sheets reproducible.
const approved = file => new URL('../art/saves/' + file + '.metro.json', import.meta.url)
const supplied = {
  '01': values.wusi ?? approved('01-cutaway'), '02': values.section ?? approved('02-section'),
  '04': values.catalogue ?? approved('04-catalogue'), '12': values.boarding ?? approved('12-boarding'),
  '13': values.interchange ?? approved('13-interchange'),
}
const zoo = JSON.parse(readFileSync(new URL('../unity/Assets/StationDesigner/Zoo/ZooSave.json', import.meta.url), 'utf8'))
const service = { from: 23400, to: 84600 }
const concrete = 'floor.concrete'
const tile = 'floor.tile'
const metal = 'wall.enamel#e4e3dc'
const gold = 'wall.enamel#e9b62b'
const range = (start, end) => Array.from({ length: end - start }, (_, i) => start + i)
const faces = finish => ({ n: finish, s: finish, e: finish, w: finish, top: finish, bottom: finish })

class Layout {
  cells = new Map()
  modules = []
  lines = []

  cell(x, y, z, finish, zone, tags) {
    this.cells.set([x, y, z].join(','), { x, y, z, fill: 'solid', finish, zone, tags })
  }

  void(x, y, z) {
    this.cells.set([x, y, z].join(','), { x, y, z, fill: 'void' })
  }

  slab(x0, x1, y0, y1, z, material = concrete, zone) {
    for (const x of range(x0, x1)) {
      for (const y of range(y0, y1)) this.cell(x, y, z, { top: material }, zone)
    }
  }

  block(x0, x1, y0, y1, z0, z1, material) {
    for (const x of range(x0, x1)) for (const y of range(y0, y1)) {
      for (const z of range(z0, z1)) this.cell(x, y, z, faces(material))
    }
  }

  piece(type, x, y, z, cfg = {}, rot = 0, dimensions = {}) {
    const id = type + '-' + (this.modules.length + 1)
    this.modules.push({ id, type, x, y, z, rot, cfg, ...dimensions })
    return id
  }

  run(type, x, y, z, nx, ny, nz, cfg = {}) {
    const rot = nx > x ? 1 : nx < x ? 3 : ny < y ? 2 : 0
    return this.piece(type, x, y, z, cfg, rot, {
      from: { x, y, z }, to: { x: nx, y: ny, z: nz }, storeyHeight: 5,
    })
  }

  lift(x, y, z, top) {
    this.run('lift', x, y, z, x, y, top, { style: 'glass', rises: Array((top - z) / 5).fill(5) })
  }

  line(id, stock, cars, colour, psd = 'full') {
    const line = {
      id, name: id + '号线', colour, stock, cars, power: STOCK[stock].power,
      psd, direction: 'both', terminus: 'through', travelSign: 1, stations: [],
      headwayProfile: { peak: 150, offpeak: 240, late: 480 }, alightPerTrain: 36,
    }
    this.lines.push(line)
    return line
  }

  track(line, x, y, z, length, { side, dir = 'up', rot = 0, bridge } = {}) {
    const from = this.piece('track', x, y, z, { line: line.id, power: line.power, dir, bridge },
      rot, { w: length, d: 3 })
    if (side) {
      const edgeX = rot === 0 ? x + 1 : x + (side === 'left' ? -1 : 3)
      const edgeY = rot === 0 ? y + (side === 'left' ? 3 : -1) : y + 1
      this.piece('platform-edge', edgeX, edgeY, z, { from, side, dir, line: line.id, psd: line.psd },
        rot, { w: length - 2 })
    }
  }

  get records() {
    return { cells: [...this.cells.values()], modules: this.modules, lines: this.lines }
  }
}

const fence = (l, x, y, z, rot = 0) => l.piece('fence', x, y, z, { variant: 'glass' }, rot)
const bench = (l, x, y, z) => l.piece('bench', x, y, z, { variant: 'steel-1' }, 0, { w: 1 })
const gate = (l, x, y, z, modern = false) => l.piece('gate', x, y, z, { dir: 'both', door: 'lane', ...(modern && { variant: 'new' }) })
const tvm = (l, x, y, z) => l.piece('tvm', x, y, z, {}, 2)
const exit = (l, x, y, z, name = 'A') => l.piece('exit', x, y, z, { name, open: true, covered: true, bays: 1, inRate: 900 })
const platform = (l, x0, x1, y0, y1, z) => l.slab(x0, x1, y0, y1, z, tile, 'platform')
const passage = (l, x0, x1, y, z) => {
  for (const x of range(x0, x1)) l.piece('tactile', x, y, z, { variant: 'guide' }, 1)
}
const wall = (l, x0, x1, y0, y1, z, height = 4) => {
  l.block(x0, x1, y0, y1, z + 1, z + height, metal)
  l.block(x0, x1, y0, y1, z + height, z + height + 1, gold)
}

// 01 — tools/sheet-01-hero-banded.mjs. 28 m wide, 10 m deep hall, 12 m island.
function cutaway() {
  const l = new Layout()
  l.slab(0, 28, 0, 7, 6, concrete, 'unpaid')
  l.slab(0, 28, 7, 10, 6, concrete, 'paid')
  l.slab(0, 6, 10, 13, 6, concrete, 'paid')
  l.slab(22, 28, 10, 13, 6, concrete, 'paid')
  wall(l, 0, 28, -1, 0, 6)
  wall(l, -1, 0, -1, 10, 6)
  platform(l, 0, 28, 10, 22, 1)
  const line = l.line('1', 'B', 2, '#2f7ef2')
  // The drawing isolates a single cab car. The live service uses a two-car set.
  l.track(line, 0, 7, 1, 28, { side: 'left' })
  l.track(line, 0, 22, 1, 28, { side: 'right', dir: 'down' })
  l.piece('door', 2, 0, 6, { variant: 'steel-2' }, 0, { w: 2 })
  for (const x of [5, 18]) l.piece('extinguisher', x, 0, 6, { variant: 'glass' }, 2)
  for (const x of [6, 12, 26]) l.piece('bin', x, 0, 6)
  for (const x of [7, 8, 9, 11]) tvm(l, x, 1, 6)
  for (const x of [23, 24, 25]) l.piece('vending', x, 1, 6, {}, 2)
  for (const x of [19, 20, 22]) l.piece('shelf', x, 0, 6, {}, 2)
  bench(l, 6, 4, 6)
  bench(l, 23, 6, 6)
  l.piece('billboard', 14, 0, 7.3, { variant: 'panorama', poster: 'landscape-guangdong-league-jpg' }, 2, { w: 3 })
  for (const x of range(0, 28)) {
    if (x >= 9 && x < 15) gate(l, x, 7, 6)
    else fence(l, x, 7, 6)
  }
  l.lift(3, 12, 1, 6)
  l.slab(12, 18, 9, 11, 6, concrete, 'paid')
  l.run('escalator', 12, 19, 1, 12, 10, 6, { incline: 30, dir: 'up' })
  l.run('escalator', 14, 19, 1, 14, 10, 6, { incline: 30, dir: 'down' })
  l.run('stair', 16, 19, 1, 16, 10, 6, { style: 'straight', width: 1 })
  passage(l, 6, 11, 5, 6)
  passage(l, 10, 16, 8, 6)
  return l
}

// 02 — tools/sheets-a.mjs. Convert the section's 26 px/m horizontal coordinates.
function verticalSection() {
  const l = new Layout()
  const x = px => Math.round((px - 200) / 26)
  const core = x(1140)
  l.slab(-2, 51, -7, 7, 0, 'floor.granite')
  l.slab(x(180), x(980), -5, 2, 8)
  for (const pier of [250, 466, 682, 898]) l.block(x(pier), x(pier) + 1, -3, -2, 1, 8, concrete)
  platform(l, x(180), x(980), -2, 2, 8)
  const elevated = l.line('1', 'A', 2, '#e5484d', 'none')
  const lower = l.line('2', 'B', 2, '#2f7ef2')
  const cross = l.line('3', 'L', 2, '#f2b32c', 'none')
  l.track(elevated, x(180), -5, 8, x(980) - x(180), { side: 'left' })
  l.slab(0, core, 0, 8, -5, concrete, 'unpaid')
  platform(l, 0, core, 0, 8, -10)
  l.track(lower, 0, 8, -10, core, { side: 'right' })
  platform(l, 0, 16, -5, 10, -15)
  platform(l, 19, core, -5, 10, -15)
  l.track(cross, 16, 12, -15, 28, { rot: 1 })
  for (const z of [-5, -10, -15]) {
    l.block(0, core, -1, 0, z + 1, z + 5, concrete)
    l.slab(core, 51, 0, 3, z, concrete, 'paid')
    l.slab(core, 51, 9, 12, z, concrete, 'paid')
    const low = z === -10 ? core + 9 : core + 1
    const high = z === -10 ? core + 1 : core + 10
    l.slab(low, low + 1, 3, 9, z, concrete, 'paid')
    l.slab(high, high + 1, 3, 9, z + 5, concrete, 'paid')
    l.run('escalator', low, 4, z, high, 4, z + 5, { dir: 'up', incline: 30 })
    if (z < -5) l.run('stair', low, 8, z, high, 8, z + 5, { style: 'straight', width: 1 })
  }
  l.lift(core, 1, -15, 0)
  exit(l, x(1336), 1, 0)
  l.piece('busstop', x(790), 4, 0, { variant: 'short' }, 0, { w: 4, d: 2 })
  l.piece('guidepost', x(1005), 3, 0)
  l.piece('bin', x(1080), 3, 0)
  for (const px of [252, 290]) l.piece('shelf', x(px), 1, -5, {}, 2)
  for (const px of [400, 430, 460, 490]) tvm(l, x(px), 1, -5)
  for (const px of [700, 734, 768, 802, 836, 870]) gate(l, x(px), 5, -5)
  for (const px of [950, 980, 1010]) l.piece('vending', x(px), 1, -5, {}, 2)
  for (const px of [664, 914, 1040]) fence(l, x(px), 5, -5)
  for (const [type, px] of [['extinguisher', 365], ['bin', 552], ['door', 1072]]) {
    l.piece(type, x(px), 1, -5, type === 'door' ? { variant: 'steel-2' } : {}, 2)
  }
  l.piece('billboard', x(604), 0, -4.05, { variant: 'panorama' }, 2, { w: 3 })
  bench(l, x(260), 5, -10)
  l.piece('bin', x(312), 5, -10)
  l.piece('extinguisher', x(460), 0, -10)
  return l
}

// 03 — game/src/app/captureBlocks.ts and the sheet's 3-specimen / 3-shape ordering.
function blocks() {
  const l = new Layout()
  l.cell(0, 0, 1)
  l.slab(8, 11, 0, 3, 1, 'floor.granite')
  l.slab(16, 19, 0, 3, 1, 'floor.granite')
  l.block(16, 19, 2, 3, 2, 4, 'wall.enamel')
  l.block(16, 17, 0, 2, 2, 4, 'wall.plaster')
  for (const x of range(0, 3)) l.cell(x, 7, 1, undefined, undefined, ['half-wall:n'])
  l.cell(5, 7, 1, undefined, undefined, ['tri-upper:n'])
  l.cell(9, 7, 1, undefined, undefined, ['tri-lower:n'])
  const finishes = finishPaletteGroups().flatMap(group => group.items)
  for (const [i, finish] of finishes.entries()) {
    l.cell(14 + (i % 4) * 2, 7 + Math.floor(i / 4) * 2, 1, faces(finish.id))
  }
  return l
}

// 04 — catalogue capture order in game/src/app/captureCards.ts, omitting walkway.
function catalogue() {
  const l = new Layout()
  const cards = [
    'gate', 'fence', 'tvm', 'vending', 'exit', 'escalator',
    'lift', 'stair', 'bench', 'shelf', 'checkout', 'bin',
    'guidepost', 'busstop', 'extinguisher', 'clock', 'cctv', 'billboard',
    'tv', 'sign', 'rail-signal', 'ac-unit', 'electrical-cabinet', 'desk',
  ]
  const variants = {
    gate: { dir: 'both', door: 'lane' }, fence: { variant: 'glass' },
    exit: { name: 'A', covered: true, open: true, bays: 1, inRate: 0 },
    bench: { variant: 'steel-1' }, busstop: { variant: 'short' },
    billboard: { variant: 'landscape' }, cctv: { variant: 'post' },
  }
  for (const [i, type] of cards.entries()) {
    const x = (i % 6) * 9, y = Math.floor(i / 6) * 14
    l.slab(x, x + 7, y, y + 11, 1, tile)
    if (type === 'lift') {
      l.slab(x + 2, x + 5, y + 3, y + 6, 6, tile)
      l.lift(x + 3, y + 4, 1, 6)
    } else if (type === 'stair' || type === 'escalator') {
      l.slab(x + 1, x + 6, y + 9, y + 11, 6, tile)
      l.run(type, x + 3, y + 1, 1, x + 3, y + 10, 6, { style: 'straight', dir: 'up', incline: 30, width: 1 })
    } else {
      if (['clock', 'billboard', 'extinguisher'].includes(type)) l.block(x + 1, x + 6, y + 3, y + 4, 2, 5, metal)
      l.piece(type, x + 3, y + 4, ['clock', 'billboard', 'tv', 'sign'].includes(type) ? 3 : 1,
        variants[type], 0, type === 'busstop' ? { w: 4, d: 2 } : {})
    }
  }
  return l
}

// 05/11 — the five stocks in the original order. Consist lengths for 05 come from the sheet's own rule.
function trainDisplay(consists) {
  const l = new Layout()
  const colours = ['#e5484d', '#2f7ef2', '#38b99a', '#7f8bf0', '#f2b32c']
  for (const [i, stock] of STOCK_CLASSES.entries()) {
    const cars = consists ? Math.max(6, STOCK[stock].consist[0]) : 2
    const line = l.line(String(i + 1), stock, cars, colours[i], 'none')
    const length = Math.ceil(trainLength(line)) + 6
    const y = consists ? i * 9 : 0
    const x = consists ? -Math.floor(length / 2) : i * 60
    l.slab(x, x + length, y, y + 3, 0, 'floor.track')
    l.track(line, x, y, 1, length)
  }
  if (!consists) {
    // Separate B-stock open-door specimen under the five car exhibits.
    const open = l.line('6', 'B', 2, colours[1])
    platform(l, 52, 98, 10, 17, 1)
    l.track(open, 52, 17, 1, 46, { side: 'right' })
  }
  return l
}

// 12 — tools/sheets-e.mjs, Panel A's 46 m boarding plan and Panel C's exit route.
function boarding() {
  const l = new Layout()
  const line = l.line('1', 'B', 2, '#2f7ef2')
  platform(l, 0, 46, 0, 8, 1)
  l.slab(0, 46, 8, 11, 0, 'floor.track')
  l.track(line, 0, 8, 1, 46, { side: 'right' })
  passage(l, 0, 46, 6, 1)
  l.slab(35, 46, -4, 8, 6, concrete, 'paid')
  l.slab(35, 46, -9, -4, 6, concrete, 'unpaid')
  l.slab(42, 46, -4, 7, 1, tile, 'platform')
  l.run('escalator', 43, 7, 1, 43, -2, 6, { dir: 'up', incline: 30 })
  for (const x of range(35, 46)) {
    if (x >= 39 && x <= 42) gate(l, x, -4, 6)
    else fence(l, x, -4, 6)
  }
  exit(l, 41, -8, 6)
  return l
}

// 13 — tools/sheet-13-two-line.mjs. Parallel elevated and underground roads, rear hall and right landing apron.
function interchange() {
  const l = new Layout()
  l.block(-10, 4, -10, 22, -15, 0, 'floor.soil')
  l.block(4, 44, -10, 2, -15, 0, 'floor.soil')
  l.block(4, 44, 2, 22, -15, -10, 'floor.soil')
  l.slab(-10, 4, -10, 22, 0, 'floor.granite')
  l.slab(4, 44, -10, 2, 0, 'floor.granite')
  for (const x of range(4, 44)) for (const y of range(2, 22)) l.void(x, y, 0)
  l.block(4, 44, 1, 2, -10, 0, concrete)
  l.block(3, 4, 2, 22, -10, 0, concrete)
  l.slab(4, 44, 2, 9, -5, concrete, 'paid')
  l.slab(4, 10, 9, 13, -5, concrete, 'paid')
  l.slab(38, 44, 9, 15, -5, concrete, 'paid')
  platform(l, 4, 44, 7, 17, -10)
  const below = l.line('2', 'B', 2, '#2f7ef2')
  const above = l.line('1', 'A', 2, '#e5484d', 'none')
  l.track(below, 4, 4, -10, 40, { side: 'left' })
  l.track(below, 4, 17, -10, 40, { side: 'right', dir: 'down' })
  l.slab(-2, 48, -7, 2, 11)
  platform(l, -2, 48, -4, 2, 12)
  l.track(above, -2, -7, 12, 50, { side: 'left' })
  for (const x of [6, 17, 29, 40]) for (const y of [-5, -1]) l.block(x, x + 1, y, y + 1, 1, 11, concrete)
  for (const x of range(-2, 48)) fence(l, x, 1, 12)
  for (const x of [-2, 47]) for (const y of range(-4, 1)) fence(l, x, y, 12, 1)
  for (const x of [7, 17, 27, 37]) bench(l, x, 0, 12)
  for (const x of [3, 22, 43]) l.piece('bin', x, 0, 12)
  for (const x of [0, 8, 16, 24, 32, 40, 46]) for (const y of [-3, 0]) {
    l.piece('pillar', x, y, 12, { size: 'slim', height: 4 })
  }
  for (const x of range(0, 12)) l.piece('roof', -2 + x * 4, -4, 16, { variant: 'truss' }, 0, { w: 4, d: 6 })
  exit(l, -3, 8, 0)
  l.piece('bin', -3, 14, 0)
  bench(l, -6, 13, 0)
  l.piece('guidepost', -2, 16, 0)
  l.piece('busstop', -8, 18, 0, { variant: 'short' }, 0, { w: 4, d: 2 })
  l.piece('door', 6, 2, -5, { variant: 'steel-2' }, 0, { w: 2 })
  for (const x of [9, 35]) l.piece('extinguisher', x, 2, -5)
  for (const x of [10, 17]) l.piece('bin', x, 2, -5)
  for (const x of [11, 12, 13, 15, 16]) tvm(l, x, 3, -5)
  for (const x of [38, 39, 40]) l.piece('vending', x, 3, -5, {}, 2)
  for (const x of [31, 32, 34]) l.piece('shelf', x, 2, -5, {}, 2)
  bench(l, 9, 6, -5)
  bench(l, 36, 7, -5)
  for (const x of range(4, 44)) {
    if (x >= 18 && x < 24) gate(l, x, 6, -5, true)
    else fence(l, x, 6, -5)
  }
  l.piece('billboard', 25, 2, -3.7, { variant: 'panorama' }, 2, { w: 3 })
  l.lift(8, 10, -10, -5)
  for (const y of [10, 12]) l.run('escalator', 29, y, -10, 38, y, -5, { dir: 'up', incline: 30 })
  bench(l, 12, 12, -10)
  bench(l, 25, 12, -10)
  l.piece('bin', 6, 12, -10)
  l.piece('bin', 41, 12, -10)
  passage(l, 13, 21, 5, -5)
  passage(l, 20, 41, 8, -5)
  return l
}

const specs = {
  '01': [cutaway, 6],
  '02': [verticalSection, 0],
  '03': [blocks, 1],
  '04': [catalogue, 1],
  '05': [() => trainDisplay(true), 1],
  '06': [null, -10],
  '07': [null, -10],
  '09': [null, -15],
  '11': [() => trainDisplay(false), 1],
  '12': [boarding, 1],
  '13': [interchange, 0],
}

mkdirSync(root, { recursive: true })
const entries = []
for (const art of gallery.en.artworks) {
  const [build, activeLevel] = specs[art.id]
  const chinese = gallery.zh.artworks.find(item => item.id === art.id)
  const source = supplied[art.id] ? readFileSync(supplied[art.id]) : null
  const existing = source ? JSON.parse(source.toString('utf8').replace(/^\uFEFF/, '')) : null
  const { cells, modules, lines } = existing?.static ?? (build ? build().records : zoo.static)
  const station = {
    format: 'metro-save', formatVersion: 1, gameVersion: '0.2.0',
    name: chinese.title, nameEn: art.title, city: 'guangzhou', seed: build ? 101 : zoo.seed,
    levelBase: build ? (['02', '13'].includes(art.id) ? 0 : 1) : zoo.levelBase,
    storeyHeight: 5, activeLevel, service: build ? service : zoo.service,
    peaks: zoo.peaks, calendar: zoo.calendar, demand: zoo.demand,
    static: { cells, modules, lines },
  }
  const file = chinese.file.replace('.svg', '.metro.json')
  const output = existing ?? station
  if (values.park) {
    output.name = '公园'
    output.nameEn = 'Park'
  }
  writeFileSync(resolve(root, file), source && !values.park ? source : JSON.stringify(output))
  entries.push({ id: art.id, file, art: chinese.file, title: art.title, cells: cells.length, modules: modules.length, lines: lines.length })
  console.log(file, cells.length, 'cells,', modules.length, 'modules')
}
writeFileSync(resolve(root, 'index.json'), JSON.stringify(entries, null, 2))
const links = entries.sort((a, b) => a.id.localeCompare(b.id)).map(entry =>
  `<li><a href="${entry.file}" download>${entry.id} · ${entry.title}</a> <a class="reference" href="../../art/${entry.art}">Reference</a></li>`,
).join('\n')
writeFileSync(resolve(root, 'index.html'), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Station Designer demo saves</title>
<style>
  body { margin: 2.5rem auto; padding: 0 1rem; max-width: 52rem; background: #141c28; color: #eef3f9; font: 1rem/1.6 system-ui, sans-serif }
  a { color: #bbdfff }
  ul { padding: 0; list-style: none }
  li { display: flex; gap: 1rem; justify-content: space-between; padding: .75rem 0; border-bottom: 1px solid #364251 }
  .reference { color: #aab9cc }
</style>
<h1>Station Designer demo saves</h1>
<p>Open a .metro.json file in Station Designer to edit its layout.</p>
<ul>
${links}
</ul>
</html>
`)
