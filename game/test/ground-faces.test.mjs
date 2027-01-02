import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import * as THREE from 'three'
import {
  addCells,
  addFloor,
  eraseGroundFaces,
  facePresent,
  fillSurface,
  groundFaceFinish,
  groundFacePresent,
  groundFaceRectTargets,
  paintFaces,
  paintGroundFaces,
  paintSurfaceMixed,
  surfaceRegion,
  surfaceRegionProgressive,
  toData,
  toState,
} from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { axisAddress, orientedCell, orientedCellCenter } from '../src/sim/blockAxis.ts'
import { orientAdded, polygonArea, stationPlanIndex } from '../src/sim/blockPlans.ts'
import { isCosmeticStationEdit } from '../src/sim/cosmeticEdit.ts'
import { DEFAULT_FINISH, customFinishId } from '../src/sim/finishes.ts'
import { GROUND_Z, PAINTED_GROUND, withGround } from '../src/sim/ground.ts'
import {
  buildGroundFaceField,
  groundFaceFinishMap,
  groundFaceKey,
  groundFaceTileAtWorld,
} from '../src/sim/groundFaces.ts'
import { packKey } from '../src/sim/types.ts'
import { buildSolidSet, CHUNK, meshChunk } from '../src/render/chunkMesher.ts'
import { finishesInUse } from '../src/render/materials.ts'
import { canRetainPaintedModules } from '../src/render/retainPaintedModules.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { ChunkSystem } from '../src/render/scene/systems/ChunkSystem.ts'
import { GhostSystem } from '../src/render/scene/systems/GhostSystem.ts'
import { PaintTool } from '../src/app/tools/PaintTool.ts'
import { PickTool } from '../src/app/tools/PickTool.ts'
import { useStore } from '../src/app/store.ts'

function makeBaseState(cells = [], modules = [], extra = {}) {
  return toState({
    id: 'ground-faces-test',
    name: 'Ground Faces Test',
    cells,
    modules,
    lines: [],
    ...extra,
  })
}

/** Build an oriented rectangular room with floor at `zFloor`, optional walls `zFloor+1..zFloor+wallH`, and optional slab at `zTop`. */
function makeOrientedRoom({
  axis,
  u0,
  u1,
  v0,
  v1,
  zFloor,
  wallH = 4,
  withFloor = true,
  withWalls = true,
  withTopSlab = false,
  zTop = zFloor + 5,
}) {
  const cells = []
  if (withFloor) {
    for (let u = u0; u <= u1; u++) {
      for (let v = v0; v <= v1; v++) {
        const [x, y] = axisAddress(axis, [u, v, zFloor])
        cells.push(orientedCell(x, y, zFloor, axis))
      }
    }
  }
  if (withWalls) {
    for (let u = u0; u <= u1; u++) {
      for (let v = v0; v <= v1; v++) {
        const perimeter = u === u0 || u === u1 || v === v0 || v === v1
        if (!perimeter) continue
        for (let dz = 1; dz <= wallH; dz++) {
          const z = zFloor + dz
          const [x, y] = axisAddress(axis, [u, v, z])
          cells.push(orientedCell(x, y, z, axis))
        }
      }
    }
  }
  if (withTopSlab) {
    for (let u = u0; u <= u1; u++) {
      for (let v = v0; v <= v1; v++) {
        const [x, y] = axisAddress(axis, [u, v, zTop])
        cells.push(orientedCell(x, y, zTop, axis))
      }
    }
  }
  return cells
}

function triangleAreaXY(pos, i0, i1, i2) {
  const ax = pos[i0 * 3], ay = pos[i0 * 3 + 1]
  const bx = pos[i1 * 3], by = pos[i1 * 3 + 1]
  const cx = pos[i2 * 3], cy = pos[i2 * 3 + 1]
  return Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * 0.5
}

test('pure 0° station has null groundFaceField and omits groundFaces in JSON', () => {
  const cells = []
  for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) cells.push({ x, y, z: -5, fill: 'solid' })
  const state = makeBaseState(cells)
  assert.equal(buildGroundFaceField(state.cells, state.modules), null)
  const raw = JSON.parse(serialize(state))
  assert.equal('groundFaces' in raw.static, false)
})

