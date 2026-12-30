import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { connectUnityCapture, resolveUnityExe } from './demo-video/unity-capture.mjs'
import { gallery } from '../web/src/artworks.js'

const { values: { save, exe, sheet: selected } } = parseArgs({
  options: { save: { type: 'string' }, exe: { type: 'string' }, sheet: { type: 'string' } },
})
const output = resolve('.preview/unity-art-gallery')
const width = 1920, height = 1200
const background = '#141c28'
const ids = gallery.en.artworks.map(art => art.id)
if (!save || (selected && !ids.includes(selected))) {
  throw new Error('Usage: node tools/capture-unity-gallery.mjs --save <Wusi Square save> [--sheet <id>] [--exe <player>]')
}
const wusi = JSON.parse(readFileSync(save, 'utf8').replace(/^\uFEFF/, ''))
mkdirSync(output, { recursive: true })

const client = await connectUnityCapture({
  exePath: resolveUnityExe(exe), language: 'en', width, height, output,
})
const manifestPath = resolve(output, 'captures.json')
let manifest = {}
if (selected) {
  try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}
const call = (method, params) => client.call(method, params)
const run = id => !selected || selected === id
const useWusi = (...list) => list.some(run)
let currentShot

async function open(document, id) {
  const loaded = await call('openDocument', { document: JSON.stringify(document), sourceId: id })
  const { cells, modules } = document.static
  if (loaded.cells !== cells.length || loaded.modules !== modules.length) {
    throw new Error(id + ' did not load all station records: ' + JSON.stringify(loaded))
  }
}

async function presentation(options = {}) {
  await call('setPresentation', {
    quality: 'ultra', upscaling: 'native', theme: 'blueprint',
    hideUi: false, hideUiCanvas: true, gridVisible: false, voidColor: background,
    hideRoof: false, hideGround: true, hideWalls: false, autoCeiling: false, cutaway: false,
    ...options,
  })
}

async function section(anchor = [0, 300, 0], azimuth = 0) {
  await call('setSection', { cutaway: true, hideSurface: true, anchor, azimuth })
}

async function camera(position, target, lens = {}) {
  await call('setCamera', { position, target, aspect: width / height, publishToUi: true, ...lens })
}

async function still(id, shot, en, zh, compositeUi = false, shotHeight = height) {
  currentShot = id + '-' + shot
  const file = currentShot + '.png'
  const capture = await call('capture.still', { path: resolve(output, file), width, height: shotHeight, compositeUi })
  if (capture.width !== width || capture.height !== shotHeight || capture.bytes < 12000) {
    throw new Error('Unexpected Unity capture: ' + JSON.stringify(capture))
  }
  manifest[id] ??= []
  manifest[id].push({ file, en, zh, height: shotHeight })
  console.log('Captured ' + currentShot)
}

const simulate = options => call('simFastForward', { stepSimSeconds: 1, pauseAfter: true, ...options })

function exhibit(name, cells, modules) {
  return { ...wusi, name, nameEn: name, activeLevel: 1, static: { cells, modules, lines: [] } }
}

function buildExhibit() {
  const cells = []
  const add = (x, y, z, material, shape) => cells.push({
    x, y, z, fill: 'solid', shape,
    finish: { top: material, n: material, e: material, s: material, w: material },
  })
  add(1, 5, 1, 'floor.concrete')
  for (let x = 4; x < 8; x++) for (let y = 4; y < 8; y++) add(x, y, 1, 'floor.granite')
  for (let x = 10; x < 16; x++) {
    for (let y = 2; y < 9; y++) add(x, y, 1, 'floor.tile')
    for (let z = 2; z < 5; z++) add(x, 2, z, 'wall.enamel#468b93')
  }
  for (let y = 3; y < 9; y++) for (let z = 2; z < 5; z++) add(15, y, z, 'wall.enamel#468b93')
  for (let x = 18; x < 22; x++) {
    for (let y = 4; y < 8; y++) add(x, y, 1, 'floor.marble')
    add(x, 4, 2, 'wall.enamel#d7a32f', { kind: 'half', side: 'n' })
    add(x, 6, 2, 'wall.enamel#cf6653', { kind: 'triangle', triangle: 'plan', side: 'n' })
  }
  return exhibit('Block workshop', cells, [])
}

