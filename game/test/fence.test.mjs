// Fence (围栏, §5.2): a 1 m high thin panel that divides areas with a gate row.
// One panel per cell through the block middle; a dragged run follows the drag
// direction (R turns a single), and corners join at 90° by neighbour detection
// in the renderer. The sim treats a fence cell as not walkable, so a fence run
// plus its gate row is a barrier the crowd only crosses at a gate.
import test from 'node:test'
import assert from 'node:assert/strict'
import { boxesOverlap, equipmentReason, moduleEnvelope, placementBlocked, placementOnTrack } from '../src/sim/placement.ts'
import { fenceArms, fenceConnectionIndex, railLandingAt } from '../src/sim/fences.ts'
import { noiseBarrierCaps } from '../src/sim/noiseBarriers.ts'
import { buildGraph } from '../src/sim/station.ts'
import { createModule, fenceRotForLine } from '../src/build/model.ts'
import { toState } from '../src/build/model.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import * as THREE from 'three'
import { FenceModel } from '../src/render/models/pieces/FenceModel.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { useStore, moduleLabel, MODULE_OPTIONS } from '../src/app/store.ts'
import { LONG_PRESS_MS } from '../src/app/tools/geometry/pointer.ts'

test('gate model clears the centre pavement and iron replaces glass with eight upright bars', () => {
  const mats = { steel: new THREE.MeshStandardMaterial(), darkSteel: new THREE.MeshStandardMaterial(), glass: new THREE.MeshStandardMaterial() }
  const ctx = { mats, data: emptyStation() }
  try {
    for (const rot of [0, 1]) {
      const mod = createModule('fence-gate', 0, 0, 0, 'gate', rot)
      const group = new FenceModel(ctx).build(mod)
      group.updateMatrixWorld(true)
      const pavement = new THREE.Box3(new THREE.Vector3(0.35, 0.35, 1), new THREE.Vector3(0.65, 0.65, 1.15))
      group.traverse((o) => {
        if (!o.isMesh) return
        assert.equal(new THREE.Box3().setFromObject(o).intersectsBox(pavement), false, 'no middle post or sill through tactile paving')
        o.geometry.dispose()
      })
    }
    const group = new FenceModel(ctx).build(createModule('fence-iron', 0, 0, 0, 'iron'))
    let bars = 0
    group.traverse((o) => {
      if (!o.isMesh) return
      assert.notEqual(o.material, mats.glass)
      if (o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.radiusTop === 0.012) bars++
      o.geometry.dispose()
    })
    assert.equal(bars, 8, 'vertical bars spaced every 125 mm')
  } finally {
    Object.values(mats).forEach((m) => m.dispose())
  }
})

test('ground sound barriers match bridge profiles and reserve their full height in every rotation', () => {
  const mats = Object.fromEntries(['white', 'steel', 'darkSteel', 'glass'].map(key => [key, new THREE.MeshStandardMaterial()]))
  try {
    for (const [id, height] of [['noise-barrier', 3], ['noise-barrier-half', 1.5], ['noise-barrier-railing', 0.74]]) {
      for (const rot of [0, 1, 2, 3]) {
        const mod = createModule(id, 2, 3, 0, id, rot)
        const group = new FenceModel({ mats, data: { ...emptyStation(), modules: [mod] } }).build(mod)
        group.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(group)
        assert.ok(Math.abs(box.min.z - 1) < 1e-6, 'each barrier stands directly on the floor')
        assert.ok(Math.abs(box.max.z - 1 - height) < 1e-6, 'railing, half and full barriers keep their bridge-profile heights')
        const envelope = moduleEnvelope(mod)
        assert.ok(Math.abs(envelope.z1 - box.max.z) < 1e-6, 'placement reserves the actual barrier height')
        assert.ok(box.min.x >= envelope.x0 - 1e-6 && box.max.x <= envelope.x1 + 1e-6
          && box.min.y >= envelope.y0 - 1e-6 && box.max.y <= envelope.y1 + 1e-6, 'the rotated model fits its thin collision envelope')
        let glass = 0, lower = 0
        group.traverse(o => {
          if (!o.isMesh) return
          if (o.material === mats.glass) glass++
          if (o.material === mats.white) lower++
          o.geometry.dispose()
        })
        assert.equal(glass > 0, id !== 'noise-barrier-railing', 'only sound barriers retain the bridge glass band')
        assert.equal(lower > 0, id !== 'noise-barrier-railing', 'only sound barriers retain the opaque bridge panels')
      }
    }
  } finally { Object.values(mats).forEach(m => m.dispose()) }
})

