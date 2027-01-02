import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule, toState } from '../src/build/model.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { equipmentReason, moduleEnvelope, outdoorSurfaceLift, isCeilingHung, isWallMounted, moduleFloorOk, placementOnTrack, placementColliders } from '../src/sim/placement.ts'
import { MODULE_OPTIONS, folderForModule, familyFor, isDecorType, moduleLabel, supportsLinePlacement } from '../src/app/store/catalog.ts'
import { useStore } from '../src/app/store.ts'
import { TileEquipmentTool } from '../src/app/tools/TileEquipmentTool.ts'
import { paletteIdForModule } from '../src/app/tools/PickTool.ts'
import { OutdoorSurfaceModel, outdoorSurfaceClippedGeometry, outdoorSurfaceCoarseGeometry, outdoorSurfaceGeometry } from '../src/render/models/pieces/OutdoorSurfaceModel.ts'
import { outdoorClippedGrassGeometry } from '../src/render/models/pieces/OutdoorGrassGeometry.ts'
import { polygonArea, subtractConvex } from '../src/sim/blockPlans.ts'
import { axisAddress, moduleYaw } from '../src/sim/blockAxis.ts'
import { LAWN_VARIANTS, SIDEWALK_VARIANTS, lawnPaletteId, lawnSpec, outdoorSurfaceIndex, outdoorSurfaceWorldPolygons, sidewalkPaletteId, sidewalkSpec } from '../src/sim/outdoorSurfaces.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { SurfaceBatches, surfaceBuckets } from '../src/render/surfaceBatches.ts'
import { GhostSystem } from '../src/render/scene/systems/GhostSystem.ts'
import { buildModule } from '../src/render/models.ts'
import { TREE_VARIANTS, treePaletteId, treeSpec } from '../src/sim/trees.ts'
import { TreeModel } from '../src/render/models/pieces/TreeModel.ts'
import { serialize, parse } from '../src/persistence/save.ts'
import { editOutdoorSurfaces } from '../src/build/model/OutdoorSurfaces.ts'
import { checkModulePlacements } from '../src/build/validation.ts'
import { blockIndex } from '../src/sim/blockIndex.ts'
import { readFileSync } from 'node:fs'
import { exitFootprintCells } from '../src/sim/exits.ts'
import { isSimInertDecorEdit } from '../src/sim/decorInert.ts'
import { buildGraph, PathFinder } from '../src/sim/station.ts'
import { disposeObject } from '../src/render/models.ts'
import { retainedModuleIds } from '../src/render/moduleDependencies.ts'

for (const type of ['sidewalk', 'lawn']) {
  test(`${type}: raised finish supports every ground decor palette option`, () => {
    const surface = createModule(type, 0, 0, 0, 'surface')
    assert.equal(moduleEnvelope(surface).z1, 1.1)
    assert.equal(equipmentReason([], [], surface, true), '')
    assert.equal(equipmentReason([{ x: 0, y: 0, z: 0, fill: 'void' }], [], surface, true), 'floor')
    assert.equal(equipmentReason([], [surface], createModule(type, 0, 0, 0, 'same-again'), true), 'occupied')
    assert.equal(equipmentReason([], [surface], createModule(type === 'lawn' ? 'sidewalk' : 'lawn', 0, 0, 0, 'other'), true), '', 'the other finish on this tile is replaced, not refused')
    assert.equal(equipmentReason([], [], { ...surface, z: -4 }, true), 'outdoor-below-ground')
    for (const option of MODULE_OPTIONS.filter(o => isDecorType(o.id))) {
      const mod = createModule(option.id, 0, 0, 0, option.id)
      if (!mod || ['road', 'sidewalk', 'lawn'].includes(mod.type)) continue
      assert.equal(equipmentReason([], [surface], mod, true), equipmentReason([], [], mod, true), option.id + ' keeps its original placement verdict')
      if (!isWallMounted(mod) && !isCeilingHung(mod) && !(mod.type === 'psd-end' && mod.cfg.variant === 'cover')) assert.equal(outdoorSurfaceLift([surface], mod), .1, option.id + ' stands on the raised finish')
    }
    const ctx = { data: { ...emptyStation(), modules: [surface] }, mats: {}, owned: [] }
    const model = new OutdoorSurfaceModel(ctx).build(surface)
    const box = new THREE.Box3().setFromObject(model)
    assert.ok(Math.abs(box.min.z - 1) < 1e-6)
    assert.ok(Math.abs(box.max.z - 1.1) < 1e-6, 'pavers and turf do not exceed ten centimetres')
    assert.equal(model.children.length, 1, 'a surface tile uses one mesh')
    assert.equal(model.children[0].geometry, new OutdoorSurfaceModel(ctx).build(surface).children[0].geometry, 'immutable geometry is reused')
    assert.equal(paletteIdForModule(surface), type)
  })
}

test('trees place on lawns or bare ground, collide with equipment, and survive save/load', () => {
  const lawn = createModule('lawn', 0, 0, 0, 'lawn')
  const tree = createModule('tree', 0, 0, 0, 'tree')
  assert.equal(equipmentReason([], [lawn], tree, true), '')
  assert.equal(equipmentReason([], [], tree, true), '')
  assert.equal(equipmentReason([], [lawn, tree], createModule('bin', 0, 0, 0, 'bin'), true), 'occupied')
  assert.equal(outdoorSurfaceLift([lawn], tree), .1)
  assert.equal(paletteIdForModule(tree), 'tree')
  const state = toState({ ...emptyStation(), modules: [lawn, tree] })
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, state.modules)
  const ctx = { data: state, mats: {}, owned: [] }
  const model = new TreeModel(ctx).build(tree)
  assert.equal(buildModule(tree, ctx).position.z, 1.1, 'the actual dispatcher stands the trunk on the turf')
  assert.ok(model.getObjectByName('tree-trunk'))
  assert.equal(model.children.filter(m => m.name === 'tree-crown').length, 1)
  assert.equal(model.children.length, 2, 'baked branches and cutout leaves use two shared meshes')
  const bounds = new THREE.Box3().setFromObject(model)
  assert.ok(Math.abs(bounds.max.z - 5.5) < .001, 'the baked ash retains its 4.5 m height')
  assert.ok(model.getObjectByName('tree-trunk').geometry.getAttribute('position').count > 1000, 'branches replace the old cylinder')
  for (const variant of TREE_VARIANTS) {
    const pid = treePaletteId(variant)
    const mod = createModule(pid, 2, 2, 0, `tree-${variant}`)
    assert.equal(mod.type, 'tree')
    assert.equal(paletteIdForModule(mod), pid)
    const built = new TreeModel(ctx).build(mod)
    const box = new THREE.Box3().setFromObject(built)
    assert.ok(Math.abs(box.min.z - 1) < .01, `${variant}: trunk rooted on floor`)
    assert.ok(Math.abs(box.max.z - (1 + treeSpec(variant).height)) < .01, `${variant}: matches authored height`)
    const rt = parse(serialize(toState({ ...emptyStation(), modules: [mod] })))
    assert.equal(rt.ok, true)
    assert.deepEqual(rt.state.modules, [mod])
  }
})

