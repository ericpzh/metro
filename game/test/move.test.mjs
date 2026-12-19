// 移动 — moving a placed 设备 / 装饰 / 出入口 / 支柱 / 楼梯 / 扶梯 piece (GAME-SPEC §9.5).
//
// The feature is one idea with three parts, and all three have to agree:
//
//   1. **Lifting is not an edit.** The piece keeps its id and its whole `cfg`; the
//      renderer only stops drawing it, and the translucent ghost under the pointer
//      (`moveCandidate`) is the same piece the drop would place. So ✕ has nothing to
//      restore, and nothing lands on the undo stack until the drop is confirmed.
//   2. **The state travels.** A 指示牌's printed boards, a 闸机's lane, a 广告牌's
//      frozen poster: none of it is re-rolled by a move, and what lands is the piece
//      as the document holds it *now*, not a lift-time snapshot.
//   3. **The drop answers the placement rules.** Floor under every cell the piece
//      stands on, no track bed, nothing already in the space, a wall for a 广告牌, a
//      ceiling for a 指示牌 — asked of a piece that already exists, so the copy still
//      standing at its origin is never read as the obstacle.
//
// A **run** — a 楼梯 or a 扶梯 — is the piece whose own cells are the document's: its
// `from`/`to` (and every flight of a 楼梯's turn) are world coordinates, and it carves the
// slab it climbs through (a legacy turning stair may also carry the half-landing block an
// older build laid). So a move of one is a **teardown and a rebuild** (`moveEquipment` →
// `removeModule` + `addEquipment`), not a translation,
// and `movedModule` re-lays its cells. A 电梯, a room, a bridge-owned pier and a 轨道 /
// 站台门 are still refused by
// the same rule the delete tool uses to refuse a sweep: each is one piece whose derived
// geometry a translation would strand, so it is torn down and rebuilt by hand instead.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isMovableModule,
  outdoorSurfaceLift,
  moveCandidate,
  moveDropReason,
  equipmentReason,
  moveRebuilds,
  movedModule,
} from '../src/sim/placement.ts'
import { createModule, moveEquipment, addEquipment, replaceEquipment, toState } from '../src/build/model.ts'
import { STAIR_WIDTH_DOUBLE, STAIR_WIDTH_NARROW, STAIR_WIDTH_TRIPLE, stairTurnCells } from '../src/sim/stairs.ts'
import { doorRunOffsets } from '../src/sim/stock.ts'
import { floorDecorBounds } from '../src/sim/floorDecor.ts'
import { useStore } from '../src/app/store.ts'
import { MoveController } from '../src/app/tools/MoveController.ts'

test('move preview verdicts are reused only for the exact piece and immutable document',()=>{
  const cells=[],modules=[createModule('walkway',0,0,0,'belt',0,'up',undefined,{walkwayLength:'long'})]
  let reads=0
  const moved=movedModule(modules[0],{x:0,y:8,z:0},0)
  const piece=new Proxy(moved,{get(target,key){if(key==='type')reads++;return target[key]}})
  const first=moveDropReason(cells,modules,piece),cost=reads
  reads=0
  assert.equal(moveDropReason(cells,modules,piece),first)
  assert.ok(reads<cost/2,'confirming the exact preview skips repeated collision and support readers')
  for(const [nextCells,nextModules,nextPiece] of [
    [[{x:0,y:8,z:0,fill:'void'}],modules,piece],
    [cells,[...modules,createModule('bench',0,8,0,'blocker')],piece],
    [cells,modules,{...piece,x:2}],
  ]){
    const freshCells=nextCells.slice(),freshModules=nextModules.slice()
    assert.equal(moveDropReason(nextCells,nextModules,nextPiece),moveDropReason(freshCells,freshModules,nextPiece),'changed inputs revalidate against a fresh verdict')
  }
})

/* --------------------------------------------------------------- fixtures */

