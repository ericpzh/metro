import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STATION_PLATE,
  TV_POSTER_RECT,
  TV_POSTER_RECT_CHONGQING,
  TV_POSTER_RECT_TOP_LEFT,
  TV_POSTER_RECT_TOP_RIGHT,
  drawStationDisplay,
  stationDisplayLayout,
  tvLineStatus,
  tvPosterRectFor,
} from '../src/render/stationDisplay.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { TRAIN_APPROACH_S, TRAIN_BERTH_HOLD, TRAIN_DEPART_HOLD, TRAIN_DOOR_TRAVEL, TRAIN_DWELL } from '../src/sim/constants.ts'
import { trainCountdown } from '../src/sim/trainSchedule.ts'
import { World } from '../src/sim/world.ts'
import { scenarioStation } from './support/scenario-station.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

const line = { id: '5', name: '5号线', colour: '#c8102e', direction: 'up', upTerminus: '文冲', downTerminus: '滘口' }
const service = (over = {}) => ({ lineId: '5', trackId: 'up', direction: 'up', x: 0, y: 0, z: -8, fx: 1, fy: 0, halfLength: 60, arrivals: [{seconds: 5, atPlatform: false}, {seconds: 150, atPlatform: false}, {seconds: 300, atPlatform: false}], ...over })

test('TV converts sim seconds to minutes and prints three separately stacked cards', () => {
  const status = tvLineStatus([line], [service()], [40, 2, -8])
  assert.deepEqual(status.arrivals.map((a) => a.minutes), [1, 3, 5], '150 seconds is 3 displayed minutes, never 150 minutes')
  const { g, ops } = stubCanvas(STATION_PLATE.width, STATION_PLATE.height)
  drawStationDisplay(g, status, '动物园', '09:34', '8月20日')
  const texts = ops.words.map((w) => w.text)
  for (const text of ['即将到站', '3 分钟', '5 分钟', '09:34', '8月20日', '动物园']) assert.ok(texts.includes(text), text)
  const layout = stationDisplayLayout()
  for (let i = 0; i < 3; i++) {
    const words = ops.words.filter((w) => w.y >= layout.cards[i].y && w.y < layout.cards[i].y + layout.cards[i].h)
    assert.equal(words.length, 4, 'Chinese label, English label, destination and countdown have their own lines')
    assert.equal(new Set(words.map((w) => w.y)).size, 4)
  }
})

test('nearest track selects its direction, works along rotated rails and separates floors', () => {
  const up = service({ x: 0, y: 0, fx: 0, fy: 1 })
  const down = service({ x: 5, y: 0, fx: 0, fy: 1, direction: 'down' })
  const otherFloor = service({ x: 4, z: 0 })
  assert.equal(tvLineStatus([line], [up, down, otherFloor], [4, 50, -8]).terminus, '滘口')
  assert.equal(tvLineStatus([line], [up, down], [1, 50, -8]).terminus, '文冲')
})

test('no service publishes no invented countdown or arrival claim', () => {
  const status = tvLineStatus([line], [], [0, 0, 0])
  assert.deepEqual(status.arrivals, [])
  const { g, ops } = stubCanvas()
  drawStationDisplay(g, status, '动物园', '06:30')
  assert.equal(ops.words.filter((w) => w.text === '暂无班次').length, 3)
  assert.equal(tvLineStatus([], [], [0, 0, 0]), null)
})

test('a plate with no line still prints the station under three empty cards', () => {
  // `tvLineStatus` answers null with no lines, but the plate still has to draw:
  // three 暂无线路 cards, three 暂无班次 countdowns, and the station card intact.
  const { g, ops } = stubCanvas()
  drawStationDisplay(g, null, '动物园', '06:30')
  assert.equal(ops.words.filter((w) => w.text === '暂无线路').length, 3, 'one per card, never a blank panel')
  assert.equal(ops.words.filter((w) => w.text === '暂无班次').length, 3)
  assert.ok(ops.words.some((w) => w.text === '动物园'), 'the station card survives the missing line')
})

