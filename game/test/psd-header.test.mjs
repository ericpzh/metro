import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { psdHeaderInfo, drawPsdHeader } from '../src/render/models/pieces/PsdHeader.ts'
import { buildPsd } from '../src/render/models/pieces/PsdModel.ts'
import { presentationKeepIds } from '../src/render/presentationEdit.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { setLanguage } from '../src/sim/i18n.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

const line = { upTerminus: '文冲', downTerminus: '滘口' }
const edge = (dir, side) => ({ cfg: { dir, side } })

test('terminal signage matches only the platform direction, with no empty-name match', () => {
  for (const side of ['left', 'right']) {
    assert.equal(psdHeaderInfo(line, edge('up', side), ' 文冲 ').terminal, true)
    assert.equal(psdHeaderInfo(line, edge('down', side), '文冲').terminal, false)
    assert.equal(psdHeaderInfo(line, edge('down', side), '滘口').terminal, true)
    assert.equal(psdHeaderInfo(line, edge('up', side), '滘口').terminal, false)
    assert.equal(psdHeaderInfo(line, edge('up', side), '动物园').terminal, false)
    assert.equal(psdHeaderInfo(undefined, edge('up', side), '').terminal, false)
  }
})

test('stub-end (terminal) platforms flip to the other outbound direction at either terminus', () => {
  const bilingual = {
    direction: 'up',
    upTerminus: '西塱',
    upTerminusEn: 'Xilang',
    downTerminus: '广州东站',
    downTerminusEn: 'Guangzhou East Railway Station',
    upNextStation: '坑口',
    downNextStation: '坑口',
  }
  // When the line's default direction ('up') terminates at 西塱, a stub-end platform displays the opposite outbound direction ('down').
  const atUpEnd = psdHeaderInfo(bilingual, edge('terminal', 'right'), ' 西塱 ')
  assert.equal(atUpEnd.terminal, false)
  assert.equal(atUpEnd.destination, '广州东站')
  assert.equal(atUpEnd.destinationEn, 'Guangzhou East Railway Station')
  assert.equal(atUpEnd.arrow, -1)

  // When the line's default direction ('down') terminates at 广州东站, a stub-end platform flips to 'up'.
  const atDownEnd = psdHeaderInfo({ ...bilingual, direction: 'down' }, edge('terminal', 'right'), '广州东站')
  assert.equal(atDownEnd.terminal, false)
  assert.equal(atDownEnd.destination, '西塱')
  assert.equal(atDownEnd.destinationEn, 'Xilang')
  assert.equal(atDownEnd.arrow, 1)

  // When the line's default direction already runs outbound from this terminus, keep it.
  const alreadyOutbound = psdHeaderInfo({ ...bilingual, direction: 'down' }, edge('terminal', 'right'), '西塱')
  assert.equal(alreadyOutbound.terminal, false)
  assert.equal(alreadyOutbound.destination, '广州东站')
  assert.equal(alreadyOutbound.arrow, -1)

  // At an intermediate station, keep the line's configured direction.
  const intermediate = psdHeaderInfo(bilingual, edge('terminal', 'right'), '动物园')
  assert.equal(intermediate.terminal, false)
  assert.equal(intermediate.destination, '西塱')
  assert.equal(intermediate.arrow, 1)
})

test('arrows follow train travel as seen from either platform bank', () => {
  assert.equal(psdHeaderInfo(line, edge('up', 'left'), '').arrow, -1)
  assert.equal(psdHeaderInfo(line, edge('down', 'left'), '').arrow, 1)
  assert.equal(psdHeaderInfo(line, edge('up', 'right'), '').arrow, 1)
  assert.equal(psdHeaderInfo(line, edge('down', 'right'), '').arrow, -1)
})

function printed(kind, info) {
  const words = [], fills = [], lines = []
  const ctx = { fillStyle: '', font: '', textAlign: '',
    save() {}, restore() {}, beginPath() {}, stroke() {}, fill() {}, arc() {},
    measureText: () => ({ width: 100 }),
    fillRect: (...rect) => fills.push({ colour: ctx.fillStyle, rect }),
    fillText: (text, x, y) => words.push({ text, x, y, font: ctx.font }),
    moveTo: (x, y) => lines.push([x, y]), lineTo: (x, y) => lines.push([x, y]),
  }
  drawPsdHeader(ctx, kind, '#123456', info, '动物园', 'Zoo')
  return { words, fills, lines }
}

