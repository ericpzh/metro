// B1 acceptance (PLAN.md §6): the formatVersion 1 envelope round-trips the
// static station — cells, finishes, modules and lines — and every failure mode
// returns a named reason and no state, so the open station is never touched.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse, serialize, SAVE_VERSION, SAVE_FORMAT } from '../src/persistence/save.ts'
import { addCells, paintFace, paintZoneCells, removeCells, toState } from '../src/build/model.ts'
import { DEFAULT_PEAKS, DEFAULT_SERVICE } from '../src/sim/constants.ts'
import { DEFAULT_DEMAND, DEFAULT_OFFDAY } from '../src/sim/demand.ts'
import { DEFAULT_CALENDAR, SERVICE_MIN_SPAN } from '../src/sim/clock.ts'
import { scenarioStation } from './support/scenario-station.ts'
import { useStore } from '../src/app/store.ts'
import { openingLevel } from '../src/app/openingLevel.ts'

test('saving normalizes stale train scales without mutating the open document', () => {
  for (const scale of [undefined, 1, 0.85, 0.98]) {
    const state = toState(scenarioStation())
    state.lines = state.lines.map(line => ({ ...line, modelScale: scale }))
    const doc = JSON.parse(serialize(state))
    assert.ok(doc.static.lines.length > 0)
    assert.ok(doc.static.lines.every(line => line.modelScale === 0.98))
    assert.ok(state.lines.every(line => line.modelScale === scale), 'saving preserves the source document')
    const loaded = parse(JSON.stringify(doc))
    assert.equal(loaded.ok, true)
    assert.deepEqual(loaded.state.lines, doc.static.lines, 'serialized and worker-facing lines share one profile')
  }
})

test('serialise -> parse is identity for the static station', () => {
  const state = toState(scenarioStation())
  const r = parse(serialize(state))
  assert.equal(r.ok, true)
  assert.equal(r.version, SAVE_VERSION)
  assert.equal(r.state.name, state.name)
  assert.equal(r.state.seed, state.seed)
  assert.deepEqual(r.state.cells, state.cells)
  assert.deepEqual(r.state.modules, state.modules)
  assert.deepEqual(r.state.lines, state.lines)
  assert.deepEqual(r.state.service, state.service, 'the operating hours ride beside the name and the seed')
  assert.deepEqual(r.state.peaks, state.peaks, 'and so do the two peak windows')
  assert.deepEqual(r.state.demand, state.demand, 'and the demand curves')
  assert.deepEqual(r.state.calendar, state.calendar, 'and the calendar with its holiday list')
})

test('a re-added default street block stays implicit, while authored finish and zone are saved', () => {
  const base = toState({ name: 'ground', seed: 1, cells: [], modules: [], lines: [] })
  const dug = removeCells(base, [[3, 4, 0]])
  const refilled = addCells(dug.cells, [[3, 4, 0]], [])
  assert.deepEqual(refilled.cells, [], 're-adding plain ground clears its hole without adding a redundant block')
  assert.deepEqual(JSON.parse(serialize({ ...base, cells: refilled.cells })).static.cells, [], 'the save does not write the default block')

  const painted = paintFace({ ...base, cells: refilled.cells }, 3, 4, 0, 'top', 'floor.granite')
  const zoned = paintZoneCells({ ...base, cells: refilled.cells }, [[3, 4, 0]], 'paid')
  assert.deepEqual(JSON.parse(serialize(painted)).static.cells, painted.cells, 'a custom finish remains authored save data')
  assert.deepEqual(JSON.parse(serialize(zoned)).static.cells, zoned.cells, 'a custom zone remains authored save data')
})

test('the level base round trips and old saves default to zero', () => {
  const state = toState({ ...scenarioStation(), levelBase: 3 })
  const doc = JSON.parse(serialize(state))
  assert.equal(doc.levelBase, 3)
  const loaded = parse(JSON.stringify(doc))
  assert.equal(loaded.ok, true)
  assert.equal(loaded.state.levelBase, 3)
  delete doc.levelBase
  const old = parse(JSON.stringify(doc))
  assert.equal(old.ok, true)
  assert.equal(old.state.levelBase, 0)
})

