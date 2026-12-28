import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { World } from '../src/sim/world.ts'
import { TRAIN_APPROACH_S, TRAIN_BERTH_HOLD, TRAIN_DOOR_TRAVEL, TRAIN_DWELL } from '../src/sim/constants.ts'
import { nextPlatformDoorFlow, nextPlatformDoorSide, platformAlightSide, platformBoardSide, platformDoorFlowOf, platformDoorSideOpen, platformDoorSidesForFlow, platformSideAllowed } from '../src/sim/track.ts'
import { defaultLine, placeTrack, setPlatformDoorSides } from '../src/build/rail.ts'
import { serialize, parse } from '../src/persistence/save.ts'
import { toState } from '../src/build/model.ts'
import { buildTrackDirectionOverlay } from '../src/render/models/pieces/TrackModel.ts'
import { buildModule } from '../src/render/models.ts'

/**
 * Build a Spanish-solution (dual-sided) platform station:
 * - Track bed at y = 0..2, x = 0..124, z = 0 (6-car Type B).
 * - Right platform floor at y = -4..-1, x = 0..124, z = 0.
 * - Left platform floor at y = 3..6, x = 0..124, z = 0.
 * - Cross-bridge walkways at both ends (x = -3..-1 and x = 125..127) connecting left & right platforms.
 * - Exits on both sides so either platform is equally reachable.
 */
function dualPlatformStation({
  alightPerTrain = 48,
  inRate = 2400,
  alightSide,
  boardSide,
  includeLeftFloor = true,
  includeRightFloor = true,
  z = -5,
} = {}) {
  const cells = []
  // Track bed base slab (dug by placeTrack) + flanking platforms + connecting walkways.
  for (let x = -4; x <= 128; x++) {
    for (let y = -4; y <= 6; y++) {
      const isTrackBand = x >= 0 && x < 125 && y >= 0 && y <= 2
      const isRightSide = x >= 0 && x < 125 && y >= -4 && y <= -1
      const isLeftSide = x >= 0 && x < 125 && y >= 3 && y <= 6
      const isEndBridge = x < 0 || x >= 125
      if (isTrackBand || isEndBridge || (isRightSide && includeRightFloor) || (isLeftSide && includeLeftFloor)) {
        cells.push({ x, y, z, fill: 'solid', finish: { top: 'floor.granite' }, zone: 'platform' })
      }
    }
  }
  const line = { ...defaultLine('1', 'up', 'third-rail'), cars: 2, alightPerTrain }
  // 2-car Type B is 43 m long (track w = 43). Keep compact for fast deterministic ticks.
  const compactCells = cells.filter((c) => c.x >= -4 && c.x <= 48)
  let state = toState({
    name: 'Spanish Test',
    seed: 11,
    cells: compactCells,
    modules: [
      { id: 'exit-r', type: 'exit', x: -2, y: -2, z, rot: 0, cfg: { name: 'A口', style: 'virtual', inRate } },
      { id: 'exit-l', type: 'exit', x: -2, y: 4, z, rot: 0, cfg: { name: 'B口', style: 'virtual', inRate } },
    ],
    lines: [line],
  })
  state = placeTrack(state, {
    lineId: '1',
    dir: 'up',
    power: 'third-rail',
    rot: 0,
    x: 0,
    y: 0,
    z,
    w: 44,
    d: 3,
    alightSide,
    boardSide,
  })
  return {
    name: state.name,
    seed: state.seed,
    cells: state.cells,
    modules: state.modules,
    lines: state.lines,
  }
}

function advanceToState(world, targetState, maxTicks = 80) {
  for (let i = 0; i < maxTicks; i++) {
    world.tickOnce()
    if (world.trains[0]?.state === targetState) return world.trains[0]
  }
  return world.trains[0]
}

test('platformDoorSide helpers cycle and fall back cleanly on single-sided platforms', () => {
  assert.equal(nextPlatformDoorSide('both'), 'left')
  assert.equal(nextPlatformDoorSide('left'), 'right')
  assert.equal(nextPlatformDoorSide('right'), 'both')
  assert.equal(platformSideAllowed('left', 'left', true), true)
  assert.equal(platformSideAllowed('left', 'right', true), false)
  // When only one side is open, every setting allows the sole open side.
  assert.equal(platformSideAllowed('left', 'right', false), true)
  assert.equal(platformSideAllowed('right', 'left', false), true)
})