/** Open floor: a 12 × 12 slab at z = 0, with a ceiling slab where asked. */
function station(extra = []) {
  const cells = []
  for (let x = 0; x < 12; x++) for (let y = 0; y < 12; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  cells.push(...extra)
  return { name: '移动测试', seed: 1, cells, modules: [], lines: [] }
}

/** A floor with a solid slab 4 m up over (3, 3), which is what a 指示牌 hangs from. */
const ceilingSlab = { x: 3, y: 3, z: 5, fill: 'solid' }
/** The same, one cell along: enough ceiling for a sign moved from (3,3) to (4,3). */
const ceilingRun = [ceilingSlab, { x: 4, y: 3, z: 5, fill: 'solid' }]
const at = (x, y, z = 0) => ({ x, y, z })

test('floor equipment cannot be placed or moved into a wall', () => {
  const floor = [0, 1].map(x => ({ x, y: 0, z: 0, fill: 'solid' }))
  const wall = { x: 1, y: 0, z: 1, fill: 'solid' }
  for (const type of ['gate', 'tvm', 'bench', 'bin']) {
    const original = createModule(type, 0, 0, 0, type)
    const target = movedModule(original, at(1, 0), 0)
    assert.equal(equipmentReason([...floor, wall], [], target), 'occupied', `${type} placement`)
    assert.notEqual(moveDropReason([...floor, wall], [original], target), '', `${type} move`)
    assert.equal(moveDropReason(floor, [original], target), '', `${type} can move onto clear floor`)
  }
})

test('Tanwei D exit commits the west-facing block course shown by its move preview', () => {
  const source = piece('exit-doorway-2', 30, 40, 4, 1)
  source.cfg.mountZ = 4
  source.cfg.name = 'D'
  const cells = [1, 2, 3, 4].map(z => ({ x: 33, y: 37, z, fill: 'solid' }))
  load(cells, [source], { tool: 'move' })
  st().liftModule(source.id)
  let ghost
  const scene = { setModulePreview(m) { ghost = m }, setCursor() {}, setCollisionHighlight() {} }
  const tool = new MoveController({ scene: () => scene, facing: () => [-1, 0], hover: { current: null }, drag: { current: null } })
  const event = z => ({ clientX: 10, clientY: 10, button: 0,
    hit: { cell: [33, 37, z], place: [32, 37, z], solid: true, point: [33, 37.5, z + .5] }, preventDefault() {} })
  tool.onMove(event(3))
  assert.equal(st().moveDraft.reason, '')
  assert.equal(ghost.cfg.mountZ, 3)
  tool.onMove(event(4))
  assert.equal(st().moveDraft.candidate.cfg.mountZ, 4, 'another course in the same storey updates the stored aim')
  assert.equal(ghost.cfg.mountZ, 4)
  assert.equal(ghost.rot, 1, 'the panel faces west from its backing block')
  // Confirmation must retain current settings while carrying the aimed mount.
  useStore.setState({ station: { ...st().station, modules: [{ ...source, cfg: { ...source.cfg, name: 'D updated' } }] } })
  st().confirmMove()
  assert.equal(st().moveDraft, null, 'a legal preview must commit without a false wall refusal')
  const placed = held(source.id)
  assert.deepEqual([placed.x, placed.y, placed.z, placed.rot, placed.cfg.mountZ], [32, 37, 0, 1, 4])
  assert.equal(placed.cfg.name, 'D updated')
  assert.equal(st().past.length, 1)
  st().undo()
  assert.equal(held(source.id).x, 30)
  st().redo()
  assert.equal(held(source.id).cfg.mountZ, 4)
})

test('moving an exit to another course at the same anchor is an edit', () => {
  const source = piece('exit-doorway-1', 32, 37, 0, 1)
  source.cfg.mountZ = 1
  load([1, 4].map(z => ({ x: 33, y: 37, z, fill: 'solid' })), [source])
  st().liftModule(source.id)
  const candidate = { ...source, cfg: { ...source.cfg, mountZ: 4 } }
  st().aimMove(at(32, 37), candidate, '')
  st().confirmMove()
  assert.equal(held(source.id).cfg.mountZ, 4)
  assert.equal(st().past.length, 1)
})

test('Tab on a carried rectangular light commits its new in-cell position with undo', () => {
  const source = piece('light-rectangular', 3, 3, 0, 0)
  load([ceilingSlab], [source], { tool: 'move' })
  st().liftModule(source.id)
  st().cycleMoveLightPosition()
  const candidate = st().moveDraft.module
  st().aimMove(at(3, 3), candidate, '')
  st().confirmMove()
  assert.equal(st().moveDraft, null)
  assert.equal(held(source.id).cfg.position, 1)
  assert.equal(st().past.length, 1)
  st().undo()
  assert.equal(held(source.id).cfg.position ?? 0, 0)
})

/** A piece built by the real factory, so its `cfg` is the one the game makes. */
function piece(type, x, y, z = 0, rot = 0, extra = {}) {
  const mod = createModule(type, x, y, z, `${type}-1`, rot, extra.width, extra.dir, extra.door, [], extra.sign)
  assert.ok(mod, `${type} should build`)
  return mod
}

const state = (cells, modules) => toState({ name: '移动测试', seed: 1, cells, modules, lines: [] })
const flat = (mods = [], extra = []) => state(station(extra).cells, mods)

test('move does not lift a module when the visible-layer picker has no target', () => {
  const before = useStore.getState()
  try {
    const hidden = piece('tvm', 2, 2)
    useStore.setState({ station: flat([hidden]), moveDraft: null })
    const tool = new MoveController({
      scene: () => ({}),
      pickModule: () => null,
      facing: () => undefined,
      hover: { current: null },
      drag: { current: null },
    })
    tool.onDown({ clientX: 10, clientY: 10, button: 0, buttons: 1, shiftKey: false, hit: { cell: [2, 2, 0], place: [2, 2, 1], solid: true, point: [2.5, 2.5] }, preventDefault() {} })
    assert.equal(useStore.getState().moveDraft, null, 'no hidden module is lifted into the move draft')
    assert.ok(useStore.getState().station.modules.some((m) => m.id === hidden.id), 'the placed module remains in the station')
  } finally { useStore.setState(before) }
})

/* ----------------------------------------------------------- what can move */

test('the flat pieces, an exit and the two runs move; the rest of the structure does not', () => {
  for (const type of ['gate', 'fence', 'tvm', 'vending', 'bench', 'shelf', 'desk', 'cubicle', 'sink', 'bin', 'extinguisher', 'billboard', 'glass', 'door', 'calligraphy', 'linemap', 'tv', 'sign']) {
    assert.equal(isMovableModule(piece(type, 1, 1)), true, `${type} is movable`)
  }
  assert.equal(isMovableModule(piece('exit', 1, 1)), true, 'the head-house carries its live floor footprint')
  // A 楼梯 and a 扶梯 own cells of the document's — a turning stair's half-landing, the
  // opening a run carves — so a move of one is a teardown and a rebuild, not a
  // translation. Both are movable for exactly that reason.
  for (const type of ['stair', 'stair-block', 'escalator']) {
    assert.equal(isMovableModule(piece(type, 1, 1)), true, `${type} is movable`)
  }
  // A free-standing 支柱 owns no document cells, carves nothing and derives nothing:
  // a move is a plain translation, so it is movable like any flat piece.
  for (const type of ['pillar-slim', 'pillar-thick']) {
    assert.equal(isMovableModule(piece(type, 1, 1)), true, `${type} is movable`)
  }
  // A bridge-owned pier is spaced by its bridge (`syncBridgePillars`), not placed by
  // hand: moving it would orphan the bay or fork the pier id, so it stays put.
  assert.equal(
    isMovableModule({ id: 'b1:pillar:4', type: 'pillar', x: 1, y: 1, z: 0, rot: 0, cfg: { size: 'thick', height: 4, bridgeId: 'b1' } }),
    false,
    'a bridge-owned pier is still refused',
  )
  assert.equal(moveRebuilds(piece('stair', 1, 1)), true, 'a 楼梯 lays its own landing floor')
  assert.equal(moveRebuilds(piece('escalator', 1, 1)), true, 'a 扶梯 carves the slab it climbs through')
  // The 1 × 1 楼梯块 owns nothing of the document's and carves nothing: it is a plain
  // replacement like any flat piece, so a move of one keeps the module list's order.
  assert.equal(moveRebuilds(piece('stair-block', 1, 1)), false)
  // A 电梯 shaft stacks intervals without ever asking for floor
  // (`liftExtendedUp`), so no single verdict can say where a moved shaft lands.
  assert.equal(isMovableModule(piece('lift', 1, 1)), false, 'a lift shaft is still refused')
  // The pieces the palette does not build through the factory are still refused.
  assert.equal(isMovableModule({ id: 'shop-1', type: 'shop', x: 1, y: 1, z: 0, w: 4, h: 4, cfg: { kind: 'store' } }), false)
  assert.equal(isMovableModule({ id: 'booth-1', type: 'booth', x: 1, y: 1, z: 0, w: 3, h: 3, cfg: { kind: 'ticket' } }), false)
  assert.equal(isMovableModule({ id: 'track-1', type: 'track', x: 1, y: 1, z: 0, w: 6, d: 3, cfg: { line: '1', power: 'third-rail' } }), false)
  assert.equal(
    isMovableModule({ id: 'edge-1', type: 'platform-edge', x: 1, y: 1, z: 0, w: 6, cfg: { name: '1站台', line: '1', dir: 'up', side: 'left' } }),
    false,
  )
})

/* --------------------------------------------------------- the piece itself */

test('the moved piece is the same piece: id, cfg and poster all travel', () => {
  const gate = piece('gate', 2, 2, 0, 1, { door: 'fence' })
  const moved = movedModule(gate, at(6, 7, 0), 3)
  assert.equal(moved.id, gate.id)
  assert.deepEqual(moved.cfg, gate.cfg, 'the lane / fence choice is untouched')
  assert.deepEqual([moved.x, moved.y, moved.z, moved.rot], [6, 7, 0, 3])
  // The piece it came from is not mutated: the draft keeps the origin as the way home.
  assert.deepEqual([gate.x, gate.y, gate.rot], [2, 2, 1])
})

test('a moved 支柱 is the same shaft, translated', () => {
  const pillar = piece('pillar-slim', 2, 2)
  const moved = movedModule(pillar, at(6, 7, 0), 3)
  assert.equal(moved.id, pillar.id)
  assert.deepEqual(moved.cfg, pillar.cfg, 'the size and height travel with it')
  assert.deepEqual([moved.x, moved.y, moved.z, moved.rot], [6, 7, 0, 3])
  // The drop answers the placement rules: floor under the new cell, and a second
  // piece in the target cell is still an obstacle.
  assert.equal(moveDropReason(station().cells, [pillar], moved), '')
  const dug = station().cells.map((c) => (c.x === 6 && c.y === 7 && c.z === 0 ? { ...c, fill: 'void' } : c))
  assert.match(moveDropReason(dug, [pillar], movedModule(pillar, at(6, 7, 0), 0)), /地板/)
})

test('a move never collides with the copy still standing at the origin', () => {
  const tvm = piece('tvm', 2, 2)
  const modules = [tvm]
  // Dropped back on its own cell: legal, because the piece is tested by id.
  const same = moveCandidate(station().cells, modules, tvm, at(2, 2, 0), 0)
  assert.equal(same.reason, '', 'a piece never blocks itself')
  // And a second piece in the target cell is still an obstacle.
  const other = piece('vending', 5, 5)
  assert.notEqual(moveCandidate(station().cells, [tvm, other], tvm, at(5, 5, 0), 0).reason, '')
})

/* ------------------------------------------------- the run's own world cells */

test('a run is re-laid where it is dropped: a 扶梯 keeps its direction', () => {
  const run = piece('escalator', 2, 3)
  assert.deepEqual([run.from, run.to], [{ x: 2, y: 3, z: 0 }, { x: 2, y: 12, z: 5 }], 'the rig needs a run along +y')
  const moved = movedModule(run, at(5, 2, 0), 0)
  assert.deepEqual([moved.from, moved.to], [{ x: 5, y: 2, z: 0 }, { x: 5, y: 11, z: 5 }], 'the whole run travels with the base')
  // R turns the run about its **base cell**: the upper landing swings with it, and the
  // travel direction (a setting of its own) is untouched.
  const turned = movedModule(run, at(5, 2, 0), 1)
  assert.deepEqual([turned.from, turned.to], [{ x: 5, y: 2, z: 0 }, { x: 14, y: 2, z: 5 }])
  assert.deepEqual(turned.cfg, run.cfg, 'a turn is not a direction change')
  // A down escalator reads its `from`/`to` the other way round and moves the same way.
  const down = piece('escalator', 2, 3, 0, 0, { dir: 'down' })
  const downMoved = movedModule(down, at(5, 2, 0), 0)
  assert.deepEqual([downMoved.from, downMoved.to], [{ x: 5, y: 11, z: 5 }, { x: 5, y: 2, z: 0 }])
})

test('a moved 楼梯 is exactly the stair the factory would build at its new cell', () => {
  // Every shape and size, turned to every other rotation: what a move lays is the piece
  // itself, re-laid — the same flights the builder makes for that cell and that turn.
  for (const style of ['straight', 'right90', 'left90', 'right180', 'left180']) {
    for (const size of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE, STAIR_WIDTH_TRIPLE]) {
      const drawn = piece(`stair-${style}`, 2, 3, 0, 0, { width: size })
      for (const rot of [1, 2, 3]) {
        const fresh = piece(`stair-${style}`, 4, 5, 0, rot, { width: size })
        const moved = movedModule(drawn, at(4, 5, 0), rot)
        const where = `${style} ${size} m → rot ${rot}`
        assert.deepEqual([moved.from, moved.to], [fresh.from, fresh.to], `${where}: the landings`)
        assert.deepEqual(moved.cfg.flights, fresh.cfg.flights, `${where}: every flight of the turn`)
        assert.equal(moved.cfg.width, fresh.cfg.width, `${where}: the run's own width`)
        assert.equal(moved.id, drawn.id, `${where}: it is still the same piece`)
      }
    }
  }
  // The 1 × 1 楼梯块 is laid on its own axes (`rotateLocal`), not the flight axes.
  const block = piece('stair-block', 2, 3, 0, 0, { width: 0.5 })
  for (const rot of [1, 2, 3]) {
    const fresh = piece('stair-block', 4, 5, 0, rot, { width: 0.5 })
    const moved = movedModule(block, at(4, 5, 0), rot)
    assert.deepEqual([moved.from, moved.to], [fresh.from, fresh.to], `a 楼梯块 turned to rot ${rot}`)
  }
})

