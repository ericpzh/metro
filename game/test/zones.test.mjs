// B2 acceptance (PLAN.md §4): a zone boundary is a movement barrier, and a gate
// is the only crossing. A flat station with a continuous floor but no gate must
// trap the crowd short of the platform; adding a turnstile must restore flow.
import test from 'node:test'
import assert from 'node:assert/strict'
import { World } from '../src/sim/world.ts'
import { buildGraph } from '../src/sim/station.ts'
import {
  eraseZoneCells,
  paintZone,
  paintZoneCells,
  toData,
  toState,
  zoneAt,
  zoneFloorAt,
  zoneFloorKeys,
  zoneMapFloors,
  zoneMapFloorsAt,
  zoneRegionLabels,
} from '../src/build/model.ts'
import { crossingDir, ROAD_ZONE_OVERLAY_LIFT, ZONE_INDEX, zoneDisplayIndexOf, zoneIndexOf, zoneOf, zoneSurfaceLift } from '../src/sim/zones.ts'
import { OUTDOOR_SURFACE_FLAT_HEIGHT, OUTDOOR_SURFACE_HEIGHT } from '../src/sim/constants.ts'
import { ZONES } from '../src/sim/types.ts'

/** A 2 m corridor x=0..12, unpaid up to x=4 and paid from x=5, with a line at
 *  the far end. The floor is continuous — only the zone line is in the way. */
function flatStation({ gate }) {
  const cells = []
  for (let x = 0; x <= 12; x++) {
    for (let y = 0; y <= 1; y++) cells.push({ x, y, z: 0, fill: 'solid', zone: x <= 4 ? 'unpaid' : 'paid' })
  }
  const modules = [
    { id: 'exit', type: 'exit', x: 0, y: 0, z: 0, cfg: { name: 'A口', inRate: 6000, open: true, headHouse: false } },
    { id: 'edge', type: 'platform-edge', x: 10, y: 0, z: 0, w: 3, cfg: { name: '1站台', line: '2', dir: 'up', side: 'left' } },
  ]
  if (gate) modules.push({ id: 'g1', type: 'gate', x: 5, y: 0, z: 0, cfg: { dir: 'both' } })
  const lines = [
    {
      id: '2',
      name: '2号线',
      colour: '#2f7ef2',
      stock: 'B',
      cars: 6,
      power: 'third-rail',
      headwayProfile: { peak: 60, offpeak: 120, late: 240 },
      alightPerTrain: 540,
      terminus: 'through',
      direction: 'up',
      travelSign: 1,
      stations: ['edge'],
    },
  ]
  return { name: 't', seed: 3, cells, modules, lines }
}

/**
 * Run the fixture with §4.5's fare line **enforced**. The rule is off by default
 * while the demo's zone paint is unfinished (`ZONE_LINES_BLOCK`), so a suite that
 * is *about* the fare line has to ask for it — and `zoneBarriers: false` below is
 * the default every station currently gets.
 */
function run(data, ticks, opts = { zoneBarriers: true }) {
  const w = new World(data, 3, opts)
  for (let i = 0; i < ticks; i++) w.tickOnce()
  return w
}

test('without a gate the crowd cannot reach the platform', () => {
  const w = run(flatStation({ gate: false }), 200)
  assert.equal(w.totals.boarded, 0, 'somebody boarded through an ungated fare line')
  assert.ok(w.metrics.stuck > 0, 'expected agents to be stranded at the fare line')
})

test('a gate is the only crossing, and it restores flow', () => {
  // The signal is the gate's **own** throughput, not one direction's — the
  // fixture is deliberately busy (a 6000/h street and a 540-passenger train
  // surge into one two-way lane), so which direction holds the lane is §7.1's
  // first-come rule and not this test's question. What it pins is that the fare
  // line carries a crowd once a gate stands in it, and carries nobody without
  // one. (`exited` alone would be a poor control: an agent spawned on the exit
  // cell completes a leg to it without crossing anything.)
  const gated = run(flatStation({ gate: true }), 200)
  const gate = gated.graph.servers.find((s) => s.kind === 'gate')
  assert.ok(gate.waitCount > 20, `the gate served only ${gate.waitCount} people in 200 s`)
})

test('the graph itself has no edge across an ungated zone line', () => {
  const g = buildGraph(flatStation({ gate: false }), true)
  // x=4,y=0 (node) and x=5,y=0 must not be adjacent.
  const a = g.nodeIndex.get('4,0,0')
  const b = g.nodeIndex.get('5,0,0')
  assert.ok(a !== undefined && b !== undefined)
  let edge = false
  for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) if (g.adjTo[e] === b) edge = true
  assert.equal(edge, false, 'an ungated zone boundary is a barrier: no edge crosses it')
})

test('a zone line is walkable while the fare line is unenforced', () => {
  // The shipped default (`ZONE_LINES_BLOCK = false`): a boundary with no gate on
  // it is a label, not a wall — the 动物园 save's unpainted floor stops standing
  // in for a fare line, and a station with one ungated line through it is not a
  // station nobody can leave. The same fixture, same seed, both ways.
  const open = buildGraph(flatStation({ gate: false }), false)
  const a = open.nodeIndex.get('4,0,0')
  const b = open.nodeIndex.get('5,0,0')
  let edge = false
  for (let e = open.adjStart[a]; e < open.adjStart[a + 1]; e++) if (open.adjTo[e] === b) edge = true
  assert.equal(edge, true, 'the ungated zone line still blocked the floor')

  const w = run(flatStation({ gate: false }), 200, { zoneBarriers: false })
  assert.equal(w.metrics.stuck, 0, 'someone was stranded by a fare line that is not being enforced')
  // And it really is a different station: with the line enforced the same fixture
  // strands its alighting passengers at the boundary, and nobody gets out.
  const shut = run(flatStation({ gate: false }), 200)
  assert.ok(
    w.totals.exited > shut.totals.exited,
    `the unenforced line let nobody through (${w.totals.exited} vs ${shut.totals.exited} with it enforced)`,
  )
})

