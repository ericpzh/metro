import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { cameraRig } from './support/camera-rig.mjs'
import { moduleAim } from '../src/app/tools/moduleAim.ts'
import { moduleTarget } from '../src/app/tools/moduleTarget.ts'
import { SelectTool } from '../src/app/tools/SelectTool.ts'
import { PickTool } from '../src/app/tools/PickTool.ts'
import { DeleteTool } from '../src/app/tools/DeleteTool.ts'
import { useStore } from '../src/app/store.ts'
import { createModule, toState } from '../src/build/model.ts'
import { equipmentReason, moveCandidate } from '../src/sim/placement.ts'

test('all tool queries share one scene intersection per pointer dispatch and refresh next dispatch', () => {
  const { cam } = cameraRig()
  const modules = new THREE.Group()
  const group = new THREE.Group()
  group.userData = { moduleId: 'deck', moduleType: 'track' }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 0.5), new THREE.MeshBasicMaterial())
  mesh.position.set(0.5, 0.5, 3.25)
  group.add(mesh); modules.add(group); modules.updateMatrixWorld(true)
  cam.modules = { moduleMeshes: modules }
  cam.camera.position.set(0.5, 0.5, 1); cam.camera.lookAt(0.5, 0.5, 4); cam.camera.updateMatrixWorld(true)
  let rays = 0
  const intersect = cam.raycaster.intersectObjects.bind(cam.raycaster)
  cam.raycaster.intersectObjects = (...args) => { rays++; return intersect(...args) }
  try {
    cam.withPointerPick(() => {
      assert.ok(cam.pickHorizontalPlane(640, 410, 3, 2))
      assert.equal(rays, 0, 'a plane-only tool does not traverse scene geometry')
    })
    cam.withPointerPick(() => {
      const hit = cam.pick(640, 410, 0)
      assert.deepEqual(hit.cell, [0, 0, 3]); assert.deepEqual(hit.place, [0, 0, 2])
      assert.equal(cam.pickModule(640, 410), 'deck')
      assert.equal(cam.pickModuleHit(640, 410).moduleId, 'deck')
      assert.deepEqual(cam.pickModuleSurfaceHit(640, 410).normal, [0, 0, -1])
      assert.equal(cam.pickModuleInBounds(640, 410, new Set(['deck'])), 'deck')
      assert.ok(cam.pickRoofModuleNear(640, 410, new Set(['deck'])))
      assert.ok(cam.pickHorizontalPlane(640, 410, 3, 2))
      cam.withPointerPick(() => assert.equal(cam.pickModule(640, 410), 'deck'))
      assert.equal(rays, 1, 'floor, module, normal, bounds, roof and plane queries reuse one raycast')
      assert.equal(cam.raycaster.layers.mask, 1)
    })
    group.visible = false
    cam.withPointerPick(() => {
      assert.equal(cam.pickModule(640, 410), null)
      assert.equal(cam.pickModuleHit(640, 410), null)
    })
    assert.equal(rays, 2, 'a miss is cached too, and the next event sees visibility changes')
    assert.throws(() => cam.withPointerPick(() => { cam.pickModule(640, 410); throw Error('cancel') }), /cancel/)
    cam.pickModule(640, 410)
    assert.equal(rays, 4, 'exceptions release event state; standalone queries never reuse stale results')
  } finally { cam.dispose(); mesh.geometry.dispose(); mesh.material.dispose() }
})

test('a lift surface shared by block and module roots is intersected once', () => {
  const { cam } = cameraRig(), root = new THREE.Group(), modules = new THREE.Group()
  root.userData = { moduleId: 'lift', moduleType: 'lift' }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
  root.add(mesh); modules.add(root); modules.updateMatrixWorld(true)
  cam.modules = { moduleMeshes: modules }; cam.setPickables([mesh])
  cam.camera.position.set(0, -5, 0); cam.camera.lookAt(0, 0, 0); cam.camera.updateMatrixWorld(true)
  let visits = 0
  const raycast = mesh.raycast.bind(mesh)
  mesh.raycast = (...args) => { visits++; raycast(...args) }
  try {
    cam.withPointerPick(() => {
      assert.ok(cam.pick(640, 410, 0)?.solid)
      assert.equal(cam.pickModule(640, 410), 'lift')
    })
    assert.equal(visits, 1)
  } finally { cam.dispose(); mesh.geometry.dispose(); mesh.material.dispose() }
})

