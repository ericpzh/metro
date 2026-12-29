import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { toState, createModule, paintFaces, paintTrackSurface, paintTunnelCasing } from '../src/build/model.ts'
import { defaultLine, makeTrack, makeTunnel, placeTunnel, trackBlockReason } from '../src/build/rail.ts'
import { blockReason, equipmentReason, moduleEnvelope } from '../src/sim/placement.ts'
import { groundHoleAt } from '../src/sim/ground.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { TUNNEL_CENTRE, TUNNEL_FIXTURES, TUNNEL_RADIUS, tunnelBounds, tunnelLining } from '../src/sim/tunnel.ts'
import { trackCentre } from '../src/sim/track.ts'
import { buildModule, createModelMaterials, disposeModelMaterials, disposeObject } from '../src/render/models.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { LevelSystem } from '../src/render/scene/systems/LevelSystem.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { moduleAim } from '../src/app/tools/moduleAim.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { PaintTool } from '../src/app/tools/PaintTool.ts'
import { useStore } from '../src/app/store.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

const track = makeTrack({ id: 'track-source', x: 2, y: 4, z: 0, rot: 0, w: 4, d: 3, lineId: '1', power: 'catenary', dir: 'up' })
const solid = (x, y, z) => ({ x, y, z, fill: 'solid' })
const empty = toState({ name: 'Tunnel', seed: 1, cells: [], modules: [], lines: [] })

test('circular lining shares the track centre and excavates its larger block-aligned envelope', () => {
  const station = { ...empty, lines: [defaultLine('1', 'up', 'catenary')], modules: [track],
    cells: [solid(7, 3, 2), solid(7, 5, 2), solid(7, 7, 4), solid(7, 8, 2), solid(7, 7, 5)] }
  const built = placeTunnel(station, track.id, 4, [5, 5, 0], undefined, 'round')
  const lining = built.modules.at(-1)
  assert.equal(tunnelLining(lining), 'round')
  assert.equal(lining.d, track.d)
  assert.deepEqual(moduleEnvelope(lining), { x0: 6, x1: 10, y0: 3, y1: 8, z0: -1, z1: 5 })
  assert.deepEqual(built.cells, [solid(7, 8, 2), solid(7, 7, 5)])
  assert.equal(blockReason(built.cells, built.modules, 7, 3, 2).ok, false)
  assert.equal(blockReason(built.cells, built.modules, 7, 8, 1).ok, true)
  assert.equal(groundHoleAt(built.cells, built.modules, 7, 3), true)
  assert.equal(groundHoleAt(built.cells, built.modules, 7, 8), false)
  const adjacent = { ...track, id: 'parallel', x: 6, y: 7 }
  assert.equal(trackBlockReason({ ...station, modules: [track, adjacent] }, lining), 'interference')
  const extended = makeTunnel(lining, 1, 4, 'next', undefined, 'round')
  assert.equal(trackBlockReason(built, extended), null)
  assert.equal(tunnelLining(parse(serialize(built)).state.modules.at(-1)), 'round')
})

test('legacy block tunnels and track-only extensions preserve wall editing', () => {
  const station = { ...empty, modules: [track], cells: [solid(7, 5, 2)] }
  const blocks = placeTunnel(station, track.id, 4, [5, 5, 0])
  assert.equal(blocks.modules.at(-1).cfg.tunnelLining, undefined)
  assert.ok(blocks.cells.some(c => c.tags?.some(t => t.startsWith('tunnel-shell:'))))
  const bare = placeTunnel(station, track.id, 4, [5, 5, 0], undefined, 'none')
  assert.equal(tunnelLining(bare.modules.at(-1)), 'none')
  assert.deepEqual(bare.cells, [])
  assert.equal(blockReason(bare.cells, bare.modules, 7, 3, 2).ok, true)
})

