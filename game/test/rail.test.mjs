import { TRAIN_ORIGIN_Z } from '../src/sim/stock.ts'
// Rail placement and auto-derived platform screen doors (GAME-SPEC §5.4, §5.9).
// Placing a rail digs its bed (the cells become void, so the mesher exposes the
// platform edge as a half-metre drop) and generates one platform-edge per
// contiguous run of platform floor beside the bed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultLine, derivePlatformEdges, dropDerivedEdges, isPlatformCell, makeBridge, placeRail, placeTrack, placeTunnel, railModuleAt, railModuleAtPlatform, regenerateRailEdges, removeLineAndTracks, resizeTrack, setLinePower, setPlatformDirection, stripTunnelShell, TUNNEL_SHELL, trackBlockReason, trackClearanceBlocked, trackFloorMissing, trackPieceForLine } from '../src/build/rail.ts'
import { nextRailDirection, trackCellAt, trackCells, trackOriginForCentre } from '../src/sim/track.ts'
import { blockReason, cutCourseReason, isTrackCell, moduleEnvelope, placementOnTrack, trackBedKeys, trackAt } from '../src/sim/placement.ts'
import { blockIndex } from '../src/sim/blockIndex.ts'
import { addFloor, addSuspendedCeiling, removeModule, toState, toData } from '../src/build/model.ts'
import { World } from '../src/sim/world.ts'
import { parse, serialize } from '../src/persistence/save.ts'

function station(cells) {
  return { name: '测试', seed: 1, cells, modules: [], lines: [defaultLine('1', 'up', 'third-rail')] }
}

function floorRow(x0, x1, y, finish = 'floor.granite', z = 0) {
  const out = []
  for (let x = x0; x <= x1; x++) out.push({ x, y, z, fill: 'solid', finish: { top: finish } })
  return out
}

test('platform direction cycles through terminal and survives saving with existing screen sections', () => {
  assert.deepEqual(['up', 'down', 'terminal'].map(nextRailDirection), ['down', 'terminal', 'up'])
  const state = toState(station([...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]))
  const placed = placeTrack(state, { lineId: '1', dir: 'down', power: 'third-rail', rot: 0, x: 0, y: 1, z: 0, w: 6, d: 1 })
  const track = placed.modules.find(m => m.type === 'track')
  const edge = placed.modules.find(m => m.type === 'platform-edge')
  const terminal = setPlatformDirection(placed, track.id, 'terminal')
  assert.deepEqual(terminal.modules.find(m => m.id === edge.id), { ...edge, cfg: { ...edge.cfg, dir: 'terminal' } })
  assert.equal(placed.modules.find(m => m.id === track.id).cfg.dir, 'down')
  assert.equal(terminal.lines[0].direction, 'up')
  const loaded = parse(serialize(terminal))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, terminal.modules)
})

test('placing a rail digs the bed, lays the track and derives the screen doors', () => {
  const cells = [...floorRow(0, 5, 0, 'floor.granite', -5), ...floorRow(0, 5, 1, 'floor.granite', -5)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: -5 }, { lineId: '1', dir: 'up', power: 'third-rail' })

  // The bed course is gone; the platform block stays.
  assert.equal(s1.cells.some((c) => c.y === 1 && c.z === -5), false, 'the bed is dug')
  assert.equal(s1.cells.some((c) => c.y === 0), true, 'the platform floor stays')

  const track = s1.modules.find((m) => m.type === 'track')
  assert.ok(track, 'a track module is placed')
  assert.equal(track.w, 6)
  assert.equal(track.d, 1)
  assert.equal(track.cfg.line, '1')

  const edges = s1.modules.filter((m) => m.type === 'platform-edge')
  assert.equal(edges.length, 1, 'one edge on the platform side')
  assert.equal(edges[0].y, 0, 'the edge sits on the platform row')
  assert.equal(edges[0].w, 6)
  // The platform is south of the bed, so the track lies on the edge's +y: the
  // screen's "right" side. The header must face the platform, never the rail.
  assert.equal(edges[0].cfg.side, 'right', 'the derived screen faces the platform')
  assert.equal(edges[0].cfg.from, track.id, 'the edge remembers its rail')
})

test('a new platform rejects missing and unknown line ids without digging its footprint', () => {
  const before = toState(station([]))
  const platform = { lineId: 'missing', dir: 'terminal', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 40, d: 3 }
  assert.equal(placeTrack(before, platform), before)
  const empty = { ...before, lines: [] }
  assert.equal(placeTrack(empty, { ...platform, lineId: '1' }), empty)
})

test('platform edge derivation keeps the first floor record and any solid overhead', () => {
  const track = { id: 'rail', type: 'track', x: 0, y: 1, z: -5, w: 4, d: 1, cfg: { line: '1', power: 'third-rail' } }
  const cells = [
    { x: 0, y: 0, z: -5, fill: 'void' }, ...floorRow(0, 3, 0, 'floor.granite', -5),
    { x: 2, y: 0, z: -4, fill: 'void' }, { x: 2, y: 0, z: -4, fill: 'solid' },
  ]
  const edges = derivePlatformEdges(station(cells), track)
  assert.deepEqual(edges.map(edge => [edge.x, edge.w]), [[1, 1], [3, 1]])
})