test('a tree draws without walking: its tile stays a node and cuts no route', () => {
  // §9.5: the walk graph's only obstacle primitive is a missing node, so fencing
  // a tree's tile spends the whole square metre on a trunk the crowd can simply
  // walk past. Planting is decor (`sim/decorInert.ts`), and this is the rule that
  // keeps it one: the tile and every edge through it survive untouched. Guard it
  // here, next to the tree's placement and model, because re-fencing the tile
  // silently puts planting back on the full routing-rebuild path.
  const edgesFrom = (graph, id) => {
    const out = []
    for (let e = graph.adjStart[id]; e < graph.adjStart[id + 1]; e++) out.push(graph.nodeKey[graph.adjTo[e]])
    return out
  }
  const clean = buildGraph(emptyStation())
  const planted = buildGraph({ ...emptyStation(), modules: [createModule('tree', 0, 0, 0, 'tree')] })
  assert.ok(clean.nodeIndex.has('0,0,0'), 'the bare street is walkable to begin with')
  assert.equal(planted.nodeIndex.get('0,0,0'), clean.nodeIndex.get('0,0,0'), 'the planted tile is the same node')
  assert.equal(planted.nodeCount, clean.nodeCount, 'planting neither adds nor removes a node')
  assert.deepEqual(edgesFrom(planted, planted.nodeIndex.get('0,0,0')), edgesFrom(clean, clean.nodeIndex.get('0,0,0')), 'and no walk edge through it changed')
  // The whole leg across the tile, not only its edges: a tree the crowd walks
  // through must not lengthen, divert or block a route that crossed it.
  const walker = { stepFree: false, luggage: false }
  const leg = (graph) => [...(new PathFinder(graph).search(graph.nodeIndex.get('-1,0,0'), graph.nodeIndex.get('1,0,0'), walker) ?? [])]
  assert.ok(leg(clean).length > 0, 'the crossing leg exists at all')
  assert.deepEqual(leg(planted), leg(clean), 'and planting changes no route across it')
})

test('adding or removing raised finishes rebuilds existing equipment support heights', () => {
  const bench = createModule('bench', 0, 0, 0, 'bench')
  const surface = createModule('sidewalk', 0, 0, 0, 'surface')
  const before = { ...emptyStation(), modules: [bench] }
  const after = { ...before, modules: [bench, surface] }
  assert.equal(retainedModuleIds(before, after).has(bench.id), false)
  assert.equal(retainedModuleIds(after, before).has(bench.id), false)
  assert.equal(outdoorSurfaceLift(after.modules, bench), .1)
  assert.equal(outdoorSurfaceLift(before.modules, bench), 0)
})

test('surface bulk edits bound document reads, preserve refusals, deduplicate and remove once', () => {
  let reads = 0
  const original = Array.from({ length: 400 }, (_, i) => createModule('bin', -20 - i, 0, 0, 'bin-' + i))
  const modules = new Proxy(original, { get(target, key, receiver) { if (/^\d+$/.test(String(key))) reads++; return Reflect.get(target, key, receiver) } })
  const state = { ...emptyStation(), modules, cells: [{ x: 2, y: 2, z: 0, fill: 'void' }, { x: 3, y: 3, z: 1, fill: 'solid' }] }
  const cells = Array.from({ length: 400 }, (_, i) => [i % 20, Math.floor(i / 20), 0])
  const result = editOutdoorSurfaces(state, [...cells, cells[0]], 'sidewalk', 0)
  assert.equal(result.state.modules.length, 798, 'one hole and one obstructed tile are refused')
  assert.equal(result.check.refused.size, 2)
  assert.ok(reads < original.length * 50, `one snapshot must serve every tile, observed ${reads} document reads`)
  assert.equal(state.modules.length, 400, 'preview/validation leaves the original document untouched')
  assert.equal(result.state.cells, state.cells)
  assert.equal(new Set(result.state.modules.map(m => m.id)).size, 798)
  assert.equal(editOutdoorSurfaces(result.state, cells, 'sidewalk', 0).state, result.state, 'repeat is a no-op')
  const removed = editOutdoorSurfaces(result.state, cells, 'sidewalk', 0, true)
  assert.deepEqual(removed.state.modules, original)
})

test('a tile carries one finish: laying the other kind replaces it in the same edit', () => {
  const lawn = createModule('lawn', 0, 0, 0, 'lawn')
  const state = { ...emptyStation(), modules: [lawn] }
  const candidate = createModule('sidewalk', 0, 0, 0, 'candidate')
  // Preview and release ask the one verdict, so the ghost is not red where the
  // release accepts.
  assert.deepEqual([...checkModulePlacements(state, [{ id: candidate.id, module: candidate, layer: true }]).refused], [])
  const result = editOutdoorSurfaces(state, [[0, 0, 0]], 'sidewalk', 0)
  assert.deepEqual(result.state.modules.map(m => [m.type, m.x, m.y, m.z]), [['sidewalk', 0, 0, 0]])
  assert.ok(!result.state.modules.some(m => m.id === lawn.id), 'the replaced finish is gone, not stacked under the new one')
  assert.equal(result.state.cells, state.cells, 'a finish edit leaves the floor alone')
  assert.equal(isSimInertDecorEdit(state, result.state), true, 'swapping one finish for the other still rebuilds no routing')
  assert.equal(editOutdoorSurfaces(result.state, [[0, 0, 0]], 'sidewalk', 0).state, result.state, 'laying the same kind again is still the no-op')
  assert.deepEqual(editOutdoorSurfaces(result.state, [[0, 0, 0]], 'lawn', 0).state.modules.map(m => m.type), ['lawn'], 'and the replacement works both ways')
})

test('a replacement the verdict refuses keeps the finish that was there', () => {
  const lawn = createModule('lawn', 0, 0, 0, 'lawn')
  // The block overhead is the obstacle, not the finish the candidate would
  // replace: a refused cell must not delete the tile it failed to replace.
  const state = { ...emptyStation(), cells: [{ x: 0, y: 0, z: 1, fill: 'solid' }], modules: [lawn] }
  const candidate = createModule('sidewalk', 0, 0, 0, 'candidate')
  assert.deepEqual([...checkModulePlacements(state, [{ id: candidate.id, module: candidate, layer: true }]).refused.values()], ['occupied'])
  const result = editOutdoorSurfaces(state, [[0, 0, 0]], 'sidewalk', 0)
  assert.equal(result.state, state, 'nothing was placed, so nothing was replaced')
  assert.deepEqual(result.state.modules.map(m => m.id), [lawn.id])
})

