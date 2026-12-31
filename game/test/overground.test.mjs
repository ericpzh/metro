import { TRACK_UNDERFLOOR_DROP, TRACK_BED_DROP } from '../src/sim/constants.ts'
import { trainOriginForScale, trainScaleForStorey } from '../src/sim/stock.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule, toState, paintRoofSurface, paintStairSurface, addEquipment, syncBridgePillars, removeModule, paintBridgeSurface } from '../src/build/model.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { hangerRoofZ } from '../src/sim/hangers.ts'
import { extendedPillar } from '../src/sim/structures.ts'
import { groundHoleAt, groundHoleReader, withGround } from '../src/sim/ground.ts'
import { blockIndex } from '../src/sim/blockIndex.ts'
import { equipmentReason, moduleEnvelope, moduleFootprint, blockReason, wallSide } from '../src/sim/placement.ts'
import { checkModulePlacements } from '../src/build/validation.ts'
import { exitDoorCell, exitFloorAt, exitWallPlanes, exitRunSnap, exitDoorwayOffset } from '../src/sim/exits.ts'
import { buildGraph } from '../src/sim/station.ts'
import { commitTrack, makeTrack, makeBridge, derivePlatformEdges, trackBlockReason } from '../src/build/rail.ts'
import { rotateLocal } from '../src/sim/track.ts'
import { serialize, parse } from '../src/persistence/save.ts'
import { finishesInUse } from '../src/render/materials.ts'
import { PaintTool } from '../src/app/tools/PaintTool.ts'
import { DeleteTool } from '../src/app/tools/DeleteTool.ts'
import { useStore, folderTiles } from '../src/app/store.ts'
import { PillarModel } from '../src/render/models/pieces/PillarModel.ts'
import { RoofModel } from '../src/render/models/pieces/RoofModel.ts'
import { StairModel } from '../src/render/models/pieces/StairModel.ts'
import { TrackModel } from '../src/render/models/pieces/TrackModel.ts'
import { bridgeBarrierCaps } from '../src/render/models/pieces/TrackGantry.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { retainedModuleIds } from '../src/render/moduleDependencies.ts'
import { moduleLevels } from '../src/render/scene/systems/SceneSystem.ts'

const pillar = (size = 'slim') => createModule(`pillar-${size}`, 0, 0, 0, 'pillar')
const mat = new THREE.MeshStandardMaterial()
const ctx = { finish: () => mat, mats: { white: mat, darkSteel: mat, steel: mat }, data: { name: '动物园', cells: [], modules: [], lines: [] } }
const sizeOf = (obj) => new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3())

test('short stair blocks have two paintable steps and half-metre collision bounds', () => {
  for (let rot = 0; rot < 4; rot++) {
    const m = createModule('stair-block', 0, 0, 0, 'short', rot, 0.5)
    const painted = { ...m, cfg: { ...m.cfg, finish: 'floor.tile#2266cc' } }
    const model = new StairModel(ctx).build(painted)
    const size = sizeOf(model)
    for (const [axis, expected] of [['x', 1], ['y', 1], ['z', 0.5]]) assert.ok(Math.abs(size[axis] - expected) < 1e-6)
    assert.equal(model.children.length, 2)
    const box = moduleEnvelope(m)
    assert.equal(box.z1 - box.z0, 0.5)
    assert.ok(Number.isInteger(m.to.z), 'landing references retain the document grid')
    // The document, as the load path holds it: a five-metre station stamps its grid
    // onto every module, so the round trip is compared against that, not the literal.
    const data = { ...toState(emptyStation()), modules: [painted] }
    const loaded = parse(serialize(data))
    assert.equal(loaded.ok, true)
    assert.deepEqual(loaded.state.modules, toState(data).modules)
  }
})

test('small stair blocks fit one cube, paint all four steps and connect neighbouring heights', () => {
  for (let rot = 0; rot < 4; rot++) {
    const m = createModule('stair-block', 0, 0, 0, 'steps', rot, 99)
    assert.equal(m.cfg.width, 1, 'this variant ignores the normal stair width setting')
    const size = sizeOf(new StairModel(ctx).build(m))
    for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(size[axis] - 1) < 1e-6)
    assert.equal(equipmentReason([], [], m, true), '')
    assert.equal(equipmentReason([{ x: 0, y: 0, z: 1, fill: 'solid' }], [], m, true), 'occupied')
    assert.equal(blockReason([], [m], 0, 0, 1).reason, 'equipment', 'blocks cannot bury the steps')
    const upper = { ...m.to, fill: 'solid' }
    const state = { ...toState(emptyStation()), cells: [upper] }
    const added = addEquipment(state, m)
    assert.equal(added.cells, state.cells, 'a stair block never carves surrounding floors')
    const painted = paintStairSurface(added, m.id, 'floor.tile#2266cc')
    const materials = []
    const model = new StairModel({ ...ctx, data: painted, finish: (id) => { materials.push(id); return mat } }).build(painted.modules[0])
    assert.equal(model.children.length, 4)
    assert.deepEqual(materials, ['floor.tile#2266cc'])
    assert.ok(finishesInUse(painted).has('floor.tile#2266cc'))
    assert.deepEqual(parse(serialize(painted)).state.modules, toState(painted).modules)
    const graph = buildGraph(painted)
    assert.equal(graph.nodeIndex.has('0,0,0'), false, 'walkers never walk through the solid stair body')
    assert.equal(graph.servers.filter((s) => s.kind === 'stair').length, 2, 'the metre-high flight is usable in both directions')
  }
})

test('pillars draw five-metre segments, extend by five and stop walkers on their column', () => {
  for (const size of ['slim', 'thick']) {
    const m = pillar(size)
    const model = new PillarModel(ctx).build(m)
    const dimensions = sizeOf(model)
    assert.ok(Math.abs(dimensions.z - 5) < 1e-6)
    assert.ok(Math.abs(dimensions.x - (size === 'thick' ? 1 : 0.3)) < 1e-6)
    const grown = extendedPillar(m)
    assert.equal(grown.cfg.height, 10)
    assert.equal(equipmentReason([], [], m, true), '')
    assert.equal(equipmentReason([{ x: 0, y: 0, z: 9, fill: 'solid' }], [], grown, true), 'occupied')
    const graph = buildGraph({ ...ctx.data, modules: [m] })
    assert.equal(graph.nodeIndex.has('0,0,0'), false)
  }
})

test('the slim pillar R cycle selects nine in-cell positions used by both drawing and collision', () => {
  const offsets = [[0, 0], [-0.35, 0.35], [0, 0.35], [0.35, 0.35], [-0.35, 0], [0.35, 0], [-0.35, -0.35], [0, -0.35], [0.35, -0.35]]
  useStore.setState({ moduleType: 'pillar-slim', moduleRot: 0 })
  for (let position = 0; position < 9; position++) {
    const mod = { ...pillar('slim'), rot: position }
    const box = moduleEnvelope(mod)
    const model = new PillarModel(ctx).build(mod)
    const bounds = new THREE.Box3().setFromObject(model)
    const centre = bounds.getCenter(new THREE.Vector3())
    assert.ok(Math.abs(offsets[position][0] - (centre.x - mod.x - 0.5)) < 1e-6 && Math.abs(offsets[position][1] - (centre.y - mod.y - 0.5)) < 1e-6, `R position ${position + 1} draws at its named in-cell offset`)
    assert.ok(Math.abs(centre.x - (box.x0 + box.x1) / 2) < 1e-6, `position ${position + 1} drawing and collision share X`)
    assert.ok(Math.abs(centre.y - (box.y0 + box.y1) / 2) < 1e-6, `position ${position + 1} drawing and collision share Y`)
    useStore.getState().rotateModule()
    assert.equal(useStore.getState().moduleRot, (position + 1) % 9, 'R cycles through all nine in-cell positions')
  }
  assert.equal(useStore.getState().moduleRot, 0, 'the ninth position wraps to the centre')
})

