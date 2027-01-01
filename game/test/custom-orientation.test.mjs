import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { addCells, addFloor, toState } from '../src/build/model.ts'
import { cloneCell } from '../src/build/model/Cells.ts'
import { editOutdoorSurfaces } from '../src/build/model/OutdoorSurfaces.ts'
import { plannedAutoWalls } from '../src/build/model/Floors.ts'
import { facePresent, surfaceRegion, volumeFaces } from '../src/build/model/Paint.ts'
import { connectedRoofs, roofsInRect } from '../src/build/model/RoofPaint.ts'
import { makeTrack } from '../src/build/rail.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { rectCells } from '../src/app/tools/geometry/cells.ts'
import {
  axisAddress,
  axisStep,
  moduleRot,
  orientedCell,
  orientedCellCenter,
  orientedModuleAnchor,
} from '../src/sim/blockAxis.ts'
import {
  cellWorldCentroid,
  cellWorldPolygons,
  contours,
  orientAdded,
  polygonArea,
  stationPlanIndex,
} from '../src/sim/blockPlans.ts'
import { activityStopPlaces } from '../src/sim/activityStops.ts'
import { bracketFaceSupported, snapBracketFace, snapWallFace } from '../src/sim/bracketFaces.ts'
import { fenceArms, fenceConnectionIndex } from '../src/sim/fences.ts'
import { snapBoardingMark, tactileArmBoxes } from '../src/sim/floorDecor.ts'
import { buildGateField, gateWaitingSlots } from '../src/sim/gateQueue.ts'
import { gateTravelDir } from '../src/sim/gates.ts'
import { hangerSupports } from '../src/sim/hangers.ts'
import { moduleAlignWorldOffset } from '../src/sim/moduleAlign.ts'
import { cctvCameraPose, monitorCells } from '../src/sim/monitors.ts'
import { noiseBarrierAligned, noiseBarrierCaps } from '../src/sim/noiseBarriers.ts'
import {
  aimBracketSign,
  aimWallMountedFace,
  calligraphyOnPillar,
  curtainCornerJoin,
  curtainDoorShare,
  equipmentReason,
  movedModule,
  snapCurtainToStack,
  snapDoorToCurtain,
  wallMountMissing,
} from '../src/sim/placement.ts'
import { buildGraph, PathFinder, walkNodeAtWorld } from '../src/sim/station.ts'
import { carveRampOpenings, rampSlopeCuts } from '../src/sim/openings.ts'
import { stationStaff } from '../src/sim/stationStaff.ts'
import { buildWalkWorld, validateWalkDrop, WalkSession } from '../src/sim/walkMode.ts'
import { clearWalkSegment } from '../src/sim/walkingSpace.ts'
import { createAudioOccluder } from '../src/render/audioScene.ts'
import { buildSolidSet, meshChunk } from '../src/render/chunkMesher.ts'
import { packKey, shapeOf } from '../src/sim/types.ts'
import { stubCanvas } from './support/stub-canvas.mjs'
import { ContactShadowManager } from '../src/render/contactShadowManager.ts'
import { buildModule, createModelMaterials } from '../src/render/models.ts'
import { retainedModuleIds } from '../src/render/moduleDependencies.ts'
import {
  clusterCeilingRoomLights,
  clusterStreetLamps,
  RoomNightLights,
} from '../src/render/scene/systems/RoomNightLights.ts'
import { buildRoomNightField } from '../src/render/roomNightField.ts'

const slabRun = (x0, y0, x1, y1, z, angle) =>
  rectCells([x0, y0, z], [x1, y1, z], z, false).map((p) => axisAddress(angle, p))

const totalPlanArea = (cells) =>
  cells.reduce(
    (sum, c) =>
      sum + cellWorldPolygons(c).reduce((s, poly) => s + polygonArea(poly), 0),
    0,
  )

const withStubDocument = (fn) => {
  const prev = globalThis.document
  globalThis.document = {
    createElement: () => {
      const { g } = stubCanvas(256, 256)
      return { width: 256, height: 256, getContext: () => g }
    },
  }
  try {
    return fn()
  } finally {
    if (prev === undefined) delete globalThis.document
    else globalThis.document = prev
  }
}

const thinMapOf = (cells) => {
  const map = new Map()
  for (const c of cells) {
    const s = shapeOf(c)
    if (s) map.set(packKey(c.x, c.y, c.z), s)
  }
  return map
}

const countTrianglesByNormal = (mesh, pred) => {
  let count = 0
  for (const p of mesh.parts) {
    for (let i = 0; i < p.indices.length; i += 3) {
      const k = p.indices[i] * 3
      if (pred(p.normals[k], p.normals[k + 1], p.normals[k + 2])) count++
    }
  }
  return count
}

const triangleAreaByNormal = (mesh, pred) => {
  let area = 0
  for (const p of mesh.parts) {
    for (let i = 0; i < p.indices.length; i += 3) {
      const ia = p.indices[i] * 3, ib = p.indices[i + 1] * 3, ic = p.indices[i + 2] * 3
      if (!pred(p.normals[ia], p.normals[ia + 1], p.normals[ia + 2])) continue
      const abx = p.positions[ib] - p.positions[ia]
      const aby = p.positions[ib + 1] - p.positions[ia + 1]
      const abz = p.positions[ib + 2] - p.positions[ia + 2]
      const acx = p.positions[ic] - p.positions[ia]
      const acy = p.positions[ic + 1] - p.positions[ia + 1]
      const acz = p.positions[ic + 2] - p.positions[ia + 2]
      const cx = aby * acz - abz * acy
      const cy = abz * acx - abx * acz
      const cz = abx * acy - aby * acx
      area += Math.hypot(cx, cy, cz) * 0.5
    }
  }
  return area
}