test('fence drag previews and places the selected variant, and deletion leaves decals behind', () => {
  const before = useStore.getState()
  try {
    for (const type of ['fence', 'fence-gate', 'fence-iron', 'fence-steel-blue', 'fence-road-hoop', 'fence-street-picket', 'noise-barrier', 'noise-barrier-half', 'noise-barrier-railing']) {
      // The decal as the document holds it: a five-metre station stamps its grid
      // onto every module on the way in, and the deletion must leave exactly these.
      const decals = type === 'fence-gate' ? toState({ ...emptyStation(), modules: [createModule('tactile-guide', 0, 0, 0, 'decal')] }).modules : []
      useStore.setState({ station: toState({ ...emptyStation(), modules: decals }), past: [], future: [], tool: 'module', moduleType: type, moduleRot: 0 })
      let ghost = []
      const scene = { setFencePreview: (mods) => { ghost = mods ?? [] }, setModulePreview() {}, setCollisionHighlight() {}, setGhost() {}, setCursor() {} }
      const drag = { current: null }
      const tool = new EquipmentTool({ scene: () => scene, drag, hover: { current: null }, pickModule: () => null })
      const event = (x, button = 0) => ({ clientX: x * 20, clientY: 0, button, buttons: button === 2 ? 2 : 1, hit: { cell: [x, 0, 0], place: [x, 0, 1], solid: true }, preventDefault() {} })
      tool.onDown(event(0))
      drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
      tool.onMove(event(2))
      tool.multiPlace.flushPreview()
      assert.equal(ghost.length, 3)
      assert.ok(ghost.every((m) => m.cfg.variant === createModule(type, 0, 0, 0, 'expected').cfg.variant))
      tool.onUp(event(2))
      const placed = useStore.getState().station.modules.filter((m) => m.type === 'fence')
      assert.equal(placed.length, 3)
      assert.equal(useStore.getState().past.length, 1)
      assert.equal(moduleLabel(placed[0]), MODULE_OPTIONS.find(o => o.id === type).label)
      tool.onDown(event(0, 2))
      drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
      tool.onUp(event(2, 2))
      assert.deepEqual(useStore.getState().station.modules, decals)
      useStore.getState().undo()
      assert.equal(useStore.getState().station.modules.filter((m) => m.type === 'fence').length, 3)
    }
  } finally { useStore.setState(before) }
})

test('fence drag marks only skipped cells and commits the previewed panels', () => {
  const before = useStore.getState()
  try {
    for (const type of ['fence', 'fence-iron']) {
      const pillar = createModule('pillar', 1, 0, 0, 'pillar')
      useStore.setState({ station: toState({ ...emptyStation(), modules: [pillar] }), past: [], future: [], tool: 'module', moduleType: type, moduleRot: 0 })
      let panels = [], refused = [], tint
      const scene = {
        setFencePreview(mods, blocked) { panels = mods ?? []; tint = blocked },
        setGhost(cells, kind, colour, thin, blocked) { refused = blocked ?? [] },
        setModulePreview() {}, setCollisionHighlight() {}, setCursor() {},
      }
      const drag = { current: null }
      const tool = new EquipmentTool({ scene: () => scene, drag, hover: { current: null }, pickModule: () => null })
      const event = x => ({ clientX: x * 20, clientY: 0, button: 0, buttons: 1,
        hit: { cell: [x, 0, 0], place: [x, 0, 1], solid: true }, preventDefault() {} })
      tool.onDown(event(0))
      drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
      tool.onMove(event(2))
      tool.multiPlace.flushPreview()
      assert.deepEqual(panels.map(m => m.x), [0, 2], type)
      assert.equal(tint, undefined, 'accepted panels retain their normal tint')
      assert.deepEqual(refused, [[1, 0, 0]], 'only the obstructed cell is red')
      tool.onUp(event(2))
      assert.deepEqual(useStore.getState().station.modules.filter(m => m.type === 'fence').map(m => m.x), [0, 2])
      assert.deepEqual(refused, [], 'release clears refused markers')
    }
  } finally { useStore.setState(before) }
})

