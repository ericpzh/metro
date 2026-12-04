import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule, toState } from '../src/build/model.ts'
import { defaultLine, makeTrack, trackBlockedCells } from '../src/build/rail.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { TrackModel } from '../src/render/models/pieces/TrackModel.ts'
import { useStore } from '../src/app/store.ts'
import { DeleteTool } from '../src/app/tools/DeleteTool.ts'
import { MoveController } from '../src/app/tools/MoveController.ts'
import { PickTool } from '../src/app/tools/PickTool.ts'
import { PlatformTool } from '../src/app/tools/PlatformTool.ts'
import { SelectTool } from '../src/app/tools/SelectTool.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'

const hit = { cell: [0, 0, 0], place: [0, 0, 1], solid: true, point: [0.5, 0.5] }

function fixture() {
  const module = createModule('tvm', 0, 0, 0, 'hover-target')
  useStore.setState({ station: { ...toState(emptyStation()), modules: [module] }, moveDraft: null, selected: null })
  const previews = []
  const scene = {
    setHoverHighlight() {},
    setModulePreview: (...args) => previews.push(args),
    setCollisionHighlight() {},
    setCursor() {},
    setGhost() {},
    setFencePreview() {},
  }
  const ref = (current = null) => ({ current })
  const ctx = {
    scene: () => scene,
    pickModule: () => module.id,
    pick: () => hit,
    facing: () => undefined,
    solids: () => new Set(),
    thins: () => new Map(),
    hover: ref(),
    drag: ref(),
    paint: ref(),
    zoneDrag: ref(),
    facilityDrag: ref(),
    showMeasure() {},
    clearMeasure() {},
  }
  const pointer = { clientX: 10, clientY: 10, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} }
  return { module, previews, ctx, pointer }
}

test('move, picker and select hover previews tint the target blue; bulldoze previews it red', () => {
  const before = useStore.getState()
  try {
    for (const Tool of [MoveController, PickTool, SelectTool]) {
      const f = fixture()
      new Tool(f.ctx).onMove(f.pointer)
      assert.deepEqual(f.previews.at(-1), [f.module, false, 0x168cff], `${Tool.name} uses the blue equipment preview`)
    }

    const f = fixture()
    useStore.setState({ tool: 'delete' })
    new DeleteTool(f.ctx).onMove(f.pointer)
    assert.deepEqual(f.previews.at(-1), [f.module, true], 'bulldoze keeps the red blocked-preview treatment')
  } finally {
    useStore.setState(before)
  }
})

test('select hover marks the cell that a click selects, not the adjacent placement cell', () => {
  const before = useStore.getState()
  try {
    const f = fixture()
    f.ctx.pickModule = () => null
    const cursors = []
    f.ctx.scene().setCursor = (...args) => cursors.push(args)
    const tool = new SelectTool(f.ctx)
    for (const target of [
      { cell: [2, 3, -1], place: [2, 3, 0], solid: true },
      { cell: [2, 3, -1], place: [3, 3, -1], solid: true },
      { cell: [2, 3, 0], place: [2, 3, 0], solid: false },
    ]) {
      tool.onMove({ ...f.pointer, hit: target })
      assert.deepEqual(cursors.at(-1), [target.cell, true])
    }
  } finally {
    useStore.setState(before)
  }
})

test('pick hover highlights the hit wall/block itself instead of a flat tile on the adjacent cell', () => {
  const before = useStore.getState()
  try {
    const f = fixture()
    f.ctx.pickModule = () => null
    const cursors = []
    const ghosts = []
    f.ctx.scene().setCursor = (...args) => cursors.push(args)
    f.ctx.scene().setGhost = (...args) => ghosts.push(args)
    const tool = new PickTool(f.ctx)

    // Vertical wall hit: highlights wall block [2, 3, 1] itself in blue and suppresses flat cursor ring.
    tool.onMove({ ...f.pointer, hit: { cell: [2, 3, 1], place: [2, 2, 1], solid: true } })
    assert.deepEqual(ghosts.at(-1), [[[2, 3, 1]], 'remove', 0x168cff])
    assert.deepEqual(cursors.at(-1), [null])

    // Horizontal work-plane hit: clears block ghost and shows flat grid cursor on the work plane.
    tool.onMove({ ...f.pointer, hit: { cell: [4, 5, 0], place: [4, 5, 0], solid: false } })
    assert.deepEqual(ghosts.at(-1), [[], 'remove'])
    assert.deepEqual(cursors.at(-1), [[4, 5, 0], true])
  } finally {
    useStore.setState(before)
  }
})

test('equipment settings refresh cannot restore a stair-block preview after switching to 方块', () => {
  const before = useStore.getState()
  try {
    useStore.setState({ station: toState(emptyStation()), tool: 'block', moduleType: 'stair-block' })
    const previews = []
    const scene = { setModulePreview: (...args) => previews.push(args), setGhost() {}, setCollisionHighlight() {}, setCursor() {} }
    const ctx = {
      scene: () => scene,
      hover: { current: { cell: [0, 0, 0], place: [0, 0, 1], solid: true } },
      drag: { current: null },
    }
    new EquipmentTool(ctx).refreshHover()
    assert.deepEqual(previews, [], 'shared placement-setting changes must not redraw an inactive equipment ghost')
  } finally {
    useStore.setState(before)
  }
})

