// B1 acceptance (PLAN.md §4): surfaces are data, and a floor finish is
// gameplay. A slow finish costs more to walk; a track bed is not a node at all;
// paint / fill / erase are immutable so undo keeps working; the mesher groups a
// chunk into one part per finish; and a stair's own walking surface can be
// finished by hand like any floor.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildGraph } from '../src/sim/station.ts'
import { FINISH_LIST, finishPaletteGroups, finishesForFace, finishOf, floorSpeed, finishMapOf, customFinishId, finishBaseId, finishDef, finishLabel, finishTint } from '../src/sim/finishes.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { buildSolidSet, meshChunk } from '../src/render/chunkMesher.ts'
import { finishMaterialProperties } from '../src/render/materials.ts'
import { buildModule } from '../src/render/models.ts'
import { STAIR_WIDTH_NARROW } from '../src/sim/stairs.ts'
import { packKey } from '../src/sim/types.ts'
import { groundWindow, PAINTED_GROUND, withGround } from '../src/sim/ground.ts'
import { StationGeometry } from '../src/app/stationGeometry.ts'
import { PaintTool } from '../src/app/tools/PaintTool.ts'
import { useStore } from '../src/app/store.ts'
import { createModule, eraseFace, eraseFaces, faceFinish, facePresent, fillSurface, paintFace, paintFaces, paintStairSurface, toData, toState } from '../src/build/model.ts'
import { stationRampSlopeCuts } from '../src/sim/openings.ts'
import { clearContactFinishes } from '../src/sim/contactFinishes.ts'

function corridor() {
  const cells = []
  for (let x = 0; x < 5; x++) cells.push({ x, y: 0, z: 0, fill: 'solid' })
  return toState({
    name: 't',
    seed: 1,
    cells,
    modules: [],
    lines: [],
  })
}

for (const finish of ['ceil.baffle-cross', 'ceil.metal-strips', 'ceil.metal-strips-cross', 'ceil.triangular-lattice', 'ceil.triangular-lattice-cross']) test(`${finish} paints the street underside beneath outdoor tiles and survives reload`, () => {
  const cells = [0, 1, 2, 3, 4].map(x => ({ x, y: 0, z: -5, fill: 'solid' }))
  cells.push({ x: 2, y: 0, z: 0, fill: 'void' }, { x: 3, y: 0, z: -1, fill: 'solid' })
  const modules = [createModule('lawn', 0, 0, 0, 'lawn'), createModule('sidewalk', 1, 0, 0, 'paving')]
  const station = toState({ name: 'Tianhe ceiling fixture', seed: 1, cells, modules, lines: [] })
  const geometry = new StationGeometry().resolve(toData(station))
  const targets = []
  const commits = []
  const tool = new PaintTool({
    scene: () => ({ setFaceGhost: (cells, face) => targets.push({ cells, face }), clearFaceGhost() {} }),
    pickModule: () => null,
    solids: () => geometry.solids,
    thins: () => geometry.thins,
    paint: { current: null },
  })
  const click = { button: 0, clientX: 0, clientY: 0, preventDefault() {},
    hit: { cell: [0, 0, 0], place: [0, 0, -1], normal: [0, 0, -1], solid: true } }
  const previous = useStore.getState()
  try {
    useStore.setState({ station, paintFinish: finish, paintMode: 'single', commit: next => commits.push(next) })
    tool.onDown(click)
    assert.deepEqual(targets.at(-1), { cells: [[0, 0, 0]], face: 'bottom' })
    tool.onUp(click)
    assert.deepEqual(commits[0].cells.filter(c => c.finish?.bottom === finish).map(c => c.x), [0])

    useStore.setState({ paintMode: 'surface' })
    tool.onDown(click)
    tool.onUp(click)
    const painted = commits[1]
    assert.deepEqual(painted.cells.filter(c => c.y === 0 && (c.x === 0 || c.x === 1) && c.finish?.bottom === finish).sort((a, b) => a.x - b.x), [0, 1].map(x => ({
      x, y: 0, z: 0, fill: 'solid', zone: 'outside', tags: [PAINTED_GROUND], finish: { bottom: finish },
    })))
    assert.equal(painted.modules, station.modules)
    assert.equal(fillSurface(painted, 0, 0, 0, 'bottom', finish), painted, 'repainting the ceiling is a no-op')
    assert.equal(paintFace(station, 0, 0, 0, 'top', finish), station, 'street-side placement rules still apply')
    assert.equal(paintFaces(station, [[2, 0, 0]], 'bottom', finish), station, 'a drag cannot fill the opening')
    assert.equal(faceFinish(painted.cells, 0, 1, 0, 'bottom'), finish, 'the underside does not need a floor below')

    const loaded = parse(serialize(painted))
    assert.equal(loaded.ok, true)
    const effective = withGround(loaded.state.cells, loaded.state.modules)
    const chunk = meshChunk(buildSolidSet(effective), finishMapOf(effective), 0, 0, 0)
    const part = chunk.parts.find(p => p.finish === finish)
    assert.ok(part?.indices.length, 'the ceiling finish survives reload and is meshed')
    for (let i = 2; i < part.normals.length; i += 3) assert.equal(part.normals[i], -1)
    if (finish === 'ceil.metal-strips' || finish === 'ceil.metal-strips-cross') {
      for (let i = 0; i < part.positions.length / 3; i++) {
        assert.equal(part.uvs[i * 2], part.positions[i * 3], 'cassette UVs span adjacent blocks')
        assert.equal(part.uvs[i * 2 + 1], part.positions[i * 3 + 1], 'cassette UVs span adjacent blocks')
      }
    }
  } finally {
    useStore.setState(previous, true)
  }
})