test('a piece that was never on the block grid keeps the run it has', () => {
  // An older, off-grid 1.6 m 双跑楼梯: a move re-lays the flights it *has* — turned, never
  // rebuilt from the current sizes — so it keeps its own width and its own slide.
  const legacy = {
    id: 'stair-1',
    type: 'stair',
    x: 0,
    y: 0,
    z: 0,
    rot: 0,
    from: { x: 0, y: 0, z: 0 },
    to: { x: 0, y: 0, z: 5 },
    cfg: { width: 1.6, style: 'straight', flights: [{ from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 6, z: 5 } }] },
  }
  const moved = movedModule(legacy, at(2, 3, 0), 1)
  assert.equal(moved.cfg.width, 1.6, 'the width it was built with is not rewritten')
  assert.deepEqual(moved.cfg.flights, [{ from: { x: 2, y: 3, z: 0 }, to: { x: 8, y: 3, z: 5 } }])
})

test('a run is refused only where its own lower base has no floor', () => {
  // An escalator climbs a whole storey, but the drop needs floor under its lower
  // base alone: the upper landing is carved on placement, so the slab at z = 4 is
  // never asked for. The verdict is the placement verdict, so the notice is the
  // placement notice.
  const esc = piece('escalator', 2, 2)
  assert.equal(moveDropReason(station().cells, [esc], movedModule(esc, at(6, 4, 0), 0)), '', 'the upper landing is carved, not required')
  // Dig the base out and the same drop is refused for want of floor.
  const dug = station().cells.map((c) => (c.x === 6 && c.y === 4 && c.z === 0 ? { ...c, fill: 'void' } : c))
  assert.match(moveDropReason(dug, [esc], movedModule(esc, at(6, 4, 0), 0)), /地板/)
})

/* ------------------------------------------------------------ the drop rules */

test('a drop needs floor under every cell the piece stands on', () => {
  const cells = station().cells
  const gate = piece('gate', 2, 2)
  assert.equal(moveDropReason(cells, [gate], movedModule(gate, at(4, 4, 0), 0)), '')
  // The street is infinite, so "off the slab" is now a storey with no ground:
  // the same drop one storey up is refused, and the reason says which rule fired.
  const void_ = movedModule(gate, at(40, 40, 4), 0)
  assert.match(moveDropReason(cells, [gate], void_), /地板/)
  // A 2 m 座椅 needs both of its cells: one of them a dug hole is not enough.
  const bench = piece('bench-steel-2', 2, 2)
  assert.equal(bench.w, 2)
  const half = [...station().cells.filter((c) => !(c.x === 4 && c.y === 3)), { x: 4, y: 3, z: 0, fill: 'void' }]
  assert.match(moveDropReason(half, [bench], movedModule(bench, at(3, 3, 0), 0)), /地板/)
})

