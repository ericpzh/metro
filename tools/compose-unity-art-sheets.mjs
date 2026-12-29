import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'
import { gallery } from '../web/src/artworks.js'
import { readArtReference } from './unity-art-reference.mjs'

const root = resolve('.preview/unity-art-sheets')
const artDirectory = fileURLToPath(new URL('../art/', import.meta.url))
const { values: { publish, sheet: selectedSheets, '4k': uhd } } = parseArgs({
  options: { publish: { type: 'boolean' }, sheet: { type: 'string', multiple: true }, '4k': { type: 'boolean' } },
})
const mediaFolder = uhd ? 'media-4k' : 'media'
const media = resolve(root, mediaFolder)
const catalogue = resolve(uhd ? '.preview/art-demo-saves/unity-catalogue-4k' : '.preview/art-demo-saves/unity-catalogue')
const motionFormat = uhd ? 'webp' : 'gif'
const rasterFolder = '4k'
const stocks = ['A', 'B', 'C', 'D', 'L']
const posterCache = new Map()
const movieMap = {
  '01': ['01-cutaway'], '02': ['02-section'],
  '05': stocks.map(stock => '05-' + stock + '-side'),
  '11': [...stocks.map(stock => '11-' + stock), '11-doors'],
  '12': ['12-plan', '12-platform'], '13': ['13-interchange'],
}

async function publishFile(source, destination) {
  if (existsSync(destination) && readFileSync(source).equals(readFileSync(destination))) return
  for (let attempts = 0; ; attempts++) {
    try {
      copyFileSync(source, destination)
      return
    } catch (error) {
      if (attempts === 9 || !['EBUSY', 'EPERM', 'EACCES', 'UNKNOWN'].includes(error.code)) throw error
      await delay(100)
    }
  }
}

if (publish) {
  const all = [...gallery.zh.artworks, ...gallery.en.artworks]
  for (const id of selectedSheets ?? []) {
    if (!all.some(art => art.id === id)) throw new Error('Unknown sheet ' + id)
  }
  const files = all.filter(art => !selectedSheets || selectedSheets.includes(art.id)).map(art => art.file)
  const pngFiles = uhd ? files.map(file => file.replace(/\.svg$/, '.png')) : []
  for (const file of files) {
    const sheet = readFileSync(resolve(root, file))
    if (sheet.toString('utf8', 0, 4) !== '<svg' || sheet.length >= 25 * 1024 * 1024) {
      throw new Error('Invalid web art asset: ' + file)
    }
  }
  for (const file of pngFiles) {
    const { format, width } = await sharp(resolve(root, rasterFolder, file)).metadata()
    if (format !== 'png' || width !== 3840) throw new Error('Invalid 4K export: ' + file)
  }
  const artRasterDirectory = resolve(artDirectory, rasterFolder)
  if (pngFiles.length) {
    const pngDirectory = fileURLToPath(new URL('../png/', import.meta.url))
    for (const directory of [artRasterDirectory, pngDirectory]) {
      mkdirSync(directory, { recursive: true })
      for (const file of pngFiles) await publishFile(resolve(root, rasterFolder, file), resolve(directory, file))
    }
  }
  for (const file of files) await publishFile(resolve(root, file), resolve(artDirectory, file))
  console.log(`Published ${files.length} Unity SVGs to art/`)
  if (pngFiles.length) console.log(`Published ${pngFiles.length} 4K PNGs to both art/4k/ and png/`)
  process.exit(0)
}

function dataUri(data, ext) {
  return 'data:image/' + ext + ';base64,' + data.toString('base64')
}

async function stillData(name, trim = false) {
  const path = resolve(media, name + '.png')
  let image = sharp(path)
  if (trim) image = image.trim({ threshold: 12 }).extend({
    top: 12, bottom: 12, left: 12, right: 12, background: '#141c28',
  })
  if (uhd) {
    const panel = name.replace(/-zh$/, '')
    const width = panel === '07-interface' ? 3840 : panel === '06-demand' ? 2300 :
      panel === '06-exits' ? 700 : panel === '09-widget' ? 650 : panel === '11-nose' ? 1150 :
      panel.endsWith('-front') ? 425 : 1120
    image = image.resize({ width, withoutEnlargement: true })
  }
  const bytes = trim || uhd ? await image.png().toBuffer() : readFileSync(path)
  return dataUri(bytes, 'png')
}

function animationData(name) {
  return dataUri(readFileSync(resolve(media, name + '.' + motionFormat)), motionFormat)
}

async function poster(name) {
  if (!posterCache.has(name)) {
    const path = resolve(media, name + '.' + motionFormat)
    const { pages = 1 } = await sharp(path).metadata()
    const image = await sharp(path, { page: Math.min(42, Math.floor(pages / 3)) }).png().toBuffer()
    posterCache.set(name, image)
  }
  return dataUri(posterCache.get(name), 'png')
}

