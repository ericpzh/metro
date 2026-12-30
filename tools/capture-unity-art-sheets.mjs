import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { connectUnityCapture, resolveUnityExe } from './demo-video/unity-capture.mjs'
import { trainLength } from '../game/src/sim/stock.ts'

const { values, positionals } = parseArgs({
  options: {
    wusi: { type: 'string' }, section: { type: 'string' }, interchange: { type: 'string' },
    boarding: { type: 'string' },
    saves: { type: 'string', default: '.preview/art-demo-saves' }, exe: { type: 'string' },
    'ui-locale': { type: 'string' }, '4k': { type: 'boolean' },
  },
  allowPositionals: true,
})
const output = resolve('.preview/unity-art-sheets')
const uhd = values['4k']
const media = resolve(output, uhd ? 'media-4k' : 'media')
mkdirSync(media, { recursive: true })
const files = JSON.parse(readFileSync(resolve(values.saves, 'index.json'), 'utf8'))
const overrides = { '01': values.wusi, '02': values.section, '12': values.boarding, '13': values.interchange }
const read = id => JSON.parse(readFileSync(
  overrides[id] ?? resolve(values.saves, files.find(file => file.id === id).file), 'utf8',
).replace(/^\uFEFF/, ''))
const selected = id => !positionals.length || positionals.includes(id)
const localize = name => values['ui-locale'] === 'zh' ? name + '-zh' : name
const client = await connectUnityCapture({
  exePath: resolveUnityExe(values.exe), language: values['ui-locale'] ?? 'en', width: 1600, height: 1000, output,
  fullscreen4k: uhd,
})
const widths = uhd ? {
  standard: [3840, 2160], wide: [3840, 1280], stockSide: [3840, 928], stockBody: [3840, 1636],
  cab: [1380, 2160], portrait: [1850, 2160],
} : {
  standard: [1440, 900], wide: [1440, 480], stockSide: [960, 232], stockBody: [864, 368],
  cab: [450, 704], portrait: [880, 1028],
}
const background = '#141c28'
const call = (method, params) => client.call(method, params)
let station

async function open(id, document = read(id), source = id) {
  station = document
  const loaded = await call('openDocument', { document: JSON.stringify(document), sourceId: 'art-sheet-' + source })
  if (loaded.cells !== document.static.cells.length || loaded.modules < document.static.modules.length)
    throw new Error('Unity dropped records for ' + source + ': ' + JSON.stringify(loaded))
  if (loaded.modules > document.static.modules.length)
    console.log('Unity added ' + (loaded.modules - document.static.modules.length) + ' records while loading ' + source)
  console.log('Loaded sheet ' + source + ' · ' + loaded.cells + ' cells · ' + loaded.modules + ' modules')
}

async function view(options = {}) {
  await call('setPresentation', {
    quality: 'ultra', upscaling: 'native', theme: 'blueprint', activeLevel: 1,
    hideUi: false, hideUiCanvas: true, hideGround: true, hideRoof: false, hideWalls: false,
    gridVisible: false, autoCeiling: false, cutaway: false, voidColor: background,
    uiScale: uhd ? (options.uiWidth === widths.portrait[0] ? 2.1 : 2.4) : 1,
    ...options,
  })
}

const section = (anchor = [0, 500, 0], azimuth = 0) => call('setSection', {
  cutaway: true, hideSurface: true, anchor, azimuth,
})

async function camera(position, target, { size, frame = 'standard', fov = 48, ui = false } = {}) {
  const [width, height] = widths[frame]
  const pose = { position, target, ortho: size !== undefined, fov, aspect: width / height, publishToUi: ui }
  const baseline = await call('setCamera', { ...pose, orthoZoom: 1 })
  if (size !== undefined) return call('setCamera', { ...pose, orthoZoom: Math.max(.06, size / baseline.orthoSize) })
  return baseline
}