test('parallel bores at 4 m pitch meet at a flat shared face and preserve both rail datums', () => {
  const parallel = { ...track, id: 'parallel', y: track.y + 4 }
  const station = { ...empty, modules: [track, parallel] }
  const first = placeTunnel(station, track.id, 16, [5, 5, 0], undefined, 'round')
  const paired = placeTunnel(first, parallel.id, 16, [5, 9, 0], undefined, 'round')
  assert.equal(paired.modules.length, 4)
  const [left, right] = paired.modules.slice(-2)
  assert.equal(tunnelBounds(left, paired.modules).y1, tunnelBounds(right, paired.modules).y0)
  assert.equal(trackCentre(right)[1] - trackCentre(left)[1], 4)
  const opposite = { ...right, id: 'opposite', x: right.x + right.w - 1, y: right.y + right.d - 1, rot: 2 }
  assert.deepEqual(tunnelBounds(opposite, [left, opposite]), tunnelBounds(right, [left, right]))
  assert.equal(tunnelBounds(left, [left]).y1 - tunnelBounds(left, [left]).y0, 5)
  assert.equal(trackBlockReason(first, { ...right, y: track.y + 3 }), 'interference')
})

test('round bores can be added above or below each other at a 5 m pitch', () => {
  for (const dz of [-5, 5]) {
    const existing = makeTunnel({ ...track, z: track.z + dz }, 1, 8, 'stacked', undefined, 'round')
    const station = { ...empty, modules: [track, existing] }
    const paired = placeTunnel(station, track.id, 8, [5, 5, 0], undefined, 'round')
    assert.equal(paired.modules.length, 3)
    const [lower, upper] = [existing, paired.modules.at(-1)].sort((a, b) => a.z - b.z)
    assert.equal(upper.z - lower.z, 5)
    assert.equal(tunnelBounds(lower, paired.modules).z1, tunnelBounds(upper, paired.modules).z0)
    assert.equal(trackBlockReason(station, { ...paired.modules.at(-1), z: Math.sign(dz) }), 'interference')
  }
})

test('tunnel fixtures can be aimed and saved as individual wall and floor decor', () => {
  const station = { ...empty, cells: [solid(7, 3, 2), solid(8, 4, -1)] }
  for (const fixture of TUNNEL_FIXTURES) {
    const id = `tunnel-${fixture}`
    const floor = fixture === 'floor-conduit'
    const at = floor ? [8, 4, -1] : moduleAim(station, id, { cell: [7, 3, 2], place: [7, 4, 2], solid: true, point: [7.5, 4, 2.5] })
    const module = createModule(id, ...at, id)
    assert.equal(module.cfg.variant, fixture)
    assert.equal(equipmentReason(station.cells, [], module), '')
    assert.equal(equipmentReason([], [], module), floor ? 'floor' : 'wall')
    assert.equal(parse(serialize({ ...station, modules: [module] })).state.modules[0].z, at[2])
  }
})