test('whole-surface ceiling paint follows exposed ground even where there is no floor below', () => {
  const cells = []
  for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) {
    if (x >= 2 && x <= 3 && y >= 2 && y <= 3) continue // Stairwell through the floor.
    if (x === 1 && y <= 1) continue // A notch that leads outdoors.
    cells.push({ x, y, z: -5, fill: 'solid' })
  }
  cells.push({ x: 2, y: 2, z: 0, fill: 'void' })
  cells.push({ x: 3, y: 3, z: -1, fill: 'solid' })
  for (let x = 7; x <= 9; x++) for (let y = 1; y <= 3; y++) {
    if (x !== 8 || y !== 2) cells.push({ x, y, z: -1, fill: 'solid' })
  }
  const station = toState({ name: 'Stairwell', seed: 1, cells, modules: [], lines: [] })
  const window = groundWindow(station.cells, station.modules)
  const finish = 'ceil.baffle'
  for (const [x, y] of [[4, 2], [3, 2], [window.x0, window.y0]]) {
    const painted = fillSurface(station, x, y, 0, 'bottom', finish)
    assert.equal(faceFinish(painted.cells, 3, 2, 0, 'bottom'), finish)
    assert.equal(faceFinish(painted.cells, 2, 3, 0, 'bottom'), finish)
    assert.equal(faceFinish(painted.cells, 2, 2, 0, 'bottom'), 'floor.concrete', 'an opening in the ceiling stays open')
    assert.equal(faceFinish(painted.cells, 3, 3, 0, 'bottom'), 'floor.concrete', 'a covered ceiling face stays bare')
    assert.equal(faceFinish(painted.cells, 1, 1, 0, 'bottom'), finish, 'the fill crosses a notch open to the exterior')
    assert.equal(faceFinish(painted.cells, 6, 2, 0, 'bottom'), finish, 'the connected ground extends beyond the floor below')
    assert.equal(faceFinish(painted.cells, 8, 2, 0, 'bottom'), 'floor.concrete', 'covered neighbours separate this exposed face')
    assert.equal(painted.cells.filter(c => c.finish?.bottom === finish).length, (window.x1 - window.x0 + 1) * (window.y1 - window.y0 + 1) - 11)
    assert.deepEqual(groundWindow(painted.cells, painted.modules), window, 'painting to the edge does not expand the generated ground')
    const loaded = parse(serialize(painted))
    assert.equal(loaded.ok, true)
    assert.deepEqual(groundWindow(loaded.state.cells, loaded.state.modules), window)
    assert.equal(fillSurface(loaded.state, x, y, 0, 'bottom', finish), loaded.state)
  }
})

test('the material palette lists each finish once in stone, metal, wood, ceiling and other', () => {
  const groups = finishPaletteGroups()
  assert.deepEqual(groups.map((g) => g.label), ['石材', '金属', '木材', '天花', '砖', '其他'])
  assert.deepEqual(groups.map((g) => g.items.map((f) => f.label)), [
    ['混凝土', '花岗岩', '大理石', '石灰石', '砂岩', '板石', '覆土', '黑曜石'],
    ['不锈钢', '钢板', '铝板'],
    ['软木', '硬木'],
    ['格栅天花', '横向格栅天花', '金属条板天花', '横向金属条板天花', '三角格栅天花', '横向三角格栅天花', '金属吊顶'],
    ['瓷砖', '地砖', '瓦片'],
    ['搪瓷板', '涂料', '道床', '铝锌屋顶'],
  ])
  const ids = groups.flatMap((g) => g.items.map((f) => f.id))
  assert.equal(new Set(ids).size, FINISH_LIST.length)
  assert.equal(ids.length, FINISH_LIST.length)
  for (const face of ['top', 'bottom', 'n', 'e', 's', 'w']) {
    assert.deepEqual(finishesForFace(face).map((f) => f.id), FINISH_LIST.map((f) => f.id))
    for (const id of ids) {
      const painted = paintFace(corridor(), 0, 0, 0, face, id)
      assert.equal(finishOf(painted.cells[0], face), id, `${id} must apply on ${face}`)
    }
  }
})

test('unpainted faces and the eyedropper default to concrete', () => {
  const cell = { x: 0, y: 0, z: 0, fill: 'solid' }
  for (const face of ['top', 'bottom', 'n', 'e', 's', 'w']) {
    assert.equal(finishOf(cell, face), 'floor.concrete')
    assert.equal(faceFinish([], 0, 0, 0, face), 'floor.concrete', 'virtual ground uses the same material')
  }
})

test('red granite and obsidian have distinct identities while legacy earth walls still load', () => {
  const granite = finishDef('floor.granite')
  assert.ok((granite.tint >> 16) > ((granite.tint >> 8) & 255), 'granite has a warm red hue')
  assert.equal(finishDef('floor.obsidian').look, 'obsidian')
  assert.equal(finishDef('roof.aluzinc').look, 'aluzinc')
  assert.equal(finishDef('roof.tile').look, 'roof-tile')
  assert.equal(finishDef('roof.aluzinc#2f4156').look, 'aluzinc')
  assert.equal(finishDef('roof.aluzinc#2f4156').tint, 0x2f4156)
  assert.equal(finishDef('wall.soil').look, 'soil', 'existing earth walls must retain their finish')
  assert.equal(finishDef('wall.soil#775533').tint, 0x775533)
})