test('default dual-sided platform (omitted alightSide/boardSide) alights and boards from both sides for backwards compat', () => {
  const data = dualPlatformStation({ alightPerTrain: 48, inRate: 3600 })
  const track = data.modules.find((m) => m.type === 'track')
  assert.equal(track.cfg.alightSide, undefined)
  assert.equal(track.cfg.boardSide, undefined)
  assert.equal(platformAlightSide(track), 'both')
  assert.equal(platformBoardSide(track), 'both')

  const leftEdge = data.modules.find((m) => m.type === 'platform-edge' && m.cfg.side === 'left')
  const rightEdge = data.modules.find((m) => m.type === 'platform-edge' && m.cfg.side === 'right')
  assert.ok(leftEdge && rightEdge, 'dual platform derives both left and right edges')

  const w = new World(data, 101)
  const leftPlat = w.graph.platforms.find((p) => p.side === 'left')
  const rightPlat = w.graph.platforms.find((p) => p.side === 'right')
  const leftDoors = new Set(leftPlat.doors)
  const rightDoors = new Set(rightPlat.doors)

  // Both sides appear in boarding door targets.
  const boardDoors = w.boardDoorsByLine.get('1') ?? []
  assert.ok(boardDoors.some((d) => leftDoors.has(d)), 'left doors eligible for boarding by default')
  assert.ok(boardDoors.some((d) => rightDoors.has(d)), 'right doors eligible for boarding by default')

  const train = advanceToState(w, 'berth')
  assert.ok(train, 'train berthed')
  let seatedLeft = 0
  let seatedRight = 0
  for (let i = 0; i < train.doors.length; i++) {
    const count = train.cabins[i].length
    if (leftDoors.has(train.doors[i])) seatedLeft += count
    if (rightDoors.has(train.doors[i])) seatedRight += count
  }
  assert.ok(seatedLeft > 0 && seatedRight > 0, `expected alighters on both sides by default (left=${seatedLeft}, right=${seatedRight})`)
})

test('Spanish solution (alightSide=left, boardSide=right) restricts alighting to left and boarding to right', () => {
  const data = dualPlatformStation({ alightPerTrain: 48, inRate: 4800, alightSide: 'left', boardSide: 'right' })
  const w = new World(data, 202)
  const leftPlat = w.graph.platforms.find((p) => p.side === 'left')
  const rightPlat = w.graph.platforms.find((p) => p.side === 'right')
  const leftDoors = new Set(leftPlat.doors)
  const rightDoors = new Set(rightPlat.doors)

  // Boarding door pool contains ONLY right-side doors.
  const boardDoors = w.boardDoorsByLine.get('1') ?? []
  assert.ok(boardDoors.length > 0, 'right doors are available for boarding')
  assert.ok(boardDoors.every((d) => rightDoors.has(d)), 'every boarding door must be on the right side')

  // Berth the train and verify all seated alighters are exclusively on the left side.
  const train = advanceToState(w, 'berth')
  assert.ok(train, 'train berthed')
  let seatedLeft = 0
  let seatedRight = 0
  for (let i = 0; i < train.doors.length; i++) {
    const count = train.cabins[i].length
    if (leftDoors.has(train.doors[i])) seatedLeft += count
    if (rightDoors.has(train.doors[i])) seatedRight += count
  }
  assert.equal(seatedLeft, 48, 'all 48 alighters seated at left doors')
  assert.equal(seatedRight, 0, 'zero alighters seated at right doors')

  // While the doors are still opening, neither side alights nor opens for boarding.
  advanceToState(w, 'opening')
  while (w.trains[0]?.state === 'opening') {
    w.tickOnce()
    for (const d of leftPlat.doors) {
      assert.equal(w.graph.servers[d].rate, 0, 'left (alight-only) door stays shut during opening')
    }
    for (const d of rightPlat.doors) {
      assert.equal(w.graph.servers[d].rate, 0, 'right (board-only) door waits until doors are fully open')
    }
    assert.equal(w.totals.alighted, 0, 'no alighters leave while doors are still opening')
  }
  assert.equal(w.trains[0]?.state, 'dwell', 'train reached full dwell')
  // On the first full-dwell tick, right-side doors open immediately for boarding while left-side doors never open for boarding.
  w.tickOnce()
  for (const d of leftPlat.doors) {
    assert.equal(w.graph.servers[d].rate, 0, 'left (alight-only) door must not open for boarding')
  }
  for (const d of rightPlat.doors) {
    assert.ok(w.graph.servers[d].rate > 0, 'right (board-only) door opens immediately once doors are fully open')
  }

  // Run through the rest of dwell and check nobody ever targets a left door for boarding.
  const dwellSteps = TRAIN_DWELL
  for (let i = 0; i < dwellSteps; i++) {
    w.tickOnce()
    for (const d of leftPlat.doors) {
      assert.equal(w.graph.servers[d].rate, 0, 'left (alight-only) door stays closed to boarders throughout dwell')
    }
    for (const a of w.pool.live) {
      if (a.train < 0 && a.legs[a.legIdx]?.kind === 'line' && a.door >= 0) {
        assert.ok(rightDoors.has(a.door), `boarding passenger targeted disallowed door ${a.door}`)
      }
    }
  }
  assert.equal(w.totals.alighted, 48, 'all 48 alighters exited through the left doors')
})