test('the approach window ends exactly at TRAIN_APPROACH_S', () => {
  // Fifteen seconds out the train is arriving; one second later it is a countdown.
  // The edge is inclusive, so a train on it never flickers between the two.
  assert.equal(TRAIN_APPROACH_S, 15, 'a fifteen-second braking approach matching the train-slow-down stem')
  const at = (seconds, atPlatform = false) => service({ arrivals: [{ seconds, atPlatform }, { seconds: 150, atPlatform: false }, { seconds: 300, atPlatform: false }] })
  const edge = tvLineStatus([line], [at(TRAIN_APPROACH_S)], [0, 0, -8])
  assert.equal(edge.arrivals[0].arriving, true, 'on the window edge counts as arriving')
  const past = tvLineStatus([line], [at(TRAIN_APPROACH_S + 1)], [0, 0, -8])
  assert.equal(past.arrivals[0].arriving, false, 'one second past the edge is a countdown')
  assert.equal(past.arrivals[0].minutes, 1, 'seven seconds ceil to one displayed minute')
  const { g, ops } = stubCanvas()
  drawStationDisplay(g, edge, '动物园', '06:30')
  assert.ok(ops.words.some((w) => w.text === '即将到站'), 'the edge card prints the arriving word')
})

test('reference layout has a quarter-width column, wide video and a clock below the video', () => {
  const { poster, cards, strip, clock, station } = stationDisplayLayout()
  assert.equal(TV_POSTER_RECT.x, 0.25)
  assert.equal(poster.w / poster.h, (960 * 0.75) / (540 * 0.82))
  for (const card of cards) assert.ok(card.x + card.w < poster.x)
  assert.ok(poster.y + poster.h < strip.y)
  assert.equal(clock.y, strip.y)
  assert.equal(station.y + station.h <= STATION_PLATE.height, true)
})

test('worker service forecasts match actual berth times without altering world state', () => {
  const world = new World(scenarioStation(), 99)
  const before = JSON.stringify(world.snapshot())
  const forecast = world.trainServices()[0]
  assert.ok(forecast)
  assert.equal(JSON.stringify(world.snapshot()), before, 'reading the timetable never advances time or RNG')
  const expected = forecast.arrivals.map((a) => world.simTime + a.seconds)
  const actual = []
  while (actual.length < 3 && world.tick < 1000) {
    world.tickOnce()
    for (const train of world.trains) if (train.state === 'berth' && train.t === 0) actual.push(world.simTime)
  }
  assert.deepEqual(actual, expected, 'all three published arrivals match the dispatcher, not nominal speed estimates')
  const berthed = world.trainServices()[0]
  assert.equal(berthed.arrivals[0].atPlatform, true)
  assert.equal(berthed.arrivals[0].seconds, 0)
})

for (const headways of [{peak: 20, offpeak: 20, late: 20}, {peak: 150, offpeak: 70, late: 90}]) {
  test(`arrival forecast follows occupied-track delays and period changes: ${JSON.stringify(headways)}`, () => {
    const data = scenarioStation()
    data.lines[0].headwayProfile = headways
    const world = new World(data, 99)
    world.seek(7 * 3600 + 29 * 60 + 50)
    world.tickOnce()
    const expected = world.trainServices()[0].arrivals.map((a) => world.simTime + a.seconds)
    const actual = []
    while (actual.length < 3 && world.tick < 600) {
      world.tickOnce()
      for (const train of world.trains) if (train.state === 'berth' && train.t === 0) actual.push(world.simTime)
    }
    assert.deepEqual(actual, expected)
    world.seek(world.simTime + 3600)
    const future = world.trainServices()[0].arrivals
    assert.equal(future.length, 3, 'a clock seek rebuilds future dispatch information')
    assert.ok(future.every((a) => a.seconds >= 0))
  })
}


test('signal service phase follows a real train from approach to disappearance', () => {
  const world = new World(scenarioStation(), 99)
  const seen = new Set()
  let hadTrain = false
  for (let tick = 0; tick < 500; tick++) {
    const service = world.trainServices()[0]
    const train = world.trains.find(t => t.line === service.lineId && t.track === service.trackId)
    assert.equal(service.trainState, train?.state)
    if (train) { hadTrain = true; seen.add(service.trainState) }
    else if (hadTrain) break
    world.tickOnce()
  }
  assert.deepEqual([...seen], ['approach', 'berth', 'opening', 'dwell', 'closing', 'hold', 'depart'])
  assert.equal(world.trainServices()[0].trainState, undefined)
})

