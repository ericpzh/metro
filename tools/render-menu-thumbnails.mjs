// Generate the PNGs used by the left build menu with the game's real module renderer.
//
//   npm --prefix game run build
//   node tools/render-menu-thumbnails.mjs
// Set MENU_BASE_IDS to a comma-separated list to regenerate only those base PNGs.
//   npm --prefix game run build
//
// The first build supplies game/dist to the capture browser; the last copies the
// generated files in game/public/module-thumbnails into the production app.

import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CITY_STYLE_IDS } from '../game/src/sim/cityStyles.ts'
import { serveDir, withPage, waitFor } from './browser-harness.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repo, 'game', 'public', 'module-thumbnails')
const selectedCity=process.env.MENU_CITY
if(selectedCity&&!CITY_STYLE_IDS.includes(selectedCity))throw new Error(`unknown MENU_CITY: ${selectedCity}`)
const selectedIds=process.env.MENU_IDS?process.env.MENU_IDS.split(',').map(s=>s.trim()).filter(Boolean):null
const baseIds = process.env.MENU_BASE_IDS?.split(',').map(id => id.trim()).filter(Boolean)
const cityOnly = !!selectedCity || !!selectedIds
if (baseIds?.length && cityOnly) throw new Error('Use MENU_BASE_IDS by itself for base thumbnails')
const server = await serveDir(join(repo, 'game', 'dist'), 4195)
const page = await withPage({
  url: `http://127.0.0.1:${server.address().port}/?capture-menu-thumbnails`,
  profile: join(repo, '.preview', `.chrome-menu-thumbnails-${process.pid}`),
  debugPort: 9357,
})

try {
  await waitFor(page.evaluate, '!!window.__menuThumbnailsReady && !!window.__menuThumbnails', {
    what: 'the menu thumbnail renderer',
  })
  const thumbnails = cityOnly?{}:await page.evaluate(`window.__menuThumbnails.renderModuleThumbnails(132, null, {
    hideSecondGateDoor: true,
    pixelRatio: 1,
    ids: ${JSON.stringify(baseIds)},
  })`)
  const ids = cityOnly?JSON.parse(readFileSync(join(outDir,'index.json'),'utf8')).thumbnails.map(t=>t.id):Object.keys(thumbnails ?? {}).sort()
  if (!baseIds?.length && ids.length < 100) throw new Error(`expected at least 100 menu thumbnails; renderer returned ${ids.length}`)

  mkdirSync(outDir, { recursive: true })
  const indexPath = join(outDir, 'index.json')
  const previous = baseIds?.length ? JSON.parse(readFileSync(indexPath, 'utf8')).thumbnails : []
  const index = new Map(previous.map(entry => [entry.id, entry]))
  let bytes = 0
  for (const id of cityOnly ? [] : baseIds?.length ? baseIds : ids) {
    const dataUrl = String(thumbnails[id])
    const base64 = dataUrl.startsWith('data:image/png;base64,') ? dataUrl.slice('data:image/png;base64,'.length) : ''
    if (!base64) throw new Error(`renderer returned invalid PNG data for ${id}`)
    const png = Buffer.from(base64, 'base64')
    const file = `${id}.png`
    writeFileSync(join(outDir, file), png)
    bytes += png.byteLength
    index.set(id, { id, file, bytes: png.byteLength })
  }
  if (!cityOnly) writeFileSync(indexPath, `${JSON.stringify({ width: 132, height: 132, pixelRatio: 1, thumbnails: [...index.values()] }, null, 2)}\n`)
  const allCityIds = ids.filter(id => id === 'exit' || id.startsWith('exit-') || id === 'guidepost' || id.startsWith('linemap-') || id === 'tvm' || id === 'gate' || id === 'gate-new' || id === 'gate-fence' || id === 'gate-new-fence' || id === 'busstop-short' || id === 'busstop-long' || id === 'parked-bus-orange' || id === 'parked-bus-red' || id === 'parked-bus-mosaic')
  const cityIds = selectedIds ? allCityIds.filter(id => selectedIds.includes(id)) : allCityIds
  for (const city of CITY_STYLE_IDS.filter(city=>!baseIds?.length&&city!=='guangzhou'&&(!selectedCity||city===selectedCity))) {
  const cityImages = await page.evaluate(`window.__menuThumbnails.renderModuleThumbnails(132, null, {
    hideSecondGateDoor: true, pixelRatio: 1, cityStyle: '${city}', ids: ${JSON.stringify(cityIds)}
  })`)
  mkdirSync(join(outDir, city), { recursive: true })
  for (const id of cityIds) {
    const png = Buffer.from(cityImages[id].split(',')[1], 'base64')
    writeFileSync(join(outDir, city, `${id}.png`), png)
  }
  }
  console.log(`menu thumbnails: ${ids.length} PNGs, ${(bytes / 1024).toFixed(1)} KiB -> ${outDir}`)
} finally {
  await page.close()
  server.close()
}