test('sound-barrier line drags retain the R-selected side in their preview and committed run', () => {
  const before = useStore.getState()
  try {
    for (const type of ['noise-barrier', 'noise-barrier-half', 'noise-barrier-railing']) {
      for (const axis of [0, 1]) for (const side of [0, 2]) {
        useStore.setState({ station: toState(emptyStation()), past: [], future: [], tool: 'module', moduleType: type, moduleRot: axis + side })
        let preview = []
        const scene = { setFencePreview: mods => { preview = mods ?? [] }, setModulePreview() {}, setCollisionHighlight() {}, setGhost() {}, setCursor() {} }
        const drag = { current: null }
        const tool = new EquipmentTool({ scene: () => scene, drag, hover: { current: null }, pickModule: () => null })
        const event = n => ({ clientX: n * 20, clientY: 0, button: 0, buttons: 1,
          hit: { cell: axis === 0 ? [n, 0, 0] : [0, n, 0], place: [0, 0, 1], solid: true }, preventDefault() {} })
        tool.onDown(event(0)); drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
        tool.onMove(event(2))
        tool.multiPlace.flushPreview()
        assert.equal(preview.length, 3)
        assert.ok(preview.every(mod => mod.rot === axis + side), 'the preview stays on the chosen tile edge')
        tool.onUp(event(2))
        assert.equal(useStore.getState().station.modules.length, 3)
        assert.ok(useStore.getState().station.modules.every(mod => mod.rot === axis + side), 'release preserves the preview side')
      }
    }
  } finally { useStore.setState(before) }
})

test('fence variants keep their save and preview identity, including legacy glass', () => {
  const modules = ['fence', 'fence-gate', 'fence-iron', 'fence-steel-blue', 'fence-road-hoop', 'fence-street-picket', 'noise-barrier', 'noise-barrier-half', 'noise-barrier-railing'].map((id, x) => createModule(id, x * 3, 0, 0, id, 1))
  assert.deepEqual(modules.map((m) => m.cfg.variant), ['glass', 'gate', 'iron', 'steel-blue', 'road-hoop', 'street-picket', 'sound-barrier', 'sound-barrier-half', 'bridge-railing'])
  const state = toState({ ...emptyStation(), modules: [...modules, fence(30, 0, 0, 0, 'legacy')] })
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, state.modules)
  assert.equal(new Set(modules.map((m) => moduleGhostKey({ ...m, x: 0 }))).size, modules.length)
  assert.equal(moduleGhostKey(fence(0, 0, 0)), moduleGhostKey(createModule('fence', 0, 0, 0, 'new')))
})

test('the raised fence gate admits tactile paving and floor decals in either placement order', () => {
  for (const rot of [0, 1, 2, 3]) {
    const gate = createModule('fence-gate', 0, 0, 0, 'fg', rot)
    for (const id of ['tactile-guide', 'tactile-warning', 'tactile-warning-strip', 'floor-mark-direction', 'floor-mark-boarding', 'floor-mark-waiting']) {
      const decal = createModule(id, 0, 0, 0, 'decal', rot)
      assert.equal(equipmentReason([], [gate], decal), '', `${id} beneath gate, rotation ${rot}`)
      assert.equal(equipmentReason([], [decal], gate), '', `gate over ${id}, rotation ${rot}`)
    }
    assert.equal(placementBlocked([gate], createModule('tvm', 0, 0, 0, 'tvm')), true)
    for (const id of ['fence', 'fence-iron']) {
      assert.equal(placementBlocked([createModule(id, 0, 0, 0, 'f', rot)], createModule('tactile-guide', 0, 0, 0, 't')), true)
    }
    const graph = buildGraph({ ...emptyStation(), modules: [gate] })
    assert.equal(graph.nodeIndex.has('0,0,0'), false, 'a closed gate leaf remains a barrier')
  }
})

const fence = (x, y, z, rot = 0, id = 'f') => ({ id, type: 'fence', x, y, z, rot, cfg: {} })
const gate = (x, y, z, id = 'g') => ({ id, type: 'gate', x, y, z, cfg: { dir: 'both' } })

test('the factory builds a fence carrying the hover rotation', () => {
  assert.equal(createModule('fence', 1, 2, 3, 'f')?.type, 'fence')
  assert.equal(createModule('fence', 1, 2, 3, 'f')?.rot, 0)
  assert.equal(createModule('fence', 1, 2, 3, 'f', 1)?.rot, 1)
})

