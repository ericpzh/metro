import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule } from '../src/build/model/Equipment.ts'
import { equipmentReason, ceilingMountMissing, placementBlocked, moduleFootprint, moduleAt, blockReason } from '../src/sim/placement.ts'
import { hangerCells, hangerPostCells, hangerRoofZ, hangerRoofMissing } from '../src/sim/hangers.ts'
import { buildGraph, cellKey } from '../src/sim/station.ts'
import { familyFor, familyOptions, isDecorType } from '../src/app/store/catalog.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { CEILING_MOUNT_CLEARANCE } from '../src/render/models/PieceBuilder.ts'
import { buildModule } from '../src/render/models.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { toState } from '../src/build/model.ts'
import { useStore } from '../src/app/store.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { moduleAim } from '../src/app/tools/moduleAim.ts'

const data = { name: '挂架', seed: 1, cells: [], modules: [], lines: [] }
const variants = ['hanger-roof', 'hanger-post']

test('Tanwei raised floor: fresh and carried props snap to the hanger anchor before the storey grid or slab', () => {
  const before = useStore.getState()
  try {
    for (const mount of variants) for (const rot of [0, 1, 2, 3]) for (const slab of [false, true]) {
      const hanger = createModule(mount, 14, 3, 11, 'beam', rot, 8)
      const floor = hangerCells(hanger).map(([x, y]) => ({ x, y, z: 11, fill: 'solid' }))
      const roof = { ...createModule('roof-truss', 14, 3, 11, 'roof'), x: 0, y: -20, w: 40, d: 40 }
      const cells = slab ? [...floor, ...floor.map(c => ({ ...c, z: 16 }))] : floor
      const station = { ...data, cells, modules: [roof, hanger], levelBase: 0, storeyHeight: 5 }
      const [x, y] = hangerCells(hanger)[3]
      const hit = { cell: [x, y, 11], place: [x, y, 12], solid: true }
      for (const type of ['cctv', 'cctv-ptz', 'cctv-dome', 'tv', 'clock', 'sign-ceiling']) {
        useStore.setState({ station: toState(station), past: [], future: [], moduleType: type, moduleRot: rot, moveDraft: null })
        const tool = new EquipmentTool({})
        assert.deepEqual(moduleAim(station, type, hit), [x, y, 11])
        const preview = tool.ceilingPlacement(hit.cell, hit.place, 'preview')[0]
        assert.equal(preview.z, 11)
        assert.equal(equipmentReason(cells, station.modules, preview), '')
        const carried = { ...preview, x: x + 100, z: 0 }
        assert.deepEqual(moduleAim(station, carried, hit), [x, y, 11], 'moving shares the fresh placement anchor')
        tool.placeModule(hit.cell, hit.place, true, type)
        const placed = useStore.getState().station.modules.find(m => m.id !== roof.id && m.id !== hanger.id)
        assert.ok(placed)
        assert.equal(moduleGhostKey(placed), moduleGhostKey(preview))
        useStore.getState().undo()
        assert.equal(useStore.getState().station.modules.length, 2)
      }
      assert.deepEqual(moduleAim(station, 'cctv', { cell: [100, 100, 11], place: [100, 100, 12], solid: true }), [100, 100, 11], 'off-beam aim keeps the pointed height without inventing a grid support')
    }
  } finally { useStore.setState(before) }
})

test('the two hanger choices rotate, preview distinctly and survive saving', () => {
  assert.deepEqual(familyOptions(familyFor('hanger')).map((o) => o.id), variants)
  const mods = variants.flatMap((id) => [0, 1, 2, 3].map((rot) => createModule(id, 10, 10, 0, `${id}-${rot}`, rot)))
  assert.equal(new Set(mods.map(moduleGhostKey)).size, 8, 'mount and rotation distinguish the two 4 m previews')
  for (const m of mods) {
    assert.ok(isDecorType(`hanger-${m.cfg.mount}`))
    assert.equal(hangerCells(m).length, m.w)
    assert.deepEqual(moduleFootprint(m), hangerCells(m), 'the whole beam run is its placement footprint')
    assert.ok(placementBlocked([m], { ...m, id: 'duplicate' }))
  }
  const loaded = parse(serialize({ ...data, modules: mods }))
  assert.equal(loaded.ok, true)
  assert.deepEqual(loaded.state.modules, mods)
})