test('train countdown follows real berth and departure times across two trains', () => {
  const world = new World(scenarioStation(), 99)
  let previous
  let arrivals = 0
  let departures = 0
  for (let tick = 0; tick < 500 && departures < 2; tick++) {
    const reading = trainCountdown(world.trainServices()[0])
    assert.ok(reading)
    if (previous?.phase === reading.phase) {
      assert.equal(reading.seconds, previous.seconds - 1)
    } else if (previous) {
      assert.equal(previous.seconds, 1)
      if (reading.phase === 'departure') {
        arrivals++
        const expectedDepart = TRAIN_BERTH_HOLD + TRAIN_DOOR_TRAVEL + TRAIN_DWELL + TRAIN_DOOR_TRAVEL + TRAIN_DEPART_HOLD
        assert.equal(reading.seconds, expectedDepart, 'departure includes berth, opening, dwell, closing and hold')
        assert.equal(world.trainServices()[0].trainState, 'berth')
      } else {
        departures++
        assert.equal(world.trainServices()[0].trainState, 'depart', 'forecast switches when the train starts moving out')
      }
    }
    previous = reading
    world.tickOnce()
  }
  assert.equal(arrivals, 2)
  assert.equal(departures, 2)
  assert.equal(trainCountdown(), undefined)
})

test('Chongqing TV puts video on the left, two-row navy ticker below and dark arrival sidebar on the right', () => {
  const cqLine = { ...line, id: '10', name: '10号线', colour: '#5f259f', upTerminus: '鲤鱼池', downTerminus: '王家庄' }
  assert.deepEqual(tvPosterRectFor('chongqing'), TV_POSTER_RECT_CHONGQING)
  assert.equal(tvPosterRectFor('chongqing').x, 0)
  assert.equal(tvPosterRectFor('guangzhou').x, 0.25)

  const layout = stationDisplayLayout(STATION_PLATE.width, STATION_PLATE.height, 'chongqing')
  assert.equal(layout.poster.x, 0)
  assert.equal(layout.station.x, layout.poster.w, 'right arrival sidebar begins immediately after the left video window')
  assert.equal(layout.clock.x, layout.poster.w, 'clock sits inside the right sidebar')
  assert.equal(layout.cards.length, 2, 'Chongqing sidebar displays two arrival cards below the clock')
  assert.equal(layout.strip.x, 0)
  assert.equal(layout.strip.y, layout.poster.h)

  const status = tvLineStatus([cqLine], [service({ lineId: '10', arrivals: [{ seconds: 360, atPlatform: false }, { seconds: 900, atPlatform: false }] })], [40, 2, -8])
  const { g, ops } = stubCanvas(STATION_PLATE.width, STATION_PLATE.height)
  drawStationDisplay(g, status, '红土地', '11:26', '3月25日', 'chongqing')

  assert.ok(ops.filled.includes('#222833'), 'right sidebar uses dark charcoal-slate ground')
  assert.ok(ops.filled.includes('#1a315d'), 'bottom-left ticker uses deep navy ground')
  assert.ok(ops.filled.includes('#19a952'), 'bottom ticker prints the green CRT badge')
  assert.ok(ops.filled.includes('#5f259f'), 'sidebar header carries the line colour accent bar')
  const texts = ops.words.map((w) => w.text)
  for (const expected of ['11:26', '3月25日', '红土地', '鲤鱼池', '6 分钟', '15 分钟', 'CRT', '10号线']) {
    assert.ok(texts.includes(expected), `missing Chongqing TV text: ${expected} in ${JSON.stringify(texts)}`)
  }
  assert.ok(ops.words.some((w) => w.text.includes('重庆轨道交通欢迎您')))
  // Clock & countdowns sit in the right 25% column (x >= 720).
  const clockWord = ops.words.find((w) => w.text === '11:26')
  assert.ok(clockWord.x >= 720, `Chongqing clock should sit in right sidebar, got x=${clockWord.x}`)
  const countdownWord = ops.words.find((w) => w.text === '6 分钟')
  assert.ok(countdownWord.x >= 720, `Chongqing countdown should sit in right sidebar, got x=${countdownWord.x}`)
})