test('29° underground corridor derives aligned 0m ceiling tiles with zero wall leaks', () => {
  // 29° corridor at z = -5 (floor) with perimeter walls at z = -4..-1, directly under z = 0 ground.
  const axis = 29
  const u0 = 0, u1 = 7, v0 = 0, v1 = 5
  const cells = makeOrientedRoom({ axis, u0, u1, v0, v1, zFloor: -5, wallH: 4 })
  const state = makeBaseState(cells)

  const field = buildGroundFaceField(state.cells, state.modules)
  assert.ok(field && field.bottom, 'expected bottom ground-face layer')
  assert.equal(field.top, null, 'nothing rotated above z = 0')

  // Interior ceiling tile at (u = 3, v = 2) is exposed; wall-top tile at (u = 0, v = 2) is occluded by z = -1 wall.
  const [ix, iy] = axisAddress(axis, [3, 2, GROUND_Z])
  const interiorTarget = { face: 'bottom', axis, x: ix, y: iy }
  const [wx, wy] = axisAddress(axis, [0, 2, GROUND_Z])
  const wallTopTarget = { face: 'bottom', axis, x: wx, y: wy }

  assert.equal(groundFacePresent(state, interiorTarget), true)
  assert.equal(groundFacePresent(state, wallTopTarget), false)

  // Flood fill (`surfaceRegion`) paints exactly the (u1 - u0 - 1) × (v1 - v0 - 1) = 6 × 4 = 24 interior 29° tiles
  // and leaks ZERO 0° cells outside the angled walls!
  const region = surfaceRegion(state, ix, iy, GROUND_Z, 'bottom', undefined, undefined, interiorTarget)
  assert.equal(region.overLimit, false)
  assert.equal(region.cells.length, 0, 'corridor ceiling flood must not leak into 0° cells outside walls')
  assert.equal(region.groundFaces?.length, (u1 - u0 - 1) * (v1 - v0 - 1))
  for (const gf of region.groundFaces ?? []) {
    assert.equal(gf.face, 'bottom')
    assert.equal(gf.axis, axis)
    const [u, v] = axisAddress(axis, [gf.x, gf.y, GROUND_Z], true)
    assert.ok(u > u0 && u < u1 && v > v0 && v < v1, `tile (${u},${v}) leaked outside interior`)
  }

  // Commit flood fill and verify state.cells is completely untouched (native 0° cells untouched!).
  const filled = fillSurface(state, ix, iy, GROUND_Z, 'bottom', 'ceil.white', undefined, interiorTarget)
  assert.strictEqual(filled.cells, state.cells, 'painting derived groundFaces must not mutate state.cells')
  assert.equal(filled.groundFaces?.length, 24)
  assert.equal(groundFaceFinish(filled, interiorTarget), 'ceil.white')

  // Drag rectangle in 29° grid selects an exact 3 × 2 rectangle of interior tiles.
  const [cx1, cy1] = orientedCellCenter(...axisAddress(axis, [5, 3, GROUND_Z]).slice(0, 2), axis)
  const rect = groundFaceRectTargets(state, interiorTarget, [cx1, cy1])
  assert.equal(rect.overLimit, false)
  assert.deepEqual(rect.dims, [3, 2])
  assert.equal(rect.targets.length, 6)

  // Erase painted corridor tiles -> removes groundFaces cleanly.
  const erased = eraseGroundFaces(filled, region.groundFaces ?? [])
  assert.equal(erased.groundFaces, undefined)
  assert.equal(groundFaceFinish(erased, interiorTarget), DEFAULT_FINISH.bottom)
})

