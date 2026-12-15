import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule, toState } from '../src/build/model.ts'
import { CEILING_MOUNT_CLEARANCE } from '../src/render/models/PieceBuilder.ts'
import { LightModel } from '../src/render/models/pieces/LightModel.ts'
import { equipmentReason, moduleEnvelope, placementBlocked, movedModule } from '../src/sim/placement.ts'
import { pillarOffset } from '../src/sim/structures.ts'
import { lightOffset } from '../src/sim/lights.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { useStore } from '../src/app/store.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { sameSweepFamily } from '../src/app/sweep.ts'

const mat = new THREE.MeshStandardMaterial()
const ctx = { mats: { steel: mat }, data: { cells: [], modules: [], lines: [] } }
const close = (a, b, why = '') => assert.ok(Math.abs(a - b) < 1e-6, `${a} should equal ${b} ${why}`)

test('the luminous face sits below the steel backing without coincident visible faces', () => {
  for (const variant of ['circular', 'rectangular']) for (const rot of [0, 1]) {
    const m = createModule(`light-${variant}`, 0, 0, 0, 'l', rot)
    const model = new LightModel(ctx).build(m)
    model.updateMatrixWorld(true)
    const housing = new THREE.Box3().setFromObject(model.children[0])
    const diffuser = new THREE.Box3().setFromObject(model.children[1])
    close(housing.max.z, 5 - CEILING_MOUNT_CLEARANCE)
    close(diffuser.max.z, housing.min.z)
    close(housing.min.z - diffuser.min.z, 0.01)
    assert.ok(diffuser.min.z < housing.min.z - 0.009, 'steel cannot compete with the emitting face in the depth buffer')
  }
})

test('each light touches its ceiling with no gap, with collision matching the drawn fixture', () => {
  for (const z of [-5, 0, 5, 1]) for (const variant of ['circular', 'rectangular']) {
    for (let position = 0; position < (variant === 'circular' ? 1 : 9); position++) for (let rot = 0; rot < (variant === 'circular' ? 1 : 2); rot++) {
      const m = createModule(`light-${variant}`, 2, 3, z, 'l', rot)
      m.cfg.position = position
      const bounds = new THREE.Box3().setFromObject(new LightModel(ctx).build(m))
      const envelope = moduleEnvelope(m)
      for (const axis of ['x', 'y', 'z']) {
        close(bounds.min[axis], envelope[`${axis}0`])
        close(bounds.max[axis], axis === 'z' ? envelope.z1 - CEILING_MOUNT_CLEARANCE : envelope[`${axis}1`])
      }
      assert.equal(envelope.z1, z + 5, 'unsupported legacy preview keeps its authored offset without rounding to the editing grid')
    }
  }
})

