import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { gallery } from '../web/src/artworks.js'
import { waitFor, withPage } from './browser-harness.mjs'

const { values: { url } } = parseArgs({ options: { url: { type: 'string' } } })
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
for (const { id, file } of [...gallery.zh.artworks, ...gallery.en.artworks]) {
  const svg = readFileSync(resolve('art', file))
  if (svg.length >= 25 * 1024 * 1024 || svg.toString('utf8', 0, 4) !== '<svg') {
    throw new Error('Invalid web SVG: ' + file)
  }
  const pngName = file.replace(/\.svg$/, '.png')
  const png = resolve('art', '4k', pngName)
  const { width, format } = await sharp(png).metadata()
  if (width !== 3840 || format !== 'png') throw new Error('Invalid 4K PNG: ' + png)
  if (hash(readFileSync(png)) !== hash(readFileSync(resolve('png', pngName)))) {
    throw new Error('4K PNG copies differ: ' + pngName)
  }
  if (hash(svg) !== hash(readFileSync(resolve('web/dist/art', file)))) {
    throw new Error('Web build has a different SVG: ' + file)
  }
  if (id === '07') {
    const screenshot = svg.toString('utf8').match(/data:image\/png;base64,([^"]+)/)?.[1]
    const native = screenshot && await sharp(Buffer.from(screenshot, 'base64')).metadata()
    if (native?.width !== 3840 || native.height !== 2160) {
      throw new Error('Sheet 07 must embed a native 3840 × 2160 interface capture: ' + file)
    }
  }
}
console.log('22 Unity SVGs match the web build, and all 22 4K PNGs match in art/4k/ and png/')
if (!url) process.exit(0)

const page = await withPage({
  url,
  profile: resolve('.preview/unity-art-sheets/web-check-' + process.pid),
  debugPort: 9359,
  windowSize: '1280,1000',
})
try {
  for (const [route, language] of [['/', 'zh'], ['/en/', 'en']]) {
    await page.send('Page.navigate', { url: new URL(route, url).href })
    await waitFor(page.evaluate, '!!document.querySelector("#sheet-01 .sheet__art")', { what: language + ' gallery' })
    for (const { id, file } of gallery[language].artworks) {
      await page.evaluate(`document.querySelector('#sheet-${id}').scrollIntoView()`)
      await waitFor(page.evaluate, `(() => {
        const art = document.querySelector('#sheet-${id} .sheet__art > :is(object,img)');
        return art instanceof HTMLObjectElement
          ? art.data.endsWith('/${file}') && !!art.contentDocument?.getElementsByTagName('image').length
          : art?.currentSrc.endsWith('/${file}') && art.naturalWidth > 0;
      })()`, { every: 120, tries: 80, what: language + ' sheet ' + id })
    }
    await page.evaluate("document.querySelector('#sheet-01 .sheet__art').scrollIntoView({block:'start'})")
    await delay(1400)
    const bounds = await page.evaluate(`(() => {
      const r = document.querySelector('#sheet-01 object').getBoundingClientRect();
      const left = Math.round(r.left + r.width * .25), top = Math.max(0, Math.round(r.top + r.height * .27));
      return { left, top, width: Math.round(r.width * .5), height: Math.min(innerHeight - top, Math.round(r.height * .5)) };
    })()`)
    const screenshot = async () => {
      const shot = await page.send('Page.captureScreenshot', { format: 'png' })
      return sharp(Buffer.from(shot.data, 'base64')).extract(bounds).png().toBuffer()
    }
    const before = await screenshot()
    await delay(1400)
    if (before.equals(await screenshot())) throw new Error(language + ' cutaway did not animate')
    console.log(language, '11 sheets rendered and cutaway animation verified')
  }
} finally {
  await page.close()
}