test('45-degree blocks match 0-degree geometry: zero internal faces, matching oriented AO, and all cut shapes', () => {
  const z = -5
  const floor0 = addCells([], slabRun(0, 0, 3, 3, z, 0), [], 0).cells
  const floor45 = addCells([], slabRun(0, 0, 3, 3, z, 45), [], 45).cells
  const mesh0 = meshChunk(buildSolidSet(floor0), new Map(), -16, -16, z, z, undefined, undefined, floor0)
  const mesh45 = meshChunk(buildSolidSet(floor45), new Map(), -16, -16, z, z, undefined, undefined, floor45)

  // A 4x4 floor slab has 16 m^2 top area, 16 m^2 bottom area, and 16 perimeter side faces (32 tris),
  // with ZERO internal side faces emitted between adjacent oriented cells.
  const side0 = countTrianglesByNormal(mesh0, (_nx, _ny, nz) => Math.abs(nz) < 0.5)
  const side45 = countTrianglesByNormal(mesh45, (_nx, _ny, nz) => Math.abs(nz) < 0.5)
  const topArea0 = triangleAreaByNormal(mesh0, (_nx, _ny, nz) => nz > 0.5)
  const topArea45 = triangleAreaByNormal(mesh45, (_nx, _ny, nz) => nz > 0.5)
  assert.equal(side0, 32, '0-deg 4x4 slab perimeter side tris')
  assert.equal(side45, 32, '45-deg 4x4 slab must emit zero internal side faces')
  assert.ok(Math.abs(topArea45 - topArea0) < 1e-5 && Math.abs(topArea45 - 16) < 1e-5, '45-deg 4x4 slab top area matches 0-deg 16 m^2')

  // Oriented AO parity: surround a 3x3 room floor with walls on two sides at 0 deg vs 45 deg
  const buildCornerRoom = (angle) => {
    const floor = slabRun(0, 0, 2, 2, z, angle)
    const wallA = slabRun(0, -1, 2, -1, z + 1, angle)
    const wallB = slabRun(-1, 0, -1, 2, z + 1, angle)
    return addCells([], [...floor, ...wallA, ...wallB], [], angle).cells
  }
  const room0 = buildCornerRoom(0)
  const room45 = buildCornerRoom(45)
  const rMesh0 = meshChunk(buildSolidSet(room0), new Map(), -16, -16, z, z + 1, undefined, undefined, room0)
  const rMesh45 = meshChunk(buildSolidSet(room45), new Map(), -16, -16, z, z + 1, undefined, undefined, room45)
  const minColorR = (mesh) => {
    let min = 1
    for (const p of mesh.parts) {
      if (!p.colors) continue
      for (let i = 0; i < p.normals.length; i += 3) {
        if (p.normals[i + 2] <= 0.5) continue
        if (p.colors[i] < min) min = p.colors[i]
      }
    }
    return min
  }
  assert.ok(minColorR(rMesh0) < 0.95, '0-deg room floor corner has AO darkening')
  assert.ok(
    Math.abs(minColorR(rMesh45) - minColorR(rMesh0)) < 0.02,
    `45-deg oriented AO (${minColorR(rMesh45)}) should match 0-deg (${minColorR(rMesh0)})`,
  )

  // All cut shapes mesh cleanly at 45 deg and 30 deg with non-empty rotated geometry.
  const shapeTags = [
    'half-wall:w',
    'half-corner:n',
    'half-wall:cx',
    'half-corner:c',
    'cuts:1',
    'tri-plan:w',
    'tri-upper:s',
    'tri-lower:n',
  ]
  for (const angle of [30, 45]) {
    for (const tag of shapeTags) {
      const cell = { ...orientedCell(2, 2, z, angle), tags: [tag] }
      const m = meshChunk(buildSolidSet([cell]), new Map(), -16, -16, z, z, undefined, undefined, [cell], thinMapOf([cell]))
      const tris = countTrianglesByNormal(m, () => true)
      assert.ok(tris >= 4, `cut shape ${tag} at ${angle} deg should emit solid triangles (got ${tris})`)
    }
  }
})

test('multi-angle joins leave no empty ghost cells, no seam gaps, no cross-angle floor holes, and watertight z=0 street clipping', () => {
  const z = -5
  // 3-way join: 0 deg + 30 deg + 60 deg
  const c0 = addCells([], slabRun(-4, -2, 4, 2, z, 0), [], 0).cells
  const c1 = addCells(c0, slabRun(-4, -2, 4, 2, z, 30), [], 30).cells
  const c2 = addCells(c1, slabRun(-4, -2, 4, 2, z, 60), [], 60).cells
  assert.ok(c2.every((c) => !c.patches || c.patches.length > 0), 'no zero-area empty-patch ghost cells survive joins')

  // Verify watertight 0 deg + 45 deg horizontal seam: no duplicate side faces on shared join line
  const a0 = addCells([], slabRun(-5, -1, 0, 1, z, 0), [], 0).cells
  const joined = addCells(a0, slabRun(-1, -1, 5, 1, z, 45), [], 45).cells
  assert.ok(joined.every((c) => !c.patches || c.patches.length > 0))
  const joinedMesh = meshChunk(buildSolidSet(joined), new Map(), -16, -16, z, z, undefined, undefined, joined)
  // Every emitted vertical side face must lie on the exterior perimeter (not inside another solid)
  for (const part of joinedMesh.parts) {
    for (let i = 0; i < part.indices.length; i += 3) {
      const a = part.indices[i] * 3
      const b = part.indices[i + 1] * 3
      const c = part.indices[i + 2] * 3
      if (Math.abs(part.normals[a + 2]) > 0.5) continue
      const mx = (part.positions[a] + part.positions[b] + part.positions[c]) / 3 + part.normals[a] * 0.02
      const my = (part.positions[a + 1] + part.positions[b + 1] + part.positions[c + 1]) / 3 + part.normals[a + 1] * 0.02
      const insideAny = joined.some((cell) =>
        cellWorldPolygons(cell).some((poly) => {
          for (let e = 0; e < poly.length; e++) {
            const [px, py] = poly[e]
            const [qx, qy] = poly[(e + 1) % poly.length]
            if ((qx - px) * (my - py) - (qy - py) * (mx - px) < -1e-4) return false
          }
          return true
        }),
      )
      assert.equal(insideAny, false, `internal vertical face leaked inside 0/45 join at (${mx.toFixed(2)}, ${my.toFixed(2)})`)
    }
  }

  // Vertical cross-angle join: 45-deg wall standing on 0-deg floor (and 0-deg wall on 45-deg floor).
  // Total exposed top area of floor + wall top must equal the 0-deg floor area (no missing triangular floor chunks!).
  const baseFloor = addCells([], slabRun(-2, -2, 2, 2, z, 0), [], 0).cells
  const wall45 = orientedCell(0, 0, z + 1, 45)
  const stackCells = [...baseFloor, wall45]
  const stackMesh = meshChunk(
    buildSolidSet(stackCells),
    new Map(),
    -16,
    -16,
    z,
    z + 1,
    undefined,
    undefined,
    stackCells,
  )
  let topArea = 0
  for (const p of stackMesh.parts) {
    for (let i = 0; i < p.indices.length; i += 3) {
      const ia = p.indices[i] * 3, ib = p.indices[i + 1] * 3, ic = p.indices[i + 2] * 3
      if (p.normals[ia + 2] <= 0.5) continue
      const ax = p.positions[ia], ay = p.positions[ia + 1]
      const bx = p.positions[ib], by = p.positions[ib + 1]
      const cx = p.positions[ic], cy = p.positions[ic + 1]
      topArea += Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * 0.5
    }
  }
  assert.ok(
    Math.abs(topArea - 25) < 1e-4,
    `0-deg 5x5 floor under 45-deg wall must keep exact 25 m^2 combined top area (got ${topArea})`,
  )
})

