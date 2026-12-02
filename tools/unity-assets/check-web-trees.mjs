import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { serveDir, waitFor, withPage } from '../browser-harness.mjs'

// Headless Web review for the 8 new urban tree variants (ash-tall, oak, camphor,
// aspen, pine, blossom, maple, bush). Verifies green canopies, golden aspen, pink
// blossom, crimson maple, zero magenta shaders, and wide horizontal row coverage.
const proof = resolve(process.argv[2])
const server = await serveDir(join(proof, 'web'), 0)
const debugPort = 9300 + (process.pid % 400)
let page
try {
  page = await withPage({
    url: `http://127.0.0.1:${server.address().port}/`,
    profile: join(proof, `chrome-${process.pid}`),
    debugPort,
  })
  await waitFor(page.evaluate, `(() => {
    const bar = document.querySelector('#unity-loading-container');
    const canvas = document.querySelector('#unity-canvas');
    return bar?.style.display === 'none' && canvas?.width > 0;
  })()`, { what: 'Unity Web trees review build' })
  let data, pixels
  await waitFor(async () => {
    ({ data } = await page.send('Page.captureScreenshot', { format: 'png' }))
    pixels = await page.evaluate(`(async () => {
      const canvas = document.querySelector('#unity-canvas').getBoundingClientRect();
      const image = new Image();
      image.src = 'data:image/png;base64,${data}';
      await image.decode();
      const sample = document.createElement('canvas');
      sample.width = image.width;
      sample.height = image.height;
      const ctx = sample.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const scale = devicePixelRatio;
      const x0 = (canvas.x + canvas.width * 0.05) * scale;
      const y0 = (canvas.y + canvas.height * 0.05) * scale;
      const w = Math.floor(canvas.width * 0.9 * scale);
      const h = Math.floor(canvas.height * 0.9 * scale);
      const buf = ctx.getImageData(x0, y0, w, h).data;
      let background = 0, green = 0, warm = 0, pink = 0, magenta = 0, rowMin = w, rowMax = 0;
      const colors = new Set();
      for (let i = 0; i < buf.length; i += 4) {
        const r = buf[i], g = buf[i + 1], b = buf[i + 2];
        const px = (i / 4) % w;
        const isBackground = b > r + 25 && b > g + 10 && b > 60 && r < 130;
        if (isBackground) background++;
        else {
          if (px < rowMin) rowMin = px;
          if (px > rowMax) rowMax = px;
        }
        if (r > 200 && g < 40 && b > 200) magenta++;
        if (g > r + 8 && g > b + 15 && g > 50) green++;
        if (r > b + 30 && r > 90 && g > 30) warm++;
        if (r > 130 && b > 100 && r > g + 10 && b >= g - 5) pink++;
        colors.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
      }
      return {
        background, green, warm, pink, magenta,
        rowSpan: rowMax > rowMin ? (rowMax - rowMin) / w : 0,
        uniqueColors: colors.size,
      };
    })()`)
    return pixels.background > 60000 && pixels.rowSpan > 0.5 && pixels.green > 1000 &&
      pixels.warm > 400 && pixels.pink > 150 && pixels.uniqueColors > 60
  }, '', { tries: 90, every: 500, what: 'trees pixels after Unity splash' }).finally(async () => {
    if (data) await writeFile(join(proof, 'trees-web.png'), Buffer.from(data, 'base64'))
    if (pixels) await writeFile(join(proof, 'web-pixels.json'), JSON.stringify(pixels, null, 2) + '\n')
  })
  assert.equal(pixels.magenta, 0, `Magenta error shader pixels detected: ${pixels.magenta}`)
  assert.ok(pixels.green > 1000, `Green foliage missing: ${pixels.green}`)
  assert.ok(pixels.warm > 400, `Aspen/maple warm foliage missing: ${pixels.warm}`)
  assert.ok(pixels.pink > 150, `Blossom pink foliage missing: ${pixels.pink}`)
  assert.ok(pixels.rowSpan > 0.5, `Trees row span too small: ${pixels.rowSpan.toFixed(2)}`)
  console.log(`Unity Web rendered the 8 tree variants (green=${pixels.green}, warm=${pixels.warm}, pink=${pixels.pink}, span=${pixels.rowSpan.toFixed(2)}, ${pixels.uniqueColors} colours).`)
} finally {
  await page?.close()
  server.close()
}
