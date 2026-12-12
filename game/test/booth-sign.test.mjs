import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { WALL_SIGN_STAND_OFF, boothHoldsSign, snapSignToBooth, boothSupportsSign } from '../src/sim/boothSigns.ts'
import { aimBracketSign, equipmentReason, equipmentRefusalNotice, moduleEnvelope, moveCandidate, autofaceWallMount, placementColliders, wallMountMissing } from '../src/sim/placement.ts'
import { createModule, toState } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { buildModule } from '../src/render/models.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { boothSignAim, boothSignHit, boothSignHitOf } from '../src/app/tools/boothSignHit.ts'
import { signModuleWithPreview, useStore } from '../src/app/store.ts'
import { cameraRig } from './support/camera-rig.mjs'

const booth = (kind, w = 4, h = 3, z = 0) => ({ id: 'counter', type: 'booth', x: 7, y: -5, z, w, h, cfg: { kind } })
const wallSign = () => createModule('sign-wall', 0, 0, 0, 'sign', 0)
const points = (b) => [
  [b.x + b.w / 2, b.y], [b.x + b.w / 2, b.y + b.h],
  [b.x, b.y + b.h / 2], [b.x + b.w, b.y + b.h / 2],
]
function drawnBounds(sign) {
  const mats = new Proxy({}, { get: (t, key) => t[key] ??= new THREE.MeshStandardMaterial({ name: String(key) }) })
  const group = buildModule(sign, { mats, data: { name: 'test', cells: [], modules: [sign], lines: [] },
    trackCells: new Set(), finish: () => mats.steel, owned: [] })
  group.updateMatrixWorld(true)
  return { group, box: new THREE.Box3().setFromObject(group) }
}

test('side-mounted signs follow the pointer across wall courses and pillar faces', () => {
  const draft = createModule('sign-bracket', 0, 0, 0, 'bracket', 0)
  const walls = [2, 3].map(z => ({ x: 0, y: 0, z, fill: 'solid', tags: ['wall'] }))
  const sign = aimBracketSign(draft, [0, 0, 2], [0, 1, 2], [0.5, 1, 2.91])
  assert.equal(equipmentReason(walls, [], sign), '')
  assert.equal(equipmentReason(walls.slice(1), [], sign), 'wall')
  const { box } = drawnBounds(sign)
  assert.ok(Math.abs(box.min.y - 1) < 1e-6)
  assert.equal(sign.z, 1)
  assert.ok(Math.abs(box.getCenter(new THREE.Vector3()).z - 2.75) < 0.01)
  assert.deepEqual(aimBracketSign(draft, [0, 0, 2], [0, 1, 2], [0.1, 1, 2.01]), sign)
  assert.equal(aimBracketSign(draft, [0, 0, 3], [0, 1, 3], [0.5, 1, 3.01]).z, 2)

  const pillar = { id: 'post', type: 'pillar', x: 4, y: 6, z: 0, cfg: { size: 'thick', height: 5 } }
  const mounted = aimBracketSign(draft, [4, 6, 3], [5, 6, 3], [4.99, 6.5, 3.37], pillar)
  assert.equal(mounted.z, 2)
  assert.equal(mounted.rot, 3)
  for (const size of ['thick', 'slim']) {
    for (const [dx, dy, rotation] of [[1, 0, 3], [-1, 0, 1], [0, 1, 0], [0, -1, 2]]) {
      const host = { ...pillar, cfg: { ...pillar.cfg, size } }
      // An off-centre pick still uses the picked face, not its radial direction.
      const sign = aimBracketSign(draft, [4, 6, 3], [4 + dx, 6 + dy, 3], [4.6, 6.85, 3.01], host)
      assert.equal(sign.rot, rotation)
      const { box } = drawnBounds(sign)
      const nearFace = dx === 1 ? box.min.x - 4.5 : dx === -1 ? 4.5 - box.max.x
        : dy === 1 ? box.min.y - 6.5 : 6.5 - box.max.y
      assert.ok(Math.abs(nearFace - (size === 'thick' ? 0.488 : 0.15)) < 1e-6, JSON.stringify({ size, dx, dy, nearFace, offset: sign.cfg.bracketOffset }))
    }
  }
  assert.equal(mounted.cfg.pillarId, pillar.id)
  assert.equal(equipmentReason([], [pillar], mounted), '')
  assert.equal(equipmentReason([], [], mounted), 'wall')
  const loaded = parse(serialize(toState({ name: 'Test', cells: [], lines: [], modules: [pillar, mounted] })))
  assert.ok(loaded.ok)
  const restored = loaded.state.modules.find(m => m.id === mounted.id)
  assert.equal(restored.z, mounted.z)
  assert.deepEqual(restored.cfg.bracketOffset, mounted.cfg.bracketOffset)
  assert.equal(restored.cfg.pillarId, pillar.id)
  const earlier = { ...mounted, z: 3.37 - 2.65,
    cfg: { ...mounted.cfg, bracketOffset: { x: mounted.cfg.bracketOffset.x - 1, y: 0 } } }
  const repaired = toState({ name: 'Legacy bracket', cells: [], lines: [], modules: [pillar, earlier] }).modules[1]
  assert.equal(repaired.z, mounted.z)
  assert.deepEqual(repaired.cfg.bracketOffset, mounted.cfg.bracketOffset)
})