test('a drop is refused on a track bed and where equipment already stands', () => {
  const gate = piece('gate', 2, 2)
  const bed = station().cells.map((c) => (c.x === 6 && c.y === 6 ? { ...c, finish: { top: 'floor.track' } } : c))
  assert.equal(moveDropReason(bed, [gate], movedModule(gate, at(6, 6, 0), 0)), '轨道上不能放置设备')
  const other = piece('vending', 7, 7)
  assert.match(moveDropReason(station().cells, [gate, other], movedModule(gate, at(7, 7, 0), 0)), /已有设备/)
  assert.match(moveDropReason(station().cells, [gate, other], movedModule(gate, at(7, 7, 0), 0)), /自动售货机/)
})

test('a 指示牌 is refused without a ceiling and moves under one', () => {
  const sign = piece('sign', 3, 3)
  assert.match(moveDropReason(station().cells, [sign], movedModule(sign, at(3, 3, 0), 0)), /天花板/)
  const cells = station([ceilingSlab]).cells
  assert.equal(moveDropReason(cells, [sign], movedModule(sign, at(3, 3, 0), 0)), '')
  // The slab is one column wide: a cell away it is open sky again.
  assert.match(moveDropReason(cells, [sign], movedModule(sign, at(4, 3, 0), 0)), /天花板/)
})

test('a 广告牌 turns to face its wall, and needs one', () => {
  // A wall course behind the panel: the neighbour one storey up, on the −y side,
  // which is the face a rot-0 panel bolts to.
  const wall = { x: 5, y: 4, z: 1, fill: 'solid', tags: ['wall'] }
  const cells = station([wall]).cells
  const board = piece('billboard-wide', 5, 5)
  const { module: faced, reason } = moveCandidate(cells, [board], board, at(5, 5, 0), 2)
  assert.equal(reason, '', 'a panel with a backing wall drops')
  assert.equal(faced.rot, 0, 'and it is turned to the wall it can actually hang on')
  // No wall anywhere near: the panel has nothing to bolt to.
  assert.match(moveCandidate(station().cells, [board], board, at(5, 5, 0), 0).reason, /墙/)
})

test('a 广告牌 may hang over the track, where there is no floor in front of the wall', () => {
  // The station wall across the rails, with nothing but track bed in front of it.
  const cells = station([{ x: 5, y: 4, z: 1, fill: 'solid', tags: ['wall'] }]).cells.filter(
    (c) => !(c.x === 5 && c.y === 5),
  )
  const board = piece('billboard-wide', 5, 5)
  assert.equal(moveDropReason(cells, [board], movedModule(board, at(5, 5, 0), 0)), '', 'the wall is the whole requirement')
})

test('the 移动 ghost takes the wall the camera is looking at, on the 基准高度 grid', () => {
  // `MoveController` is the one caller holding both the station's own grid base and
  // the camera, and a carried wall panel is aimed by them (`moveAnchorAt` +
  // `moveCandidate`) — so the piece in the air is the piece the drop would make.
  // The wall is a plain block, hit on its south face, two metres up a wall column:
  // the panel stands in front of that face on the storey floor, and **which** of
  // the two walls beside it backs the panel is the view's answer, not the carried
  // turn's (which named the wall at the cell the piece came from).
  const cells = [
    { x: 0, y: 0, z: 6, fill: 'solid' },
    { x: 0, y: 1, z: 7, fill: 'solid' },
    { x: 0, y: 1, z: 8, fill: 'solid' },
    { x: 1, y: 0, z: 7, fill: 'solid' },
  ]
  const board = piece('billboard-wide', 0, 0, 5)
  useStore.setState({
    station: toState({ name: '移动测试', seed: 1, levelBase: 1, cells, modules: [board], lines: [] }),
    moveDraft: null,
    selected: null,
    past: [],
    future: [],
    notice: null,
    version: 0,
  })
  let aim = [0, -1] // the eye south of the piece: the view looks north, at the wall column
  let preview = null
  const scene = { setModulePreview: (mod) => { preview = mod }, setCursor: () => {}, setCollisionHighlight: () => {} }
  const tool = new MoveController({
    scene: () => scene,
    facing: () => aim,
    hover: { current: { cell: [0, 1, 8], place: [0, 0, 8], solid: true, point: [0.5, 1] } },
    drag: { current: null },
  })
  st().liftModule(board.id)
  tool.refreshHover()
  assert.deepEqual([preview.x, preview.y, preview.z], [0, 0, 6], 'the ghost stands in front of the face, on the shifted storey floor')
  assert.equal(preview.rot, 2, 'and hangs on the wall the camera is looking at')
  // Orbiting around the tile re-aims it: the same hover, the same carried piece.
  aim = [-1, 0] // the eye west of the piece: the view looks east
  tool.refreshHover()
  assert.equal(preview.rot, 1, 'the east wall, which the camera now faces')
  assert.deepEqual([preview.x, preview.y, preview.z], [0, 0, 6], 'the stand cell does not move with the view')
  // A carried **玻璃板** follows the course it is aimed at, exactly as a fresh placement
  // does (`wallMountFollowsCourse`): its top course stays at the aimed height
  // rather than dropping to the storey floor because there is no block above it.
  const panel = piece('glass-1x1', 0, 0, 5)
  useStore.setState({
    station: toState({ name: '移动测试', seed: 1, levelBase: 1, cells: [...cells, { x: 0, y: 1, z: 7, fill: 'solid' }, { x: 0, y: 1, z: 10, fill: 'solid' }], modules: [panel], lines: [] }),
    moveDraft: null,
    past: [],
    future: [],
    notice: null,
    version: 0,
  })
  tool.ctx.hover.current = { cell: [0, 1, 8], place: [0, 0, 8], solid: true, point: [0.5, 1] }
  aim = [0, -1]
  st().liftModule(panel.id)
  tool.refreshHover()
  assert.deepEqual([preview.x, preview.y, preview.z], [0, 0, 7], 'the carried pane hangs over the course it is aimed at')
  assert.equal(preview.rot, 2, 'on the wall the camera is looking at')
})

/* ------------------------------------------------------- putting it back */

test('replaceEquipment swaps the piece in place, keeping the list order', () => {
  const a = piece('gate', 1, 1)
  const b = piece('tvm', 2, 2)
  const c = piece('bin', 3, 3)
  const before = flat([a, b, c])
  const after = replaceEquipment(before, movedModule(b, at(8, 8, 0), 1))
  assert.deepEqual(after.modules.map((m) => m.id), ['gate-1', 'tvm-1', 'bin-1'], 'the order is untouched')
  assert.deepEqual([after.modules[1].x, after.modules[1].y, after.modules[1].rot], [8, 8, 1])
  assert.equal(after.modules[0], before.modules[0], 'the pieces around it are the same objects')
  // An unknown id changes nothing at all, so a stale commit is inert.
  assert.equal(replaceEquipment(before, { ...b, id: 'gone' }), before)
})