test('rectangular lights and slim pillars follow centre then top-left to bottom-right', () => {
  const order = [[0, 0], [-1, 1], [0, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [0, -1], [1, -1]]
  for (const type of ['pillar-slim', 'light-rectangular']) {
    useStore.setState({ moduleType: type, moduleRot: 0, lightPosition: 0 })
    for (let i = 0; i < 9; i++) {
      const m = createModule(type, 0, 0, 0, 'm', type === 'pillar-slim' ? i : 0)
      if (m.type === 'light') m.cfg.position = i
      const offset = type === 'pillar-slim' ? pillarOffset(m) : lightOffset(m)
      close(offset.x, order[i][0] * (type === 'pillar-slim' ? 0.35 : 0.1))
      close(offset.y, order[i][1] * (type === 'pillar-slim' ? 0.35 : 0.44))
      if (type === 'pillar-slim') useStore.getState().rotateModule()
      else useStore.getState().cycleLightPosition()
      assert.equal(type === 'pillar-slim' ? useStore.getState().moduleRot : useStore.getState().lightPosition, (i + 1) % 9)
    }
    if (type === 'pillar-slim') useStore.getState().setModuleRot(8)
    else useStore.getState().setLightPosition(8)
    assert.equal(type === 'pillar-slim' ? useStore.getState().moduleRot : useStore.getState().lightPosition, 8, 'picking preserves the last position')
  }
})

test('a light hangs from the real slab, and from the top block over its own cell', () => {
  // The 4 m **grid line** used to be the light's ceiling: on a 基准高度-1 station the slab is
  // at 9 and the grid line at 8, so every light floated a metre below its ceiling, and a
  // taller room's floated in mid-air. A light reads the **slab over it** now — and a light whose
  // own cell is the free one under a **top block** hangs from that block (`hungCeilingAim`).
  const cells = [{ x: 2, y: 3, z: 5, fill: 'solid' }, { x: 2, y: 3, z: 9, fill: 'solid' }]
  const ctx2 = { mats: { steel: mat }, data: { cells, modules: [], lines: [] } }
  const flush = createModule('light-circular', 2, 3, 5, 'l')
  close(new THREE.Box3().setFromObject(new LightModel(ctx2).build(flush)).max.z, 9 - CEILING_MOUNT_CLEARANCE, 'flush under the shifted station’s slab')
  // A taller room: with no slab at 9 the light reaches the one at 10, not the 4 m line at 8.
  const tall = { mats: { steel: mat }, data: { cells: [{ x: 2, y: 3, z: 5, fill: 'solid' }, { x: 2, y: 3, z: 10, fill: 'solid' }], modules: [], lines: [] } }
  close(new THREE.Box3().setFromObject(new LightModel(tall).build(flush)).max.z, 10 - CEILING_MOUNT_CLEARANCE, 'flush under a five-metre room’s slab')
  // The cell under the top block: the light hangs from that block, at its own cell's top.
  const under = createModule('light-circular', 2, 3, 8, 'l2')
  close(new THREE.Box3().setFromObject(new LightModel(ctx2).build(under)).max.z, 9 - CEILING_MOUNT_CLEARANCE, 'the cell under the top block hangs from it')
})

test('the tool hangs a piece in the free cell under the top block of the column', () => {
  // The aiming half (`EquipmentTool.ceilingPlacement` → `hungCeilingAim`): a hanging item takes the
  // cell directly under the **top block** of the column the pointer is on — `top block - 1` —
  // whether the pointer is on the floor, on a course above it or on the slab's own underside.
  const before = useStore.getState()
  try {
    const cells = [
      { x: 0, y: 1, z: 0, fill: 'solid' }, // the storey floor
      { x: 0, y: 1, z: 4, fill: 'solid' }, // and the slab over the room
    ]
    useStore.setState({
      station: toState({ name: 'lights', seed: 1, cells, modules: [], lines: [] }),
      tool: 'module',
      moduleType: 'light-circular',
      moduleRot: 0,
    })
    const tool = new EquipmentTool({ scene: () => null, hover: { current: null }, drag: { current: null } })
    const at = (mods) => [mods[0].x, mods[0].y, mods[0].z]
    const fromFloor = tool.ceilingPlacement([0, 1, 0], [0, 1, 1], 'l1')
    assert.equal(equipmentReason(cells, [], fromFloor[0]), '')
    assert.deepEqual(at(fromFloor), [0, 1, 3], 'the cell under the slab over the floor')
    const fromSlab = tool.ceilingPlacement([0, 1, 4], [0, 1, 3], 'l2')
    assert.equal(equipmentReason(cells, [], fromSlab[0]), '')
    assert.deepEqual(at(fromSlab), [0, 1, 3], 'and the same cell aimed at the slab’s own underside')
  } finally {
    useStore.setState(before)
  }
})

test('lights need a ceiling, share air above furniture, and refuse intersecting fixtures and pillars', () => {
  const light = createModule('light-circular', 0, 0, 0, 'l')
  const ceiling = [{ x: 0, y: 0, z: 4, fill: 'solid' }]
  assert.equal(equipmentReason([], [], light), 'ceiling')
  assert.equal(equipmentReason(ceiling, [], light), '')
  assert.equal(placementBlocked([createModule('bench', 0, 0, 0, 'b')], light), false)
  assert.equal(placementBlocked([createModule('pillar-slim', 0, 0, 0, 'p')], light), true)
  assert.equal(placementBlocked([light], { ...light, id: 'other' }), true)
  const edge = createModule('light-rectangular', 0, 0, 0, 'edge', 0)
  edge.cfg.position = 2
  assert.equal(placementBlocked([light], edge), false, 'separate fittings may occupy one ceiling tile')
})

test('variant and position survive save/load and refresh the ghost', () => {
  const a = createModule('light-circular', 0, 0, 0, 'a')
  const b = createModule('light-rectangular', 1, 0, 0, 'b', 1)
  b.cfg.position = 8
  const state = toState({ name: 'Lights', seed: 1, cells: [], modules: [a, b], lines: [] })
  assert.deepEqual(parse(serialize(state)).state.modules, [a, b])
  assert.notEqual(moduleGhostKey(a), moduleGhostKey({ ...a, cfg: b.cfg }))
  assert.notEqual(moduleGhostKey(b), moduleGhostKey({ ...b, rot: 0 }))
  assert.equal(sameSweepFamily(a, b), false)
  assert.equal(sameSweepFamily(b, { ...b, id: 'c', rot: 2 }), true)
})

test('moving a rectangular light toggles orientation and preserves its position', () => {
  const light = createModule('light-rectangular', 0, 0, 0, 'l', 1)
  light.cfg.position = 8
  useStore.setState({ station: toState({ name: 'Lights', seed: 1, cells: [], modules: [light], lines: [] }), moveDraft: null })
  useStore.getState().liftModule(light.id)
  assert.equal(useStore.getState().moveDraft.rot, 1)
  assert.equal(useStore.getState().moveDraft.module.cfg.position, 8)
  useStore.getState().rotateMove()
  assert.equal(useStore.getState().moveDraft.rot, 0)
  useStore.getState().rotateMove()
  assert.equal(useStore.getState().moveDraft.rot, 1)
  const at = { x: 1, y: 0, z: 0 }
  useStore.getState().aimMove(at, movedModule(light, at, 1), '')
  useStore.getState().cycleMoveLightPosition()
  const d = useStore.getState().moveDraft
  assert.equal(d.module.cfg.position, 0)
  useStore.getState().aimMove(at, movedModule(d.module, at, d.rot), '')
  assert.equal(useStore.getState().moveDraft.candidate.cfg.position, 0, 'same-cell aim refreshes after Tab')
  useStore.getState().cancelMove(false)
})


test('R switches 0/90 independently of the Tab position cycle', () => {
  useStore.setState({ moduleType: 'light-rectangular', moduleRot: 0, lightPosition: 8 })
  useStore.getState().rotateModule()
  assert.equal(useStore.getState().moduleRot, 1)
  assert.equal(useStore.getState().lightPosition, 8)
  useStore.getState().rotateModule()
  assert.equal(useStore.getState().moduleRot, 0)
  useStore.getState().cycleLightPosition()
  assert.equal(useStore.getState().lightPosition, 0)
  assert.equal(useStore.getState().moduleRot, 0)
})

test('wall fixtures require backing and aim separate night beams through their lenses', async () => {
  const { moduleAim } = await import('../src/app/tools/moduleAim.ts')
  const { RoomNightLights, clusterCeilingRoomLights } = await import('../src/render/scene/systems/RoomNightLights.ts')
  const { isWallMounted, isCeilingHung } = await import('../src/sim/placement.ts')
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera()
  const rig = new RoomNightLights(scene, 0, 0)
  for (const variant of ['wall', 'spot']) for (let rot = 0; rot < 4; rot++) {
    const mod = createModule('light-' + variant, 0, 0, 2, 'lamp', rot)
    assert.equal(isWallMounted(mod), true)
    assert.equal(isCeilingHung(mod), false)
    assert.equal(equipmentReason([], [], mod), 'wall')
    const [x, y] = [[0,-1],[1,0],[0,1],[-1,0]][rot]
    const cells = [{x, y, z: 3, fill: 'solid'}]
    for (const piece of [mod, 'light-' + variant])
      assert.deepEqual(moduleAim({cells, modules: []}, piece, {cell: [x,y,3], place: [0,0,3], solid: true}), [0,0,2])
    assert.equal(equipmentReason(cells, [], mod), '')
    const data = { cells, modules: [mod] }
    const station = toState({ name: 'Wall lights', seed: 1, lines: [], ...data })
    assert.deepEqual(parse(serialize(station)).state.modules, [mod])
    useStore.setState({ station, moveDraft: null })
    useStore.getState().liftModule(mod.id)
    useStore.getState().rotateMove()
    assert.equal(useStore.getState().moveDraft.rot, (rot + 3) % 4)
    assert.equal(clusterCeilingRoomLights(data).length, 0)
    const lens = new THREE.MeshStandardMaterial()
    const model = new LightModel({ ...ctx, mats: { steel: mat, darkSteel: mat, lightDiffuser: lens } }).build(mod)
    const bounds = new THREE.Box3().setFromObject(model)
    const envelope = moduleEnvelope(mod)
    if (variant === 'wall') {
      const size = bounds.getSize(new THREE.Vector3())
      close(rot % 2 ? size.y : size.x, .32)
      close(size.z, .205)
      close(x ? (x > 0 ? bounds.max.x : bounds.min.x) : (y > 0 ? bounds.max.y : bounds.min.y), x + y > 0 ? 1 : 0)
    }
    for (const axis of ['x','y','z']) {
      assert.ok(bounds.min[axis] >= envelope[axis+'0'] - 1e-6)
      assert.ok(bounds.max[axis] <= envelope[axis+'1'] + 1e-6, [variant, rot, axis, bounds.max[axis], envelope[axis+'1']].join(' '))
    }
    rig.update(data, 0, camera, true)
    const beam = scene.children.find(o => o.isSpotLight)
    assert.ok(beam.intensity > 0)
    close(THREE.MathUtils.radToDeg(beam.angle), variant === 'spot' ? 21 : 57)
    const dir = beam.target.position.clone().sub(beam.position).normalize()
    assert.ok(dir.z < 0 && dir.x*x + dir.y*y < 0)
    let face
    model.traverse(o => { if (o.material === lens) face = o })
    const delta = beam.position.clone().sub(face.getWorldPosition(new THREE.Vector3()))
    close(delta.normalize().dot(dir), 1)
    rig.update(data, 1, camera, true)
    assert.equal(scene.children.length, 0)
  }
  rig.dispose()
})