test('auto-walls, cloneCell undo immutability, paint surface/volume, roof paint, and move preserve custom orientations', () => {
  const z = -5
  const empty = toState({ name: 'OrientedAutoWall', seed: 1, modules: [], lines: [], cells: [] })

  // 45-deg room floor with auto-walls builds a flush oriented perimeter ring.
  const floor45Coords = slabRun(0, 0, 4, 4, z, 45)
  const planned = plannedAutoWalls(new Set(), floor45Coords, [], 4, undefined, 0, 45, empty.cells)
  assert.ok(planned.length > 0, '45-deg floor plans auto-wall columns')
  const withRoom45 = addFloor(empty, floor45Coords, 45, floor45Coords)
  const walls45 = withRoom45.cells.filter((c) => c.z > z && c.tags?.includes('auto-wall'))
  assert.ok(walls45.length > 0, 'addFloor raises oriented auto-walls')
  assert.ok(walls45.every((c) => c.axis === 45 && Array.isArray(c.plan)), 'every auto-wall inherits floor axis and plan')

  // Joining a 0-deg room onto the 45-deg room dissolves shared seam auto-walls (no interior barrier!).
  const floor0Coords = slabRun(-4, 0, 1, 3, z, 0)
  const joinedState = addFloor(withRoom45, floor0Coords, 0, floor0Coords)
  // Verify the shared seam between x=0..1 and the 45-deg room has a clear walkable opening (no auto-wall barrier).
  const joinedGraph = buildGraph(joinedState, false)
  const n0 = walkNodeAtWorld(joinedGraph, -2.5, 1.5, z)
  const [c45x, c45y] = orientedCellCenter(...axisAddress(45, [2, 2, z]).slice(0, 2), 45)
  const n45 = walkNodeAtWorld(joinedGraph, c45x, c45y, z)
  assert.ok(n0 !== undefined && n45 !== undefined)
  const seamRoute = new PathFinder(joinedGraph).search(n0, n45, { stepFree: false, luggage: false })
  assert.ok(seamRoute && seamRoute.length > 2, 'joined cross-angle rooms must dissolve internal seam auto-walls so rooms connect openly')

  // cloneCell deep-clones plan, patches, tags, and finish for undo immutability.
  const sample = withRoom45.cells.find((c) => c.plan)
  const copy = cloneCell(sample)
  copy.plan[0] += 99
  if (copy.tags) copy.tags.push('mutated')
  assert.notEqual(sample.plan[0], copy.plan[0], 'cloneCell must deep-clone plan array')
  assert.ok(!sample.tags?.includes('mutated'), 'cloneCell must deep-clone tags array')

  // Paint surfaceRegion (整面) flows across joined 0-deg <-> 45-deg floors and stops at walls.
  const planIdx = stationPlanIndex(joinedState.cells)
  const solidStr = new Set(joinedState.cells.filter((c) => c.fill === 'solid').map((c) => `${c.x},${c.y},${c.z}`))
  const seedFloor0 = floor0Coords.find(([x, y]) =>
    facePresent(solidStr, new Map(), x, y, z, 'top', undefined, undefined, planIdx),
  )
  assert.ok(seedFloor0, '0-deg floor tile top face is exposed')
  const paintedFloorRegion = surfaceRegion(joinedState, seedFloor0[0], seedFloor0[1], seedFloor0[2], 'top')
  const reached45 = paintedFloorRegion.cells.some((k) => {
    const c = joinedState.cells.find((cell) => cell.x === k[0] && cell.y === k[1] && cell.z === k[2])
    return c?.axis === 45
  })
  assert.ok(reached45, 'surfaceRegion on top floor flows smoothly across 0-deg <-> 45-deg join')

  // volumeFaces (整块) detects a 45-deg cuboid cleanly.
  const cubeCoords = [...slabRun(10, 10, 11, 11, z, 45), ...slabRun(10, 10, 11, 11, z + 1, 45)]
  const cubeState = toState({ name: 'Cube', seed: 1, modules: [], lines: [], cells: addCells([], cubeCoords, [], 45).cells })
  const vol = volumeFaces(cubeState, cubeCoords[0][0], cubeCoords[0][1], cubeCoords[0][2])
  assert.ok(vol.length >= 16, `volumeFaces should cover all exposed faces of a 2x2x2 45-deg cuboid (got ${vol.length})`)

  // RoofPaint connects angled 45-deg roofs.
  const [rx0, ry0] = axisAddress(45, [0, 0, z])
  const [rx1, ry1] = axisAddress(45, [1, 0, z])
  const roofs = [
    { id: 'r1', type: 'roof', ...orientedModuleAnchor(rx0, ry0, 45), z, rot: 0, w: 1, d: 1, cfg: { variant: 'plate' } },
    { id: 'r2', type: 'roof', ...orientedModuleAnchor(rx1, ry1, 45), z, rot: 0, w: 1, d: 1, cfg: { variant: 'plate' } },
  ]
  assert.equal(connectedRoofs(roofs, roofs[0]).length, 2, 'connectedRoofs traverses adjacent 45-deg roofs')
  assert.equal(roofsInRect(roofs, roofs[0], [rx0, ry0], [rx1, ry1]).length, 2, 'roofsInRect includes 45-deg roof tiles')

  // movedModule preserves axis and recomputes exact oriented railOffset.
  const bench45 = { id: 'b1', type: 'bench', ...orientedModuleAnchor(rx0, ry0, 45), z, rot: 0, cfg: { variant: 'steel' } }
  const moved = movedModule(bench45, { x: rx1, y: ry1, z }, 1)
  assert.equal(moved.axis, 45)
  assert.equal(moved.rot, 1)
  const expectedAnchor = orientedModuleAnchor(rx1, ry1, 45)
  assert.deepEqual(moved.railOffset, expectedAnchor.railOffset)
})

