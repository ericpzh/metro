import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MODULE_OPTIONS } from '../src/app/store/catalog.ts'
import { REFERENCE_CITY_STYLES } from '../src/sim/cityStyles.ts'
import { FINISH_THUMBNAILS, GATE_FENCE_THUMBNAILS, isCitySpecificThumbnailId, RAIL_SECTION_THUMBNAILS, STAIR_LIFT_THUMBNAILS, STRUCTURE_THUMBNAILS, TOOL_THUMBNAILS, TUNNEL_LINING_THUMBNAILS, VIEW_THUMBNAILS, WEDGE_THUMBNAILS, ZONE_THUMBNAILS } from '../src/app/moduleThumbnailAssets.ts'
import { recolorFinishPixel } from '../src/app/liveFinishThumbnails.ts'

const assetDir = new URL('../public/module-thumbnails/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', assetDir), 'utf8'))
const read = (path) => readFileSync(new URL(path, new URL('../src/', import.meta.url)), 'utf8')

test('the complete menu catalogue has generated 132 px PNG thumbnails', () => {
  const indexedIds = index.thumbnails.map((thumbnail) => thumbnail.id).sort()
  const catalogueIds = [...MODULE_OPTIONS.map((option) => option.id), 'ticket', 'info', ...Object.values(WEDGE_THUMBNAILS), ...Object.values(STRUCTURE_THUMBNAILS), ...Object.values(RAIL_SECTION_THUMBNAILS), ...Object.values(TUNNEL_LINING_THUMBNAILS), ...Object.values(GATE_FENCE_THUMBNAILS), ...Object.values(STAIR_LIFT_THUMBNAILS), ...Object.values(FINISH_THUMBNAILS), ...Object.values(VIEW_THUMBNAILS), ...Object.values(TOOL_THUMBNAILS), ...Object.values(ZONE_THUMBNAILS)].sort()
  assert.deepEqual(indexedIds, catalogueIds, 'every previewed palette option has one generated thumbnail')
  assert.equal(index.width, 132)
  assert.equal(index.height, 132)
  assert.equal(index.pixelRatio, 1)

  for (const thumbnail of index.thumbnails) {
    const png = readFileSync(new URL(thumbnail.file, assetDir))
    assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), `${thumbnail.id} is a PNG`)
    assert.equal(png.readUInt32BE(16), index.width, `${thumbnail.id} width`)
    assert.equal(png.readUInt32BE(20), index.height, `${thumbnail.id} height`)
    assert.equal(png.byteLength, thumbnail.bytes, `${thumbnail.id} file size matches the generated index`)
  }
})