test('a same-side zone relabel is not a fare barrier', () => {
  // `outside` and `unpaid` are both the unpaid side of the fare line, so a
  // floor labelled with one and then the other is continuous: no gate needed.
  // The same holds for `paid` next to `platform`. Only a real crossing (a walk
  // from unpaid/outside into paid/platform/restricted) is gated.
  const cells = []
  for (let x = 0; x <= 8; x++) {
    for (let y = 0; y <= 1; y++) cells.push({ x, y, z: 0, fill: 'solid', zone: x <= 3 ? 'outside' : 'unpaid' })
  }
  const g = buildGraph({ name: 't', seed: 1, cells, modules: [], lines: [] })
  const a = g.nodeIndex.get('3,0,0')
  const b = g.nodeIndex.get('4,0,0')
  assert.ok(a !== undefined && b !== undefined)
  let edge = false
  for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) if (g.adjTo[e] === b) edge = true
  assert.ok(edge, 'outside↔unpaid is the same side, so the floor stays connected')
})

test('zone painting is a bucket and is immutable', () => {
  const state = toState(flatStation({ gate: true }))
  assert.equal(zoneAt(state.cells, 0, 0, 0), 'unpaid')
  const painted = paintZone(state, 10, 0, 0, 'platform')
  assert.equal(zoneAt(painted.cells, 10, 1, 0), 'platform', 'the bucket should flood the connected floor')
  assert.equal(zoneAt(painted.cells, 0, 0, 0), 'unpaid', 'the bucket leaked into an unconnected cell')
  assert.equal(zoneAt(state.cells, 10, 0, 0), 'paid', 'paint mutated the base state')
  const one = paintZone(state, 0, 0, 0, 'outside', false)
  assert.equal(zoneAt(one.cells, 0, 0, 0), 'outside')
  assert.equal(zoneAt(one.cells, 1, 0, 0), 'unpaid', 'single-cell paint should not flood')
})

test('a bucket flood covers a floor larger than the old 20,000-cell budget', () => {
  // 142×142 = 20,164 cells. The budget used to end the walk in depth-first
  // order, so a cell beside the click could stay unpainted on a large floor.
  const side = 142
  const cells = []
  for (let x = 0; x < side; x++) for (let y = 0; y < side; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  const state = toState({ name: 't', seed: 1, cells, modules: [], lines: [] })

  const anchor = side >> 1
  const painted = paintZone(state, anchor, anchor, 0, 'platform')
  assert.equal(painted.cells.filter((c) => c.zone === 'platform').length, side * side, 'the bucket stopped short of the floor edge')
  for (const [x, y] of [[anchor + 1, anchor], [anchor - 1, anchor], [anchor, anchor + 1], [anchor, anchor - 1]]) {
    assert.equal(zoneAt(painted.cells, x, y, 0), 'platform', `the cell beside the click (${x},${y}) was skipped`)
  }
})

test('the zone drag paint sets a rectangle, skipping void cells', () => {
  const state = toState(flatStation({ gate: true }))
  // A 3x2 patch over cells that all exist, plus one void cell outside the floor.
  const painted = paintZoneCells(state, [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 1, 0], [1, 1, 0], [7, 7, 0]], 'platform')
  assert.equal(zoneAt(painted.cells, 0, 0, 0), 'platform')
  assert.equal(zoneAt(painted.cells, 1, 1, 0), 'platform')
  assert.equal(zoneAt(painted.cells, 5, 0, 0), 'paid', 'the rectangle must not flood past its cells')
  assert.equal(zoneAt(state.cells, 0, 0, 0), 'unpaid', 'paint mutated the base state')
  // An empty list, or a patch already in the zone, leaves the state identical.
  assert.equal(paintZoneCells(state, [], 'platform'), state)
  assert.equal(paintZoneCells(state, [[0, 0, 0]], 'unpaid'), state)
})