test('surface platform preview anchors to the [z, z+1] cut volume with floor-top guides, derived PSD strips, and partial blocked-cell feedback', () => {
  const mat = new THREE.MeshStandardMaterial()
  const mats = { white: mat, black: mat, steel: mat, darkSteel: mat, glow: mat, wood: mat, trainDark: mat, psu: mat, trackRailWeb: mat }
  const line = { ...defaultLine('1', 'up', 'catenary'), cars: 1 }
  // Raised z = 1 slab spanning x in [0..25], y in [0..7], with a wall along y = 0 at z = 2.
  const cells = []
  for (let x = 0; x <= 25; x++) {
    for (let y = 0; y <= 7; y++) cells.push({ x, y, z: 1, fill: 'solid' })
    cells.push({ x, y: 0, z: 2, fill: 'solid' })
  }
  const station = { ...toState(emptyStation()), cells, lines: [line] }

  // 1. Valid placement adjacent to the y = 0 wall: bed covers y in [1..3], z = 1.
  //    Surface preview must stay at/above z = 1 (never buried in [0, 1]), show derived edge on y = 4 only.
  for (const catenaryStyle of ['canopy', 'gantry']) {
    const mod = makeTrack({ id: 'preview', lineId: '1', dir: 'up', power: 'catenary', rot: 0, x: 2, y: 1, z: 1, w: 20, d: 3, catenaryStyle })
    const group = new TrackModel({ mats, finish: () => mat, data: station, preview: true }).build(mod)
    group.updateMatrixWorld(true)
    const bounds = new THREE.Box3().setFromObject(group)
    assert.ok(bounds.min.z >= 1 - 0.01, `${catenaryStyle} platform preview must not dip below the [z, z+1] cut slab (got ${bounds.min.z})`)
    assert.ok(group.getObjectByName('platform-cut-volume'), 'draws [z, z+1] cut volume')
    assert.ok(group.getObjectByName('platform-perimeter'), 'draws z+1 perimeter outline')
    assert.ok(group.getObjectByName('platform-rail-guide'), 'draws z+1 rail guide strips')
    assert.ok(group.getObjectByName('platform-direction-arrow'), 'draws z+1 direction arrows')
    const edges = []
    group.traverse((o) => { if (o.name === 'platform-derived-edge') edges.push(o) })
    assert.equal(edges.length, 1, 'wall blocks y = 0 so only the open y = 4 side derives a PSD edge indicator')
    assert.equal(group.getObjectByName('track-bed'), undefined, 'platform preview omits buried [z-1, z] track bed')

    // Committed build (preview: false) still renders the real recessed bed below z = 1.
    const committed = new TrackModel({ mats, finish: () => mat, data: station, preview: false }).build(mod)
    committed.updateMatrixWorld(true)
    assert.ok(new THREE.Box3().setFromObject(committed).min.z < 0.05, 'committed track retains recessed bed in [z-1, z]')
  }

  // 2. Partially overhanging platform: trackBlockedCells isolates only the missing-floor cells,
  //    and PlatformTool highlights just those cells via scene.setGhost.
  const overhanging = makeTrack({ id: 'preview', lineId: '1', dir: 'up', power: 'catenary', rot: 0, x: 10, y: 1, z: 1, w: 20, d: 3 })
  const missing = trackBlockedCells(station, overhanging)
  // Slab ends at x = 25, track spans x in [10..29] -> 4 columns x 3 rows = 12 overhanging cells.
  assert.equal(missing.length, 12, 'only the 12 overhanging bed cells are flagged as blocked')
  assert.ok(missing.every(([x, , z]) => x >= 26 && x <= 29 && z === 1))

  const before = useStore.getState()
  try {
    useStore.setState({ station, tool: 'rail', railLineId: '1', railDir: 'up', railRot: 0, railCatenaryStyle: 'canopy' })
    const ghosts = []
    const previews = []
    const scene = {
      setCursor() {},
      setModulePreview: (...args) => previews.push(args),
      setGhost: (...args) => ghosts.push(args),
      setCollisionHighlight() {},
    }
    const tool = new PlatformTool({ scene: () => scene, hover: { current: null } })
    // Hover x = 19 -> origin x = 19 - 11 = 8 -> spans [8..30] (15 overhanging cells for w = 23).
    tool.onMove({ hit: { cell: [19, 2, 1], place: [19, 2, 2], solid: true } })
    assert.equal(previews.at(-1)[1], true, 'partially overhanging platform is marked blocked')
    assert.equal(ghosts.at(-1)[0].length, 15, 'PlatformTool highlights only the 15 overhanging cells')
    // Shift inside the slab: x = 12 -> origin x = 1 -> spans [1..23] (valid).
    tool.onMove({ hit: { cell: [12, 2, 1], place: [12, 2, 2], solid: true } })
    assert.equal(previews.at(-1)[1], false, 'fully supported platform is valid')
    assert.deepEqual(ghosts.at(-1)[0], [], 'valid platform clears red blocked-cell highlights')
  } finally {
    useStore.setState(before)
  }
})