test('fresh and moved ceiling props share aim and the same support verdict below a platform', () => {
  const platform = { id: 'platform', type: 'track', x: 0, y: 0, z: 4, rot: 0, w: 4, d: 3, cfg: { line: '1', power: 'third-rail' } }
  const station = { cells: [], modules: [platform], storeyHeight: 5, levelBase: 0 }
  const hit = { cell: [1, 1, 3], place: [1, 1, 2], solid: true }
  for (const type of ['sign-ceiling', 'tv', 'clock', 'cctv', 'light-circular', 'vent', 'monitor']) {
    const source = createModule(type, 8, 8, 0, type)
    assert.ok(source)
    const freshAt = moduleAim(station, type, hit)
    const movedAt = moduleAim(station, source, hit)
    assert.deepEqual(freshAt, [1, 1, 2]); assert.deepEqual(movedAt, freshAt)
    const fresh = createModule(type, ...freshAt, 'fresh')
    assert.equal(equipmentReason(station.cells, station.modules, fresh, true), '', type)
    const moved = moveCandidate(station.cells, station.modules, source, { x: movedAt[0], y: movedAt[1], z: movedAt[2] }, 0)
    assert.equal(moved.reason, '', type)
    assert.equal(equipmentReason([], [], fresh, true), 'ceiling', `${type} still needs real support`)
  }
})

test('non-finite raycast hits cannot corrupt picking order for nearby modules', () => {
  const { cam } = cameraRig()
  const modules = new THREE.Group()
  const kiosk = new THREE.Group()
  kiosk.userData = { moduleId: 'tvm-recharge', moduleType: 'tvm' }
  const kioskMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 2), new THREE.MeshBasicMaterial())
  kioskMesh.position.set(0, 0, 0)
  kiosk.add(kioskMesh)

  const far = new THREE.Group()
  far.userData = { moduleId: 'far-pillar', moduleType: 'pillar' }
  const farMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial())
  farMesh.position.set(0, 6, 0)
  far.add(farMesh)

  const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 4), new THREE.MeshBasicMaterial())
  wall.position.set(0, 2, 0)
  wall.updateMatrixWorld(true)

  const broken = new THREE.Group()
  broken.userData = { moduleId: 'broken-mod', moduleType: 'calligraphy' }
  const brokenMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
  brokenMesh.raycast = (_raycaster, intersects) => {
    intersects.push({ distance: Number.NaN, point: new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN), object: brokenMesh })
  }
  broken.add(brokenMesh)

  modules.add(far, broken, kiosk)
  modules.updateMatrixWorld(true)
  cam.modules = { moduleMeshes: modules }
  cam.setPickables([wall])
  cam.camera.position.set(0, -4, 0)
  cam.camera.lookAt(0, 0, 0)
  cam.camera.updateMatrixWorld(true)
  try {
    assert.equal(cam.pickModule(640, 410), 'tvm-recharge')
    const hit = cam.pick(640, 410, 0, true)
    assert.equal(hit?.moduleId, 'tvm-recharge')
  } finally {
    cam.dispose()
    for (const m of [kioskMesh, farMesh, wall, brokenMesh]) {
      m.geometry.dispose()
      m.material.dispose()
    }
  }
})