test('all 16 wall-mounted prop/decor families snap flush onto 45-deg walls and build non-double-rotated models', () => withStubDocument(() => {
  const z = -5
  // Build a 5-cell-wide, 4-cell-tall 45-deg wall backed by a 45-deg floor so every wall mount has full span & floor.
  const floorCoords = slabRun(-3, -3, 3, 3, z, 45)
  const wallCoords = []
  for (let dz = 1; dz <= 4; dz++) wallCoords.push(...slabRun(-2, 0, 2, 0, z + dz, 45))
  const cells = addCells([], [...floorCoords, ...wallCoords], [], 45).cells
  const wallCenter = axisAddress(45, [0, 0, z + 2])
  const backingCell = cells.find((c) => c.x === wallCenter[0] && c.y === wallCenter[1] && c.z === wallCenter[2])
  assert.ok(backingCell?.plan, '45-deg backing wall cell exists')

  // Point on the front (-v) exposed face of the 45-deg wall, looking into the room.
  const [cx, cy] = orientedCellCenter(backingCell.x, backingCell.y, 45)
  const rad = (45 * Math.PI) / 180
  const nx = Math.sin(rad)
  const ny = -Math.cos(rad)
  const hitPoint = [cx + nx * 0.5, cy + ny * 0.5, z + 2.5]
  const wallCell = [backingCell.x, backingCell.y, backingCell.z]
  const placeCell = [backingCell.x + Math.round(nx), backingCell.y + Math.round(ny), backingCell.z]

  const mats = createModelMaterials()
  const ctx = {
    detail: 'high',
    mats,
    ads: { adFace: () => mats.steel, pick: () => ({ id: 'ad1', mat: mats.steel }) },
    data: { name: 'WallTest', seed: 1, cells, modules: [], lines: [{ id: '1', name: 'L1', colour: '#2266cc', stock: 'B', cars: 6, headway: 180 }] },
    finish: () => mats.steel,
    owned: [],
  }

  // Test all wall-mounted families via aimWallMountedFace.
  const wallTemplates = [
    { id: 'wm-sign', type: 'sign', x: 0, y: 0, z, rot: 0, cfg: { mount: 'wall', boards: [{ side: 'left', arrow: 'up', label: 'A', lines: ['1'] }] } },
    { id: 'wm-billboard', type: 'billboard', x: 0, y: 0, z, rot: 0, w: 2, cfg: { variant: 'standard' } },
    { id: 'wm-calligraphy', type: 'calligraphy', x: 0, y: 0, z, rot: 0, w: 3, panelH: 1, cfg: { style: 'standard', axis: 'h' } },
    { id: 'wm-linemap', type: 'linemap', x: 0, y: 0, z, rot: 0, w: 2, cfg: { mount: 'wall' } },
    { id: 'wm-monitor', type: 'monitor', x: 0, y: 0, z, rot: 0, w: 3, cfg: { mount: 'wall' } },
    { id: 'wm-glass', type: 'glass', x: 0, y: 0, z, rot: 0, w: 2, cfg: { variant: 'wall' } },
    { id: 'wm-mirror', type: 'mirror', x: 0, y: 0, z, rot: 0, w: 1, cfg: { height: 1 } },
    { id: 'wm-light', type: 'light', x: 0, y: 0, z: z + 1, rot: 0, cfg: { variant: 'wall' } },
    { id: 'wm-spot', type: 'light', x: 0, y: 0, z: z + 1, rot: 0, cfg: { variant: 'spot' } },
    { id: 'wm-exit-light', type: 'exit-light', x: 0, y: 0, z, rot: 0, cfg: { mount: 'wall', variant: 'exit' } },
    { id: 'wm-ac', type: 'ac-unit', x: 0, y: 0, z, rot: 0, cfg: { variant: 'compact', mount: 'wall' } },
    { id: 'wm-urinal', type: 'urinal', x: 0, y: 0, z, rot: 0, cfg: {} },
    { id: 'wm-tunnel-fix', type: 'tunnel-fixture', x: 0, y: 0, z: z + 1, rot: 0, cfg: { variant: 'wall-light' } },
    { id: 'wm-recharge', type: 'tvm', x: 0, y: 0, z, rot: 0, cfg: { variant: 'recharge-wall' } },
    { id: 'wm-doorway', type: 'exit', x: 0, y: 0, z, rot: 0, cfg: { name: 'A', style: 'doorway', width: 2, mountZ: z + 2 } },
  ]

  for (const tpl of wallTemplates) {
    const aimed = aimWallMountedFace(cells, tpl, wallCell, placeCell, hitPoint, backingCell, undefined, [])
    assert.ok(aimed, `${tpl.id} aimWallMountedFace must succeed on 45-deg wall`)
    const wf = aimed.cfg.wallFace
    assert.ok(wf, `${tpl.id} must produce wallFace on 45-deg wall`)
    assert.ok(
      Math.abs((((wf.turn * 90) % 90) + 90) % 90 - 45) < 1,
      `${tpl.id} wallFace turn should align to 45 deg (got ${wf.turn * 90} deg)`,
    )
    assert.equal(wallMountMissing(cells, aimed, []), false, `${tpl.id} wallMountMissing must be false`)
    assert.equal(equipmentReason(cells, [], aimed), '', `${tpl.id} must pass equipmentReason on 45-deg wall`)
    const model = buildModule(aimed, ctx)
    assert.ok(model, `${tpl.id} builds a valid Three.js model`)
    assert.ok(
      Math.abs(model.rotation.z - (wf.turn * Math.PI) / 2) < 1e-4,
      `${tpl.id} model rotation must match wallFace turn without double-rotation`,
    )
  }

  // Bracket sign on 45-deg wall
  const bracketTpl = { id: 'wm-bracket', type: 'sign', x: 0, y: 0, z, rot: 0, cfg: { mount: 'bracket', boards: [{ side: 'both', arrow: 'right', label: 'B', lines: ['1'] }] } }
  const aimedBracket = aimBracketSign(bracketTpl, wallCell, placeCell, hitPoint, undefined, backingCell, [])
  assert.ok(aimedBracket?.cfg.bracketFace, 'bracket sign produces bracketFace on 45-deg wall')
  assert.equal(bracketFaceSupported(backingCell, aimedBracket.cfg.bracketFace), true, 'bracketFaceSupported accepts 45-deg wall')
  assert.equal(equipmentReason(cells, [], aimedBracket), '', 'bracket sign passes equipmentReason on 45-deg wall')

  // Wall-mount & calligraphy on a 45-deg thick pillar
  const [px, py] = axisAddress(45, [0, -2, z])
  const pillar45 = { id: 'p45', type: 'pillar', ...orientedModuleAnchor(px, py, 45), z, rot: 0, cfg: { size: 'thick', height: 4 } }
  const [pcx, pcy] = orientedCellCenter(px, py, 45)
  const calTpl = { id: 'cal-p', type: 'calligraphy', x: px, y: py, z, rot: 0, w: 1, panelH: 2, cfg: { style: 'standard', axis: 'v' } }
  const calOnPillar = calligraphyOnPillar(calTpl, pillar45, [pcx + nx * 0.48, pcy + ny * 0.48, z + 2])
  assert.ok(calOnPillar)
  assert.equal(calOnPillar.cfg.pillarId, 'p45')
  assert.equal(calOnPillar.axis, 45, 'calligraphy on 45-deg pillar inherits pillar axis')
  assert.equal(wallMountMissing(cells, calOnPillar, [pillar45]), false)

  // Low-level snapBracketFace directly on a 45-deg cell
  assert.ok(snapBracketFace(backingCell, hitPoint, Math.round(nx), Math.round(ny)))
  assert.ok(snapWallFace(cells, backingCell, hitPoint, Math.round(nx), Math.round(ny), { halfW: 0.4, depth: 0.08, z0: z + 2, z1: z + 3, narrowAllowed: true }, []))
}))