test('the roof places as a fixed 1x1 quarter-metre tile and uses the material finish', () => {
  const m = createModule('roof', 0, 0, 0, 'roof')
  assert.deepEqual(m.cfg, {})
  const finished = { ...m, cfg: { finish: 'wall.enamel#2266cc' } }
  const seen = []
  const model = new RoofModel({ ...ctx, finish: (id) => { seen.push(id); return mat } }).build(finished)
  const dimensions = sizeOf(model)
  assert.ok(Math.abs(dimensions.z - 0.25) < 1e-6)
  assert.equal(dimensions.x, 1)
  assert.equal(dimensions.y, 1)
  assert.deepEqual(seen, ['wall.enamel#2266cc'])
  assert.equal(equipmentReason([], [pillar()], m, true), '', 'roof touches the support top')
  assert.equal(equipmentReason([{ x: 0, y: 0, z: 6, fill: 'solid' }], [], m, true), 'occupied')
  const beside = { ...m, id: 'roof-2', x: 1 }
  assert.equal(equipmentReason([], [m], beside, true), '')
  assert.equal(equipmentReason([], [m], { ...beside, x: 0 }, true), 'occupied')
})

test('thin roof upper and lower snaps meet the corresponding block boundaries', () => {
  const base = createModule('roof', 0, 0, 3, 'roof')
  for (const [plateSnap, expected] of [['lower', [3, 3.25]], ['upper', [3.75, 4]]]) {
    const roof = { ...base, cfg: { ...base.cfg, plateSnap } }
    const envelope = moduleEnvelope(roof)
    const model = new RoofModel(ctx).build(roof)
    const bounds = new THREE.Box3().setFromObject(model)
    assert.deepEqual([envelope.z0, envelope.z1], expected, `${plateSnap} collision bounds touch the cell boundary`)
    assert.ok(Math.abs(bounds.min.z - expected[0]) < 1e-6, `${plateSnap} rendered slab begins at the matching bound`)
    assert.ok(Math.abs(bounds.max.z - expected[1]) < 1e-6, `${plateSnap} rendered slab ends at the matching bound`)
    assert.deepEqual(moduleLevels(roof), [0], `${plateSnap} remains assigned to the same five-metre storey band`)
  }
})

// Compare outward-facing triangles on the same plane. Shared edges and abutting
// faces are fine, but overlapping areas compete for the same depth samples.
function assertRoofFaces(model, label) {
  const planes = new Map()
  const eps = 1e-5
  for (const { geometry } of model.children) {
    for (let i = 0; i < geometry.index.count; i += 3) {
      const tri = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(
        geometry.attributes.position, geometry.index.getX(i + k)))
      const normal = THREE.Triangle.getNormal(...tri, new THREE.Vector3())
      const key = [...normal, normal.dot(tri[0])].map(v => Math.round(v / eps)).join(',')
      const faces = planes.get(key) ?? []
      const axes = tri.map((p, j) => p.clone().sub(tri[(j + 1) % 3]).cross(normal).normalize())
      for (const face of faces) {
        const separate = [...axes, ...face.axes].some(axis => {
          const a = tri.map(p => p.dot(axis)), b = face.tri.map(p => p.dot(axis))
          return Math.max(...a) <= Math.min(...b) + eps || Math.max(...b) <= Math.min(...a) + eps
        })
        assert.ok(separate, label + ' overlapping roof faces ' + key)
      }
      faces.push({ tri, axes })
      planes.set(key, faces)
    }
  }
}

test('station roof trim has no coplanar overlaps at bay ends or eaves', () => {
  for (const variant of ['vault', 'wave', 'solar']) {
    for (const width of [4, 8, 12]) {
      const roof = createModule('roof-' + variant, 0, 0, 0, 'bay', 0, width)
      for (const detail of ['high', 'balanced', 'low']) {
        const builder = new RoofModel({ ...ctx, detail })
        assertRoofFaces(builder.build(roof), [variant, width, detail].join('/'))
      }
    }
  }
})

test('station roofs meet the pillars and adjacent bays, and hangers reach the real underside', () => {
  const glass = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide })
  const steel = new THREE.MeshStandardMaterial()
  const gateNavy = new THREE.MeshStandardMaterial()
  const builder = new RoofModel({ ...ctx, mats: { steel, glass, gateNavy, darkSteel: steel } })
  for (const variant of ['vault', 'wave', 'solar']) {
    for (const d of [4, 8, 12]) {
      const roof = createModule('roof-' + variant, 0, 0, 0, 'bay', 0, d)
      const model = builder.build(roof)
      const bounds = new THREE.Box3().setFromObject(model)
      assert.deepEqual([roof.w, roof.d, roof.cfg.variant], [4, d, variant])
      assert.ok(bounds.min.distanceTo(new THREE.Vector3(0, 0, 6)) < .001)
      assert.ok(Math.abs(bounds.max.x - 4) < .001 && Math.abs(bounds.max.y - d) < .001)
      assert.ok(Math.abs(bounds.max.z - 11) < .07)
      assert.equal(equipmentReason([], [roof], { ...roof, id: 'next', x: 4 }, true), '')
      assert.equal(equipmentReason([], [roof], { ...roof, id: 'overlap', x: 3 }, true), 'occupied')
      assert.equal(model.children.some(m => m.material === gateNavy), variant === 'solar')
      const skins = model.children.filter(m => m.material === mat || m.material === glass)
      assert.equal(skins.length, 2)
      for (let y = 0; y < d; y++) {
        const ray = new THREE.Raycaster(new THREE.Vector3(.5, y + .5, 1), new THREE.Vector3(0, 0, 1))
        const ceiling = ray.intersectObjects(skins)[0].point.z
        const backing = hangerRoofZ([], [roof], { z: 0 }, 0, y)
        assert.ok(Math.abs(ceiling - backing) < 1e-5, variant + '/' + d + '/' + y)
      }
    }
  }
})

test('a painted station roof run retains its sections and glazing through save and load', () => {
  const modules = ['vault', 'wave', 'solar'].map((variant, i) =>
    createModule('roof-' + variant, i * 4, 0, 0, variant, 0, 12))
  const painted = paintRoofSurface({ ...toState(emptyStation()), modules }, 'wave', 'roof.aluzinc', true)
  const loaded = parse(serialize(painted))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules.map(m => [m.cfg.variant, m.cfg.finish, m.d]),
    ['vault', 'wave', 'solar'].map(variant => [variant, 'roof.aluzinc', 12]))
})