test('reversed Spanish solution (alightSide=right, boardSide=left) mirrors sides cleanly', () => {
  const data = dualPlatformStation({ alightPerTrain: 32, inRate: 3600, alightSide: 'right', boardSide: 'left' })
  const w = new World(data, 303)
  const leftPlat = w.graph.platforms.find((p) => p.side === 'left')
  const rightPlat = w.graph.platforms.find((p) => p.side === 'right')
  const leftDoors = new Set(leftPlat.doors)
  const rightDoors = new Set(rightPlat.doors)

  const boardDoors = w.boardDoorsByLine.get('1') ?? []
  assert.ok(boardDoors.length > 0 && boardDoors.every((d) => leftDoors.has(d)))

  const train = advanceToState(w, 'berth')
  let seatedLeft = 0
  let seatedRight = 0
  for (let i = 0; i < train.doors.length; i++) {
    if (leftDoors.has(train.doors[i])) seatedLeft += train.cabins[i].length
    if (rightDoors.has(train.doors[i])) seatedRight += train.cabins[i].length
  }
  assert.equal(seatedLeft, 0)
  assert.equal(seatedRight, 32)
})

test('single-sided platform ignores alightSide/boardSide restriction and serves its sole open side', () => {
  // Only right floor exists, yet track asks for left-only alighting & boarding.
  const data = dualPlatformStation({
    alightPerTrain: 24,
    inRate: 2400,
    alightSide: 'left',
    boardSide: 'left',
    includeLeftFloor: false,
    includeRightFloor: true,
  })
  const w = new World(data, 404)
  assert.equal(w.graph.platforms.length, 1)
  assert.equal(w.graph.platforms[0].side, 'right')

  const boardDoors = w.boardDoorsByLine.get('1') ?? []
  assert.equal(boardDoors.length, w.graph.platforms[0].doors.length, 'sole right side remains boardable')

  const train = advanceToState(w, 'berth')
  const totalSeated = train.cabins.reduce((sum, q) => sum + q.length, 0)
  assert.equal(totalSeated, 24, 'sole right side still alights all passengers')
})

test('setPlatformDoorSides updates track cfg, omits both defaults, round-trips through save, and redirects live walkers', () => {
  const data = dualPlatformStation({ alightPerTrain: 20, inRate: 4800 })
  const track = data.modules.find((m) => m.type === 'track')
  const s0 = toState(data)
  const s1 = setPlatformDoorSides(s0, track.id, { alightSide: 'left', boardSide: 'right' })
  const t1 = s1.modules.find((m) => m.id === track.id)
  assert.equal(t1.cfg.alightSide, 'left')
  assert.equal(t1.cfg.boardSide, 'right')

  // Save/parse round-trip preserves non-default settings.
  const saved = serialize({ name: s1.name, seed: s1.seed, cells: s1.cells, modules: s1.modules, lines: s1.lines })
  const parsed = parse(saved)
  assert.ok(parsed.ok, 'save parses cleanly')
  const rtTrack = parsed.state.modules.find((m) => m.id === track.id)
  assert.equal(rtTrack.cfg.alightSide, 'left')
  assert.equal(rtTrack.cfg.boardSide, 'right')

  // Resetting to 'both' omits the cfg keys cleanly for compact backwards-compatible saves.
  const s2 = setPlatformDoorSides(s1, track.id, { alightSide: 'both', boardSide: 'both' })
  const t2 = s2.modules.find((m) => m.id === track.id)
  assert.equal('alightSide' in t2.cfg, false)
  assert.equal('boardSide' in t2.cfg, false)

  // Live edit redirects active boarding walkers away from a newly disallowed side.
  const w = new World(data, 505)
  for (let i = 0; i < TRAIN_APPROACH_S + TRAIN_BERTH_HOLD; i++) w.tickOnce()
  w.data = { ...w.data, modules: s1.modules }
  w.rebuild()
  const rightDoors = new Set(w.graph.platforms.find((p) => p.side === 'right').doors)
  for (let i = 0; i < 6; i++) w.tickOnce()
  for (const a of w.pool.live) {
    if (a.train < 0 && a.legs[a.legIdx]?.kind === 'line' && a.door >= 0) {
      assert.ok(rightDoors.has(a.door), 'after live switch to boardSide=right, no walker heads to a left door')
    }
  }
})