test('props, decor, fences, tactiles, curtains, floor marks, shadows, and dependency retention work at 45 deg', () => {
  const z = -5
  const floor = addCells([], slabRun(-4, -4, 6, 4, z, 45), [], 45).cells
  const [a0x, a0y] = axisAddress(45, [0, 0, z])
  const [a1x, a1y] = axisAddress(45, [1, 0, z])
  const [a2x, a2y] = axisAddress(45, [0, 1, z])

  // moduleAlignWorldOffset rotates by rot + axis/90
  const tvm0 = { id: 't0', type: 'tvm', x: 0, y: 0, z, rot: 0, cfg: { align: 'center' } }
  const tvm45 = { id: 't45', type: 'tvm', x: 0, y: 0, z, rot: 0, axis: 45, cfg: { align: 'center' } }
  const [o0x, o0y] = moduleAlignWorldOffset(tvm0)
  const [o45x, o45y] = moduleAlignWorldOffset(tvm45)
  const len0 = Math.hypot(o0x, o0y)
  assert.ok(len0 > 0.05)
  assert.ok(Math.abs(Math.hypot(o45x, o45y) - len0) < 1e-6, 'moduleAlignWorldOffset magnitude invariant at 45 deg')
  const expectedRotAngle = Math.atan2(o0y, o0x) + Math.PI / 4
  assert.ok(Math.abs(Math.atan2(o45y, o45x) - expectedRotAngle) < 1e-5, 'moduleAlignWorldOffset rotates by 45 deg')

  // 45-deg fences form an L-corner and connect to a 45-deg gate's solid machine face
  const f0 = { id: 'f0', type: 'fence', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, cfg: { variant: 'glass' } }
  const f1 = { id: 'f1', type: 'fence', ...orientedModuleAnchor(a1x, a1y, 45), z, rot: 0, cfg: { variant: 'glass' } }
  const f2 = { id: 'f2', type: 'fence', ...orientedModuleAnchor(a2x, a2y, 45), z, rot: 1, cfg: { variant: 'glass' } }
  const fIdx = fenceConnectionIndex([f0, f1, f2])
  const joint = fenceArms(0, {
    e: fIdx.connects(...axisStep(f0.x, f0.y, z, 45, 1, 0), z, -1, 0, undefined, 45),
    w: fIdx.connects(...axisStep(f0.x, f0.y, z, 45, -1, 0), z, 1, 0, undefined, 45),
    n: fIdx.connects(...axisStep(f0.x, f0.y, z, 45, 0, 1), z, 0, -1, undefined, 45),
    s: fIdx.connects(...axisStep(f0.x, f0.y, z, 45, 0, -1), z, 0, 1, undefined, 45),
  })
  assert.deepEqual(
    joint,
    { x0: 0, x1: 0.5, y0: 0, y1: 0.5, capE: false, capW: false, capN: false, capS: false },
    '45-deg fences join into a clean L-corner',
  )

  // moduleDependencies invalidates adjacent 45-deg fence when a neighbor is added
  const docBefore = { name: 'F', seed: 1, cells: floor, modules: [f0], lines: [] }
  const docAfter = { name: 'F', seed: 1, cells: floor, modules: [f0, f1], lines: [] }
  const kept = retainedModuleIds(docBefore, docAfter)
  assert.equal(kept.has('f0'), false, 'adding an adjacent 45-deg fence must invalidate f0 so its connecting arm rebuilds')

  // 45-deg tactile tiles connect L-corner arms cleanly
  const tac0 = { id: 'tac0', type: 'tactile', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, cfg: { variant: 'strip' } }
  const tac1 = { id: 'tac1', type: 'tactile', ...orientedModuleAnchor(a1x, a1y, 45), z, rot: 0, cfg: { variant: 'strip' } }
  const tac2 = { id: 'tac2', type: 'tactile', ...orientedModuleAnchor(a2x, a2y, 45), z, rot: 1, cfg: { variant: 'strip' } }
  const boxes = tactileArmBoxes(tac0, [tac0, tac1, tac2])
  assert.ok(boxes.length >= 2, '45-deg tactile corner emits connected arm ribs')

  // Noise barriers align and cap cleanly at 45 deg
  const nb0 = { id: 'nb0', type: 'fence', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, cfg: { variant: 'sound-barrier' } }
  const nb1 = { id: 'nb1', type: 'fence', ...orientedModuleAnchor(a1x, a1y, 45), z, rot: 0, cfg: { variant: 'sound-barrier' } }
  assert.equal(noiseBarrierAligned(nb0, nb1), true)
  const nbList = [nb0, nb1]
  const caps = noiseBarrierCaps(nb0, (x, y, cz) => nbList.filter((m) => m.x === x && m.y === y && m.z === cz))
  assert.deepEqual(caps, { start: true, end: false }, '45-deg noise barrier suppresses shared inner end cap')

  // Curtain + door + stacked curtain + corner join at 45 deg
  const gRun = { id: 'g1', type: 'glass', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, w: 3, cfg: { variant: 'curtain', curtainHeight: 3 } }
  const door0 = { id: 'd1', type: 'door', x: a1x, y: a1y, z, rot: 1, w: 1, cfg: { variant: 'glass' } }
  const snappedDoor = snapDoorToCurtain(door0, gRun, [a1x, a1y])
  assert.equal(snappedDoor.axis, 45)
  assert.equal(curtainDoorShare(gRun, snappedDoor), true, 'door snapped to 45-deg glass curtain shares plane cleanly')
  const upperGlass = { id: 'g2', type: 'glass', x: a0x, y: a0y, z, rot: 0, w: 3, cfg: { variant: 'curtain', curtainHeight: 2 } }
  const stacked = snapCurtainToStack(upperGlass, gRun, [a0x, a0y], [gRun], floor)
  assert.equal(stacked.z, z + 3)
  assert.equal(stacked.axis, 45, 'stacked curtain inherits 45-deg axis')
  const gPerp = { id: 'g3', type: 'glass', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 3, w: 2, cfg: { variant: 'curtain', curtainHeight: 3 } }
  assert.ok(curtainCornerJoin(gRun, gPerp).includes('start'), 'perpendicular 45-deg glass curtains detect corner post join')

  // Floor mark snaps flush to an angled 45-deg PSD doorway
  const line = { id: 'L1', name: 'Line 1', colour: '#1b6fd6', stock: 'B', cars: 4, headway: 180 }
  const track45 = makeTrack({ id: 'tr45', lineId: 'L1', dir: 'up', power: 'third-rail', rot: 45 / 90, x: 0, y: 0, z, w: 40, d: 3 })
  const psd45 = { id: 'psd45', type: 'platform-edge', x: 0, y: 0, z, rot: 45 / 90, w: 40, cfg: { name: 'P1', line: 'L1', dir: 'up', side: 'left', from: 'tr45' } }
  const markDraft = { id: 'fm1', type: 'floor-mark', x: 5, y: 5, z, rot: 0, cfg: { variant: 'boarding' } }
  const snappedMark = snapBoardingMark(markDraft, [track45, psd45], [line], [track45.x + 5, track45.y + 5])
  assert.ok(snappedMark, 'boarding mark snaps to angled 45-deg PSD doorway')
  assert.equal(snappedMark.axis, 45, 'snapped boarding mark stores 45-deg axis')

  // Hanger supports an angled ceiling sign centered on its 3 m bar
  const hanger45 = { id: 'h45', type: 'hanger', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, w: 3, cfg: { mount: 'post' } }
  const sign45 = { id: 's45', type: 'sign', ...orientedModuleAnchor(a1x, a1y, 45), z, rot: 0, cfg: { mount: 'ceiling', boards: [] } }
  assert.equal(hangerSupports(hanger45, sign45), true, '45-deg hanger supports 45-deg hanging sign')

  // Outdoor surfaces at street level z=0 commit adjacent 45-deg anchors cleanly (exact SAT OBB collision)
  const floor0Surf = addCells([], slabRun(-2, -2, 2, 2, 0, 45), [], 45).cells
  const [s0x, s0y] = axisAddress(45, [0, 0, 0])
  const [s1x, s1y] = axisAddress(45, [1, 0, 0])
  const surfaceResult = editOutdoorSurfaces(
    toState({ name: 'Surf', seed: 1, cells: floor0Surf, modules: [], lines: [] }),
    [[s0x, s0y, 0], [s1x, s1y, 0]],
    'sidewalk',
    0,
    false,
    false,
    45,
  )
  const surfMods = surfaceResult.state.modules.filter((m) => m.type === 'sidewalk')
  assert.equal(surfMods.length, 2, 'editOutdoorSurfaces places both adjacent 45-deg sidewalks cleanly')
  assert.ok(surfMods.every((m) => m.axis === 45), 'every placed sidewalk records 45-deg axis')

  // Adjacent 45-deg gates, roofs, and benches beside 45-deg walls pass equipmentReason with zero false AABB collisions
  const wallNext = addCells(floor, slabRun(0, -1, 2, -1, z + 1, 45), [], 45).cells
  const gA = { id: 'ga', type: 'gate', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, cfg: { dir: 'both', door: 'lane' } }
  const gB = { id: 'gb', type: 'gate', ...orientedModuleAnchor(a1x, a1y, 45), z, rot: 0, cfg: { dir: 'both', door: 'lane' } }
  assert.equal(equipmentReason(wallNext, [gA], gB), '', 'adjacent 45-deg fare gate beside a 45-deg wall has zero false collision')
  const gDup = { id: 'gd', type: 'gate', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, cfg: { dir: 'both', door: 'lane' } }
  assert.equal(equipmentReason(wallNext, [gA], gDup), 'occupied', 'overlapping 45-deg gate still refuses as occupied')
  const roofA = { id: 'ra', type: 'roof', ...orientedModuleAnchor(a0x, a0y, 45), z: 0, rot: 0, w: 1, d: 1, cfg: {} }
  const roofB = { id: 'rb', type: 'roof', ...orientedModuleAnchor(a1x, a1y, 45), z: 0, rot: 0, w: 1, d: 1, cfg: {} }
  assert.equal(equipmentReason(floor0Surf, [roofA], roofB), '', 'adjacent 45-deg roofs do not falsely collide')

  // Contact shadows: 45-deg bench casts a crisp rotated shadow matching 0-deg width & depth (zero AABB bloat)
  withStubDocument(() => {
    const mats = createModelMaterials()
    const modelCtx = { detail: 'high', mats, ads: null, data: { name: 'Sh', seed: 1, cells: floor, modules: [], lines: [] }, finish: () => mats.steel, owned: [] }
    const bench0 = { id: 'b0', type: 'bench', x: 0, y: 0, z, rot: 0, w: 2, cfg: { variant: 'steel-2' } }
    const bench45 = { id: 'b45', type: 'bench', ...orientedModuleAnchor(a0x, a0y, 45), z, rot: 0, w: 2, cfg: { variant: 'steel-2' } }
    const grp0 = buildModule(bench0, modelCtx)
    const grp45 = buildModule(bench45, modelCtx)
    const mgr = new ContactShadowManager()
    mgr.captureModelProjection(bench0, grp0)
    mgr.captureModelProjection(bench45, grp45)
    const spec0 = mgr.computeContactBlob(bench0, grp0, z)
    const spec45 = mgr.computeContactBlob(bench45, grp45, z)
    assert.ok(spec0 && spec45)
    assert.ok(Math.abs(spec45.blob[5] - Math.PI / 4) < 1e-4, '45-deg contact shadow carries pi/4 yaw')
    assert.ok(
      Math.abs(spec45.blob[3] - spec0.blob[3]) < 1e-3 && Math.abs(spec45.blob[4] - spec0.blob[4]) < 1e-3,
      `45-deg contact shadow scale (${spec45.blob[3]}, ${spec45.blob[4]}) must match 0-deg (${spec0.blob[3]}, ${spec0.blob[4]})`,
    )
  })
})