test('one drag replaces only the tiles it can lay and leaves the rest standing', () => {
  const tiles = [0, 1, 2].map(x => createModule('lawn', x, 0, 0, `lawn-${x}`))
  const state = { ...emptyStation(), cells: [{ x: 2, y: 0, z: 1, fill: 'solid' }], modules: tiles }
  const result = editOutdoorSurfaces(state, [[0, 0, 0], [1, 0, 0], [2, 0, 0]], 'sidewalk', 0)
  assert.deepEqual(result.state.modules.map(m => [m.type, m.x]), [['lawn', 2], ['sidewalk', 0], ['sidewalk', 1]])
  assert.equal(result.check.refused.size, 1)
})

test('surface edits retain unaffected models and skip routing within the existing ground window', () => {
  const near = createModule('bench', 0, 0, 0, 'near'), far = createModule('bin', 10, 10, 0, 'far')
  const before = { ...emptyStation(), modules: [near, far] }
  const after = editOutdoorSurfaces(before, [[0, 0, 0], [1, 0, 0]], 'lawn', 0).state
  assert.equal(isSimInertDecorEdit(before, after), true)
  assert.deepEqual([...retainedModuleIds(before, after)], ['far'])
  assert.deepEqual([...retainedModuleIds(after, before)], ['far'])
  assert.notEqual(outdoorSurfaceIndex(before.modules), outdoorSurfaceIndex(after.modules))
})

test('indexed surface verdict preserves the general placement rules for floor, track, roads and elevation', () => {
  const variants = [
    { cells: [], modules: [] },
    { cells: [{ x: 0, y: 0, z: 0, fill: 'void' }], modules: [] },
    { cells: [{ x: 0, y: 0, z: 1, fill: 'solid' }], modules: [] },
    { cells: [{ x: 0, y: 0, z: 0, fill: 'solid', finish: { top: 'floor.track' } }], modules: [] },
    { cells: [], modules: [createModule('bridge', 0, 0, 0, 'bridge')] },
    { cells: [], modules: [createModule('road', 0, 0, 0, 'road')] },
    { cells: [], modules: [createModule('lawn', 0, 0, 0, 'lawn')] },
    { cells: [], modules: [createModule('bin', 0, 0, 0, 'bin')] },
    { cells: [], modules: [createModule('escalator', 0, 0, -4, 'run')] },
    { cells: [{ x: 0, y: 0, z: 4, fill: 'solid' }], modules: [] },
  ]
  for (const doc of variants) for (const type of ['sidewalk', 'lawn']) for (const z of [-1, 0, 1, 4]) for (const x of [-1, 0, 1, 6]) {
    const mod = createModule(type, x, 0, z, 'candidate')
    const box = moduleEnvelope(mod)
    const blocked = doc.cells.some(c => c.fill === 'solid' && c.x < box.x1 && c.x + 1 > box.x0 && c.y < box.y1 && c.y + 1 > box.y0 && c.z < box.z1 && c.z + 1 > box.z0)
    // §4.3: the finish under a candidate of the **other** kind is the tile it
    // replaces, so it is never the obstacle — the same-kind one still is.
    const held = doc.modules.find(m => (m.type === 'sidewalk' || m.type === 'lawn') && m.x === mod.x && m.y === mod.y && m.z === mod.z)
    const replacing = held !== undefined && held.type !== mod.type
    const colliders = placementColliders(doc.modules, mod).filter(m => !replacing || m !== held)
    const expected = z < 0 ? 'outdoor-below-ground' : blockIndex(doc.cells, doc.modules).opening(mod.x, mod.y, mod.z) ? 'opening' : blocked ? 'occupied' : !moduleFloorOk(doc.cells, doc.modules, mod) ? 'floor' : placementOnTrack(doc.cells, mod, doc.modules) ? 'track' : colliders.length ? 'occupied' : ''
    assert.equal(equipmentReason(doc.cells, doc.modules, mod, true), expected, `${type} ${x},${z} ${JSON.stringify(doc)}`)
  }
})

test('disposing a surface preview retains the shared geometry for future placements', () => {
  const mod = createModule('sidewalk', 0, 0, 0, 'surface'), ctx = { data: emptyStation(), mats: {}, owned: [] }
  const first = new OutdoorSurfaceModel(ctx).build(mod), second = new OutdoorSurfaceModel(ctx).build(mod)
  let disposals = 0
  first.children[0].geometry.addEventListener('dispose', () => disposals++)
  disposeObject(first)
  assert.equal(disposals, 0)
  assert.equal(first.children[0].geometry, second.children[0].geometry)
})

for (const type of ['sidewalk', 'lawn']) test(`${type} never caps the Tanwei B exit, including pre-existing saved paving`, () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/tanwei-exit-b.json', import.meta.url), 'utf8'))
  const { exit, stair } = fixture
  for (const covered of [true, false]) for (let rot = 0; rot < 4; rot++) {
    const entrance = { ...exit, rot, cfg: { ...exit.cfg, covered } }
    const modules = [entrance, stair]
    const tiles = exitFootprintCells(entrance).map(([x, y, z], i) => createModule(type, x, y, z, 'paving-' + i))
    const border = []
    for (let dx = -8; dx <= 8; dx++) for (let dy = -8; dy <= 8; dy++) border.push(createModule(type, entrance.x + dx, entrance.y + dy, 0, `border-${dx}-${dy}`))
    assert.equal(outdoorSurfaceLift([...modules, ...border], entrance), 0, 'surrounding pavement must not lift the exit away from its fixed stair landing')
    const data = { ...emptyStation(), modules: [...modules, ...tiles] }
    for (const tile of tiles) {
      assert.equal(equipmentReason([], modules, tile, true), 'opening', 'preview/release protect the whole exit-owned floor')
      const context = { data, mats: {}, owned: [] }
      assert.equal(buildModule(tile, context).children.length, 0, 'saved finish must draw no triangle over the exit wellway')
      assert.equal(context.owned.length, 0, 'hidden tiles allocate no materials')
    }
    assert.equal(outdoorSurfaceLift(data.modules, entrance), 0, 'hidden finishes do not raise the exit above its stair landing')
    const surrounding = createModule(type, entrance.x + 20, entrance.y, 0, 'surrounding')
    assert.equal(equipmentReason([], modules, surrounding, true), '')
    assert.equal(buildModule(surrounding, { data, mats: {}, owned: [] }).children.length, 1)
    const result = editOutdoorSurfaces({ ...emptyStation(), modules }, tiles.map(m => [m.x, m.y, m.z]), type, 0)
    assert.equal(result.state.modules.length, modules.length, 'dragging over an existing exit cannot add caps')
  }
})

test('digging under saved paving hides it, and rebuilding the floor restores it', () => {
  const tile = createModule('sidewalk', 0, 0, 0, 'tile')
  const before = { ...emptyStation(), modules: [tile] }
  const after = { ...before, cells: [{ x: 0, y: 0, z: 0, fill: 'void' }] }
  assert.equal(retainedModuleIds(before, after).has(tile.id), false)
  assert.equal(buildModule(tile, { data: after, mats: {}, owned: [] }).children.length, 0)
  assert.equal(buildModule(tile, { data: before, mats: {}, owned: [] }).children.length, 1)
})