test('physical panels keep bilingual station/terminal ink and destination on the travel side', () => {
  for (const lang of ['zh-CN', 'en']) {
    setLanguage(lang)
    for (const arrow of [-1, 1]) {
      const info = { arrow, terminal: false, destination: '文冲' }
      const station = printed('station', info)
      assert.deepEqual(station.words.map(w => w.text), ['动物园', 'Zoo', '文冲'])
      assert.ok((station.words[2].x - 512) * arrow > 0)
      assert.deepEqual(station.fills.find(f => f.colour === '#123456').rect, [0, 234, 1024, 22])
      const route = printed('route', info)
      assert.deepEqual(route.words.map(w => w.text), ['文冲'], 'schematic route invents no stop names')
      assert.ok(route.lines.some(([, y]) => y === 76))
      const terminal = printed('route', { ...info, terminal: true })
      assert.deepEqual(terminal.words.map(w => w.text), ['终点站', 'Terminal'])
      assert.equal(terminal.lines.length, 0, 'terminal replaces the route drawing')
      const terminalStation = printed('station', { ...info, terminal: true, destination: '动物园' })
      assert.deepEqual(terminalStation.words.map(w => w.text), ['动物园', 'Zoo'],
        'a terminal plaque keeps its own name but drops the direction arrow')
      assert.equal(terminalStation.lines.length, 0, 'no direction arrow is printed at a terminal')
    }
  }
  setLanguage('zh-CN')
})

test('secondary terminus names print beneath the destination in either direction', () => {
  const bilingual = { ...line, upTerminusEn: 'Wenchong', downTerminusEn: 'Jiaokou' }
  for (const [dir, secondary] of [['up', 'Wenchong'], ['down', 'Jiaokou']]) {
    const info = psdHeaderInfo(bilingual, edge(dir, 'right'), '动物园')
    assert.equal(info.destinationEn, secondary)
    const words = printed('station', info).words
    assert.ok(words.some(w => w.text === secondary))
    assert.ok(words.find(w => w.text === secondary).y > words.find(w => w.text === info.destination).y)
  }
  assert.equal(psdHeaderInfo(line, edge('up', 'left'), '').destinationEn, '')
})


test('adjacent station replaces only the station plaque destination for its direction', () => {
  const configured = { ...line, upTerminusEn: 'Wenchong', downTerminusEn: 'Jiaokou',
    upNextStation: '华景路', upNextStationEn: 'Huajing Road', downNextStation: '岗顶', downNextStationEn: 'Gangding' }
  for (const [dir, name, english, terminus] of [['up', '华景路', 'Huajing Road', '文冲'], ['down', '岗顶', 'Gangding', '滘口']]) {
    for (const side of ['left', 'right']) {
      const info = psdHeaderInfo(configured, edge(dir, side), '动物园')
      assert.deepEqual(printed('station', info).words.map(w => w.text), ['动物园', 'Zoo', name, english])
      assert.ok(printed('route', info).words.some(w => w.text === terminus))
    }
  }
  const fallback = psdHeaderInfo({ ...configured, upNextStation: '  ' }, edge('up', 'left'), '动物园')
  assert.deepEqual(printed('station', fallback).words.map(w => w.text), ['动物园', 'Zoo', '文冲', 'Wenchong'])
})

