import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { emptyStation } from '../src/data/reference-station.ts'
import {
  DEFAULT_FLOORS,
  defaultFloorZ,
  normalizeFloors,
  floorBand,
  floorBandOrGround,
  floorElevations,
  floorHeightAt,
  floorTopAt,
  floorLabelAt,
  groundDisplayBand,
  hasGroundFloor,
  moveFloorWithPush,
  nearestFloorLevel,
  nextFloorAbove,
  nextFloorBelow,
  shiftFloors,
} from '../src/sim/floors.ts'
import { packKey } from '../src/sim/types.ts'
import { isFullStoreyColumn } from '../src/sim/wallDef.ts'
import { cctvFloorCode, buildCctvCatalogFromInputs } from '../src/sim/monitors.ts'
import { toState, toData, addWalls, storeyWallRun } from '../src/build/model.ts'
import { plannedAutoWalls, syncAutoWalls } from '../src/build/model/Floors.ts'
import { clearCeilingZoneLabels, zoneMapFloors, zoneMapFloorsAt } from '../src/build/model/Zones.ts'
import { serialize, parse } from '../src/persistence/save.ts'
import { ceilingCells } from '../src/render/ceilingCells.ts'
import { explodedView } from '../src/render/explodedView.ts'
import { ChunkSystem } from '../src/render/scene/systems/ChunkSystem.ts'
import { LevelSystem } from '../src/render/scene/systems/LevelSystem.ts'
import { moduleLevels, SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { contactShadowVisible, crowdVisible, levelSide } from '../src/render/levelSlicing.ts'
import { useStore } from '../src/app/store.ts'

const CUSTOM_FLOORS = [
  { label: 'B1', z: -15 },
  { label: '1F', z: 1 },
  { label: '2F', z: 10 },
]

test('default and custom floor math compute dynamic storey bands, heights, labels and stepping', () => {
  // Original 15-floor ladder spaced 5m apart (B8 -40m .. B1 -5m, 1F 0m .. 7F +30m).
  assert.equal(DEFAULT_FLOORS.length, 15)
  assert.deepEqual(DEFAULT_FLOORS[0], { label: 'B8', z: -40 })
  assert.deepEqual(DEFAULT_FLOORS[7], { label: 'B1', z: -5 })
  assert.deepEqual(DEFAULT_FLOORS[8], { label: '1F', z: 0 })
  assert.deepEqual(DEFAULT_FLOORS[9], { label: '2F', z: 5 })
  assert.deepEqual(DEFAULT_FLOORS[14], { label: '7F', z: 30 })
  assert.equal(defaultFloorZ('B1'), -5)
  assert.equal(defaultFloorZ('1F'), 0)
  assert.equal(defaultFloorZ('2F'), 5)

  // Dragging 1F -> 1m, 2F -> 10m, B1 -> -15m squeezes collided neighbours down to 1m minimum height.
  let dragged = moveFloorWithPush(DEFAULT_FLOORS, 8, 1) // 1F: 0 -> 1
  dragged = moveFloorWithPush(dragged, 9, 10)           // 2F: 5 -> 10 (squeezes 3F -> 11, leaves 4F at 15)
  dragged = moveFloorWithPush(dragged, 7, -15)          // B1: -5 -> -15 (squeezes B2 -> -16, B3 -> -17, leaves B4 at -20)
  assert.equal(dragged.length, 15)
  assert.deepEqual(dragged[4], { label: 'B4', z: -20 })
  assert.deepEqual(dragged[5], { label: 'B3', z: -17 })
  assert.deepEqual(dragged[6], { label: 'B2', z: -16 })
  assert.deepEqual(dragged[7], { label: 'B1', z: -15 })
  assert.deepEqual(dragged[8], { label: '1F', z: 1 })
  assert.deepEqual(dragged[9], { label: '2F', z: 10 })
  assert.deepEqual(dragged[10], { label: '3F', z: 11 })
  assert.deepEqual(dragged[11], { label: '4F', z: 15 })
  assert.equal(floorHeightAt(-15, dragged), 16) // B1 (-15) up to 1F (1) = 16m
  assert.equal(floorHeightAt(1, dragged), 9)
  assert.equal(floorHeightAt(10, dragged), 1)
  // No standalone G level is injected into floorElevations: strictly the 15 defined floors.
  assert.equal(floorElevations(dragged).length, 15)
  assert.equal(floorElevations(dragged).includes(0), false)
  assert.equal(hasGroundFloor(dragged), false)
  assert.equal(groundDisplayBand(dragged), 1)

  // Underground floors cannot cross above -1m (0m ground is immutable); above-ground floors cannot drop below 0m.
  const b1Up = moveFloorWithPush(DEFAULT_FLOORS, 7, 10)
  assert.equal(b1Up[7].z, -1)
  const f1Down = moveFloorWithPush(dragged, 8, -10)
  assert.equal(f1Down[8].z, 0)

  // Squeezing all the way down packs B8..B2 at -40..-34 (1m apart) and stops B1 at -33m.
  const packedBottom = moveFloorWithPush(DEFAULT_FLOORS, 7, -99)
  assert.deepEqual(packedBottom.slice(0, 8).map(f => f.z), [-40, -39, -38, -37, -36, -35, -34, -33])

  // Squeezing all the way up packs 3F..7F at 26..30 (1m apart) and stops 2F at 25m.
  const packedTop = moveFloorWithPush(DEFAULT_FLOORS, 9, 99)
  assert.deepEqual(packedTop.slice(9).map(f => f.z), [25, 26, 27, 28, 29, 30])

  // Unsorted input with duplicates and whitespace normalizes cleanly.
  const norm = normalizeFloors([
    { label: ' 2F ', z: 10 },
    { label: 'B1', z: -15 },
    { label: '1F', z: 1 },
    { label: 'DUP', z: 1 },
  ])
  assert.deepEqual(norm, CUSTOM_FLOORS)

  // Band lookup and dynamic height: B1 (-15..0) = 16m, 1F (1..9) = 9m, 2F (10..14) = 5m fallback.
  assert.equal(floorBand(-15, CUSTOM_FLOORS), -15)
  assert.equal(floorBand(-1, CUSTOM_FLOORS), -15)
  assert.equal(floorBand(0, CUSTOM_FLOORS), -15)
  assert.equal(floorBand(1, CUSTOM_FLOORS), 1)
  assert.equal(floorBand(9, CUSTOM_FLOORS), 1)
  assert.equal(floorBand(10, CUSTOM_FLOORS), 10)
  assert.equal(floorBand(14, CUSTOM_FLOORS), 10)
  assert.equal(floorBand(15, CUSTOM_FLOORS), 10)
  assert.equal(floorBand(-16, CUSTOM_FLOORS), -15)
  // Ground-aware display band maps 0m to 1F (1m) when 1F != 0m, never to B1 (-15m).
  assert.equal(groundDisplayBand(CUSTOM_FLOORS), 1)
  assert.equal(floorBandOrGround(0, CUSTOM_FLOORS), 1)
  assert.equal(floorBandOrGround(-1, CUSTOM_FLOORS), -15)
  assert.equal(floorBandOrGround(1, CUSTOM_FLOORS), 1)

  assert.equal(floorHeightAt(-15, CUSTOM_FLOORS), 16)
  assert.equal(floorHeightAt(-4, CUSTOM_FLOORS), 16)
  assert.equal(floorHeightAt(1, CUSTOM_FLOORS), 9)
  assert.equal(floorHeightAt(5, CUSTOM_FLOORS), 9)
  assert.equal(floorHeightAt(10, CUSTOM_FLOORS), 5)

  assert.equal(floorTopAt(-15, CUSTOM_FLOORS), 1)
  assert.equal(floorTopAt(1, CUSTOM_FLOORS), 10)
  assert.equal(floorTopAt(10, CUSTOM_FLOORS), 15)

  assert.equal(floorLabelAt(-15, CUSTOM_FLOORS), 'B1')
  assert.equal(floorLabelAt(0, CUSTOM_FLOORS), 'B1')
  assert.equal(floorLabelAt(1, CUSTOM_FLOORS), '1F')
  assert.equal(floorLabelAt(10, CUSTOM_FLOORS), '2F')
  assert.deepEqual(floorElevations(CUSTOM_FLOORS), [-15, 1, 10])
  assert.equal(nearestFloorLevel(3, CUSTOM_FLOORS), 1)
  assert.equal(nearestFloorLevel(8, CUSTOM_FLOORS), 10)

  // Suggesting new floors above/below custom elevations.
  assert.deepEqual(nextFloorAbove(CUSTOM_FLOORS), { label: '3F', z: 15 })
  assert.deepEqual(nextFloorBelow(CUSTOM_FLOORS), { label: 'B2', z: -20 })
})

test('storey walls, auto-walls, hide-walls and ceilings adapt dynamically to custom floor heights', () => {
  // 1F slab at 1m -> wall starts at z=2 through z=9 (below 2F slab at 10m);
  // B1 slab at -15m -> wall starts at z=-14 through z=0 (below 1F slab at 1m);
  // 2F slab at 10m -> fallback 5m storey -> wall starts at z=11 through z=14.
  const run1F = storeyWallRun([[0, 0, 2]], 0, 5, CUSTOM_FLOORS)
  assert.deepEqual(run1F.map(([, , z]) => z), [2, 3, 4, 5, 6, 7, 8, 9])

  const runB1 = storeyWallRun([[0, 0, -14]], 0, 5, CUSTOM_FLOORS)
  assert.equal(runB1.length, 15)
  assert.equal(runB1[0][2], -14)
  assert.equal(runB1[runB1.length - 1][2], 0)

  const run2F = storeyWallRun([[0, 0, 11]], 0, 5, CUSTOM_FLOORS)
  assert.deepEqual(run2F.map(([, , z]) => z), [11, 12, 13, 14])

  // Auto-walls on a 1F (z=1) floor patch rise through z=2..10 (bandHeight 9 -> dz=1..9 above slab).
  const floorPatch = []
  const floorTuples = []
  for (let x = 0; x < 3; x++) {
    for (let y = 0; y < 3; y++) {
      floorPatch.push({ x, y, z: 1, fill: 'solid', zone: 'paid', tags: ['auto-floor'] })
      floorTuples.push([x, y, 1])
    }
  }
  const planned = plannedAutoWalls(new Set(), floorTuples, [], 5, CUSTOM_FLOORS, 0)
  const plannedZs = [...new Set(planned.map(([, , z]) => z))].sort((a, b) => a - b)
  assert.deepEqual(plannedZs, [2, 3, 4, 5, 6, 7, 8, 9, 10])

  const state = toState({ ...emptyStation(), floors: CUSTOM_FLOORS, cells: floorPatch })
  const synced = syncAutoWalls(state)
  const autoWallZs = synced.cells
    .filter(c => c.tags?.includes('auto-wall'))
    .map(c => c.z)
  assert.equal(Math.min(...autoWallZs), 2)
  assert.equal(Math.max(...autoWallZs), 10)

  // Full-storey wall column check (hide-walls) respects the 9m bandHeight.
  const wallSet = new Set([2, 3, 4, 5, 6, 7, 8, 9].map(z => packKey(0, 0, z)))
  assert.equal(isFullStoreyColumn(wallSet, 0, 0, 1, 9), true)
  wallSet.delete(packKey(0, 0, 9))
  assert.equal(isFullStoreyColumn(wallSet, 0, 0, 1, 9), false)

  // Ceiling classification clears zone labels on overhead opening-ceiling (z=9 in 1F 9m storey)
  // while preserving an opening-ceiling slab that sits on the 2F floor plane (z=10).
  const z9 = { x: 1, y: 1, z: 9, fill: 'solid', zone: 'paid', tags: ['opening-ceiling'] }
  const z10 = { x: 1, y: 1, z: 10, fill: 'solid', zone: 'paid', tags: ['opening-ceiling'] }
  const [c9, c10] = clearCeilingZoneLabels([z9, z10], 0, 5, CUSTOM_FLOORS)
  assert.equal(c9.zone, undefined)
  assert.equal(c10.zone, 'paid')

  const withCeil = toState({
    ...emptyStation(),
    floors: CUSTOM_FLOORS,
    cells: [
      ...floorPatch,
      { x: 1, y: 1, z: 9, fill: 'solid', tags: ['opening-ceiling'] },
      { x: 1, y: 1, z: 10, fill: 'solid', zone: 'unpaid' },
    ],
  })
  const ceilSet = ceilingCells(withCeil.cells, 0, 5, CUSTOM_FLOORS)
  assert.equal(ceilSet.has(packKey(1, 1, 9)), true)
  assert.equal(ceilSet.has(packKey(1, 1, 1)), false)
  assert.equal(ceilSet.has(packKey(1, 1, 10)), false)

  // Zone map floors group by custom bands.
  assert.equal(zoneMapFloorsAt(withCeil.cells, 1, [], 0, 5, CUSTOM_FLOORS).some(c => c.z === 1), true)
  assert.equal(zoneMapFloorsAt(withCeil.cells, 1, [], 0, 5, CUSTOM_FLOORS).some(c => c.z === 9), false)
  assert.equal(zoneMapFloorsAt(withCeil.cells, 10, [], 0, 5, CUSTOM_FLOORS).some(c => c.z === 10), true)
  assert.equal(zoneMapFloors(withCeil.cells, [], 0, 5, CUSTOM_FLOORS).some(c => c.z === 9), false)
})

test('ChunkSystem, LevelSystem, explodedView and CCTV catalog use custom floor heights', () => {
  const cells = []
  for (let x = 0; x <= 2; x++) {
    for (let y = 0; y <= 2; y++) {
      cells.push({ x, y, z: -15, fill: 'solid', zone: 'platform' })
      cells.push({ x, y, z: 1, fill: 'solid', zone: 'paid' })
      cells.push({ x, y, z: 10, fill: 'solid', zone: 'unpaid' })
    }
  }
  const station = toState({ ...emptyStation(), floors: CUSTOM_FLOORS, cells })
  const data = toData(station)

  // ChunkSystem + LevelSystem band cells into [-15, 1, 10] and highlight the active custom floor.
  const mats = { finish: () => new THREE.MeshBasicMaterial(), outline: () => new THREE.MeshBasicMaterial() }
  const ctx = new SceneContextData(new THREE.Scene(), mats)
  ctx.storeyHeight = 5
  const chunks = new ChunkSystem(ctx), level = new LevelSystem(ctx)
  level.chunks = chunks
  level.modules = { moduleMeshes: new THREE.Group(), syncBatches() {}, restoreMovingModule() {} }
  level.trains = { trainGroup: new THREE.Group() }

  // ChunkSystem + LevelSystem assign all z=0 cells (including virtual ground) to floorBand(0) (-15m),
  // treating default ground, painted ground, walls and authored blocks identically.
  chunks.prepareStation(data)
  chunks.meshStation()
  assert.deepEqual([...chunks.levelGroups.keys()].sort((a, b) => a - b), [-15, 1, 10])
  level.setLevel(-15, false)
  const groundMeshes = chunks.levelGroups.get(-15).children.filter(c => c.isMesh && c.userData.ground === true)
  assert.ok(groundMeshes.length > 0 && groundMeshes.every(m => m.visible && !m.material.transparent), '0m ground displays opaque with its assigned band (B1)')
  level.setHideGround(true)
  assert.ok(groundMeshes.every(m => !m.visible), 'hideGround hides 0m ground on B1')
  level.setHideGround(false)
  level.setLevel(1, false)
  assert.ok(groundMeshes.every(m => !m.visible), '0m ground stays hidden while editing 1F without showOtherLevels')
  level.setLevel(1, true)
  const b1Meshes = chunks.levelGroups.get(-15).children.filter(c => c.isMesh)
  const f1Meshes = chunks.levelGroups.get(1).children.filter(c => c.isMesh)
  const f2Meshes = chunks.levelGroups.get(10).children.filter(c => c.isMesh)
  assert.ok(f1Meshes.every(m => m.visible && !m.material.transparent), 'active custom 1F draws opaque')
  assert.ok(b1Meshes.every(m => m.visible && m.material.transparent), 'lower custom B1 and 0m ground ghost')
  assert.ok(f2Meshes.every(m => m.visible && m.material.transparent), 'upper custom 2F ghosts')

  // Exploded view groups trays at the custom floor elevations [-15, 1, 10].
  const exploded = explodedView(data)
  assert.deepEqual(exploded.levels, [-15, 1, 10])

  // CCTV floor code & catalog use custom floor labels.
  const namedFloors = [
    { label: 'B1', z: -15 },
    { label: 'MEZZ', z: 1 },
    { label: '2F', z: 10 },
  ]
  assert.equal(cctvFloorCode(-15, 0, 5, namedFloors), 'B1')
  assert.equal(cctvFloorCode(4, 0, 5, namedFloors), 'MEZZ')
  assert.equal(cctvFloorCode(10, 0, 5, namedFloors), '2F')
  const camMod = { id: 'cam-1', type: 'cctv', x: 1, y: 1, z: 1, rot: 0, w: 1, d: 1, cfg: {} }
  const catalog = buildCctvCatalogFromInputs(
    [camMod],
    data.cells,
    [camMod],
    { levelBase: 0, storeyHeight: 5, floors: namedFloors },
  )
  assert.equal(catalog.length, 1)
  assert.equal(catalog[0].floorCode, 'MEZZ')
  assert.equal(catalog[0].storeyBandZ, 1)
})

test('save/load round-trips custom floors, and store setFloors supports Q/E stepping and undo/redo', () => {
  // Save / parse round-trip preserves custom floors.
  const data = { ...emptyStation(), floors: CUSTOM_FLOORS }
  const json = serialize(data, new Date('2026-01-01T00:00:00Z'), 1)
  const parsed = parse(json)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.state.floors, CUSTOM_FLOORS)
  assert.equal(parsed.activeLevel, 1)

  // Store setFloors updates floors, snaps activeZ, steps across custom floors with Q/E, and undoes cleanly.
  const prevWorker = globalThis.Worker
  globalThis.Worker = class StubWorker {
    postMessage() {}
    terminate() {}
    addEventListener() {}
    removeEventListener() {}
  }
  try {
    useStore.getState().newStation()
    assert.deepEqual(useStore.getState().station.floors, DEFAULT_FLOORS)

    useStore.getState().setFloors(CUSTOM_FLOORS)
    assert.deepEqual(useStore.getState().station.floors, CUSTOM_FLOORS)
    assert.equal(useStore.getState().activeZ, 1) // 1F moved 0m -> 1m

    useStore.getState().stepLevel(1)
    assert.equal(useStore.getState().activeZ, 10)
    useStore.getState().stepLevel(-1)
    assert.equal(useStore.getState().activeZ, 1)
    useStore.getState().stepLevel(-1)
    assert.equal(useStore.getState().activeZ, -15) // steps directly 1F -> B1 with no standalone G level

    useStore.getState().undo()
    assert.deepEqual(useStore.getState().station.floors, DEFAULT_FLOORS)
    useStore.getState().redo()
    assert.deepEqual(useStore.getState().station.floors, CUSTOM_FLOORS)
  } finally {
    globalThis.Worker = prevWorker
  }

  // Legacy setLevelBase shifts all floors uniformly.
  const shifted = shiftFloors(CUSTOM_FLOORS, 2)
  assert.deepEqual(shifted, [
    { label: 'B1', z: -13 },
    { label: '1F', z: 3 },
    { label: '2F', z: 12 },
  ])
})