test('a file with no authored day opens on the defaults', () => {
  // The four fields are station-level config, not part of the cell schema, so a v1 file
  // written before them still loads: absent means the defaults, the same 06:30–23:30,
  // 07:30 / 17:30 and 2026 calendar a fresh station gets.
  const state = toState(scenarioStation())
  const doc = JSON.parse(serialize(state))
  assert.deepEqual(doc.service, DEFAULT_SERVICE, 'and the envelope writes all four out')
  assert.deepEqual(doc.peaks, DEFAULT_PEAKS)
  assert.deepEqual(doc.demand, { workday: DEFAULT_DEMAND, offday: DEFAULT_OFFDAY })
  assert.deepEqual(doc.calendar, DEFAULT_CALENDAR)
  delete doc.service
  delete doc.peaks
  delete doc.demand
  delete doc.calendar
  const r = parse(JSON.stringify(doc))
  assert.equal(r.ok, true)
  assert.deepEqual(r.state.service, DEFAULT_SERVICE)
  assert.deepEqual(r.state.peaks, DEFAULT_PEAKS)
  assert.deepEqual(r.state.demand, { workday: DEFAULT_DEMAND, offday: DEFAULT_OFFDAY })
  assert.deepEqual(r.state.calendar, DEFAULT_CALENDAR)
})

test('an authored day the day cannot hold is bent into range on load', () => {
  const state = toState(scenarioStation())
  const doc = JSON.parse(serialize(state))
  doc.service = { from: 22 * 3600, to: 5 * 3600 } // inverted, as if hand-edited
  const r = parse(JSON.stringify(doc))
  assert.equal(r.ok, true, 'a station with an impossible window still opens')
  assert.deepEqual(r.state.service, { from: 22 * 3600, to: 22 * 3600 + SERVICE_MIN_SPAN })
  doc.service = 'opening time'
  const bad = parse(JSON.stringify(doc))
  assert.equal(bad.ok, true)
  assert.deepEqual(bad.state.service, DEFAULT_SERVICE, 'a field that is not a window at all is not one')
  // The peaks and the knobs are repaired the same way, in place and per field.
  doc.peaks = [{ from: 8 * 3600, to: 8 * 3600 }]
  doc.demand = { amPeak: 99, pmPeak: 'busy', sharpness: 0.5 }
  const repaired = parse(JSON.stringify(doc))
  assert.equal(repaired.ok, true)
  assert.deepEqual(repaired.state.peaks, [
    { from: 8 * 3600, to: 8 * 3600 + SERVICE_MIN_SPAN },
    DEFAULT_PEAKS[1],
  ])
  assert.deepEqual(repaired.state.demand, {
    workday: { amPeak: 2.5, pmPeak: DEFAULT_DEMAND.pmPeak, sharpness: 0.5 },
    offday: DEFAULT_OFFDAY,
  }, 'a pre-split flat set stays the workday curve')
  // An **array** is not a record: `isRecord([])` is true in JavaScript, so a
  // hand-edited `service: []` has to be refused by shape and fall back to the
  // shipped day rather than be read as a window with no ends.
  doc.service = []
  doc.demand = []
  doc.peaks = {}
  const shaped = parse(JSON.stringify(doc))
  assert.equal(shaped.ok, true)
  assert.deepEqual(shaped.state.service, DEFAULT_SERVICE, 'an empty array is not a window')
  assert.deepEqual(shaped.state.demand, { workday: DEFAULT_DEMAND, offday: DEFAULT_OFFDAY }, 'nor is it a set of knobs')
  assert.deepEqual(shaped.state.peaks, DEFAULT_PEAKS, 'and an object is not the pair of windows')
  // The calendar is repaired the same way: an epoch that is not a date falls back to the shipped
  // one, a key that is not `YYYY-MM-DD` is dropped from its list, and the removed 调休上班
  // list is dropped on the way in.
  doc.calendar = { epoch: { year: 2026, month: 2, day: 31 }, holidays: ['2026-03-01', 'March'], workdays: ['2026-03-01'] }
  const cal = parse(JSON.stringify(doc))
  assert.equal(cal.ok, true)
  assert.deepEqual(cal.state.calendar.epoch, { year: 2026, month: 2, day: 28 }, 'February has no 31st')
  assert.deepEqual(cal.state.calendar.holidays, ['2026-03-01'])
  assert.ok(!('workdays' in cal.state.calendar), 'the 调休 list does not survive the load path')
  doc.calendar = 'the year 2026'
  const noCal = parse(JSON.stringify(doc))
  assert.equal(noCal.ok, true)
  assert.deepEqual(noCal.state.calendar, DEFAULT_CALENDAR, 'a field that is not a calendar is the shipped one')
})

test('finishes survive the round trip', () => {
  const state = toState(scenarioStation())
  const track = state.cells.find((c) => c.finish?.top === 'floor.track')
  assert.ok(track, 'the reference station should carry a track bed')
  const r = parse(serialize(state))
  assert.equal(r.ok, true)
  const again = r.state.cells.find((c) => c.x === track.x && c.y === track.y && c.z === track.z)
  assert.deepEqual(again.finish, { top: 'floor.track' })
})