test('an island platform beside both sides yields two edges', () => {
  const cells = [...floorRow(0, 4, 0), ...floorRow(0, 4, 1), ...floorRow(0, 4, 2)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 4, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const edges = s1.modules.filter((m) => m.type === 'platform-edge')
  assert.equal(edges.length, 2)
  assert.deepEqual(edges.map((e) => e.y).sort(), [0, 2])
  // The row at y = 0 is south of the bed (track on its +y → "right"); the row at
  // y = 2 is north (track on its −y → "left").
  const byY = edges.slice().sort((a, b) => a.y - b.y)
  assert.deepEqual(byY.map((e) => e.cfg.side), ['right', 'left'])
})

test('a wall above a platform cell splits the derived edge', () => {
  const cells = [...floorRow(0, 5, 0, 'floor.granite', -5), ...floorRow(0, 5, 1, 'floor.granite', -5), { x: 2, y: 0, z: -4, fill: 'solid' }]
  assert.equal(isPlatformCell(cells, 2, 0, -5), false, 'a cell with a wall above is not platform floor')
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: -5 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const edges = s1.modules.filter((m) => m.type === 'platform-edge')
  assert.deepEqual(edges.map((e) => [e.x, e.w]), [[0, 2], [3, 3]], 'split either side of the wall')
})

test('regeneration is idempotent and follows the current platform floor', () => {
  const cells = [...floorRow(0, 5, 0, 'floor.granite', -5), ...floorRow(0, 5, 1, 'floor.granite', -5)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: -5 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const track = s1.modules.find((m) => m.type === 'track')
  const once = regenerateRailEdges(s1, track.id)
  const twice = regenerateRailEdges(once, track.id)
  assert.equal(twice.modules.filter((m) => m.type === 'platform-edge').length, 1, 'no duplicate edges')

  // Withdraw the platform: the derived edge goes away.
  const bare = { ...s1, cells: s1.cells.filter((c) => c.y !== 0) }
  const regen = regenerateRailEdges(bare, track.id)
  assert.equal(regen.modules.filter((m) => m.type === 'platform-edge').length, 0)
})

test('the dug bed blocks equipment and reads as track by either rule', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const track = s1.modules.find((m) => m.type === 'track')

  assert.ok(trackAt(s1.modules, 3, 1, 0), 'trackAt finds the bed')
  assert.ok(railModuleAt(s1, 0, 1, 0), 'the inspector finds the rail')
  assert.ok(trackBedKeys(s1.cells, s1.modules).has('3,1,0'), 'the bed is a track key')

  const env = moduleEnvelope(track)
  assert.equal(env.z0, -1)
  assert.equal(env.z1, 1, 'the trench fills the block, so equipment cannot sit in it')
  assert.equal(placementOnTrack(s1.cells, { id: 'g', type: 'gate', x: 2, y: 1, z: 0, cfg: { dir: 'both' } }, s1.modules), true, 'equipment is refused in the bed')

  const removed = dropDerivedEdges(s1, track.id)
  assert.equal(removed.modules.filter((m) => m.type === 'platform-edge').length, 0)
})

test('a second rail may not overlap the first bed', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1), ...floorRow(0, 5, 2)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const again = placeRail(s1, { x0: 3, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  assert.equal(again, s1, 'an overlapping rail is refused unchanged')
})

test('a rail with no platform still gets a running train', () => {
  const cells = []
  for (let x = 0; x < 40; x++) for (let y = 0; y < 3; y++) cells.push({ x, y, z: -5, fill: 'solid' })
  const s0 = station(cells)
  const s1 = placeRail(s0, { x0: 0, y0: 0, x1: 39, y1: 2, z: -5 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  assert.equal(s1.modules.filter((m) => m.type === 'platform-edge').length, 0, 'nothing beside the bed')

  // The anchor comes from the track, not the edge, so the consist appears.
  const w = new World(s1, 99)
  w.tickOnce()
  const pose = w.trainRenderState()
  assert.equal(pose.length, 10, 'one train, one pose')
  assert.equal(pose[3], 6, 'six cars')
  assert.ok(Math.abs(pose[2] - (-5 + 1 - .62 * .98)) < 1e-6, 'rides the recessed slab')
  assert.equal(pose[8], 0, 'an east–west track has no yaw')
  assert.equal(pose[9] & 3, 0, 'no screen doors, so neither bank may open')
})

test('a fresh line is B stock, six cars, and carries the rail direction', () => {
  const line = defaultLine('3', 'down', 'catenary')
  assert.equal(line.id, '3')
  assert.equal(line.name, '3号线')
  assert.equal(line.stock, 'B')
  assert.equal(line.cars, 6)
  assert.equal(line.power, 'catenary')
  assert.equal(line.direction, 'down')
  assert.equal(line.travelSign, 1)
  // A fresh line defaults to the full-height 屏蔽门.
  assert.equal(line.psd, 'full')
  // A fresh line carries both direction termini as empty strings, so the
  // screen header falls back to the direction word until the player names them.
  assert.equal(line.upTerminus, '')
  assert.equal(line.downTerminus, '')
  // A line is born wearing the Guangzhou Metro sign colour for its number.
  assert.equal(line.colour, '#e89e47', 'line 3 is the Guangzhou orange')
  assert.equal(defaultLine('1', 'up', 'third-rail').colour, '#edcf3b', 'line 1 is yellow')
  assert.equal(defaultLine('2', 'up', 'third-rail').colour, '#00679e', 'line 2 is blue')
  assert.equal(defaultLine('99', 'up', 'third-rail').colour, '#2f7ef2', 'unknown numbers fall back')
})

test('a track piece is sized from the line: a car-width bed, the train length', () => {
  const line = defaultLine('1', 'up', 'third-rail') // B stock, six cars
  assert.deepEqual(trackPieceForLine(line), { w: 119, d: 3 }, '(6 × 19.5 + 2 × 1.8) × 0.98 = 118.188 m')
  assert.deepEqual(trackPieceForLine({ stock: 'A', cars: 8 }), { w: 180, d: 3 }, 'A stock, eight cars + cab extensions')
  assert.deepEqual(trackPieceForLine({ stock: 'C', cars: 4 }), { w: 80, d: 3 }, 'C stock, four cars + cab extensions')
})

test('a 供电 switch re-cuts every track bound to the line, platform and tunnel alike', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  let s = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const src = s.modules.find((m) => m.type === 'track')
  s = placeTunnel(s, src.id, 4)
  const tunnel = s.modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.ok(tunnel, 'a tunnel run exists')
  assert.equal(tunnel.cfg.power, 'third-rail', 'the tunnel inherits its source power')

  // A second line's rail must not be dragged along by the switch.
  const other = { id: 't9', type: 'track', x: 0, y: 4, z: 0, w: 3, d: 1, cfg: { line: '2', power: 'third-rail' } }
  s = { ...s, lines: [...s.lines, defaultLine('2', 'up', 'third-rail')], modules: [...s.modules, other] }

  const switched = setLinePower(s, '1', 'catenary')
  assert.equal(switched.lines.find((l) => l.id === '1').power, 'catenary')
  for (const m of switched.modules) {
    if (m.type === 'track' && m.cfg.line === '1') assert.equal(m.cfg.power, 'catenary', `${m.id} follows the line`)
  }
  assert.equal(switched.modules.find((m) => m.id === 't9').cfg.power, 'third-rail', 'another line is untouched')
  // The platform-edge derives from the track, so it stays bound to the line.
  assert.equal(switched.modules.some((m) => m.type === 'platform-edge' && m.cfg.line === '1'), true)
})

test('deleting a line takes its tracks, screen doors and tunnel shell, and leaves other lines', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  let s = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const src = s.modules.find((m) => m.type === 'track')
  // A wall crosses the tunnel's forward path, so the bore raises tagged shell
  // cells the line must take with it.
  for (let dz = 1; dz <= 4; dz++) cells.push({ x: 7, y: 1, z: dz, fill: 'solid' })
  s = placeTunnel({ ...s, cells }, src.id, 4)
  const tunnel = s.modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.ok(tunnel, 'the tunnel run exists')

  // A second line with its own rail, clear of the first, must be untouched.
  s = { ...s, lines: [...s.lines, defaultLine('2', 'down', 'catenary')] }
  s = placeRail({ ...s, cells: [...s.cells, ...floorRow(0, 5, 3), ...floorRow(0, 5, 4)] }, { x0: 0, y0: 4, x1: 5, y1: 4, z: 0 }, { lineId: '2', dir: 'down', power: 'catenary' })
  const other = s.modules.find((m) => m.type === 'track' && m.cfg.line === '2')
  assert.ok(other, 'the second line laid its own rail')

  const after = removeLineAndTracks(s, '1')
  assert.equal(after.lines.some((l) => l.id === '1'), false, 'the line is gone')
  assert.equal(after.modules.some((m) => m.type === 'track' && m.cfg.line === '1'), false, 'its rails are gone')
  assert.equal(after.modules.some((m) => m.type === 'platform-edge' && m.cfg.line === '1'), false, 'its screen doors are gone')
  assert.equal(after.cells.some((c) => c.tags?.includes(`${TUNNEL_SHELL}:${tunnel.id}`)), false, 'its tunnel shell is gone')
  assert.ok(after.lines.some((l) => l.id === '2'), 'the other line survives')
  assert.ok(after.modules.some((m) => m.id === other.id), 'the other rail survives')
  assert.ok(after.modules.some((m) => m.type === 'platform-edge' && m.cfg.line === '2'), 'the other doors survive')

  // An unknown line is a no-op, and deleting the last line empties the roster.
  assert.equal(removeLineAndTracks(s, 'nope'), s)
  assert.deepEqual(removeLineAndTracks(after, '2').lines, [])
})

test('a 屏蔽门 全高/半高 choice derives onto the edge and sizes its envelope', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  let s = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  // New lines default to the full-height screen (全高).
  assert.equal(s.lines[0].psd, 'full')
  let edge = s.modules.find((m) => m.type === 'platform-edge')
  assert.equal(edge.cfg.psd, 'full', 'the derived edge carries the line choice')
  assert.equal(moduleEnvelope(edge).z1, edge.z + 1 + 3, 'a full screen meets the ceiling block')

  // Switch the line to 半高 and regenerate: the edge follows, and rises only 1.45 m.
  s = { ...s, lines: s.lines.map((l) => ({ ...l, psd: 'half' })) }
  const track = s.modules.find((m) => m.type === 'track')
  s = regenerateRailEdges(s, track.id)
  edge = s.modules.find((m) => m.type === 'platform-edge')
  assert.equal(edge.cfg.psd, 'half')
  assert.equal(moduleEnvelope(edge).z1, edge.z + 1 + 1.45, 'a half screen reserves only its 1.45 m')
})