test('multi-angle B1 concourse (0° + 29° seam) partitions 0m ceiling cleanly and floods across the seam', () => {
  // Build a 0° wing on x ∈ [-8..0], y ∈ [-4..4] and join a 29° wing on the +X side at z = -5,
  // with an open seam between them (no separating wall along the seam).
  let cells = []
  for (let x = -8; x <= 0; x++) {
    for (let y = -4; y <= 4; y++) {
      cells.push({ x, y, z: -5, fill: 'solid' })
    }
  }
  const rotAdded = []
  for (let u = 0; u <= 8; u++) {
    for (let v = -3; v <= 3; v++) {
      const [x, y] = axisAddress(29, [u, v, -5])
      rotAdded.push(orientedCell(x, y, -5, 29))
    }
  }
  cells = orientAdded(cells, rotAdded)
  const state = makeBaseState(cells)

  const field = buildGroundFaceField(state.cells, state.modules)
  assert.ok(field?.bottom, 'expected bottom layer for 29° wing')

  // Verify exact area partition across all chunks overlapping the seam:
  // sum(derived 29° bottom tile mesh area) + sum(clipped 0° bottom mesh area) === count of plain 0° ground cells!
  const effective = withGround(state.cells, state.modules)
  const solid = buildSolidSet(effective)
  const planIdx = stationPlanIndex(effective)
  const groundCells = effective.filter((c) => c.z === GROUND_Z && c.fill === 'solid')
  const finMap = new Map()
  const gfFinMap = groundFaceFinishMap(state.groundFaces)

  let derivedArea = 0
  let plainZeroArea = 0
  let derivedHits = 0
  const byChunk = new Map()
  for (const c of groundCells) {
    const cx = Math.floor(c.x / CHUNK) * CHUNK
    const cy = Math.floor(c.y / CHUNK) * CHUNK
    const k = `${cx},${cy}`
    let entry = byChunk.get(k)
    if (!entry) byChunk.set(k, (entry = { cx, cy, cells: [] }))
    entry.cells.push(c)
  }
  for (const { cx, cy, cells: chunkCells } of byChunk.values()) {
    const emit = new Set(chunkCells.map((c) => packKey(c.x, c.y, c.z)))
    const ck = packKey(cx, cy, 0)
    const gfTiles = field.bottom.tilesByChunk.get(ck)
    const chunk = meshChunk(
      solid,
      finMap,
      cx,
      cy,
      GROUND_Z,
      GROUND_Z,
      emit,
      new Set(),
      chunkCells,
      new Map(),
      new Map(),
      new Map(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      planIdx,
      { field, finishes: gfFinMap, tiles: gfTiles },
    )
    for (const part of chunk.parts) {
      const pos = part.positions
      const norm = part.normals
      const idx = part.indices
      const hits = part.tileHits
      for (let t = 0; t < idx.length / 3; t++) {
        const i0 = idx[t * 3], i1 = idx[t * 3 + 1], i2 = idx[t * 3 + 2]
        // Only bottom-facing triangles (nz < -0.5)
        if (norm[i0 * 3 + 2] > -0.5) continue
        const area = triangleAreaXY(pos, i0, i1, i2)
        const hit = hits?.get(t)
        if (hit?.groundFace) {
          assert.equal(hit.groundFace.face, 'bottom')
          assert.equal(hit.groundFace.axis, 29)
          derivedArea += area
          derivedHits++
        } else {
          plainZeroArea += area
        }
      }
    }
  }
  assert.ok(derivedHits > 0, 'expected meshed derived 29° ground-face triangles')
  assert.ok(derivedArea > 20, `expected substantial 29° derived ceiling area, got ${derivedArea}`)
  assert.ok(
    Math.abs((derivedArea + plainZeroArea) - groundCells.length) < 1e-2,
    `watertight partition violated: derived=${derivedArea.toFixed(4)} + plain0=${plainZeroArea.toFixed(4)} vs groundCells=${groundCells.length}`,
  )

  // Flood fill starting from a 29° tile crosses the seam into the 0° ceiling cells!
  const [rx, ry] = axisAddress(29, [4, 0, GROUND_Z])
  const startGF = { face: 'bottom', axis: 29, x: rx, y: ry }
  const fromRot = surfaceRegion(state, rx, ry, GROUND_Z, 'bottom', 600, undefined, startGF)
  assert.ok((fromRot.groundFaces?.length ?? 0) > 20, 'flood must include 29° tiles')
  assert.ok(fromRot.cells.length > 20, 'flood must cross the seam into 0° ground cells')

  // And flood fill starting from a 0° cell crosses the seam into the 29° tiles!
  const fromZero = surfaceRegion(state, -4, 0, GROUND_Z, 'bottom', 600)
  assert.ok(fromZero.cells.length > 20, 'flood from 0° must include 0° cells')
  assert.ok((fromZero.groundFaces?.length ?? 0) > 20, 'flood from 0° must cross the seam into 29° tiles')
})

test('45° 1F room above 0m derives top ground-face tiles and floods without leaking to infinite street', () => {
  // 45° enclosed 1F room standing on z = 0 ground: walls at z = 1..4, roof slab at z = 5.
  const axis = 45
  const u0 = 0, u1 = 6, v0 = 0, v1 = 6
  const cells = makeOrientedRoom({
    axis,
    u0,
    u1,
    v0,
    v1,
    zFloor: 0,
    wallH: 4,
    withFloor: false,
    withWalls: true,
    withTopSlab: true,
    zTop: 5,
  })
  const state = makeBaseState(cells)
  const field = buildGroundFaceField(state.cells, state.modules)
  assert.ok(field?.top, 'expected top ground-face layer')
  assert.equal(field.bottom, null, 'nothing rotated below z = 0')

  const [ix, iy] = axisAddress(axis, [3, 3, GROUND_Z])
  const topTarget = { face: 'top', axis, x: ix, y: iy }
  const [wx, wy] = axisAddress(axis, [0, 3, GROUND_Z])
  const wallUnderTarget = { face: 'top', axis, x: wx, y: wy }

  assert.equal(groundFacePresent(state, topTarget), true)
  assert.equal(groundFacePresent(state, wallUnderTarget), false, 'tile under 1F wall is occluded')

  // Flood fill on `top` inside the 45° room paints all 5 × 5 = 25 interior floor tiles
  // over virtual 0m ground and NEVER leaks into the infinite 0° street!
  const region = surfaceRegion(state, ix, iy, GROUND_Z, 'top', undefined, undefined, topTarget)
  assert.equal(region.overLimit, false)
  assert.equal(region.cells.length, 0)
  assert.equal(region.groundFaces?.length, 25)

  const painted = fillSurface(state, ix, iy, GROUND_Z, 'top', 'floor.granite', undefined, topTarget)
  assert.strictEqual(painted.cells, state.cells, 'painting 0m top groundFaces leaves native 0° cells untouched')
  assert.equal(groundFaceFinish(painted, topTarget), 'floor.granite')

  // Also test walls-only 45° 1F enclosure (no z = 5 slab) via 2D interior enclosure fill!
  const wallsOnly = makeOrientedRoom({
    axis,
    u0,
    u1,
    v0,
    v1,
    zFloor: 0,
    wallH: 4,
    withFloor: false,
    withWalls: true,
    withTopSlab: false,
  })
  const wallsState = makeBaseState(wallsOnly)
  const wallsField = buildGroundFaceField(wallsState.cells, wallsState.modules)
  assert.ok(wallsField?.top, 'walls-only rotated enclosure must derive top layer')
  const wallsRegion = surfaceRegion(wallsState, ix, iy, GROUND_Z, 'top', undefined, undefined, topTarget)
  assert.equal(wallsRegion.groundFaces?.length, 25)

  // Also test rotated roof canopy above z = 0 with zero rotated cells!
  const roofMod = {
    id: 'r1',
    type: 'roof',
    x: 2,
    y: 2,
    z: 4,
    w: 4,
    d: 3,
    rot: 0,
    axis: 35,
    cfg: {},
  }
  const roofState = makeBaseState([], [roofMod])
  const roofField = buildGroundFaceField(roofState.cells, roofState.modules)
  assert.ok(roofField?.top, 'rotated roof module above z = 0 must derive top layer')
  assert.equal(roofField.top.tiles.length, 12)
})

test('3-orientation worst case: one 0m block simultaneously has 45° top, 29° bottom, and native 0° block', () => {
  const belowCells = makeOrientedRoom({ axis: 29, u0: -4, u1: 4, v0: -4, v1: 4, zFloor: -5, wallH: 4 })
  const aboveCells = makeOrientedRoom({
    axis: 45,
    u0: -4,
    u1: 4,
    v0: -4,
    v1: 4,
    zFloor: 0,
    wallH: 4,
    withFloor: false,
    withWalls: true,
    withTopSlab: true,
    zTop: 5,
  })
  const state = makeBaseState([...belowCells, ...aboveCells])
  const field = buildGroundFaceField(state.cells, state.modules)
  assert.ok(field?.bottom && field?.top, 'expected both bottom (29°) and top (45°) layers')

  // World point (1.5, 1.5) sits inside the native 0° ground block (1, 1, 0),
  // directly above the 29° B1 room and directly below the 45° 1F room!
  const botTile = groundFaceTileAtWorld(field.bottom, 1.5, 1.5)
  const topTile = groundFaceTileAtWorld(field.top, 1.5, 1.5)
  assert.ok(botTile && topTile)
  assert.equal(botTile.axis, 29)
  assert.equal(topTile.axis, 45)

  const botTarget = { face: 'bottom', axis: 29, x: botTile.x, y: botTile.y }
  const topTarget = { face: 'top', axis: 45, x: topTile.x, y: topTile.y }

  // Paint bottom (29°) and top (45°) independently; native 0° block at (0, 0, 0) stays untouched.
  let next = paintGroundFaces(state, [botTarget], 'ceil.white')
  next = paintGroundFaces(next, [topTarget], 'floor.granite')
  assert.equal(groundFaceFinish(next, botTarget), 'ceil.white')
  assert.equal(groundFaceFinish(next, topTarget), 'floor.granite')
  assert.equal(next.cells.some((c) => c.z === GROUND_Z), false, 'native 0° ground cells untouched')

  // Mesh the chunk containing (0, 0, 0) and verify top triangles carry axis=45 groundFace,
  // bottom triangles carry axis=29 groundFace, and world coordinates stay inside [0,1]×[0,1]
  // so CameraSystem.pick resolves native 0° cell [0, 0, 0] and place [0, 0, 1] for object placement!
  const effective = withGround(next.cells, next.modules)
  const solid = buildSolidSet(effective)
  const planIdx = stationPlanIndex(effective)
  const chunkCells = effective.filter(
    (c) => c.z === GROUND_Z && c.fill === 'solid' && c.x >= 0 && c.x < CHUNK && c.y >= 0 && c.y < CHUNK,
  )
  const emit = new Set(chunkCells.map((c) => packKey(c.x, c.y, c.z)))
  const ck = packKey(0, 0, 0)
  const gfTiles = [
    ...(field.bottom.tilesByChunk.get(ck) ?? []),
    ...(field.top.tilesByChunk.get(ck) ?? []),
  ]
  const chunk = meshChunk(
    solid,
    new Map(),
    0,
    0,
    GROUND_Z,
    GROUND_Z,
    emit,
    new Set(),
    chunkCells,
    new Map(),
    new Map(),
    new Map(),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    planIdx,
    { field, finishes: groundFaceFinishMap(next.groundFaces), tiles: gfTiles },
  )
  let sawTop45 = false
  let sawBot29 = false
  for (const part of chunk.parts) {
    if (!part.tileHits) continue
    for (const hit of part.tileHits.values()) {
      if (hit.groundFace?.face === 'top' && hit.groundFace.axis === 45 &&
          hit.groundFace.x === topTile.x && hit.groundFace.y === topTile.y) {
        sawTop45 = true
      }
      if (hit.groundFace?.face === 'bottom' && hit.groundFace.axis === 29 &&
          hit.groundFace.x === botTile.x && hit.groundFace.y === botTile.y) {
        sawBot29 = true
      }
    }
  }
  assert.equal(sawTop45, true, 'expected meshed top tile at 45°')
  assert.equal(sawBot29, true, 'expected meshed bottom tile at 29°')

  // Placing a native 0° block on top of (1, 1, 0) at (1, 1, 1) still works natively at 0°!
  const withObjCells = addCells(next.cells, [[1, 1, 1]], next.modules, 0).cells
  const placed = withObjCells.find((c) => c.x === 1 && c.y === 1 && c.z === 1)
  assert.ok(placed && !placed.axis && !placed.plan, 'object/block placed on 0m ground retains native 0°')
})

test('legacy painted-ground inheritance, erase override, JSON round-trip, cosmetic & retention invariants', () => {
  const axis = 29
  const belowCells = makeOrientedRoom({ axis, u0: 0, u1: 5, v0: 0, v1: 5, zFloor: -5, wallH: 4 })
  const field0 = buildGroundFaceField(belowCells, [])
  const [ix, iy] = axisAddress(axis, [2, 2, GROUND_Z])
  const target = { face: 'bottom', axis, x: ix, y: iy }
  const tile = field0.bottom.byKey.get(groundFaceKey('bottom', axis, ix, iy))
  assert.ok(tile)

  // Author a legacy 0° painted-ground cell underneath the derived tile's centroid.
  const gx = Math.floor(tile.cx), gy = Math.floor(tile.cy)
  const legacyCell = {
    x: gx,
    y: gy,
    z: GROUND_Z,
    fill: 'solid',
    zone: 'outside',
    tags: [PAINTED_GROUND],
    finish: { bottom: 'ceil.white' },
  }
  const state = makeBaseState([...belowCells, legacyCell])

  // Without explicit groundFaces, derived tile inherits legacy 0° finish.
  assert.equal(groundFaceFinish(state, target), 'ceil.white')

  // Erasing the derived tile writes an explicit bare-concrete override without touching the legacy 0° cell.
  const erased = eraseGroundFaces(state, [target])
  assert.equal(groundFaceFinish(erased, target), DEFAULT_FINISH.bottom)
  assert.equal(
    erased.cells.find((c) => c.x === gx && c.y === gy && c.z === GROUND_Z)?.finish?.bottom,
    'ceil.white',
    'erasing derived tile must not mutate legacy 0° cell',
  )

  // Painting with a custom tinted finish: check finishesInUse, cosmetic edit, module retention, JSON round-trip.
  const customFin = customFinishId('wall.enamel', 0x33aa77)
  const painted = paintGroundFaces(state, [target], customFin)
  const beforeData = toData(state)
  const afterData = toData(painted)
  assert.equal(isCosmeticStationEdit(beforeData, afterData), true)
  assert.equal(canRetainPaintedModules(beforeData, afterData), true)
  assert.equal(finishesInUse(afterData).has(customFin), true)

  const json = serialize(painted)
  const parsed = parse(json)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.state.groundFaces, afterData.groundFaces)
})