test('bracket plates sit flush with shaped blocks and fit within the solid face', () => {
  const draft = createModule('sign-bracket', 0, 0, 0, 'bracket', 0)
  const cases = [
    ['tri-plan:w', [0.1, 0, 2.7], [0, -1, 2], 2, [0.5, 0]],
    ['tri-plan:w', [0.5, 0.5, 2.7], [1, 0, 2], -0.5, [0.5, 0.5]],
    ['half-wall:e', [0.5, 0.5, 2.7], [-1, 0, 2], 1, [0.5, 0.5]],
    ['half-corner:e', [0.51, 0.5, 2.7], [0, -1, 2], 2, [0.75, 0.5]],
    ['tri-upper:n', [1, 0.76, 2.6], [1, 0, 2], -1, [1, 0.915]],
    ['tri-lower:n', [1, 0.4, 2.8], [1, 0, 2], -1, [1, 0.725]],
  ]
  for (const [tag, point, place, turn, contact] of cases) {
    const backing = { x: 0, y: 0, z: 2, fill: 'solid', tags: [tag] }
    const sign = aimBracketSign(draft, [0, 0, 2], place, point, undefined, backing)
    assert.ok(sign, tag)
    const face = sign.cfg.bracketFace
    const secondHit = {
      'tri-plan:w': place[1] === -1 ? [0.72, 0, 2.1] : [0.2, 0.8, 2.1],
      'tri-upper:n': [1, 0.88, 2.2],
      'tri-lower:n': [1, 0.86, 2.4],
      'half-wall:e': [0.5, 0.9, 2.1],
      'half-corner:e': [0.97, 0.5, 2.1],
    }[tag]
    if (secondHit) {
      const next = aimBracketSign(draft, [0, 0, 2], place, secondHit, undefined, backing)
      assert.deepEqual(next.cfg.bracketFace, face, tag + ' uses one fixed snap point')
    }
    assert.ok(Math.abs(Math.sin((face.turn - turn) * Math.PI / 4)) < 1e-8, tag)
    assert.ok(Math.abs(face.x - contact[0]) < 1e-8 && Math.abs(face.y - contact[1]) < 1e-8, tag)
    assert.equal(equipmentReason([backing], [], sign), '', tag)
    assert.equal(equipmentReason([], [], sign), 'wall', tag)
    const { group } = drawnBounds(sign)
    const base = group.localToWorld(new THREE.Vector3(0, -0.5, 0.75))
    assert.ok(Math.hypot(base.x - face.x, base.y - face.y, base.z - 2.75 - face.lift) < 1e-8, tag)
    const loaded = parse(serialize(toState({ name: 'Shaped wall', cells: [backing], lines: [], modules: [sign] })))
    assert.ok(loaded.ok)
    assert.deepEqual(loaded.state.modules[0].cfg.bracketFace, face, tag)
  }

  const wedge = { x: 0, y: 0, z: 2, fill: 'solid', tags: ['tri-upper:n'] }
  const slope = aimBracketSign(draft, [0, 0, 2], [0, 0, 3], [0.95, 0.65, 2.65], undefined, wedge)
  assert.equal(slope.cfg.bracketFace.x, 1, 'aiming at the slope picks its near upright end')
  assert.equal(equipmentReason([wedge], [], slope), '')
})