function swapImages(template, sources) {
  const regex = /<image\b[^>]*>/g
  if ([...template.matchAll(regex)].length !== sources.length) throw new Error('Image slots do not match the source template')
  let i = 0
  return template.replace(regex, tag => {
    const source = sources[i++]
    if (source === false) return ''
    return tag.replace(/href="[^"]*"/, () => 'href="' + source + '"').replace(/ style="[^"]*"/, '')
  })
}

function firstLabels(source, n) {
  return [...source.matchAll(/<text x="48" y="(?:56|62|84|90)"[^>]*>[\s\S]*?<\/text>/g)]
    .slice(0, n).map(match => match[0]).join('')
}

function shape(source, start) {
  const index = source.indexOf(start)
  if (index < 0) throw new Error('Missing source marker ' + start)
  return source.slice(index, source.lastIndexOf('</svg>'))
}

const image = (x, y, width, height, href) =>
  `<image x="${x}" y="${y}" width="${width}" height="${height}" href="${href}"/>`
const rect = (x, y, w, h, fill = '#111926') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${fill}"/>`
const label = (x, y, value) =>
  `<text x="${x}" y="${y}" font-size="15" fill="#bcc9d7">${value}</text>`
const pin = (number, x, y, tx, ty) =>
  `<path d="M${x} ${y}L${tx} ${ty}" fill="none" stroke="#f2b32c" stroke-width="1.5" stroke-dasharray="6 5"/><circle cx="${x}" cy="${y}" r="12" fill="#f2b32c"/><text x="${x}" y="${y + 4}" font-size="14" font-weight="800" text-anchor="middle" fill="#111926">${number}</text>`

function newSheet(source, content) {
  const opening = source.match(/^<svg[^>]*>/)?.[0]
  if (!opening) throw new Error('Missing source SVG opening')
  const [, width, height] = opening.match(/width="(\d+)" height="(\d+)"/)
  return opening + `<rect width="${width}" height="${height}" fill="#141c28"/>` + content + '</svg>'
}

async function compose(id, file, lang, animated) {
  if (id === '04') return readFileSync(resolve(catalogue, file), 'utf8')
  const source = readArtReference(file)
  const en = lang === 'en'
  const localized = name => !en && existsSync(resolve(media, name + '-zh.png')) ? name + '-zh' : name
  const motion = name => animated ? animationData(name) : poster(name)
  switch (id) {
    case '01':
      return newSheet(source, firstLabels(source, 2) + image(65, 145, 1470, 805, await motion('01-cutaway'))
        + pin(1, 1400, 230, 800, 480) + pin(2, 170, 750, 770, 600) + pin(3, 1400, 690, 865, 697)
        + shape(source, '<rect x="42" y="997"'))
    case '02': {
      const layers = en
        ? ['+8 m · Line 1 elevated', '0 m · Street', '−5 m · B1 concourse', '−10 m · B2 Line 2', '−15 m · B3 Line 3']
        : ['+8 米 · 1 号线高架', '0 米 · 街面', '−5 米 · B1 站厅', '−10 米 · B2 2 号线', '−15 米 · B3 3 号线']
      const captions = [...source.matchAll(/<text\b[^>]* y="876"[^>]*>[\s\S]*?<\/text>/g)].map(m => m[0]).join('')
      return newSheet(source, firstLabels(source, 2) + image(120, 98, 1432, 730, await motion('02-section'))
        + layers.map((layer, i) => label(48, [302, 447, 538, 629, 720][i], layer)).join('') + captions)
    }
    case '03':
      return swapImages(source, await Promise.all(['block', 'floor', 'room', 'half', 'upper', 'lower'].map(name => stillData('03-' + name, true))))
    case '05': {
      const slots = []
      for (const stock of stocks) {
        slots.push(await stillData('05-' + stock + '-front', true), false,
          await motion('05-' + stock + '-side'), false, false, false, false)
      }
      return swapImages(source, slots)
    }
    case '06': {
      const second = existsSync(resolve(media, '06-exits.png')) ? '06-exits' : '06-entrance'
      return swapImages(source, [await stillData(localized('06-demand')), await stillData(localized(second))])
    }
    case '07':
      return swapImages(source, [await stillData(localized('07-interface'))])
    case '09':
      return swapImages(source, await Promise.all(['iso', 'plan', 'section', 'exploded', 'eye', 'widget'].map(name => stillData(localized('09-' + name)))))
    case '11': {
      const slots = []
      for (const stock of stocks) slots.push(await motion('11-' + stock), false, false, false, false)
      slots.push(await motion('11-doors'), false, false, false, false, await stillData('11-nose'))
      return swapImages(source, slots)
    }
    case '12': {
      const captions = [...source.matchAll(/<text\b[^>]*>[\s\S]*?<\/text>/g)]
        .map(match => match[0]).filter(text => /x="70" y="(182|204|634|656)"|y="937"/.test(text)).join('')
      await poster('12-platform')
      const platformIcon = dataUri(await sharp(posterCache.get('12-platform'))
        .resize(140, 90, { fit: 'cover' }).png().toBuffer(), 'png')
      const route = shape(source, '<rect x="776" y="602"')
        .replace(/<image\b[^>]*>/g, (tag, offset, panel) => {
          const symbols = ['12-platform', 'escalator', 'gate', 'exit']
          const n = (panel.slice(0, offset).match(/<image\b/g) ?? []).length
          const key = symbols[n]
          if (!key) return ''
          const src = key === '12-platform'
            ? platformIcon
            : dataUri(readFileSync(resolve(catalogue, 'frames', key + '.png')), 'png')
          return tag.replace(/href="[^"]*"/, () => 'href="' + src + '"')
        })
      const defs = '<defs><marker id="arwPF" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#9fb3c8"/></marker></defs>'
      return newSheet(source, defs + firstLabels(source, 2) + rect(48, 150, 1504, 436) + rect(48, 602, 712, 410)
        + image(76, 220, 1448, 335, await motion('12-plan')) + image(74, 672, 660, 250, await motion('12-platform')) + captions + route)
    }
    case '13': {
      const notes = shape(source, '<text x="1132" y="260"')
      return newSheet(source, firstLabels(source, 2) + image(24, 168, 1072, 992, await motion('13-interchange'))
        + pin(1, 104, 350, 480, 520) + pin(2, 104, 730, 450, 713) + pin(3, 392, 1120, 600, 778) + notes)
    }
  }
  throw new Error('Unknown sheet ' + id)
}