test('Chongqing PSD header renders split directional band, circular line roundel, diagonal route diagram and terminal', () => {
  const cqLine = {
    id: '10',
    name: '10号线',
    colour: '#5f259f',
    upTerminus: '王家庄',
    upTerminusEn: 'Wangjiazhuang',
    downTerminus: '后堡',
    downTerminusEn: 'Houbao',
    upNextStation: '龙头寺公园',
    upNextStationEn: 'Longtousi Park',
    downNextStation: '鲤鱼池',
    downNextStationEn: 'Liyuchi',
    stations: ['兰花路', '南湖', '万寿路', '南坪', '后堡', '七星岗', '大礼堂', '曾家岩', '鲤鱼池', '红土地'],
  }
  const paintCq = (kind, info) => {
    const words = [], fills = [], arcs = [], lines = []
    const ctx = {
      fillStyle: '', strokeStyle: '', font: '', textAlign: '', lineWidth: 1,
      save() {}, restore() {}, beginPath() {}, closePath() {}, stroke() {}, fill() {},
      roundRect(x, y, w, h) { fills.push({ colour: ctx.fillStyle, rect: [x, y, w, h] }) },
      arc(x, y, r) { arcs.push({ x, y, r, fill: ctx.fillStyle, stroke: ctx.strokeStyle }) },
      measureText: () => ({ width: 100 }),
      fillRect: (...rect) => fills.push({ colour: ctx.fillStyle, rect }),
      fillText: (text, x, y) => words.push({ text, x, y, font: ctx.font, colour: ctx.fillStyle }),
      moveTo: (x, y) => lines.push([x, y]), lineTo: (x, y) => lines.push([x, y]),
    }
    drawPsdHeader(ctx, kind, '#5f259f', info, '红土地', 'Hongtudi', 'chongqing')
    return { words, fills, arcs, lines }
  }

  // Station doorway panel: 红土地 / Hongtudi, split purple/grey band, circular 10/10 roundel, travel-side 鲤鱼池.
  const downInfo = psdHeaderInfo(cqLine, edge('down', 'right'), '红土地')
  assert.equal(downInfo.lineNumber, '10')
  assert.equal(downInfo.stationCode, '10')
  const station = paintCq('station', downInfo)
  const stTexts = station.words.map((w) => w.text)
  for (const expected of ['红土地', 'Hongtudi', '10', '鲤鱼池', 'Liyuchi']) {
    assert.ok(stTexts.includes(expected), `missing Chongqing station text: ${expected} in ${JSON.stringify(stTexts)}`)
  }
  assert.ok(station.fills.some((f) => f.colour === '#b1b5bc'), 'passed side wears muted grey band')
  assert.ok(station.arcs.some((a) => a.x === 512 && a.r === 39 && a.fill === '#5f259f'), 'center line-colour roundel breaks the band')
  assert.ok(!station.fills.some((f) => f.colour === '#5f259f' && f.rect[1] === 234), 'Chongqing removes Guangzhou bottom edge stripe')

  // Route diagram panel: schematic diagonal stems, active split crosshair, and travel-end destination pill.
  const route = paintCq('route', downInfo)
  assert.ok(route.words.some((w) => w.text.includes('后堡')), 'route panel prints destination pill')
  assert.ok(route.words.some((w) => w.text.includes('Houbao')), 'route panel prints English destination')
  assert.ok(route.arcs.length >= 10, 'route panel draws schematic station circles and active marker')

  // Terminal route panel replaces schematic with bilingual 终点站 / Terminal.
  const termInfo = psdHeaderInfo(cqLine, edge('down', 'right'), '后堡')
  assert.equal(termInfo.terminal, true)
  const termRoute = paintCq('route', termInfo)
  assert.deepEqual(termRoute.words.map((w) => w.text), ['终点站', 'Terminal'])
})

test('presentationKeepIds rebuilds TV and PSD modules only when city TV/PSD style changes', () => {
  const base = {
    name: '红土地',
    cityStyle: 'guangzhou',
    lines: [{ id: '10', name: '10号线', colour: '#5f259f', psd: 'full' }],
    modules: [
      { id: 'tv-1', type: 'tv', x: 0, y: 0, z: 0, cfg: {} },
      { id: 'psd-1', type: 'platform-edge', x: 0, y: 0, z: 0, w: 6, cfg: { line: '10', side: 'right', dir: 'up' } },
    ],
  }
  const toChongqing = presentationKeepIds(base, { ...base, cityStyle: 'chongqing' }, { exits: [] })
  assert.equal(toChongqing.has('tv-1'), false, 'switching to Chongqing rebuilds TV model')
  assert.equal(toChongqing.has('psd-1'), false, 'switching to Chongqing rebuilds PSD model')

  const toShenzhen = presentationKeepIds(base, { ...base, cityStyle: 'shenzhen' }, { exits: [] })
  assert.equal(toShenzhen.has('tv-1'), false, 'switching to Shenzhen rebuilds TV model')
  assert.equal(toShenzhen.has('psd-1'), false, 'switching to Shenzhen rebuilds PSD model')

  const sameGuangzhou = presentationKeepIds(base, { ...base, cityStyle: 'guangzhou' }, { exits: [] })
  assert.equal(sameGuangzhou.has('tv-1'), true, 'unchanged city retains TV models')
  assert.equal(sameGuangzhou.has('psd-1'), true, 'unchanged city retains PSD models')
})