test('an old line with no termini loads with empty ones', () => {
  // A v1 save written before the per-line direction termini existed: the loader
  // must fill them, not leave undefined.
  const legacy = {
    format: SAVE_FORMAT,
    formatVersion: 1,
    static: {
      cells: [],
      modules: [],
      lines: [
        {
          id: '1',
          name: '1号线',
          colour: '#edcf3b',
          stock: 'B',
          cars: 6,
          power: 'third-rail',
          headwayProfile: { peak: 150, offpeak: 240, late: 480 },
          alightPerTrain: 200,
          terminus: 'through',
          direction: 'up',
          travelSign: 1,
          stations: [],
        },
      ],
    },
  }
  const r = parse(JSON.stringify(legacy))
  assert.equal(r.ok, true)
  assert.equal(r.state.lines[0].upTerminus, '')
  assert.equal(r.state.lines[0].downTerminus, '')
})

test('a damaged block is dropped on load and on save, never refused', () => {
  // Every build command takes its coordinates from a pick (which names whole
  // cells, `render/pickCell.ts`) or from whole-cell arithmetic, so the game cannot
  // mint a cell off the 1 m grid — a save is the only place one can appear. It is
  // also unreachable from inside the game: a pick names whole cells and
  // `removeCells` matches an exact coordinate, so a station that keeps one can
  // never be cleaned. Both boundaries therefore **drop** it rather than refuse the
  // file: the envelope is what earns a refusal, and a station that is otherwise
  // fine is not worth losing over a block no tool can see.
  const doc = {
    format: SAVE_FORMAT,
    formatVersion: 1,
    name: '网格测试',
    seed: 1,
    static: {
      cells: [
        { x: 3, y: 4, z: 0, fill: 'solid' },
        { x: 3.18349783954761, y: 4, z: 0, fill: 'solid' },   // the author's stray
        { x: 3, y: 5.81649628734174, z: -2, fill: 'solid' },  // and another
        { x: 4, y: 4, z: 0, fill: 'solid' },
      ],
      modules: [
        { id: 'ok', type: 'gate', x: 4, y: 5, z: 0, rot: 0, cfg: { dir: 'both', door: 'lane' } },
        { id: 'stray', type: 'gate', x: 4.5, y: 5, z: 0, rot: 0, cfg: { dir: 'both', door: 'lane' } },
      ],
      lines: [],
    },
  }
  const r = parse(JSON.stringify(doc))
  assert.equal(r.ok, true, 'a station with one damaged block still opens')
  assert.equal(r.droppedCells, 2)
  assert.equal(r.droppedModules, 1)
  assert.deepEqual(
    r.state.cells.map((c) => [c.x, c.y, c.z]),
    [[3, 4, 0], [4, 4, 0]],
    'only the cells on the grid survive',
  )
  assert.deepEqual(r.state.modules.map((m) => m.id), ['ok'])
  // Saving drops them too, so a file this game writes cannot carry one however it
  // got into memory — and the round trip stays lossless for what is left.
  const again = parse(serialize(r.state))
  assert.equal(again.ok, true)
  assert.equal(again.droppedCells, 0)
  assert.equal(again.droppedModules, 0)
  assert.deepEqual(again.state.cells, r.state.cells)
  assert.deepEqual(again.state.modules, r.state.modules)
})

test('a value JSON cannot carry is dropped at save time rather than written as null', () => {
  // `NaN`/`±Infinity` stringify to `null`, and a piece read back at `null` is a
  // piece at nowhere — a corrupt file. Built as a state directly, so this is the
  // **save** boundary being tested and not the load repair.
  const state = {
    name: 'NaN 测试',
    seed: 1,
    cells: [{ x: 1, y: 1, z: 0, fill: 'solid' }, { x: Number.NaN, y: 1, z: 0, fill: 'solid' }],
    modules: [{ id: 'nan', type: 'gate', x: Number.POSITIVE_INFINITY, y: 1, z: 0, rot: 0, cfg: { dir: 'both', door: 'lane' } }],
    lines: [],
  }
  const text = serialize(state)
  assert.ok(!text.includes('null'), 'no coordinate was written as null')
  const back = parse(text)
  assert.equal(back.ok, true)
  assert.equal(back.state.cells.length, 1)
  assert.equal(back.state.modules.length, 0)
})