test('a dragged run follows the drag direction, ties go east-west', () => {
  // A span that grows along x is an east-west run, along y a north-south one,
  // and an exact tie goes east-west (matching `straightLineCells`).
  assert.equal(fenceRotForLine([[0, 0, 0], [5, 0, 0]]), 0)
  assert.equal(fenceRotForLine([[0, 0, 0], [0, 5, 0]]), 1)
  assert.equal(fenceRotForLine([[0, 0, 0], [3, 3, 0]]), 0)
})

test('a run reads its orientation from its own span, either drag direction', () => {
  // straightLineCells returns a min→max span; the run is east-west / north-south
  // regardless of which way the player actually dragged.
  const rowX = [[0, 0, 0], [1, 0, 0], [2, 0, 0]]
  const rowY = [[0, 0, 0], [0, 1, 0], [0, 2, 0]]
  assert.equal(fenceRotForLine(rowX), 0)
  assert.equal(fenceRotForLine(rowY), 1)
  // The span is direction-agnostic: a run handed back-to-front still reads right.
  assert.equal(fenceRotForLine([...rowY].reverse()), 1)
  // A single cell has no direction — the caller keeps the R rotation.
  assert.equal(fenceRotForLine([[4, 4, 0]]), null)
  assert.equal(fenceRotForLine([]), null)
})

test('a fence envelope is 1 m high and thin through the block middle', () => {
  const alongX = moduleEnvelope(fence(0, 0, 0, 0, 'a'))
  assert.ok(alongX)
  assert.equal(alongX.x1 - alongX.x0, 1)
  assert.ok(Math.abs((alongX.y1 - alongX.y0) - 0.1) < 1e-9, `thin in y, got ${alongX.y1 - alongX.y0}`)
  assert.equal(alongX.z1 - alongX.z0, 1.0)
  assert.ok(Math.abs(alongX.y0 - 0.45) < 1e-9 && Math.abs(alongX.y1 - 0.55) < 1e-9)
  const alongY = moduleEnvelope(fence(0, 0, 0, 1, 'b'))
  assert.ok(alongY)
  assert.ok(Math.abs((alongY.x1 - alongY.x0) - 0.1) < 1e-9, `thin in x, got ${alongY.x1 - alongY.x0}`)
  assert.equal(alongY.y1 - alongY.y0, 1)
  // rot 2 matches rot 0, rot 3 matches rot 1: R turns 90° but the panel repeats.
  assert.deepEqual(moduleEnvelope(fence(0, 0, 0, 2, 'c')), alongX)
  assert.deepEqual(moduleEnvelope(fence(0, 0, 0, 3, 'd')), alongY)
})

test('two fences may not share a cell, even crosswise, but a run is legal', () => {
  assert.equal(placementBlocked([fence(0, 0, 0, 0, 'a')], fence(0, 0, 0, 0, 'b')), true)
  assert.equal(placementBlocked([fence(0, 0, 0, 0, 'a')], fence(0, 0, 0, 1, 'b')), true, 'perpendicular panels meet at the centre')
  assert.equal(placementBlocked([fence(0, 0, 0, 0, 'a')], fence(1, 0, 0, 0, 'b')), false)
  assert.equal(placementBlocked([fence(0, 0, 0, 0, 'a')], fence(0, 1, 0, 1, 'b')), false)
})

test('a fence plugs into a gate row: adjacent is free, stacking is refused', () => {
  assert.equal(placementBlocked([gate(0, 0, 0, 'g')], fence(1, 0, 0, 0, 'f')), false)
  assert.equal(placementBlocked([gate(0, 0, 0, 'g')], fence(0, 0, 0, 0, 'f')), true)
  assert.equal(placementBlocked([fence(0, 0, 0, 0, 'f')], gate(0, 0, 0, 'g')), true)
})

test('touching thin boxes do not collide, so a gate line stays legal', () => {
  const a = moduleEnvelope(fence(0, 0, 0, 0, 'a'))
  const b = moduleEnvelope(fence(1, 0, 0, 0, 'b'))
  assert.ok(a && b)
  assert.equal(boxesOverlap(a, b), false)
})