test('the pillar sign preview and click use the same pointer height', () => {
  const previous = useStore.getState()
  try {
    const pillar = { id: 'post', type: 'pillar', x: 4, y: 6, z: 0, cfg: { size: 'slim', height: 5 } }
    const station = toState({ name: 'test', cells: [], modules: [pillar], lines: [] })
    useStore.setState({ station, tool: 'module', moduleType: 'sign-bracket', currentBoards: undefined,
      signPreview: null, signEditorOpen: false, past: [], future: [] })
    let preview
    const scene = new Proxy({
      setModulePreview: (mod, blocked) => { if (!blocked) preview = mod },
    }, { get: (obj, key) => obj[key] ?? (() => {}) })
    const tool = new EquipmentTool({ scene: () => scene, hover: { current: null }, drag: { current: null } })
    const info = { clientX: 100, clientY: 200, button: 0, preventDefault: () => {},
      hit: { cell: [4, 6, 3], place: [5, 6, 3], solid: true, normal: [1, 0, 0],
        point: [4.65, 6.5, 3.37], moduleId: pillar.id } }
    tool.onMove(info)
    const hovered = preview
    assert.equal(hovered.cfg.pillarId, pillar.id)
    tool.onDown(info)
    tool.onUp(info)
    assert.deepEqual(useStore.getState().station.modules.find(m => m.type === 'sign'), hovered)
  } finally {
    useStore.setState(previous)
  }
})

test('wall signs centre on every booth face and align their top with the header', () => {
  for (const kind of ['info', 'ticket']) for (const [w, h] of [[3, 3], [4, 4], [5, 6]]) for (const z of [0, -4]) {
    const b = booth(kind, w, h, z)
    for (const point of points(b)) {
      const sign = snapSignToBooth([b], wallSign(), point, z + 2)
      assert.ok(boothSupportsSign(b, sign))
      assert.equal(equipmentReason([], [b], sign), '', 'the header backs the sign without a wall or ceiling slab')
      assert.ok([sign.x, sign.y, sign.z].every(Number.isInteger), 'saving keeps grid anchors')
      const { group, box } = drawnBounds(sign)
      assert.ok(Math.abs(box.max.z - (z + 1 + 2.4)) < 1e-6, 'top edge is flush with header top')
      assert.ok(Math.abs(box.min.z - (z + 1 + 2.0)) < 1e-6, 'board sits on header rather than at eye height')
      const centre = box.getCenter(new THREE.Vector3())
      assert.ok(Math.abs((sign.rot % 2 ? centre.y : centre.x)
        - (sign.rot % 2 ? b.y + b.h / 2 : b.x + b.w / 2)) < 1e-6, 'even and odd booths both centre the board')
      const e = moduleEnvelope(sign)
      for (const axis of ['x', 'y', 'z']) {
        const normal = axis === (sign.rot % 2 ? 'x' : 'y')
        const tolerance = normal ? WALL_SIGN_STAND_OFF + 1e-6 : 1e-6
        assert.ok(Math.abs(box.min[axis] - e[`${axis}0`]) < tolerance, `${axis}: sheet is inside collision bounds`)
        assert.ok(Math.abs(box.max[axis] - e[`${axis}1`]) < tolerance, `${axis}: sheet is inside collision bounds`)
        if (normal) {
          assert.ok(box.max[axis] - box.min[axis] < 1e-6, 'the rendered sign is a sheet without a back block')
          assert.ok(Math.abs(e[`${axis}1`] - e[`${axis}0`] - 0.003) < 1e-6, 'only 3 mm of stand-off is reserved')
        }
      }
      assert.equal(group.children.length, 1, 'only the printed sign sheet attaches to the header')
      assert.equal(equipmentReason([], [b, { ...sign, id: 'duplicate' }], sign), 'occupied', 'a second sign cannot occupy the same header')
    }
  }
})