function equipmentExhibit() {
  const cells = [], modules = []
  const items = [
    ['tvm'], ['gate', { variant: 'new', dir: 'both', door: 'lane' }], ['vending'],
    ['bench', { variant: 'steel-1' }], ['bin'], ['extinguisher', { variant: 'glass' }],
    ['linemap', { variant: 'stand' }], ['guidepost'], ['fence', { variant: 'glass' }],
    ['shelf', { variant: 'cooler-dark' }], ['bench', { variant: 'seat-1' }], ['electrical-cabinet'],
    ['booth', { variant: 'info' }, { w: 2, d: 2 }], ['cctv', { variant: 'post' }], ['tactile', { variant: 'guide' }],
    ['exit', { name: 'A', inRate: 0, open: true, covered: true, bays: 1 }], ['busstop', { variant: 'short' }, { w: 4, d: 2 }], ['lift', { style: 'glass', rises: [5] }],
  ]
  for (const [index, [type, cfg = {}, extra = {}]] of items.entries()) {
    const x = (index % 6) * 6, y = Math.floor(index / 6) * 7
    for (let a = 0; a < 5; a++) for (let b = 0; b < 6; b++) {
      cells.push({ x: x + a, y: y + b, z: 1, fill: 'solid', finish: { top: 'floor.tile' } })
    }
    const lift = type === 'lift' ? { from: { x: x + 1, y: y + 1, z: 1 }, to: { x: x + 1, y: y + 1, z: 6 } } : {}
    modules.push({ id: 'equipment-' + index, type, x: x + 1, y: y + 1, z: 1, rot: 2, cfg, ...extra, ...lift })
  }
  return exhibit('Equipment workshop', cells, modules)
}

function stockExhibit(stock) {
  const cells = []
  for (let x = -26; x < 76; x++) for (let y = 0; y < 4; y++) {
    cells.push({ x, y, z: 0, fill: 'solid', finish: { top: 'floor.track' } })
  }
  const power = stock === 'L' ? 'third-rail' : 'overhead'
  const module = { id: 'stock-track', type: 'track', x: -26, y: 0, z: 1, rot: 0, w: 102, d: 3, cfg: { line: '1', dir: 'up', power } }
  const document = exhibit('Rolling stock ' + stock, cells, [module])
  document.static.lines = [{ ...wusi.static.lines[0], id: '1', stock, cars: 2, direction: 'up', power }]
  return document
}