test('both truss styles paint only their roof sheets and retain metal supports at every width', () => {
  const metal = new THREE.MeshStandardMaterial({ color: 0xb7bdc4, metalness: 0.4 })
  for (const [style, prefix] of [['truss', 'roof-truss'], ['tapered-truss', 'roof-tapered']]) {
    for (const width of [4, 8, 12]) {
      const id = prefix
      const roof = createModule(id, 0, 0, 0, `${id}-${width}`, 0, width)
      assert.deepEqual([roof.w, roof.d, roof.cfg.variant], [4, width, style])
      const painted = { ...roof, cfg: { ...roof.cfg, finish: 'wall.enamel#2266cc' } }
      const model = new RoofModel({ ...ctx, mats: { ...ctx.mats, steel: metal }, finish: () => mat }).build(painted)
      const dimensions = sizeOf(model)
      assert.ok(Math.abs(dimensions.x - 4) < 0.01)
      assert.ok(Math.abs(dimensions.y - width) < 0.05)
      assert.ok(dimensions.z > (style === 'truss' ? 1.5 : 2), `${id} has a deep visible structure`)
      assert.equal(model.children.filter((child) => child.material === mat).length, 2, `${id} paints only the two roof sheets`)
      assert.ok(model.children.slice(2).every((child) => child.material === metal), `${id} keeps every beam and brace metallic`)
      for (const child of model.children) {
        const colors = child.geometry.getAttribute('color')
        assert.ok(colors, `${id}: finish materials require vertex colours on sheets and beams`)
        assert.equal(colors.count, child.geometry.getAttribute('position').count)
        assert.ok([...colors.array].every((value) => value === 1), 'neutral vertex colours preserve the painted finish instead of rendering black')
        const uv = child.geometry.getAttribute('uv')
        const dimensions = child.geometry.parameters
        const us = [16, 17, 18, 19].map((i) => uv.getX(i))
        assert.ok(Math.abs(Math.max(...us) - Math.min(...us) - dimensions.width) < 1e-5, 'top-face textures repeat once per metre')
      }
      const box = moduleEnvelope(roof)
      assert.ok(box.z1 - box.z0 > 2)
      if (width === 12) assert.deepEqual(moduleLevels(roof), [5, 10], 'the broad ridge remains visible on the upper storey')
      assert.equal(equipmentReason([{ x: 2, y: Math.floor(width / 2), z: Math.floor(box.z1 - 0.1), fill: 'solid' }], [], roof, true), 'occupied', 'the ridge is part of placement')
      assert.equal(equipmentReason([], [roof], { ...roof, id: 'next', x: 4 }, true), '', 'adjacent bays join without overlap')
      assert.equal(equipmentReason([], [roof], { ...roof, id: 'overlap', x: 3 }, true), 'occupied')
      const bottom = model.children.filter((child) => child.name === 'roof-bottom-chord')
      assert.ok(bottom.length > 0)
      assert.ok(bottom.every((child) => Math.abs(sizeOf(child).x - 4) < 1e-6 && Math.abs(sizeOf(child).y - 0.4) < 1e-6), `${id} lower beams span the whole bay with a heavy 40 cm section`)
      if (style === 'tapered-truss') assert.equal(bottom.length, 1, 'the tapered roof has one central bottom beam')
    }
  }
})

test('five-metre truss assemblies rest on the posts and connect lower frames across dragged bays', () => {
  for (const style of ['roof-truss', 'roof-tapered']) {
    for (const width of [4, 8, 12]) {
      for (let rot = 0; rot < 4; rot++) {
        const roof = createModule(style, 0, 0, 0, 'first', rot, width)
        const model = new RoofModel(ctx).build(roof)
        const bounds = new THREE.Box3().setFromObject(model)
        const postTop = new THREE.Box3().setFromObject(new PillarModel(ctx).build(pillar())).max.z
        assert.ok(Math.abs(bounds.min.z - postTop) < 1e-6, 'the lower frame meets the five-metre support top')
        assert.ok(Math.abs(bounds.max.z - bounds.min.z - 5) < 1e-6, `${style} at ${width} m has exactly five metres of height including cladding`)
        const envelope = moduleEnvelope(roof)
        assert.ok(Math.abs(envelope.z0 - bounds.min.z) < 1e-6)
        assert.ok(Math.abs(envelope.z1 - bounds.max.z) < 1e-6, 'placement reserves the full drawn height')
        const [x, y] = rotateLocal(rot, 4, 0)
        const next = new RoofModel(ctx).build({ ...roof, id: 'next', x, y })
        next.updateMatrixWorld(true)
        const firstChords = model.children.filter((child) => child.name === 'roof-bottom-chord')
        const nextChords = next.children.filter((child) => child.name === 'roof-bottom-chord')
        const axis = rot % 2 === 0 ? 'x' : 'y'
        for (let i = 0; i < firstChords.length; i++) {
          const a = new THREE.Box3().setFromObject(firstChords[i])
          const b = new THREE.Box3().setFromObject(nextChords[i])
          assert.ok(Math.min(Math.abs(a.max[axis] - b.min[axis]), Math.abs(b.max[axis] - a.min[axis])) < 1e-6, 'adjacent bottom chords meet without daylight at the bay seam')
        }
        if (style === 'roof-tapered') {
          const ribs = model.children.filter((child) => child.geometry.parameters.width === 0.12)
          assert.equal(ribs.length, 2 * width, 'the tapered web uses half the original ribs across every width')
        }
      }
    }
  }
})

test('roof paint handles single tiles and connected surfaces without changing floor or other levels', () => {
  const modules = [createModule('roof', 0, 0, 0, 'a'), createModule('roof', 1, 0, 0, 'b'), createModule('roof', 1, 1, 0, 'c'), createModule('roof', 4, 0, 0, 'gap'), createModule('roof', 0, 0, 4, 'upper')]
  const state = { ...toState(emptyStation()), modules }
  const single = paintRoofSurface(state, 'a', 'wall.enamel#2266cc')
  assert.equal(single.modules[0].cfg.finish, 'wall.enamel#2266cc')
  assert.equal(single.modules[1].cfg.finish, undefined)
  assert.ok(finishesInUse(single).has('wall.enamel#2266cc'), 'the roof keeps its painted material alive across scene rebuilds')
  const all = paintRoofSurface(single, 'a', 'floor.tile', true)
  assert.deepEqual(all.modules.map((m) => m.cfg.finish), ['floor.tile', 'floor.tile', 'floor.tile', undefined, undefined])
  assert.equal(all.cells, state.cells)
  assert.equal(state.modules[0].cfg.finish, undefined, 'undo retains the original unpainted document')
  assert.equal(paintRoofSurface(all, 'a', 'floor.tile', true), all, 'same finish makes no undo entry')
  const loaded = parse(serialize(all))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, toState(all).modules)
  const cleared = paintRoofSurface(all, 'a', null, true)
  assert.ok(cleared.modules.every((m) => m.cfg.finish === undefined))
})

test('surface paint crosses the shared edge of two truss bays', () => {
  const modules = [createModule('roof-truss', 0, 0, 0, 'a'), createModule('roof-tapered', 4, 0, 0, 'b'), createModule('roof', 8, 0, 0, 'c'), createModule('roof-truss', 10, 0, 0, 'gap')]
  const state = { ...toState(emptyStation()), modules }
  const painted = paintRoofSurface(state, 'a', 'ceil.metal', true)
  assert.deepEqual(painted.modules.map((m) => m.cfg.finish), ['ceil.metal', 'ceil.metal', 'ceil.metal', undefined])
})

test('doorway frames sit against the near block edge in every rotation', () => {
  for (let rot = 0; rot < 4; rot++) {
    const [dx, dy] = exitDoorwayOffset(rot)
    const [expectedX, expectedY] = rotateLocal(rot, 0, -0.3)
    assert.ok(Math.abs(dx - expectedX) < 1e-9)
    assert.ok(Math.abs(dy - expectedY) < 1e-9)
    assert.ok(Math.abs(Math.hypot(dx, dy) + 0.2 - 0.5) < 1e-9, 'the foot touches the edge while staying inside the tile')
  }
})