test('a quarter-turned track digs a north–south bed and derives side edges', () => {
  // A three-column apron; the rail runs north–south up the middle column.
  const cells = []
  for (let y = 0; y < 6; y++) for (let x = 0; x < 3; x++) cells.push({ x, y, z: 0, fill: 'solid' })
  const s1 = placeTrack(station(cells), { lineId: '1', dir: 'up', power: 'third-rail', rot: 1, x: 1, y: 0, z: 0, w: 5, d: 1 })

  const track = s1.modules.find((m) => m.type === 'track')
  assert.equal(track.w, 5)
  assert.equal(track.rot, 1, 'the piece keeps its quarter turn')
  // Local +x maps to +y, so the bed is the column x = 1, y = 0..4.
  const bed = trackCells(track).map(([x, y]) => `${x},${y}`).sort()
  assert.deepEqual(bed, ['1,0', '1,1', '1,2', '1,3', '1,4'])
  assert.equal(trackCellAt(track, 1, 4, 0), true)
  assert.equal(trackCellAt(track, 4, 1, 0), false, 'the old x-run reading no longer holds')

  // Both neighbours are platform floor, so two edges run north–south.
  const edges = s1.modules.filter((m) => m.type === 'platform-edge')
  assert.equal(edges.length, 2)
  assert.ok(edges.every((e) => e.rot === 1 && e.w === 5), 'the doors inherit the rail’s rotation')
  assert.deepEqual(edges.map((e) => e.x).sort(), [0, 2], 'one edge on each side')
  // rot 1 turns the run onto +y; the x = 0 edge is west of the bed (track on its
  // +x, i.e. local −y → "left"), the x = 2 edge is east ("right").
  const byX = edges.slice().sort((a, b) => a.x - b.x)
  assert.deepEqual(byX.map((e) => e.cfg.side), ['left', 'right'])
})

test('a north–south rail runs its train in y with a quarter-turn yaw', () => {
  // Only the rail column is floor, so there is no platform edge to shift it.
  const cells = []
  for (let y = 0; y < 10; y++) cells.push({ x: 1, y, z: 0, fill: 'solid' })
  const s1 = placeTrack(station(cells), { lineId: '1', dir: 'up', power: 'third-rail', rot: 1, x: 1, y: 0, z: 0, w: 10, d: 1 })
  const w = new World(s1, 7)
  w.tickOnce()
  const pose = w.trainRenderState()
  assert.equal(pose.length, 10)
  assert.equal(pose[0], 1.5, 'x is fixed at the centre of the bed column at x = 1')
  assert.ok(Math.abs(pose[8] - Math.PI / 2) < 1e-6, 'the consist is turned onto the run axis')
  // The run direction is +y, so the approach offset shows up in y, not x.
  assert.notEqual(pose[1], 5, 'the train is not sitting on the mark yet')
})