function paintCityHeader(cityStyle, kind, info, colour = '#1288aa', name = '中心广场', nameEn = 'Central Plaza', { withEllipse = true } = {}) {
  const words = [], fills = [], strokes = [], arcs = [], ellipses = [], lines = [], roundRects = []
  const ctx = {
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: 'alphabetic',
    lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
    save() {}, restore() {}, beginPath() {}, closePath() {},
    stroke() { strokes.push({ colour: ctx.strokeStyle, lineWidth: ctx.lineWidth }) },
    fill() { fills.push({ colour: ctx.fillStyle, rect: null }) },
    roundRect(x, y, w, h, r) {
      roundRects.push({ x, y, w, h, r, fill: ctx.fillStyle, stroke: ctx.strokeStyle })
      fills.push({ colour: ctx.fillStyle, rect: [x, y, w, h] })
    },
    arc(x, y, r) { arcs.push({ x, y, r, fill: ctx.fillStyle, stroke: ctx.strokeStyle }) },
    ...(withEllipse ? { ellipse(x, y, rx, ry) { ellipses.push({ x, y, rx, ry, fill: ctx.fillStyle, stroke: ctx.strokeStyle }) } } : {}),
    measureText: (text) => ({ width: String(text).length * 14 }),
    fillRect: (...rect) => fills.push({ colour: ctx.fillStyle, rect }),
    fillText: (text, x, y) => words.push({ text: String(text), x, y, align: ctx.textAlign, font: ctx.font, colour: ctx.fillStyle }),
    moveTo: (x, y) => lines.push([x, y]), lineTo: (x, y) => lines.push([x, y]),
  }
  drawPsdHeader(ctx, kind, colour, info, name, nameEn, cityStyle)
  return { words, fills, strokes, arcs, ellipses, lines, roundRects }
}