test('walking graph, angled fare gates, staff/activities, Walk Mode, CCTV, audio, night lights, and save/load work across 45-deg and cross-angle joins', () => {
  const z = -5
  // Build a concourse joining a 0-deg hall and a 45-deg hall seamlessly.
  const floor0 = addCells([], slabRun(-5, -2, 0, 2, z, 0), [], 0).cells
  const joined = addCells(floor0, slabRun(0, -2, 6, 2, z, 45), [], 45).cells

  // Place a 45-deg one-way gate, a 45-deg bench, a 45-deg office desk, and a 45-deg CCTV inside the 45-deg hall.
  const [gx, gy] = axisAddress(45, [3, 0, z])
  const [bx, by] = axisAddress(45, [5, 1, z])
  const [dx, dy] = axisAddress(45, [5, -1, z])
  const gate45 = { id: 'gate45', type: 'gate', ...orientedModuleAnchor(gx, gy, 45), z, rot: 0, cfg: { dir: 'in', door: 'lane' } }
  const bench45 = { id: 'bench45', type: 'bench', ...orientedModuleAnchor(bx, by, 45), z, rot: 0, w: 2, cfg: { variant: 'steel-2' } }
  const desk45 = { id: 'desk45', type: 'desk', ...orientedModuleAnchor(dx, dy, 45), z, rot: 0, cfg: { variant: 'office' } }
  const cctv45 = { id: 'cctv45', type: 'cctv', ...orientedModuleAnchor(dx, dy, 45), z, rot: 0, cfg: { variant: 'bullet' } }
  const monitor45 = { id: 'mon45', type: 'monitor', ...orientedModuleAnchor(gx, gy, 45), z, rot: 0, w: 3, cfg: { mount: 'wall' } }
  const track45Tunnel = makeTrack({ id: 't45', lineId: 'L1', dir: 'up', power: 'third-rail', rot: 45 / 90, x: 12, y: 12, z, w: 12, d: 3, tunnel: true })
  const data = {
    name: 'FullOriented',
    seed: 1,
    cells: joined,
    modules: [gate45, bench45, desk45, cctv45, track45Tunnel],
    lines: [{ id: 'L1', name: 'Line 1', colour: '#1b6fd6', stock: 'B', cars: 4, headway: 180 }],
  }

  // 1. Walking graph connects 0-deg hall across the seam into the 45-deg hall.
  const graph = buildGraph(data, false)
  const startNode = walkNodeAtWorld(graph, -3.5, 0.5, z)
  const [farX, farY] = orientedCellCenter(...axisAddress(45, [5, 0, z]).slice(0, 2), 45)
  const endNode = walkNodeAtWorld(graph, farX, farY, z)
  assert.ok(startNode !== undefined && endNode !== undefined, 'both 0-deg and 45-deg floor points resolve to graph nodes')
  const path = new PathFinder(graph).search(startNode, endNode, { stepFree: false, luggage: false })
  assert.ok(path && path.length > 4, 'PathFinder routes seamlessly from 0-deg hall across seam into 45-deg hall')

  // 2. Angled gate restricts passage to its forward 45-deg direction & builds valid waiting slots.
  const gateNode = graph.nodeIndex.get(`${gx},${gy},${z}`)
  assert.ok(gateNode !== undefined)
  const fwdRad = (45 * Math.PI) / 180
  const fx = -Math.sin(fwdRad), fy = Math.cos(fwdRad)
  assert.equal(gateTravelDir(moduleRot(gate45), fx, fy), 1)
  assert.equal(gateTravelDir(moduleRot(gate45), -fx, -fy), -1)
  assert.equal(gateTravelDir(moduleRot(gate45), fy, -fx), 0)
  for (let e = graph.adjStart[gateNode]; e < graph.adjStart[gateNode + 1]; e++) {
    const nb = graph.adjTo[e]
    const dot = (graph.nodeX[nb] - graph.nodeX[gateNode]) * fx + (graph.nodeY[nb] - graph.nodeY[gateNode]) * fy
    assert.ok(dot > 0.5, 'one-way 45-deg gate only emits outgoing walk edges along its forward 45-deg axis')
  }
  const gateField = buildGateField(graph, data.modules)
  const gateSrv = graph.servers.find((s) => s.kind === 'gate')
  assert.ok(gateSrv)
  const slots = gateWaitingSlots(graph, gateField, [], gateField.byServer.get(gateSrv.id), -1, false)
  assert.ok(slots.length >= 2, '45-deg gate computes valid waiting queue slots on 45-deg floor')
  assert.equal(clearWalkSegment(graph, -3.5, 0.5, -1.5, 0.5, z + 1), true)

  // 3. Activities, staff, CCTV, and monitors resolve rotated 45-deg world poses.
  const seats = activityStopPlaces(bench45, data.modules)
  assert.ok(seats.length >= 2)
  assert.ok(Math.abs(seats[0].yaw - (Math.PI / 2 + Math.PI / 4)) < 1e-4, '45-deg bench seat yaw matches 45 deg')
  const staff = stationStaff(data, graph)
  const clerk = staff.find((p) => p.id === 'desk45')
  assert.ok(clerk, 'office clerk spawns at 45-deg desk on 45-deg floor')
  assert.ok(Math.abs(clerk.yaw - (Math.PI / 2 + Math.PI / 4)) < 1e-4, '45-deg clerk yaw matches 45 deg')
  const camPose = cctvCameraPose(cctv45, joined, data.modules)
  assert.ok(Math.abs(camPose.yaw - (-Math.PI / 2 + Math.PI / 4)) < 1e-4, '45-deg CCTV pose yaw rotates by 45 deg')
  assert.equal(monitorCells(monitor45).length, 3)

  // 4. Walk Mode traverses 0-deg <-> 45-deg join and slides smoothly along a 45-deg wall.
  const [wx0, wy0] = axisAddress(45, [2, 2, z + 1])
  const [wx1, wy1] = axisAddress(45, [3, 2, z + 1])
  const [wx2, wy2] = axisAddress(45, [4, 2, z + 1])
  const walkCells = addCells(joined, [[wx0, wy0, z + 1], [wx1, wy1, z + 1], [wx2, wy2, z + 1]], [], 45).cells
  const walkWorld = buildWalkWorld({ ...data, cells: walkCells })
  const drop45 = validateWalkDrop(walkWorld, farX, farY, z + 1)
  assert.equal(drop45.valid, true, 'Walk Mode drop-in succeeds on 45-deg floor')
  const sess = new WalkSession(walkWorld, -2.5, 0.0, z + 1, 0, 0)
  // Walk straight from 0-deg hall across the 0/45 seam into the 45-deg hall
  for (let i = 0; i < 60; i++) sess.step(0.05, { forward: 1, right: 0, sprint: false, playing: true })
  assert.ok(sess.x > 1.0, `Walk Mode must walk seamlessly across 0/45 join (ended at x=${sess.x.toFixed(2)})`)
  // Walk obliquely into the 45-deg wall at v=2 and verify smooth wall-sliding without clipping through
  const [nearWallX, nearWallY] = orientedCellCenter(...axisAddress(45, [3, 1, z]).slice(0, 2), 45)
  const slideSess = new WalkSession(walkWorld, nearWallX, nearWallY, z + 1, Math.PI / 2, 0)
  const startSlideX = slideSess.x, startSlideY = slideSess.y
  for (let i = 0; i < 20; i++) slideSess.step(0.05, { forward: 1, right: 0, sprint: false, playing: true })
  assert.ok(
    Math.hypot(slideSess.x - startSlideX, slideSess.y - startSlideY) > 0.2,
    'Walk Mode slides smoothly along a 45-deg wall instead of snagging',
  )

  // 5. Audio occluder handles angled tunnels safely without throwing on non-integer keys.
  const occluder = createAudioOccluder(data)
  assert.ok(occluder, 'audio occluder builds cleanly with angled tunnel track')

  // 6. Night lights & light field respect axis, railOffset, and 45-deg wallFace mounts.
  const ceilLight45 = { id: 'l45', type: 'light', ...orientedModuleAnchor(gx, gy, 45), z, rot: 0, cfg: { variant: 'rectangular', position: 1 } }
  const lamp45 = { id: 'sl45', type: 'street-lamp', ...orientedModuleAnchor(gx, gy, 45), z: 0, rot: 0, cfg: {} }
  const wallLight45 = {
    id: 'wl45',
    type: 'light',
    x: wx1,
    y: wy1,
    z: z + 1,
    rot: 0,
    cfg: { variant: 'wall', wallFace: { x: 0.5, y: 0.5, turn: 0.5, lift: 0 } },
  }
  const lightData = { ...data, modules: [ceilLight45, lamp45, wallLight45] }
  const clusters = clusterCeilingRoomLights(lightData)
  assert.equal(clusters.length, 1)
  const [gcx, gcy] = orientedCellCenter(gx, gy, 45)
  assert.ok(Math.hypot(clusters[0].x - gcx, clusters[0].y - gcy) < 0.6, '45-deg ceiling light clusters near oriented cell center')
  assert.equal(clusterStreetLamps(lightData).length, 1)
  const field = buildRoomNightField(lightData)
  assert.equal(field.fixtureCount, 1)
  const nightScene = new THREE.Scene()
  const nightCam = new THREE.PerspectiveCamera()
  nightCam.position.set(gcx, gcy, z + 3)
  const rnl = new RoomNightLights(nightScene)
  rnl.update(lightData, 0, nightCam, true)
  assert.ok(rnl.clusterCount >= 3, 'RoomNightLights includes 45-deg wall, ceiling, and street lights')
  rnl.dispose()

  // 7. Save/load round-trip preserves axis, plan, patches, railOffset, and wallFace.
  const roundTripped = parse(serialize(toState({ ...data, modules: [gate45, bench45, wallLight45] }), new Date(0), z)).state
  const savedGate = roundTripped.modules.find((m) => m.id === 'gate45')
  const savedWallLight = roundTripped.modules.find((m) => m.id === 'wl45')
  assert.equal(savedGate.axis, 45)
  assert.deepEqual(savedGate.railOffset, gate45.railOffset)
  assert.deepEqual(savedWallLight.cfg.wallFace, wallLight45.cfg.wallFace)
  const savedPatched = roundTripped.cells.filter((c) => c.patches?.length)
  assert.equal(savedPatched.length, joined.filter((c) => c.patches?.length).length)
  assert.ok(Math.abs(totalPlanArea(roundTripped.cells) - totalPlanArea(joined)) < 1e-6)
  // Also verify cellWorldCentroid stays finite on every cell
  for (const c of roundTripped.cells) {
    const [cx, cy] = cellWorldCentroid(c)
    assert.ok(Number.isFinite(cx) && Number.isFinite(cy))
  }
})