test('roof hanger needs both end attachments, and accepts each roof model', () => {
  for (const rot of [0, 1, 2, 3]) {
    const m = createModule('hanger-roof', 0, 0, 0, 'h', rot, 4)
    assert.equal(equipmentReason([], [], m), 'ceiling')
    const run = hangerCells(m)
    const slabs = [run[0], run.at(-1)].map(([x, y]) => ({ x, y, z: 5, fill: 'solid' }))
    assert.equal(hangerRoofMissing(slabs, [], m), false)
    assert.equal(hangerRoofMissing(slabs.slice(1), [], m), true)
    for (const id of ['roof', 'roof-shell', 'roof-truss', 'roof-tapered']) {
      const roofs = run.map(([x, y], i) => ({ ...createModule(id, x, y, 0, `r${i}`), x, y, w: 1, d: 1 }))
      assert.equal(hangerRoofMissing([], roofs, m), false, id)
      assert.ok(hangerRoofZ([], roofs, m, ...run.at(-1)) !== undefined, id)
      assert.ok(hangerRoofZ([], roofs, m, ...run[0]) >= 5)
    }
  }
})

test('sign, clock and TV hang from the bar with no ceiling, in either build order', () => {
  for (const mount of ['roof', 'post']) for (const rot of [0, 1, 2, 3]) {
    const h = createModule(`hanger-${mount === 'post' ? 'post' : 'roof'}`, 0, 0, 0, 'h', rot, 6)
    const [x, y] = hangerCells(h)[2]
    for (const type of ['sign-ceiling', 'clock', 'tv']) {
      const item = createModule(type, x, y, 0, type, rot)
      assert.equal(ceilingMountMissing([], item, []), true)
      assert.equal(ceilingMountMissing([], item, [h]), false)
      assert.equal(equipmentReason([], [h], item), '')
      assert.equal(placementBlocked([item], h), false)
      assert.equal(moduleAt([h, item], x, y, 0)?.id, item.id)
      assert.equal(ceilingMountMissing([], { ...item, z: 5 }, [h]), true)
      if (type !== 'clock') assert.equal(ceilingMountMissing([], { ...item, rot: rot + 1 }, [h]), true)
    }
    const [endX, endY] = hangerCells(h)[0]
    assert.equal(ceilingMountMissing([], createModule('sign-ceiling', endX, endY, 0, 'wide', rot), [h]), true, 'both sign rods must reach the bar')
      assert.equal(ceilingMountMissing([], createModule('cctv', x, y, 0, 'camera', rot), [h]), false)
  }
})

test('post stands on a single centre block (3/5/7m) and only conflicts on that block', () => {
  assert.deepEqual([4, 6, 8].map((w) => createModule('hanger-post', 0, 0, 0, `p-${w}`, 0, w).w), [3, 5, 7])
  assert.deepEqual([3, 5, 7].map((w) => createModule('hanger-post', 0, 0, 0, `o-${w}`, 0, w).w), [3, 5, 7])
  for (const rot of [0, 1, 2, 3]) {
    const h = createModule('hanger-post', 0, 0, 5, 'h', rot, 7)
    assert.equal(h.w, 7)
    const postCells = hangerPostCells(h)
    assert.equal(postCells.length, 1, 'post occupies exactly one block')
    const [px, py] = postCells[0]
    assert.deepEqual([px, py], [0, 0], 'centred odd post hanger puts its post on the aimed block')
    const floor = [{ x: px, y: py, z: 5, fill: 'solid' }]
    assert.equal(equipmentReason(floor, [], h), '')
    assert.equal(equipmentReason([], [], h), 'floor')
    // Solid wall along the overhanging bar does not conflict; solid block on the post block does.
    const [endX, endY] = hangerCells(h)[0]
    const barWall = [1, 2, 3].map((dz) => ({ x: endX, y: endY, z: 5 + dz, fill: 'solid' }))
    assert.equal(equipmentReason([...floor, ...barWall], [], h), '')
    assert.equal(equipmentReason([...floor, { x: px, y: py, z: 6, fill: 'solid' }], [], h), 'occupied')
    // Overhanging bar may cross a track as long as the post block is clear of the track.
    const trackUnderBar = { id: 'trk', type: 'track', x: endX, y: endY, z: 5, rot: 0, w: 1, d: 1, cfg: {} }
    assert.equal(equipmentReason(floor, [trackUnderBar], h), '')
    const trackUnderPost = { id: 'trk-post', type: 'track', x: px, y: py, z: 5, rot: 0, w: 1, d: 1, cfg: {} }
    assert.equal(equipmentReason(floor, [trackUnderPost], h), 'track')

    const ground = { ...h, z: 0 }
    const bench = createModule('bench-steel-1', endX, endY, 0, 'bench')
    assert.equal(placementBlocked([ground], bench), false)
    assert.equal(placementBlocked([ground], createModule('tvm', px, py, 0, 'tvm')), true)
    assert.equal(blockReason([], [ground], endX, endY, 1).ok, true)
    assert.equal(blockReason([], [ground], endX, endY, 3).ok, true, 'overhanging bar does not block cells')
    assert.equal(blockReason([], [ground], px, py, 1).ok, false, 'post block is reserved')
    assert.equal(blockReason([], [ground], px, py, 3).ok, false, 'post block is reserved up to bar')
    const graph = buildGraph({ ...data, modules: [ground] })
    for (const [cx, cy] of hangerCells(ground)) {
      const isPost = cx === px && cy === py
      assert.equal(graph.nodeIndex.has(cellKey(cx, cy, 0)), !isPost)
    }
  }
})