test('3D track direction overlay draws lateral alight/board arrows only on dual-sided platforms', () => {
  const matBoard = new THREE.MeshBasicMaterial()
  const matAlight = new THREE.MeshBasicMaterial()

  const dual = dualPlatformStation({ alightSide: 'left', boardSide: 'right' })
  const dualTrack = dual.modules.find((m) => m.type === 'track')
  const overlay = buildTrackDirectionOverlay(dualTrack, dual.modules, matBoard, matAlight, dual.lines)
  assert.ok(overlay, 'dual platform builds lateral flow arrow overlay')
  const names = []
  overlay.traverse((o) => { if (o.isMesh) names.push(o.name) })
  assert.ok(names.some((n) => n === 'platform-alight-arrow-left'), 'draws alight arrow on left')
  assert.ok(names.some((n) => n === 'platform-board-arrow-right'), 'draws board arrow on right')
  assert.ok(!names.some((n) => n === 'platform-alight-arrow-right'), 'omits alight arrow on right')
  assert.ok(!names.some((n) => n === 'platform-board-arrow-left'), 'omits board arrow on left')

  const hoverOverlay = buildTrackDirectionOverlay(dualTrack, dual.modules, matBoard, matAlight, dual.lines, false)
  assert.ok(hoverOverlay, 'hover overlay still draws track direction arrows')
  const hoverNames = []
  hoverOverlay.traverse((o) => { if (o.isMesh) hoverNames.push(o.name) })
  assert.ok(hoverNames.includes('platform-direction-arrow'), 'hover overlay keeps track direction arrow')
  assert.ok(!hoverNames.some((n) => n.startsWith('platform-alight-arrow-') || n.startsWith('platform-board-arrow-')), 'hover overlay omits lateral flow arrows when unselected')

  const single = dualPlatformStation({ includeLeftFloor: false, includeRightFloor: true, alightSide: 'left', boardSide: 'right' })
  const singleTrack = single.modules.find((m) => m.type === 'track')
  const singleOverlay = buildTrackDirectionOverlay(singleTrack, single.modules, matBoard, matAlight, single.lines)
  assert.ok(singleOverlay, 'single-sided platform still draws track direction arrow')
  const singleNames = []
  singleOverlay.traverse((o) => { if (o.isMesh) singleNames.push(o.name) })
  assert.ok(singleNames.includes('platform-direction-arrow'), 'single-sided platform includes track direction arrow')
  assert.ok(!singleNames.some((n) => n.startsWith('platform-alight-arrow-') || n.startsWith('platform-board-arrow-')), 'single-sided platform omits lateral flow arrows')

  matBoard.dispose()
  matAlight.dispose()
})