test('oriented escalators, multi-flight stairs, lifts, and booths work at 29 deg (render, carve, slope-cut mesh, graph, Walk Mode, save/load)', () => withStubDocument(() => {
  const angle = 29
  const rad = (angle * Math.PI) / 180
  const cos = Math.cos(rad), sin = Math.sin(rad)

  // Two stacked 29-deg storeys: lower z=-10, upper z=-5, spanning local u=[0..22], v=[0..14]
  const lowerCoords = slabRun(0, 0, 22, 14, -10, angle)
  const upperCoords = slabRun(0, 0, 22, 14, -5, angle)
  let cells = addCells([], [...lowerCoords, ...upperCoords], [], angle).cells

  // 1. Escalator at local (2, 4, -10) -> (11, 4, -5) (rot=1, +u run = 9, rise = 5)
  const [ex, ey] = axisAddress(angle, [2, 4, -10])
  const esc = {
    id: 'esc-29',
    type: 'escalator',
    storeyHeight: 5,
    ...orientedModuleAnchor(ex, ey, angle),
    z: -10,
    rot: 1,
    from: { x: ex, y: ey, z: -10 },
    to: { x: ex + 9, y: ey, z: -5 },
    cfg: { incline: 30, dir: 'up', width: 2 },
  }

  // 2. Two-flight centerForward stair at local (2, 8, -10) -> (6, 8, -7.5) -> (10, 8, -5)
  const [sx, sy] = axisAddress(angle, [2, 8, -10])
  const stair = {
    id: 'stair-29',
    type: 'stair',
    storeyHeight: 5,
    ...orientedModuleAnchor(sx, sy, angle),
    z: -10,
    rot: 1,
    from: { x: sx, y: sy, z: -10 },
    to: { x: sx + 8, y: sy, z: -5 },
    cfg: {
      style: 'centerForward',
      width: 1.79,
      flights: [
        { from: { x: sx, y: sy, z: -10 }, to: { x: sx + 4, y: sy, z: -7.5 } },
        { from: { x: sx + 4, y: sy, z: -7.5 }, to: { x: sx + 8, y: sy, z: -5 } },
      ],
    },
  }

  // 3. Glass lift at local (16, 4, -10) -> -5 (3x3 large shaft, doors on front -v)
  const [lx, ly] = axisAddress(angle, [16, 4, -10])
  const lift = {
    id: 'lift-29',
    type: 'lift',
    storeyHeight: 5,
    ...orientedModuleAnchor(lx, ly, angle),
    z: -10,
    rot: 0,
    from: { x: lx, y: ly, z: -10 },
    to: { x: lx, y: ly, z: 0 },
    cfg: { rises: [5, 5], size: 3, style: 'glass' },
  }

  // 4. Info booth on upper floor at local (16, 10, -5)
  const [bx, by] = axisAddress(angle, [16, 10, -5])
  const booth = {
    id: 'booth-29',
    type: 'booth',
    ...orientedModuleAnchor(bx, by, angle),
    z: -5,
    w: 3,
    h: 3,
    cfg: { kind: 'info', stocked: true, front: 0 },
  }

  const modules = [esc, stair, lift, booth]

  // Carve openings through the upper 29-deg slab
  const beforeCount = cells.length
  const carved = carveRampOpenings(cells, modules)
  assert.ok(carved > 10, `oriented ramps + lift must carve upper 29-deg slab openings (carved ${carved} from ${beforeCount})`)
  // Lower and upper landing cells of escalator must survive carving
  const [escTopX, escTopY] = axisAddress(angle, [11, 4, -5])
  assert.ok(cells.some((c) => c.x === ex && c.y === ey && c.z === -10), 'escalator lower landing survives carving')
  assert.ok(cells.some((c) => c.x === escTopX && c.y === escTopY && c.z === -5), 'escalator upper landing survives carving')
  // Lift shaft interior cells at z=-5 must be carved while z=-10 base floor survives
  const [liftMidX, liftMidY] = axisAddress(angle, [17, 5, -5])
  assert.ok(!cells.some((c) => c.x === liftMidX && c.y === liftMidY && c.z === -5), 'lift shaft carves upper slab interior')
  assert.ok(cells.some((c) => c.x === lx && c.y === ly && c.z === -10), 'lift base floor survives carving')

  // Slope cuts on 29-deg plan cells mesh cleanly
  const cuts = rampSlopeCuts(modules)
  assert.ok(cuts.size > 0, 'oriented escalator/stair generates slope cuts')
  const mesh = meshChunk(buildSolidSet(cells), new Map(), -16, -16, -10, -5, undefined, cuts, cells)
  assert.ok(countTrianglesByNormal(mesh, () => true) > 100, '29-deg slab with slope cuts meshes cleanly')

  // 3D models build upright and aligned to +29 deg
  const mats = createModelMaterials()
  const ctx = {
    detail: 'high',
    mats,
    ads: null,
    data: { name: 'Vert29', seed: 1, cells, modules, lines: [] },
    finish: () => mats.steel,
    owned: [],
  }
  const escModel = buildModule(esc, ctx)
  assert.ok(escModel, '29-deg escalator builds valid 3D model')
  escModel.updateMatrixWorld(true)
  // Local +x of escalator runs along the incline; its world XY direction must align with (cos 29, sin 29) and local +z normal must stay upright (nz > 0.7)
  const escRunDir = new THREE.Vector3(1, 0, 0).applyQuaternion(escModel.quaternion)
  const escHorizLen = Math.hypot(escRunDir.x, escRunDir.y)
  assert.ok(
    Math.abs(escRunDir.x / escHorizLen - cos) < 1e-3 && Math.abs(escRunDir.y / escHorizLen - sin) < 1e-3,
    `29-deg escalator travel axis must point along (${cos.toFixed(3)}, ${sin.toFixed(3)}), got (${(escRunDir.x / escHorizLen).toFixed(3)}, ${(escRunDir.y / escHorizLen).toFixed(3)})`,
  )
  const escNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(escModel.quaternion)
  assert.ok(escNormal.z > 0.7, `29-deg escalator must stay upright without sideways roll (nz=${escNormal.z.toFixed(3)})`)
  assert.ok(buildModule(stair, ctx), '29-deg multi-flight stair builds valid 3D model')
  assert.ok(buildModule(lift, ctx), '29-deg glass lift builds valid 3D model')
  assert.ok(buildModule(booth, ctx), '29-deg info booth builds valid 3D model')

  // Walking graph connects lower z=-10 to upper z=-5 via escalator, stair, and lift, plus booth stop
  const data = { name: 'Vert29', seed: 1, cells, modules, lines: [] }
  const graph = buildGraph(data, false)
  const [lowCx, lowCy] = orientedCellCenter(...axisAddress(angle, [1, 4, -10]).slice(0, 2), angle)
  const [hiCx, hiCy] = orientedCellCenter(...axisAddress(angle, [13, 4, -5]).slice(0, 2), angle)
  const lowNode = walkNodeAtWorld(graph, lowCx, lowCy, -10)
  const hiNode = walkNodeAtWorld(graph, hiCx, hiCy, -5)
  assert.ok(lowNode !== undefined && hiNode !== undefined)
  // Step-free route uses lift; normal route uses escalator/stair
  const routeAny = new PathFinder(graph).search(lowNode, hiNode, { stepFree: false, luggage: false })
  assert.ok(routeAny && routeAny.length > 3, 'passengers route from lower to upper 29-deg floor')
  const routeStepFree = new PathFinder(graph).search(lowNode, hiNode, { stepFree: true, luggage: false })
  assert.ok(routeStepFree && routeStepFree.length > 3, 'step-free passengers route via 29-deg lift')
  assert.ok(graph.stops.some((s) => s.id === 'booth-29'), '29-deg booth resolves a walkable service stop')

  // Walk Mode rides the 29-deg escalator upward cleanly
  const walkWorld = buildWalkWorld(data)
  const [escStartX, escStartY] = orientedCellCenter(ex, ey, angle)
  const rideSess = new WalkSession(walkWorld, escStartX, escStartY, -9, rad, 0)
  for (let i = 0; i < 200; i++) rideSess.step(0.05, { forward: 1, right: 0, sprint: false, playing: true })
  assert.ok(rideSess.footZ > -5.5, `Walk Mode must ride 29-deg escalator up to z=-4 (ended at z=${rideSess.footZ.toFixed(2)})`)

  // Save/load round-trip drops zero cells and zero modules
  const parsed = parse(serialize(toState(data), new Date(0), -5))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.droppedCells, 0)
  assert.equal(parsed.droppedModules, 0)
}))

