import assert from 'node:assert/strict'
import test from 'node:test'
import { axisAddress, axisTile, orientedCell } from '../src/sim/blockAxis.ts'
import { cellWorldPolygons, polygonArea, polygonBounds } from '../src/sim/blockPlans.ts'
import { buildGraph } from '../src/sim/station.ts'
import { ZONE_INDEX } from '../src/sim/zones.ts'
import {
  buildZoneTileIndex,
  clipBrushTilesToFloors,
  effectiveZoneAtPoint,
  intersectConvex,
  resolveZoneOverlayPolygons,
} from '../src/sim/zoneTiles.ts'
import {
  cellKey,
  eraseOrientedZoneTiles,
  paintOrientedZoneTiles,
  toData,
  toState,
  zoneFloorKeys,
  zoneMapFloorsAt,
  zoneRegionLabels,
} from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { isZoneMetadataOnlyEdit } from '../src/render/retainPaintedModules.ts'
import { useStore } from '../src/app/store.ts'
import { ZoneTool } from '../src/app/tools/ZoneTool.ts'

/** Build a 10×10 concourse floor at z = -6 in the given build orientation (axis degrees). */
function rotatedFloorStation(axis = 30, z = -6, initialZone) {
  const cells = []
  for (let u = 0; u < 10; u++) {
    for (let v = 0; v < 10; v++) {
      const [x, y] = axis ? axisAddress(axis, [u, v, z]) : [u, v]
      const c = orientedCell(x, y, z, axis)
      if (initialZone) c.zone = initialZone
      cells.push(c)
    }
  }
  return toState({
    name: 'Oriented Zone Test',
    seed: 1,
    cells,
    modules: [],
    lines: [],
  })
}

test('0° zones cleanly separate a 30° rotated floor along a horizontal fence line', () => {
  const z = -6
  let st = rotatedFloorStation(30, z)
  const floorsBefore = zoneMapFloorsAt(st.cells, z)
  const floorArea = floorsBefore.reduce(
    (sum, c) => sum + cellWorldPolygons(c).reduce((s, p) => s + polygonArea(p), 0),
    0,
  )

  // Paint 0° unpaid (green) for y in [6..12], and 0° paid (blue) for y in [-2..4],
  // leaving row y = 5 for a 0° horizontal fence.
  const unpaidTiles = []
  const paidTiles = []
  for (let x = -6; x <= 14; x++) {
    for (let y = 6; y <= 14; y++) unpaidTiles.push([x, y, z])
    for (let y = -4; y <= 4; y++) paidTiles.push([x, y, z])
  }
  st = paintOrientedZoneTiles(st, unpaidTiles, 0, 'unpaid')
  st = paintOrientedZoneTiles(st, paidTiles, 0, 'paid')

  assert.ok((st.zoneTiles?.length ?? 0) > 0, 'cross-orientation paint creates sparse zoneTiles')

  const resolved = resolveZoneOverlayPolygons(zoneMapFloorsAt(st.cells, z), st.zoneTiles, st.modules)
  assert.ok(resolved && resolved.length > 0, 'resolved overlay polygons generated')

  // Total resolved area matches total walkable floor area (watertight, no overhang, no double-count).
  const resolvedArea = resolved.reduce((sum, item) => sum + polygonArea(item.poly), 0)
  assert.ok(Math.abs(resolvedArea - floorArea) < 1e-4, `area ${resolvedArea} should match floorArea ${floorArea}`)

  // Every green (unpaid) polygon stays strictly y >= 6 - eps; every blue (paid) stays strictly y <= 5 + eps.
  let greenCount = 0
  let blueCount = 0
  for (const item of resolved) {
    const [, y0, , y1] = polygonBounds(item.poly)
    if (item.display === ZONE_INDEX.unpaid) {
      greenCount++
      assert.ok(y0 >= 6 - 1e-6, `unpaid polygon leaked below fence: y0=${y0}`)
    } else if (item.display === ZONE_INDEX.paid) {
      blueCount++
      assert.ok(y1 <= 5 + 1e-6, `paid polygon leaked above fence: y1=${y1}`)
    }
  }
  assert.ok(greenCount > 0 && blueCount > 0, 'both unpaid and paid regions are present')

  // No two resolved polygons overlap with positive area.
  for (let i = 0; i < resolved.length; i++) {
    for (let j = i + 1; j < resolved.length; j++) {
      const inter = intersectConvex(resolved[i].poly, resolved[j].poly)
      assert.equal(inter, null, `resolved polygons ${i} and ${j} must not overlap`)
    }
  }

  // Walk graph assigns the painted 0° zones to nodes on each side of the fence.
  const graph = buildGraph(toData(st))
  let unpaidNodes = 0
  let paidNodes = 0
  for (let i = 0; i < graph.nodeCount; i++) {
    if (graph.nodeZ[i] !== z + 1) continue
    if (graph.nodeY[i] >= 6.01 && graph.nodeZone[i] === ZONE_INDEX.unpaid) unpaidNodes++
    if (graph.nodeY[i] <= 4.99 && graph.nodeZone[i] === ZONE_INDEX.paid) paidNodes++
  }
  assert.ok(unpaidNodes > 0, 'walk nodes above fence read unpaid')
  assert.ok(paidNodes > 0, 'walk nodes below fence read paid')

  // Labels reflect the painted oriented zones.
  const labels = zoneRegionLabels(zoneMapFloorsAt(st.cells, z), st.modules, st.zoneTiles)
  assert.ok(labels.some((l) => l.zone === ZONE_INDEX.unpaid), 'unpaid region gets a label')
  assert.ok(labels.some((l) => l.zone === ZONE_INDEX.paid), 'paid region gets a label')
})