test('custom paint colours retain their look on every face through save and meshing', () => {
  const red = customFinishId('wall.plaster', 0xff2211)
  const green = customFinishId('wall.plaster', 0x22ff11)
  assert.equal(finishDef(red).look, 'plaster')
  assert.equal(finishDef(red).tint, 0xff2211)
  let state = corridor()
  for (const face of ['top', 'bottom', 'n', 'e', 's', 'w']) state = paintFace(state, 0, 0, 0, face, red)
  state = paintFace(state, 2, 0, 0, 'n', green)
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  for (const face of ['top', 'bottom', 'n', 's', 'w']) assert.equal(finishOf(loaded.state.cells[0], face), red)
  assert.equal(loaded.state.cells[0].finish.e, undefined, 'the face touching the next block is cleaned')
  const cells = loaded.state.cells
  const chunk = meshChunk(buildSolidSet(cells), finishMapOf(cells), 0, 0, 0)
  const finishes = new Set(chunk.parts.map((p) => p.finish))
  assert.ok(finishes.has(red))
  assert.ok(finishes.has(green), 'separate paint colours need separate material parts')
})

test('a slow floor finish is a real detour', () => {
  let fast = corridor()
  for (let x = 0; x < 5; x++) fast = paintFace(fast, x, 0, 0, 'top', 'floor.granite')
  const plain = buildGraph(toData(fast))
  let slow = corridor()
  for (const x of [1, 2, 3]) slow = paintFace(slow, x, 0, 0, 'top', 'floor.concrete')
  const slowGraph = buildGraph(toData(slow))

  assert.equal(plain.nodeSpeed[2], 1)
  assert.ok(Math.abs(slowGraph.nodeSpeed[2] - 0.9) < 1e-5, `node speed was ${slowGraph.nodeSpeed[2]}`)

  // Straight-line corridor: node i is cell x = i. Cost of the whole run.
  const cost = (g) => {
    let sum = 0
    for (let i = 0; i < 4; i++) {
      let edge = -1
      for (let e = g.adjStart[i]; e < g.adjStart[i + 1]; e++) if (g.adjTo[e] === i + 1) edge = g.adjCost[e]
      assert.ok(edge > 0, `no edge ${i}->${i + 1}`)
      sum += edge
    }
    return sum
  }
  assert.ok(cost(slowGraph) > cost(plain), `concrete (${cost(slowGraph)}) should cost more than granite (${cost(plain)})`)
})

test('a track bed is not a walkable node', () => {
  let s = corridor()
  s = paintFace(s, 2, 0, 0, 'top', 'floor.track')
  const g = buildGraph(toData(s))
  // The corridor's own four cells are nodes; the track cell is not. (The street
  // is virtual ground, so the raw node count is the window, not four.)
  assert.equal(g.nodeIndex.has('2,0,0'), false, 'the track cell became a node')
  for (const x of [0, 1, 3, 4]) assert.ok(g.nodeIndex.has(`${x},0,0`), `corridor cell ${x} lost its node`)
})

test('paint, fill and erase are immutable and reversible', () => {
  // A 4x4 floor.
  const cells = []
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  const base = toState({
    name: 't',
    seed: 1,
    cells,
    modules: [],
    lines: [],
  })

  const one = paintFace(base, 1, 1, 0, 'top', 'floor.tile')
  assert.equal(finishOf(one.cells.find((c) => c.x === 1 && c.y === 1), 'top'), 'floor.tile')
  assert.equal(finishOf(base.cells.find((c) => c.x === 1 && c.y === 1), 'top'), 'floor.concrete', 'paint mutated the base state')

  const back = eraseFace(one, 1, 1, 0, 'top')
  assert.equal(finishOf(back.cells.find((c) => c.x === 1 && c.y === 1), 'top'), 'floor.concrete')
  assert.equal(back.cells.find((c) => c.x === 1 && c.y === 1).finish, undefined, 'erase should drop the empty map')

  const filled = fillSurface(base, 0, 0, 0, 'top', 'floor.concrete')
  const painted = filled.cells.filter((c) => c.finish?.top === 'floor.concrete')
  assert.equal(painted.length, 16, 'the whole connected floor should be filled')
  assert.equal(floorSpeed({ finish: { top: 'floor.concrete' } }), 0.9)
})