test('palette thumbnails use static lazy-loaded assets instead of runtime WebGL rendering', () => {
  const grid = read('app/rail/shared/TileGrid.tsx')
  const variants = read('app/rail/menus/VariantMenu.tsx')
  const block = read('app/rail/shared/Block.tsx')
  const urls = read('app/moduleThumbnailAssets.ts')
  const vite = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')

  assert.doesNotMatch(grid, /getModuleThumbnails|moduleThumbnails\.ts/)
  assert.doesNotMatch(variants, /getModuleThumbnails|moduleThumbnails\.ts/)
  assert.match(urls, /module-thumbnails\//)
  assert.match(block, /loading="lazy" decoding="async"/)
  assert.match(vite, /\/en\/module-thumbnails\//, 'Vite development and preview rewrite the English asset path')
})

test('roof and pillar variant tiles render real object thumbnails', () => {
  const variants = read('app/rail/menus/VariantMenu.tsx')
  assert.doesNotMatch(variants, /family\.folder\s*===\s*['"]structure['"]/)
  assert.match(variants, /thumb=\{thumbFor\(m\.id, city\)\}/)
})

test('city-branded exits, guideposts, maps, TVMs, turnstiles and bus stops have distinct cached Shenzhen PNGs', () => {
  const ids = [...MODULE_OPTIONS.map(o => o.id), ...Object.values(GATE_FENCE_THUMBNAILS)].filter(isCitySpecificThumbnailId)
  for (const id of ids) {
    const png = readFileSync(new URL(`shenzhen/${id}.png`, assetDir))
    const original = readFileSync(new URL(`${id}.png`, assetDir))
    assert.equal(png.readUInt32BE(16),132)
    assert.equal(png.readUInt32BE(20),132)
    assert.ok(!png.equals(original), `${id} must carry city-specific artwork`)
  }
  for (const path of ['app/rail/shared/TileGrid.tsx','app/rail/menus/VariantMenu.tsx']) {
    assert.match(read(path), /station.cityStyle/)
    assert.match(read(path), /thumbFor\([^\n]+, city\)/)
  }
})

test('Shanghai city models have cached 132px PNG previews',()=>{
  for(const opt of [...MODULE_OPTIONS, ...Object.values(GATE_FENCE_THUMBNAILS).map(id => ({ id }))].filter(o => isCitySpecificThumbnailId(o.id))) {
    const png=readFileSync(new URL(`shanghai/${opt.id}.png`,assetDir))
    assert.equal(png.readUInt32BE(16),132);assert.equal(png.readUInt32BE(20),132)
  }
})

for(const city of ['chengdu','beijing','chongqing','wuhan','nanjing', ...REFERENCE_CITY_STYLES])test(`${city} exits, guideposts, maps, TVMs, turnstiles and bus stops have distinct cached 132px PNG previews`,()=>{
  for(const opt of [...MODULE_OPTIONS, ...Object.values(GATE_FENCE_THUMBNAILS).map(id => ({ id }))].filter(o => isCitySpecificThumbnailId(o.id))) {
    const png=readFileSync(new URL(`${city}/${opt.id}.png`,assetDir))
    assert.equal(png.readUInt32BE(16),132);assert.equal(png.readUInt32BE(20),132)
    assert.ok(!png.equals(readFileSync(new URL(`${opt.id}.png`,assetDir))),opt.id)
  }
})

test('station-name tiles paint the live station name and ad tiles print a generic poster', () => {
  const live = read('app/liveModuleThumbnails.ts')
  assert.match(live, /s\.station\.name/)
  assert.match(live, /drawCalligraphyPanel/)
  assert.match(live, /moduleThumbnail\(id, city\)/, 'falls back to the baked PNG')
  for (const path of ['app/rail/shared/TileGrid.tsx', 'app/rail/menus/VariantMenu.tsx']) assert.match(read(path), /useModuleThumbnail\(\)/)
  assert.match(read('app/moduleThumbnails.ts'), /genericAdArt\(createAdArt\(renderer\)\)/, 'thumbnail bakes never print catalogue adverts')
})

test('material palette tiles render 3D finish captures instead of flat colour swatches', () => {
  const paintFolder = read('app/rail/folders/PaintFolder.tsx')
  assert.match(paintFolder, /useFinishThumbnail\(\)/)
  assert.match(paintFolder, /thumb=\{finishThumb\(f\.id, colourMenu \? colourFor\(f\.id\) : undefined\)\}/)
  assert.doesNotMatch(paintFolder, /tone=\{hexColour/)

  // Recolouring a diffuse pixel to the stock tint is an identity, while switching
  // to a custom colour preserves relative 3D shading and neutral specular sheen.
  assert.deepEqual(recolorFinishPixel(47, 126, 242, 0x2f7ef2, 0x2f7ef2), [47, 126, 242])
  const [r, g, b] = recolorFinishPixel(47, 126, 242, 0x2f7ef2, 0xd93829)
  assert.ok(r > 180 && g < 80 && b < 70, `expected red-recoloured enamel, got [${r}, ${g}, ${b}]`)
  const [darkR] = recolorFinishPixel(24, 63, 121, 0x2f7ef2, 0xd93829)
  assert.ok(darkR < r * 0.6, 'shaded 3D face stays darker than the lit face')
})

test('RHS View, Tools, and Zone folder tiles render baked 3D thumbnails', () => {
  const viewFolder = read('app/rail/folders/ViewFolder.tsx')
  assert.match(viewFolder, /VIEW_THUMBNAILS/)
  for (const key of Object.keys(VIEW_THUMBNAILS)) {
    assert.match(viewFolder, new RegExp(`moduleThumbnail\\(VIEW_THUMBNAILS\\.${key}\\)`), `ViewFolder uses 3D thumbnail for ${key}`)
  }
  const toolsFolder = read('app/rail/folders/ToolsFolder.tsx')
  assert.match(toolsFolder, /TOOL_THUMBNAILS/)
  for (const key of Object.keys(TOOL_THUMBNAILS)) {
    assert.match(toolsFolder, new RegExp(`moduleThumbnail\\(TOOL_THUMBNAILS\\.${key}\\)`), `ToolsFolder uses 3D thumbnail for ${key}`)
  }
  const zoneFolder = read('app/rail/folders/ZoneFolder.tsx')
  assert.match(zoneFolder, /ZONE_THUMBNAILS/)
  assert.match(zoneFolder, /moduleThumbnail\(ZONE_THUMBNAILS\[z\.id\]\)/)
})