test('saved paving also leaves a standalone descending stair opening clear', () => {
  const { stair } = JSON.parse(readFileSync(new URL('./fixtures/tanwei-exit-b.json', import.meta.url), 'utf8'))
  const modules = [stair], occupied = blockIndex([], modules)
  let holes = 0
  for (let x = -4; x < 3; x++) for (let y = 37; y < 48; y++) {
    if (!occupied.opening(x, y, 0)) continue
    holes++
    const tile = createModule('lawn', x, y, 0, `lawn-${x}-${y}`)
    assert.equal(equipmentReason([], modules, tile, true), 'opening')
    const data = { ...emptyStation(), modules: [...modules, tile] }
    assert.equal(buildModule(tile, { data, mats: {}, owned: [] }).children.length, 0)
  }
  assert.ok(holes > 0, 'the fixture must exercise a real derived stair opening')
})

test('sidewalk variants: distinct geometries, coarse LODs, family membership, replacement and save round-trip', () => {
  assert.ok(SIDEWALK_VARIANTS.length >= 6 && SIDEWALK_VARIANTS.length <= 12, 'ships 5~10+ distinct sidewalk styles')
  const signatures = new Set()
  const coarseColours = new Set()
  const ghostKeys = new Set()
  const created = []
  for (let i = 0; i < SIDEWALK_VARIANTS.length; i++) {
    const variant = SIDEWALK_VARIANTS[i]
    const paletteId = sidewalkPaletteId(variant)
    assert.equal(folderForModule(paletteId), 'street', `${paletteId} lives in the street folder`)
    assert.equal(familyFor(paletteId)?.key, 'sidewalk', `${paletteId} belongs to the sidewalk family`)
    assert.equal(supportsLinePlacement(paletteId), true, `${paletteId} exposes the 间隔 spacing tile`)
    assert.ok(MODULE_OPTIONS.some(o => o.id === paletteId), `${paletteId} is in MODULE_OPTIONS`)

    const mod = createModule(paletteId, i, 0, 0, `sw-${variant}`)
    assert.equal(mod.type, 'sidewalk')
    if (variant === 'standard') assert.deepEqual(mod.cfg, {}, 'standard sidewalk keeps cfg {} for save compatibility')
    else assert.deepEqual(mod.cfg, { variant })
    assert.equal(paletteIdForModule(mod), paletteId)
    assert.equal(moduleLabel(mod), sidewalkSpec(variant).label)
    ghostKeys.add(moduleGhostKey({ ...mod, x: 0, y: 0, z: 0 }))

    const ctx = { data: { ...emptyStation(), modules: [mod] }, mats: {}, owned: [] }
    const built = new OutdoorSurfaceModel(ctx).build(mod)
    const box = new THREE.Box3().setFromObject(built)
    assert.ok(Math.abs(box.min.x - i) < 1e-5 && Math.abs(box.max.x - (i + 1)) < 1e-5, `${variant} stays inside [x, x+1]`)
    assert.ok(Math.abs(box.min.y - 0) < 1e-5 && Math.abs(box.max.y - 1) < 1e-5, `${variant} stays inside [y, y+1]`)
    assert.ok(Math.abs(box.min.z - 1) < 1e-5 && Math.abs(box.max.z - 1.1) < 1e-5, `${variant} keeps exact 0.10 m height`)
    assert.equal(built.children.length, 1)
    const geo = built.children[0].geometry
    assert.equal(geo, outdoorSurfaceGeometry('sidewalk', variant), `${variant} shares immutable cached geometry`)
    const colorAttr = geo.getAttribute('color')
    const sample = Array.from(colorAttr.array.slice(0, Math.min(colorAttr.array.length, 180)), v => Math.round(v * 255)).join(',')
    const sig = `${geo.getAttribute('position').count}|${sample}`
    assert.equal(signatures.has(sig), false, `${variant} has a unique tile arrangement / colour signature`)
    signatures.add(sig)

    const coarse = outdoorSurfaceCoarseGeometry('sidewalk', variant)
    const coarseAttr = coarse.getAttribute('color')
    const coarseSig = Array.from(coarseAttr.array, v => Math.round(v * 255)).join(',')
    coarseColours.add(coarseSig)
    created.push(mod)
  }
  assert.equal(coarseColours.size, SIDEWALK_VARIANTS.length, 'every sidewalk style has its own coarse LOD tone')
  assert.equal(ghostKeys.size, SIDEWALK_VARIANTS.length, 'every sidewalk style has a distinct hover ghost key')

  // Save/load round-trip preserves every variant cleanly.
  const state = toState({ ...emptyStation(), modules: created })
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, state.modules)

  // Surface batches partition distinct sidewalk variants into separate instanced buckets.
  const buckets = surfaceBuckets(created.map(m => ({
    id: m.id,
    type: 'sidewalk',
    variant: m.cfg.variant ?? 'standard',
    level: m.z,
    matrix: new THREE.Matrix4().makeTranslation(m.x + 0.5, m.y + 0.5, m.z + 1),
  })), 64)
  assert.equal(buckets.size, SIDEWALK_VARIANTS.length, 'each sidewalk variant gets its own instanced bucket')

  // Variant-to-variant replacement, same-variant no-op, and cross-variant sidewalk erase.
  const first = editOutdoorSurfaces(emptyStation(), [[0, 0, 0]], 'sidewalk', 0)
  assert.equal(first.state.modules.length, 1)
  assert.deepEqual(first.state.modules[0].cfg, {})
  const candidate = createModule('sidewalk-red-brick', 0, 0, 0, 'cand')
  assert.equal(equipmentReason([], first.state.modules, candidate, true), '', 'a different sidewalk variant replaces rather than refusing')
  assert.equal(equipmentReason([], first.state.modules, createModule('sidewalk', 0, 0, 0, 'same'), true), 'occupied', 'the same sidewalk variant stays occupied')
  const replaced = editOutdoorSurfaces(first.state, [[0, 0, 0]], 'sidewalk-red-brick', 0)
  assert.equal(replaced.state.modules.length, 1)
  assert.deepEqual(replaced.state.modules[0].cfg, { variant: 'red-brick' })
  assert.equal(editOutdoorSurfaces(replaced.state, [[0, 0, 0]], 'sidewalk-red-brick', 0).state, replaced.state, 'same variant again is a no-op')
  const erased = editOutdoorSurfaces(replaced.state, [[0, 0, 0]], 'sidewalk-granite', 0, true)
  assert.equal(erased.state.modules.length, 0, 'erasing with any sidewalk brush lifts any sidewalk variant')
})