test('steel beams measure 4/6/8m and suspension meets the actual roof surface', () => {
  const mats = new Proxy({}, { get: (t, k) => t[k] ??= new THREE.MeshStandardMaterial() })
  for (const id of variants) for (const rot of [0, 1, 2, 3]) {
    const m = createModule(id, 0, 0, 0, id, rot)
    const roofs = hangerCells(m).map(([x, y], i) => ({ ...createModule('roof-shell', x, y, 0, `r${i}`), x, y, w: 1, d: 1 }))
    const g = buildModule(m, { mats, data: { ...data, modules: roofs }, trackCells: new Set() })
    const bar = g.getObjectByName('hanger-bar')
    assert.equal(bar.geometry.parameters.width, m.w)
    assert.equal(bar.geometry.parameters.depth, 0.2)
    assert.equal(!!g.getObjectByName('hanger-post'), m.cfg.mount === 'post')
    if (m.cfg.mount === 'roof') {
      const rod = g.getObjectByName('hanger-suspension')
      assert.ok(Math.abs(rod.position.z + rod.geometry.parameters.depth / 2 + 1 - (hangerRoofZ([], roofs, m, ...hangerCells(m)[0]) - CEILING_MOUNT_CLEARANCE - 0.001)) < 1e-6)
    }
  }
})

test('equipment preview and click commit the same hanger and supported fitting, with undo', () => {
  const before = useStore.getState()
  try {
    for (const id of variants) {
      const roof = { ...createModule('roof-truss', 0, 0, 0, 'roof'), x: -4, y: -1, w: 12, d: 4 }
      useStore.setState({ station: toState({ ...data, modules: [roof] }), past: [], future: [], moduleType: id, moduleRot: 0 })
      const tool = new EquipmentTool({})
      const preview = tool.buildPlacementModules(id, [0, 0, 0], 'preview')[0]
      assert.equal(equipmentReason([], [roof], preview), '')
      tool.placeModule([0, 0, 0], [0, 0, 1], true, id)
      const hanger = useStore.getState().station.modules.find((m) => m.type === 'hanger')
      assert.ok(hanger, `${id}: click commits the green preview`)
      assert.equal(moduleGhostKey(hanger), moduleGhostKey(preview))
      const [x, y] = hangerCells(hanger)[1]
      useStore.setState({ moduleType: 'clock' })
      const fitting = tool.ceilingPlacement([x, y, 0], [x, y, 1], 'preview')
      assert.equal(equipmentReason([], useStore.getState().station.modules, fitting[0]), '')
      tool.placeModule([x, y, 0], [x, y, 1], true, 'clock')
      assert.ok(useStore.getState().station.modules.some((m) => m.type === 'clock'))
      useStore.getState().undo()
      assert.equal(useStore.getState().station.modules.some((m) => m.type === 'clock'), false)
      assert.ok(useStore.getState().station.modules.some((m) => m.type === 'hanger'))
    }
  } finally { useStore.setState(before) }
})