test('the zone map tints the floor, not a roof or a wall coping', () => {
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 1, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.soil' } },
    { x: 2, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.track' } },
    { x: 3, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.track' } },
    { x: 3, y: 0, z: 1, fill: 'solid', finish: { top: 'floor.track' } },
  ]
  const floors = zoneMapFloors(cells)
    .map((c) => `${c.x},${c.y},${c.z}`)
    .sort()
  // Granite floor and the platform track bed stay; cover soil and the track
  // coping on top of the wall are structure, not floor.
  assert.deepEqual(floors, ['0,0,0', '2,0,0'])
})

test('the zone map follows rotated track beds instead of their unrotated bounds', () => {
  // These are north/south (rot 3) track runs. Their local w axis turns onto
  // world Y, so the synthetic restricted floor must stay in the narrow X strip.
  const tracks = [
    { id: 'track-a', type: 'track', x: 17, y: 84, z: -7, w: 32, d: 3, rot: 3, cfg: { line: '6', power: 'third-rail' } },
    { id: 'track-b', type: 'track', x: 17, y: 52, z: -7, w: 68, d: 3, rot: 3, cfg: { line: '6', power: 'third-rail' } },
    { id: 'track-c', type: 'track', x: 17, y: -16, z: -7, w: 32, d: 3, rot: 3, cfg: { line: '6', power: 'third-rail' } },
  ]
  const floors = zoneMapFloors([], tracks)
  const keys = new Set(floors.map((c) => `${c.x},${c.y},${c.z}`))

  // Real bed cells are included, while the former unrotated w×d rectangles
  // incorrectly painted these cells across X.
  for (const k of ['17,84,-7', '19,53,-7', '18,52,-7', '19,-16,-7', '18,-47,-7']) {
    assert.ok(keys.has(k), `${k} is part of a rotated track bed`)
  }
  for (const k of ['20,85,-7', '41,53,-7', '32,-14,-7', '48,-16,-7']) {
    assert.equal(keys.has(k), false, `${k} is outside the rotated track beds`)
  }
  assert.ok(floors.every((c) => c.zone === 'restricted'), 'synthetic track floors remain in 设备区')
})

test('the zone map labels one area per contiguous zone patch', () => {
  const state = toState(flatStation({ gate: true }))
  const labels = zoneRegionLabels(zoneMapFloors(state.cells))
  // The corridor is unpaid (x 0..4) then paid (x 5..12); two patches, two labels.
  assert.equal(labels.length, 2)
  const paid = labels.find((l) => l.zone === ZONE_INDEX.paid)
  const unpaid = labels.find((l) => l.zone === ZONE_INDEX.unpaid)
  assert.ok(paid && unpaid, 'both zone patches should be labelled')
  assert.ok(paid.x > 4.5, 'the paid label belongs to the paid half')
  assert.ok(unpaid.x < 4.5, 'the unpaid label belongs to the unpaid half')
  // The label sits on a floor cell of its own zone, at the walk height.
  assert.equal(zoneAt(state.cells, Math.floor(paid.x), 0, 0), 'paid')
})

test('room-purpose labels tint ordinary regions without naming room modules or changing fare zones', () => {
  const cells = []
  for (let x = 0; x <= 11; x++) for (let y = 0; y <= 3; y++) cells.push({ x, y, z: 0, fill: 'solid', zone: 'paid' })
  const state = toState({ name: 't', seed: 1, cells, modules: [], lines: [] })
  const painted = paintZoneCells(state, [
    ...Array.from({ length: 9 }, (_, i) => [i % 3, Math.floor(i / 3), 0]),
  ], 'store')
  const store = painted.cells.find((c) => c.x === 1 && c.y === 1)
  assert.equal(store.room, 'store')
  assert.equal(store.zone, 'paid', 'the fare zone stays underneath the room-purpose tint')
  assert.equal(zoneIndexOf(store), ZONE_INDEX.paid, 'fare routing still reads the paid zone')
  assert.notEqual(zoneDisplayIndexOf(store), zoneDisplayIndexOf({ zone: 'paid' }), 'the overlay sees the room color')

  const floors = zoneMapFloors(painted.cells)
  const labels = zoneRegionLabels(floors, [])
  assert.equal(labels.length, 2, 'the overlay labels the room-colored region and surrounding paid floor')
  assert.ok(labels.every((l) => l.label === undefined), 'room-purpose paint does not create module name labels')
  assert.equal(painted.modules.length, 0, 'painting does not create a room module')
  assert.equal(painted.cells.length, state.cells.length, 'painting existing floors does not add wall or floor cells')

  for (const kind of ['toilet', 'office']) {
    const one = paintZoneCells(state, [[5, 1, 0]], kind)
    assert.equal(one.cells.find((c) => c.x === 5 && c.y === 1).room, kind)
    assert.equal(one.cells.find((c) => c.x === 5 && c.y === 1).zone, 'paid')
  }
})

/* ------------------------------------------- the map follows the storey (§4.5) */

/** Two storeys of the same 8 × 2 plan: a paid concourse at grade, an unpaid
 *  basement one storey down (`LEVEL_STEPS`' -4). */
function twoStoreys() {
  const cells = []
  for (const [z, zone] of [
    [0, 'paid'],
    [-4, 'unpaid'],
  ]) {
    for (let x = 0; x <= 7; x++) for (let y = 0; y <= 1; y++) cells.push({ x, y, z, fill: 'solid', zone })
  }
  return { name: 't', seed: 7, cells, modules: [], lines: [] }
}

test('the zone map draws one storey, and the storey is the one being edited', () => {
  const data = twoStoreys()
  // The whole-station primitive still answers for every storey — the map's own
  // filter is what makes it a map of one level, and the level is the argument.
  assert.equal(zoneMapFloors(data.cells).length, 32, 'the floor of the station, both storeys')
  const ground = zoneMapFloorsAt(data.cells, 0)
  assert.equal(ground.length, 16)
  assert.ok(
    ground.every((c) => c.z === 0),
    'the grade map carried the basement: the 分区图 is one storey at a time',
  )
  const basement = zoneMapFloorsAt(data.cells, -4)
  assert.equal(basement.length, 16)
  assert.ok(basement.every((c) => c.z === -4))
  // A storey with no floor is an empty map, not the other storeys' paint.
  assert.deepEqual(zoneMapFloorsAt(data.cells, -8), [])

  // A storey is `storeyBand`'s, the rule the level slice keys every mesh by, so a
  // slab off the five-metre storey line is drawn with the storey below it — and tinted with it.
  const offGrid = [...data.cells, { x: 9, y: 0, z: -6, fill: 'solid', zone: 'platform' }]
  const banded = zoneMapFloorsAt(offGrid, -8)
  assert.deepEqual(
    banded.map((c) => `${c.x},${c.y},${c.z}`),
    ['9,0,-6'],
    'a floor at −6 belongs to the −8 storey, or no storey would ever tint it',
  )
  assert.deepEqual(zoneMapFloorsAt(offGrid, -6).map((c) => c.z), [-6], 'asking for −6 asks for its storey')
  assert.equal(zoneMapFloorsAt(data.cells, 0).length, 16, 'and the storey above is untouched by it')

  // The labels come off the same floors, so they follow: one patch per storey,
  // each named on its own level and in its own zone.
  const g = zoneRegionLabels(ground)
  const b = zoneRegionLabels(basement)
  assert.equal(g.length, 1, 'the paid concourse is one patch')
  assert.equal(b.length, 1, 'and so is the unpaid basement')
  assert.equal(g[0].z, 1.06)
  assert.equal(b[0].z, -4 + 1.06)
  assert.equal(g[0].zone, ZONE_INDEX.paid)
  assert.equal(b[0].zone, ZONE_INDEX.unpaid)
})

/* ------------------------------------------- a zone is painted on floor (§4.5) */

/** One cell of each thing a drag can cross: real floor, the floor cell a wall
 *  stands in (its top is buried by the course above it), the earth roof over a
 *  tunnel, a track bed with the coping above it, and a 吊顶 tile whose own top
 *  face is the only exposed one. */
function floorsAndNonFloors() {
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid' }, //                                 the concourse floor
    { x: 1, y: 0, z: 0, fill: 'solid' }, //                                 the cell a wall stands in
    { x: 1, y: 0, z: 1, fill: 'solid' }, //                                 the wall's first course
    { x: 2, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.soil' } }, //  the earth roof over a tunnel
    { x: 3, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.track' } }, // a track bed
    { x: 3, y: 0, z: 1, fill: 'solid', finish: { top: 'floor.track' } }, // the coping above it
    { x: 4, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.track' } }, // a bed at the foot of its column
    // A 吊顶 hangs in the room below it and its top is the slab above: the top
    // face is exposed *and* walkable, which is exactly why it needs the tag rule.
    { x: 5, y: 0, z: 0, fill: 'solid', tags: ['suspended-ceiling'], finish: { top: 'ceil.baffle', bottom: 'ceil.baffle' } },
  ]
  return toState({ name: 't', seed: 11, cells, modules: [], lines: [] })
}

test('the 分区 brush paints floor and nothing else', () => {
  const state = floorsAndNonFloors()
  // The brush's own set, the one the viewport hands the tool (`zoneFloorKeys`
  // over `withGround`, which here is the document and the empty street window).
  const keys = zoneFloorKeys(state.cells)
  assert.ok(keys.has('0,0,0'), 'the concourse floor takes a zone')
  assert.equal(keys.has('1,0,0'), false, 'the cell a wall stands in has no exposed top to paint')
  assert.ok(keys.has('1,0,1'), 'while a wall course the crowd can walk on top of is floor')
  assert.equal(keys.has('2,0,0'), false, 'the earth roof over a tunnel is solid and not walkable')
  assert.equal(keys.has('3,0,0'), false, 'the bed under the coping is buried')
  assert.equal(keys.has('3,0,1'), false, 'and the coping is not the foot of its column')
  assert.ok(keys.has('4,0,0'), 'a track bed at the foot of its column is floor')
  assert.equal(keys.has('5,0,0'), false, 'a 吊顶 tile is ceiling, never floor — however exposed its top')

  // The point query the 信息 card asks answers the same thing, cell by cell.
  for (const [x, y, z, want] of [
    [0, 0, 0, true],
    [1, 0, 0, false],
    [1, 0, 1, true],
    [2, 0, 0, false],
    [3, 0, 0, false],
    [3, 0, 1, false],
    [4, 0, 0, true],
    [5, 0, 0, false],
  ]) {
    assert.equal(zoneFloorAt(state.cells, state.modules, x, y, z), want, `${x},${y},${z}`)
  }

  // A rectangle over all of them writes the floor alone: the tiles that are not
  // floor are dropped rather than carrying a zone nothing could draw. The tiles
  // that keep no label keep the **reading** they had too — 无分区, because nobody
  // has said what they are (`zoneOf`).
  const all = state.cells.map((c) => [c.x, c.y, c.z])
  const painted = paintZoneCells(state, all, 'paid')
  assert.equal(zoneAt(painted.cells, 0, 0, 0), 'paid')
  assert.equal(zoneAt(painted.cells, 1, 0, 0), 'none', 'a zone reached the cell under the wall')
  assert.equal(zoneAt(painted.cells, 2, 0, 0), 'none', 'and one reached the earth roof')
  assert.equal(zoneAt(painted.cells, 3, 0, 0), 'none', 'and one reached the buried bed')
  assert.equal(zoneAt(painted.cells, 3, 0, 1), 'none', 'and one reached the coping')
  assert.equal(zoneAt(painted.cells, 4, 0, 0), 'paid', 'the bed at the foot of its column takes the zone')
  assert.equal(zoneAt(painted.cells, 5, 0, 0), 'none', 'and none reached the 吊顶 over the room')
  assert.equal(painted.cells.length, state.cells.length, 'a zone never adds a block')
})

test('a bucket flood and a fixed cell set stop at a cell that is not floor', () => {
  // A wall column divides a two-cell room: the floor cell it stands in is buried,
  // so the flood stops there — the crowd walks round that cell, and the zone
  // follows the walkable floor rather than the plan.
  const state = floorsAndNonFloors()
  const flooded = paintZone(state, 0, 0, 0, 'platform')
  assert.equal(zoneAt(flooded.cells, 0, 0, 0), 'platform')
  assert.equal(zoneAt(flooded.cells, 1, 0, 0), 'none', 'the flood crossed the wall column')
  assert.equal(zoneAt(flooded.cells, 2, 0, 0), 'none', 'and reached the far side through it')
  // A single-cell set on a cell that is not floor is no edit at all.
  assert.equal(paintZone(state, 1, 0, 0, 'paid', false), state)
  assert.equal(paintZone(state, 2, 0, 0, 'paid', false), state)
})

test('the 分区 map tints exactly the floor the 分区 brush accepts', () => {
  // The rule is one function (`isFloorCell`, `build/model/Zones.ts`), read by the
  // brush, its bucket and the overlay. This pins the agreement rather than the
  // rule twice: every cell the map draws can be painted, and every cell the brush
  // accepts is drawn — so a change to one of them that forgot the other fails here.
  const state = floorsAndNonFloors()
  const keys = zoneFloorKeys(state.cells)
  const drawn = zoneMapFloors(state.cells)
  const drawnKeys = new Set(drawn.map((c) => `${c.x},${c.y},${c.z}`))
  for (const c of drawn) {
    assert.ok(keys.has(`${c.x},${c.y},${c.z}`), `${c.x},${c.y},${c.z} is drawn but not paintable`)
  }
  for (const k of keys) assert.ok(drawnKeys.has(k), `${k} is paintable but never drawn`)
})

test('floor under a partial wall remains zoneable and appears on the zone map', () => {
  for (const tag of ['half-wall:n','half-wall:e','half-wall:s','half-wall:w','half-corner:n','half-corner:e','half-corner:s','half-corner:w','tri-lower:n']) {
    const cells = [
      { x:0,y:0,z:-5,fill:'solid' }, { x:1,y:0,z:-5,fill:'solid' },
      { x:1,y:0,z:-4,fill:'solid',tags:[tag] },
    ]
    const state = toState({ name:'partial',seed:1,cells,modules:[],lines:[] })
    assert.equal(zoneFloorAt(state.cells, state.modules, 1,0,-5), true, tag)
    assert.ok(zoneFloorKeys(state.cells).has('1,0,-5'), tag)
    assert.ok(zoneMapFloors(state.cells).some(c => c.x === 1 && c.y === 0 && c.z === -5), tag)
    const painted = paintZoneCells(state, [[1,0,-5]], 'paid')
    assert.equal(zoneAt(painted.cells, 1,0,-5), 'paid', tag)
    const bucket = paintZone(state, 0,0,-5, 'paid')
    assert.equal(zoneAt(bucket.cells, 1,0,-5), 'paid', `${tag}: bucket`)
  }
  for (const tags of [undefined, ['tri-upper:n'], ['suspended-ceiling']]) {
    const cells = [{x:0,y:0,z:-5,fill:'solid'}, {x:0,y:0,z:-4,fill:'solid',tags}]
    assert.equal(zoneFloorAt(cells, [], 0,0,-5), false, String(tags))
  }
  const streetWall = [{x:0,y:0,z:1,fill:'solid',tags:['half-wall:n']}]
  assert.equal(zoneFloorAt(streetWall, [], 0,0,0), true, 'implicit street beneath a thin wall')
  const streetFull = [{x:0,y:0,z:1,fill:'solid'}]
  assert.equal(zoneFloorAt(streetFull, [], 0,0,0), false, 'implicit street below a full block is covered')
})

test('stacked and floating thin walls never create floor zones in midair', () => {
  for (const tag of ['half-wall:n','half-wall:e','half-wall:s','half-wall:w','half-corner:n','half-corner:e','half-corner:s','half-corner:w']) {
    const cells = [{x:0,y:0,z:-8,fill:'solid'}, ...[-7,-6,-5].map(z => ({x:0,y:0,z,fill:'solid',tags:['wall',tag]})),
      {x:2,y:0,z:-6,fill:'solid',tags:['wall',tag]}]
    const state = toState({ name:'wall',seed:1,cells,modules:[],lines:[] })
    const keys = zoneFloorKeys(state.cells)
    const map = zoneMapFloors(state.cells)
    assert.equal(keys.has('0,0,-8'), true, `${tag}: real floor under wall`)
    assert.ok(map.some(c => c.x === 0 && c.z === -8), `${tag}: real floor appears`)
    for (const [x,z] of [[0,-7],[0,-6],[0,-5],[2,-6]]) {
      assert.equal(zoneFloorAt(state.cells, [], x,0,z), false, `${tag}: ${x},${z} is not floor`)
      assert.equal(keys.has(`${x},0,${z}`), false)
      assert.ok(!map.some(c => c.x === x && c.z === z))
      assert.equal(paintZoneCells(state, [[x,0,z]], 'paid'), state)
    }
    assert.equal(zoneAt(paintZoneCells(state, [[0,0,-8]], 'paid').cells, 0,0,-8), 'paid')
  }
})

test('a ceiling plate carries no zone: not painted, not tinted, not labelled', () => {
  // A room with a real floor and a ceiling across it — one hanging 吊顶 tile set and
  // one plate a ramp carve left over its shaft (`opening-ceiling`). Both are
  // ceilings the player can see, and both were still being painted.
  const cells = []
  for (let x = 0; x <= 2; x++) {
    for (let y = 0; y <= 1; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  }
  for (let x = 0; x <= 2; x++) {
    for (let y = 0; y <= 1; y++) {
      cells.push({
        x, y, z: 4, fill: 'solid',
        tags: [x === 0 ? 'suspended-ceiling' : 'opening-ceiling'],
        finish: { top: 'ceil.baffle', bottom: 'ceil.baffle' },
      })
    }
  }
  const state = toState({ name: 't', seed: 7, cells, modules: [], lines: [] })

  // The brush: a hovered or pressed ceiling plate is not floor, so a paint or an
  // erase over the whole room writes the floor cells and drops the ceiling row.
  const keys = zoneFloorKeys(state.cells)
  for (let x = 0; x <= 2; x++) {
    for (const y of [0, 1]) {
      assert.equal(keys.has(`${x},${y},4`), false, `the ceiling plate at ${x},${y},4 took a zone`)
      assert.equal(zoneFloorAt(state.cells, state.modules, x, y, 4), false)
      assert.ok(keys.has(`${x},${y},0`), `the floor at ${x},${y},0 is still paint`)
    }
  }
  const rect = []
  for (let x = 0; x <= 2; x++) for (const y of [0, 1]) rect.push([x, y, 4])
  const painted = paintZoneCells(state, rect, 'unpaid')
  assert.equal(painted.cells.find((c) => c.z === 4 && c.x === 1).zone, undefined, 'a paint wrote a zone onto a ceiling')
  // …and none is ever drawn: no tint, no area name.
  const floors = zoneMapFloors(state.cells)
  assert.deepEqual(floors.map((c) => `${c.x},${c.y},${c.z}`).sort(), [
    '0,0,0', '0,1,0', '1,0,0', '1,1,0', '2,0,0', '2,1,0',
  ])
  const labels = zoneRegionLabels(floors, [])
  assert.equal(labels.length, 1, 'the ceiling row never earns a 无分区 label of its own')
  assert.equal(labels[0].z, 1.06, 'the one label sits on the room floor')
})

test('a stored label on a ceiling plate is dropped by the load path', () => {
  // The shape a save written before the rule arrives in — and the shape both
  // shipped demos were in: a zone on the plate over a ramp shaft, which no overlay
  // would draw and which the 无分区 brush could not reach, because it is not floor.
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid', zone: 'paid' },
    { x: 1, y: 0, z: 0, fill: 'solid', zone: 'platform' },
    { x: 0, y: 0, z: 4, fill: 'solid', tags: ['suspended-ceiling'], zone: 'unpaid', finish: { top: 'ceil.baffle' } },
    { x: 1, y: 0, z: 4, fill: 'solid', tags: ['opening-ceiling'], room: 'store', finish: { top: 'ceil.metal' } },
    // A ceiling plate with no label at all is left exactly as it is.
    { x: 2, y: 0, z: 4, fill: 'solid', tags: ['opening-ceiling'], finish: { top: 'ceil.metal' } },
  ]
  const state = toState({ name: 't', seed: 9, cells, modules: [], lines: [] })
  const at = (z, x) => state.cells.find((c) => c.x === x && c.z === z)
  assert.equal(at(0, 0).zone, 'paid', 'floor keeps its label')
  assert.equal(at(0, 1).zone, 'platform', 'and so does the next floor tile')
  assert.equal('zone' in at(4, 0), false, 'the 吊顶 kept a label nothing can draw')
  assert.equal('room' in at(4, 1), false, 'the shaft plate kept a room label')
  assert.equal(at(4, 2).zone, undefined, 'an unlabelled plate is untouched')
  assert.equal(at(4, 2).finish.top, 'ceil.metal', 'and keeps its finish')
  // The clean-up is not an edit: a clean document comes back as the same array.
  const clean = cells.map((c) => ({ ...c }))
  delete clean[2].zone
  delete clean[3].room
  const loaded = toState({ name: 't', seed: 9, cells: clean, modules: [], lines: [] })
  assert.deepEqual(loaded.cells, clean)
})

/* ------------------------------------ the ground storey is 站外 by default (§4.5) */

test('the 无分区 brush takes a label off, and the cell reads 无分区 again', () => {
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid', zone: 'paid' }, //                                 a zoned pavement tile
    { x: 1, y: 0, z: 0, fill: 'solid', zone: 'paid', finish: { top: 'floor.tile' } }, //  …one with a finish of its own
    { x: 2, y: 0, z: 0, fill: 'solid' }, //                                               unzoned already
    { x: 3, y: 0, z: -4, fill: 'solid', zone: 'paid' }, //                                a zoned concourse tile
  ]
  const state = toState({ name: 't', seed: 3, cells, modules: [], lines: [] })
  const cleared = eraseZoneCells(state, [
    [0, 0, 0],
    [1, 0, 0],
    [2, 0, 0],
    [3, 0, -4],
  ])
  // The pavement tile carried nothing but the label: it *is* the street, which the
  // document stores inverted, so the record goes with the label — and the plane
  // speaks for that coordinate again, which reads **站外**: the world outside the
  // station is a zone, and the ground plane *is* it (`sim/ground.ts`).
  assert.deepEqual(
    cleared.cells.map((c) => `${c.x},${c.y},${c.z}`),
    ['1,0,0', '2,0,0', '3,0,-4'],
    'a record that held nothing but a zone is the plane, and goes',
  )
  assert.equal(zoneAt(cleared.cells, 0, 0, 0), 'outside', 'the plane speaks for the dropped coordinate')
  assert.equal(cleared.cells.find((c) => c.x === 1).zone, undefined, 'the finished tile loses only the label')
  assert.equal(cleared.cells.find((c) => c.x === 1).finish.top, 'floor.tile', 'and keeps its finish')
  // A tile that keeps its record reads **无分区** with no label — which is the state
  // the whole zone model hangs off (`zoneOf`), at grade and below it alike.
  assert.equal(zoneAt(cleared.cells, 1, 0, 0), 'none', 'with the label gone it reads 无分区')
  assert.equal(zoneAt(cleared.cells, 2, 0, 0), 'none', 'and so does one that never had a label')
  assert.equal(zoneAt(cleared.cells, 3, 0, -4), 'none', 'and the concourse tile below grade')
  assert.equal(zoneAt(state.cells, 0, 0, 0), 'paid', 'the 无分区 brush mutated the state it was given')
  // Nothing to clear is not an edit, and neither is an empty rectangle.
  assert.equal(eraseZoneCells(state, [[2, 0, 0]]), state)
  assert.equal(eraseZoneCells(state, []), state)
})

/* ------------------------------------------ 无分区 is what an unpainted cell reads */

test('an unlabelled cell reads 无分区, on every storey', () => {
  // Nobody has said what an unpainted cell is, so the game does not guess a fare
  // side: it reads 无分区 — one rule, no records, and the same answer at grade as
  // it is underground.
  assert.equal(zoneOf({ z: 0 }), 'none')
  assert.equal(zoneOf({ z: 1 }), 'none')
  assert.equal(zoneOf({ z: 4 }), 'none')
  assert.equal(zoneOf({ z: -4 }), 'none')
  assert.equal(zoneOf({ z: -8 }), 'none')
  assert.equal(zoneOf({ z: -8, zone: 'platform' }), 'platform', 'a label always wins')
  assert.equal(zoneIndexOf({ z: 0 }), ZONE_INDEX.none)
  assert.equal(zoneIndexOf({ z: -8, zone: 'paid' }), ZONE_INDEX.paid)

  // The build tools and the overlay read the same rule, so two storeys of
  // unpainted floor tint and label as 无分区 without a single label in the
  // document — and the labels say so on their own storey.
  const cells = []
  for (let x = 0; x < 8; x++) cells.push({ x, y: 0, z: 0, fill: 'solid' })
  for (let x = 0; x < 8; x++) cells.push({ x, y: 0, z: -4, fill: 'solid' })
  const state = toState({ name: 't', seed: 5, cells, modules: [], lines: [] })
  assert.equal(zoneAt(state.cells, 3, 0, 0), 'none')
  assert.equal(zoneAt(state.cells, 3, 0, -4), 'none')
  // A coordinate the document speaks for nowhere is the **street** at the ground
  // plane (which `withGround` labels 站外), and 无分区 anywhere else.
  assert.equal(zoneAt(state.cells, 99, 99, 0), 'outside', 'the plane is 站外')
  assert.equal(zoneAt(state.cells, 99, 99, -8), 'none', 'and there is nothing to zone below it')
  const labels = zoneRegionLabels(zoneMapFloorsAt(state.cells, 0))
  assert.equal(labels.length, 1)
  assert.equal(labels[0].zone, ZONE_INDEX.none, 'unpainted floor is one 无分区 area')
  assert.equal(zoneRegionLabels(zoneMapFloorsAt(state.cells, -4))[0].zone, ZONE_INDEX.none)

  // The sim's graph reads it too — this is the zone a walker on unpainted floor is
  // on, at either storey.
  const g = buildGraph({ name: 't', seed: 5, cells, modules: [], lines: [] })
  assert.equal(ZONES[g.nodeZone[g.nodeIndex.get('3,0,0')]], 'none')
  assert.equal(ZONES[g.nodeZone[g.nodeIndex.get('3,0,-4')]], 'none')

  // 无分区 is a **reading, not a record**: the model refuses to write it, and a
  // label the cell already reads is not an edit either way.
  assert.equal(paintZone(state, 3, 0, 0, 'none', false), state, '无分区 cannot be painted on')
  assert.equal(paintZoneCells(state, [[3, 0, 0]], 'none'), state)
  assert.notEqual(paintZone(state, 3, 0, 0, 'unpaid', false), state, 'while 非付费区 is a real label')
})

test('an unpainted station has one fare side from the pavement down', () => {
  // What 无分区 being on the unpaid side is *for*: a station nobody has zoned has
  // no barrier of its own, even with §4.5's fare line enforced — which is the
  // unfinished paint `ZONE_LINES_BLOCK` is still off for (`sim/constants.ts`). A
  // `paid` patch is a crossing, as it should be.
  assert.equal(crossingDir('none', 'none'), 0)
  assert.equal(crossingDir('none', 'unpaid'), 0, '无分区↔非付费区 is not a crossing')
  assert.equal(crossingDir('none', 'outside'), 0, 'nor 无分区↔站外')
  assert.equal(crossingDir('none', 'paid'), 1, 'but a paid patch still needs a gate')
  assert.equal(crossingDir('paid', 'none'), -1)

  // And the graph agrees: two unpainted cells stay connected with the barrier on,
  // which is the whole of "an unfinished station does not wall itself off".
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 1, y: 0, z: 0, fill: 'solid' },
  ]
  const g = buildGraph({ name: 't', seed: 5, cells, modules: [], lines: [] }, true)
  const a = g.nodeIndex.get('0,0,0')
  const b = g.nodeIndex.get('1,0,0')
  let edge = false
  for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) if (g.adjTo[e] === b) edge = true
  assert.ok(edge, 'two unpainted cells are one zone: no fare line between them')
})