test('doorway exits register in the graph in every width and rotation without carving a pit', () => {
  for (let bays = 1; bays <= 3; bays++) for (let rot = 0; rot < 4; rot++) {
    const m = createModule(`exit-doorway-${bays}`, 0, 0, 0, 'exit', rot)
    const bounds = moduleEnvelope(m)
    assert.equal(Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0), bays + 2)
    assert.deepEqual(exitWallPlanes(m), [])
    assert.equal(exitFloorAt([m], 0, 0, 0), false)
    assert.equal(exitRunSnap([m], 0, 0, 0), null)
    const graph = buildGraph({ ...ctx.data, modules: [m] })
    assert.equal(graph.exits.length, 1)
    assert.equal(graph.exits[0].node, graph.nodeIndex.get(exitDoorCell(m).join(',')))
  }
})

test('doorway exits accept supported floors at any nonnegative height and remain graph exits', () => {
  for (let bays = 1; bays <= 3; bays++) for (let rot = 0; rot < 4; rot++) {
    for (const z of [0, 1, 4, 7, 12]) {
      const m = createModule(`exit-doorway-${bays}`, 0, 0, z, 'exit', rot)
      const cells = Array.from({ length: 81 }, (_, i) => ({ x: i % 9 - 4, y: Math.floor(i / 9) - 4, z, fill: 'solid' }))
      const [wx, wy] = wallSide(rot)
      cells.push({ x: m.x + wx, y: m.y + wy, z: z + 1, fill: 'solid' })
      assert.equal(equipmentReason(cells, [], m, true), '')
      const preview = checkModulePlacements({ cells, modules: [] }, [{ id: m.id, module: m, layer: true }])
      assert.deepEqual(preview.accepted, [m.id])
      const graph = buildGraph({ ...ctx.data, cells, modules: [m] })
      assert.equal(graph.exits.length, 1)
      const doorwayNode = graph.nodeIndex.get(exitDoorCell(m).join(','))
      assert.notEqual(doorwayNode, undefined, 'the doorway opens onto a walkable floor node')
      assert.equal(graph.exits[0].node, doorwayNode)
    }
    const below = createModule(`exit-doorway-${bays}`, 0, 0, -1, 'exit', rot)
    const cells = moduleFootprint(below).map(([x, y]) => ({ x, y, z: -1, fill: 'solid' }))
    assert.equal(equipmentReason(cells, [], below, true), 'exit-below-ground')
    const preview = checkModulePlacements({ cells, modules: [] }, [{ id: below.id, module: below, layer: true }])
    assert.equal(preview.refused.get(below.id), 'exit-below-ground')
  }
  for (const style of ['covered', 'uncovered']) {
    for (const z of [0, 1, 2, 3]) {
      const m = createModule(`exit-${style}-1`, 0, 0, z, 'exit')
      const footprint = moduleFootprint(m).map(([x, y]) => ({ x, y, z, fill: 'solid' }))
      assert.equal(equipmentReason(footprint, [], m, true), '', `exit at z=${z} should be placeable`)
    }
    const m = createModule(`exit-${style}-1`, 0, 0, 4, 'exit')
    assert.equal(equipmentReason([], [], m, true), 'exit-on-slab')
  }
})

test('虚拟 exits are 1x1 surface pillars: refused below ground, a graph node at their own cell', () => {
  // The 虚拟 exit reuses the 导向柱 reservation and needs a floor like one, but
  // stays an exit: the graph serves its own cell and it carves no pit.
  for (let rot = 0; rot < 4; rot++) {
    const m = createModule('exit-virtual', 0, 0, 0, 'exit', rot)
    const bounds = moduleEnvelope(m)
    assert.deepEqual([bounds.x1 - bounds.x0, bounds.y1 - bounds.y0, bounds.z1 - bounds.z0], [1, 1, 4])
    assert.deepEqual(exitWallPlanes(m), [])
    assert.equal(exitFloorAt([m], 0, 0, 0), false)
    assert.equal(exitRunSnap([m], 0, 0, 0), null)
    const graph = buildGraph({ ...ctx.data, modules: [m] })
    assert.equal(graph.exits.length, 1)
    assert.equal(graph.exits[0].node, graph.nodeIndex.get(exitDoorCell(m).join(',')))
    assert.deepEqual(exitDoorCell(m), [0, 0, 0])
  }
  const raised = createModule('exit-virtual', 0, 0, 4, 'exit')
  const cells = [{ x: 0, y: 0, z: 4, fill: 'solid' }]
  assert.equal(equipmentReason(cells, [], raised, true), '')
  const preview = checkModulePlacements({ cells, modules: [] }, [{ id: raised.id, module: raised, layer: true }])
  assert.deepEqual(preview.accepted, [raised.id], 'preview and release agree on a supported floor')
  const graph = buildGraph({ ...ctx.data, cells, modules: [raised] })
  assert.equal(graph.exits.length, 1, 'a raised pillar is still a graph exit at its own cell')
  const loaded = parse(serialize({ ...toState(emptyStation()), modules: [raised] }))
  assert.equal(loaded.ok, true)
  assert.equal(loaded.state.modules[0].cfg.style, 'virtual', 'the style survives save/load')
  const below = createModule('exit-virtual', 0, 0, -1, 'exit')
  const underground = [{ x: 0, y: 0, z: -1, fill: 'solid' }]
  assert.equal(equipmentReason(underground, [], below, true), 'outdoor-below-ground')
  const refused = checkModulePlacements({ cells: underground, modules: [] }, [{ id: below.id, module: below, layer: true }])
  assert.equal(refused.refused.get(below.id), 'outdoor-below-ground')
})

test('bridge piers are thick, centred, spaced eight metres, saved once and removed with the bridge', () => {
  for (let rot = 0; rot < 4; rot++) {
    const bridge = { ...createModule('bridge', 0, 0, 4, 'bridge', rot), w: 24 }
    const state = commitTrack(toState(emptyStation()), bridge)
    const piers = state.modules.filter((m) => m.type === 'pillar')
    assert.equal(piers.length, 3)
    assert.deepEqual(piers.map((m) => [m.x, m.y]), [4, 12, 20].map((x) => rotateLocal(rot, x, 1)))
    assert.ok(piers.every((m) => m.cfg.size === 'thick' && m.cfg.bridgeId === bridge.id))
    for (const pier of piers) {
      const model = new PillarModel({ ...ctx, data: { ...ctx.data, modules: state.modules } }).build(pier)
      assert.ok(Math.abs(new THREE.Box3().setFromObject(model).max.z - 3) < 1e-6, 'pier meets the deck underside')
      assert.equal(moduleEnvelope(pier).z1, 3, 'collision stops at the same contact plane')
    }
    assert.equal(syncBridgePillars(state), state, 'repeated generation never duplicates piers')
    assert.deepEqual(parse(serialize(state)).state.modules, toState(state).modules)
    assert.deepEqual(removeModule(state, bridge.id).modules, [], 'teardown removes only the bridge and its owned piers')
  }
})

test('bridge piers reuse existing supports and refuse collisions beneath the deck', () => {
  const bridge = createModule('bridge', 0, 0, 5, 'bridge')
  const manual = createModule('pillar-thick', 4, 1, 0, 'manual')
  const state = { ...toState(emptyStation()), modules: [manual] }
  const built = commitTrack(state, bridge)
  assert.equal(built.modules.filter((m) => m.type === 'pillar').length, 1)
  assert.deepEqual(removeModule(built, bridge.id).modules, [manual], 'a manual support survives bridge removal')
  const obstructed = { ...toState(emptyStation()), modules: [createModule('desk', 4, 1, 0, 'desk')] }
  assert.equal(commitTrack(obstructed, bridge), obstructed, 'a pier cannot be placed through equipment below the bridge')
})