test('booth attachment persists through saves and fails if its backing disappears', () => {
  const b = booth('ticket')
  const sign = snapSignToBooth([b], wallSign(), points(b)[0], b.z)
  const state = toState({ name: 'test', cells: [], modules: [b, sign], lines: [] })
  const loaded = parse(serialize(state))
  assert.ok(loaded.ok)
  assert.equal(loaded.droppedModules, 0)
  const restored = loaded.state.modules.find((m) => m.id === sign.id)
  assert.deepEqual(restored.cfg, sign.cfg)
  assert.equal(equipmentReason([], [b], restored), '')
  assert.equal(equipmentReason([], [], restored), 'wall')
  assert.notEqual(moduleGhostKey(sign), moduleGhostKey({ ...sign, cfg: { ...sign.cfg, boothId: undefined } }), 'ghost refreshes when the mount height changes')
})

test('moving a wall sign onto a booth snaps it; moving back to a normal wall clears the attachment', () => {
  const b = booth('info')
  const sign = wallSign()
  const snapped = moveCandidate([], [b], sign, { x: 8, y: -5, z: 0 }, 0, points(b)[0])
  assert.equal(snapped.reason, '')
  assert.ok(boothSupportsSign(b, snapped.module))
  const wall = [{ x: 20, y: 19, z: 2, fill: 'solid' }]
  const free = moveCandidate(wall, [b], snapped.module, { x: 20, y: 20, z: 0 }, 0, [20.5, 20])
  assert.equal(free.reason, '')
  assert.equal(free.module.cfg.boothId, undefined)
  assert.equal(free.module.cfg.boothOffset, undefined)
  assert.ok(Math.abs(moduleEnvelope(free.module).z1 - 2.85) < 1e-6, 'normal walls keep eye-height signs')
})

test('booth snap leaves other mounts and other storeys alone', () => {
  const b = booth('ticket')
  const sign = wallSign()
  assert.equal(snapSignToBooth([b], sign, points(b)[0], 4).cfg.boothId, undefined)
  const hung = createModule('sign-ceiling', 0, 0, 0, 'hung')
  assert.deepEqual(snapSignToBooth([b], hung, points(b)[0], 0), hung)
})

test('ordinary sticking signs reserve only their 3 mm printed sheet at every rotation', () => {
  for (let rot = 0; rot < 4; rot++) {
    const sign = { ...wallSign(), rot }
    const box = moduleEnvelope(sign)
    const depth = rot % 2 ? box.x1 - box.x0 : box.y1 - box.y0
    assert.ok(Math.abs(depth - 0.003) < 1e-9, `rotation ${rot} reserves a sheet, not a 25 cm back box`)
  }
})

test('booth face ties use the documented stable rotation order, and non-booth hits fall back', () => {
  const b = booth('ticket', 4, 4)
  const tied = snapSignToBooth([b], wallSign(), [b.x, b.y], b.z + 2)
  assert.equal(tied.rot, 2, 'a corner tie chooses the first north/south face')
  const fallback = { cell: [9, 8, 0], place: [9, 8, 0], solid: true, normal: [0, 0, 1], point: [9, 8, 1] }
  const scene = { pickModuleHit: () => ({ moduleId: 'not-a-booth', point: [2, 3, 4] }) }
  assert.equal(boothSignHit(scene, [{ ...b, id: 'other' }], 0, 0, fallback), fallback)
})