test('both preview and placed round tunnel meshes have an open bore, flat exterior and lit detail', () => {
  const old = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => stubCanvas().g }) }
  const mats = createModelMaterials()
  const finish = new THREE.MeshStandardMaterial()
  try {
    const round = makeTunnel(track, 1, 8, 'round', undefined, 'round')
    const bare = makeTunnel(track, 1, 8, 'bare', undefined, 'none')
    assert.notEqual(moduleGhostKey(round), moduleGhostKey(bare))
    for (const preview of [false, true]) {
      const group = buildModule(round, { mats, data: { cells: [], modules: [], lines: [] }, finish: () => finish, preview })
      group.updateMatrixWorld(true)
      const lining = group.getObjectByName('tunnel-concrete-lining')
      const liningTop = group.getObjectByName('tunnel-concrete-lining-top')
      assert.ok(lining && liningTop)
      assert.ok(group.getObjectByName('tunnel-light-diffuser'))
      assert.ok(group.getObjectByName('tunnel-cable'))
      const casing = group.getObjectByName('tunnel-casing')
      const casingTop = group.getObjectByName('tunnel-casing-top')
      assert.ok(casing && casingTop)
      const box = new THREE.Box3().setFromObject(casing).union(new THREE.Box3().setFromObject(casingTop))
      assert.ok(box.min.distanceTo(new THREE.Vector3(6, 3, -1)) < 1e-5)
      assert.ok(box.max.distanceTo(new THREE.Vector3(14, 8, 5)) < 1e-5)
      assert.equal(new THREE.Raycaster(new THREE.Vector3(5, 5.5, TUNNEL_CENTRE), new THREE.Vector3(1, 0, 0)).intersectObjects([lining, liningTop]).length, 0)
      assert.equal(new THREE.Raycaster(new THREE.Vector3(5, 5.5, TUNNEL_CENTRE), new THREE.Vector3(1, 0, 0)).intersectObjects([casing, casingTop]).length, 0)
      const cross = new THREE.Raycaster(new THREE.Vector3(6.5, 5.5, TUNNEL_CENTRE), new THREE.Vector3(0, 1, 0)).intersectObjects([lining, liningTop])[0]
      assert.ok(Math.abs(cross.distance - TUNNEL_RADIUS) < .03, 'the inner surface faces the train')

      const upper = { ...round, id: 'upper', z: round.z + 5 }
      const stacked = buildModule(upper, { mats, data: { cells: [], modules: [round, upper], lines: [] }, finish: () => finish, preview })
      stacked.updateMatrixWorld(true)
      const upperBed = new THREE.Box3().setFromObject(stacked.getObjectByName('track-bed'))
      const lowerRoof = tunnelBounds(round, [round, upper]).z1
      assert.ok(upperBed.min.z > lowerRoof, 'the upper track bed stays above the lower casing')
      const originalBed = new THREE.Box3().setFromObject(group.getObjectByName('track-bed'))
      assert.ok(Math.abs(upperBed.max.z - upper.z - originalBed.max.z + round.z) < 1e-5, 'the rail bed top stays at the same local height')
      disposeObject(stacked)
      disposeObject(group)
    }
    const state = { ...empty, modules: [round] }
    const painted = paintTunnelCasing(state, round.id, 'wall.enamel')
    const saved = parse(serialize(painted)).state.modules[0]
    assert.equal(saved.cfg.tunnelFinish, 'wall.enamel')
    assert.notEqual(moduleGhostKey(saved), moduleGhostKey(round))
    const group = buildModule(saved, { mats, data: { cells: [], modules: [], lines: [] }, finish: () => finish })
    assert.equal(group.getObjectByName('tunnel-casing').material, finish)
    assert.equal(group.getObjectByName('tunnel-casing-top').material, finish)
    assert.equal(group.getObjectByName('tunnel-concrete-lining').material, mats.outdoorSurface)
    assert.equal(group.getObjectByName('tunnel-concrete-lining-top').material, mats.outdoorSurface)
    assert.equal(paintTunnelCasing(painted, round.id, null).modules[0].cfg.tunnelFinish, undefined)
    disposeObject(group)
  } finally {
    finish.dispose()
    disposeModelMaterials(mats)
    globalThis.document = old
  }
})

test('perpendicular cable racks and floor conduits connect cleanly while parallel overlaps stay blocked', () => {
  // Corner cell (7, 4, 2) has backing walls on south (7, 3, 2) and east (8, 4, 2)
  const cells = [solid(7, 3, 2), solid(8, 4, 2), solid(7, 4, 0)]
  const rackSouth = createModule('tunnel-cable-rack', 7, 4, 1.34, 'rack-s', 0)
  const rackEast = createModule('tunnel-cable-rack', 7, 4, 1.34, 'rack-e', 1)
  const rackDup = createModule('tunnel-cable-rack', 7, 4, 1.34, 'rack-dup', 0)
  assert.equal(equipmentReason(cells, [], rackSouth), '')
  assert.equal(equipmentReason(cells, [rackSouth], rackEast), '', 'perpendicular wall cable racks connect at corners')
  assert.equal(equipmentReason(cells, [rackSouth], rackDup), 'occupied', 'same-wall cable rack still collides')

  const conduitX = createModule('tunnel-floor-conduit', 7, 4, 0, 'cond-x', 0)
  const conduitY = createModule('tunnel-floor-conduit', 7, 4, 0, 'cond-y', 1)
  const conduitParallel = createModule('tunnel-floor-conduit', 7, 4, 0, 'cond-p', 2)
  assert.equal(equipmentReason(cells, [], conduitX), '')
  assert.equal(equipmentReason(cells, [conduitX], conduitY), '', 'perpendicular floor conduits connect')
  assert.equal(equipmentReason(cells, [conduitX], conduitParallel), 'occupied', 'parallel floor conduit in same cell still collides')

  // Aiming at the east wall of a 90° corner must snap to the east wall (rot 1) even when
  // the camera faces the south wall (which already holds a cable rack).
  const before = useStore.getState()
  try {
    useStore.setState({
      station: toState({ name: 'Corner', seed: 1, cells, modules: [rackSouth], lines: [] }),
      moduleType: 'tunnel-cable-rack',
      moduleRot: 0,
    })
    // Camera facing north (eye is north -> look vector is south, straight into the south wall rot 0).
    const tool = new EquipmentTool({ facing: () => [0, 1], scene: () => null })
    const aimed = tool.wallMountPlacement([8, 4, 2], [7, 4, 2], 'rack-e', [8, 4.5, 2.5])
    assert.ok(aimed)
    assert.equal(aimed.rot, 1, 'aimed 90° corner wall wins over camera facing')
    assert.equal(equipmentReason(cells, [rackSouth], aimed), '', 'corner placement on perpendicular wall is valid')
  } finally {
    useStore.setState(before)
  }
})