async function still(name, frame = 'standard', compositeUi = false) {
  const [width, height] = widths[frame]
  const path = resolve(media, name + '.png')
  if (compositeUi) {
    // Wait for WebView2 CSS transitions/animations and layout to settle after UI toggles or resize.
    await call('ui.eval', { code: `new Promise(done => {
      const wait = () => {
        const active = (document.getAnimations?.({ subtree: true }) ?? [])
          .filter(a => a.playState === 'running');
        if (!active.length) return requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => done(true), 250)));
        setTimeout(wait, 60);
      };
      setTimeout(wait, 180);
    })` })
  }
  const image = await call('capture.still', {
    path, width, height, compositeUi, ...(compositeUi ? { syncUi: true, rafs: 4 } : {}),
  })
  if (image.bytes < 10000) throw new Error('Empty frame: ' + name)
  console.log('Captured ' + name)
  return path
}

async function advance(params) {
  return call('simFastForward', { maxSimSeconds: 160, stepSimSeconds: 1, pauseAfter: true, ...params })
}

async function movie(name, frame = 'standard', simulatedSeconds = 46) {
  const [width, height] = widths[frame]
  const fps = 12, frames = frame === 'stockSide' || frame === 'stockBody' ? 72 : 132
  const outputMp4 = resolve(media, name + '.mp4')
  await call('bridge', { type: 'sim.play', payload: { playing: true } })
  await call('capture.start', { outputMp4, width, height, fps, crf: uhd ? 16 : 22 })
  await call('capture.batch', { frames, simDeltaPerFrame: simulatedSeconds / (frames - 1) }, 480000)
  await call('capture.finish')
  if (!uhd) encodeGif(name, width, ['-i', outputMp4])
  else if (frame !== 'stockBody') encodeWebp(name, ['-i', outputMp4])
  console.log('Animated ' + name)
}

function encodeWebp(name, input, pixels) {
  // Sample the UHD master at the resolution of its panel on a 3840 px wide sheet.
  const widths = { '01-cutaway': 3500, '02-section': 3400, '11-doors': 1248, '12-plan': 2450,
    '12-platform': 1500, '13-interchange': 2550 }
  const width = widths[name] ?? (name.startsWith('05-') ? 2240 : 960)
  const result = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', ...input,
    '-vf', `fps=12,scale=${width}:-2:flags=lanczos,format=yuv420p`,
    '-c:v', 'libwebp_anim', '-quality', '85', '-compression_level', '3',
    '-loop', '0', resolve(media, name + '.webp'),
  ], { input: pixels, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr || result.error || 'WebP conversion failed')
}

function encodeGif(name, width, input, pixels) {
  const gif = resolve(media, name + '.gif')
  const boardingCloseup = name === '12-platform'
  const gifWidth = Math.min(boardingCloseup ? 620 : 880, width)
  const gifFps = boardingCloseup ? 10 : 12
  const result = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', ...input,
    '-filter_complex', `fps=${gifFps},scale=${gifWidth}:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3`,
    '-loop', '0', gif,
  ], { input: pixels, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr || result.error || 'ffmpeg GIF conversion failed')
}

async function rgb(path) {
  return sharp(path).removeAlpha().raw().toBuffer()
}