test('same-orientation zone paint writes directly to cells without creating zoneTiles', () => {
  const z = -6
  let st = rotatedFloorStation(30, z)
  const target = [st.cells[0].x, st.cells[0].y, z]
  st = paintOrientedZoneTiles(st, [target], 30, 'paid')
  assert.equal(st.zoneTiles, undefined, 'same-axis 1-to-1 paint does not allocate zoneTiles')
  assert.equal(st.cells[0].zone, 'paid')
})

test('painting in a second orientation clips/overrides earlier zoneTiles and save round-trips', () => {
  const z = -6
  let st = rotatedFloorStation(30, z)
  const dataBefore = toData(st)

  // Paint 0° unpaid over a central strip, then paint 30° store over one rotated cell inside it.
  const zeroTiles = []
  for (let x = -2; x <= 8; x++) {
    for (let y = 2; y <= 8; y++) zeroTiles.push([x, y, z])
  }
  st = paintOrientedZoneTiles(st, zeroTiles, 0, 'unpaid')
  assert.equal(isZoneMetadataOnlyEdit(dataBefore, toData(st)), true, 'zoneTiles-only edit is metadata-only')

  const sampleCell = st.cells.find((c) => {
    const cx = c.x + (c.plan[0] + c.plan[4]) * 0.5
    const cy = c.y + (c.plan[1] + c.plan[5]) * 0.5
    return cx > 2 && cx < 6 && cy > 4 && cy < 7
  })
  assert.ok(sampleCell, 'found interior 30° floor cell')
  st = paintOrientedZoneTiles(st, [[sampleCell.x, sampleCell.y, z]], 30, 'store')

  const cx = sampleCell.x + (sampleCell.plan[0] + sampleCell.plan[4]) * 0.5
  const cy = sampleCell.y + (sampleCell.plan[1] + sampleCell.plan[5]) * 0.5
  const idx = buildZoneTileIndex(st.zoneTiles)
  const top = idx.topAt(cx, cy, z)
  assert.equal(top?.axis, 30)
  assert.equal(top?.room, 'store')

  // Save/load round-trip preserves zoneTiles.
  const saved = serialize(st, new Date('2027-01-01T00:00:00Z'), z, 0)
  const parsed = parse(saved)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.state.zoneTiles, st.zoneTiles)
})