test('changing the line consist re-cuts the track to the new run length', () => {
  const cells = [...floorRow(0, 9, 0), ...floorRow(0, 9, 1)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 4, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const track = s1.modules.find((m) => m.type === 'track')
  const s2 = resizeTrack(s1, track, 7)
  const t2 = s2.modules.find((m) => m.type === 'track')
  assert.equal(t2.w, 7, 'the piece grows with the consist')
  assert.equal(s2.cells.some((c) => c.y === 1 && c.x >= 5 && c.x <= 6), false, 'the extra bed is dug')
  assert.equal(s2.modules.find((m) => m.type === 'platform-edge').w, 7, 'the doors follow the new run')
  assert.equal(resizeTrack(s1, track, 5), s1, 'the same length is a no-op')
})

test('a piece is centred on the highlighted cell', () => {
  // Odd run (117): the anchor is the exact middle cell.
  assert.deepEqual(trackOriginForCentre(0, 10, 5, 117, 3), [10 - 58, 5 - 1])
  // Quarter-turned, even run (20): the origin steps round the anchor.
  assert.deepEqual(trackOriginForCentre(1, 10, 5, 20, 3), [11, -4])
  // Centring a track puts the anchor inside its own footprint.
  const cells = trackCells({ id: 't', type: 'track', x: 10 - 58, y: 5 - 1, z: 0, w: 117, d: 3, rot: 0, cfg: { line: '1', power: 'third-rail' } })
  assert.ok(cells.some(([x, y]) => x === 10 && y === 5), 'the highlighted cell is on the piece')
})

test('a tunnel auto-extends off the free end and never spawns platform doors', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const src = s1.modules.find((m) => m.type === 'track')
  const doorsBefore = s1.modules.filter((m) => m.type === 'platform-edge').length

  // Both ends free: the first extension goes forward, abutting the source.
  const s2 = placeTunnel(s1, src.id, 4)
  const fwd = s2.modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.ok(fwd, 'a tunnel module is added')
  assert.equal(fwd.x, src.x + src.w, 'it abuts the source’s forward end')
  assert.equal(fwd.y, src.y)
  assert.equal(fwd.w, 4)
  assert.equal(fwd.rot ?? 0, src.rot ?? 0)
  assert.equal(s2.modules.filter((m) => m.type === 'platform-edge').length, doorsBefore, 'a tunnel is a pure run, no doors')

  // With the forward end now occupied, the next extension goes backward and
  // ends where the source begins.
  const s3 = placeTunnel(s2, src.id, 3)
  const back = s3.modules.find((m) => m.type === 'track' && m.cfg.tunnel && m.x < src.x)
  assert.ok(back, 'the second extension takes the free end')
  assert.equal(back.x + back.w, src.x, 'it abuts the source’s backward end')

  // A tunnel keeps the source's 上行/下行 direction, so the preview arrows agree.
  assert.equal(fwd.cfg.dir, src.cfg.dir, 'the extension inherits the source direction')
  assert.equal(back.cfg.dir, src.cfg.dir)

  // Continuing from the forward tunnel extends further forward.
  const s4 = placeTunnel(s3, fwd.id, 2)
  const more = s4.modules.find((m) => m.type === 'track' && m.cfg.tunnel && m.x > src.x + src.w)
  assert.ok(more, 'a tunnel extends the tunnel')

  // A quarter-turned source extends along its own axis.
  const apron = []
  for (let y = 0; y < 8; y++) apron.push({ x: 1, y, z: 0, fill: 'solid' })
  const r1 = placeTrack(station(apron), { lineId: '1', dir: 'up', power: 'third-rail', rot: 1, x: 1, y: 0, z: 0, w: 5, d: 1 })
  const ns = placeTunnel(r1, r1.modules.find((m) => m.type === 'track').id, 3)
  const nsTunnel = ns.modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.equal(nsTunnel.x, 1)
  assert.equal(nsTunnel.y, 5, 'the extension continues north–south')
  assert.equal(nsTunnel.rot, 1)
})

test('a platform refuses a wall in its headroom', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  for (let dz = 1; dz <= 4; dz++) cells.push({ x: 3, y: 1, z: dz, fill: 'solid' })
  const s0 = station(cells)
  const blocked = placeTrack(s0, { lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 1, z: 0, w: 6, d: 1 })
  assert.equal(blocked, s0, 'the platform is refused, state unchanged')
  assert.equal(trackClearanceBlocked(s0, { id: 't', type: 'track', x: 0, y: 1, z: 0, w: 6, d: 1, rot: 0, cfg: { line: '1', power: 'third-rail' } }), true)
})

test('a tunnel clears the wall it pokes through and raises its own shell', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const src = s1.modules.find((m) => m.type === 'track')
  // A wall crosses the tunnel's forward path at x = 7, rising 1..4.
  for (let dz = 1; dz <= 4; dz++) cells.push({ x: 7, y: 1, z: dz, fill: 'solid' })
  const s2 = placeTunnel({ ...s1, cells }, src.id, 4)
  const tunnel = s2.modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  const has = (x, y, z) => s2.cells.some((c) => c.x === x && c.y === y && c.z === z && c.fill === 'solid')
  const tagged = (x, y, z) => s2.cells.some((c) => c.x === x && c.y === y && c.z === z && c.tags?.includes(`${TUNNEL_SHELL}:${tunnel.id}`))

  // The tunnel runs x = 6..9 at y = 1; the wall inside the bore (z = 1..3) is gone.
  assert.equal(has(7, 1, 1), false, 'the wall through the bore is deleted')
  assert.equal(has(7, 1, 3), false)
  // The ceiling sits one storey up, across the bore. Where a course already
  // stood (the wall's top at x = 7) it is reused rather than tagged.
  for (let x = 6; x <= 9; x++) assert.ok(has(x, 1, 4), `ceiling solid at ${x}`)
  for (const x of [6, 8, 9]) assert.ok(tagged(x, 1, 4), `new ceiling tagged at ${x}`)
  // Side walls flank the bore, full storey tall.
  for (let x = 6; x <= 9; x++) {
    for (let dz = 1; dz <= 4; dz++) {
      assert.ok(tagged(x, 0, dz), `left wall ${x},${dz}`)
      assert.ok(tagged(x, 2, dz), `right wall ${x},${dz}`)
    }
  }
  // Removing the tunnel takes its shell with it.
  const stripped = stripTunnelShell(s2, tunnel.id)
  assert.equal(stripped.cells.some((c) => c.tags?.includes(`${TUNNEL_SHELL}:${tunnel.id}`)), false)
})