test('the whole-surface flood reaches the true edge of a large floor', () => {
  // 142×142 = 20,164 cells: just past the old 20,000-cell budget. That budget
  // was spent in depth-first order, so a click near the middle could leave the
  // cell immediately beside it unpainted while the rest of the floor filled.
  const side = 142
  const cells = []
  for (let x = 0; x < side; x++) for (let y = 0; y < side; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  const base = toState({
    name: 't',
    seed: 1,
    cells,
    modules: [],
    lines: [],
  })

  const anchor = side >> 1
  const filled = fillSurface(base, anchor, anchor, 0, 'top', 'floor.tile')
  assert.equal(filled.cells.filter((c) => c.finish?.top === 'floor.tile').length, side * side, 'the flood stopped short of the floor edge')
  for (const [x, y] of [[anchor + 1, anchor], [anchor - 1, anchor], [anchor, anchor + 1], [anchor, anchor - 1]]) {
    const cell = filled.cells.find((c) => c.x === x && c.y === y)
    assert.equal(cell?.finish?.top, 'floor.tile', `the cell beside the click (${x},${y}) was skipped`)
  }
})

test('whole-wall fill stops at floors and does not bridge the Tianhe Park wall gap', () => {
  const cells = []
  for (const x of [184, 194]) for (let z = -6; z <= 1; z++) {
    cells.push({ x, y: -117, z, fill: 'solid' })
  }
  for (let x = 185; x < 194; x++) for (const z of [-5, 0]) {
    cells.push({ x, y: -117, z, fill: 'solid' })
  }
  for (let x = 184; x <= 194; x++) cells.push({ x, y: -116, z: -5, fill: 'solid' })
  const state = toState({ name: 't', seed: 1, cells, modules: [], lines: [] })
  const filled = fillSurface(state, 184, -117, -2, 'n', 'wall.tile')
  const finish = (x, y, z) => filled.cells.find(c => c.x === x && c.y === y && c.z === z)?.finish?.n
  for (const z of [-4, -3, -2, -1]) assert.equal(finish(184, -117, z), 'wall.tile')
  for (const z of [-6, -5, 0, 1]) assert.equal(finish(184, -117, z), undefined)
  assert.equal(finish(194, -117, -2), undefined, 'the floor must not connect separate walls')
  assert.equal(state.cells.find(c => c.x === 184 && c.y === -117 && c.z === -2).finish, undefined)

  // Opening the street row at z=0 must still not let a B1 wall flood cross into 1F (z=0).
  const open = { ...state, cells: [...state.cells, ...Array.from({ length: 11 }, (_, i) => ({ x: 184 + i, y: -116, z: 0, fill: 'void' }))] }
  const throughOpening = fillSurface(open, 184, -117, -2, 'n', 'wall.tile')
  assert.equal(throughOpening.cells.find(c => c.x === 194 && c.y === -117 && c.z === -2).finish?.n, undefined)
  assert.equal(throughOpening.cells.find(c => c.x === 184 && c.y === -117 && c.z === 0).finish?.n, undefined)
})

test('whole-wall fill reaches behind suspended ceilings but stops above them', () => {
  for (const [face, dx, dy] of [['n',0,1], ['s',0,-1], ['e',1,0], ['w',-1,0]]) {
    const cells = []
    for (let t = 0; t < 3; t++) for (let z = -5; z <= -1; z++) {
      const x = dx ? 0 : t, y = dy ? 0 : t
      cells.push({ x, y, z, fill:'solid' })
      if (z === -3) cells.push({ x:x+dx, y:y+dy, z, fill:'solid', tags:['suspended-ceiling'], finish:{bottom:'ceil.baffle'} })
    }
    const base = toState({ name:'t', seed:1, cells, modules:[], lines:[] })
    const painted = fillSurface(base, 0, 0, -5, face, 'wall.tile')
    for (let t = 0; t < 3; t++) for (let z = -5; z <= -1; z++) {
      const x = dx ? 0 : t, y = dy ? 0 : t
      assert.equal(painted.cells.find(c => c.x === x && c.y === y && c.z === z).finish?.[face], z <= -3 ? 'wall.tile' : undefined, `${face} ${t} ${z}`)
    }
    assert.ok(painted.cells.filter(c => c.tags?.includes('suspended-ceiling')).every(c => c.finish?.bottom === 'ceil.baffle'))
    assert.equal(base.cells.find(c => c.x === 0 && c.y === 0 && c.z === -3).finish, undefined)
    const fromAbove = fillSurface(base, 0, 0, -2, face, 'wall.tile')
    assert.equal(fromAbove.cells.find(c => c.x === 0 && c.y === 0 && c.z === -3).finish?.[face], undefined, 'ceiling separates the wall above from the room below')
  }
})

test('whole-wall fill stays between two suspended-ceiling levels', () => {
  const cells = []
  for (let z = -10; z <= -1; z++) cells.push({ x:0, y:0, z, fill:'solid' })
  for (const z of [-4,-2]) cells.push({ x:0, y:1, z, fill:'solid', tags:['suspended-ceiling'] })
  const base = toState({ name:'t', seed:1, cells, modules:[], lines:[] })
  const painted = fillSurface(base, 0, 0, -3, 'n', 'wall.tile')
  for (let z = -10; z <= -1; z++) {
    const cell = painted.cells.find(c => c.x === 0 && c.y === 0 && c.z === z)
    assert.equal(cell.finish?.n, z === -3 || z === -2 ? 'wall.tile' : undefined, `wall course ${z}`)
  }
})

test('whole-wall fill keeps a ceiling boundary when an adjacent column has no ceiling', () => {
  const cells = []
  for (let x = 0; x <= 1; x++) for (let z = -5; z <= -2; z++)
    cells.push({ x, y:0, z, fill:'solid', ...(x === 0 ? { tags:['half-wall:n'] } : {}) })
  cells.push({ x:0, y:1, z:-3, fill:'solid', tags:['suspended-ceiling'] })
  const base = toState({ name:'t', seed:1, cells, modules:[], lines:[] })
  const painted = fillSurface(base, 0, 0, -5, 'n', 'wall.tile')
  const finish = (x,z) => painted.cells.find(c => c.x === x && c.y === 0 && c.z === z).finish?.n
  assert.equal(finish(0,-3), 'wall.tile', 'thin wall receives paint behind its ceiling')
  assert.equal(finish(0,-2), undefined, 'another path cannot climb back above that ceiling')
  assert.equal(finish(1,-2), 'wall.tile', 'an uncovered adjacent column remains connected')
})

test('whole-wall color reaches the full-block strip partly covered by a thin wall', () => {
  for (const [face, dx, dy, side] of [['n',0,1,'w'], ['s',0,-1,'w'], ['e',1,0,'s'], ['w',-1,0,'s']]) {
    const tangent = dx ? [0,1] : [1,0]
    const exposed = { x:0, y:0, z:-5, fill:'solid' }
    const corner = { x:tangent[0], y:tangent[1], z:-5, fill:'solid' }
    const panel = { x:corner.x+dx, y:corner.y+dy, z:-5, fill:'solid', tags:[`half-wall:${side}`] }
    const state = toState({ name:'t', seed:1, cells:[exposed,corner,panel], modules:[], lines:[] })
    for (const start of [exposed,corner]) {
      const filled = fillSurface(state, start.x, start.y, start.z, face, 'wall.tile')
      for (const target of [exposed,corner])
        assert.equal(filled.cells.find(c => c.x === target.x && c.y === target.y).finish?.[face], 'wall.tile', `${face}: both coplanar surfaces`)
      assert.equal(filled.cells.find(c => c.tags?.includes(`half-wall:${side}`)).finish?.[face], undefined)
    }
    const solidPanel = { ...panel, tags:undefined }
    const covered = toState({ name:'t', seed:1, cells:[exposed,corner,solidPanel], modules:[], lines:[] })
    assert.equal(fillSurface(covered, 0, 0, -5, face, 'wall.tile').cells[1].finish?.[face], undefined, `${face}: full obstruction still stops the flood`)
  }
})

test('whole-wall fill joins inset half-wall faces only when their surfaces meet', () => {
  const cells = [0, 1, 2].map(x => ({ x, y: 0, z: 1, fill: 'solid', ...(x < 2 ? { tags: ['half-wall:s'] } : {}) }))
  const state = toState({ name: 't', seed: 1, cells, modules: [], lines: [] })
  const filled = fillSurface(state, 0, 0, 1, 'n', 'wall.tile')
  assert.equal(filled.cells[0].finish?.n, 'wall.tile')
  assert.equal(filled.cells[1].finish?.n, 'wall.tile')
  assert.equal(filled.cells[2].finish?.n, undefined)
})

test('the chunk mesher groups faces into one part per finish', () => {
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 1, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.granite' } },
  ]
  const solid = buildSolidSet(cells)
  const chunk = meshChunk(solid, finishMapOf(cells), 0, 0, 0)
  const finishes = new Set(chunk.parts.map((p) => p.finish))
  assert.ok(finishes.has('floor.concrete'), 'default top finish missing')
  assert.ok(finishes.has('floor.granite'), 'painted top finish missing')
  assert.ok(chunk.triangles > 0)
})