test('tunnel cable racks align with the block course height and all four fixtures include detailed hardware', () => {
  const old = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => stubCanvas().g }) }
  const mats = createModelMaterials()
  try {
    const round = makeTunnel(track, 1, 6, 'round', undefined, 'round')
    const group = buildModule(round, { mats, data: { cells: [], modules: [], lines: [] }, finish: () => undefined })
    group.updateMatrixWorld(true)
    const cables = group.getObjectsByProperty('name', 'tunnel-cable')
    assert.ok(cables.length >= 8)
    const cableBox = new THREE.Box3()
    for (const c of cables) cableBox.expandByObject(c)
    const centreZ = (cableBox.min.z + cableBox.max.z) / 2
    // Standalone wall-mounted cable-rack on course track.z + 1 ([1, 2]) sits at world z = track.z + 1.50.
    assert.ok(Math.abs(centreZ - (round.z + 1.5)) < 0.03, `expected tunnel cable rack centre near ${round.z + 1.5}, got ${centreZ}`)
    disposeObject(group)

    const expectedParts = {
      'wall-light': ['tunnel-light-bolt', 'tunnel-light-clip', 'tunnel-light-gland'],
      'cable-rack': ['tunnel-cable-bolt', 'tunnel-cable-arm', 'tunnel-cable-collar'],
      'floor-conduit': ['tunnel-conduit-bolt', 'tunnel-conduit-clamp', 'tunnel-conduit-union'],
      'junction-box': ['tunnel-junction-hinge', 'tunnel-junction-lock', 'tunnel-junction-gland'],
    }
    for (const fixture of TUNNEL_FIXTURES) {
      const mod = createModule(`tunnel-${fixture}`, 0, 0, 0, `f-${fixture}`, 0)
      const built = buildModule(mod, { mats, data: { cells: [], modules: [], lines: [] }, finish: () => undefined })
      for (const part of expectedParts[fixture]) {
        assert.ok(built.getObjectByName(part), `${fixture} should include ${part}`)
      }
      disposeObject(built)
    }
  } finally {
    disposeModelMaterials(mats)
    globalThis.document = old
  }
})

test('baked liner glow moves with the wall lamps and ends at the last mounted lamp', () => {
  const old = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => stubCanvas().g }) }
  const mats = createModelMaterials()
  const round = makeTunnel(track, 1, 12, 'round', undefined, 'round')
  const parallel = { ...round, id: 'parallel', y: round.y - 4 }
  const build = modules => buildModule(round, { mats, data: { cells: [], modules, lines: [] }, finish: () => undefined })
  const single = build([round])
  const paired = build([round, parallel])
  try {
    const singleLining = single.getObjectByName('tunnel-concrete-lining-top').geometry.attributes
    const pairedLining = paired.getObjectByName('tunnel-concrete-lining-top').geometry.attributes
    const peakNearLamp = (x, angle) => {
      let delta = -Infinity
      for (let i = 0; i < pairedLining.position.count; i++) {
        if (Math.abs(pairedLining.position.getX(i) - x) < .10 &&
            Math.abs(pairedLining.position.getZ(i) - (TUNNEL_CENTRE + TUNNEL_RADIUS * Math.sin(angle))) < .03) {
          delta = Math.max(delta, pairedLining.color.getX(i) - singleLining.color.getX(i))
        }
      }
      return delta
    }
    assert.equal(paired.getObjectsByProperty('name', 'tunnel-light-diffuser').length, 2)
    assert.ok(peakNearLamp(1.9, 17 * Math.PI / 24) > .025, 'raised mount brightens the liner directly behind it')
    for (let i = 0; i < pairedLining.position.count; i++) {
      if (pairedLining.position.getX(i) === 11.5) {
        assert.ok(pairedLining.color.getX(i) < .4, 'the empty end stays dim beyond the last lamp')
      }
    }
  } finally {
    disposeObject(paired)
    disposeObject(single)
    disposeModelMaterials(mats)
    globalThis.document = old
  }
})