test('PaintTool and PickTool support hit.groundFace single click, erase, flood fill, and eyedropper', () => {
  const axis = 29
  const belowCells = makeOrientedRoom({ axis, u0: 0, u1: 5, v0: 0, v1: 5, zFloor: -5, wallH: 4 })
  const state = makeBaseState(belowCells)
  useStore.setState({
    station: state,
    tool: 'paint',
    paintMode: 'single',
    paintBaseMode: 'single',
    paintFinish: 'ceil.white',
  })

  const [ix, iy] = axisAddress(axis, [2, 2, GROUND_Z])
  const [wx, wy] = orientedCellCenter(ix, iy, axis)
  const gf = { face: 'bottom', axis, x: ix, y: iy }
  const hit = {
    cell: [Math.floor(wx), Math.floor(wy), GROUND_Z],
    place: [Math.floor(wx), Math.floor(wy), -1],
    normal: [0, 0, -1],
    solid: true,
    point: [wx, wy, 0],
    groundFace: gf,
  }

  let ghostCalls = []
  const fakeScene = {
    setFaceGhost: (cells, face, colour, lift, groundFaces) => ghostCalls.push({ cells, face, colour, groundFaces }),
    appendFaceGhost: (cells, face, colour, lift, groundFaces) => ghostCalls.push({ cells, face, colour, groundFaces }),
    clearFaceGhost: () => {},
    setModulePreview: () => {},
    setCursor: () => {},
    setGhost: () => {},
    setHoverHighlight: () => {},
  }
  const paintRef = { current: null }
  const ctx = {
    scene: () => fakeScene,
    solids: () => new Set(),
    thins: () => new Map(),
    pickModule: () => null,
    paint: paintRef,
  }
  const paintTool = new PaintTool(ctx)
  const info = (button = 0) => ({
    button,
    clientX: 100,
    clientY: 100,
    pointerType: 'mouse',
    hit,
    preventDefault: () => {},
  })

  // Single-tile hover & click
  paintTool.onMove(info(0))
  assert.ok(ghostCalls.some((c) => c.groundFaces?.length === 1 && c.groundFaces[0].axis === 29))
  paintTool.onDown(info(0))
  paintTool.onUp(info(0))
  assert.equal(groundFaceFinish(useStore.getState().station, gf), 'ceil.white')

  // PickTool eyedropper lifts the painted ground-face finish
  useStore.setState({ tool: 'pick', paintFinish: 'floor.concrete' })
  const pickTool = new PickTool(ctx)
  pickTool.onDown(info(0))
  assert.equal(useStore.getState().paintFinish, 'ceil.white')

  // Flood fill (`surface`) paints all 4 × 4 = 16 interior tiles
  useStore.setState({ tool: 'paint', paintMode: 'surface', paintFinish: 'floor.granite' })
  paintTool.onDown(info(0))
  paintTool.onUp(info(0))
  assert.equal(useStore.getState().station.groundFaces?.length, 16)

  // Right-click erase resets the clicked tile back to default concrete
  paintTool.onDown(info(2))
  paintTool.onUp(info(2))
  assert.equal(groundFaceFinish(useStore.getState().station, gf), DEFAULT_FINISH.bottom)
})