test('hung fixtures bolt strictly to the hanger crossbar underside with zero interpenetration and end-cell backing', () => {
  const mats = new Proxy({}, { get: (t, k) => t[k] ??= new THREE.MeshStandardMaterial() })
  for (const mount of ['roof', 'post']) {
    const hanger = { ...createModule(`hanger-${mount}`, 0, 0, 11, 'hanger', 0), w: 6 }
    const cells = hangerCells(hanger).flatMap(([x, y]) => [
      { x, y, z: 11, fill: 'solid' },
      { x, y, z: 18, fill: 'solid' },
    ])
    const hangerGroup = buildModule(hanger, { mats, data: { ...data, cells, modules: [hanger] }, trackCells: new Set(), owned: [] })
    hangerGroup.updateMatrixWorld(true)
    const bar = hangerGroup.getObjectByName('hanger-bar')
    const barBox = new THREE.Box3().setFromObject(bar)
    const hangerFullBox = new THREE.Box3().setFromObject(hangerGroup)
    const expectedUnderside = mount === 'roof' ? 15.8 : 14.8
    assert.ok(Math.abs(barBox.min.z - expectedUnderside) < 1e-5, `${mount}: bar underside (got ${barBox.min.z})`)
    assert.ok(hangerGroup.getObjectByName('hanger-hardware-darkSteel'), `${mount}: hanger emits structural hardware`)
    // End-cell TV (at x = 0) and mid-run sign/clock/CCTV must all terminate cleanly at barBox.min.z.
    const fixtures = [
      createModule('tv', 0, 0, 11, 'tv-end', 0),
      createModule('sign-ceiling', 2, 0, 11, 'sign-mid', 0),
      createModule('clock', 3, 0, 11, 'clock-mid', 0),
      createModule('cctv-ptz', 4, 0, 11, 'cctv-mid', 0),
    ]
    const stubMat = new THREE.MeshBasicMaterial()
    const stubTex = new THREE.Texture()
    const ads = { adFace: (_slug, w, h) => ({ geometry: new THREE.PlaneGeometry(w, h), material: stubMat }) }
    for (const fixture of fixtures) {
      const fg = buildModule(fixture, {
        mats,
        data: { ...data, cells, modules: [hanger, fixture] },
        trackCells: new Set(),
        owned: [],
        tvPlate: () => stubTex,
        ads,
      })
      fg.updateMatrixWorld(true)
      const fBox = new THREE.Box3().setFromObject(fg)
      assert.ok(Math.abs(fBox.max.z - (expectedUnderside - CEILING_MOUNT_CLEARANCE)) < 1e-4,
        `${mount} ${fixture.id}: expected max.z=${expectedUnderside - CEILING_MOUNT_CLEARANCE}, got ${fBox.max.z}`)
      assert.ok(fBox.max.z <= barBox.min.z + 1e-4, `${mount} ${fixture.id}: must not interpenetrate crossbar`)
      if (fixture.id === 'tv-end') {
        assert.ok(hangerFullBox.min.x <= fBox.min.x + 0.005,
          `${mount} tv-end: hanger end-cap (${hangerFullBox.min.x.toFixed(3)}) must back end-cell TV mount (${fBox.min.x.toFixed(3)})`)
      }
    }
    // Steel side flange rails must stop at the bar ends [-0.5, w - 0.5] without overlapping the darkSteel end-cap collars.
    const steelHw = hangerGroup.getObjectByName('hanger-hardware-steel')
    assert.ok(steelHw, `${mount}: hanger emits steel hardware`)
    const pos = steelHw.geometry.attributes.position
    const idx = steelHw.geometry.index
    const triCount = idx ? idx.count : pos.count
    for (let i = 0; i < triCount; i += 3) {
      const a = idx ? idx.getX(i) : i
      const b = idx ? idx.getX(i + 1) : i + 1
      const c = idx ? idx.getX(i + 2) : i + 2
      const xs = [pos.getX(a), pos.getX(b), pos.getX(c)]
      const ys = [pos.getY(a), pos.getY(b), pos.getY(c)]
      const maxAbsY = Math.max(...ys.map(Math.abs))
      // Side flange rails sit at |y| > 0.105 (HANGER_BAR_DEPTH / 2 = 0.10); end-cap screws are at |y| <= 0.08.
      if (maxAbsY > 0.105) {
        assert.ok(
          Math.min(...xs) >= -0.5005 && Math.max(...xs) <= hanger.w - 0.5 + 0.0005,
          `${mount}: steel side flange must stop at bar ends [-0.5, ${hanger.w - 0.5}], got [${Math.min(...xs)}, ${Math.max(...xs)}]`,
        )
      }
    }
  }
})