test('a fence may not stand on a rail track bed', () => {
  const cells = [{ x: 0, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.track' } }]
  assert.equal(placementOnTrack(cells, fence(0, 0, 0, 0, 'f')), true)
  assert.equal(placementOnTrack(cells, fence(0, 1, 0, 0, 'f')), false)
})

test('a fence cell is not walkable, so the run is a barrier with a gate gap', () => {
  // 3x2 floor: y=0 unpaid, y=1 paid. Fences at both ends of row 0, one gate in
  // the middle — the only crossing is the gate lane.
  const cells = []
  for (let x = 0; x < 3; x++) {
    for (let y = 0; y < 2; y++) cells.push({ x, y, z: 0, fill: 'solid', zone: y === 0 ? 'unpaid' : 'paid' })
  }
  const modules = [fence(0, 0, 0, 0, 'f1'), gate(1, 0, 0, 'g'), fence(2, 0, 0, 0, 'f2')]
  const g = buildGraph({ name: 't', seed: 1, cells, modules, lines: [] })
  assert.equal(g.nodeIndex.get('0,0,0'), undefined, 'a fence cell has no node')
  assert.equal(g.nodeIndex.get('2,0,0'), undefined)
  const gateNode = g.nodeIndex.get('1,0,0')
  const paidNode = g.nodeIndex.get('1,1,0')
  assert.ok(gateNode !== undefined && paidNode !== undefined)
  const hasEdge = (a, b) => {
    for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) if (g.adjTo[e] === b) return true
    return false
  }
  assert.equal(hasEdge(paidNode, gateNode), true, 'the gate lane crosses the fare line')
  // The paid cell west of the gate only reaches its paid neighbour — the fence
  // cell south of it has no node, so there is no edge through the fence.
  const westPaid = g.nodeIndex.get('0,1,0')
  assert.ok(westPaid !== undefined)
  assert.equal(hasEdge(westPaid, g.nodeIndex.get('1,1,0')), true)
  let southEdge = false
  for (let e = g.adjStart[westPaid]; e < g.adjStart[westPaid + 1]; e++) {
    const key = g.nodeKey[g.adjTo[e]]
    if (key === '0,0,0') southEdge = true
  }
  assert.equal(southEdge, false, 'no walk edge runs through a fence cell')
})

test('a fence treats a stair or escalator landing as a neighbour', () => {
  // A fence run butts up to a ramp handrail at its landing, so the renderer
  // drops the end cap there instead of stopping short. A mid-flight cell is not
  // a landing and does not connect.
  const stair = createModule('stair-straight', 0, 0, 0, 's', 0)
  assert.ok(stair)
  assert.equal(railLandingAt([stair], 0, 0, 0), true, 'the lower landing connects')
  assert.equal(railLandingAt([stair], 0, 8, 5), true, 'the upper landing connects')
  assert.equal(railLandingAt([stair], 0, 3, 2), false, 'mid-flight does not')
  const esc = createModule('escalator', 0, 0, 0, 'e', 0)
  assert.ok(esc)
  assert.equal(railLandingAt([esc], esc.from.x, esc.from.y, esc.from.z), true)
  assert.equal(railLandingAt([esc], esc.to.x, esc.to.y, esc.to.z), true)
  const wide = { ...esc, cfg: { ...esc.cfg, width: 2 } }
  assert.equal(railLandingAt([wide], 1, 0, 0), true, 'the extra lower landing cell connects')
  assert.equal(railLandingAt([wide], 1, 9, 5), true, 'the extra upper landing cell connects')
  assert.equal(railLandingAt([wide], 2, 0, 0), false, 'only the two landing columns connect')
  assert.equal(railLandingAt([], 0, 0, 0), false)
})

test('a wide turning stair rail connects fences beside every upper landing lane', () => {
  // Tanwei save: the right-turn stair's upper landing starts at x=37 and spans
  // two cells through x=38. The fence at (39,36,6) must see the far landing
  // lane at x=38 and drop its end cap instead of looking only at the graph node.
  const stair = {
    id: 'stair-right90-test', type: 'stair', x: 32, y: 42, z: 0, rot: 1,
    from: { x: 32, y: 42, z: 0 }, to: { x: 37, y: 36, z: 6 },
    cfg: { width: 1.79, style: 'right90', flights: [
      { from: { x: 32, y: 42, z: 0 }, to: { x: 37, y: 42, z: 3 } },
      { from: { x: 37, y: 41, z: 3 }, to: { x: 37, y: 36, z: 6 } },
    ] },
  }
  const modules = [stair]
  assert.equal(railLandingAt(modules, 37, 36, 6), true)
  assert.equal(railLandingAt(modules, 38, 36, 6), true)
  assert.equal(railLandingAt(modules, 39, 36, 6), false, 'the fence cell is beside, not part of, the landing')
  const index = fenceConnectionIndex(modules)
  assert.equal(index.connects(38, 36, 6, 1, 0), true, 'fence at x=39 joins the stair rail in its neighbouring cell')
})

test('a straight wide stair rail connects fences on the side its band is drawn', () => {
  // Tanwei save: a 中 straight stair climbs east from (13,0,6) to (21,0,11).
  // Its tread band is slid half a cell to the run's right, so the upper landing
  // spans y=-1..0, not y=0..1. A fence at (21,-2,11) butts that landing's south
  // edge; the index must see (21,-1,11) as a landing lane.
  const stair = createModule('stair-straight', 13, 0, 6, 'straight-wide', 1, 1.36)
  assert.ok(stair)
  const modules = [stair]
  assert.equal(railLandingAt(modules, 21, -1, 11), true, 'the near upper landing lane connects')
  assert.equal(railLandingAt(modules, 21, 0, 11), true, 'the far upper landing lane connects')
  assert.equal(railLandingAt(modules, 21, 1, 11), false, 'the cell beyond the landing is not a lane')
  const index = fenceConnectionIndex(modules)
  assert.equal(index.connects(21, -1, 11, 0, -1), true, 'the fence at (21,-2,11) joins the stair rail')
  assert.equal(index.connects(21, 0, 11, 0, 1), true, 'a fence at (21,1,11) sees the landing at (21,0,11)')
})

test('a stair block is not a fence neighbour because it has no handrail', () => {
  const block = createModule('stair-block', 0, 0, 0, 'block')
  assert.ok(block?.type === 'stair' && block.cfg.block)
  assert.equal(railLandingAt([block], block.x, block.y, block.z), false)
})

test('a fence on a landing closes the flight it stands on', () => {
  // A stair's landing tile is free ground for a fence (its treads stop at the
  // landing edge, `rampBodyBoxes`), which is how the head of a well is guarded —
  // and because the landing is the flight's graph node, the run is then *closed*:
  // the flight is dropped rather than left dangling, so a barrier across the top
  // step really does shut the stair.
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 0, y: 8, z: 5, fill: 'solid' },
  ]
  const stair = createModule('stair-straight', 0, 0, 0, 's', 0)
  assert.ok(stair)
  const guard = fence(0, 8, 5, 0, 'guard')
  assert.equal(placementBlocked([stair], guard), false, 'the landing takes the panel')
  const open = buildGraph({ name: 't', seed: 1, cells, modules: [stair], lines: [] })
  const bottom = open.nodeIndex.get('0,0,0')
  const top = open.nodeIndex.get("0,8,5")
  assert.notEqual(bottom, undefined)
  assert.notEqual(top, undefined)
  const edgesFrom = (g, a) => {
    const out = []
    for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) out.push(g.nodeKey[g.adjTo[e]])
    return out
  }
  // The street is walkable ground, so the bottom landing also has edges to the
  // ground beside it; the flight is the one that leads to the upper landing.
  assert.ok(edgesFrom(open, bottom).includes("0,8,5"), 'the flight is the way up')
  const shut = buildGraph({ name: 't', seed: 1, cells, modules: [stair, guard], lines: [] })
  assert.equal(shut.nodeIndex.get("0,8,5"), undefined, 'the fenced landing is no node')
  assert.equal(edgesFrom(shut, shut.nodeIndex.get('0,0,0')).includes("0,8,5"), false, 'and the flight is gone')
})