test('B deletes a generated pier permanently while preserving its bridge, with undo and redo', () => {
  const bridge = { ...createModule('bridge', 0, 0, 4, 'bridge'), w: 24 }
  const state = commitTrack(toState(emptyStation()), bridge)
  const pier = state.modules.find((m) => m.type === 'pillar')
  useStore.setState({ station: state, past: [], future: [], tool: 'delete' })
  const scene = { setGhost() {}, setModulePreview() {}, setCollisionHighlight() {}, setCursor() {}, setFencePreview() {} }
  const tool = new DeleteTool({ scene: () => scene, pickModule: () => pier.id, drag: { current: null } })
  const info = { clientX: 0, clientY: 0, button: 0, buttons: 1, hit: { cell: [pier.x, pier.y, pier.z], solid: false }, preventDefault() {} }
  tool.onDown(info)
  tool.onUp(info)
  const deleted = useStore.getState().station
  assert.ok(deleted.modules.some((m) => m.id === bridge.id), 'deleting the pier leaves its bridge')
  assert.ok(!deleted.modules.some((m) => m.id === pier.id))
  assert.equal(deleted.modules.filter((m) => m.type === 'pillar').length, 2)
  assert.equal(syncBridgePillars(deleted), deleted, 'automatic sync respects the deletion')
  assert.ok(!parse(serialize(deleted)).state.modules.some((m) => m.id === pier.id), 'loading respects the deletion')
  useStore.getState().undo()
  assert.ok(useStore.getState().station.modules.some((m) => m.id === pier.id))
  useStore.getState().redo()
  useStore.getState().commit({ ...useStore.getState().station, name: 'edited after deletion' })
  assert.ok(!useStore.getState().station.modules.some((m) => m.id === pier.id), 'later edits do not respawn it')
})

test('open track is legal from grade up and cuts street pavement only where its bed needs room', () => {
  const state = toState(emptyStation())
  for (let rot = 0; rot < 4; rot++) {
    const underground = createModule('bridge', 0, 0, -1, 'underground', rot)
    assert.equal(trackBlockReason(state, underground), 'floor')
    assert.equal(commitTrack(state, underground), state)
    assert.equal(equipmentReason([], [], underground, true), 'bridge-below-ground')
    assert.equal(checkModulePlacements(state, [{ id: underground.id, module: underground, layer: true }]).refused.get(underground.id), 'bridge-below-ground')
    for (const z of [0, 1, 2, 3]) {
      const track = { ...createModule('bridge', 0, 0, z, 'track', rot), w: 16 }
      track.cfg.bridgeRailing = 'none'
      const [x, y] = rotateLocal(rot, 4, 1)
      const cells = [{ x, y, z: -4, fill: 'solid' }]
      const site = { ...state, cells }
      assert.equal(trackBlockReason(site, track), null)
      const built = commitTrack(site, track)
      const cutsGround = z < 2
      assert.equal(groundHoleAt(built.cells, built.modules, x, y), cutsGround)
      assert.equal(groundHoleReader(built.cells, built.modules)(x, y), cutsGround)
      assert.equal(blockIndex(built.cells, built.modules).ground(x, y, 0), !cutsGround)
      if (cutsGround) {
        assert.equal(blockReason(built.cells, built.modules, x, y, 0).reason, 'track')
        assert.equal(blockReason(built.cells, built.modules, x, y, 0, blockIndex(built.cells, built.modules)).reason, 'track')
      }
      assert.equal(withGround(built.cells, built.modules).some(c => c.x === x && c.y === y && c.z === 0), !cutsGround)
      assert.equal(built.modules.filter(m => m.type === 'pillar').length, z === 3 ? 2 : 0)
      const saved = parse(serialize(built)).state
      assert.deepEqual(saved.modules, built.modules)
      const stalePier = { ...createModule('pillar-thick', x, y, -4, 'track:pillar:4'), cfg: { size: 'thick', height: z + 4, bridgeId: track.id } }
      if (z < 3) assert.deepEqual(syncBridgePillars({ ...built, modules: [...built.modules, stalePier] }).modules, built.modules)
    }
  }
})

test('a platform track at 1 m cuts street pavement below its recessed bed, while 2 m leaves the street intact', () => {
  const base = toState(emptyStation())
  const line = { id: '1', name: '1号线', colour: '#f0b429', stock: 'B', cars: 2, power: 'third-rail', psd: 'full', direction: 'up', headwayProfile: { peak: 150, offpeak: 240, late: 480 }, alightPerTrain: 200, terminus: 'through', upTerminus: '', downTerminus: '', travelSign: 1, stations: [] }
  for (const z of [1, 2]) {
    const cells = []
    for (let x = 0; x < 6; x++) for (let y = 0; y < 5; y++) cells.push({ x, y, z, fill: 'solid' })
    const site = { ...base, cells, lines: [line] }
    const track = makeTrack({ id: 'plat', lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 1, z, w: 6, d: 3 })
    assert.equal(trackBlockReason(site, track), null)
    const built = commitTrack(site, track)
    const cutsGround = z === 1
    assert.equal(groundHoleAt(built.cells, built.modules, 2, 2), cutsGround)
    assert.equal(groundHoleReader(built.cells, built.modules)(2, 2), cutsGround)
    assert.equal(blockIndex(built.cells, built.modules).ground(2, 2, 0), !cutsGround)
    assert.equal(withGround(built.cells, built.modules).some(c => c.x === 2 && c.y === 2 && c.z === 0), !cutsGround)
    assert.equal(blockReason(built.cells, built.modules, 2, 2, 0).reason, cutsGround ? 'track' : '')
    assert.equal(blockReason(built.cells, built.modules, 2, 2, 0, blockIndex(built.cells, built.modules)).reason, cutsGround ? 'track' : '')
    assert.equal(built.modules.filter(m => m.type === 'platform-edge').length, 2, 'platform edges still derive beside the raised bed')
  }
})

test('the no-railing variant renders only the bed and rail hardware at grade and on the viaduct', () => {
  for (const z of [0, 1, 2, 3]) {
    const track = createModule('bridge', 0, 0, z, 'track')
    const withRailing = new TrackModel(ctx).build(track)
    track.cfg.bridgeRailing = 'none'
    const bare = new TrackModel(ctx).build(track)
    bare.updateMatrixWorld(true)
    assert.ok(withRailing.getObjectByName('bridge-edge-concrete'))
    assert.equal(bare.getObjectByName('bridge-edge-concrete'), undefined)
    assert.ok(bare.getObjectByName('concrete sleepers'))
    const deck = bare.getObjectByName('bridge-deck')
    assert.ok(Math.abs(new THREE.Box3().setFromObject(deck).min.z - (z - 1)) < 1e-6)
    assert.equal(moduleEnvelope(track).z1, z)
    assert.ok(new THREE.Box3().setFromObject(bare).max.z <= z)
    if (z < 3) assert.equal(sizeOf(deck).y, track.d)
  }
})

test('four-metre bridges have no piers and older four-metre spacing is replaced', () => {
  const bridge = { ...createModule('bridge', 0, 0, 4, 'bridge'), w: 4 }
  const short = commitTrack(toState(emptyStation()), bridge)
  assert.equal(short.modules.filter((m) => m.type === 'pillar').length, 0)
  const oldPiers = [2, 6, 10].map((x) => ({ ...createModule('pillar-thick', x, 1, 0, `bridge:pillar:${x}`), cfg: { size: 'thick', height: 4, bridgeId: 'bridge' } }))
  const migrated = syncBridgePillars({ ...short, modules: [{ ...bridge, w: 12 }, ...oldPiers] })
  assert.deepEqual(migrated.modules.filter((m) => m.type === 'pillar').map((m) => m.x), [4])
  assert.equal(syncBridgePillars(migrated), migrated)
})