test('flat (flush) sidewalk option: 4 mm thickness, zero equipment lift, separate batching, replacement and persistence', () => {
  const raised = createModule('sidewalk-stripe', 0, 0, 0, 'raised', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: false })
  const flat = createModule('sidewalk-stripe', 1, 0, 0, 'flat', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: true })
  assert.deepEqual(raised.cfg, { variant: 'stripe' }, 'raised sidewalk omits flat in cfg')
  assert.deepEqual(flat.cfg, { variant: 'stripe', flat: true }, 'flat sidewalk stores flat: true')
  assert.ok(Math.abs(moduleEnvelope(raised).z1 - 1.1) < 1e-9)
  assert.ok(Math.abs(moduleEnvelope(flat).z1 - 1.004) < 1e-9)

  // Tactile paving and furniture sit flush (0 lift) on flat sidewalks, while still lifting +0.10 m on raised sidewalks.
  const tactileOnRaised = createModule('tactile-guide', 0, 0, 0, 't-raised')
  const tactileOnFlat = createModule('tactile-guide', 1, 0, 0, 't-flat')
  const benchOnFlat = createModule('bench', 1, 0, 0, 'b-flat')
  assert.equal(outdoorSurfaceLift([raised, flat], tactileOnRaised), 0.1)
  assert.equal(outdoorSurfaceLift([raised, flat], tactileOnFlat), 0)
  assert.equal(outdoorSurfaceLift([raised, flat], benchOnFlat), 0)

  // Geometry, coarse LOD, ghost key, and instanced surface batching all separate flat from raised.
  const builtFlat = new OutdoorSurfaceModel({ data: { ...emptyStation(), modules: [flat] }, mats: {}, owned: [] }).build(flat)
  const box = new THREE.Box3().setFromObject(builtFlat)
  assert.ok(Math.abs(box.min.z - 1) < 1e-6 && Math.abs(box.max.z - 1.004) < 1e-6, 'flat sidewalk renders at exact 4 mm height')
  const coarseFlat = outdoorSurfaceCoarseGeometry('sidewalk', 'stripe', true)
  coarseFlat.computeBoundingBox()
  assert.ok(Math.abs(coarseFlat.boundingBox.max.z - 0.004) < 1e-6, 'coarse LOD matches 4 mm height')
  assert.notEqual(
    moduleGhostKey({ ...raised, x: 0, y: 0, z: 0 }),
    moduleGhostKey({ ...flat, x: 0, y: 0, z: 0 }),
    'toggling flat invalidates the hover ghost key',
  )
  const buckets = surfaceBuckets([
    { id: raised.id, type: 'sidewalk', variant: 'stripe', level: 0, matrix: new THREE.Matrix4().makeTranslation(0.5, 0.5, 1) },
    { id: flat.id, type: 'sidewalk', variant: 'stripe', flat: true, level: 0, matrix: new THREE.Matrix4().makeTranslation(1.5, 0.5, 1) },
  ], 64)
  assert.equal(buckets.size, 2, 'raised and flat sidewalks never merge into the same instanced geometry bucket')

  // Raised <-> flat replacement works both ways; repeating flat is a no-op; save/load preserves flat: true.
  const laidRaised = editOutdoorSurfaces(emptyStation(), [[0, 0, 0]], 'sidewalk-stripe', 0, false, false)
  const laidFlat = editOutdoorSurfaces(laidRaised.state, [[0, 0, 0]], 'sidewalk-stripe', 0, false, true)
  assert.equal(laidFlat.state.modules.length, 1)
  assert.deepEqual(laidFlat.state.modules[0].cfg, { variant: 'stripe', flat: true })
  assert.equal(editOutdoorSurfaces(laidFlat.state, [[0, 0, 0]], 'sidewalk-stripe', 0, false, true).state, laidFlat.state)
  const backRaised = editOutdoorSurfaces(laidFlat.state, [[0, 0, 0]], 'sidewalk-stripe', 0, false, false)
  assert.deepEqual(backRaised.state.modules[0].cfg, { variant: 'stripe' })

  const state = toState({ ...emptyStation(), modules: [raised, flat] })
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, state.modules)
})

test('lawn variants: distinct geometries, coarse LODs, family membership, replacement and save round-trip', () => {
  assert.ok(LAWN_VARIANTS.length >= 6 && LAWN_VARIANTS.length <= 10, 'ships several distinct lawn patterns')
  const signatures = new Set()
  const coarseColours = new Set()
  const ghostKeys = new Set()
  const created = []
  for (let i = 0; i < LAWN_VARIANTS.length; i++) {
    const variant = LAWN_VARIANTS[i]
    const paletteId = lawnPaletteId(variant)
    assert.equal(folderForModule(paletteId), 'landscape', `${paletteId} lives in the landscape folder`)
    assert.equal(familyFor(paletteId)?.key, 'lawn', `${paletteId} belongs to the lawn family`)
    assert.equal(supportsLinePlacement(paletteId), true, `${paletteId} exposes the 间隔 spacing tile`)
    assert.ok(MODULE_OPTIONS.some(o => o.id === paletteId), `${paletteId} is in MODULE_OPTIONS`)

    const mod = createModule(paletteId, i, 0, 0, `ln-${variant}`)
    assert.equal(mod.type, 'lawn')
    if (variant === 'standard') assert.deepEqual(mod.cfg, {}, 'standard lawn keeps cfg {} for save compatibility')
    else assert.deepEqual(mod.cfg, { variant })
    assert.equal(paletteIdForModule(mod), paletteId)
    assert.equal(moduleLabel(mod), lawnSpec(variant).label)
    ghostKeys.add(moduleGhostKey({ ...mod, x: 0, y: 0, z: 0 }))

    const ctx = { data: { ...emptyStation(), modules: [mod] }, mats: {}, owned: [] }
    const built = new OutdoorSurfaceModel(ctx).build(mod)
    const box = new THREE.Box3().setFromObject(built)
    assert.ok(Math.abs(box.min.x - i) < 1e-5 && Math.abs(box.max.x - (i + 1)) < 1e-5, `${variant} stays inside [x, x+1]`)
    assert.ok(Math.abs(box.min.y - 0) < 1e-5 && Math.abs(box.max.y - 1) < 1e-5, `${variant} stays inside [y, y+1]`)
    assert.ok(Math.abs(box.min.z - 1) < 1e-5 && Math.abs(box.max.z - 1.1) < 1e-5, `${variant} keeps exact 0.10 m height`)
    assert.equal(built.children.length, 1)
    const geo = built.children[0].geometry
    assert.equal(geo, outdoorSurfaceGeometry('lawn', variant), `${variant} shares immutable cached geometry`)
    const colorAttr = geo.getAttribute('color')
    const sample = Array.from(colorAttr.array.slice(0, Math.min(colorAttr.array.length, 240)), v => Math.round(v * 255)).join(',')
    const sig = `${geo.getAttribute('position').count}|${sample}`
    assert.equal(signatures.has(sig), false, `${variant} has a unique lawn arrangement / colour signature`)
    signatures.add(sig)

    const coarse = outdoorSurfaceCoarseGeometry('lawn', variant)
    const coarseAttr = coarse.getAttribute('color')
    const coarseSig = Array.from(coarseAttr.array, v => Math.round(v * 255)).join(',')
    coarseColours.add(coarseSig)
    created.push(mod)
  }
  assert.equal(coarseColours.size, LAWN_VARIANTS.length, 'every lawn style has its own coarse LOD tone')
  assert.equal(ghostKeys.size, LAWN_VARIANTS.length, 'every lawn style has a distinct hover ghost key')

  const state = toState({ ...emptyStation(), modules: created })
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, state.modules)

  const buckets = surfaceBuckets(created.map(m => ({
    id: m.id,
    type: 'lawn',
    variant: m.cfg.variant ?? 'standard',
    level: m.z,
    matrix: new THREE.Matrix4().makeTranslation(m.x + 0.5, m.y + 0.5, m.z + 1),
  })), 64)
  assert.equal(buckets.size, LAWN_VARIANTS.length, 'each lawn variant gets its own instanced bucket')

  // Variant-to-variant replacement, same-variant no-op, and cross-variant lawn erase.
  const first = editOutdoorSurfaces(emptyStation(), [[0, 0, 0]], 'lawn', 0)
  assert.equal(first.state.modules.length, 1)
  assert.deepEqual(first.state.modules[0].cfg, {})
  const candidate = createModule('lawn-meadow', 0, 0, 0, 'cand-lawn')
  assert.equal(equipmentReason([], first.state.modules, candidate, true), '', 'a different lawn variant replaces rather than refusing')
  assert.equal(equipmentReason([], first.state.modules, createModule('lawn', 0, 0, 0, 'same-lawn'), true), 'occupied', 'the same lawn variant stays occupied')
  const replaced = editOutdoorSurfaces(first.state, [[0, 0, 0]], 'lawn-meadow', 0)
  assert.equal(replaced.state.modules.length, 1)
  assert.deepEqual(replaced.state.modules[0].cfg, { variant: 'meadow' })
  assert.equal(editOutdoorSurfaces(replaced.state, [[0, 0, 0]], 'lawn-meadow', 0).state, replaced.state, 'same lawn variant again is a no-op')
  const erased = editOutdoorSurfaces(replaced.state, [[0, 0, 0]], 'lawn-striped', 0, true)
  assert.equal(erased.state.modules.length, 0, 'erasing with any lawn brush lifts any lawn variant')
})