// Remove the static track using a second Unity render from the same camera
// before any train has dispatched, and strip disconnected exterior islands
// (headlight-lit track, trench, or catenary scraps) while keeping the train
// and any enclosed interior windows.
function removeTrack(pixels, empty, tolerance, width, height) {
  const framePixels = width * height
  const frameBytes = framePixels * 3
  const opacity = new Float32Array(framePixels)
  const visited = new Uint8Array(framePixels)
  const main = new Uint8Array(framePixels)
  const exterior = new Uint8Array(framePixels)
  const queue = new Int32Array(framePixels)
  const bg0 = empty[0], bg1 = empty[1], bg2 = empty[2]

  for (let offset = 0; offset < pixels.length; offset += frameBytes) {
    visited.fill(0)
    main.fill(0)
    exterior.fill(0)

    for (let p = 0; p < framePixels; p++) {
      const i = offset + p * 3
      const j = p * 3
      const change = Math.max(
        Math.abs(pixels[i] - empty[j]),
        Math.abs(pixels[i + 1] - empty[j + 1]),
        Math.abs(pixels[i + 2] - empty[j + 2]),
      )
      opacity[p] = Math.max(0, Math.min(1, (change - tolerance) / 12))
    }

    let bestStart = -1, bestSize = 0
    for (let p = 0; p < framePixels; p++) {
      if (opacity[p] <= 0 || visited[p]) continue
      let head = 0, tail = 0
      queue[tail++] = p
      visited[p] = 1
      while (head < tail) {
        const cur = queue[head++]
        const x = cur % width
        if (x > 0 && opacity[cur - 1] > 0 && !visited[cur - 1]) { visited[cur - 1] = 1; queue[tail++] = cur - 1 }
        if (x + 1 < width && opacity[cur + 1] > 0 && !visited[cur + 1]) { visited[cur + 1] = 1; queue[tail++] = cur + 1 }
        if (cur >= width && opacity[cur - width] > 0 && !visited[cur - width]) { visited[cur - width] = 1; queue[tail++] = cur - width }
        if (cur + width < framePixels && opacity[cur + width] > 0 && !visited[cur + width]) { visited[cur + width] = 1; queue[tail++] = cur + width }
      }
      if (tail > bestSize) { bestSize = tail; bestStart = p }
    }

    if (bestStart >= 0) {
      let head = 0, tail = 0
      queue[tail++] = bestStart
      main[bestStart] = 1
      while (head < tail) {
        const cur = queue[head++]
        const x = cur % width
        if (x > 0 && opacity[cur - 1] > 0 && !main[cur - 1]) { main[cur - 1] = 1; queue[tail++] = cur - 1 }
        if (x + 1 < width && opacity[cur + 1] > 0 && !main[cur + 1]) { main[cur + 1] = 1; queue[tail++] = cur + 1 }
        if (cur >= width && opacity[cur - width] > 0 && !main[cur - width]) { main[cur - width] = 1; queue[tail++] = cur - width }
        if (cur + width < framePixels && opacity[cur + width] > 0 && !main[cur + width]) { main[cur + width] = 1; queue[tail++] = cur + width }
      }

      head = 0; tail = 0
      const seed = p => { if (!main[p] && !exterior[p]) { exterior[p] = 1; queue[tail++] = p } }
      for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x) }
      for (let y = 0; y < height; y++) { seed(y * width); seed(y * width + width - 1) }
      while (head < tail) {
        const cur = queue[head++]
        const x = cur % width
        if (x > 0) seed(cur - 1)
        if (x + 1 < width) seed(cur + 1)
        if (cur >= width) seed(cur - width)
        if (cur + width < framePixels) seed(cur + width)
      }
    }

    for (let p = 0; p < framePixels; p++) {
      const alpha = exterior[p] ? 0 : opacity[p]
      const i = offset + p * 3
      pixels[i] = Math.round(bg0 + (pixels[i] - bg0) * alpha)
      pixels[i + 1] = Math.round(bg1 + (pixels[i + 1] - bg1) * alpha)
      pixels[i + 2] = Math.round(bg2 + (pixels[i + 2] - bg2) * alpha)
    }
  }
}