test('a platform needs the whole bed on floor and blocks on any interference', () => {
  // A three-wide strip, with one cell missing so it is only two wide at x = 3.
  const cells = []
  for (let y = 0; y < 3; y++) for (let x = 0; x <= 5; x++) {
    if (x === 3 && y === 2) continue
    cells.push({ x, y, z: 0, fill: 'solid' })
  }
  cells.push({ x: 3, y: 2, z: 0, fill: 'void' })
  const piece = { lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 6, d: 3 }
  const s0 = station(cells)
  assert.equal(placeTrack(s0, piece), s0, 'a bed over a hole is refused')
  assert.equal(trackFloorMissing(s0, { id: 't', type: 'track', ...piece, cfg: { line: '1', power: 'third-rail' } }), true)
  assert.equal(trackBlockReason(s0, { id: 't', type: 'track', ...piece, cfg: { line: '1', power: 'third-rail' } }), 'floor')

  // Complete the strip and it places.
  const filled = { ...s0, cells: [...cells.filter((c) => !(c.x === 3 && c.y === 2 && c.z === 0)), { x: 3, y: 2, z: 0, fill: 'solid' }] }
  assert.notEqual(placeTrack(filled, piece), filled)

  // Anything already in the way blocks it: a gate, a room, another track.
  const withGate = { ...filled, modules: [{ id: 'g', type: 'gate', x: 3, y: 1, z: 0, cfg: { dir: 'both' } }] }
  assert.equal(placeTrack(withGate, piece), withGate, 'a gate on the bed blocks it')
  const withRoom = { ...filled, modules: [{ id: 'r', type: 'shop', x: 2, y: 0, z: 0, w: 2, h: 2, cfg: { kind: 'store' } }] }
  assert.equal(placeTrack(withRoom, piece), withRoom, 'a room on the bed blocks it')
  const withTrack = { ...filled, modules: [{ id: 't2', type: 'track', x: 2, y: 1, z: 0, w: 2, d: 1, cfg: { line: '1', power: 'third-rail', tunnel: true } }] }
  assert.equal(placeTrack(withTrack, piece), withTrack, 'another track blocks it')
})

test('a platform can use the intact virtual street at 0 m, but not a dug ground hole', () => {
  const piece = { lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 6, d: 3 }
  const untouched = station([])
  assert.equal(trackFloorMissing(untouched, { id: 't', type: 'track', ...piece, cfg: { line: '1', power: 'third-rail' } }), false)
  assert.notEqual(placeTrack(untouched, piece), untouched, 'the default street supports the platform')

  const dug = station([{ x: 3, y: 1, z: 0, fill: 'void' }])
  assert.equal(trackFloorMissing(dug, { id: 't', type: 'track', ...piece, cfg: { line: '1', power: 'third-rail' } }), true)
  assert.equal(placeTrack(dug, piece), dug, 'a documented ground hole is still unsupported')
})

test('a tunnel may hang over void but still blocks on equipment', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const src = s1.modules.find((m) => m.type === 'track')
  // The forward run x = 6..9 has no floor at all; a tunnel still extends there.
  assert.notEqual(placeTunnel(s1, src.id, 4), s1, 'a tunnel hangs over void')

  // Equipment standing in that run does block it.
  const s2 = { ...s1, modules: [...s1.modules, { id: 'g', type: 'gate', x: 8, y: 1, z: 0, cfg: { dir: 'both' } }] }
  assert.equal(placeTunnel(s2, src.id, 4), s2, 'a gate in the tunnel path blocks it')
})

test('the track direction sets which way the train runs', () => {
  const cells = []
  for (let x = 0; x < 40; x++) for (let y = 0; y < 3; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  const at = (dir) => new World(placeTrack(station(cells), { lineId: '1', dir, power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 40, d: 3 }), 5)
  const up = at('up'); up.tickOnce()
  const down = at('down'); down.tickOnce()
  assert.equal(up.trainRenderState()[7], 1, '上行 runs +run')
  assert.equal(down.trainRenderState()[7], -1, '下行 runs −run')
})

test('a tunnel snaps to the hovered end', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const src = s1.modules.find((m) => m.type === 'track')
  // Hovering the west cell extends the west end, not the far one.
  const west = placeTunnel(s1, src.id, 4, [0, 1, 0]).modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.equal(west.x + west.w, src.x, 'west hover extends west')
  // Hovering the east cell extends the east end.
  const east = placeTunnel(s1, src.id, 4, [5, 1, 0]).modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.equal(east.x, src.x + src.w, 'east hover extends east')
})

test('tunnel and bridge snap from the full platform and screen-door strip', () => {
  const cells = [...floorRow(0, 5, 0), ...floorRow(0, 5, 1)]
  const s1 = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 1, z: 0 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const src = s1.modules.find((m) => m.type === 'track')
  assert.ok(src)
  assert.ok(s1.modules.some((m) => m.type === 'platform-edge' && m.cfg.from === src.id), 'the platform screen-door strip is derived')
  assert.equal(railModuleAtPlatform(s1, 1, 0, 0)?.id, src.id, 'a left-half platform floor cell resolves its rail')
  assert.equal(railModuleAtPlatform(s1, 4, 0, 0)?.id, src.id, 'a right-half screen-door/platform cell resolves its rail')
  const west = placeTunnel(s1, src.id, 4, [1, 0, 0]).modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  const east = placeTunnel(s1, src.id, 4, [4, 0, 0]).modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.equal(west.x + west.w, src.x, 'hovering the platform left half extends left')
  assert.equal(east.x, src.x + src.w, 'hovering the platform right half extends right')
  const westBridge = makeBridge(src, -1, 4, 'west-bridge')
  const eastBridge = makeBridge(src, 1, 4, 'east-bridge')
  assert.equal(westBridge.x + westBridge.w, src.x, 'the bridge uses the same left-half end')
  assert.equal(eastBridge.x, src.x + src.w, 'the bridge uses the same right-half end')
})