test('filling under a carved ceiling restores its floor classification', async () => {
  const { addCells, addWalls } = await import('../src/build/model.ts')
  const plate = { x: 153, y: -104, z: -5, fill: 'solid', tags: ['opening-ceiling'], finish: { top: 'floor.concrete' } }
  const other = { x: 154, y: -104, z: -5, fill: 'solid', tags: ['opening-ceiling'] }
  const state = toState({ name: 'test', seed: 1, cells: [plate, other], modules: [], lines: [] })
  const block = addCells(state.cells, [[153, -104, -6]], [])
  assert.equal(block.changed, 1)
  assert.equal(zoneFloorAt(block.cells, [], 153, -104, -5), true)
  assert.ok(block.cells.find(c => c.x === 154).tags.includes('opening-ceiling'))
  assert.ok(state.cells[0].tags.includes('opening-ceiling'), 'the prior document remains unchanged')
  const wall = addWalls(state, [[153, -104, -6]], null, 1)
  assert.equal(wall.changed, 1)
  assert.equal(zoneFloorAt(wall.state.cells, [], 153, -104, -5), true)
})

test('upper-storey floor slabs tagged opening-ceiling remain zoneable while overhead plates stay excluded', () => {
  const cells = [
    // Upper-storey floor at z=-10 tagged opening-ceiling by a ramp carving z=-15 below.
    { x: 53, y: 20, z: -10, fill: 'solid', tags: ['opening-ceiling'], finish: { top: 'floor.concrete', bottom: 'ceil.baffle' } },
    // True overhead opening-ceiling plate at z=-11 (c.z - storeyBand(-11) === 4 >= 3).
    { x: 53, y: 21, z: -11, fill: 'solid', tags: ['opening-ceiling'], finish: { top: 'floor.concrete', bottom: 'ceil.baffle' } },
    // Explicit suspended ceiling at z=-10 stays non-floor at any height.
    { x: 54, y: 20, z: -10, fill: 'solid', tags: ['suspended-ceiling'], finish: { top: 'ceil.baffle', bottom: 'ceil.baffle' } },
  ]
  const state = toState({ name: 'zoo-opening-ceiling', seed: 1, cells, modules: [], lines: [] })
  assert.equal(zoneFloorAt(state.cells, state.modules, 53, 20, -10), true)
  assert.equal(zoneFloorAt(state.cells, state.modules, 53, 21, -11), false)
  assert.equal(zoneFloorAt(state.cells, state.modules, 54, 20, -10), false)

  const keys = zoneFloorKeys(state.cells)
  assert.equal(keys.has('53,20,-10'), true)
  assert.equal(keys.has('53,21,-11'), false)
  assert.equal(keys.has('54,20,-10'), false)

  const map = zoneMapFloorsAt(state.cells, -10)
  assert.deepEqual(map.map((c) => `${c.x},${c.y},${c.z}`), ['53,20,-10'])

  const painted = paintZoneCells(state, [[53, 20, -10], [53, 21, -11], [54, 20, -10]], 'unpaid')
  assert.equal(zoneAt(painted.cells, 53, 20, -10), 'unpaid')
  assert.equal(zoneAt(painted.cells, 53, 21, -11), 'none')
  assert.equal(zoneAt(painted.cells, 54, 20, -10), 'none')
  // Reloading preserves the zone on the upper-storey floor slab.
  const reloaded = toState(toData(painted))
  assert.equal(zoneAt(reloaded.cells, 53, 20, -10), 'unpaid')
})