test('flat (flush) lawn option: 4 mm thickness, zero equipment lift, separate batching, replacement and persistence', () => {
  const raised = createModule('lawn-stepping-stone', 0, 0, 0, 'raised-lawn', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: false })
  const flat = createModule('lawn-stepping-stone', 1, 0, 0, 'flat-lawn', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: true })
  assert.deepEqual(raised.cfg, { variant: 'stepping-stone' }, 'raised lawn omits flat in cfg')
  assert.deepEqual(flat.cfg, { variant: 'stepping-stone', flat: true }, 'flat lawn stores flat: true')
  assert.ok(Math.abs(moduleEnvelope(raised).z1 - 1.1) < 1e-9)
  assert.ok(Math.abs(moduleEnvelope(flat).z1 - 1.004) < 1e-9)

  // Trees and benches sit flush (0 lift) on flat lawns, while still lifting +0.10 m on raised lawns.
  const treeOnRaised = createModule('tree', 0, 0, 0, 'tree-raised')
  const treeOnFlat = createModule('tree', 1, 0, 0, 'tree-flat')
  const benchOnFlat = createModule('bench', 1, 0, 0, 'bench-flat')
  assert.equal(outdoorSurfaceLift([raised, flat], treeOnRaised), 0.1)
  assert.equal(outdoorSurfaceLift([raised, flat], treeOnFlat), 0)
  assert.equal(outdoorSurfaceLift([raised, flat], benchOnFlat), 0)

  for (const variant of LAWN_VARIANTS) {
    const mod = createModule(lawnPaletteId(variant), 2, 0, 0, `flat-${variant}`, 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: true })
    const built = new OutdoorSurfaceModel({ data: { ...emptyStation(), modules: [mod] }, mats: {}, owned: [] }).build(mod)
    const box = new THREE.Box3().setFromObject(built)
    assert.ok(Math.abs(box.min.z - 1) < 1e-6 && Math.abs(box.max.z - 1.004) < 1e-6, `${variant}: flat lawn renders at exact 4 mm height`)
    const coarse = outdoorSurfaceCoarseGeometry('lawn', variant, true)
    coarse.computeBoundingBox()
    assert.ok(Math.abs(coarse.boundingBox.max.z - 0.004) < 1e-6, `${variant}: coarse LOD matches 4 mm height`)
  }

  assert.notEqual(
    moduleGhostKey({ ...raised, x: 0, y: 0, z: 0 }),
    moduleGhostKey({ ...flat, x: 0, y: 0, z: 0 }),
    'toggling flat invalidates the lawn hover ghost key',
  )
  const buckets = surfaceBuckets([
    { id: raised.id, type: 'lawn', variant: 'stepping-stone', level: 0, matrix: new THREE.Matrix4().makeTranslation(0.5, 0.5, 1) },
    { id: flat.id, type: 'lawn', variant: 'stepping-stone', flat: true, level: 0, matrix: new THREE.Matrix4().makeTranslation(1.5, 0.5, 1) },
  ], 64)
  assert.equal(buckets.size, 2, 'raised and flat lawns never merge into the same instanced geometry bucket')

  // Raised <-> flat replacement works both ways; repeating flat is a no-op; save/load preserves flat: true.
  const laidRaised = editOutdoorSurfaces(emptyStation(), [[0, 0, 0]], 'lawn-grass-paver', 0, false, false)
  const laidFlat = editOutdoorSurfaces(laidRaised.state, [[0, 0, 0]], 'lawn-grass-paver', 0, false, true)
  assert.equal(laidFlat.state.modules.length, 1)
  assert.deepEqual(laidFlat.state.modules[0].cfg, { variant: 'grass-paver', flat: true })
  assert.equal(editOutdoorSurfaces(laidFlat.state, [[0, 0, 0]], 'lawn-grass-paver', 0, false, true).state, laidFlat.state)
  const backRaised = editOutdoorSurfaces(laidFlat.state, [[0, 0, 0]], 'lawn-grass-paver', 0, false, false)
  assert.deepEqual(backRaised.state.modules[0].cfg, { variant: 'grass-paver' })

  const state = toState({ ...emptyStation(), modules: [raised, flat] })
  const loaded = parse(serialize(state))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, state.modules)
})