test('ChunkSystem incrementally updates groundFaces edits and GhostSystem builds clipped previews', () => {
  const axis = 29
  const belowCells = makeOrientedRoom({ axis, u0: 0, u1: 5, v0: 0, v1: 5, zFloor: -5, wallH: 4 })
  const state = makeBaseState(belowCells)
  const sharedMat = new THREE.MeshStandardMaterial()
  const builtFinishes = new Set()
  const ctx = new SceneContextData(
    new THREE.Scene(),
    {
      finish: (id) => { builtFinishes.add(id); return sharedMat },
      chunkFinish: (id) => { builtFinishes.add(id); return sharedMat },
      outline: sharedMat,
      retain: () => {},
      dispose: () => {},
    },
    {},
    { load: async () => {}, get: () => null, dispose: () => {} },
    null,
  )
  const chunks = new ChunkSystem(ctx)
  const ghost = new GhostSystem(ctx)

  const data0 = toData(state)
  chunks.prepareStation(data0)
  chunks.meshStation(false)
  const initialVisits = chunks.meshedCellVisits
  assert.ok(chunks.chunkMeshes.length > 0)
  const nonGround0 = chunks.chunkMeshes.filter((m) => !m.userData.ground)
  builtFinishes.clear()

  const [ix, iy] = axisAddress(axis, [2, 2, GROUND_Z])
  const gf = { face: 'bottom', axis, x: ix, y: iy }
  const data1 = toData(paintGroundFaces(state, [gf], 'ceil.white'))
  chunks.prepareStation(data1)
  chunks.meshStation(false)
  assert.ok(chunks.meshedCellVisits > 0 && chunks.meshedCellVisits < initialVisits, 'groundFaces paint incrementally remeshes affected ground chunk only')
  assert.ok(nonGround0.every((m) => chunks.retainedLevelMeshes.has(m)), 'groundFaces paint retains all non-ground meshes')
  assert.equal(builtFinishes.has('ceil.white'), true, 'rebuilt ground chunk includes ceil.white part')

  // GhostSystem draws ground-face preview geometry without error.
  ghost.setFaceGhost([], 'bottom', 0x44aaff, false, [gf])
  ghost.clearFaceGhost()
})

test('Tianhe Park rotated save derives 29° B1 ceiling tiles cleanly (when local save exists)', (t) => {
  const path = 'C:/Users/ericp/Downloads/天河公园.metro.json'
  if (!existsSync(path)) {
    t.skip('local Tianhe Park save not present')
    return
  }
  const parsed = parse(readFileSync(path, 'utf8'))
  assert.equal(parsed.ok, true)
  const data = toData(parsed.state)
  const t0 = performance.now()
  const field = buildGroundFaceField(data.cells, data.modules, data.floors, data.levelBase, data.storeyHeight)
  const elapsed = performance.now() - t0
  assert.ok(field?.bottom, 'Tianhe Park rotated save must derive bottom layer')
  assert.ok(field.bottom.tiles.length > 5000, `expected >5000 29° ceiling tiles, got ${field.bottom.tiles.length}`)
  assert.ok(elapsed < 3000, `buildGroundFaceField took ${elapsed.toFixed(1)} ms`)
})
