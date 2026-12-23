// Export deterministic 12-city × 2-language (zh/en) TVM touchscreen UI and top marquee
// PNGs for Unity (`Resources/TvmArt/`) from the shared TypeScript painter
// `game/src/render/models/pieces/TvmScreenArt.ts` and the supplied city line maps in
// `game/src/assets/linemaps/`.
//
// Imported glTF TVM meshes (`tvm-screen` and `tvmMarquee` in `Tvm.prefab`) sample
// Unity V = 0 at the physical top, so exported PNG rows are vertically flipped to
// match glTFast UVs directly (matching `export-city-train-marks.mjs`).
//
// Usage:
//   node tools/unity-assets/export-tvm-art.mjs                # write 48 PNGs into Resources/TvmArt
//   node tools/unity-assets/export-tvm-art.mjs --check        # verify committed PNGs match painter
//   node tools/unity-assets/export-tvm-art.mjs --preview dir  # also write upright sample PNGs for inspection

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas, loadImage } from '@napi-rs/canvas'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const flag = (name, fallback) => {
  const idx = args.indexOf(name)
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback
}
const outDir = resolve(flag('--out', join(root, 'unity/Assets/StationDesigner/Resources/TvmArt')))
const previewDir = flag('--preview', null) ? resolve(flag('--preview', '')) : null
const lineMapDir = join(root, 'game/src/assets/linemaps')

const { CITY_STYLE_IDS } = await import('../../game/src/sim/cityStyles.ts')
const { cityLineMapSlug } = await import('../../game/src/render/lineMapCity.ts')
const {
  drawTvmMarquee,
  drawTvmScreen,
  TVM_MARQUEE_H,
  TVM_MARQUEE_W,
  TVM_SCREEN_H,
  TVM_SCREEN_W,
} = await import('../../game/src/render/models/pieces/TvmScreenArt.ts')

const mapFiles = new Map()
for (const name of readdirSync(lineMapDir)) {
  if (!/\.(?:png|jpe?g)$/i.test(name)) continue
  const slug = name.slice(0, -extname(name).length)
  mapFiles.set(slug, join(lineMapDir, name))
}

function renderFlipped(width, height, draw) {
  const canvas = createCanvas(width, height)
  const g = canvas.getContext('2d')
  // Imported glTF TVM panels sample v = 0 at the top, so bake rows in glTFast order.
  g.translate(0, height)
  g.scale(1, -1)
  draw(g)
  return canvas.toBuffer('image/png')
}

function renderUpright(width, height, draw) {
  const canvas = createCanvas(width, height)
  const g = canvas.getContext('2d')
  draw(g)
  return canvas.toBuffer('image/png')
}

if (!checkOnly) mkdirSync(outDir, { recursive: true })
if (previewDir) mkdirSync(previewDir, { recursive: true })

const LANGUAGES = [
  { tag: 'zh', lang: 'zh-CN' },
  { tag: 'en', lang: 'en' },
]
const PREVIEW_CITIES = new Set(['guangzhou', 'shanghai', 'beijing'])
let totalBytes = 0
let checked = 0

for (const city of CITY_STYLE_IDS) {
  const slug = cityLineMapSlug(city)
  const mapPath = mapFiles.get(slug)
  if (!mapPath) {
    console.error(`export-tvm-art: missing line map for city=${city} slug=${slug}`)
    process.exit(1)
  }
  const lineMapImage = await loadImage(mapPath)

  for (const { tag, lang } of LANGUAGES) {
    const screenFile = `screen-${city}-${tag}.png`
    const marqueeFile = `marquee-${city}-${tag}.png`
    const screenPng = renderFlipped(TVM_SCREEN_W, TVM_SCREEN_H, (g) => {
      drawTvmScreen(g, { city, language: lang, lineMapImage })
    })
    const marqueePng = renderFlipped(TVM_MARQUEE_W, TVM_MARQUEE_H, (g) => {
      drawTvmMarquee(g, city, lang)
    })

    if (previewDir && PREVIEW_CITIES.has(city)) {
      writeFileSync(
        join(previewDir, screenFile),
        renderUpright(TVM_SCREEN_W, TVM_SCREEN_H, (g) => drawTvmScreen(g, { city, language: lang, lineMapImage })),
      )
      writeFileSync(
        join(previewDir, marqueeFile),
        renderUpright(TVM_MARQUEE_W, TVM_MARQUEE_H, (g) => drawTvmMarquee(g, city, lang)),
      )
    }

    for (const [file, png] of [[screenFile, screenPng], [marqueeFile, marqueePng]]) {
      const target = join(outDir, file)
      totalBytes += png.length
      checked++
      if (checkOnly) {
        if (!existsSync(target)) {
          console.error(`MISSING ${target}`)
          process.exit(1)
        }
        const existing = readFileSync(target)
        if (!existing.equals(png)) {
          console.error(`MISMATCH ${file} (expected ${createHash('sha256').update(png).digest('hex').slice(0, 12)})`)
          process.exit(1)
        }
      } else {
        writeFileSync(target, png)
      }
    }
  }
}

console.log(
  `${checkOnly ? 'TVM_ART_CHECK_OK' : 'TVM_ART_EXPORT_OK'} ${checked} pngs (${(totalBytes / (1024 * 1024)).toFixed(2)} MiB) -> ${outDir}`,
)