test('material brush paints the bridge deck while retaining rail, sleeper and barrier materials', () => {
  const bridge = createModule('bridge', 0, 0, 4, 'bridge')
  bridge.cfg.bridgeRailing = 'sound-barrier'
  const state = syncBridgePillars({ ...toState(emptyStation()), modules: [bridge] })
  useStore.setState({ station: state, past: [], future: [], paintMode: 'single', paintFinish: 'wall.enamel#2266cc' })
  const tool = new PaintTool({ scene: () => ({}), pickModule: () => bridge.id })
  tool.onDown({ clientX: 0, clientY: 0, button: 0, hit: null, preventDefault() {} })
  const painted = useStore.getState().station.modules.find((m) => m.id === bridge.id)
  assert.equal(painted.cfg.bridgeFinish, 'wall.enamel#2266cc', 'a module hit paints without falling through to floor cells')
  assert.equal(useStore.getState().past.length, 1, 'painting is a single undoable edit')
  const deckMat = new THREE.MeshStandardMaterial()
  const trackConcrete = new THREE.MeshStandardMaterial()
  const mats = { white: mat, black: mat, steel: mat, darkSteel: mat, glass: mat, psu: mat }
  const model = new TrackModel({ ...ctx, mats, finish: (id) => id === painted.cfg.bridgeFinish ? deckMat : trackConcrete }).build(painted)
  const coated = model.children.filter((child) => child.material === deckMat)
  assert.ok(coated.length >= 3 && coated.every(child => child.name === 'bridge-deck' || child.name === 'bridge-edge-concrete'), 'only the concrete deck and its raised shoulders take the paint')
  const scale = trainScaleForStorey()
  const bedTop = (0.45 - TRACK_BED_DROP) * scale + trainOriginForScale(scale) - (1 - 0.62) * scale
  assert.ok(Math.abs(sizeOf(model.getObjectByName('bridge-deck')).z - (1 + bedTop)) < 1e-6)
  const shoulders = model.children.filter(child => child.name === 'bridge-edge-concrete')
  assert.ok(shoulders.length >= 2 && shoulders.every(child => child.material === deckMat), 'both raised bridge shoulders share the painted deck finish')
  assert.equal(model.getObjectByName('concrete sleepers').material, trackConcrete, 'sleepers retain concrete when the bridge deck is painted')
  assert.ok(finishesInUse({ ...ctx.data, modules: [painted] }).has(painted.cfg.bridgeFinish))
  assert.notEqual(moduleGhostKey(bridge), moduleGhostKey(painted))
  assert.equal(parse(serialize(useStore.getState().station)).state.modules[0].cfg.bridgeFinish, painted.cfg.bridgeFinish)
  const reset = paintBridgeSurface(useStore.getState().station, bridge.id, null)
  assert.equal(reset.modules[0].cfg.bridgeFinish, undefined)
  assert.equal(paintBridgeSurface(reset, bridge.id, null), reset)
})

test('bridges extend either end of rotated rails over void without a tunnel shell or platform doors', () => {
  for (let rot = 0; rot < 4; rot++) for (const end of [-1, 1]) {
    const src = makeTrack({ id: 'source', lineId: '1', dir: 'down', power: 'catenary', x: 0, y: 0, z: 4, w: 8, d: 3, rot })
    const m = makeBridge(src, end, 12, 'bridge')
    assert.equal(m.cfg.bridge, true)
    assert.equal(m.cfg.tunnel, undefined)
    assert.equal(m.cfg.dir, 'down')
    assert.equal(m.cfg.power, 'catenary')
    const [dx, dy] = rotateLocal(src.rot, end > 0 ? src.w : -12, 0)
    const expected = [src.x + dx, src.y + dy, src.z]
    assert.deepEqual([m.x, m.y, m.z], expected)
    const state = { ...toState(emptyStation()), modules: [src] }
    const built = commitTrack(state, m)
    assert.notEqual(built, state)
    assert.equal(built.cells.length, 0)
    assert.deepEqual(derivePlatformEdges(built, m), [])
    assert.equal(commitTrack(built, { ...m, id: 'duplicate' }), built)
  }
})

test('the new equipment survives a save/load round trip', () => {
  const modules = [extendedPillar(pillar('thick')), createModule('roof', 3, 0, 0, 'roof'), createModule('roof-truss', 4, 0, 0, 'truss'), createModule('roof-tapered', 5, 0, 0, 'tapered', 0, 12), createModule('exit-doorway-3', 9, 0, 0, 'exit'), createModule('bridge', 15, 0, 4, 'bridge')]
  const state = syncBridgePillars({ ...toState(emptyStation()), modules })
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, toState(state).modules)
})

 test('a thick support can hold a bridge at the next storey in either build order', () => {
  const src = makeTrack({ id: 'src', lineId: '1', dir: 'up', power: 'third-rail', x: -8, y: 0, z: 5, w: 8, d: 3, rot: 0 })
  const bridge = makeBridge(src, 1, 12, 'bridge')
  const pier = pillar('thick')
  const state = { ...toState(emptyStation()), modules: [src, pier] }
  assert.notEqual(commitTrack(state, bridge), state)
  assert.equal(equipmentReason([], [bridge], pier, true), '')
  const size = sizeOf(new PillarModel({ ...ctx, data: { ...ctx.data, modules: [bridge] } }).build(pier))
  assert.ok(Math.abs(size.z - 3) < 1e-6, 'pier head terminates at the underside of the one-metre bridge deck at the five-metre anchor')
 })

test('recessed bridge trough keeps its underside and pier seating, in every rotation', () => {
  const mats = { white: mat, black: mat, steel: mat, darkSteel: mat, glass: mat, psu: mat }
  for (let rot = 0; rot < 4; rot++) {
    const src = makeTrack({ id: 'src', lineId: '1', dir: 'up', power: 'third-rail', x: 0, y: 0, z: 8, w: 8, d: 3, rot })
    for (const railing of ['railing', 'sound-barrier-half', 'sound-barrier']) {
      const bridge = makeBridge(src, 1, 12, 'bridge', railing)
      const model = new TrackModel({ ...ctx, mats }).build(bridge)
      model.updateMatrixWorld(true)
      const underside = model.children.filter((child) => new THREE.Box3().setFromObject(child).min.z < bridge.z - TRACK_UNDERFLOOR_DROP - 1e-6)
      assert.equal(underside.length, 1, 'only the solid deck draws below the bed; no overlapping edge faces')
      const scale = trainScaleForStorey()
      const bedTop = (0.45 - TRACK_BED_DROP) * scale + trainOriginForScale(scale) - (1 - 0.62) * scale
      assert.ok(Math.abs(sizeOf(underside[0]).z - (1 + bedTop)) < 1e-6, 'the recessed trough clears the scaled running rails')
      const bounds = new THREE.Box3().setFromObject(model)
      assert.ok(Math.abs(bounds.min.z - 7) < 1e-6, 'the deck underside is one metre below the track anchor')
      if (railing !== 'railing') {
        const top = railing === 'sound-barrier-half' ? 10 : 11.5
        assert.ok(Math.abs(bounds.max.z - top) < 1e-6, 'barriers rise 1.5 / 3 metres above the bed')
        assert.equal(moduleEnvelope(bridge).z1, top, 'collision reserves the barrier height')
      }
      const loaded = parse(serialize({ ...toState(emptyStation()), modules: [bridge] }))
      assert.equal(loaded.ok, true)
      assert.equal(loaded.state.modules[0].cfg.bridgeRailing, railing)
      const opposite = { ...bridge, cfg: { ...bridge.cfg, bridgeRailing: railing === 'railing' ? 'sound-barrier' : 'railing' } }
      assert.notEqual(moduleGhostKey(bridge), moduleGhostKey(opposite), 'changing the barrier rebuilds the preview')
    }
  }
})