test('merged 5-option flow cycles 两侧上下 -> 左上右下 -> 左下右上 -> 左下左上 -> 右下右上 and platform preview renders side flow arrows', () => {
  assert.equal(nextPlatformDoorFlow('both'), 'left-board')
  assert.equal(nextPlatformDoorFlow('left-board'), 'left-alight')
  assert.equal(nextPlatformDoorFlow('left-alight'), 'left-only')
  assert.equal(nextPlatformDoorFlow('left-only'), 'right-only')
  assert.equal(nextPlatformDoorFlow('right-only'), 'both')
  assert.deepEqual(platformDoorSidesForFlow('left-board'), { alightSide: 'right', boardSide: 'left' })
  assert.deepEqual(platformDoorSidesForFlow('left-alight'), { alightSide: 'left', boardSide: 'right' })
  assert.deepEqual(platformDoorSidesForFlow('left-only'), { alightSide: 'left', boardSide: 'left' })
  assert.deepEqual(platformDoorSidesForFlow('right-only'), { alightSide: 'right', boardSide: 'right' })
  assert.deepEqual(platformDoorSidesForFlow('both'), { alightSide: 'both', boardSide: 'both' })
  assert.equal(platformDoorFlowOf('right', 'left'), 'left-board')
  assert.equal(platformDoorFlowOf('left', 'right'), 'left-alight')
  assert.equal(platformDoorFlowOf('left', 'left'), 'left-only')
  assert.equal(platformDoorFlowOf('right', 'right'), 'right-only')
  assert.equal(platformDoorFlowOf('both', 'both'), 'both')

  assert.equal(platformDoorSideOpen('left', 'left', 'left', true), true)
  assert.equal(platformDoorSideOpen('left', 'left', 'right', true), false)
  assert.equal(platformDoorSideOpen('right', 'right', 'left', true), false)
  assert.equal(platformDoorSideOpen('right', 'right', 'right', true), true)
  assert.equal(platformDoorSideOpen('left', 'left', 'right', false), true, 'single-sided platform falls back to opening sole side')

  const dual = dualPlatformStation({ alightSide: 'right', boardSide: 'left' })
  const track = dual.modules.find((m) => m.type === 'track')
  const stubMat = new THREE.MeshBasicMaterial()
  const stubMats = new Proxy({}, { get: () => stubMat })
  const previewGroup = buildModule(track, { mats: stubMats, finish: () => stubMat, preview: true, data: dual })
  const previewNames = []
  previewGroup.traverse((o) => { if (o.isMesh) previewNames.push(o.name) })
  assert.ok(previewNames.includes('platform-preview-board-arrow-left'), 'preview shows board arrow on left for 左上右下')
  assert.ok(previewNames.includes('platform-preview-alight-arrow-right'), 'preview shows alight arrow on right for 左上右下')
  assert.ok(!previewNames.includes('platform-preview-alight-arrow-left'), 'preview omits alight arrow on left')
  assert.ok(!previewNames.includes('platform-preview-board-arrow-right'), 'preview omits board arrow on right')

  const leftOnlyDual = dualPlatformStation({ alightSide: 'left', boardSide: 'left' })
  const leftOnlyTrack = leftOnlyDual.modules.find((m) => m.type === 'track')
  const leftOnlyPreview = buildModule(leftOnlyTrack, { mats: stubMats, finish: () => stubMat, preview: true, data: leftOnlyDual })
  const leftOnlyNames = []
  leftOnlyPreview.traverse((o) => { if (o.isMesh) leftOnlyNames.push(o.name) })
  assert.ok(leftOnlyNames.includes('platform-preview-alight-arrow-left'), 'preview shows alight arrow on left for 左下左上')
  assert.ok(leftOnlyNames.includes('platform-preview-board-arrow-left'), 'preview shows board arrow on left for 左下左上')
  assert.ok(!leftOnlyNames.includes('platform-preview-alight-arrow-right'), 'preview omits alight arrow on right for 左下左上')
  assert.ok(!leftOnlyNames.includes('platform-preview-board-arrow-right'), 'preview omits board arrow on right for 左下左上')

  const rightOnlyDual = dualPlatformStation({ alightSide: 'right', boardSide: 'right' })
  const rightOnlyTrack = rightOnlyDual.modules.find((m) => m.type === 'track')
  const rightOnlyOverlay = buildTrackDirectionOverlay(rightOnlyTrack, rightOnlyDual.modules, stubMat, stubMat, rightOnlyDual.lines)
  const rightOnlyNames = []
  rightOnlyOverlay.traverse((o) => { if (o.isMesh) rightOnlyNames.push(o.name) })
  assert.ok(rightOnlyNames.includes('platform-alight-arrow-right'), 'overlay shows alight arrow on right for 右下右上')
  assert.ok(rightOnlyNames.includes('platform-board-arrow-right'), 'overlay shows board arrow on right for 右下右上')
  assert.ok(!rightOnlyNames.includes('platform-alight-arrow-left'), 'overlay omits alight arrow on left for 右下右上')
  assert.ok(!rightOnlyNames.includes('platform-board-arrow-left'), 'overlay omits board arrow on left for 右下右上')

  stubMat.dispose()
})