async function isolateTrain(name, frame, plate, animated) {
  const [width, height] = widths[frame]
  if (animated) {
    const imageWidth = uhd ? 960 : width
    const imageHeight = uhd ? Math.round(height / width * imageWidth / 2) * 2 : height
    const empty = await sharp(plate).resize(imageWidth, imageHeight, { fit: 'fill' }).removeAlpha().raw().toBuffer()
    const decoded = spawnSync('ffmpeg', [
      '-v', 'error', '-i', resolve(media, name + '.mp4'), '-vf', `scale=${imageWidth}:${imageHeight}:flags=lanczos`,
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
    ], { maxBuffer: 180 * 1024 * 1024 })
    if (decoded.status !== 0 || !decoded.stdout.length || decoded.stdout.length % empty.length)
      throw new Error('Could not decode Unity frames for ' + name)
    removeTrack(decoded.stdout, empty, 14, imageWidth, imageHeight)
    const input = ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${imageWidth}x${imageHeight}`, '-r', '12', '-i', 'pipe:0']
    if (uhd) encodeWebp(name, input, decoded.stdout)
    else encodeGif(name, width, input, decoded.stdout)
  } else {
    const path = resolve(media, name + '.png')
    const pixels = await rgb(path)
    removeTrack(pixels, await rgb(plate), 7, width, height)
    writeFileSync(path, await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer())
  }
}

async function crop(source, target, rect) {
  await sharp(source).extract(rect).png().toFile(resolve(media, target + '.png'))
}

try {
  if (values['ui-locale']) await client.ensureUiLocale()
  if (selected('01')) {
    await open('01')
    await view({ activeLevel: 6 })
    await section()
    await camera([-29, 59, 40.7], [16, 14, 4], { size: 19 })
    await advance({ minSimSeconds: 3, maxSimSeconds: 3 })
    await movie('01-cutaway')
  }
  if (selected('02')) {
    await open('02')
    await view({ activeLevel: 0, hideRoof: true })
    await section()
    await camera([24, 75, 2], [24, 3, -3], { size: 20 })
    await advance({ minSimSeconds: 5, maxSimSeconds: 5 })
    await movie('02-section', 'standard', 45)
  }
  if (selected('03')) {
    const document = read('03')
    const pieces = [
      ['block', c => c.x === 0 && c.y === 0, [.5, .5, 1.5], 1.16, [4, -5, 4]],
      ['floor', c => c.x >= 8 && c.x < 11 && c.y < 3, [9.5, 1.5, 1.55], 1.85, [5, -5, 4]],
      ['room', c => c.x >= 16 && c.x < 19 && c.y < 3, [17.5, 1.5, 2.1], 2.0, [5, -5, 4]],
      ['half', c => c.x < 3 && c.y === 7, [1.5, 7.75, 1.5], 1.23, [4, -5, 4]],
      ['upper', c => c.x === 5 && c.y === 7, [5.5, 7.5, 1.5], .98, [4, -5, 3]],
      ['lower', c => c.x === 9 && c.y === 7, [9.5, 7.5, 1.5], .98, [4, -5, 3]],
    ]
    for (const [name, select, target, size, offset] of pieces) {
      await open('03', { ...document, static: { ...document.static, cells: document.static.cells.filter(select) } }, '03-' + name)
      await view()
      await section()
      await camera(target.map((value, i) => value + offset[i]), target, { size })
      await still('03-' + name)
    }
  }
  if (selected('05') || selected('11')) {
    for (const id of ['05', '11'].filter(selected)) {
      const document = read(id)
      for (const savedLine of document.static.lines.filter(line => line.id !== '6')) {
        const line = { ...savedLine, cars: 2 }
        const sourceTrack = document.static.modules.find(module => module.type === 'track' && module.cfg.line === line.id)
        const length = trainLength(line)
        const track = { ...sourceTrack, w: Math.ceil(length) + 8 }
        // The track supplies its own running surface. A solid display slab
        // around it hides the rails and makes the formation look boxed in.
        const specimen = { ...document, static: { cells: [], modules: [track], lines: [line] } }
        await open(id, specimen, id + '-' + line.stock)
        await view()
        await section()
        const sim = await advance({ openDoorZ: track.z })
        const train = sim.trains.find(item => item.stock === line.stock && item.visible)
        if (!train?.nose) throw new Error('Missing train: ' + id + '-' + line.stock)
        const [x, y, z] = train.position
        const [frontX] = train.nose
        if (id === '05') {
          await camera([frontX + 36, y, z + 1.65], [frontX, y, z + 1.65], { size: 2.65, frame: 'cab' })
          await still('05-' + line.stock + '-front', 'cab')
          await camera([x, y + 52, z + 2.3], [x, y, z + 1.7], { size: length / 7.25, frame: 'stockSide' })
          await still('05-' + line.stock + '-side', 'stockSide')
          await movie('05-' + line.stock + '-side', 'stockSide', 18)
        } else {
          const body = () => camera([x + 29, y + 43, z + 15], [x, y, z + 1.5], { size: length / 4.65, frame: 'stockBody' })
          const cab = () => camera([frontX + 11, y + 6, z + 3.5], [frontX - 3, y, z + 1.4], { size: 5.2 })
          await body()
          await still('11-' + line.stock, 'stockBody')
          if (line.stock === 'D') {
            await cab()
            await still('11-nose')
          }
          await body()
          await movie('11-' + line.stock, 'stockBody', 18)
          await open(id, specimen, id + '-' + line.stock + '-empty')
          await view()
          await section()
          await body()
          const plate = await still('11-' + line.stock + '-empty', 'stockBody')
          await isolateTrain('11-' + line.stock, 'stockBody', plate, true)
          if (line.stock === 'D') {
            await cab()
            await isolateTrain('11-nose', 'standard', await still('11-nose-empty'), false)
          }
        }
      }
    }
    if (selected('11')) {
      const document = read('11')
      const line = document.static.lines.find(line => line.id === '6')
      const modules = document.static.modules.filter(module => module.cfg.line === '6')
      const cells = document.static.cells.filter(cell => cell.y >= 10)
      await open('11', { ...document, static: { cells, modules, lines: [line] } }, '11-open')
      await view()
      await section()
      await advance({ openDoorZ: 1 })
      await camera([82, 6.2, 4.2], [77, 17.5, 2.7], { fov: 60 })
      await movie('11-doors', 'standard', 30)
    }
  }
  if (selected('06') || selected('07') || selected('09')) {
    for (const id of ['06', '07', '09'].filter(selected)) {
      await open(id)
      await advance({ minSimSeconds: 230, maxSimSeconds: 230, stepSimSeconds: 2 })
      const [uiWidth, uiHeight] = widths.standard
      if (id === '06') {
        await view({ activeLevel: -10, uiWidth, uiHeight, publishToUi: true })
        await camera([150, 65, 48], [76, 12, -10], { size: 49, ui: true })
        const panel = await call('ui.eval', { code: `new Promise(done => {
          window.__metro.getState().setTimePanel(true);
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const box = document.querySelector('.timeWindow');
            const { x, y, width, height } = box?.getBoundingClientRect() ?? {};
            done({ x, y, width, height, viewportWidth: innerWidth, viewportHeight: innerHeight, open: Boolean(box) });
          }));
        })` })
        if (!panel.open) throw new Error('Demand panel did not open')
        const shot = await still(localize('06-demand-full'), 'standard', true)
        const x = Math.round(panel.x * uiWidth / panel.viewportWidth), y = Math.round(panel.y * uiHeight / panel.viewportHeight)
        const w = Math.round(panel.width * uiWidth / panel.viewportWidth), h = Math.round(panel.height * uiHeight / panel.viewportHeight)
        const good = Number.isFinite(x) && w >= uiWidth * .2 && w <= uiWidth * .8 && h >= uiHeight * .3
        const rect = good ? { left: Math.max(0, x), top: Math.max(0, y),
          width: Math.min(w, uiWidth - Math.max(0, x)), height: Math.min(h, uiHeight - Math.max(0, y)) } :
          { left: Math.floor(uiWidth * 700 / 1440), top: Math.floor(uiHeight * .1),
            width: Math.floor(uiWidth * 500 / 1440), height: Math.floor(uiHeight * .8) }
        await crop(shot, localize('06-demand'), rect)
        await call('ui.eval', { code: 'window.__metro.getState().setTimePanel(false); true' })
        const exit = station.static.modules.find(module => module.type === 'exit')
        await camera([exit.x + 10, exit.y + 13, 11], [exit.x, exit.y, 2], { size: 8, frame: 'portrait' })
        await view({ hideGround: false, activeLevel: 0, uiWidth: widths.portrait[0], uiHeight: widths.portrait[1], publishToUi: true })
        await still('06-entrance', 'portrait')
        const inspector = await call('ui.eval', { code: `new Promise(done => {
          for (const name of ['info', 'view', 'lines']) {
            window.dispatchEvent(new CustomEvent('metro:folder', { detail: name }));
          }
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const r = document.querySelector('.panel')?.getBoundingClientRect();
            done(r && [r.x/innerWidth, r.y/innerHeight, r.width/innerWidth, r.height/innerHeight]);
          }));
        })` })
        if (inspector) {
          const image = await still(localize('06-inspector-full'), 'portrait', true)
          const [left, top, width, height] = inspector.map((v, i) => Math.round(v * widths.portrait[i % 2]))
          await crop(image, localize('06-exits'), { left, top, width, height: Math.min(height, Math.round(width * 1.6)) })
        }
      } else {
        await view({ activeLevel: -10, uiWidth, uiHeight, gridVisible: id === '07', publishToUi: true })
        await camera([144, 72, 49], [79, 16, -9], { size: 42, ui: true })
        if (id === '07') {
          const gates = station.static.modules.filter(module => module.type === 'gate')
          const [x, y, z] = ['x', 'y', 'z'].map(axis => gates.reduce((total, gate) => total + gate[axis], 0) / gates.length)
          await view({ activeLevel: gates[0].z, uiWidth, uiHeight, showLevels: false, autoCeiling: true,
            gridVisible: true, publishToUi: true })
          await camera([x + 26, y - 30, z + 25], [x, y, z + 1.2], { fov: 48, ui: true })
          await still(localize('07-interface'), 'standard', true)
        } else {
          await view({ activeLevel: -15, showLevels: false, autoCeiling: true })
          await camera([113, -44, 24], [73, 1, -14], { size: 32 })
          await still('09-iso')
          await camera([73, 2.1, 110], [73, 2, -15], { size: 29 })
          await still('09-plan')
          await section([62, 15, -12], 180)
          await camera([89, -44, 8], [62.5, 15.5, -11], { size: 20 })
          await still('09-section')
          await view()
          await call('setExploded', {
            open: true, theme: 'blueprint', voidColor: background, width: uiWidth, height: uiHeight,
            floors: [-20, -15, -10, -5].map(level => ({ level, visible: true, walls: true })),
            fitXDiv: 1.8, fitYDiv: 1.7,
          })
          await still('09-exploded')
          await call('setExploded', { open: false })
          const gate = station.static.modules.find(module => module.type === 'gate')
          await view({ activeLevel: gate.z, showLevels: false, autoCeiling: true, cutaway: false })
          await camera([gate.x + 4, gate.y + 8, gate.z + 1.8], [gate.x, gate.y, gate.z + 1.5], { fov: 63 })
          await still('09-eye')
          await view({ uiWidth, uiHeight, activeLevel: -10, publishToUi: true })
          const shot = await still(localize('09-widget-full'), 'standard', true)
          const box = await call('ui.eval', { code: `(() => {
            const r = document.querySelector('.viewNavShell')?.getBoundingClientRect();
            return r && [r.x/innerWidth, r.y/innerHeight, r.width/innerWidth, r.height/innerHeight]
          })()` })
          if (!box) throw new Error('View controls did not render')
          const [left, top, width, height] = box.map((v, i) => Math.round(v * (i % 2 ? uiHeight : uiWidth)))
          await crop(shot, localize('09-widget'), { left, top, width, height })
        }
      }
    }
  }
  if (selected('12')) {
    await open('12')
    await view({ activeLevel: 1 })
    await section()
    await camera([23, 5.3, 67], [23, 5.2, 1], { size: 11, frame: 'wide' })
    await advance({ minSimSeconds: 4, maxSimSeconds: 4 })
    await movie('12-plan', 'wide', 45)
    await open('12')
    await view({ activeLevel: 1 })
    await section()
    await camera([28, 1, 5], [22, 8, 2.25], { fov: 64 })
    await advance({ openDoorZ: 1 })
    await movie('12-platform', 'standard', 33)
  }
  if (selected('13')) {
    await open('13')
    await view({ activeLevel: 0, hideGround: false, hideRoof: false })
    await section()
    await camera([34, 91, 36], [18, 4, 1], { size: 28 })
    const elevatedStop = await advance({ openDoorZ: 12 })
    if (!elevatedStop.matched) throw new Error('The elevated train did not berth for sheet 13')
    await movie('13-interchange', 'standard', 14)
  }
} finally {
  await client.close()
}