test('all 12 cities render signature PSD headers with factual text, amber-lamp clearance, and terminal overrides', () => {
  assert.equal(CITY_STYLE_IDS.length, 12)
  const testLine = {
    id: '4',
    name: '4号线',
    colour: '#1288aa',
    upTerminus: '北广场',
    upTerminusEn: 'North Square',
    downTerminus: '南湖公园',
    downTerminusEn: 'South Lake Park',
    upNextStation: '文化宫',
    upNextStationEn: 'Culture Palace',
    downNextStation: '市民中心',
    downNextStationEn: 'Civic Center',
    stations: ['南湖公园', '市民中心', '体育馆', '中心广场', '文化宫', '北广场'],
  }
  const allCapsCities = new Set(['nanjing', 'tianjin', 'xian', 'zhengzhou'])
  const allowedRouteFragments = [
    'South Lake Park', 'SOUTH LAKE PARK', 'North Square', 'NORTH SQUARE',
    '中心广场', '北广场', '南湖公园', 'Line 4', '4号线', '开往', '方向', '本站', '号线', 'Line',
    '往', 'To', 'TO', '04', '4',
  ]
  const isFactualRouteWord = (text) => {
    let rest = text
    for (const frag of allowedRouteFragments) rest = rest.split(frag).join('')
    return rest.replace(/[\s·\-/|]/g, '') === ''
  }

  for (const city of CITY_STYLE_IDS) {
    for (const [dir, side] of [['up', 'right'], ['down', 'right'], ['up', 'left'], ['down', 'left']]) {
      const info = psdHeaderInfo(testLine, edge(dir, side), '中心广场')
      const station = paintCityHeader(city, 'station', info)
      const stTexts = station.words.map((w) => w.text)
      const joinedStation = stTexts.join(' | ')
      assert.ok(stTexts.includes('中心广场'), `${city} station panel prints Chinese station name`)
      const expectedEn = allCapsCities.has(city) ? 'CENTRAL PLAZA' : 'Central Plaza'
      assert.ok(stTexts.includes(expectedEn), `${city} station panel prints ${expectedEn}, got ${JSON.stringify(stTexts)}`)
      const expectedNext = dir === 'up' ? '文化宫' : '市民中心'
      assert.ok(joinedStation.includes(expectedNext), `${city} station panel prints factual next station ${expectedNext}`)
      assert.ok(!joinedStation.includes('体育馆'), `${city} station panel never fabricates unrelated stations`)

      // Center-bottom amber lamp clearance: no word anchor inside x=[420..604], y=[170..256].
      for (const w of station.words) {
        const hitsLamp = w.x >= 420 && w.x <= 604 && w.y >= 170 && w.y <= 256
        assert.equal(hitsLamp, false, `${city} station text "${w.text}" at (${w.x}, ${w.y}) collides with center amber lamp`)
      }

      // Route panel: factual text only, zero invented station names/numbers.
      const route = paintCityHeader(city, 'route', info)
      const rtTexts = route.words.map((w) => w.text)
      const expectedDest = dir === 'up' ? '北广场' : '南湖公园'
      assert.ok(rtTexts.some((txt) => txt.includes(expectedDest)), `${city} route panel prints destination ${expectedDest}`)
      for (const txt of rtTexts) {
        assert.ok(isFactualRouteWord(txt), `${city} route panel fabricated unexpected text "${txt}"`)
      }
      assert.ok(route.arcs.length + route.ellipses.length + route.roundRects.length + route.lines.length > 0,
        `${city} route panel draws schematic route graphics`)
    }

    // Terminal route panel replaces schematic with bilingual 终点站 / Terminal.
    const termInfo = psdHeaderInfo(testLine, edge('up', 'right'), '北广场')
    assert.equal(termInfo.terminal, true)
    const termRoute = paintCityHeader(city, 'route', termInfo)
    assert.deepEqual(termRoute.words.map((w) => w.text), ['终点站', 'Terminal'], `${city} terminal route prints bilingual terminal`)

    // Node canvas stubs without `ellipse` must fall back to `arc` without throwing.
    const info = psdHeaderInfo(testLine, edge('up', 'right'), '中心广场')
    assert.doesNotThrow(() => paintCityHeader(city, 'station', info, '#1288aa', '中心广场', 'Central Plaza', { withEllipse: false }))
    assert.doesNotThrow(() => paintCityHeader(city, 'route', info, '#1288aa', '中心广场', 'Central Plaza', { withEllipse: false }))
  }

  // City-specific signature visual checks (ground ink, bottom band geometry, landmarks, badges).
  const info = psdHeaderInfo(testLine, edge('up', 'right'), '中心广场')

  const szSt = paintCityHeader('shenzhen', 'station', info)
  const szRt = paintCityHeader('shenzhen', 'route', info)
  assert.ok(szSt.fills.some((f) => f.colour === '#f2f4f5'), 'shenzhen fascia #f2f4f5')
  assert.ok(szSt.fills.some((f) => f.colour === '#282c30'), 'shenzhen dark top hairline #282c30')
  assert.ok(szSt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 230 && f.rect?.[3] === 26), 'shenzhen 26px bottom band')
  assert.ok(szSt.fills.some((f) => f.colour === '#d92626') && szRt.fills.some((f) => f.colour === '#d92626'), 'shenzhen solid red current dot')

  const shSt = paintCityHeader('shanghai', 'station', info)
  const shRt = paintCityHeader('shanghai', 'route', info)
  assert.ok(shSt.fills.some((f) => f.colour === '#f3f4f5'), 'shanghai fascia #f3f4f5')
  assert.ok(!shSt.fills.some((f) => f.colour === '#1288aa' && f.rect && f.rect[1] >= 200), 'shanghai has no bottom line-colour stripe')
  assert.ok(shSt.fills.some((f) => f.colour === '#9ea3aa'), 'shanghai muted chamfer ribbon')
  assert.ok(shSt.words.some((w) => w.text === '上一站'), 'shanghai passed-side Prev label')
  assert.ok(shRt.words.some((w) => w.text === '本站'), 'shanghai route highlights 本站')

  const bjSt = paintCityHeader('beijing', 'station', info)
  const bjRt = paintCityHeader('beijing', 'route', info)
  assert.ok(bjSt.fills.some((f) => f.colour === '#22272e'), 'beijing dark top hairline #22272e')
  assert.ok(bjSt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 216 && f.rect?.[3] === 40), 'beijing 40px bottom band')
  assert.ok(bjSt.words.some((w) => w.text === 'Line 4'), 'beijing Line X badge')
  assert.ok(bjRt.words.some((w) => w.text.includes('开往')), 'beijing route prints 开往')

  const cdSt = paintCityHeader('chengdu', 'station', info)
  assert.ok(cdSt.fills.some((f) => f.colour === '#f3f2ee'), 'chengdu warm ivory fascia #f3f2ee')
  assert.ok(cdSt.strokes.some((s) => s.colour === 'rgba(216, 183, 104, 0.24)'), 'chengdu Sun Bird gold watermark')
  assert.ok(!cdSt.fills.some((f) => f.colour === '#1288aa' && f.rect && f.rect[1] >= 200), 'chengdu has no bottom line-colour stripe')
  assert.ok(cdSt.words.some((w) => w.text === '04'), 'chengdu center capsule pill prints station code')

  const whSt = paintCityHeader('wuhan', 'station', info)
  const whRt = paintCityHeader('wuhan', 'route', info)
  assert.ok(whSt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 212 && f.rect?.[3] === 44), 'wuhan 44px bottom band')
  assert.ok(whRt.fills.some((f) => f.colour === '#dc242a'), 'wuhan red current dot #dc242a')

  const njSt = paintCityHeader('nanjing', 'station', info)
  assert.ok(njSt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 210 && f.rect?.[3] === 46), 'nanjing 46px bottom band')
  assert.ok(njSt.words.some((w) => w.text === 'CENTRAL PLAZA'), 'nanjing ALL-CAPS English')

  const tjSt = paintCityHeader('tianjin', 'station', info)
  const tjRt = paintCityHeader('tianjin', 'route', info)
  assert.ok(tjSt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 222 && f.rect?.[3] === 34), 'tianjin 34px bottom band')
  assert.equal(tjSt.words.filter((w) => w.text === '4').length, 2, 'tianjin twin flanking line badges')
  assert.ok(tjRt.fills.some((f) => f.colour === '#d92626'), 'tianjin concentric red current dot')

  const hzSt = paintCityHeader('hangzhou', 'station', info)
  const hzRt = paintCityHeader('hangzhou', 'route', info)
  assert.ok(hzSt.fills.some((f) => f.colour === '#f0f2f4'), 'hangzhou fascia #f0f2f4')
  assert.ok(hzSt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 212 && f.rect?.[3] === 44), 'hangzhou 44px bottom band')
  assert.ok(hzSt.roundRects.some((r) => r.x === 276 && r.y === 26 && r.w === 540 && r.h === 122), 'hangzhou giant stadium pill')
  assert.ok(hzSt.ellipses.some((e) => e.x === 196 && e.y === 87), 'hangzhou circular badge left of pill')
  assert.ok(hzRt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 114 && f.rect?.[3] === 4), 'hangzhou 4px split rule at y=116')

  const xaSt = paintCityHeader('xian', 'station', info)
  const xaRt = paintCityHeader('xian', 'route', info)
  assert.ok(xaSt.fills.some((f) => f.colour === '#1f486c'), 'xian deep steel-navy fascia #1f486c')
  assert.ok(xaSt.fills.some((f) => f.colour === '#2f628c'), 'xian top cove highlight #2f628c')
  assert.ok(xaSt.fills.some((f) => f.colour === '#273a4b'), 'xian dark gunmetal bottom strip #273a4b')
  assert.ok(xaRt.fills.some((f) => f.colour === '#fff07c'), 'xian glowing warm-yellow LED dots')
  assert.ok(xaRt.words.some((w) => w.text === '中心广场'), 'xian route prints centered station name')

  const zzSt = paintCityHeader('zhengzhou', 'station', info)
  const zzRt = paintCityHeader('zhengzhou', 'route', info)
  assert.ok(zzSt.fills.some((f) => f.colour === '#f3f5f7'), 'zhengzhou fascia #f3f5f7')
  assert.ok(zzSt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[1] === 226 && f.rect?.[3] === 30), 'zhengzhou 30px bottom band')
  assert.ok(zzSt.words.some((w) => w.text.includes('下一站')) && zzSt.words.some((w) => w.text.includes('上一站')), 'zhengzhou symmetric 3-column layout')
  assert.ok(zzRt.fills.some((f) => f.colour === '#1288aa' && f.rect?.[2] === 34 && f.rect?.[3] === 54), 'zhengzhou tall narrow vertical line badge')
})