test('sidewalk and lawn lineSpacing: 0 keeps rectangular drag, > 0 lays 1D spaced line, erase stays rectangular', () => {
  const drag = { current: null }
  const previews = []
  const measures = []
  const scene = {
    setModulePreview(mods, blocked) { previews.push({ mods, blocked }) },
    setCollisionHighlight() {},
    setCursor() {},
    setGhost() {},
    pickModuleHit: () => null,
  }
  const tool = new TileEquipmentTool({
    scene: () => scene,
    drag,
    hover: { current: null },
    pickModule: () => null,
    facing: () => [0, -1],
    showMeasure(_x, _y, text) { measures.push(text) },
    clearMeasure() {},
  })
  const ev = (x, y, button = 0) => ({
    clientX: x * 24,
    clientY: y * 24,
    button,
    buttons: button === 2 ? 2 : 1,
    shiftKey: false,
    preventDefault() {},
    hit: { cell: [x, y, 0], place: [x, y, 1], solid: true, normal: [0, 0, 1], point: [x + 0.5, y + 0.5, 1] },
  })
  const dragRect = (from, to, button = 0) => {
    tool.onDown(ev(from[0], from[1], button))
    tool.onMove(ev(to[0], to[1], button))
    tool.multiPlace.flushPreview()
    const preview = previews.at(-1)
    tool.onUp(ev(to[0], to[1], button))
    return preview
  }

  // 1. Spacing 0 (极短): full 2 × 2 rectangle of sidewalk.
  useStore.setState({
    station: toState(emptyStation()),
    past: [],
    future: [],
    tool: 'module',
    moduleType: 'sidewalk-granite',
    moduleRot: 0,
    sidewalkFlat: false,
    lineSpacing: 0,
    notice: null,
  })
  const rectPreview = dragRect([0, 0], [1, 1], 0)
  assert.equal(rectPreview.mods.length, 4)
  assert.equal(useStore.getState().station.modules.length, 4)
  assert.deepEqual(
    measures.slice(-2),
    ['长 1 m × 宽 1 m', '长 2 m × 宽 2 m'],
    'rectangular pavement drag reports length × width in metres like blocks',
  )

  // 2. Spacing 1 (超短, step 2) on sidewalk: diagonal drag (0,3) -> (4,5) snaps to dominant X axis -> (0,3),(2,3),(4,3).
  useStore.setState({ lineSpacing: 1 })
  const spacedSidewalk = dragRect([0, 3], [4, 5], 0)
  assert.deepEqual(
    spacedSidewalk.mods.map(m => [m.x, m.y]),
    [[0, 3], [2, 3], [4, 3]],
    'preview lays 1D spaced line along dominant axis',
  )
  const laidSidewalk = useStore.getState().station.modules.filter(m => m.y === 3)
  assert.deepEqual(laidSidewalk.map(m => [m.x, m.y]), [[0, 3], [2, 3], [4, 3]])
  assert.equal(measures.at(-1), '5 m')

  // 3. Spacing 2 (短, step 3) on lawn in negative Y direction: (2,8) -> (2,2) -> (2,8),(2,5),(2,2).
  useStore.setState({ moduleType: 'lawn-clover', lineSpacing: 2 })
  const spacedLawn = dragRect([2, 8], [2, 2], 0)
  assert.deepEqual(spacedLawn.mods.map(m => [m.x, m.y]), [[2, 8], [2, 5], [2, 2]])
  const laidLawn = useStore.getState().station.modules.filter(m => m.type === 'lawn')
  assert.deepEqual(laidLawn.map(m => [m.x, m.y]), [[2, 8], [2, 5], [2, 2]])

  // 4. Right-drag erase with spacing > 0 stays rectangular and lifts every sidewalk tile in the rectangle.
  useStore.setState({ moduleType: 'sidewalk-granite', lineSpacing: 2 })
  dragRect([0, 0], [4, 3], 2)
  assert.equal(useStore.getState().station.modules.filter(m => m.type === 'sidewalk').length, 0, 'right-drag erase ignores spacing and clears the full rectangle')
  assert.equal(useStore.getState().station.modules.filter(m => m.type === 'lawn').length, 3, 'sidewalk erase leaves lawn untouched')
})

test('flat lawn preview over raised sidewalk cuts out the replaced pavement tile and restores on clear', () => {
  const sw0 = createModule('sidewalk', 0, 0, 0, 'sw-0', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: false })
  const sw1 = createModule('sidewalk', 1, 0, 0, 'sw-1', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: false })
  const data = toState({ ...emptyStation(), modules: [sw0, sw1] })

  // 1. Build a SurfaceBatches bucket containing both raised sidewalk tiles.
  const makeRoot = (mod) => {
    const root = new THREE.Object3D()
    root.position.set(mod.x + 0.5, mod.y + 0.5, mod.z + 1)
    root.userData = { surfaceTile: true, surfaceHidden: false, module: mod, levelZs: [0] }
    return root
  }
  const surfaces = new SurfaceBatches()
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  surfaces.sync([makeRoot(sw0), makeRoot(sw1)], data, mat, 64, 'v1', {
    activeZ: 0, ghost: false, straight: false, ghostMaterial: (m) => m,
  })
  const mesh = surfaces.meshes()[0]
  assert.equal(mesh.count, 2)

  // 2. Wire a minimal GhostSystem against those SurfaceBatches.
  const scene = new THREE.Scene()
  const ghost = new GhostSystem({
    scene,
    stationData: data,
    activeZ: 0,
    levelBase: 0,
    storeyHeight: 5,
    groundOf: new Map(),
    modelMats: { outdoorSurface: mat, white: mat },
    ads: {},
    trackCellSet: new Set(),
    mats: { owns: (m) => m === mat, finish: () => mat },
    solid: new Set(),
    finishes: new Map(),
    thinSides: new Map(),
    slopeCuts: new Map(),
  })
  ghost.modules = { surfaces, batches: { equipmentDetailEnabled: true } }
  ghost.plates = { ownsTexture: () => false }
  ghost.clocks = { previewRigs: [] }

  // 3. Preview flat grass on top of raised sidewalk sw-0.
  const flatLawn = createModule('lawn', 0, 0, 0, 'roof-preview-0-0-0', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: true })
  ghost.setModulePreview([flatLawn], false)

  const m0 = new THREE.Matrix4()
  const m1 = new THREE.Matrix4()
  mesh.getMatrixAt(0, m0)
  mesh.getMatrixAt(1, m1)
  assert.equal(m0.elements[0], 0, 'replaced raised sidewalk tile sw-0 is hidden (cut out) during flat lawn preview')
  assert.equal(m1.elements[0], 1, 'adjacent raised sidewalk tile sw-1 stays visible')
  assert.equal(ghost.previewGroup.visible, true)
  assert.equal(ghost.previewGroup.children.length, 1, 'flat lawn preview mesh is built in previewGroup')

  // 4. Raycasting still hits the committed sw-0 tile without flickering, and keeps the matrix zeroed.
  mesh.updateMatrixWorld(true)
  const raycaster = new THREE.Raycaster(new THREE.Vector3(0.5, 0.5, 5), new THREE.Vector3(0, 0, -1))
  const hits = raycaster.intersectObject(mesh, false)
  assert.ok(hits.length > 0 && hits[0].instanceId === 0, 'raycasting remains stable against the committed sidewalk tile')
  mesh.getMatrixAt(0, m0)
  assert.equal(m0.elements[0], 0, 'raycast leaves the preview-hidden matrix zeroed for rendering')

  // 5. Clearing the preview restores sw-0 immediately.
  ghost.clearModulePreview()
  mesh.getMatrixAt(0, m0)
  assert.equal(m0.elements[0], 1, 'clearing preview restores the raised sidewalk tile')

  // 6. Erase preview (passing the placed module itself) does not hide the existing sidewalk tile.
  ghost.setModulePreview([sw0], true)
  mesh.getMatrixAt(0, m0)
  assert.equal(m0.elements[0], 1, 'erase preview keeps the existing tile visible for the red highlight')

  ghost.dispose()
  surfaces.dispose()
  mat.dispose()
})