test('the header refuses boards wider than its face, shifted anchors and wrong mounts', () => {
  const b = booth('ticket', 2, 2, 0)
  const wide = {
    ...wallSign(),
    cfg: {
      ...wallSign().cfg,
      front: Array.from({ length: 9 }, (_, i) => ({ id: `a${i}`, kind: 'arrow', arrow: 'right', x: 0, y: 0.35, scale: 1, side: 'both' })),
    },
  }
  const snapped = snapSignToBooth([b], wide, [b.x + b.w / 2, b.y], b.z)
  assert.equal(snapped.cfg.boothId, b.id, 'snapping centres first and measures later')
  assert.equal(boothSupportsSign(b, snapped), false, 'a 3.48 m board overhangs a 2 m header')
  // A board the header cannot hold is a **width** refusal, not a missing wall: the
  // header is behind it, and telling the player to find a wall sends them nowhere.
  assert.equal(equipmentReason([], [b], snapped), 'booth-width')
  assert.notEqual(equipmentRefusalNotice('booth-width'), equipmentRefusalNotice('wall'))
  assert.match(equipmentRefusalNotice('booth-width'), /顶梁/, 'the notice names what is too small')
  // The anchor checks are separate from the width one: everything else still reads
  // as "not bolted to this header".
  const good = snapSignToBooth([booth('ticket')], wallSign(), points(booth('ticket'))[0], 0)
  const shifted = { ...good, x: good.x + 1 }
  assert.equal(boothHoldsSign(booth('ticket'), shifted), false, 'a board off its anchor hangs on nothing')
  assert.equal(boothSupportsSign(booth('ticket'), shifted), false)
  const badOffset = { ...good, cfg: { ...good.cfg, boothOffset: { x: 99, y: 0 } } }
  assert.equal(boothSupportsSign(booth('ticket'), badOffset), false, 'a forged offset is not the header')
  const ceiling = { ...good, cfg: { ...good.cfg, mount: 'ceiling' } }
  assert.equal(boothSupportsSign(booth('ticket'), ceiling), false, 'a hung board is never booth-backed')
  assert.equal(boothSupportsSign({ ...booth('ticket'), type: 'wall' }, good), false, 'only a booth backs a booth sign')
  assert.equal(snapSignToBooth([{ ...b, type: 'wall' }], wallSign(), [b.x + b.w / 2, b.y], b.z).cfg.boothId, undefined)
})

test('the booth the pointer picked holds the board even when the surface point falls past it', () => {
  // A grazing hit (or a board on the header) can leave the ray's surface point
  // outside the footprint; the point test alone then fails and the release says
  // "no wall behind it". The pointer's own module pick names the booth instead.
  const b = booth('ticket')
  const sign = wallSign()
  const past = [b.x + b.w + 5, b.y + 1]
  assert.equal(snapSignToBooth([b], sign, past, b.z).cfg.boothId, undefined, 'the surface point alone misses the booth')
  const snapped = snapSignToBooth([b], sign, past, b.z, b.id)
  assert.equal(snapped.cfg.boothId, b.id)
  assert.ok(boothSupportsSign(b, snapped))
  assert.equal(equipmentReason([], [b], snapped), '', 'a board on a picked booth is accepted')
})

test('an attached sign never turns itself and never collides with its own booth', () => {
  const b = booth('info')
  const sign = snapSignToBooth([b], wallSign(), points(b)[0], b.z)
  assert.ok(boothSupportsSign(b, sign))
  const turned = autofaceWallMount([], sign, [sign.x + 5, sign.y], [b])
  assert.equal(turned.rot, sign.rot, 'backed signs skip the wall-facing search')
  // The board is bolted to the **booth**, a named piece of the document, so the wall
  // search is not re-aimed onto a camera's wall either — nor is the aimed
  // 地面出入口's turn (`equipment-placement-input`).
  assert.equal(autofaceWallMount([], sign, [sign.x + 5, sign.y], [b], [-1, 0]).rot, sign.rot, 'and the camera cannot re-aim it')
  assert.equal(wallMountMissing([], sign, [b]), false)
  assert.deepEqual(placementColliders([sign], b), [], 'the booth shares its header with its own sign')
  assert.deepEqual(placementColliders([b], sign), [], 'either order exempts the pair')
})

test('pointing at the visible booth uses its frame instead of the floor behind it for preview and click', () => {
  const previous = useStore.getState()
  try {
    const b = booth('ticket')
    const state = toState({ name: 'test', cells: [], modules: [b], lines: [] })
    useStore.setState({ station: state, tool: 'module', moduleType: 'sign-wall', currentBoards: undefined,
      signPreview: null, signEditorOpen: false, past: [], future: [] })
    let preview
    let blocked
    const scene = new Proxy({
      pickModuleHit: () => ({ moduleId: b.id, point: [9, -5, 3.25] }),
      setModulePreview: (mod, invalid) => { preview = mod; blocked = invalid },
    }, { get: (obj, key) => obj[key] ?? (() => {}) })
    const ctx = { scene: () => scene, hover: { current: null }, drag: { current: null }, facing: () => undefined }
    const tool = new EquipmentTool(ctx)
    const info = { clientX: 100, clientY: 200, button: 0, preventDefault: () => {},
      hit: { cell: [20, 20, 0], place: [20, 20, 0], solid: true, normal: [0, 0, 1], point: [20.5, 20.5, 1] } }
    tool.onMove(info)
    assert.equal(blocked, false)
    assert.ok(boothSupportsSign(b, preview), 'preview follows the visible booth, not the far floor cell')
    const hovered = preview
    tool.onDown(info)
    tool.onUp(info)
    const placed = useStore.getState().station.modules.find((m) => m.type === 'sign')
    assert.ok(placed)
    assert.deepEqual({ ...placed, id: hovered.id }, hovered, 'click places exactly the snapped preview')
    const boards = { front: placed.cfg.front, back: [] }
    const edited = signModuleWithPreview(placed, { moduleId: placed.id, boards })
    assert.ok(boothSupportsSign(b, edited), 'live sign editing keeps the header attachment')
    useStore.getState().setSignBoards(placed.id, boards)
    const confirmed = useStore.getState().station.modules.find((m) => m.id === placed.id)
    assert.ok(boothSupportsSign(b, confirmed), 'confirming the editor keeps the attachment')
  } finally {
    useStore.setState(previous)
  }
})