try {
  for (const id of ids.filter(run)) delete manifest[id]
  if (useWusi('01', '07', '09')) {
    await open(wusi, 'wusi-square-gallery')
    await presentation({ activeLevel: 6 })
    await section()
    await camera([-29, 59, 40.7], [16, 14, 4], { ortho: true, orthoZoom: 0.55 })
    const dwell = await simulate({ maxSimSeconds: 180, openDoorZ: 1, openDoorYCenter: 25.5, openDoorYTol: 2 })
    if (!dwell.matched) throw new Error('Wusi Square train did not berth')
    if (run('01')) await still('01', 'cutaway', 'Wusi Square cutaway', '五丝广场站剖切')
    if (run('07')) {
      await presentation({ activeLevel: 6, gridVisible: true, uiWidth: width, uiHeight: height, publishToUi: true })
      await still('07', 'workspace', 'Station editing workspace', '车站编辑界面', true)
      await section()
    }
    if (run('09')) {
      await still('09', 'cutaway', 'Orthographic cutaway', '正交剖切')
      await camera([16, 14.1, 62], [16, 14, 4], { ortho: true, orthoZoom: 0.49 })
      await still('09', 'plan', 'Overhead plan', '俯视平面')
      await camera([1, 4, 8.9], [24, 7, 7.7], { ortho: false, fov: 63 })
      await still('09', 'concourse', 'Concourse at eye level', '站厅平视')
    }
  }

  if (run('03')) {
    await open(buildExhibit(), 'block-workshop')
    await presentation({ activeLevel: 1 })
    await section()
    await camera([-20, 40, 30], [11, 5, 2], { ortho: true, orthoZoom: 0.52 })
    await still('03', 'workshop', 'Single block, stitched floors, walls and shaped blocks', '单块、连续地面、墙体与异形方块')
  }
  if (run('04')) {
    const equipment = equipmentExhibit()
    await open(equipment, 'equipment-workshop')
    await presentation({ activeLevel: 1 })
    await section()
    await camera([5, 53, 42], [17, 10, 2], { ortho: true, orthoZoom: 0.57 })
    await still('04', 'workshop', 'Equipment and furnishings on individual display pads', '独立展台上的车站设备与陈设')
    for (const [row, en, zh] of [
      [0, 'Fare and passenger amenities', '购票、检票与乘客设施'],
      [1, 'Wayfinding, partitions and furnishings', '导向标识、隔栏与陈设'],
      [2, 'Service, access and vertical circulation', '服务设施、出入口与垂直交通'],
    ]) {
      const rowStart = row * 7
      const y = rowStart + 3
      const onRow = item => item.y >= rowStart && item.y < rowStart + 7
      await open(exhibit('Equipment workshop', equipment.static.cells.filter(onRow),
        equipment.static.modules.filter(onRow)), 'equipment-row-' + row)
      await presentation({ activeLevel: 1 })
      await section()
      await camera([17, y + 24, 18], [17, y, 2.9], { ortho: true, orthoZoom: 0.30 })
      await still('04', 'row-' + (row + 1), en, zh, false, 740)
    }
  }

  if (run('05') || run('11')) {
    for (const stock of ['A', 'B', 'C', 'D', 'L']) {
      await open(stockExhibit(stock), 'stock-' + stock)
      await presentation({ activeLevel: 1 })
      await section()
      const train = await simulate({ maxSimSeconds: 180, openDoorZ: 1 })
      if (!train.matched || !train.trains.some(item => item.stock === stock && item.visible)) {
        throw new Error('Unable to berth stock ' + stock + ': ' + JSON.stringify(train))
      }
      if (run('05')) {
        await camera([25, 69, 8], [25, 1.5, 2.4], { ortho: true, orthoZoom: 0.115 })
        await still('05', 'stock-' + stock, 'Stock ' + stock + ' · Two-car consist', stock + ' 型 · 两节编组', false, 510)
      }
      if (run('11')) {
        await camera([52, 13, 9], [37, 1.5, 2.1], { ortho: false, fov: 52 })
        await still('11', 'stock-' + stock, 'Stock ' + stock + ' · Cab and body', stock + ' 型 · 车头与车身')
      }
    }
  }

  if (run('06')) {
    await call('openDemo', { id: 'tianhe', publishToUi: true })
    await presentation({ activeLevel: -5, hideRoof: true, autoCeiling: true, showLevels: false,
      uiWidth: width, uiHeight: height, publishToUi: true })
    await camera([27, -96, 32], [-2, -44, -4], { fov: 46, ortho: false })
    await simulate({ minSimTime: 23730, maxSimSeconds: 340, stepSimSeconds: 2 })
    const visible = await call('ui.eval', { code: `new Promise(done => {
      window.__metro?.getState?.()?.setTimePanel?.(true);
      requestAnimationFrame(() => requestAnimationFrame(() => done(Boolean(document.querySelector('.knob input[type=range]')))));
    })` })
    if (!visible) throw new Error('Demand controls did not open')
    await still('06', 'demand', 'Tianhe Park demand and service controls', '天河公园客流与运营时段设置', true)
    await call('ui.eval', { code: 'window.__metro?.getState?.()?.setTimePanel?.(false); true' })
  }

  if (run('12')) {
    await call('openDemo', { id: 'zoo' })
    await presentation({ activeLevel: -15, hideRoof: true, autoCeiling: true, showLevels: false })
    const boarding = await simulate({ minPopulation: 150, openDoorZ: -15, openDoorMinDwell: 4, maxSimSeconds: 1200 })
    if (!boarding.matched) throw new Error('Zoo boarding conditions were not reached')
    await camera([61, 3, -12.9], [83, -2, -13.4], { fov: 60, ortho: false })
    await still('12', 'boarding', 'Zoo platform with train and screen doors open', '动物园站台列车与屏蔽门开启')
    await camera([80, 2.3, -12.55], [62, -1.2, -13.35], { fov: 60, ortho: false })
    await still('12', 'door-line', 'Boarding viewed along the screen doors', '沿屏蔽门观察乘客上下车')
  }

  if (run('02') || run('13')) {
    await call('openDemo', { id: 'tanwei' })
    await presentation({ activeLevel: 10, hideRoof: true })
    await simulate({ minSimSeconds: 180, maxSimSeconds: 180, stepSimSeconds: 2 })
    if (run('02')) {
      await section([18, 0, 0], 270)
      await camera([-77, 0, 7], [18, 0, 1], { ortho: true, orthoZoom: 0.25 })
      await still('02', 'section', 'Tanwei cross-section through street, concourse and platforms', '坦尾站剖面，贯穿街面、站厅与站台')
      await camera([-70, 9, 5], [18, 9, 0], { ortho: true, orthoZoom: 0.16 })
      await still('02', 'connections', 'Detail of the stacked levels at the crossing', '交汇处的多层结构细节')
    }
    if (run('13')) {
      await presentation({ activeLevel: 10 })
      await call('setExploded', {
        open: true, theme: 'blueprint', voidColor: background, width, height,
        floors: [
          { level: -10, visible: true, walls: true, dxFrac: 0.07, dyFrac: -0.12 },
          { level: -5, visible: false, walls: true },
          { level: 0, visible: true, walls: true },
          { level: 5, visible: true, walls: true, dxFrac: -0.08, dyFrac: -0.035 },
          { level: 10, visible: true, walls: true, dxFrac: -0.055, dyFrac: -0.02 },
        ],
        fitXDiv: 1.82, fitYDiv: 1.70,
      })
      await still('13', 'interchange', 'Tanwei’s elevated Line 5 and underground Line 6', '坦尾站高架五号线与地下六号线')
      await call('setExploded', { open: false })
    }
  }
} catch (error) {
  console.error('Last capture:', currentShot)
  throw error
} finally {
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
  await client.close()
}