test('the paint pointer targets the roof model before the floor beneath it', () => {
  const roof = createModule('roof', 0, 0, 0, 'roof')
  const state = { ...toState(emptyStation()), modules: [roof] }
  useStore.setState({ station: state, paintMode: 'single', paintFinish: 'ceil.metal' })
  const paint = { current: null }
  const tool = new PaintTool({ scene: () => ({ clearFaceGhost() {}, setModulePreview() {} }), pickModule: () => 'roof', paint })
  tool.onDown({ clientX: 0, clientY: 0, button: 0, hit: null, preventDefault() {} })
  tool.onUp({ clientX: 0, clientY: 0, button: 0, hit: null, preventDefault() {} })
  assert.equal(useStore.getState().station.modules[0].cfg.finish, 'ceil.metal')
  assert.deepEqual(useStore.getState().station.cells, state.cells)
  tool.onDown({ clientX: 0, clientY: 0, button: 2, hit: null, preventDefault() {} })
  tool.onUp({ clientX: 0, clientY: 0, button: 2, hit: null, preventDefault() {} })
  assert.equal(useStore.getState().station.modules[0].cfg.finish, undefined)
})

test('material drag paints and erases a rectangle of thin roof tiles in one undo frame', async () => {
  const mkPlate = (id, x, y, z, plateSnap) => ({
    ...createModule('roof', x, y, z, id),
    cfg: plateSnap ? { plateSnap } : {},
  })
  const modules = [
    mkPlate('r00', 0, 0, 0, 'upper'),
    mkPlate('r10', 1, 0, 0, 'upper'),
    mkPlate('r01', 0, 1, 0, 'upper'),
    mkPlate('r11', 1, 1, 0, 'upper'),
    mkPlate('r20', 2, 0, 0, 'upper'),
    mkPlate('lower00', 0, 0, 0, 'lower'),
    mkPlate('otherZ', 0, 0, 5, 'upper'),
  ]
  const state = { ...toState(emptyStation()), modules }
  useStore.setState({ station: state, past: [], future: [], paintMode: 'single', paintFinish: 'wall.enamel#2266cc' })
  const previews = []
  const scene = {
    clearFaceGhost() {},
    setCursor() {},
    setModulePreview(mods, blocked, tint) { previews.push({ count: Array.isArray(mods) ? mods.length : mods ? 1 : 0, blocked, tint }) },
    pickHorizontalPlane(cx, cy, planeZ, z) {
      assert.equal(planeZ, 0.875, 'upper thin roof projects onto z + 0.875')
      return { cell: [Math.round(cx / 20), Math.round(cy / 20), z], place: [0, 0, z], solid: false, normal: [0, 0, 1], point: [0, 0, planeZ] }
    },
  }
  const paint = { current: null }
  let picked = 'r00'
  const tool = new PaintTool({ scene: () => scene, pickModule: () => picked, paint })
  tool.onDown({ clientX: 0, clientY: 0, button: 0, hit: null, preventDefault() {} })
  paint.current.downTime -= 300
  picked = null
  tool.onMove({ clientX: 20, clientY: 20, button: 0, hit: null, preventDefault() {} })
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(previews.at(-1).count, 4, 'drag preview covers all four upper thin roof tiles in the 2x2 rectangle')
  assert.equal(previews.at(-1).blocked, false)
  tool.onUp({ clientX: 20, clientY: 20, button: 0, hit: null, preventDefault() {} })
  const afterPaint = useStore.getState()
  assert.equal(afterPaint.past.length, 1, 'drag paint commits in one undo frame')
  const finishOf = (id) => afterPaint.station.modules.find((m) => m.id === id)?.cfg.finish
  assert.deepEqual(
    ['r00', 'r10', 'r01', 'r11', 'r20', 'lower00', 'otherZ'].map(finishOf),
    ['wall.enamel#2266cc', 'wall.enamel#2266cc', 'wall.enamel#2266cc', 'wall.enamel#2266cc', undefined, undefined, undefined],
  )
  // Right-drag erases the dragged rectangle back to default in one undo frame.
  picked = 'r00'
  tool.onDown({ clientX: 0, clientY: 0, button: 2, hit: null, preventDefault() {} })
  paint.current.downTime -= 300
  picked = 'r10'
  tool.onUp({ clientX: 20, clientY: 0, button: 2, hit: null, preventDefault() {} })
  const afterErase = useStore.getState()
  assert.equal(afterErase.past.length, 2)
  assert.deepEqual(
    ['r00', 'r10', 'r01', 'r11'].map((id) => afterErase.station.modules.find((m) => m.id === id)?.cfg.finish),
    [undefined, undefined, 'wall.enamel#2266cc', 'wall.enamel#2266cc'],
  )
})

test('the structure folder owns roof and pillar tiles while rail owns track-side equipment', () => {
  const accessIds = folderTiles('access').map((t) => t.anchor)
  assert.ok(!accessIds.includes('roof'))
  assert.deepEqual(folderTiles('structure').map((t) => t.anchor), ['__roof', '__pillar'])
  assert.ok(!accessIds.includes('bridge'))
})

test('bridge track sound barriers and railings cap open ends and join continuous bridge runs', () => {
  const mats = Object.fromEntries(['white', 'steel', 'darkSteel', 'black', 'glass', 'psu', 'glow', 'trackRailWeb'].map(k => [k, new THREE.MeshStandardMaterial()]))
  const mkBridge = (id, x, y, w, rot, bridgeRailing) => ({
    id, type: 'track', x, y, z: 8, w, d: 3, rot,
    cfg: { line: '1', dir: 'up', power: 'third-rail', bridge: true, bridgeRailing },
  })
  const lines = [{ id: '1', name: '1', color: '#e63946', stock: 'A', cars: 6, headway: 180, power: 'third-rail', direction: 'up' }]
  try {
    for (const railing of ['railing', 'sound-barrier-half', 'sound-barrier']) {
      const postName = railing === 'railing' ? 'bridge-railing-post' : 'bridge-barrier-post'
      const countPosts = (mod, modules) => {
        const g = new TrackModel({ mats, data: { ...emptyStation(), lines, modules }, finish: () => mats.white }).build(mod)
        let posts = 0
        g.traverse(o => { if (o.isMesh && o.name === postName) posts++; if (o.isMesh) o.geometry.dispose() })
        return posts
      }

      // Standalone 12 m bridge: 6 interior posts (x = 0,2,4,6,8,10) + 2 end-cap posts per side = 16 posts.
      const solo = mkBridge('b-solo', 0, 0, 12, 0, railing)
      assert.deepEqual(bridgeBarrierCaps(solo, [solo], lines), {
        neg: { start: true, end: true },
        pos: { start: true, end: true },
      })
      assert.equal(countPosts(solo, [solo]), 16, `${railing} standalone bridge adds end-cap vertical beams on all 4 ends`)

      // Two collinear 12 m bridges with the same barrier: shared seam drops end caps (14 posts each).
      const left = mkBridge('b-left', 0, 0, 12, 0, railing)
      const right = mkBridge('b-right', 12, 0, 12, 0, railing)
      assert.deepEqual(bridgeBarrierCaps(left, [left, right], lines), {
        neg: { start: true, end: false },
        pos: { start: true, end: false },
      })
      assert.deepEqual(bridgeBarrierCaps(right, [left, right], lines), {
        neg: { start: false, end: true },
        pos: { start: false, end: true },
      })
      assert.equal(countPosts(left, [left, right]), 14, `${railing} joined bridge caps only its open outer end`)
      assert.equal(countPosts(right, [left, right]), 14, `${railing} joined bridge caps only its open outer end`)
    }

    // Taller bridge sound barrier next to shorter bridge railing still caps its open end.
    const low = mkBridge('b-low', 0, 0, 12, 0, 'railing')
    const high = mkBridge('b-high', 12, 0, 12, 0, 'sound-barrier-half')
    assert.deepEqual(bridgeBarrierCaps(high, [low, high], lines), {
      neg: { start: true, end: true },
      pos: { start: true, end: true },
    })
    assert.deepEqual(bridgeBarrierCaps(low, [low, high], lines), {
      neg: { start: true, end: false },
      pos: { start: true, end: false },
    })
  } finally {
    Object.values(mats).forEach(m => m.dispose())
  }
})