test('搪瓷板 takes a custom colour on top of the stock finish', () => {
  const id = customFinishId('wall.enamel', 0xff8800)
  assert.equal(id, 'wall.enamel#ff8800')
  assert.equal(finishBaseId(id), 'wall.enamel')
  assert.equal(finishTint(id), 0xff8800)

  const def = finishDef(id)
  assert.equal(def.look, 'enamel', 'the custom panel must keep the enamel look')
  assert.equal(def.family, 'wall', 'the custom panel must keep the wall family')
  assert.equal(def.tint, 0xff8800)
  assert.equal(def.speed, finishDef('wall.enamel').speed, 'colour must not change behaviour')
  assert.deepEqual(finishMaterialProperties(def), { roughness: 0.22, metalness: 0.06 })
  assert.equal(finishLabel(id), '搪瓷板', 'the label is the base finish, not the hex')

  // A stock id parses back to itself and carries no tint.
  assert.equal(finishBaseId('wall.enamel'), 'wall.enamel')
  assert.equal(finishTint('wall.enamel'), null)
})

test('瓷砖 takes a custom colour on top of the stock vertical tile finish', () => {
  const stock = finishDef('wall.ceramic')
  assert.equal(stock.look, 'ceramic')
  assert.equal(stock.family, 'wall')
  assert.equal(stock.label, '瓷砖')

  const pink = customFinishId('wall.ceramic', 0xdfb9c1)
  assert.equal(pink, 'wall.ceramic#dfb9c1')
  assert.equal(finishBaseId(pink), 'wall.ceramic')
  assert.equal(finishTint(pink), 0xdfb9c1)
  assert.equal(finishDef(pink).look, 'ceramic')
  assert.equal(finishDef(pink).tint, 0xdfb9c1)
  assert.equal(finishLabel(pink), '瓷砖')

  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid', finish: { n: 'wall.ceramic' } },
    { x: 2, y: 0, z: 0, fill: 'solid', finish: { n: pink } },
  ]
  const chunk = meshChunk(buildSolidSet(cells), finishMapOf(cells), 0, 0, 0)
  const finishes = new Set(chunk.parts.map((p) => p.finish))
  assert.ok(finishes.has('wall.ceramic'))
  assert.ok(finishes.has(pink))
})