test('all tunnel types support independent per-face exterior materials, pick, and erase', () => {
  const old = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => stubCanvas().g }) }
  const mats = createModelMaterials()
  const finishMats = new Map()
  const finishFor = (id) => {
    if (!finishMats.has(id)) {
      const m = new THREE.MeshStandardMaterial({ name: id })
      finishMats.set(id, m)
    }
    return finishMats.get(id)
  }
  const faceFinishes = {
    n: 'wall.enamel',
    s: 'wall.ceramic',
    e: 'wall.stainless',
    w: 'wall.plaster',
    top: 'floor.tile',
    bottom: 'floor.marble',
  }
  const faceNormals = {
    n: [0, 1, 0],
    s: [0, -1, 0],
    e: [1, 0, 0],
    w: [-1, 0, 0],
    top: [0, 0, 1],
    bottom: [0, 0, -1],
  }
  try {
    // 1. Round tunnel: each of the 6 exterior faces takes an independent material across rotations
    for (const rot of [0, 1, 2, 3]) {
      const src = makeTrack({ id: `src-${rot}`, x: 2, y: 4, z: 0, rot, w: 4, d: 3, lineId: '1', power: 'catenary', dir: 'up' })
      const round = makeTunnel(src, 1, 8, `round-${rot}`, undefined, 'round')
      let state = { ...empty, modules: [round] }
      for (const [face, fid] of Object.entries(faceFinishes)) {
        state = paintTunnelCasing(state, round.id, fid, face)
      }
      const saved = parse(serialize(state)).state.modules[0]
      assert.deepEqual(saved.cfg.surfaceFinishes, faceFinishes)

      const built = buildModule(saved, { mats, data: { cells: [], modules: [saved], lines: [] }, finish: finishFor })
      built.updateMatrixWorld(true)
      const casing = built.getObjectByName('tunnel-casing')
      const casingTop = built.getObjectByName('tunnel-casing-top')
      assert.ok(casing && Array.isArray(casing.material), `rot=${rot} casing should use multi-material groups`)
      assert.ok(casingTop && Array.isArray(casingTop.material), `rot=${rot} casing-top should use multi-material groups`)
      assert.equal(casing.material.length, 5, `rot=${rot} lower casing should have 5 distinct face materials`)
      assert.equal(casingTop.material.length, 5, `rot=${rot} upper casing should have 5 distinct face materials`)

      // Verify each triangle's world normal across both halves maps to its expected face finish material
      const seenFaces = new Set()
      for (const part of [casing, casingTop]) {
        const normalMat = new THREE.Matrix3().getNormalMatrix(part.matrixWorld)
        const geo = part.geometry
        const idx = geo.index
        const nor = geo.attributes.normal
        for (const group of geo.groups) {
          const mat = part.material[group.materialIndex]
          const v0 = idx.getX(group.start)
          const wn = new THREE.Vector3(nor.getX(v0), nor.getY(v0), nor.getZ(v0)).applyMatrix3(normalMat).normalize()
          const face = Math.abs(wn.z) >= Math.max(Math.abs(wn.x), Math.abs(wn.y))
            ? (wn.z >= 0 ? 'top' : 'bottom')
            : Math.abs(wn.x) >= Math.abs(wn.y)
              ? (wn.x >= 0 ? 'e' : 'w')
              : (wn.y >= 0 ? 'n' : 's')
          assert.equal(mat, finishFor(faceFinishes[face]), `rot=${rot} face=${face} should use ${faceFinishes[face]}`)
          seenFaces.add(face)
        }
      }
      assert.equal(seenFaces.size, 6)
      disposeObject(built)

      // Erasing one face on a legacy tunnelFinish-painted round tunnel clears only that face
      const legacy = paintTunnelCasing({ ...empty, modules: [round] }, round.id, 'wall.stainless')
      assert.equal(legacy.modules[0].cfg.tunnelFinish, 'wall.stainless')
      const erasedTop = paintTunnelCasing(legacy, round.id, null, 'top')
      assert.equal(erasedTop.modules[0].cfg.tunnelFinish, undefined)
      assert.equal(erasedTop.modules[0].cfg.surfaceFinishes.top, undefined)
      assert.equal(erasedTop.modules[0].cfg.surfaceFinishes.n, 'wall.stainless')
      assert.equal(Object.keys(erasedTop.modules[0].cfg.surfaceFinishes).length, 5)
    }

    // 2. PaintTool click, pick, erase, and volume on round, blocks, and none tunnels
    for (const lining of ['round', 'blocks', 'none']) {
      const station = placeTunnel({ ...empty, modules: [track] }, track.id, 4, [5, 5, 0], undefined, lining)
      const tunnel = station.modules.at(-1)
      useStore.setState({ station, tool: 'paint', paintMode: 'single', paintFinish: 'wall.enamel' })
      let nextNormal = [0, 0, 1]
      const boxPreviewCalls = []
      const tool = new PaintTool({
        scene: () => ({
          clearFaceGhost() { boxPreviewCalls.push(null) },
          setBoxFaceGhost(bounds, face, colour) { boxPreviewCalls.push({ bounds, face, colour }) },
          setModulePreview() {},
          setCursor() {},
          setFaceGhost() {},
        }),
        pickModuleSurface: () => ({ moduleId: tunnel.id, normal: nextNormal }),
        pickModule: () => tunnel.id,
        solids: () => new Set(),
        thins: () => new Map(),
      })
      const move = () => tool.onMove({
        clientX: 0, clientY: 0, button: 0, shiftKey: false, pointerType: 'mouse',
        hit: null, preventDefault() {},
      })
      const click = (button = 0) => tool.onDown({
        clientX: 0, clientY: 0, button, shiftKey: false, pointerType: 'mouse',
        hit: null, preventDefault() {},
      })

      // Hover highlights the exact exterior face about to change, and all 6 faces in volume mode
      nextNormal = faceNormals.n
      useStore.setState({ paintMode: 'single', paintFinish: 'wall.enamel' })
      move()
      assert.equal(boxPreviewCalls.at(-1)?.face, 'n', `${lining} hover highlights north face`)
      useStore.setState({ paintMode: 'volume', paintFinish: 'wall.enamel' })
      tool.refreshHover()
      assert.equal(boxPreviewCalls.at(-1)?.face, null, `${lining} volume hover highlights all 6 faces`)
      useStore.setState({ paintMode: 'pick' })
      tool.refreshHover()
      assert.equal(boxPreviewCalls.at(-1), null, `${lining} pick mode clears face highlight`)

      // Paint top and north with different materials
      nextNormal = faceNormals.top
      useStore.setState({ paintMode: 'single', paintFinish: 'wall.enamel' })
      click(0)
      nextNormal = faceNormals.n
      useStore.setState({ paintMode: 'single', paintFinish: 'wall.ceramic' })
      click(0)
      const afterTwo = useStore.getState().station.modules.find((m) => m.id === tunnel.id)
      assert.equal(afterTwo.cfg.surfaceFinishes.top, 'wall.enamel', `${lining} top face`)
      assert.equal(afterTwo.cfg.surfaceFinishes.n, 'wall.ceramic', `${lining} north face`)

      // Eyedropper picks the exact face finish
      nextNormal = faceNormals.n
      useStore.setState({ paintMode: 'pick', paintFinish: 'floor.concrete' })
      click(0)
      assert.equal(useStore.getState().paintFinish, 'wall.ceramic', `${lining} pick north`)

      // Right-click erases only the clicked face
      nextNormal = faceNormals.top
      useStore.setState({ paintMode: 'single' })
      click(2)
      const afterErase = useStore.getState().station.modules.find((m) => m.id === tunnel.id)
      assert.equal(afterErase.cfg.surfaceFinishes.top, undefined, `${lining} erase top`)
      assert.equal(afterErase.cfg.surfaceFinishes.n, 'wall.ceramic', `${lining} north preserved`)

      // Blocks tunnel shell wall cells also take independent per-face materials
      if (lining === 'blocks') {
        const shellCell = useStore.getState().station.cells.find((c) => c.tags?.some((t) => t.startsWith('tunnel-shell:')))
        assert.ok(shellCell, 'blocks tunnel creates exterior shell cells')
        const paintedN = paintFaces(useStore.getState().station, [[shellCell.x, shellCell.y, shellCell.z]], 'n', 'wall.enamel')
        const paintedS = paintFaces(paintedN, [[shellCell.x, shellCell.y, shellCell.z]], 's', 'wall.ceramic')
        const updatedCell = paintedS.cells.find((c) => c.x === shellCell.x && c.y === shellCell.y && c.z === shellCell.z)
        assert.equal(updatedCell.finish.n, 'wall.enamel')
        assert.equal(updatedCell.finish.s, 'wall.ceramic')
      }
    }

    // 3. No-lining & blocks track-bed per-face rendering via paintTrackSurface
    const bare = makeTunnel(track, 1, 8, 'bare', undefined, 'none')
    let bareState = { ...empty, modules: [bare] }
    bareState = paintTrackSurface(bareState, bare.id, 's', 'wall.enamel')
    bareState = paintTrackSurface(bareState, bare.id, 'bottom', 'floor.marble')
    const builtBare = buildModule(bareState.modules[0], { mats, data: { cells: [], modules: bareState.modules, lines: [] }, finish: finishFor })
    const bed = builtBare.getObjectByName('track-bed')
    assert.ok(bed && Array.isArray(bed.material))
    assert.equal(bed.material[3], finishFor('wall.enamel'))
    assert.equal(bed.material[5], finishFor('floor.marble'))
    disposeObject(builtBare)
  } finally {
    for (const m of finishMats.values()) m.dispose()
    disposeModelMaterials(mats)
    globalThis.document = old
  }
})