test('backwards compatibility: legacy saves without floors derive 5m ladder from levelBase (default 1F=0m, basis 1 => 1F=1m)', () => {
  const makeLegacyJson = (levelBase) => JSON.stringify({
    format: 'metro-save',
    formatVersion: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    name: 'Legacy Station',
    seed: 42,
    ...(levelBase !== undefined ? { levelBase } : {}),
    storeyHeight: 5,
    static: { cells: [], modules: [], lines: [] },
  })

  // Case 1: old save with neither `floors` nor `levelBase` -> 5m spacing with 1F at 0m.
  const noBasis = parse(makeLegacyJson(undefined))
  assert.equal(noBasis.ok, true)
  assert.equal(noBasis.state.levelBase, 0)
  assert.equal(noBasis.state.floors.length, 15)
  assert.deepEqual(noBasis.state.floors[0], { label: 'B8', z: -40 })
  assert.deepEqual(noBasis.state.floors[7], { label: 'B1', z: -5 })
  assert.deepEqual(noBasis.state.floors[8], { label: '1F', z: 0 })
  assert.deepEqual(noBasis.state.floors[9], { label: '2F', z: 5 })
  assert.deepEqual(noBasis.state.floors[14], { label: '7F', z: 30 })
  for (let i = 1; i < noBasis.state.floors.length; i++) {
    assert.equal(noBasis.state.floors[i].z - noBasis.state.floors[i - 1].z, 5)
  }

  // Case 2: old save with `levelBase: 1` and no `floors` -> 5m spacing shifted so 1F is at 1m.
  const basis1 = parse(makeLegacyJson(1))
  assert.equal(basis1.ok, true)
  assert.equal(basis1.state.levelBase, 1)
  assert.equal(basis1.state.floors.length, 15)
  assert.deepEqual(basis1.state.floors[0], { label: 'B8', z: -39 })
  assert.deepEqual(basis1.state.floors[7], { label: 'B1', z: -4 })
  assert.deepEqual(basis1.state.floors[8], { label: '1F', z: 1 })
  assert.deepEqual(basis1.state.floors[9], { label: '2F', z: 6 })
  assert.deepEqual(basis1.state.floors[14], { label: '7F', z: 31 })
  for (let i = 1; i < basis1.state.floors.length; i++) {
    assert.equal(basis1.state.floors[i].z - basis1.state.floors[i - 1].z, 5)
  }

  // Case 3: old save with `levelBase: 3` -> 5m spacing with 1F at 3m.
  const basis3 = parse(makeLegacyJson(3))
  assert.equal(basis3.ok, true)
  assert.deepEqual(basis3.state.floors[7], { label: 'B1', z: -2 })
  assert.deepEqual(basis3.state.floors[8], { label: '1F', z: 3 })
  assert.deepEqual(basis3.state.floors[9], { label: '2F', z: 8 })
})