test('erasing in 0° carves a crisp unzoned strip out of a 30°-painted floor', () => {
  const z = -6
  let st = rotatedFloorStation(30, z, 'paid')
  const eraseTiles = []
  for (let x = -4; x <= 12; x++) eraseTiles.push([x, 5, z])
  st = eraseOrientedZoneTiles(st, eraseTiles, 0)

  const idx = buildZoneTileIndex(st.zoneTiles)
  assert.ok(idx, 'erasing cross-orientation painted floor writes none ZoneTiles')
  const sample = st.cells.find((c) => {
    const cy = c.y + (c.plan[1] + c.plan[5]) * 0.5
    return cy > 5.1 && cy < 5.9
  })
  assert.ok(sample)
  const cx = sample.x + (sample.plan[0] + sample.plan[4]) * 0.5
  const cy = sample.y + (sample.plan[1] + sample.plan[5]) * 0.5
  assert.equal(effectiveZoneAtPoint(idx, cx, cy, z, sample.zone), 'none')
})

test('ZoneTool follows current buildAxis instead of the floor block orientation', () => {
  const z = -6
  const st = rotatedFloorStation(30, z)
  useStore.setState({
    station: st,
    activeZ: z,
    tool: 'zone',
    zoneBrush: 'unpaid',
    buildAxis: 0,
  })
  let lastPolys = null
  const mockScene = {
    setGhost() {},
    setFaceGhost() {},
    setPolygonFaceGhost(polys) { lastPolys = polys },
    clearFaceGhost() { lastPolys = null },
    setModulePreview() {},
    setCursor() {},
  }
  const floors = zoneFloorKeys(st.cells)
  const ctx = {
    scene: () => mockScene,
    pick: () => null,
    pickModule: () => null,
    facing: () => undefined,
    solids: () => new Set(),
    floors: () => floors,
    thins: () => new Map(),
    hover: { current: null },
    drag: { current: null },
    paint: { current: null },
    zoneDrag: { current: null },
    showMeasure() {},
    clearMeasure() {},
  }
  const tool = new ZoneTool(ctx)
  const targetCell = st.cells[Math.floor(st.cells.length / 2)]
  const wx = targetCell.x + (targetCell.plan[0] + targetCell.plan[4]) * 0.5
  const wy = targetCell.y + (targetCell.plan[1] + targetCell.plan[5]) * 0.5
  const hit = {
    cell: [targetCell.x, targetCell.y, z],
    place: [targetCell.x, targetCell.y, z + 1],
    solid: true,
    normal: [0, 0, 1],
    point: [wx, wy, z + 1],
  }

  tool.onMove({ clientX: 100, clientY: 100, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
  assert.ok(lastPolys && lastPolys.length > 0, 'hover preview emits clipped 0° polygons on 30° floor')
  for (const item of lastPolys) {
    const [x0, y0, x1, y1] = polygonBounds(item.poly)
    assert.ok(x0 >= Math.floor(wx) - 1e-6 && x1 <= Math.floor(wx) + 1 + 1e-6)
    assert.ok(y0 >= Math.floor(wy) - 1e-6 && y1 <= Math.floor(wy) + 1 + 1e-6)
  }

  tool.onDown({ clientX: 100, clientY: 100, button: 0, buttons: 1, shiftKey: false, hit, preventDefault() {} })
  tool.onUp({ clientX: 100, clientY: 100, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
  const committed = useStore.getState().station
  assert.ok(committed.zoneTiles && committed.zoneTiles.length === 1)
  assert.equal(committed.zoneTiles[0].axis, 0)
  assert.equal(committed.zoneTiles[0].x, Math.floor(wx))
  assert.equal(committed.zoneTiles[0].y, Math.floor(wy))
  assert.equal(committed.zoneTiles[0].zone, 'unpaid')
})