const arms = (rot, e, w, n, s) => fenceArms(rot, { e, w, n, s })

test('a lone panel is full length on its rotation axis, capped at both ends', () => {
  const x = arms(0, false, false, false, false)
  assert.deepEqual([x.x0, x.x1, x.y0, x.y1], [-0.5, 0.5, 0, 0])
  assert.deepEqual([x.capE, x.capW, x.capN, x.capS], [true, true, false, false])
  const y = arms(1, false, false, false, false)
  assert.deepEqual([y.x0, y.x1, y.y0, y.y1], [0, 0, -0.5, 0.5])
  assert.deepEqual([y.capE, y.capW, y.capN, y.capS], [false, false, true, true])
})

test('a straight run has no caps in its middle and one at each end', () => {
  const mid = arms(0, true, true, false, false)
  assert.deepEqual([mid.x0, mid.x1], [-0.5, 0.5])
  assert.deepEqual([mid.capE, mid.capW, mid.capN, mid.capS], [false, false, false, false])
  const end = arms(0, false, true, false, false)
  assert.deepEqual([end.x0, end.x1], [-0.5, 0.5])
  assert.equal(end.capE, true, 'the free end caps')
  assert.equal(end.capW, false, 'the connected end does not')
})

test('an L corner draws two half arms through the centre, no overhang, no caps', () => {
  // Horizontal run ends at this cell (west neighbour) and turns north.
  const l = arms(0, false, true, true, false)
  assert.deepEqual([l.x0, l.x1, l.y0, l.y1], [-0.5, 0, 0, 0.5])
  assert.deepEqual([l.capE, l.capW, l.capN, l.capS], [false, false, false, false])
})