test('the reference station ships a dug bed with an auto-consistent edge', async () => {
  const { scenarioStation } = await import('./support/scenario-station.ts')
  const s = scenarioStation()
  const track = s.modules.find((m) => m.type === 'track')
  assert.ok(track, 'the demo lays a track module')
  assert.equal(track.d, 3, 'a three-metre bed fits the Type-B car')
  // The bed cells are dug, so nothing is left painted floor.track under it.
  for (let x = track.x; x < track.x + track.w; x++) {
    for (let y = track.y; y < track.y + (track.d ?? 1); y++) {
      assert.equal(s.cells.some((c) => c.x === x && c.y === y && c.z === track.z), false)
    }
  }
  // The hand-authored demo edge must agree with the auto-derive, or a player
  // who places the same rail would get a screen facing the other way.
  const edge = s.modules.find((m) => m.type === 'platform-edge')
  const derived = derivePlatformEdges(s, track).find((e) => e.x === edge.x && e.y === edge.y)
  assert.ok(derived, 'the demo edge is the one the derive would place')
  assert.equal(edge.cfg.side, derived.cfg.side, 'the demo edge keeps the derived side')
})


test('no PSD and deleted screens retain boarding, snapping and save identity', async () => {
  const { snapBoardingMark } = await import('../src/sim/floorDecor.ts')
  const { buildGraph } = await import('../src/sim/station.ts')
  const { serialize, parse } = await import('../src/persistence/save.ts')
  const { doorRunOffsets } = await import('../src/sim/stock.ts')
  const s = placeRail(station([...floorRow(0, 140, -1, 'floor.granite', -5), ...floorRow(0, 140, 0, 'floor.granite', -5)]), { x0: 0, y0: 0, x1: 140, y1: 0, z: -5 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const edge = s.modules.find(m => m.type === 'platform-edge')
  const rail = s.modules.find(m => m.type === 'track')
  const at = doorRunOffsets(s.lines[0], rail.w)[0]
  const mark = { id: 'ink', type: 'floor-mark', x: Math.round(at - 0.5), y: -1, z: -5, rot: 0, cfg: { variant: 'boarding' } }
  const before = snapBoardingMark(mark, s.modules, s.lines)
  assert.equal(before.cfg.edgeId, edge.id)
  const deleted = removeModule(s, edge.id)
  assert.equal(deleted.modules.find(m => m.id === edge.id).cfg.psd, 'none')
  assert.equal(moduleEnvelope(deleted.modules.find(m => m.id === edge.id)), null)
  assert.deepEqual(snapBoardingMark(mark, deleted.modules, deleted.lines), before)
  assert.deepEqual(buildGraph(toData(deleted)).platforms, buildGraph(toData(s)).platforms)
  assert.equal(regenerateRailEdges(deleted, rail.id).modules.find(m => m.id === edge.id).cfg.psd, 'none')
  const resized = resizeTrack(deleted, deleted.modules.find(m => m.id === rail.id), 135)
  assert.ok(resized.modules.filter(m => m.type === 'platform-edge').every(m => m.cfg.psd === 'none'))
  assert.equal(parse(serialize(deleted)).state.modules.find(m => m.id === edge.id).cfg.psd, 'none')
  const none = regenerateRailEdges({ ...s, lines: s.lines.map(l => ({ ...l, psd: 'none' })) }, rail.id, true)
  assert.ok(none.modules.filter(m => m.type === 'platform-edge').every(m => m.cfg.psd === 'none'))
  assert.deepEqual(snapBoardingMark(mark, none.modules, none.lines), before)
  assert.equal(regenerateRailEdges(deleted, rail.id, true).modules.find(m => m.id === edge.id).cfg.psd, 'full')
})


test('a deep rail bed excavates both courses while retaining the platform supports',()=>{
 const cells=[];for(let x=0;x<6;x++)for(let y=0;y<4;y++)for(let z=-1;z<=0;z++)cells.push({x,y,z,fill:'solid'})
 const next=placeRail(station(cells),{x0:0,y0:1,x1:5,y1:1,z:0},{lineId:'1',dir:'up',power:'third-rail'})
 assert.ok(next.modules.some(m=>m.type==='track'))
 for(let x=0;x<6;x++){
  assert.equal(next.cells.some(c=>c.x===x&&c.y===1),false,'both bed courses are excavated')
  assert.equal(next.cells.filter(c=>c.x===x&&c.y===0).length,2,'platform support remains intact')
 }
})

test('recessed z - 1 track trenches refuse blocks, cuts, ceilings and auto-walls from below', () => {
  const cells = []
  for (let x = 0; x < 6; x++) for (let y = 0; y < 5; y++) cells.push({ x, y, z: -10, fill: 'solid' })
  const withPlatform = placeRail(station(cells), { x0: 0, y0: 1, x1: 5, y1: 3, z: -10 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  const track = withPlatform.modules.find((m) => m.type === 'track')
  assert.ok(track)
  const withTunnel = placeTunnel(withPlatform, track.id, 4, [5, 2, -10])
  const index = blockIndex(withTunnel.cells, withTunnel.modules)
  const keys = trackBedKeys(withTunnel.cells, withTunnel.modules)

  // Both platform (x=2) and tunnel (x=7) reserve z=-10 and z=-11, leaving z=-12 and y=0 free.
  for (const x of [2, 7]) {
    for (const z of [-10, -11]) {
      assert.equal(isTrackCell(withTunnel.cells, withTunnel.modules, x, 2, z), true, `(${x},2,${z}) is track trench`)
      assert.equal(keys.has(`${x},2,${z}`), true)
      assert.equal(blockReason(withTunnel.cells, withTunnel.modules, x, 2, z).reason, 'track')
      assert.equal(blockReason(withTunnel.cells, withTunnel.modules, x, 2, z, index).reason, 'track')
      assert.equal(cutCourseReason(withTunnel.cells, withTunnel.modules, x, 2, z, { kind: 'half', side: 'n' }, index).reason, 'track')
    }
    assert.equal(blockReason(withTunnel.cells, withTunnel.modules, x, 2, -12, index).ok, true, 'z - 2 below the trench stays buildable')
  }
  assert.equal(blockReason(withTunnel.cells, withTunnel.modules, 2, 0, -11, index).ok, true, 'platform support beside the trench stays buildable')

  // A suspended ceiling or auto-wall ring rising from the storey below (z = -15) never fills z = -11 or z = -10.
  const withCeiling = addSuspendedCeiling(withTunnel, [[2, 2, -11], [2, 0, -11]])
  assert.equal(withCeiling.state.cells.some((c) => c.x === 2 && c.y === 2 && c.z === -11), false, 'suspended ceiling cannot bury the track trench')
  assert.equal(withCeiling.state.cells.some((c) => c.x === 2 && c.y === 0 && c.z === -11), true, 'adjacent ceiling cell still places')

  const belowFloor = []
  for (let x = 0; x <= 4; x++) for (let y = 0; y <= 2; y++) belowFloor.push([x, y, -15])
  const withBelowRoom = addFloor(toState(withTunnel), belowFloor, true)
  for (let x = 0; x <= 4; x++) {
    for (const y of [1, 2]) {
      assert.equal(withBelowRoom.cells.some((c) => c.x === x && c.y === y && (c.z === -11 || c.z === -10)), false,
        `auto-wall rising from z=-15 skips track trench at (${x},${y})`)
    }
  }
})

test('loading a save strips legacy solid blocks buried in track trenches while preserving exposed wall finishes', () => {
  const cells = []
  for (let x = 0; x < 4; x++) for (let y = 0; y < 5; y++) cells.push({ x, y, z: -10, fill: 'solid' })
  const built = placeRail(station(cells), { x0: 0, y0: 1, x1: 3, y1: 3, z: -10 }, { lineId: '1', dir: 'up', power: 'third-rail' })
  // Simulate a pre-deepening save: solid blocks at z = -11 inside the trench plus a painted apron wall beside it.
  const stale = {
    ...built,
    cells: [
      ...built.cells,
      { x: 1, y: 0, z: -11, fill: 'solid', finish: { n: 'wall.concrete' } },
      { x: 1, y: 1, z: -11, fill: 'solid' },
      { x: 1, y: 2, z: -11, fill: 'solid' },
      { x: 1, y: 2, z: -10, fill: 'solid' },
      { x: 1, y: 2, z: -12, fill: 'solid' },
    ],
  }
  const loaded = toState(stale)
  assert.equal(loaded.cells.some((c) => c.x === 1 && c.y === 1 && c.z === -11), false)
  assert.equal(loaded.cells.some((c) => c.x === 1 && c.y === 2 && c.z === -11), false)
  assert.equal(loaded.cells.some((c) => c.x === 1 && c.y === 2 && c.z === -10), false)
  assert.equal(loaded.cells.some((c) => c.x === 1 && c.y === 2 && c.z === -12), true, 'solid block below the trench stays')
  const apron = loaded.cells.find((c) => c.x === 1 && c.y === 0 && c.z === -11)
  assert.equal(apron?.finish?.n, 'wall.concrete', 'exposed trench wall keeps its finish after buried cell removal')

  // Same through the v1 JSON save round-trip.
  const env = JSON.parse(serialize(built))
  env.static.cells.push({ x: 2, y: 2, z: -11, fill: 'solid' })
  const parsed = parse(JSON.stringify(env))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.state.cells.some((c) => c.x === 2 && c.y === 2 && c.z === -11), false)
})

test('derivePlatformEdges trims cab-end overhang cells past the outermost open PSD leaf', async () => {
  const { psdEndTrim } = await import('../src/sim/track.ts')
  for (const [stock, cars] of [['A', 6], ['B', 6], ['C', 6], ['L', 6], ['D', 8]]) {
    const line = { ...defaultLine('1', 'up', 'third-rail'), stock, cars }
    const piece = trackPieceForLine(line)
    const trim = psdEndTrim(line, piece.w)
    assert.ok(trim >= 1, `${stock}-${cars}c trims at least one cab-end cell (got ${trim})`)
    const cells = []
    for (let x = 0; x < piece.w; x++) {
      for (let y = 0; y <= piece.d; y++) cells.push({ x, y, z: 0, fill: 'solid', finish: { top: 'floor.granite' } })
    }
    const s = placeTrack({ ...station(cells), lines: [line] }, {
      lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: piece.w, d: piece.d,
    })
    const edge = s.modules.find((m) => m.type === 'platform-edge')
    assert.ok(edge, `${stock}-${cars}c derives a platform edge`)
    assert.equal(edge.x, trim, `${stock}-${cars}c PSD starts ${trim} cells inward from track start`)
    assert.equal(edge.w, piece.w - 2 * trim, `${stock}-${cars}c PSD trims ${trim} cells at each end`)
  }
})

test('tracks extended from a 尽头 (terminal) platform stay two-way along the platform direction and run trains both ways', async () => {
  const { TRAIN_DEPART_S } = await import('../src/sim/constants.ts')
  const { makeTrack } = await import('../src/build/rail.ts')
  const cells = []
  for (let x = 0; x < 40; x++) {
    for (let y = 0; y < 3; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  }
  const base = placeTrack(toState(station(cells)), {
    lineId: '1', dir: 'terminal', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 40, d: 3,
  })
  const platform = base.modules.find((m) => m.type === 'track')
  assert.ok(platform)
  assert.equal(platform.cfg.dir, 'terminal')

  // Extending a tunnel off the terminal platform keeps two-way (`terminal`) direction and platform rotation.
  const withTunnel = placeTunnel(base, platform.id, 32, [39, 1, 0])
  const tunnel = withTunnel.modules.find((m) => m.type === 'track' && m.cfg.tunnel)
  assert.ok(tunnel, 'tunnel extended from terminal platform')
  assert.equal(tunnel.cfg.dir, 'terminal', 'tunnel extended from terminal platform is two-way')
  assert.equal(tunnel.rot, platform.rot)
  assert.equal(tunnel.x, 40)

  // Chaining an open track (bridge) off that two-way tunnel also stays two-way.
  const bridge = makeBridge(tunnel, 1, 16, 'bridge-ext')
  assert.equal(bridge.cfg.dir, 'terminal', 'chained open track stays two-way')
  assert.equal(bridge.rot, platform.rot)
  assert.equal(bridge.x, 72)

  // Switching platform direction syncs connected extensions and stops before any unrelated platform.
  const flipped = setPlatformDirection(withTunnel, platform.id, 'down')
  assert.equal(flipped.modules.find((m) => m.id === platform.id)?.cfg.dir, 'down')
  assert.equal(flipped.modules.find((m) => m.id === tunnel.id)?.cfg.dir, 'down')
  const restored = setPlatformDirection(flipped, platform.id, 'terminal')
  assert.equal(restored.modules.find((m) => m.id === tunnel.id)?.cfg.dir, 'terminal')

  // Trains approach from the extended two-way track into the platform and reverse back out along it.
  const line = { ...defaultLine('1', 'up', 'third-rail'), alightPerTrain: 0 }
  const rotatedPlatform = makeTrack({ id: 'plat', lineId: '1', dir: 'terminal', power: 'third-rail', rot: 1, x: 0, y: 0, z: 0, w: 40, d: 3 })
  const ext = makeBridge(rotatedPlatform, 1, 32, 'ext-bridge')
  assert.equal(ext.cfg.dir, 'terminal')
  assert.equal(ext.rot, 1)
  const world = new World({ ...station([]), lines: [line], modules: [rotatedPlatform, ext] })
  world.tickOnce()
  const entry = world.trainRenderState()
  const [train] = world.trains
  while (train.state !== 'dwell') world.tickOnce()
  const berth = world.trainRenderState()
  while (train.state !== 'depart' || train.t !== TRAIN_DEPART_S - 1) world.tickOnce()
  const departure = world.trainRenderState()
  assert.ok(entry[1] > berth[1] + 50, 'train enters along the +y two-way extension')
  assert.equal(departure[0], entry[0], 'train departs back along the same x axis')
  assert.equal(departure[1], entry[1], 'train reverses out along the same two-way extension')
})

test('terminal platforms and extended two-way tracks draw a U-turn arrow aligned to the inbound approach direction', async () => {
  const { terminalApproachSignForTrack } = await import('../src/sim/track.ts')
  const { makeTrack, makeTunnel } = await import('../src/build/rail.ts')
  const { buildTrackDirectionOverlay } = await import('../src/render/models/pieces/TrackModel.ts')
  const { buildModule, createModelMaterials, disposeModelMaterials, disposeObject } = await import('../src/render/models.ts')
  const { stubCanvas } = await import('./support/stub-canvas.mjs')
  const THREE = await import('three')

  const plat = makeTrack({ id: 'plat', lineId: '1', dir: 'terminal', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 40, d: 3 })
  const fwdExt = makeTunnel(plat, 1, 32, 'ext-fwd')
  const fwdChain = makeBridge(fwdExt, 1, 16, 'ext-fwd-2')
  const backExt = makeTunnel(plat, -1, 32, 'ext-back')

  assert.equal(terminalApproachSignForTrack(plat, []), 1, 'standalone terminal defaults to +x inbound')
  assert.equal(terminalApproachSignForTrack(plat, [plat, fwdExt]), -1, '+x extension makes inbound -x on platform')
  assert.equal(terminalApproachSignForTrack(fwdExt, [plat]), -1, '+x extension preview resolves inbound -x')
  assert.equal(terminalApproachSignForTrack(fwdChain, [plat, fwdExt]), -1, 'chained +x extension resolves inbound -x')
  assert.equal(terminalApproachSignForTrack(backExt, [plat]), 1, '-x extension preview resolves inbound +x')

  const previousDoc = globalThis.document
  globalThis.document = {
    createElement() {
      const c = { width: 0, height: 0 }
      const { g } = stubCanvas()
      g.canvas = c
      c.getContext = () => g
      return c
    },
  }
  const mats = createModelMaterials()
  const finish = () => mats.concrete
  try {
    for (const [label, target, mods, expectedInbound] of [
      ['platform preview (+x ext)', plat, [plat, fwdExt], -1],
      ['tunnel extension preview (+x)', fwdExt, [plat], -1],
      ['bridge extension preview (-x)', makeBridge(plat, -1, 32, 'br-back'), [plat], 1],
    ]) {
      const built = buildModule(target, { mats, finish, data: { cells: [], modules: mods, lines: [] }, preview: true })
      const uturnMeshes = []
      built.traverse((o) => {
        if (o.isMesh && o.userData.directionRole === 'u-turn') uturnMeshes.push(o)
      })
      assert.ok(uturnMeshes.length >= 1, `${label}: has U-turn arrow(s)`)
      assert.equal(uturnMeshes[0].userData.inboundSign, expectedInbound, `${label}: U-turn records inbound sign`)
      const flipped = Math.abs(uturnMeshes[0].parent.rotation.z - Math.PI) < 1e-4
      assert.equal(flipped, expectedInbound < 0, `${label}: U-turn bend sits on dead-end side and arrowhead points outbound`)
      disposeObject(built)
    }
  } finally {
    disposeModelMaterials(mats)
    globalThis.document = previousDoc
  }

  // Hover/selection overlay works on both placed terminal platform and its extended two-way track.
  const overlayMat = new THREE.MeshBasicMaterial()
  const platOverlay = buildTrackDirectionOverlay(plat, [plat, fwdExt], overlayMat)
  const extOverlay = buildTrackDirectionOverlay(fwdExt, [plat, fwdExt], overlayMat)
  assert.ok(platOverlay && extOverlay, 'both placed terminal platform and extension build U-turn overlays')
  overlayMat.dispose()
})