test('all 12 cities preserve the exact 0.75 × 0.82 video aperture and group into the 4 shift buckets', () => {
  assert.equal(CITY_STYLE_IDS.length, 12)
  const expectedRects = {
    guangzhou: TV_POSTER_RECT,
    shenzhen: TV_POSTER_RECT,
    beijing: TV_POSTER_RECT,
    nanjing: TV_POSTER_RECT,
    tianjin: TV_POSTER_RECT,
    xian: TV_POSTER_RECT,
    chengdu: TV_POSTER_RECT_TOP_RIGHT,
    wuhan: TV_POSTER_RECT_TOP_RIGHT,
    zhengzhou: TV_POSTER_RECT_TOP_RIGHT,
    chongqing: TV_POSTER_RECT_CHONGQING,
    shanghai: TV_POSTER_RECT_TOP_LEFT,
    hangzhou: TV_POSTER_RECT_TOP_LEFT,
  }
  for (const city of CITY_STYLE_IDS) {
    const rect = tvPosterRectFor(city)
    assert.deepEqual(rect, expectedRects[city], `unexpected tvPosterRectFor(${city})`)
    assert.equal(rect.w, 0.75, `${city} aperture width must remain 0.75`)
    assert.equal(rect.h, 0.82, `${city} aperture height must remain 0.82`)
    const layout = stationDisplayLayout(STATION_PLATE.width, STATION_PLATE.height, city)
    assert.ok(Math.abs(layout.poster.x - STATION_PLATE.width * rect.x) < 1e-6, `${city} layout.poster.x`)
    assert.ok(Math.abs(layout.poster.y - STATION_PLATE.height * rect.y) < 1e-6, `${city} layout.poster.y`)
    assert.ok(Math.abs(layout.poster.w - STATION_PLATE.width * 0.75) < 1e-6, `${city} layout.poster.w`)
    assert.ok(Math.abs(layout.poster.h - STATION_PLATE.height * 0.82) < 1e-6, `${city} layout.poster.h`)
  }
})