for (const lang of ['en', 'zh']) {
  const sheets = []
  for (const art of gallery[lang].artworks) {
    if (selectedSheets && !selectedSheets.includes(art.id)) continue
    const file = art.file
    const sheet = await compose(art.id, file, lang, true)
    writeFileSync(resolve(root, file), sheet)
    let still = sheet
    if (movieMap[art.id]) {
      still = await compose(art.id, file, lang, false)
      writeFileSync(resolve(root, file.replace('.svg', '-still.svg')), still)
    }
    const [, width, height] = sheet.match(/^<svg[^>]* width="(\d+)" height="(\d+)"/)
    if (uhd) {
      mkdirSync(resolve(root, rasterFolder), { recursive: true })
      await sharp(Buffer.from(still), { density: Math.ceil(72 * 3840 / Number(width)) })
        .resize({ width: 3840 }).png().toFile(resolve(root, rasterFolder, file.replace('.svg', '.png')))
    }
    sheets.push({ ...art, file, width, height })
  }

  if (selectedSheets) continue
  const english = lang === 'en'
  const title = english ? 'Station Designer · Unity art sheets' : '车站设计师 · Unity 实机图集'
  const link = english ? '中文版' : 'English'
  const other = english ? 'zh.html' : 'index.html'
  const sections = sheets.map(sheet => {
    const movies = movieMap[sheet.id] ?? []
    const motion = movies.map((name, i) =>
      `<a href="${mediaFolder}/${name}.${uhd ? 'mp4' : motionFormat}">${uhd ? '4K video' : 'GIF'}${movies.length > 1 ? ' ' + (i + 1) : ''}</a>`).join('')
    const raster = uhd ? `<a href="${rasterFolder}/${sheet.file.replace('.svg', '.png')}">4K PNG</a>` : ''
    return `<section id="sheet-${sheet.id}">
      <h2>${sheet.id} · ${sheet.title}</h2>
      <object data="${sheet.file}" type="image/svg+xml" aria-label="${sheet.alt}" style="aspect-ratio:${sheet.width}/${sheet.height}"></object>
      <div class="links"><a href="${sheet.file}">SVG</a>${raster}${motion}</div>
    </section>`
  }).join('')
  writeFileSync(resolve(root, english ? 'index.html' : 'zh.html'), `<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body { margin: 2rem auto; width: min(100% - 2rem, 1220px); background: #0e151f; color: #eef3f8; font: 16px/1.5 system-ui,sans-serif }
  h1 { margin: .3rem 0 1rem }
  h2 { font-size: 1.25rem }
  a { color: #a9d7ff }
  nav, .links { display: flex; flex-wrap: wrap; gap: .55rem 1rem }
  section { margin: 2rem 0 }
  object { display: block; width: 100%; border-radius: .5rem; background: #141c28 }
  .links { margin-top: .55rem }
</style>
<a href="${other}">${link}</a>
<h1>${title}</h1>
<nav>${sheets.map(sheet => `<a href="#sheet-${sheet.id}">${sheet.nav}</a>`).join('')}</nav>
${sections}
</html>
`)
}