test('the mesher keeps two enamel tints in separate parts, not the default', () => {
  const red = customFinishId('wall.enamel', 0xff0000)
  const green = customFinishId('wall.enamel', 0x00ff00)
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid', finish: { n: red } },
    { x: 2, y: 0, z: 0, fill: 'solid', finish: { n: green } },
  ]
  const chunk = meshChunk(buildSolidSet(cells), finishMapOf(cells), 0, 0, 0)
  const finishes = new Set(chunk.parts.map((p) => p.finish))
  assert.ok(finishes.has(red), 'the first custom tint should be its own part')
  assert.ok(finishes.has(green), 'the second custom tint should be its own part')
})

test('paintFaces / eraseFaces repaint a drag rectangle immutably', () => {
  const cells = []
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  const base = toState({
    name: 't',
    seed: 1,
    cells,
    modules: [],
    lines: [],
  })
  const rect = [
    [1, 1, 0],
    [2, 1, 0],
    [1, 2, 0],
    [2, 2, 0],
  ]

  const painted = paintFaces(base, rect, 'top', 'floor.tile')
  assert.equal(painted.cells.filter((c) => c.finish?.top === 'floor.tile').length, 4, 'the rectangle should be painted')
  assert.equal(base.cells.some((c) => c.finish !== undefined), false, 'paintFaces mutated the base state')
  assert.equal(paintFaces(base, [], 'top', 'floor.tile'), base, 'an empty rectangle is a no-op')

  const back = eraseFaces(painted, rect, 'top')
  assert.equal(back.cells.some((c) => c.finish !== undefined), false, 'eraseFaces should drop the empty finish map')
})

test('the add preview meshes only the pending cells, with real exposure', () => {  // The build ghost (§9.5) meshes the cells an add-drag would place, but reads
  // the whole station for exposure. A lone pending block shows every face; with a
  // solid neighbour the shared wall disappears, exactly as it will on release.
  const none = new Map()
  const emit = new Set([packKey(1, 0, 0)])
  const lone = meshChunk(buildSolidSet([{ x: 1, y: 0, z: 0, fill: 'solid' }]), none, 0, 0, 0, 0, emit)
  const attached = meshChunk(
    buildSolidSet([
      { x: 0, y: 0, z: 0, fill: 'solid' },
      { x: 1, y: 0, z: 0, fill: 'solid' },
    ]),
    none,
    0,
    0,
    0,
    0,
    emit,
  )
  const whole = meshChunk(
    buildSolidSet([
      { x: 0, y: 0, z: 0, fill: 'solid' },
      { x: 1, y: 0, z: 0, fill: 'solid' },
    ]),
    none,
    0,
    0,
    0,
    0,
  )

  assert.ok(lone.triangles > 0, 'a lone pending block should preview its faces')
  assert.ok(attached.triangles > 0, 'the attached pending block still has visible faces')
  assert.ok(attached.triangles < lone.triangles, 'the wall shared with the neighbour should be dropped')
  assert.ok(whole.triangles > attached.triangles, 'without emit the existing neighbour is meshed too')
})

/**
 * The materials a module's model is drawn with. `finish` hands out one material
 * per finish id, so a test can tell which finish a piece's surface wears.
 */
function drawnMaterials(mod, cells) {
  const painted = new THREE.MeshStandardMaterial()
  const fromFloor = new THREE.MeshStandardMaterial()
  const mats = new Proxy({}, { get: (t, k) => (t[k] ??= new THREE.MeshStandardMaterial()) })
  const ctx = {
    mats,
    data: { name: 't', seed: 1, cells, modules: [mod], lines: [] },
    trackCells: new Set(),
    finish: (id) => (id === 'floor.tile' ? painted : fromFloor),
    preview: false,
  }
  const g = buildModule(mod, ctx)
  const used = new Set()
  g.traverse((o) => {
    if (o.isMesh) used.add(o.material)
  })
  return { painted, fromFloor, used }
}

test('a stair wears the finish painted on it, or the floor it climbs from', () => {
  const cells = [{ x: 0, y: 0, z: -4, fill: 'solid', finish: { top: 'floor.granite' } }]
  const plain = createModule('stair-straight', 0, 0, -4, 's', 0, STAIR_WIDTH_NARROW)
  assert.ok(plain && plain.type === 'stair')
  // Untouched, the treads are the floor it stands on (the hall's granite).
  const bare = drawnMaterials(plain, cells)
  assert.ok(bare.used.has(bare.fromFloor), 'an unpainted stair should wear the floor it climbs from')
  assert.ok(!bare.used.has(bare.painted), 'an unpainted stair should not wear the brush')
  // Painted, the staircase is its own finish wherever it stands — and the floor
  // under it is not what the treads are made of any more.
  const painted = { ...plain, cfg: { ...plain.cfg, finish: 'floor.tile' } }
  const withTile = drawnMaterials(painted, cells)
  assert.ok(withTile.used.has(withTile.painted), 'a painted stair should wear its own finish')
  assert.ok(!withTile.used.has(withTile.fromFloor), 'the floor should no longer finish the treads')
})