test('aiming at the board already on a booth names that booth, never a missing wall behind it', () => {
  const previous = useStore.getState()
  try {
    const b = booth('ticket')
    const first = snapSignToBooth([b], wallSign(), points(b)[0], b.z)
    const state = toState({ name: 'test', cells: [], modules: [b, first], lines: [] })
    useStore.setState({ station: state, tool: 'module', moduleType: 'sign-wall', currentBoards: undefined,
      signPreview: null, signEditorOpen: false, past: [], future: [] })
    // The ray lands on the board on the header, not on the booth behind it.
    const pick = { moduleId: first.id, point: [first.x + 0.5, first.y - 0.5, b.z + 3.2] }
    const aim = boothSignAim({ pickModuleHit: () => pick }, state.modules, 0, 0)
    assert.equal(aim?.booth.id, b.id, 'a board bolted to a booth means the booth it is bolted to')
    assert.equal(boothSignHitOf(aim).cell[2], b.z, 'and it hands back the booth floor cell')
    let preview
    let blocked
    const scene = new Proxy({
      pickModuleHit: () => pick,
      setModulePreview: (mod, invalid) => { preview = mod; blocked = invalid },
    }, { get: (obj, key) => obj[key] ?? (() => {}) })
    const ctx = { scene: () => scene, hover: { current: null }, drag: { current: null }, facing: () => undefined }
    const tool = new EquipmentTool(ctx)
    // A floor far from the booth: the ray's own surface point does not name it.
    const info = { clientX: 100, clientY: 200, button: 0, preventDefault: () => {},
      hit: { cell: [20, 20, 0], place: [20, 20, 1], solid: true, normal: [0, 0, 1], point: [20.5, 20.5, 1] } }
    tool.onMove(info)
    assert.equal(blocked, true, 'the face the board is on is already taken')
    assert.equal(preview.cfg.boothId, b.id, 'the ghost is bolted to the same booth, not floating over a far floor')
    tool.onDown(info)
    tool.onUp(info)
    assert.match(useStore.getState().notice, /指示牌/, 'the refusal names the board in the way, not a wall')
  } finally {
    useStore.setState(previous)
  }
})

test('the real camera ray returns the module id and visible world surface, but not through a block', () => {
  const { cam } = cameraRig()
  const moduleMeshes = new THREE.Group()
  const boothMesh = new THREE.Group(); boothMesh.userData.moduleId = 'counter'
  boothMesh.add(new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 2), new THREE.MeshBasicMaterial()))
  moduleMeshes.add(boothMesh)
  cam.modules = { moduleMeshes }
  cam.camera.position.set(0, -5, 1); cam.camera.lookAt(0, 0, 1); cam.camera.updateMatrixWorld(true)
  const hit = cam.pickModuleHit(640, 410)
  assert.equal(hit?.moduleId, 'counter')
  assert.ok(Math.abs(hit.point[1] + 0.1) < 1e-6, 'the actual front face is returned for booth snapping')
  const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 0.1, 4), new THREE.MeshBasicMaterial())
  wall.position.y = -1; wall.updateMatrixWorld(true); cam.setPickables([wall])
  assert.equal(cam.pickModuleHit(640, 410), null, 'nearer station geometry occludes a module ray')
  cam.dispose(); wall.geometry.dispose(); wall.material.dispose()
})