test('standalone 0m ground display rule when 1F != 0m (Tanwei B1=-5, 1F=1, 2F=6)', () => {
  const tanweiFloors = [
    { label: 'B2', z: -11 },
    { label: 'B1', z: -5 },
    { label: '1F', z: 1 },
    { label: '2F', z: 6 },
    { label: '3F', z: 11 },
  ]
  assert.deepEqual(floorElevations(tanweiFloors), [-11, -5, 1, 6, 11])

  // External 0m objects (exit, stair 0->1, stair 0->6, escalator 0->6, lift 0->6, street modules, outdoor pillar)
  // display with 1F (1m) and never leak into B1 (-5m).
  const extExit = { id: 'e1', type: 'exit', x: 10, y: 10, z: 0, rot: 0, cfg: { name: 'A', inRate: 600, open: true, covered: true, bays: 1 } }
  const blockStair = { id: 's0', type: 'stair', x: 2, y: 2, z: 0, rot: 0, from: { x: 2, y: 1, z: 0 }, to: { x: 2, y: 3, z: 1 }, cfg: { width: 1, block: true, blockHeight: 1 } }
  const extStair = { id: 's1', type: 'stair', x: 20, y: 0, z: 0, rot: 0, from: { x: 20, y: 0, z: 0 }, to: { x: 20, y: 9, z: 6 }, cfg: { width: 1.4, style: 'straight', flights: [{ from: { x: 20, y: 0, z: 0 }, to: { x: 20, y: 9, z: 6 } }] } }
  const extEsc = { id: 'es1', type: 'escalator', x: 22, y: 0, z: 0, rot: 0, from: { x: 22, y: 0, z: 0 }, to: { x: 22, y: 9, z: 6 }, cfg: { dir: 'up', width: 1 } }
  const extLift = { id: 'l1', type: 'lift', x: 24, y: 0, z: 0, rot: 0, from: { x: 24, y: 0, z: 0 }, to: { x: 24, y: 0, z: 6 }, cfg: {} }
  const b1ExitStair = { id: 's2', type: 'stair', x: 5, y: 5, z: -5, rot: 0, from: { x: 5, y: 5, z: -5 }, to: { x: 5, y: 13, z: 0 }, cfg: { width: 1.4, style: 'straight', flights: [{ from: { x: 5, y: 5, z: -5 }, to: { x: 5, y: 13, z: 0 } }] } }
  const extPillar = { id: 'p1', type: 'pillar', x: 30, y: 0, z: 0, rot: 0, cfg: { size: 'slim', height: 9 } }
  const b1Pillar = { id: 'p2', type: 'pillar', x: 4, y: 4, z: -5, rot: 0, cfg: { size: 'slim', height: 6 } }
  const sidewalk = { id: 'sw1', type: 'sidewalk', x: 12, y: 12, z: 0, rot: 0, cfg: {} }
  const road = { id: 'r1', type: 'road', x: 15, y: 15, z: 0, w: 10, d: 6, rot: 0, cfg: { direction: 'two-way' } }

  assert.deepEqual(moduleLevels(extExit, 0, 5, tanweiFloors), [1])
  assert.deepEqual(moduleLevels(blockStair, 0, 5, tanweiFloors), [1])
  assert.deepEqual(moduleLevels(extStair, 0, 5, tanweiFloors), [1, 6])
  assert.deepEqual(moduleLevels(extEsc, 0, 5, tanweiFloors), [1, 6])
  assert.deepEqual(moduleLevels(extLift, 0, 5, tanweiFloors), [1, 6])
  assert.deepEqual(moduleLevels(b1ExitStair, 0, 5, tanweiFloors), [-5, 1])
  assert.deepEqual(moduleLevels(extPillar, 0, 5, tanweiFloors), [1, 6])
  assert.deepEqual(moduleLevels(b1Pillar, 0, 5, tanweiFloors), [-5])
  assert.deepEqual(moduleLevels(sidewalk, 0, 5, tanweiFloors), [1])
  assert.deepEqual(moduleLevels(road, 0, 5, tanweiFloors), [1])

  // Verify levelSide on B1 (-5), 1F (1), 2F (6).
  assert.equal(levelSide(moduleLevels(extExit, 0, 5, tanweiFloors), -5), 'above')
  assert.equal(levelSide(moduleLevels(extExit, 0, 5, tanweiFloors), 1), 'active')
  assert.equal(levelSide(moduleLevels(extExit, 0, 5, tanweiFloors), 6), 'below')
  assert.equal(levelSide(moduleLevels(extStair, 0, 5, tanweiFloors), -5), 'above')
  assert.equal(levelSide(moduleLevels(extStair, 0, 5, tanweiFloors), 1), 'active')
  assert.equal(levelSide(moduleLevels(extStair, 0, 5, tanweiFloors), 6), 'active')
  assert.equal(levelSide(moduleLevels(b1ExitStair, 0, 5, tanweiFloors), -5), 'active')
  assert.equal(levelSide(moduleLevels(b1ExitStair, 0, 5, tanweiFloors), 1), 'active')

  // All z=0 cells (default virtual ground, painted-ground, wall top, and untagged authored block)
  // belong strictly to floorBand(0) = B1 (-5) with no special casing by cell kind.
  const cells = [
    { x: 0, y: 0, z: -5, fill: 'solid' },
    { x: 0, y: 0, z: -4, fill: 'solid', tags: ['wall'] },
    { x: 0, y: 0, z: -3, fill: 'solid', tags: ['wall'] },
    { x: 0, y: 0, z: -2, fill: 'solid', tags: ['wall'] },
    { x: 0, y: 0, z: -1, fill: 'solid', tags: ['wall'] },
    { x: 0, y: 0, z: 0, fill: 'solid', tags: ['wall'] },
    { x: 1, y: 0, z: -5, fill: 'solid' },
    { x: 1, y: 0, z: 0, fill: 'void' },
    { x: 8, y: 0, z: 0, fill: 'solid', zone: 'restricted' }, // surface-only 0m block with nothing below
    { x: 9, y: 0, z: 0, fill: 'solid', tags: ['painted-ground'] }, // painted 0m ground
    { x: 8, y: 0, z: 1, fill: 'solid' },
  ]
  const station = toState({ ...emptyStation(), floors: tanweiFloors, cells })
  const data = toData(station)
  const mats = { finish: () => new THREE.MeshBasicMaterial(), outline: () => new THREE.MeshBasicMaterial() }
  const ctx = new SceneContextData(new THREE.Scene(), mats)
  ctx.storeyHeight = 5
  const chunks = new ChunkSystem(ctx), level = new LevelSystem(ctx)
  level.chunks = chunks
  level.modules = { moduleMeshes: new THREE.Group(), syncBatches() {}, restoreMovingModule() {} }
  level.trains = { trainGroup: new THREE.Group() }
  chunks.prepareStation(data)
  chunks.meshStation()
  assert.deepEqual([...chunks.levelGroups.keys()].sort((a, b) => a - b), [-5, 1])
  // At B1 (-5m), all z=0 cells (wall, authored block, painted ground, default ground) are visible; only 1F (z=1) is hidden.
  level.setLevel(-5, false)
  assert.ok(chunks.levelGroups.get(-5).children.filter(c => c.isMesh).every(m => m.visible))
  assert.ok(chunks.levelGroups.get(1).children.filter(c => c.isMesh).every(m => !m.visible))
  // At 1F (1m) with showOtherLevels=false, all z=0 cells are hidden with B1.
  level.setLevel(1, false)
  assert.ok(chunks.levelGroups.get(-5).children.filter(c => c.isMesh).every(m => !m.visible))
  assert.ok(chunks.levelGroups.get(1).children.filter(c => c.isMesh).every(m => m.visible))
  // All z=0 cells (wall, authored block, painted ground, default ground) belong to the ground pass
  // and hide uniformly under 隐藏地面, while z=-1 below them keeps its top cap so it never looks hollow.
  level.setLevel(-5, false)
  level.setHideGround(true)
  const b1Meshes = chunks.levelGroups.get(-5).children.filter(c => c.isMesh)
  const b1Ground = b1Meshes.filter(c => c.userData.ground === true)
  const b1NonGround = b1Meshes.filter(c => !c.userData.ground && !c.userData.float)
  assert.ok(b1Ground.length > 0 && b1Ground.every(m => !m.visible), '隐藏地面 hides all z=0 cells uniformly')
  assert.ok(b1NonGround.length > 0 && b1NonGround.every(m => m.visible), 'z<0 B1 structure stays visible under 隐藏地面')
  let z0NonGroundTris = 0
  let zMinus1TopTris = 0
  for (const m of b1NonGround) {
    const pos = m.geometry.getAttribute('position')
    const norm = m.geometry.getAttribute('normal')
    const idx = m.geometry.getIndex()
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2)
      const zMin = Math.min(pos.getZ(a), pos.getZ(b), pos.getZ(c))
      const zMax = Math.max(pos.getZ(a), pos.getZ(b), pos.getZ(c))
      const xMid = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3
      const yMid = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3
      const nz = norm.getZ(a)
      if (zMax > 0.01) z0NonGroundTris++
      if (Math.abs(zMin) < 0.01 && Math.abs(zMax) < 0.01 && nz > 0.5 && xMid >= -0.01 && xMid <= 1.01 && yMid >= -0.01 && yMid <= 1.01) {
        zMinus1TopTris++
      }
    }
  }
  assert.equal(z0NonGroundTris, 0, 'no z=0 cell leaks outside the ground pass')
  assert.ok(zMinus1TopTris >= 2, 'z=-1 wall emits its top cap at z=0 so 隐藏地面 never leaves it hollow')
  level.setHideGround(false)

  // Virtual ground at z=0 above an open B1 (-5m) floor must never be misclassified as a suspended ceiling.
  const groundOverB1 = [
    { x: 8, y: 63, z: -5, fill: 'solid' },
    { x: 9, y: 63, z: -5, fill: 'solid' },
    { x: 8, y: 63, z: 0, fill: 'solid' },
    { x: 9, y: 63, z: 0, fill: 'solid' },
  ]
  const groundCeils = ceilingCells(groundOverB1, 0, 5, tanweiFloors)
  assert.equal(groundCeils.has(packKey(8, 63, 0)), false, 'z=0 street ground over open B1 is never inferred as a ceiling')
  assert.equal(groundCeils.has(packKey(9, 63, 0)), false)

  // Street pedestrians and contact shadows at 0m display with 1F (2m) even when 1F is raised to 2m.
  const high1F = [{ label: 'B1', z: -5 }, { label: '1F', z: 2 }, { label: '2F', z: 7 }]
  assert.equal(crowdVisible(1, -5, false, false, 0, 5, high1F), false)
  assert.equal(crowdVisible(1, 2, false, false, 0, 5, high1F), true)
  assert.equal(contactShadowVisible(0, -5, false, 0, 5, high1F), false)
  assert.equal(contactShadowVisible(0, 2, false, 0, 5, high1F), true)
})