test('painting a stair’s surface is immutable, targeted and reversible', () => {
  const cells = []
  for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  const stair = createModule('stair-straight', 1, 1, 0, 's1', 0, STAIR_WIDTH_NARROW)
  const gate = createModule('gate', 4, 4, 0, 'g1', 0)
  const base = toState({ name: 't', seed: 1, cells, modules: [stair, gate], lines: [] })
  const cfgOf = (s, id) => s.modules.find((m) => m.id === id).cfg

  const painted = paintStairSurface(base, 's1', 'floor.tile')
  assert.equal(cfgOf(painted, 's1').finish, 'floor.tile')
  assert.equal(cfgOf(base, 's1').finish, undefined, 'paintStairSurface mutated the base state')
  assert.deepEqual(cfgOf(painted, 'g1'), cfgOf(base, 'g1'), 'another piece was rebuilt')
  assert.equal(
    painted.modules.find((m) => m.id === 'g1'),
    base.modules.find((m) => m.id === 'g1'),
    'the pieces around the stair should be the same objects',
  )
  // The same brush again is not an edit, so it is not an undo step either.
  assert.equal(paintStairSurface(painted, 's1', 'floor.tile'), painted)
  assert.equal(paintStairSurface(base, 'nope', 'floor.tile'), base, 'an unknown id changes nothing')

  const cleared = paintStairSurface(painted, 's1', null)
  assert.equal('finish' in cfgOf(cleared, 's1'), false, 'clearing should drop the key, not set null')
  assert.equal(cfgOf(cleared, 's1').width, cfgOf(base, 's1').width, 'the rest of the piece survives')
  assert.equal(paintStairSurface(cleared, 's1', null), cleared)
})

test('whole-wall fill and contact cleanup preserve wall faces exposed by a stair slope cut', () => {
  // Build a straight stair rising from z=-6 to z=-1 along +x (rot=1) at y=1, with a solid
  // wall behind it at y=0 (facing 'n') and solid blocks under the flight at y=1.
  const stair = createModule('stair-straight', 0, 1, -6, 's-wall', 1, STAIR_WIDTH_NARROW)
  assert.ok(stair && stair.type === 'stair')
  const slopes = stationRampSlopeCuts([stair])
  assert.ok(slopes.size > 0, `expected stair (${stair.from.x},${stair.from.y},${stair.from.z})->(${stair.to.x},${stair.to.y},${stair.to.z}) to produce slope cuts`)
  const minX = Math.min(stair.from.x, stair.to.x)
  const maxX = Math.max(stair.from.x, stair.to.x)
  const stairY = stair.from.y
  const wallY = stairY - 1
  const cells = []
  const wallKeys = []
  for (let x = minX; x <= maxX; x++) {
    for (let z = -6; z <= -1; z++) {
      cells.push({ x, y: wallY, z, fill: 'solid' })
      wallKeys.push([x, z])
    }
  }
  const exposedBySlope = []
  const fullyCovered = []
  for (const [x, z] of wallKeys) {
    // Only add a solid neighbour at stairY where the stair cuts it (or below the
    // stair to test that an uncut solid neighbour still blocks the face).
    const cut = slopes.get(packKey(x, stairY, z))
    if (cut) {
      cells.push({ x, y: stairY, z, fill: 'solid' })
      // A cut clamped to `base: 1` leaves a full 1 m block that still covers the wall.
      if (cut.base !== undefined && cut.base >= 1) fullyCovered.push([x, z])
      else exposedBySlope.push([x, z])
    } else if (x === maxX && z === -6) {
      cells.push({ x, y: stairY, z, fill: 'solid' })
      fullyCovered.push([x, z])
    }
  }
  assert.ok(exposedBySlope.length > 0, 'fixture stair must produce slope-cut cells against the wall')

  const base = toState({ name: 't', seed: 1, cells, modules: [stair], lines: [] })
  const filled = fillSurface(base, minX, wallY, -1, 'n', 'wall.enamel#7a2614')
  const finishOfWall = (s, x, z) => s.cells.find((c) => c.x === x && c.y === wallY && c.z === z)?.finish?.n

  for (const [x, z] of exposedBySlope) {
    assert.equal(finishOfWall(filled, x, z), 'wall.enamel#7a2614', `wall (${x},${wallY},${z}) behind stair slope cut must be flooded`)
  }
  for (const [x, z] of fullyCovered) {
    assert.equal(finishOfWall(filled, x, z), undefined, `uncut solid neighbour (${x},${stairY},${z}) must still block wall (${x},${wallY},${z})`)
  }

  // Contact cleanup on commit and save/reload must keep the painted faces behind the stair.
  const cleaned = clearContactFinishes(filled.cells, undefined, slopes)
  for (const [x, z] of exposedBySlope) {
    assert.equal(cleaned.find((c) => c.x === x && c.y === wallY && c.z === z)?.finish?.n, 'wall.enamel#7a2614',
      `clearContactFinishes must preserve wall (${x},${wallY},${z}) finish exposed by stair slope cut`)
  }
  const reloaded = parse(serialize(filled))
  for (const [x, z] of exposedBySlope) {
    assert.equal(finishOfWall(reloaded.state, x, z), 'wall.enamel#7a2614',
      `save/reload must preserve wall (${x},${wallY},${z}) finish exposed by stair slope cut`)
  }

  // StationGeometry exposes the same slope map for single-face PaintTool/PickTool checks.
  const geom = new StationGeometry().resolve(toData(filled))
  const [sx, sz] = exposedBySlope[0]
  assert.equal(facePresent(geom.solids, geom.thins, sx, wallY, sz, 'n', undefined, geom.slopes), true)
  assert.equal(facePresent(geom.solids, geom.thins, sx, wallY, sz, 'n'), false, 'without slope map, raw full neighbour hides the face')
})