for (const language of ['en', 'zh']) {
  const chinese = language === 'zh'
  const title = chinese ? '车站设计师 · Unity 实机图集' : 'Station Designer · Unity capture gallery'
  const contents = gallery[language].artworks.filter(art => manifest[art.id]?.length)
  const otherPage = chinese ? 'index.html' : 'zh.html'
  const original = chinese ? '原概念图' : 'Original concept sheet'
  const sections = contents.map(art => `
    <section id="sheet-${art.id}">
      <h2>${art.id} · ${art.title}</h2>
      <div class="shots ${manifest[art.id].length > 1 ? 'multiple' : ''}">
        ${manifest[art.id].map(shot => `
        <figure>
          <a href="${shot.file}"><img src="${shot.file}" width="${width}" height="${shot.height ?? height}" alt="${shot[language]}" loading="lazy"></a>
          <figcaption>${shot[language]}</figcaption>
        </figure>`).join('')}
      </div>
      <a class="original" href="../../art/${art.file}">${original}</a>
    </section>`).join('')
  writeFileSync(resolve(output, chinese ? 'zh.html' : 'index.html'), `<!doctype html>
<html lang="${language}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; background: #0d141e; color: #eef3f9; font: 16px/1.55 system-ui, sans-serif }
  main { width: min(100% - 2rem, 1240px); margin: 2.5rem auto }
  header { border-bottom: 1px solid #334150; padding-bottom: 1.3rem }
  h1 { font-size: clamp(1.9rem, 4vw, 3.2rem); line-height: 1.05; margin: .6rem 0 1.25rem }
  h2 { font-size: clamp(1.25rem, 3vw, 1.75rem); margin-bottom: .75rem }
  a { color: #aedaff }
  nav { display: flex; flex-wrap: wrap; gap: .45rem 1.15rem }
  section { padding: 1.15rem 0 1.55rem; border-bottom: 1px solid #334150 }
  .shots { display: grid; gap: 1rem }
  @media (min-width: 780px) { .multiple { grid-template-columns: repeat(2, minmax(0, 1fr)) } }
  figure { margin: 0 }
  img { display: block; width: 100%; height: auto; border-radius: .45rem; background: #141c28 }
  figcaption, .original { display: block; margin-top: .5rem; font-size: .9rem }
  figcaption { color: #b4c2d1 }
</style>
<main>
  <header>
    <a href="${otherPage}">${chinese ? 'English' : '中文'}</a>
    <h1>${title}</h1>
    <nav aria-label="${chinese ? '图集目录' : 'Sheets'}">
      ${contents.map(art => `<a href="#sheet-${art.id}">${art.nav}</a>`).join(' ')}
    </nav>
  </header>
  ${sections}
</main>
</html>
`)
}