test('left-only (左下左上) and right-only (右下右上) only open train doors on the active side of a dual platform', () => {
  const leftOnly = dualPlatformStation({ alightSide: 'left', boardSide: 'left' })
  const leftWorld = new World(leftOnly, 101)
  let leftFlags = -1
  for (let i = 0; i < 600; i++) {
    leftWorld.tickOnce()
    const pose = leftWorld.trainRenderState()
    if (pose.length >= 10) {
      leftFlags = pose[9] | 0
      break
    }
  }
  assert.equal(leftFlags & 3, 1, '左下左上 opens only left train door bank (bit 0)')

  const rightOnly = dualPlatformStation({ alightSide: 'right', boardSide: 'right' })
  const rightWorld = new World(rightOnly, 101)
  let rightFlags = -1
  for (let i = 0; i < 600; i++) {
    rightWorld.tickOnce()
    const pose = rightWorld.trainRenderState()
    if (pose.length >= 10) {
      rightFlags = pose[9] | 0
      break
    }
  }
  assert.equal(rightFlags & 3, 2, '右下右上 opens only right train door bank (bit 1) on up track')

  // On a 下行 (down, dirSign = -1) track, the train's own right side is track-local +y (left edge, bit 0),
  // and the train's own left side is track-local -y (right edge, bit 1).
  const downRightOnly = dualPlatformStation({ alightSide: 'right', boardSide: 'right' })
  const downTrack = downRightOnly.modules.find((m) => m.type === 'track')
  downTrack.cfg.dir = 'down'
  const downWorld = new World(downRightOnly, 101)
  let downFlags = -1
  for (let i = 0; i < 600; i++) {
    downWorld.tickOnce()
    const pose = downWorld.trainRenderState()
    if (pose.length >= 10) {
      downFlags = pose[9] | 0
      break
    }
  }
  assert.equal(downFlags & 3, 1, '右下右上 on 下行 track opens train right = track-local +y (bit 0)')
  const stubMat = new THREE.MeshBasicMaterial()
  const downOverlay = buildTrackDirectionOverlay(downTrack, downRightOnly.modules, stubMat, stubMat, downRightOnly.lines)
  const downNames = []
  downOverlay.traverse((o) => { if (o.isMesh) downNames.push(o.name) })
  assert.ok(downNames.includes('platform-alight-arrow-left'), '右下右上 on 下行 track places alight arrow on track-local +y (train right)')
  assert.ok(downNames.includes('platform-board-arrow-left'), '右下右上 on 下行 track places board arrow on track-local +y (train right)')
  assert.ok(!downNames.includes('platform-alight-arrow-right'), '右下右上 on 下行 track omits arrow on track-local -y (train left)')
  stubMat.dispose()
})

test('platform placed on untouched 0 m virtual ground plane derives PSDs on both sides and skips dug holes', () => {
  const line = { ...defaultLine('1', 'up', 'third-rail'), cars: 2 }
  // Untouched 0 m ground plane has empty cells array (inverted virtual street).
  let state = toState({ name: 'Ground PSD', seed: 1, cells: [], modules: [], lines: [line] })
  state = placeTrack(state, { lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 44, d: 3 })
  const edges = state.modules.filter((m) => m.type === 'platform-edge')
  assert.equal(edges.length, 2, 'untouched 0 m ground plane derives both left and right PSDs')
  assert.ok(edges.some((e) => e.cfg.side === 'left'))
  assert.ok(edges.some((e) => e.cfg.side === 'right'))

  // A dug ground hole beside the left edge splits/excludes that cell from PSD derivation.
  let dugState = toState({
    name: 'Ground PSD Hole',
    seed: 1,
    cells: [{ x: 20, y: 3, z: 0, fill: 'void' }],
    modules: [],
    lines: [line],
  })
  dugState = placeTrack(dugState, { lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 44, d: 3 })
  const leftEdges = dugState.modules.filter((m) => m.type === 'platform-edge' && m.cfg.side === 'left')
  assert.equal(leftEdges.length, 2, 'dug ground hole at (20, 3, 0) splits the left PSD run into two')
})