test('each failure names a Chinese reason and loads nothing', () => {
  const broken = parse('{ not json')
  assert.deepEqual(broken, { ok: false, error: '文件损坏' })

  const wrong = parse(JSON.stringify({ format: 'something-else' }))
  assert.deepEqual(wrong, { ok: false, error: '不是车站存档' })

  const newer = parse(JSON.stringify({ format: SAVE_FORMAT, formatVersion: SAVE_VERSION + 1, static: { cells: [] } }))
  assert.deepEqual(newer, { ok: false, error: '存档版本过新，请先更新游戏' })

  const missing = parse(JSON.stringify({ format: SAVE_FORMAT, formatVersion: 1 }))
  assert.deepEqual(missing, { ok: false, error: '缺少车站数据' })
})


test('English station names survive saving, cloning and old save files', async () => {
  const { cloneState, toData } = await import('../src/build/model.ts')
  const state = toState({ ...scenarioStation(), nameEn: '  Zoo  ' })
  assert.equal(state.nameEn, 'Zoo')
  assert.equal(cloneState(state).nameEn, 'Zoo')
  assert.equal(toData(state).nameEn, 'Zoo')
  const doc = JSON.parse(serialize(state))
  assert.equal(doc.nameEn, 'Zoo')
  assert.equal(parse(JSON.stringify(doc)).state.nameEn, 'Zoo')
  for (const value of [undefined, null, 123]) {
    doc.nameEn = value
    const old = parse(JSON.stringify(doc))
    assert.equal(old.ok, true)
    assert.equal(old.state.nameEn, '')
  }
})

test('loadFromText opens at the saved depth level and defaults to 0 m when none exists', () => {
  const state = toState({
    name: 'basis',
    seed: 7,
    levelBase: 2,
    storeyHeight: 5,
    cells: [
      { x: 0, y: 0, z: 2, fill: 'solid' },
      { x: 0, y: 0, z: 3, fill: 'solid' },
      { x: 0, y: 0, z: 7, fill: 'solid' },
    ],
    modules: [],
    lines: [],
  })
  const before = globalThis.Worker
  globalThis.Worker = class {
    constructor() {
      this.onmessage = null
    }
    postMessage() {}
  }
  try {
    useStore.getState().loadFromText(serialize(state))
    assert.equal(useStore.getState().activeZ, 0, 'saves without activeLevel default to 0 m')

    useStore.getState().loadFromText(serialize(state, new Date(), -15))
    assert.equal(useStore.getState().activeZ, -15, 'saves with activeLevel open at that depth level')

    useStore.getState().loadFromText(serialize(state, new Date(), 5))
    assert.equal(useStore.getState().activeZ, 5, 'above-grade saved levels are restored as well')
  } finally {
    globalThis.Worker = before
  }
})

test('saved activeLevel rounds and clamps while absent or invalid values default to 0 m', () => {
  const state = toState({
    name: 'fractional wall artwork', seed: 7, levelBase: 0, storeyHeight: 5,
    cells: [{ x: 0, y: 0, z: -20, fill: 'solid' }],
    modules: [{ id: 'name', type: 'calligraphy', x: 0, y: 1,
      z: -20.200000000000003, rot: 2, w: 5, panelH: 1,
      cfg: { style: 'wei', axis: 'h' } }],
    lines: [],
  })
  const savedWithoutLevel = serialize(state)
  const savedAtB2 = serialize(state, new Date(), -10)
  const before = globalThis.Worker
  globalThis.Worker = class { postMessage() {} }
  try {
    useStore.getState().loadFromText(savedWithoutLevel)
    assert.equal(useStore.getState().activeZ, 0, 'deep geometry alone no longer overrides the 0 m default')
    assert.equal(useStore.getState().station.modules[0].z, -20.200000000000003,
      'opening the view does not move the saved artwork')

    const parsedAtB2 = parse(savedAtB2)
    assert.equal(parsedAtB2.ok, true)
    assert.equal(parsedAtB2.activeLevel, -10)
    assert.equal(openingLevel(parsedAtB2.state, parsedAtB2.activeLevel), -10, 'autosave restoration uses the saved level')
    assert.equal(openingLevel(parsedAtB2.state, -10.4), -10, 'fractional saved levels round to whole metres')
    assert.equal(openingLevel(parsedAtB2.state, -999), -100, 'out-of-range saved levels clamp to -100 m')
    assert.equal(openingLevel(parsedAtB2.state, 999), 100, 'out-of-range saved levels clamp to 100 m')
    assert.equal(openingLevel(parsedAtB2.state), 0, 'missing saved level defaults to 0 m')
    assert.match(readFileSync(new URL('../src/app/boot.tsx', import.meta.url), 'utf8'),
      /activeZ: openingLevel\(restored\.state, restored\.activeLevel\)/, 'startup applies the saved level to autosaves')
  } finally {
    globalThis.Worker = before
  }
})