test('a moved 楼梯 leaves no landing block behind: the turn is the model, and a legacy block travels', () => {
  // The landing between a turn's two flights is the **stair's** walkable node, drawn by
  // its own model and handed to the graph as a virtual cell. A placement therefore lays
  // no block, and a move has no floor to carry; a save made before that rule still
  // carries the block the old builder laid, and moving its stair takes it away.
  const cells = []
  for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) for (const z of [-5, 0]) cells.push({ x, y, z, fill: 'solid' })
  const base = state(cells, [])
  const has = (s, p) => s.cells.some((c) => c.x === p.x && c.y === p.y && c.z === p.z)
  for (const [width, lanes] of [[STAIR_WIDTH_NARROW, 1], [STAIR_WIDTH_DOUBLE, 2]]) {
    const stair = piece('stair-right90', 2, 2, -5, 0, { width })
    const landing = stairTurnCells(stair)
    assert.equal(landing.length, lanes * lanes, `a ${lanes}-lane 90° turn lands on its ${lanes} × ${lanes} square`)
    const placed = addEquipment(base, stair)
    for (const p of landing) assert.ok(!has(placed, p), `the landing at ${p.x},${p.y},${p.z} was laid as a block`)

    const moved = moveEquipment(placed, movedModule(stair, at(4, 2, -5), 0))
    assert.equal(moved.modules.length, 1, 'the stair is still one piece')
    assert.deepEqual([moved.modules[0].x, moved.modules[0].y], [4, 2])
    for (const p of landing) assert.ok(!has(moved, p), `the old landing ${p.x},${p.y},${p.z} was left behind`)
    const now = stairTurnCells(moved.modules[0])
    assert.equal(now.length, lanes * lanes, 'the new landing is the same square')
    for (const p of now) assert.ok(!has(moved, p), `the new landing ${p.x},${p.y},${p.z} was laid as a block`)

    // A legacy save: the old builder laid the landing as a block. The move takes it out
    // with the stair, and lays none at the new cell either.
    const legacy = { ...placed, cells: [...placed.cells, ...landing.map((p) => ({ ...p, fill: 'solid' }))] }
    const movedLegacy = moveEquipment(legacy, movedModule(stair, at(4, 2, -5), 0))
    for (const p of landing) assert.ok(!has(movedLegacy, p), `the legacy landing ${p.x},${p.y},${p.z} was left behind`)
    for (const p of now) assert.ok(!has(movedLegacy, p), `the moved legacy stair laid a landing block at ${p.x},${p.y},${p.z}`)
  }
  // The floor the run climbs through is re-carved at its new cell, and the opening it
  // leaves behind stays open — exactly what 删除 leaves, since a run may be swept in
  // banks already (`sweep.ts`). The 方块 tool may fill it: it is no longer reserved.
  const narrow = piece('stair-right90', 2, 2, -5)
  assert.ok(has(moveEquipment(addEquipment(base, narrow), movedModule(narrow, at(4, 2, -5), 0)), { x: 2, y: 2, z: -5 }), 'the floor it stood on is floor, not the stair’s')
})

test('a moved 扶梯 carves its new opening', () => {
  const cells = []
  for (let x = 0; x < 14; x++) for (let y = 0; y < 14; y++) for (const z of [0, 4]) cells.push({ x, y, z, fill: 'solid' })
  const esc = piece('escalator', 2, 2)
  const placed = addEquipment(state(cells, []), esc)
  const open = (s, x, y, z) => !s.cells.some((c) => c.x === x && c.y === y && c.z === z)
  assert.ok(open(placed, 2, 7, 4), 'the slab the run climbs through was not carved')
  assert.ok(!open(placed, 2, 11, 4), 'the upper landing is kept as the run’s node')

  const moved = moveEquipment(placed, movedModule(esc, at(6, 2, 0), 0))
  assert.equal(moved.modules.length, 1)
  assert.deepEqual([moved.modules[0].from, moved.modules[0].to], [{ x: 6, y: 2, z: 0 }, { x: 6, y: 11, z: 5 }])
  assert.ok(open(moved, 6, 7, 4), 'the opening at the new cell was not carved')
  assert.ok(!open(moved, 6, 11, 4), 'the new upper landing is kept')
  assert.ok(open(moved, 2, 7, 4), 'the run it came from leaves its opening behind, as a delete does')
})

/* ---------------------------------------------------------- the store's lift */

/** Put a station in the store with no undo history, as a fresh load leaves it. */
function load(cells, modules, rest = {}) {
  useStore.setState({
    station: state(cells, modules),
    moveDraft: null,
    selected: null,
    past: [],
    future: [],
    notice: null,
    version: 0,
    ...rest,
  })
}

const st = () => useStore.getState()
const held = (id) => st().station.modules.find((m) => m.id === id)

test('lifting a piece is not an edit: it stays in the document and off the undo stack', () => {
  const gate = piece('gate', 2, 2, 0, 1, { door: 'fence' })
  load(station().cells, [gate])
  st().liftModule('gate-1')
  const d = st().moveDraft
  assert.ok(d, 'the piece is in the air')
  assert.equal(d.module.id, 'gate-1')
  assert.equal(d.rot, 1, 'it is carried at the rotation it was placed with')
  assert.equal(d.at, null, 'and it is not aimed anywhere yet')
  assert.ok(held('gate-1'), 'the document still holds it')
  assert.equal(st().past.length, 0, 'nothing to undo')
  assert.equal(st().version, 0, 'and nothing has changed')
})

test('the lift is a state of the piece, not a tool', () => {
  // There is no 移动 tool: the 信息 card lifts the selected piece, so the lift has to
  // work whatever tool happens to be active — and must not change it, or the player
  // would be dropped out of the mode they were building in.
  for (const tool of ['select', 'block', 'wall', 'delete', 'module', 'paint', 'zone', 'rail', 'tunnel']) {
    load(station().cells, [piece('tvm', 4, 4)], { tool })
    st().liftModule('tvm-1')
    assert.ok(st().moveDraft, `${tool}: the piece comes up`)
    assert.equal(st().tool, tool, `${tool}: and the tool is untouched`)
    st().cancelMove()
  }
})

test('the pieces a move may not touch are refused, with the reason the player needs', () => {
  // A 电梯 is the structural piece still refused: its landings are grown a storey at a
  // time without ever asking for floor, so no single verdict can judge a moved shaft.
  load(station().cells, [piece('lift', 2, 2), piece('exit', 6, 6, 0)])
  st().liftModule('lift-1')
  assert.equal(st().moveDraft, null)
  assert.match(st().notice, /不能移动/)
})