test('all 10 newly styled city PIDS plates paint signature palettes, copy, polarity and zero fabricated % telemetry', () => {
  const status = tvLineStatus(
    [{ ...line, id: '1', name: '1号线', colour: '#e3002b', upTerminus: '火车东站', downTerminus: '西站' }],
    [service({ lineId: '1', arrivals: [{ seconds: 180, atPlatform: false }, { seconds: 420, atPlatform: false }, { seconds: 660, atPlatform: false }] })],
    [40, 2, -8],
  )
  const specs = [
    {
      city: 'shenzhen',
      filled: ['#d8e6f5', '#dbe8f6', '#e8f0f9', '#1a6ed8', '#e6f2fc', '#14b54a'],
      stroked: ['#cc2238'],
      wordColours: ['#d6242c', '#162942', '#173154'],
      welcome: '欢迎乘坐深圳地铁！',
      hasCars6: true,
      rightSidebar: false,
    },
    {
      city: 'shanghai',
      filled: ['#1066c4', '#0e5cb8', '#66c2ff', '#072b5e', '#28d638'],
      forbiddenFill: '#f1f2f0',
      wordColours: ['#33f2ff'],
      welcome: '欢迎乘坐上海地铁！',
      brand: '上海地铁',
      hasCars6: true,
      rightSidebar: true,
    },
    {
      city: 'beijing',
      filled: ['#5d87c2', '#0c2c5e', '#4d77b2', '#0c2a58'],
      forbiddenFill: '#f1f2f0',
      welcome: '欢迎乘坐北京地铁！',
      brand: '北京地铁',
      hasCars6: false,
      rightSidebar: false,
    },
    {
      city: 'chengdu',
      filled: ['#252b35', '#343a46', '#e5a435', '#e3002b'],
      wordColours: ['#eea236'],
      welcome: '成都地铁欢迎您！',
      brand: '成都地铁',
      hasCars6: false,
      rightSidebar: false,
    },
    {
      city: 'wuhan',
      filled: ['#123c7d', '#4ca4e8', '#eaeff5', '#d6aa3b', '#2568c4', '#144ca4'],
      wordColours: ['#1249a8', '#162d50'],
      welcome: '武汉地铁欢迎您！',
      brand: '武汉地铁',
      hasCars6: false,
      rightSidebar: false,
    },
    {
      city: 'nanjing',
      filled: ['#111316', '#b82218', '#981914'],
      stroked: ['#dce4ee'],
      welcome: '欢迎乘坐南京地铁！',
      hasCars6: false,
      rightSidebar: false,
    },
    {
      city: 'tianjin',
      filled: ['#0a1530', '#0e4ad4', '#0b1a42', '#0b3cb5', '#36a2f5', '#32e84b'],
      stroked: ['#5ea4ff'],
      wordColours: ['#ffe629'],
      welcome: '天津地铁欢迎您！',
      hasCars6: true,
      rightSidebar: false,
    },
    {
      city: 'hangzhou',
      filled: ['#111315', '#16181b', '#e60012', '#eaecf0'],
      stroked: ['#d8dfe6'],
      wordColours: ['#ef3b33', '#f0e838', '#c42026'],
      welcome: '杭州地铁欢迎您！',
      brand: '杭州地铁',
      hasCars6: false,
      rightSidebar: true,
    },
    {
      city: 'xian',
      filled: ['#3b55c8', '#526be0', '#2a3ea6', '#24348e', '#42e085'],
      stroked: ['#9eb4f7'],
      welcome: '西安地铁欢迎您！',
      brand: '西安地铁',
      extraText: '本站',
      hasCars6: true,
      rightSidebar: false,
    },
    {
      city: 'zhengzhou',
      filled: ['#f7f9fc', '#1352a8', '#c99a45', '#1c68c9', '#1557b3', '#e8f1fb', '#22c56e'],
      wordColours: ['#ffe234', '#153b73'],
      welcome: '郑州地铁欢迎您！',
      brand: '郑州地铁',
      hasCars6: true,
      rightSidebar: false,
    },
  ]

  for (const spec of specs) {
    const { g, ops } = stubCanvas(STATION_PLATE.width, STATION_PLATE.height)
    drawStationDisplay(g, status, '中心广场', '08:45', '5月1日', spec.city)
    for (const colour of spec.filled) {
      assert.ok(ops.filled.includes(colour), `${spec.city} missing fill ${colour}`)
    }
    if (spec.forbiddenFill) {
      assert.ok(!ops.filled.includes(spec.forbiddenFill), `${spec.city} must not use ${spec.forbiddenFill}`)
    }
    for (const colour of spec.stroked ?? []) {
      assert.ok(ops.stroked.includes(colour), `${spec.city} missing stroke ${colour}`)
    }
    for (const colour of spec.wordColours ?? []) {
      assert.ok(ops.words.some((w) => w.colour === colour), `${spec.city} missing word colour ${colour}`)
    }
    const texts = ops.words.map((w) => w.text)
    assert.ok(texts.some((s) => s.includes(spec.welcome)), `${spec.city} missing welcome copy ${spec.welcome}`)
    assert.ok(texts.includes('08:45'), `${spec.city} missing clock`)
    assert.ok(texts.includes('5月1日'), `${spec.city} missing date`)
    assert.ok(texts.includes('3 分钟'), `${spec.city} missing first countdown`)
    assert.ok(texts.includes('7 分钟'), `${spec.city} missing second countdown`)
    assert.ok(texts.some((s) => s.includes('中心广场')), `${spec.city} missing station name`)
    assert.ok(texts.some((s) => s.includes('火车东站')), `${spec.city} missing terminus`)
    if (spec.brand) assert.ok(texts.some((s) => s.includes(spec.brand)), `${spec.city} missing brand ${spec.brand}`)
    if (spec.extraText) assert.ok(texts.includes(spec.extraText), `${spec.city} missing ${spec.extraText}`)
    assert.ok(!texts.some((s) => s.includes('%')), `${spec.city} must never fabricate % crowding telemetry`)
    if (spec.hasCars6) {
      for (const digit of ['1', '2', '3', '4', '5', '6']) {
        assert.ok(texts.includes(digit), `${spec.city} 6-car bar missing car ${digit}`)
      }
    }
    const countdown = ops.words.find((w) => w.text === '3 分钟')
    if (spec.rightSidebar) assert.ok(countdown.x >= 720, `${spec.city} countdown should sit in right column, got x=${countdown.x}`)
    else assert.ok(countdown.x <= 240, `${spec.city} countdown should sit in left column, got x=${countdown.x}`)

    // Missing line renders gracefully without throwing or leaving blank panels.
    const empty = stubCanvas(STATION_PLATE.width, STATION_PLATE.height)
    drawStationDisplay(empty.g, null, '中心广场', '06:30', '', spec.city)
    assert.ok(empty.ops.words.some((w) => w.text.includes('暂无线路')), `${spec.city} null-line fallback missing 暂无线路`)
    assert.ok(empty.ops.words.some((w) => w.text === '暂无班次'), `${spec.city} null-line fallback missing 暂无班次`)
  }
})