test('the worker ready message does not reset the active storey to the 0 m ground plane', () => {
  // The worker's level list always contains 0 m (the infinite ground plane), so a
  // ready handler that picks `levelsZ[0]` would drag every below-grade-free save back
  // to grade after the load path chose its basis floor.
  const src = (p) => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8')
  const simSlice = src('app/store/slices/SimSlice.ts')
  assert.doesNotMatch(simSlice, /type === 'ready'[\s\S]*?setActiveZ\(msg\.levelsZ\[0\]\)/, 'the ready handler keeps the load path’s active storey')
})

test('numeric cfg.line, cfg.name and cfg.bridge from legacy Unity saves normalize so trains and piers work', async () => {
  const { toData } = await import('../src/build/model.ts')
  const { World } = await import('../src/sim/world.ts')
  const cells = []
  for (let x = 0; x < 24; x++) {
    cells.push({ x, y: 2, z: 5, fill: 'solid' })
    cells.push({ x, y: 3, z: 5, fill: 'solid' })
  }
  const doc = {
    format: SAVE_FORMAT,
    formatVersion: SAVE_VERSION,
    gameVersion: '0.2.0',
    savedAt: '2026-12-01T00:00:00.000Z',
    name: 'Unity Numeric Cfg',
    seed: 1234567,
    levelBase: 0,
    storeyHeight: 5,
    static: {
      cells,
      modules: [
        { id: 'track-1', type: 'track', x: 0, y: 4, z: 5, rot: 0, w: 24, d: 3, cfg: { line: 1, power: 'catenary', dir: 'up' } },
        { id: 'edge-1', type: 'platform-edge', x: 0, y: 3, z: 5, rot: 0, w: 24, cfg: { name: '站台门', line: 1, dir: 'up', side: 'right', psd: 'none', from: 'track-1' } },
        { id: 'bridge-1', type: 'track', x: 24, y: 4, z: 5, rot: 0, w: 16, d: 3, cfg: { line: 1, power: 'catenary', dir: 'up', bridge: 1, bridgeRailing: 'none' } },
        { id: 'mark-1', type: 'floor-mark', x: 2, y: 3, z: 5, rot: 0, cfg: { variant: 'boarding', line: 1 } },
        { id: 'exit-1', type: 'exit', x: 2, y: 2, z: 5, rot: 0, cfg: { style: 'virtual', name: 1, inRate: 900, open: true } },
      ],
      lines: [
        {
          id: '1', name: '1号线', colour: '#f3d03e', stock: 'A', cars: 4, power: 'catenary', psd: 'none',
          direction: 'up', headwayProfile: { peak: 60, offpeak: 60, late: 60 }, alightPerTrain: 100,
        },
      ],
    },
  }
  const parsed = parse(JSON.stringify(doc))
  assert.equal(parsed.ok, true)
  const track = parsed.state.modules.find((m) => m.id === 'track-1')
  const edge = parsed.state.modules.find((m) => m.id === 'edge-1')
  const bridge = parsed.state.modules.find((m) => m.id === 'bridge-1')
  const mark = parsed.state.modules.find((m) => m.id === 'mark-1')
  const exit = parsed.state.modules.find((m) => m.id === 'exit-1')
  assert.strictEqual(track.cfg.line, '1', 'track cfg.line normalizes from number to string')
  assert.strictEqual(edge.cfg.line, '1', 'platform-edge cfg.line normalizes from number to string')
  assert.strictEqual(bridge.cfg.line, '1', 'bridge cfg.line normalizes from number to string')
  assert.strictEqual(bridge.cfg.bridge, true, 'bridge cfg.bridge normalizes from 1 to boolean true')
  assert.strictEqual(mark.cfg.line, '1', 'floor-mark cfg.line normalizes from number to string')
  assert.strictEqual(exit.cfg.name, '1', 'exit cfg.name normalizes from number to string')
  assert.ok(
    parsed.state.modules.some((m) => m.type === 'pillar' && m.cfg.bridgeId === 'bridge-1'),
    'normalized elevated bridge receives synced bridge pillars',
  )

  const world = new World(toData(parsed.state))
  assert.equal(world.lineAnchors.size, 1, 'normalized track registers its berth anchor')
  assert.ok((world.doorsByTrack.get('1|track-1')?.length ?? 0) > 0, 'normalized platform edge attaches door servers to the track')
  for (let i = 0; i < 10; i++) world.tickOnce()
  assert.ok(world.trainRenderState().length >= 10, 'trains spawn and emit render poses')
})