test('whole-wall fill stops at floor level and floor fill excludes stair slope cuts', () => {
  // B4 at levelBase=4 has floor band [-21..-17]; B3 starts at -16 and B5 ends at -22.
  const wallCells = []
  for (let z = -23; z <= -14; z++) wallCells.push({ x: 0, y: 0, z, fill: 'solid' })
  const wallState = toState({ name: 't', seed: 1, levelBase: 4, cells: wallCells, modules: [], lines: [] })
  const paintedWall = fillSurface(wallState, 0, 0, -19, 'n', 'wall.enamel#7a2614')
  for (let z = -23; z <= -14; z++) {
    const actual = paintedWall.cells.find((c) => c.x === 0 && c.y === 0 && c.z === z)?.finish?.n
    const expected = z >= -21 && z <= -17 ? 'wall.enamel#7a2614' : undefined
    assert.equal(actual, expected, `wall course z=${z} must respect B4 floor band [-21..-17]`)
  }

  // Horizontal top fill must not colour stair-owned sloped ground cells (cut.noFill).
  const stair = createModule('stair-straight', 1, 1, -6, 's-top', 1, STAIR_WIDTH_NARROW)
  assert.ok(stair && stair.type === 'stair')
  const cuts = stationRampSlopeCuts([stair])
  const floorCells = [{ x: 0, y: 1, z: -6, fill: 'solid' }]
  const stairTopKeys = []
  for (const [k, cut] of cuts) {
    if (!cut.noFill) continue
    for (let x = stair.from.x; x <= stair.to.x; x++) {
      if (packKey(x, 1, -5) === k) {
        floorCells.push({ x, y: 1, z: -5, fill: 'solid' })
        stairTopKeys.push([x, -5])
      }
      if (packKey(x, 1, -6) === k) {
        floorCells.push({ x, y: 1, z: -6, fill: 'solid' })
        stairTopKeys.push([x, -6])
      }
    }
  }
  assert.ok(stairTopKeys.some(([, z]) => z === -6), 'expected at least one stair cut cell at z=-6')
  const floorState = toState({ name: 't', seed: 1, cells: floorCells, modules: [stair], lines: [] })
  const paintedFloor = fillSurface(floorState, 0, 1, -6, 'top', 'floor.tile')
  assert.equal(paintedFloor.cells.find((c) => c.x === 0 && c.y === 1 && c.z === -6)?.finish?.top, 'floor.tile')
  for (const [x, z] of stairTopKeys) {
    assert.equal(paintedFloor.cells.find((c) => c.x === x && c.y === 1 && c.z === z)?.finish?.top, undefined,
      `floor fill must not include stair cut cell (${x},1,${z})`)
  }
})

test('whole-wall fill floods coplanar 45-degree tri-plan walls and rejects non-coplanar faces', () => {
  // Diagonal tri-plan:e wall along (x, -x) at B1 (z=-4..-1), slot 'w'.
  const cells = []
  for (let i = 0; i < 4; i++) {
    for (let z = -5; z <= 0; z++) {
      cells.push({ x: i, y: -i, z, fill: 'solid', tags: ['tri-plan:e'] })
    }
  }
  // Adjacent flat wall block wearing slot 'w' at (-1, 0, -2) must not join the 45° flood.
  cells.push({ x: -1, y: 0, z: -2, fill: 'solid' })
  const base = toState({ name: 't', seed: 1, cells, modules: [], lines: [] })
  const filledE = fillSurface(base, 1, -1, -3, 'w', 'wall.enamel#2e6fa8')
  for (let i = 0; i < 4; i++) {
    for (let z = -5; z <= 0; z++) {
      const actual = filledE.cells.find((c) => c.x === i && c.y === -i && c.z === z)?.finish?.w
      const expected = z <= -1 ? 'wall.enamel#2e6fa8' : undefined
      assert.equal(actual, expected, `tri-plan:e (${i},${-i},${z}) should flood within B1 [-5..-1] only`)
    }
  }
  assert.equal(filledE.cells.find((c) => c.x === -1 && c.y === 0 && c.z === -2)?.finish?.w, undefined,
    'flat wall beside tri-plan:e must not join the 45° flood')

  // Orthogonal diagonal tri-plan:n wall along (x, x) at B1, slot 'e', plus a perpendicular tri-plan:w cell.
  const cellsN = []
  for (let i = 0; i < 3; i++) {
    for (let z = -4; z <= -2; z++) {
      cellsN.push({ x: i, y: i, z, fill: 'solid', tags: ['tri-plan:n'] })
    }
  }
  cellsN.push({ x: 1, y: 0, z: -3, fill: 'solid', tags: ['tri-plan:w'] })
  const baseN = toState({ name: 't', seed: 1, cells: cellsN, modules: [], lines: [] })
  const filledN = fillSurface(baseN, 0, 0, -3, 'e', 'wall.tile')
  for (let i = 0; i < 3; i++) {
    for (let z = -4; z <= -2; z++) {
      assert.equal(filledN.cells.find((c) => c.x === i && c.y === i && c.z === z)?.finish?.e, 'wall.tile')
    }
  }
  assert.equal(filledN.cells.find((c) => c.x === 1 && c.y === 0 && c.z === -3)?.finish?.e, undefined,
    'perpendicular tri-plan:w sharing slot e must not join tri-plan:n flood')
})
