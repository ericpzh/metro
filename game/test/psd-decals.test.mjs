// Printed safety vinyl on the platform face of the glass (§5.9).
//
// `PsdDecals.ts` is pure canvas calls, so the recording context in
// `support/stub-canvas.mjs` pins what each decal prints: the ink order (ground
// first, wording over it), the bilingual warning lines, and the arrow's white
// ring-and-head. A decal that printed nothing — or the wrong language — would
// look exactly like a slow frame, and nothing else in the suite fails.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawPsdArrow, drawPsdBand, drawPsdDoorBand, drawPsdWarning } from '../src/render/models/pieces/PsdDecals.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { paintPsdHeader } from '../src/unity-web/psdHeaderProvider.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

test('the fixed-pane band prints mind-the-gap bilingual in red over yellow', () => {
  const { g, ops } = stubCanvas()
  drawPsdBand(g)
  assert.deepEqual(ops.filled.slice(0, 2), ['#b52630', '#f5d62c'], 'red band with a yellow foot strip, ground first')
  const texts = ops.words.map((w) => w.text)
  assert.ok(texts.includes('注意站台与列车之间的空隙'))
  assert.ok(texts.includes('Mind the gap between train and platform'))
})

test('the door band prints the same warning on a yellow ground', () => {
  const { g, ops } = stubCanvas()
  drawPsdDoorBand(g)
  assert.deepEqual(ops.filled.slice(0, 2), ['#f5d62c', '#b52630'], 'yellow door leaf with a red foot strip')
  const texts = ops.words.map((w) => w.text)
  assert.ok(texts.includes('注意站台与列车之间的空隙'))
  assert.ok(texts.includes('Mind the gap'))
})

test('the Guangzhou warning prints both white gloves and the Line 10 sticker copy', () => {
  const { g, ops } = stubCanvas()
  drawPsdWarning(g)
  assert.equal(ops.filled[0], '#f8d923', 'yellow caution ground first')
  const texts = ops.words.map((w) => w.text)
  for (const text of ['请按地面箭头排队候车。', '上车后请往车厢中部走。', 'Follow the Arrows. Do Not Block the Door.', '文明', '搭地铁！']) {
    assert.ok(texts.includes(text), text)
  }
  assert.equal(ops.filled.filter(colour => colour === '#f4f4e8').length, 2, 'both gloves are shaded white')
  assert.ok(ops.filled.includes('#ffffff'), 'the caution eyes print white')
})

test('each city prints its own glass decal set through the Unity artwork provider', () => {
  const designs = new Set()
  const colour = '#4d9b55'
  for (const cityStyle of CITY_STYLE_IDS) {
    const marks = []
    for (const kind of ['fixed-band', 'door-band', 'door-warning', 'door-arrow-left']) {
      const { g, ops } = stubCanvas()
      const panel = paintPsdHeader({ key: 'fixture', moduleId: 'psd', kind, cityStyle, colour }, {
        createSurface: (width, height) => ({ width, height, context: g, pngBase64: () => 'test' }),
      })
      assert.equal(panel.pngBase64, 'test', `${cityStyle} ${kind} was painted`)
      assert.ok(ops.fills > 0, `${cityStyle} ${kind} printed ink`)
      if (['beijing', 'wuhan', 'xian', 'shenzhen'].includes(cityStyle) && kind === 'fixed-band') {
        assert.equal(ops.filled[0], colour, `${cityStyle} waist band follows the line colour`)
      }
      marks.push([ops.filled, ops.words.map(word => word.text)])
    }
    designs.add(JSON.stringify(marks))
  }
  assert.equal(designs.size, CITY_STYLE_IDS.length, 'each city artwork set is distinct')
})

test('the opening arrow is a white ring with a filled head', () => {
  for (const sign of [1, -1]) {
    const { g, ops } = stubCanvas()
    drawPsdArrow(g, sign)
    assert.ok(ops.stroked.includes('#ffffff'), 'the ring strokes white')
    assert.ok(ops.arcs.some((a) => a.r === 115), 'one full ring')
    assert.ok(ops.filled.includes('#ffffff'), 'the head fills white')
  }
  const { g, ops } = stubCanvas()
  drawPsdArrow(g, -1, 'nanjing')
  assert.equal(ops.fills, 2, 'Nanjing prints two white halves in its opening diamond')
})