test('cancelling puts the piece back: no commit, no undo entry, no change', () => {
  const gate = piece('gate', 2, 2)
  load(station().cells, [gate])
  st().liftModule('gate-1')
  st().aimMove(at(8, 8, 0), movedModule(gate, at(8, 8, 0), 0), '')
  st().cancelMove()
  assert.equal(st().moveDraft, null)
  assert.equal(st().notice, '已放回原位')
  assert.deepEqual([held('gate-1').x, held('gate-1').y], [2, 2], 'exactly where it came from')
  assert.equal(st().past.length, 0)
  assert.equal(st().version, 0)
})

test('confirming drops it where it is aimed, as one undoable commit', () => {
  const gate = piece('gate', 2, 2, 0, 1, { door: 'fence' })
  load(station().cells, [gate])
  const before = st().version
  st().liftModule('gate-1')
  const { module: candidate, reason } = moveCandidate(st().station.cells, st().station.modules, gate, at(9, 7, 0), 1)
  assert.equal(reason, '')
  st().aimMove(at(9, 7, 0), candidate, reason)
  st().confirmMove()
  assert.equal(st().moveDraft, null, 'the piece is down')
  assert.deepEqual([held('gate-1').x, held('gate-1').y, held('gate-1').rot], [9, 7, 1])
  assert.deepEqual(held('gate-1').cfg, gate.cfg, 'its lane / fence choice came with it')
  assert.equal(st().past.length, 1, 'one commit, so one Ctrl+Z')
  assert.ok(st().version > before, 'the station was rebuilt')
  st().undo()
  assert.deepEqual([held('gate-1').x, held('gate-1').y], [2, 2], 'and undo puts it back')
})

test('a run’s move is one commit, and undo restores its position without landing filler', () => {
  // Two slabs, one five-metre storey apart. The stair owns its intermediate platform;
  // no legacy landing voxel is inserted or migrated by move/undo.
  const cells = []
  for (let x = 0; x < 12; x++) for (let y = 0; y < 12; y++) for (const z of [-5, 0]) cells.push({ x, y, z, fill: 'solid' })
  const stair = piece('stair-right90', 2, 2, -5)
  const placed = addEquipment(state(cells, []), stair)
  load(placed.cells, placed.modules)
  const has = (p) => st().station.cells.some((c) => c.x === p.x && c.y === p.y && c.z === p.z)
  const landing = stairTurnCells(stair)[0]
  assert.ok(!has(landing), 'the stair turn does not need an extra landing block')

  st().liftModule(stair.id)
  const aim = at(4, 2, -5)
  const { module: candidate, reason } = moveCandidate(st().station.cells, st().station.modules, held(stair.id), aim, 0)
  assert.equal(reason, '', 'a stair moves onto floor like any other piece')
  st().aimMove(aim, candidate, reason)
  st().confirmMove()
  assert.equal(st().moveDraft, null, 'the stair is down')
  assert.deepEqual([held(stair.id).x, held(stair.id).y], [4, 2])
  assert.ok(!has(landing), 'the old half-landing went with it')
  const newLanding = stairTurnCells(held(stair.id))[0]
  assert.ok(!has(newLanding), 'and the stair lays no new landing block')
  assert.equal(st().past.length, 1, 'one commit, so one Ctrl+Z')

  st().undo()
  assert.deepEqual([held(stair.id).x, held(stair.id).y], [2, 2], 'and undo puts the run back')
  assert.ok(!has(landing), 'undo restores the stair without adding landing filler')
  assert.ok(!has(newLanding), 'and without one at its new cell')
})

test('a 指示牌 keeps its printed boards through a move', () => {
  const sign = piece('sign', 3, 3)
  const boards = { front: sign.cfg.front.map((c) => ({ ...c })), back: sign.cfg.back.map((c) => ({ ...c })) }
  load(station(ceilingRun).cells, [sign])
  st().liftModule('sign-1')
  const { module: candidate, reason } = moveCandidate(st().station.cells, st().station.modules, sign, at(4, 3, 0), 0)
  assert.equal(reason, '')
  st().aimMove(at(4, 3, 0), candidate, reason)
  st().confirmMove()
  const after = held('sign-1')
  assert.deepEqual([after.x, after.y], [4, 3])
  assert.deepEqual({ front: after.cfg.front, back: after.cfg.back }, boards, 'the text is the same text')
})

/* ------------------------------------------------------- floor vinyl anchors */

const doorLine = { id: '5', name: '5号线', colour: '#c8102e', stock: 'L', cars: 6, modelScale: 0.98 }