test('sloped tri-upper wedges are not zonable floors while flat-top tri-lower wedges remain zonable', () => {
  const cells = [
    // Diagonal strut: tri-lower underneath tri-upper (covered by tri-upper's flat base).
    { x: 67, y: 34, z: -10, fill: 'solid', tags: ['wall', 'tri-lower:e'] },
    { x: 67, y: 34, z: -9, fill: 'solid', tags: ['wall', 'tri-upper:w'] },
    { x: 66, y: 34, z: -9, fill: 'solid', tags: ['wall', 'tri-lower:e'] },
    { x: 66, y: 34, z: -8, fill: 'solid', tags: ['wall', 'tri-upper:w'] },
    // A real floor below a lower wedge remains zonable.
    { x: 66, y: 34, z: -10, fill: 'solid' },
    // Exposed tri-lower wedge (e.g. (57,16,0) chamfered slab): its top face is flat and zonable.
    { x: 57, y: 16, z: 0, fill: 'solid', tags: ['wall', 'tri-lower:w'] },
  ]
  const state = toState({ name: 'triangles', seed: 1, cells, modules: [], lines: [] })
  const keys = zoneFloorKeys(state.cells)
  const mapKeys = new Set(zoneMapFloorsAt(state.cells, -10).map((c) => `${c.x},${c.y},${c.z}`))
  for (const [x, y, z] of [[67, 34, -10], [67, 34, -9], [66, 34, -9], [66, 34, -8]]) {
    assert.equal(zoneFloorAt(state.cells, state.modules, x, y, z), false, `${x},${y},${z} wedge is not floor`)
    assert.equal(keys.has(`${x},${y},${z}`), false)
    assert.equal(mapKeys.has(`${x},${y},${z}`), false)
    assert.equal(paintZoneCells(state, [[x, y, z]], 'paid'), state)
  }
  assert.equal(zoneFloorAt(state.cells, state.modules, 66, 34, -10), true)
  assert.equal(keys.has('66,34,-10'), true)
  assert.equal(mapKeys.has('66,34,-10'), true)
  // Flat-top tri-lower at (57, 16, 0) is zonable and appears on the ground zone map.
  assert.equal(zoneFloorAt(state.cells, state.modules, 57, 16, 0), true)
  assert.equal(keys.has('57,16,0'), true)
  assert.equal(zoneMapFloorsAt(state.cells, 0).some((c) => c.x === 57 && c.y === 16 && c.z === 0), true)
  assert.equal(zoneAt(paintZoneCells(state, [[57, 16, 0]], 'outside').cells, 57, 16, 0), 'outside')
})