test('a T junction passes through and adds a half arm, never a cap', () => {
  const t = arms(0, true, true, true, false)
  assert.deepEqual([t.x0, t.x1, t.y0, t.y1], [-0.5, 0.5, 0, 0.5])
  assert.deepEqual([t.capE, t.capW, t.capN, t.capS], [false, false, false, false])
})

test('a + junction is a full cross with no caps', () => {
  const plus = arms(0, true, true, true, true)
  assert.deepEqual([plus.x0, plus.x1, plus.y0, plus.y1], [-0.5, 0.5, -0.5, 0.5])
  assert.deepEqual([plus.capE, plus.capW, plus.capN, plus.capS], [false, false, false, false])
})

test('blue steel fence keeps its full two-metre height and saved variant', () => {
  const owned = []
  for (const rot of [0, 1, 2, 3]) {
    const mod = createModule('fence-steel-blue', 2, 3, 0, 'blue', rot)
    assert.equal(mod.cfg.variant, 'steel-blue')
    const data = { ...emptyStation(), modules: [mod] }
    const group = new FenceModel({ mats: {}, data, owned }).build(mod)
    group.updateMatrixWorld(true)
    const bounds = new THREE.Box3().setFromObject(group)
    const envelope = moduleEnvelope(mod)
    assert.ok(Math.abs(bounds.min.z - 1) < 1e-6)
    assert.ok(Math.abs(bounds.max.z - 3) < 1e-6)
    assert.equal(envelope.z1, 3)
    assert.ok(bounds.min.x >= envelope.x0 - 1e-6 && bounds.max.x <= envelope.x1 + 1e-6)
    assert.ok(bounds.min.y >= envelope.y0 - 1e-6 && bounds.max.y <= envelope.y1 + 1e-6)
    assert.equal(parse(serialize(toState(data))).state.modules[0].cfg.variant, 'steel-blue')
    group.traverse(o => { if (o.isMesh) o.geometry.dispose() })
  }
  owned.forEach(mat => mat.dispose())
})

test('ordinary fences of different sub-variants do not snap to connect on the same axis', () => {
  const variants = ['fence', 'fence-gate', 'fence-iron', 'fence-steel-blue', 'fence-road-hoop', 'fence-street-picket']
  for (const aId of variants) {
    for (const bId of variants) {
      const a = createModule(aId, 0, 0, 0, 'a', 0)
      const b = createModule(bId, 1, 0, 0, 'b', 0)
      const index = fenceConnectionIndex([a, b])
      const expected = aId === bId
      assert.equal(index.connects(1, 0, 0, -1, 0, a.id, 0, a.cfg.variant), expected, `${aId} -> ${bId}`)
      assert.equal(index.connects(0, 0, 0, 1, 0, b.id, 0, b.cfg.variant), expected, `${bId} -> ${aId}`)
    }
  }
  // Legacy glass fence with omitted variant still connects to explicit 'glass'.
  const legacy = fence(0, 0, 0, 0, 'legacy')
  const explicit = createModule('fence', 1, 0, 0, 'explicit', 0)
  const idx = fenceConnectionIndex([legacy, explicit])
  assert.equal(idx.connects(1, 0, 0, -1, 0, legacy.id, 0, legacy.cfg.variant), true)
  assert.equal(idx.connects(0, 0, 0, 1, 0, explicit.id, 0, explicit.cfg.variant), true)
})

test('ordinary fences do not snap to edge-offset sound barriers in any rotation', () => {
  for (const barrierId of ['noise-barrier', 'noise-barrier-half', 'noise-barrier-railing']) {
    for (const rot of [0, 1, 2, 3]) {
      const f = createModule('fence', 0, 0, 0, 'f', 0)
      const b = createModule(barrierId, 1, 0, 0, 'b', rot)
      const index = fenceConnectionIndex([f, b])
      assert.equal(index.connects(1, 0, 0, -1, 0), false, `${barrierId} rot=${rot} must not snap to ordinary fence`)
      assert.equal(index.connects(0, 0, 0, 1, 0), true, 'ordinary fence still connects to other ordinary fences')
    }
  }
})