/** A 40 m screen run, its platform floor and one authored vinyl strip. */
function platform(mark) {
  const cells = []
  for (let x = 0; x < 40; x++) for (let y = 0; y < 4; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  const edge = { id: 'edge-1', type: 'platform-edge', x: 0, y: 0, z: 0, w: 40, rot: 0, cfg: { name: '站台门', line: '5', dir: 'up', side: 'left', psd: 'full' } }
  const stale = { id: 'mark-1', type: 'floor-mark', x: 3, y: 0, z: 0, rot: 2, cfg: { variant: 'boarding', edgeId: 'edge-1', offset: { x: 0.9, y: 0.3 } } }
  return { cells, modules: [edge, mark ?? stale], lines: [doorLine] }
}

const doorsOn = (line, width) => doorRunOffsets(line, width).filter((x) => x > 3 && x < 37)

test('a carried boarding strip re-snaps to the doorway under the pointer', () => {
  const { cells, modules, lines } = platform()
  const door = doorsOn(doorLine, 40)[3]
  const aim = at(Math.floor(door), 0, 0)
  const { module: candidate, reason } = moveCandidate(cells, modules, modules[1], aim, 0, undefined, undefined, lines)
  assert.equal(reason, '', 'the screen still takes its vinyl')
  assert.equal(candidate.cfg.edgeId, 'edge-1')
  const b = floorDecorBounds(candidate)
  assert.ok(Math.abs((b.x0 + b.x1) / 2 - door) < 1e-9, 'the ink centres on the drawn opening')
  assert.ok(Math.abs((b.y0 + b.y1) / 2 - 0.52) < 1e-9, 'and keeps its stand-off from the screen')
  assert.notDeepEqual(candidate.cfg.offset, modules[1].cfg.offset, 'the old spot’s sub-cell anchor is gone')
})

test('a carried sticker dropped away from every doorway lands on the aimed cell', () => {
  const { cells, modules, lines } = platform()
  const { module: away, reason } = moveCandidate(cells, modules, modules[1], at(20, 3, 0), 0, undefined, undefined, lines)
  assert.equal(reason, '')
  assert.equal(away.cfg.edgeId, undefined, 'no doorway claimed')
  assert.equal(away.cfg.offset, undefined, 'and no stale sub-cell anchor')
  const b = floorDecorBounds(away)
  assert.ok(Math.abs((b.x0 + b.x1) / 2 - 21.5) < 1e-9, 'the ink sits under the pointer, not a metre off')
  assert.ok(Math.abs((b.y0 + b.y1) / 2 - 3.5) < 1e-9)
})

test('the 移动 commit lands the doorway the ghost showed, including a stale strip dropped in place', () => {
  const probe = platform()
  const door = doorsOn(doorLine, 40)[2]
  const stale = { ...probe.modules[1], x: Math.floor(door), cfg: { variant: 'boarding', edgeId: 'edge-1', offset: { x: 0.4, y: 0.35 } } }
  const { cells, modules, lines } = platform(stale)
  useStore.setState({
    station: toState({ name: '移动测试', seed: 1, cells, modules, lines: lines.map((l) => ({ ...l })) }),
    moveDraft: null, selected: null, past: [], future: [], notice: null, version: 0,
  })
  const aim = at(stale.x, stale.y, stale.z)
  st().liftModule('mark-1')
  const { module: candidate, reason } = moveCandidate(st().station.cells, st().station.modules, held('mark-1'), aim, 0, undefined, undefined, st().station.lines)
  assert.equal(reason, '')
  st().aimMove(aim, candidate, reason)
  st().confirmMove()
  assert.equal(st().moveDraft, null, 'the piece is down')
  const after = held('mark-1')
  assert.equal(after.cfg.edgeId, 'edge-1')
  assert.deepEqual(after.cfg.offset, candidate.cfg.offset, 'the committed ink is the ghost’s ink')
  assert.ok(Math.abs((floorDecorBounds(after).x0 + floorDecorBounds(after).x1) / 2 - door) < 1e-9)
  assert.equal(st().past.length, 1, 're-aligning the stale strip in place is one commit')
})

test('aimMove refreshes moveDraft when only the floor-mark snap anchor changes in the same cell', () => {
  const { cells, modules, lines } = platform()
  const door = doorsOn(doorLine, 40)[2]
  const aim = at(Math.floor(door), 0, 0)
  useStore.setState({
    station: toState({ name: '移动测试', seed: 1, cells, modules, lines: lines.map((l) => ({ ...l })) }),
    moveDraft: null, selected: null, past: [], future: [], notice: null, version: 0,
  })
  st().liftModule('mark-1')
  const unsnapped = { ...held('mark-1'), x: aim.x, y: aim.y, z: aim.z, rot: 2, cfg: { variant: 'boarding' } }
  const snapped = moveCandidate(st().station.cells, st().station.modules, held('mark-1'), aim, 2, undefined, undefined, st().station.lines).module
  st().aimMove(aim, unsnapped, '')
  assert.equal(st().moveDraft?.candidate?.cfg?.edgeId, undefined)
  st().aimMove(aim, snapped, '')
  assert.equal(st().moveDraft?.candidate?.cfg?.edgeId, 'edge-1')
  assert.deepEqual(st().moveDraft?.candidate?.cfg?.offset, snapped.cfg.offset)
})

test('what lands is the live piece, not a snapshot taken at the lift', () => {
  const sign = piece('sign', 3, 3)
  load(station(ceilingRun).cells, [sign])
  st().liftModule('sign-1')
  // The boards are edited (as the board editor does) while the sign is in the air.
  const edited = held('sign-1')
  const nextFront = edited.cfg.front.map((c, i) => (i === 0 ? { ...c, x: c.x + 0.25 } : c))
  useStore.setState({
    station: {
      ...st().station,
      modules: st().station.modules.map((m) => (m.id === 'sign-1' ? { ...m, cfg: { ...m.cfg, front: nextFront } } : m)),
    },
  })
  const { module: candidate, reason } = moveCandidate(st().station.cells, st().station.modules, held('sign-1'), at(4, 3, 0), 0)
  assert.equal(reason, '')
  st().aimMove(at(4, 3, 0), candidate, reason)
  st().confirmMove()
  assert.deepEqual(held('sign-1').cfg.front, nextFront, 'the move does not reprint the sign')
})

test('a refused drop keeps the piece in the air and says why', () => {
  load(station().cells, [piece('gate', 2, 2), piece('vending', 6, 6)])
  st().liftModule('gate-1')
  const blocked = moveCandidate(st().station.cells, st().station.modules, held('gate-1'), at(6, 6, 0), 0)
  assert.notEqual(blocked.reason, '')
  st().aimMove(at(6, 6, 0), blocked.module, blocked.reason)
  st().confirmMove()
  assert.ok(st().moveDraft, 'still in the air')
  assert.equal(st().notice, blocked.reason)
  assert.deepEqual([held('gate-1').x, held('gate-1').y], [2, 2])
  assert.equal(st().past.length, 0)
  // With no aim at all, ✓ has nothing to do but say so.
  st().aimMove(null, null, '')
  st().confirmMove()
  assert.ok(st().moveDraft)
  assert.match(st().notice, /指针/)
})

test('a drop that changes nothing is not an edit, but a turn in place is', () => {
  load(station().cells, [piece('tvm', 4, 4, 0, 0)])
  st().liftModule('tvm-1')
  const same = moveCandidate(st().station.cells, st().station.modules, held('tvm-1'), at(4, 4, 0), 0)
  st().aimMove(at(4, 4, 0), same.module, same.reason)
  st().confirmMove()
  assert.equal(st().moveDraft, null)
  assert.equal(st().notice, '位置没变')
  assert.equal(st().past.length, 0, 'nothing was committed')

  st().liftModule('tvm-1')
  st().rotateMove()
  assert.equal(st().moveDraft.rot, 3, 'R turns it a quarter clockwise')
  const turned = moveCandidate(st().station.cells, st().station.modules, held('tvm-1'), at(4, 4, 0), st().moveDraft.rot)
  st().aimMove(at(4, 4, 0), turned.module, turned.reason)
  st().confirmMove()
  assert.equal(held('tvm-1').rot, 3, 'the same cell, a new rotation: a real move')
  assert.equal(st().past.length, 1)
})

test('the aim is pushed back only when it really changed', () => {
  load(station().cells, [piece('gate', 2, 2)])
  st().liftModule('gate-1')
  const one = moveCandidate(st().station.cells, st().station.modules, held('gate-1'), at(5, 5, 0), 0)
  st().aimMove(at(5, 5, 0), one.module, one.reason)
  const draft = st().moveDraft
  st().aimMove(at(5, 5, 0), one.module, one.reason)
  assert.equal(st().moveDraft, draft, 'the same answer is not a new state')
  st().aimMove(at(6, 5, 0), one.module, one.reason)
  assert.notEqual(st().moveDraft, draft, 'a new cell is')
})

test('opening the board editor puts a sign in the air back down', () => {
  load(station([ceilingSlab]).cells, [piece('sign', 3, 3)])
  st().liftModule('sign-1')
  assert.ok(st().moveDraft)
  st().openSignEditor('sign-1')
  assert.equal(st().moveDraft, null, 'the editor composes against the station, not against a ghost')
  st().closeSignEditor()
})

test('the rail’s 自定义 composer also puts a lifted piece back', () => {
  // The composer is the other way into the board editor and takes the keyboard the
  // same way. Its ✓ is `Enter` (`SignEditor.tsx`), and the viewport reads `Enter` as
  // the move's 确认 (`Viewport.tsx`) — so a lift left standing was dropped behind the
  // modal by one keypress, a real edit with the editor up.
  load(station().cells, [piece('gate', 2, 2)])
  st().liftModule('gate-1')
  assert.ok(st().moveDraft, 'the piece is in the air')
  st().openSignComposer()
  assert.equal(st().signComposing, true)
  assert.equal(st().moveDraft, null, 'the composer takes the keyboard, so the lift goes back first')
  const past = st().past.length
  st().confirmMove()
  assert.equal(st().past.length, past, 'Enter in the composer must not commit a move behind it')
  assert.deepEqual([held('gate-1').x, held('gate-1').y], [2, 2], 'the piece never left its cell')
})

test('a piece that vanished under the lift is not dropped back into being', () => {
  load(station().cells, [piece('gate', 2, 2)])
  st().liftModule('gate-1')
  const aim = moveCandidate(st().station.cells, st().station.modules, held('gate-1'), at(5, 5, 0), 0)
  st().aimMove(at(5, 5, 0), aim.module, aim.reason)
  // An undo (or a load) takes the piece away while it is in the air.
  useStore.setState({ station: { ...st().station, modules: [] } })
  st().confirmMove()
  assert.equal(st().moveDraft, null)
  assert.match(st().notice, /不存在/)
  assert.equal(st().station.modules.length, 0)
})

test('the move tool picks up trees, cancels, drops on lawns, and preserves undo/redo', () => {
  const tree = piece('tree', 2, 2), lawn = piece('lawn', 5, 5), bin = piece('bin', 7, 7)
  load(station().cells, [tree, lawn, bin], { tool: 'move' })
  let ghost = null
  const scene = { setModulePreview: m => { ghost = m }, setCursor() {}, setCollisionHighlight() {} }
  const tool = new MoveController({ scene: () => scene, pickModule: () => tree.id, facing: () => undefined, hover: { current: null }, drag: { current: null } })
  const event = (x, y, button = 0) => ({ clientX: x * 20, clientY: y * 20, button, hit: { cell: [x, y, 0], place: [x, y, 1], solid: true, point: [x + .5, y + .5, 1] }, preventDefault() {} })
  assert.equal(isMovableModule(tree), true, 'both the move tool and inspector enable trees')
  tool.onDown(event(2, 2))
  assert.equal(st().moveDraft.module.id, tree.id)
  assert.equal(st().past.length, 0)
  tool.onDown(event(2, 2, 2))
  assert.equal(st().moveDraft, null)
  assert.deepEqual(held(tree.id), tree)
  assert.equal(st().past.length, 0)
  tool.onDown(event(2, 2))
  tool.onMove(event(7, 7))
  assert.ok(st().moveDraft.reason, 'occupied destinations still refuse the drop')
  tool.onMove(event(5, 5))
  assert.equal(ghost.type, 'tree')
  assert.equal(st().moveDraft.reason, '')
  assert.equal(outdoorSurfaceLift(st().station.modules, st().moveDraft.candidate), .1)
  tool.onDown(event(5, 5))
  assert.equal(st().moveDraft, null)
  assert.deepEqual([held(tree.id).x, held(tree.id).y], [5, 5])
  assert.deepEqual(held(tree.id).cfg, tree.cfg)
  assert.equal(st().past.length, 1)
  st().undo()
  assert.deepEqual([held(tree.id).x, held(tree.id).y], [2, 2])
  st().redo()
  assert.deepEqual([held(tree.id).x, held(tree.id).y], [5, 5])
})


test('a urinal moves to a supported wall and refuses an unsupported drop', () => {
  const fixture = createModule('urinal', 3, 3, 0, 'urinal')
  assert.ok(isMovableModule(fixture))
  const cells = station([1, 2].map(z => ({ x: 5, y: 4, z, fill: 'solid', tags: ['wall'] }))).cells
  const { module: moved, reason } = moveCandidate(cells, [fixture], fixture, at(5, 5, 0), 2)
  assert.equal(reason, '')
  assert.equal(moved.rot, 0)
  assert.equal(moved.id, fixture.id)
  assert.notEqual(moveCandidate(station().cells, [fixture], fixture, at(5, 5, 0), 0).reason, '')
})

test('moving vertical lettering commits its pillar target and can return to a wall', async () => {
  const { calligraphyOnPillar } = await import('../src/sim/placement.ts')
  const pillar = createModule('pillar-thick', 4, 4, 0, 'pillar')
  const source = piece('calligraphy-kai-v', 1, 1, 0, 0)
  const cells = [1, 2, 3].map(z => ({ x: 1, y: 0, z, fill: 'solid' }))
  load(cells, [pillar, source], { tool: 'move' })
  st().liftModule(source.id)
  const mounted = calligraphyOnPillar(source, pillar, [4.99, 4.5, 2])
  st().aimMove(at(4, 4, 2), mounted, '')
  st().confirmMove()
  let result = st().station.modules.find(m => m.id === source.id)
  assert.deepEqual([result.x, result.y, result.z, result.rot, result.cfg.pillarId], [4, 4, 1, 3, pillar.id])
  st().liftModule(source.id)
  const wall = { ...source, cfg: { ...source.cfg } }
  st().aimMove(at(1, 1, 0), wall, '')
  st().confirmMove()
  result = st().station.modules.find(m => m.id === source.id)
  assert.deepEqual([result.x, result.y, result.z, result.rot, result.cfg.pillarId], [1, 1, 0, 0, undefined])
})

test('moving lettering up a pillar commits the metre snapped preview and preserves it on save', async () => {
  const { calligraphyOnPillar } = await import('../src/sim/placement.ts')
  const { serialize, parse } = await import('../src/persistence/save.ts')
  const pillar = createModule('pillar-thick', 4, 4, 0, 'pillar')
  pillar.cfg.height = 6
  const source = calligraphyOnPillar(piece('calligraphy-kai-v', 0, 0, 0, 0), pillar, [4.5, 4.99, 1.2])
  load([], [pillar, source], { tool: 'move' })
  st().liftModule(source.id)
  let ghost, blocked
  const tool = new MoveController({ scene: () => ({ setModulePreview(m, b) { ghost = m; blocked = b }, setCursor() {}, setCollisionHighlight() {}, setHoverHighlight() {} }), facing: () => [0, -1], hover: { current: null }, drag: { current: null } })
  const hit = { cell: [4, 4, 3], place: [4, 4, 3], solid: true, moduleId: pillar.id, point: [4.5, 4.99, 3.4] }
  tool.onMove({ clientX: 10, clientY: 10, button: 0, hit, preventDefault() {} })
  assert.equal(ghost.z, 2)
  assert.equal(st().moveDraft.at.z, 2, 'the info card shows the committed anchor')
  assert.equal(blocked, false)
  st().confirmMove()
  const result = st().station.modules.find(m => m.id === source.id)
  assert.equal(result.z, 2)
  assert.equal(result.cfg.pillarId, pillar.id)
  const saved = parse(serialize(st().station))
  assert.equal(saved.ok, true)
  assert.equal(saved.state.modules.find(m => m.id === source.id).z, 2)
  st().undo()
  assert.equal(st().station.modules.find(m => m.id === source.id).z, 0)
  st().redo()
  assert.equal(st().station.modules.find(m => m.id === source.id).z, 2)
})
