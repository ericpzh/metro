// Render the default Guangzhou Metro passenger-cabin screen textures from
// `game/src/render/trainScreenArt.ts` into `.preview/blender-trains/screens/`
// so `tools/blender-trains/py/upgrade_train_models.py` packs the exact same
// artwork into Blender `.blend` files as Train Studio, Web, and Unity render live.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  drawTrainGangwayScreen,
  drawTrainNetworkMap,
  drawTrainRouteScreen,
  drawTrainTvScreen,
  TRAIN_GANGWAY_SCREEN_H,
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_MAP_SCREEN_H,
  TRAIN_MAP_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  TRAIN_TV_SCREEN_W,
} from '../../game/src/render/trainScreenArt.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '../..')
const require = createRequire(join(repoRoot, 'tools/unity-assets/package.json'))
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas')

// Ensure crisp CJK rendering on Windows/macOS/Linux
for (const [fontPath, family] of [
  ['C:/Windows/Fonts/msyh.ttc', 'Microsoft YaHei'],
  ['C:/Windows/Fonts/msyhbd.ttc', 'Microsoft YaHei'],
  ['C:/Windows/Fonts/simhei.ttf', 'SimHei'],
  ['C:/Windows/Fonts/arial.ttf', 'Arial'],
  ['C:/Windows/Fonts/arialbd.ttf', 'Arial'],
]) {
  if (existsSync(fontPath)) {
    try { GlobalFonts.registerFromPath(fontPath, family) } catch { /* ignore */ }
  }
}

const outDir = resolve(repoRoot, '.preview/blender-trains/screens')
mkdirSync(outDir, { recursive: true })

function savePng(filename, width, height, draw) {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  draw(ctx, width, height)
  const outPath = join(outDir, filename)
  writeFileSync(outPath, canvas.toBuffer('image/png'))
  return outPath
}

const routePath = savePng(
  'MetroPassengerRoute.png',
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  (ctx, w, h) => drawTrainRouteScreen(ctx, w, h, { city: 'guangzhou', lineId: '3', colour: '#e89e47', doorNumber: 10 }),
)

const tvPath = savePng(
  'MetroPassengerSafety.png',
  TRAIN_TV_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  (ctx, w, h) => drawTrainTvScreen(ctx, w, h, { city: 'guangzhou', lineId: '8', colour: '#00858a', dateText: '2026年12月26日', timeText: '09:17:13' }),
)

const gangwayPath = savePng(
  'MetroPassengerGangway.png',
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_GANGWAY_SCREEN_H,
  (ctx, w, h) => drawTrainGangwayScreen(ctx, w, h, { city: 'guangzhou', lineId: '8', colour: '#00858a', carNumber: 3 }),
)

const gzMapFile = join(repoRoot, 'game/src/assets/linemaps/network-map.jpg')
const gzMapImg = existsSync(gzMapFile) ? await loadImage(gzMapFile) : null
const mapPath = savePng(
  'MetroPassengerNetworkMap.png',
  TRAIN_MAP_SCREEN_W,
  TRAIN_MAP_SCREEN_H,
  (ctx, w, h) => drawTrainNetworkMap(ctx, w, h, { city: 'guangzhou', lineId: '3', lineMapImage: gzMapImg }),
)

console.log(JSON.stringify({ ok: true, outDir, files: [routePath, tvPath, gangwayPath, mapPath] }, null, 2))