test('hide ceiling and hide roof hide the top half of round tunnels while keeping the lower cradle visible', () => {
  const old = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => stubCanvas().g }) }
  const mats = createModelMaterials()
  const round = makeTunnel(track, 1, 8, 'round', undefined, 'round')
  const built = buildModule(round, { mats, data: { cells: [], modules: [round], lines: [] }, finish: () => undefined })
  built.userData.levelZ = round.z
  built.userData.levelZs = [round.z]
  try {
    const ctx = new SceneContextData()
    ctx.activeZ = round.z
    const level = new LevelSystem(ctx)
    const casingBottom = built.getObjectByName('tunnel-casing')
    const casingTop = built.getObjectByName('tunnel-casing-top')
    const liningBottom = built.getObjectByName('tunnel-concrete-lining')
    const liningTop = built.getObjectByName('tunnel-concrete-lining-top')
    const walkway = built.getObjectByName('tunnel-service-walkway')
    const lamp = built.getObjectByName('tunnel-light-diffuser')
    const cable = built.getObjectByName('tunnel-cable')
    assert.ok(casingBottom && casingTop && liningBottom && liningTop && walkway && lamp && cable)

    // Default: both halves visible
    level.applyGroupLevel(built, 'module')
    assert.equal(casingBottom.visible, true)
    assert.equal(casingTop.visible, true)
    assert.equal(liningBottom.visible, true)
    assert.equal(liningTop.visible, true)
    assert.equal(walkway.visible, true)
    assert.equal(lamp.visible, true)
    assert.equal(cable.visible, true)

    // 隐藏天花板 (autoCeiling): hides top half + upper fixtures, keeps lower half + cables/walkway
    ctx.autoCeiling = true
    level.applyGroupLevel(built, 'module')
    assert.equal(casingBottom.visible, true)
    assert.equal(liningBottom.visible, true)
    assert.equal(walkway.visible, true)
    assert.equal(cable.visible, true)
    assert.equal(casingTop.visible, false)
    assert.equal(liningTop.visible, false)
    assert.equal(lamp.visible, false)

    // 隐藏屋顶 (hideRoof) alone: also hides top half + upper fixtures
    ctx.autoCeiling = false
    ctx.hideRoof = true
    level.applyGroupLevel(built, 'module')
    assert.equal(casingBottom.visible, true)
    assert.equal(liningBottom.visible, true)
    assert.equal(casingTop.visible, false)
    assert.equal(liningTop.visible, false)
    assert.equal(lamp.visible, false)

    // Turning both off restores top half
    ctx.hideRoof = false
    level.applyGroupLevel(built, 'module')
    assert.equal(casingTop.visible, true)
    assert.equal(liningTop.visible, true)
    assert.equal(lamp.visible, true)
  } finally {
    disposeObject(built)
    disposeModelMaterials(mats)
    globalThis.document = old
  }
})