test('zone surface lift clears raised paving, flat paving, lawns, and roads at ground level', () => {
  const modules = [
    { id: 'sw-raised', type: 'sidewalk', x: 0, y: 0, z: 0, rot: 0, cfg: {} },
    { id: 'sw-flat', type: 'sidewalk', x: 1, y: 0, z: 0, rot: 0, cfg: { flat: true } },
    { id: 'lawn-1', type: 'lawn', x: 2, y: 0, z: 0, rot: 0, cfg: {} },
    { id: 'road-1', type: 'road', x: 4, y: 0, z: 0, w: 4, d: 2, rot: 0, cfg: { direction: 'two-way' } },
  ]
  assert.equal(zoneSurfaceLift(modules, 0, 0, 0), OUTDOOR_SURFACE_HEIGHT)
  assert.equal(zoneSurfaceLift(modules, 1, 0, 0), OUTDOOR_SURFACE_FLAT_HEIGHT)
  assert.equal(zoneSurfaceLift(modules, 2, 0, 0), OUTDOOR_SURFACE_HEIGHT)
  assert.equal(zoneSurfaceLift(modules, 5, 1, 0), ROAD_ZONE_OVERLAY_LIFT)
  assert.equal(zoneSurfaceLift(modules, 9, 9, 0), 0)
  assert.equal(zoneSurfaceLift(modules, 0, 0, -5), 0)

  // Zone region labels over raised sidewalks lift above the 0.10 m paving.
  const cells = []
  const sidewalks = []
  for (let x = 0; x < 3; x++) {
    for (let y = 0; y < 2; y++) {
      cells.push({ x, y, z: 0, fill: 'solid', zone: 'outside' })
      sidewalks.push({ id: `sw-${x}-${y}`, type: 'sidewalk', x, y, z: 0, rot: 0, cfg: {} })
    }
  }
  const labels = zoneRegionLabels(zoneMapFloorsAt(cells, 0, sidewalks), sidewalks)
  assert.equal(labels.length, 1)
  assert.equal(labels[0].z, 1.06 + OUTDOOR_SURFACE_HEIGHT)
})