test('looking up at a ceiling in photo mode selects and picks the underside block/material instead of occluded ground-floor grass or track', () => {
  const previous = useStore.getState()
  const { cam } = cameraRig()
  const slabMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
  slabMesh.position.set(68.5, -115.5, 0.5)
  slabMesh.updateMatrixWorld(true)

  const lawnGroup = new THREE.Group()
  lawnGroup.userData = { moduleId: 'lawn-top', moduleType: 'lawn' }
  const lawnMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.1), new THREE.MeshBasicMaterial())
  lawnMesh.position.set(68.5, -115.5, 1.05)
  lawnGroup.add(lawnMesh)
  const modules = new THREE.Group()
  modules.add(lawnGroup)
  modules.updateMatrixWorld(true)

  cam.modules = { moduleMeshes: modules }
  cam.setPickables([slabMesh])

  const lawn = { id: 'lawn-top', type: 'lawn', x: 68, y: -116, z: 0, rot: 0, cfg: {} }
  const track = { id: 'track-top', type: 'track', x: 68, y: -116, z: 0, rot: 0, w: 4, d: 3, cfg: { line: '1', dir: 'up' } }
  const cell = { x: 68, y: -116, z: 0, fill: 'solid', finish: { bottom: 'ceil.baffle', top: 'floor.concrete' } }
  const floorBelow = { x: 68, y: -116, z: -5, fill: 'solid' }
  const data = { name: 'tianhe-ceiling', seed: 1, cells: [floorBelow, cell], modules: [lawn], lines: [], storeyHeight: 5 }

  try {
    // Camera at B1 (-5m concourse, z = -2.5) looking straight up at the z = 0 ceiling slab.
    cam.camera.position.set(68.5, -115.5, -2.5)
    cam.camera.lookAt(68.5, -115.5, 0)
    cam.camera.updateMatrixWorld(true)

    const { hit, picked } = cam.withPointerPick(() => ({
      hit: cam.pick(640, 410, -5),
      picked: cam.pickModule(640, 410),
    }))
    assert.ok(hit && hit.solid)
    assert.deepEqual(hit.cell, [68, -116, 0])
    assert.deepEqual(hit.normal, [0, 0, -1])
    assert.equal(picked, null, 'ceiling slab occludes the ground-floor lawn mesh')
    assert.equal(moduleTarget([lawn], null, hit.cell, undefined, 0, 5, hit.normal), undefined, 'underside hit never falls back to top-standing lawn')
    assert.equal(moduleTarget([lawn], null, hit.cell, undefined, 0, 5, [0, -1, 0]), undefined, 'side-face hit never falls back to top-standing lawn')
    assert.equal(moduleTarget([lawn], null, hit.cell, undefined, 0, 5, [0, 0, 1]), lawn, 'top-face hit retains coordinate fallback')

    useStore.setState({
      station: toState(data),
      tool: 'select',
      paintFinish: 'floor.concrete',
      selected: null,
      pickDraft: null,
      notice: null,
    })

    const drag = { current: null }
    const scene = {
      pickModuleHit: (x, y) => cam.pickModuleHit(x, y),
      isModuleVisible: () => true, // Photo mode: every storey is visible.
      pickPerson: () => null,
      setGhost() {},
      setHoverHighlight() {},
      setModulePreview() {},
      setFencePreview() {},
      setCollisionHighlight() {},
      setCursor() {},
    }
    const context = {
      scene: () => scene,
      drag,
      facing: () => undefined,
      pickModule: (x, y) => cam.pickModule(x, y),
      thins: () => new Map(),
      solids: () => new Set(useStore.getState().station.cells.filter(c => c.fill === 'solid').map(c => `${c.x},${c.y},${c.z}`)),
      showMeasure() {},
      clearMeasure() {},
    }
    const leftEvent = { clientX: 640, clientY: 410, button: 0, buttons: 1, shiftKey: false, hit, preventDefault() {} }
    const rightEvent = { clientX: 640, clientY: 410, button: 2, buttons: 2, shiftKey: false, hit, preventDefault() {} }

    cam.withPointerPick(() => new SelectTool(context).onDown(leftEvent))
    assert.deepEqual(useStore.getState().selected, { kind: 'cell', key: '68,-116,0', label: '(68, -116, 0)' }, 'SelectTool selects the ceiling block, not the occluded lawn')

    cam.withPointerPick(() => new PickTool(context).onDown(leftEvent))
    assert.equal(useStore.getState().tool, 'paint', 'PickTool switches to paint with the ceiling underside finish')
    assert.equal(useStore.getState().paintFinish, 'ceil.baffle', 'PickTool lifts the underside ceiling finish instead of the occluded lawn')
    assert.equal(useStore.getState().selected?.kind, 'cell')

    cam.withPointerPick(() => new SelectTool(context).onDown(rightEvent))
    assert.ok(useStore.getState().station.modules.some(m => m.id === 'lawn-top'), 'right-click bulldoze on the ceiling underside never deletes ground-floor grass')

    cam.withPointerPick(() => new DeleteTool(context).onDown(leftEvent))
    assert.equal(drag.current?.deleteTile, undefined, 'DeleteTool targets the ceiling block instead of starting a tile delete on occluded grass')
    assert.equal(drag.current?.modules, undefined)

    // Same occlusion guard when a ground-floor track sits on top of the ceiling slab.
    useStore.setState({
      station: { ...toState(data), modules: [track] },
      tool: 'select',
      paintFinish: 'floor.concrete',
      selected: null,
      pickDraft: null,
    })
    cam.withPointerPick(() => new SelectTool(context).onDown(leftEvent))
    assert.equal(useStore.getState().selected?.kind, 'cell', 'SelectTool does not pick an occluded ground-floor track through the ceiling')
    cam.withPointerPick(() => new PickTool(context).onDown(leftEvent))
    assert.equal(useStore.getState().paintFinish, 'ceil.baffle', 'PickTool lifts the ceiling finish rather than an occluded ground-floor track')
  } finally {
    useStore.setState(previous)
    cam.dispose()
    slabMesh.geometry.dispose()
    slabMesh.material.dispose()
    lawnMesh.geometry.dispose()
    lawnMesh.material.dispose()
  }
})