test('multi-angle sidewalk and lawn joins clip cleanly with zero overlap and valid clipped geometry', () => {
  // 1. Lay a 30° sidewalk strip (4×3) along an angled corridor.
  const angledCells = []
  for (let u = 2; u <= 5; u++) {
    for (let v = 2; v <= 4; v++) {
      angledCells.push(axisAddress(30, [u, v, 0]))
    }
  }
  const step1 = editOutdoorSurfaces(emptyStation(), angledCells, 'sidewalk', 0, false, false, 30)
  assert.equal(step1.state.modules.length, 12, '12 angled sidewalk tiles laid')
  for (const m of step1.state.modules) {
    assert.equal(m.cfg.patches, undefined, 'initial angled tiles remain unclipped')
  }

  // 2. Lay a 0° sidewalk plaza overlapping the 30° strip.
  const orthoCells = []
  for (let x = 0; x <= 6; x++) {
    for (let y = 0; y <= 6; y++) {
      orthoCells.push([x, y, 0])
    }
  }
  const step2 = editOutdoorSurfaces(step1.state, orthoCells, 'sidewalk', 0, false, false, 0)
  const orthoTiles = step2.state.modules.filter(m => !m.axis)
  const angledTiles = step2.state.modules.filter(m => m.axis === 30)
  assert.equal(angledTiles.length, 12, 'earlier 30° tiles remain intact')
  assert.ok(orthoTiles.length < orthoCells.length, 'fully covered 0° tiles are dropped')
  const patchedTiles = orthoTiles.filter(m => m.cfg.patches && m.cfg.patches.length > 0)
  assert.ok(patchedTiles.length > 0, 'seam 0° tiles carry clipped patches')

  // 3. Verify ZERO pairwise overlap between every pair of tiles (angled vs ortho, ortho vs ortho).
  const allPolys = step2.state.modules.map(m => ({ id: m.id, polys: outdoorSurfaceWorldPolygons(m) }))
  for (let i = 0; i < allPolys.length; i++) {
    for (let j = i + 1; j < allPolys.length; j++) {
      for (const pa of allPolys[i].polys) {
        for (const pb of allPolys[j].polys) {
          const overlap = []
          subtractConvex(pa, pb, overlap)
          const area = overlap.reduce((sum, p) => sum + polygonArea(p), 0)
          assert.ok(area < 1e-4, `tiles ${allPolys[i].id} and ${allPolys[j].id} must not overlap (area=${area})`)
        }
      }
    }
  }

  // 4. Replace a patched 0° sidewalk tile with a 0° lawn tile — clean seam against 30° sidewalk preserved.
  const seamTile = patchedTiles[0]
  const step3 = editOutdoorSurfaces(step2.state, [[seamTile.x, seamTile.y, seamTile.z]], 'lawn-meadow', 0, false, false, 0)
  const newLawn = step3.state.modules.find(m => m.type === 'lawn' && m.x === seamTile.x && m.y === seamTile.y)
  assert.ok(newLawn, 'lawn replaces the clipped sidewalk tile')
  assert.ok(newLawn.cfg.patches && newLawn.cfg.patches.length > 0, 'replacement lawn retains clean clipped seam')
  for (const ang of step3.state.modules.filter(m => m.axis === 30)) {
    for (const pa of outdoorSurfaceWorldPolygons(newLawn)) {
      for (const pb of outdoorSurfaceWorldPolygons(ang)) {
        const overlap = []
        subtractConvex(pa, pb, overlap)
        const area = overlap.reduce((sum, p) => sum + polygonArea(p), 0)
        assert.ok(area < 1e-4, `replacement lawn must not overlap 30° tile ${ang.id} (area=${area})`)
      }
    }
  }

  // 5. Clipped geometry, clipped grass, ghost key, SurfaceBatches, and save round-trip.
  const clippedSidewalkGeo = outdoorSurfaceClippedGeometry('sidewalk', 'standard', false, seamTile.cfg.patches, false)
  assert.ok(clippedSidewalkGeo.getAttribute('position').count > 0, 'clipped sidewalk geometry has vertices')
  for (const v of clippedSidewalkGeo.getAttribute('position').array) assert.ok(Number.isFinite(v))
  clippedSidewalkGeo.dispose()

  const clippedLawnSlab = outdoorSurfaceClippedGeometry('lawn', 'meadow', false, newLawn.cfg.patches, false)
  const clippedLawnGrass = outdoorClippedGrassGeometry(clippedLawnSlab, 'meadow', 'high', newLawn.cfg.patches)
  assert.ok(clippedLawnGrass.getAttribute('position').count >= clippedLawnSlab.getAttribute('position').count)
  clippedLawnSlab.dispose()
  clippedLawnGrass.dispose()

  assert.notEqual(
    moduleGhostKey({ ...seamTile, cfg: {} }),
    moduleGhostKey(seamTile),
    'clipped patches invalidate the hover ghost key',
  )

  const makeRoot = (mod) => {
    const root = new THREE.Object3D()
    root.position.set(mod.x + 0.5 + (mod.railOffset?.[0] ?? 0), mod.y + 0.5 + (mod.railOffset?.[1] ?? 0), mod.z + 1)
    const yaw = moduleYaw(mod)
    if (yaw) root.rotation.z = yaw
    root.userData = { surfaceTile: true, module: mod, levelZs: [mod.z], surfaceHidden: false }
    return root
  }
  const surfaces = new SurfaceBatches()
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  surfaces.sync(step3.state.modules.map(makeRoot), step3.state, mat, 64, 'multi-angle', {
    activeZ: 0, ghost: false, straight: false, ghostMaterial: (m) => m,
  })
  assert.ok(surfaces.meshes().some(m => m.name.startsWith('raised-surface:patched:')), 'patched tiles render in dedicated SurfaceBatches entries')
  surfaces.dispose()
  mat.dispose()

  const roundTrip = parse(serialize(toState(step3.state)))
  assert.equal(roundTrip.ok, true)
  const loadedLawn = roundTrip.state.modules.find(m => m.id === newLawn.id)
  assert.deepEqual(loadedLawn?.cfg.patches, newLawn.cfg.patches, 'cfg.patches round-trips through save/load')
})