test('basement ceiling paint and wall courses at z = 0 do not leak onto the 0 m zone map', () => {
  const cells = [
    // B1 ceiling painted with `painted-ground` tag (modern save).
    { x: 0, y: 0, z: 0, fill: 'solid', zone: 'outside', tags: ['painted-ground'], finish: { bottom: 'ceil.baffle' } },
    // Legacy B1 ceiling paint without `painted-ground` tag.
    { x: 1, y: 0, z: 0, fill: 'solid', zone: 'outside', finish: { bottom: 'ceil.baffle', top: 'floor.concrete' } },
    // Full-block B1 wall course reaching z = 0 with no surface zone.
    { x: 2, y: 0, z: 0, fill: 'solid', tags: ['wall'], finish: { top: 'floor.concrete' } },
    { x: 3, y: 0, z: 0, fill: 'solid', tags: ['auto-wall'] },
    // Explicitly zoned surface cell over B1 ceiling must still appear.
    { x: 4, y: 0, z: 0, fill: 'solid', zone: 'paid', tags: ['painted-ground'], finish: { bottom: 'ceil.baffle' } },
    // Explicitly room-tinted surface cell over B1 ceiling must still appear.
    { x: 5, y: 0, z: 0, fill: 'solid', zone: 'outside', room: 'store', tags: ['painted-ground'], finish: { bottom: 'ceil.baffle' } },
  ]
  const state = toState({ name: 'b1-leak', seed: 1, cells, modules: [], lines: [] })

  // All of these remain valid grade floors for the zone brush.
  for (let x = 0; x <= 5; x++) assert.equal(zoneFloorAt(state.cells, state.modules, x, 0, 0), true)

  // Only the explicitly zoned/room-tinted grade cells appear on the 0 m zone map.
  assert.deepEqual(
    zoneMapFloorsAt(state.cells, 0, state.modules).map((c) => `${c.x},${c.y},${c.z}`),
    ['4,0,0', '5,0,0'],
  )

  // Painting a non-street zone onto a B1-ceiling cell makes it appear; erasing hides it again.
  const zoned = paintZoneCells(state, [[0, 0, 0]], 'unpaid')
  assert.deepEqual(
    zoneMapFloorsAt(zoned.cells, 0, zoned.modules).map((c) => `${c.x},${c.y},${c.z}`).sort(),
    ['0,0,0', '4,0,0', '5,0,0'],
  )
  const erased = eraseZoneCells(zoned, [[0, 0, 0]])
  assert.deepEqual(
    zoneMapFloorsAt(erased.cells, 0, erased.modules).map((c) => `${c.x},${c.y},${c.z}`),
    ['4,0,0', '5,0,0'],
  )
})

test('basement wall tops at z = -1 under untouched virtual street are excluded from the B1 zone map', () => {
  const cells = [
    // B1 floor at z = -5.
    { x: 0, y: 0, z: -5, fill: 'solid', zone: 'unpaid' },
    // B1 wall top at z = -1 buried under untouched virtual street at z = 0.
    { x: 1, y: 0, z: -1, fill: 'solid', tags: ['wall'] },
    // B1 wall top at z = -1 under an explicit dug hole at z = 0 (exposed).
    { x: 2, y: 0, z: -1, fill: 'solid', tags: ['wall'] },
    { x: 2, y: 0, z: 0, fill: 'void' },
  ]
  const state = toState({ name: 'b1-wall-top', seed: 1, cells, modules: [], lines: [] })
  assert.equal(zoneFloorAt(state.cells, state.modules, 1, 0, -1), false)
  assert.equal(zoneFloorAt(state.cells, state.modules, 2, 0, -1), true)
  assert.deepEqual(
    zoneMapFloorsAt(state.cells, -5, state.modules).map((c) => `${c.x},${c.y},${c.z}`),
    ['0,0,-5', '2,0,-1'],
  )
})