test('sound barrier lines cap only open ends along the exact same block edge', () => {
  const mats = Object.fromEntries(['white', 'steel', 'darkSteel', 'black', 'glass'].map(key => [key, new THREE.MeshStandardMaterial()]))
  const postNameFor = id => id === 'noise-barrier-railing' ? 'bridge-railing-post' : 'bridge-barrier-post'
  const countPosts = (group, id) => {
    let posts = 0
    group.traverse(o => { if (o.isMesh && o.name === postNameFor(id)) posts++ })
    return posts
  }
  const dispose = group => group.traverse(o => { if (o.isMesh) o.geometry.dispose() })
  try {
    for (const id of ['noise-barrier', 'noise-barrier-half', 'noise-barrier-railing']) {
      for (const rot of [0, 1, 2, 3]) {
        const stepX = rot === 0 ? 1 : rot === 2 ? -1 : 0
        const stepY = rot === 1 ? 1 : rot === 3 ? -1 : 0
        const a = createModule(id, 0, 0, 0, 'a', rot)
        const b = createModule(id, stepX, stepY, 0, 'b', rot)
        const c = createModule(id, stepX * 2, stepY * 2, 0, 'c', rot)
        const line = [a, b, c]
        const index = fenceConnectionIndex(line)
        assert.deepEqual(noiseBarrierCaps(a, index.fencesAt), { start: true, end: false }, `${id} rot=${rot} start tile`)
        assert.deepEqual(noiseBarrierCaps(b, index.fencesAt), { start: false, end: false }, `${id} rot=${rot} middle tile`)
        assert.deepEqual(noiseBarrierCaps(c, index.fencesAt), { start: false, end: true }, `${id} rot=${rot} end tile`)

        const data = { ...emptyStation(), modules: line }
        const ga = new FenceModel({ mats, data }).build(a)
        const gb = new FenceModel({ mats, data }).build(b)
        const gc = new FenceModel({ mats, data }).build(c)
        assert.equal(countPosts(ga, id), 2, `${id} rot=${rot} start tile has centre + start end-cap beam`)
        assert.equal(countPosts(gb, id), 1, `${id} rot=${rot} interior tile has centre post only`)
        assert.equal(countPosts(gc, id), 2, `${id} rot=${rot} end tile has centre + end-cap beam`)
        dispose(ga); dispose(gb); dispose(gc)
      }

      // Standalone single tile caps both ends (3 posts total).
      const solo = createModule(id, 0, 0, 0, 'solo', 0)
      const soloData = { ...emptyStation(), modules: [solo] }
      const gSolo = new FenceModel({ mats, data: soloData }).build(solo)
      assert.equal(countPosts(gSolo, id), 3, `${id} standalone tile caps both ends`)
      dispose(gSolo)

      // Opposite block edges (rot 0 south vs rot 2 north) or perpendicular (rot 0 vs rot 1) do NOT snap.
      const south = createModule(id, 0, 0, 0, 'south', 0)
      const north = createModule(id, 1, 0, 0, 'north', 2)
      const perp = createModule(id, -1, 0, 0, 'perp', 1)
      const misaligned = fenceConnectionIndex([south, north, perp])
      assert.deepEqual(noiseBarrierCaps(south, misaligned.fencesAt), { start: true, end: true })
      assert.deepEqual(noiseBarrierCaps(north, misaligned.fencesAt), { start: true, end: true })
      assert.deepEqual(noiseBarrierCaps(perp, misaligned.fencesAt), { start: true, end: true })
    }

    // Taller barrier beside shorter barrier on the same edge keeps its own cap while shorter butts into it.
    const tall = createModule('noise-barrier', 0, 0, 0, 'tall', 0)
    const rail = createModule('noise-barrier-railing', 1, 0, 0, 'rail', 0)
    const mixed = fenceConnectionIndex([tall, rail])
    assert.deepEqual(noiseBarrierCaps(tall, mixed.fencesAt), { start: true, end: true })
    assert.deepEqual(noiseBarrierCaps(rail, mixed.fencesAt), { start: false, end: true })
  } finally {
    Object.values(mats).forEach(m => m.dispose())
  }
})