test('bridge deck trims side overhangs against adjacent solid blocks and matches normal concrete underside finish', () => {
  const mkMat = () => new THREE.MeshStandardMaterial()
  const mats = { white: mkMat(), black: mkMat(), steel: mkMat(), darkSteel: mkMat(), glass: mkMat(), psu: mkMat(), trackRailWeb: mkMat() }
  const line = { id: '5', name: '5号线', colour: '#c70541', stock: 'L', cars: 6, power: 'third-rail', psd: 'half', headway: 180, alightPerTrain: 100 }
  try {
    // Reproduce Tanwei (58,9,10): bridge track x=55..58, y=6..8, z=11 with solid blocks at y=5 and y=9 on z=10.
    const bridge = {
      id: 'track-10668', type: 'track', x: 55, y: 6, z: 11, w: 4, d: 3, rot: 0,
      cfg: { line: '5', dir: 'down', power: 'third-rail', bridge: true, bridgeRailing: 'none', catenaryStyle: 'gantry' },
    }
    const openBridge = {
      id: 'track-10674', type: 'track', x: 59, y: 6, z: 11, w: 8, d: 3, rot: 0,
      cfg: { line: '5', dir: 'down', power: 'third-rail', bridge: true, bridgeRailing: 'sound-barrier-half', catenaryStyle: 'gantry' },
    }
    const platform = {
      id: 'track-3', type: 'track', x: 47, y: 6, z: 11, w: 4, d: 3, rot: 0,
      cfg: { line: '5', dir: 'down', power: 'third-rail' },
    }
    const cells = []
    for (let x = 55; x <= 58; x++) {
      cells.push({ x, y: 5, z: 10, fill: 'solid' })
      cells.push({ x, y: 9, z: 10, fill: 'solid' })
    }
    const baseData = { ...emptyStation(), cells, lines: [line], modules: [platform, bridge, openBridge] }
    const gTrimmed = new TrackModel({ mats, data: baseData, finish: () => mats.white }).build(bridge)
    const gOpen = new TrackModel({ mats, data: baseData, finish: () => mats.white }).build(openBridge)
    const gPlat = new TrackModel({ mats, data: baseData, finish: () => mats.white }).build(platform)
    gTrimmed.updateMatrixWorld(true)
    gOpen.updateMatrixWorld(true)
    gPlat.updateMatrixWorld(true)

    const trimmedDeck = gTrimmed.getObjectByName('bridge-deck')
    const trimmedBox = new THREE.Box3().setFromObject(trimmedDeck)
    assert.ok(Math.abs(trimmedBox.min.y - 6) < 1e-6 && Math.abs(trimmedBox.max.y - 9) < 1e-6,
      'bridge deck trims both overhangs flush to [6, 9] so it never overlaps (55..58, 5/9, 10)')
    assert.ok(Math.abs(trimmedBox.min.z - 10) < 1e-6)

    const openDeck = gOpen.getObjectByName('bridge-deck')
    const openBox = new THREE.Box3().setFromObject(openDeck)
    assert.ok(openBox.min.y < 5.9 && openBox.max.y > 9.1,
      'open bridge without adjacent blocks keeps its full overhang span')

    // Verify both platform bed and bridge deck carry document-space metre UVs and 0.6 bottom AO matching chunkMesher.
    for (const [label, group, partName] of [['bridge-deck', gTrimmed, 'bridge-deck'], ['platform-bed', gPlat, 'track-bed']]) {
      const mesh = group.getObjectByName(partName)
      const pos = mesh.geometry.attributes.position
      const nor = mesh.geometry.attributes.normal
      const uv = mesh.geometry.attributes.uv
      const col = mesh.geometry.attributes.color
      let bottomVerts = 0, nonBottomVerts = 0
      const worldPt = new THREE.Vector3()
      for (let i = 0; i < pos.count; i++) {
        worldPt.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        if (nor.getZ(i) < -0.5) {
          bottomVerts++
          assert.ok(Math.abs(col.getX(i) - 0.6) < 1e-5, `${label} bottom face AO must match normal block 0.6`)
          assert.ok(Math.abs(uv.getX(i) - worldPt.x) < 1e-4 && Math.abs(uv.getY(i) - worldPt.y) < 1e-4,
            `${label} bottom UV must project in document metres`)
        } else {
          nonBottomVerts++
          assert.ok(Math.abs(col.getX(i) - 1) < 1e-5, `${label} non-bottom face AO stays 1.0`)
        }
      }
      assert.ok(bottomVerts > 0 && nonBottomVerts > 0)
    }

    // Partial side blocks (only first 2 cells blocked on +y) split into 2 clean deck boxes across all 4 rotations.
    for (const rot of [0, 1, 2, 3]) {
      const rotBridge = { ...bridge, id: `rot-${rot}`, x: 20, y: 20, w: 6, rot }
      const partialCells = [0, 1].map(i => {
        const [dx, dy] = rotateLocal(rot, i, 3)
        return { x: 20 + dx, y: 20 + dy, z: 10, fill: 'solid' }
      })
      const gPart = new TrackModel({ mats, data: { ...baseData, cells: partialCells, modules: [rotBridge] }, finish: () => mats.white }).build(rotBridge)
      gPart.updateMatrixWorld(true)
      const deckMeshes = gPart.children.filter(c => c.name === 'bridge-deck')
      assert.equal(deckMeshes.length, 2, `rot=${rot}: partial adjacent blocks split deck into trimmed and open runs`)
      gPart.traverse(o => { if (o.isMesh) o.geometry.dispose() })
    }

    // Adding a solid block beside an open bridge at z - 1 invalidates retainedModuleIds for that bridge.
    const before = { ...baseData, cells: [] }
    const after = { ...baseData, cells: [{ x: 59, y: 9, z: 10, fill: 'solid' }] }
    const retained = retainedModuleIds(before, after)
    assert.equal(retained.has(openBridge.id), false, 'adding a block beside a bridge at z - 1 rebuilds the bridge')
    assert.equal(retained.has(platform.id), true, 'unrelated platform tracks stay retained')

    for (const g of [gTrimmed, gOpen, gPlat]) g.traverse(o => { if (o.isMesh) o.geometry.dispose() })
  } finally {
    Object.values(mats).forEach(m => m.dispose())
  }
})