test('buildPsd applies exact bottom trim ink and 3D door-number badge rules across all 12 cities', () => {
  const expectedTrim = {
    guangzhou: '#1288aa',
    chongqing: '#c5cbd3',
    shenzhen: '#1288aa',
    shanghai: '#c5cbd3',
    beijing: '#1288aa',
    chengdu: '#c4c7cb',
    wuhan: '#1288aa',
    nanjing: '#1288aa',
    tianjin: '#1288aa',
    hangzhou: '#1288aa',
    xian: '#273a4b',
    zhengzhou: '#1288aa',
  }
  const expectedBadge = {
    guangzhou: null,
    chongqing: { transparent: false, fill: '#1288aa', text: '1' },
    shenzhen: { transparent: true, fill: '#1668c4', text: '1车' },
    shanghai: { transparent: true, fill: '#ffffff', stroke: '#1288aa', text: '1' },
    beijing: { transparent: true, fill: '#152744', stroke: '#ffffff', text: '01' },
    chengdu: { transparent: false, fill: '#232629', text: '1', textColour: '#f7d000' },
    wuhan: null,
    nanjing: { transparent: false, fill: '#f4f6f8', secondFill: '#1e2328', text: '1', secondText: 'PSD' },
    tianjin: null,
    hangzhou: null,
    xian: { transparent: true, fill: '#1c2329', stroke: '#ffffff', text: '1' },
    zhengzhou: null,
  }

  const previousDoc = globalThis.document
  const opsByCanvas = new WeakMap()
  globalThis.document = {
    createElement() {
      const c = { width: 0, height: 0 }
      const { g, ops } = stubCanvas()
      g.canvas = c
      c.getContext = () => g
      opsByCanvas.set(c, ops)
      return c
    },
  }
  try {
    for (const city of CITY_STYLE_IDS) {
      const mats = new Proxy({}, { get: (target, k) => target[k] ??= new THREE.MeshStandardMaterial() })
      const owned = []
      const track = { id: 'trk-1', type: 'track', x: 0, y: 1, z: 0, rot: 0, w: 12, cfg: { line: '4' } }
      const mod = {
        id: 'psd-1',
        type: 'platform-edge',
        x: 0,
        y: 0,
        z: 0,
        rot: 0,
        w: 12,
        cfg: { line: '4', side: 'right', dir: 'up', psd: 'full', from: 'trk-1' },
      }
      const data = {
        name: '中心广场',
        nameEn: 'Central Plaza',
        cityStyle: city,
        lines: [{
          id: '4',
          name: '4号线',
          colour: '#1288aa',
          cars: 6,
          stock: 'B',
          psd: 'full',
          upTerminus: '北广场',
          downTerminus: '南湖公园',
        }],
        modules: [track, mod],
      }
      const ctx = { mats, data, trackCells: new Set(), finish: () => mats.steel, owned }
      const group = buildPsd(ctx, mod)
      try {
        const band = group.getObjectByName('psd-line-colour-band')
        assert.ok(band, `${city} creates psd-line-colour-band`)
        const bandOps = opsByCanvas.get(band.material.map.image)
        assert.ok(bandOps, `${city} paints bottom trim canvas`)
        assert.equal(bandOps.filled[0], expectedTrim[city], `${city} bottom trim ink`)

        const badges = []
        group.traverse((obj) => { if (obj.name === 'psd-door-number') badges.push(obj) })
        const spec = expectedBadge[city]
        if (!spec) {
          assert.equal(badges.length, 0, `${city} should not mount 3D door-number badges`)
        } else {
          assert.ok(badges.length > 0, `${city} should mount 3D door-number badges`)
          const first = badges[0]
          assert.equal(Boolean(first.material.transparent), spec.transparent, `${city} door badge transparency`)
          const badgeOps = opsByCanvas.get(first.material.map.image)
          assert.ok(badgeOps, `${city} paints door badge canvas`)
          assert.ok(badgeOps.filled.includes(spec.fill), `${city} door badge fill ${spec.fill}`)
          if (spec.secondFill) assert.ok(badgeOps.filled.includes(spec.secondFill), `${city} door badge second fill ${spec.secondFill}`)
          if (spec.stroke) assert.ok(badgeOps.stroked.includes(spec.stroke), `${city} door badge stroke ${spec.stroke}`)
          assert.ok(badgeOps.texts.includes(spec.text), `${city} door badge prints "${spec.text}", got ${JSON.stringify(badgeOps.texts)}`)
          if (spec.secondText) assert.ok(badgeOps.texts.includes(spec.secondText), `${city} door badge prints "${spec.secondText}"`)
          if (spec.textColour) {
            assert.ok(badgeOps.words.some((w) => w.text === spec.text && w.colour === spec.textColour),
              `${city} door badge text colour ${spec.textColour}`)
          }
        }
      } finally {
        for (const item of owned) item.dispose?.()
      }
    }
  } finally {
    globalThis.document = previousDoc
  }
})