test('clearTrackBedCells preserves oriented platform-edge cells while digging cells strictly inside an angled track bed', () => {
  const angle = 29
  const z = -20
  // Build a 29-deg slab covering local x=0..11, y=-1..4 (y=0..2 is the 3 m track bed; y=-1 and y=3 are platform edges).
  const slab = addCells([], slabRun(0, -1, 11, 3, z, angle), [], angle).cells
  const [tx, ty] = axisAddress(angle, [0, 0, z])
  const [tcx, tcy] = orientedCellCenter(tx, ty, angle)
  const track = {
    id: 'tr-29',
    type: 'track',
    x: Math.round(tcx - 0.5),
    y: Math.round(tcy - 0.5),
    railOffset: [tcx - 0.5 - Math.round(tcx - 0.5), tcy - 0.5 - Math.round(tcy - 0.5)],
    z,
    rot: angle / 90,
    w: 12,
    d: 3,
    cfg: { line: '13', dir: 'up', power: 'catenary' },
  }
  const state = toState({
    name: 'TrackBed29',
    seed: 1,
    cells: slab,
    modules: [track],
    lines: [{ id: '13', name: 'L13', colour: '#8e8c13', stock: 'A', cars: 8, headway: 180 }],
  })
  const cellSet = new Set(state.cells.map((c) => `${c.x},${c.y},${c.z}`))
  // Every platform-edge cell on local y=-1 and y=3 MUST survive clearTrackBedCells.
  for (let u = 0; u <= 11; u++) {
    for (const v of [-1, 3]) {
      const [nx, ny] = axisAddress(angle, [u, v, z])
      assert.equal(cellSet.has(`${nx},${ny},${z}`), true, `29-deg platform edge cell (${u},${v}) -> (${nx},${ny}) must survive clearTrackBedCells`)
    }
    // Every buried track-bed cell on local y=0..2 MUST be dug.
    for (const v of [0, 1, 2]) {
      const [nx, ny] = axisAddress(angle, [u, v, z])
      assert.equal(cellSet.has(`${nx},${ny},${z}`), false, `29-deg track bed cell (${u},${v}) -> (${nx},${ny}) must be dug`)
    }
  }
})
