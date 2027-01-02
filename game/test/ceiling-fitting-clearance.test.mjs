import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blockReason,
  ceilingHungDrop,
  ceilingMountMissing,
  equipmentBlockingCell,
  equipmentReason,
  flatRoofUnderside,
  hangCeilingLocal,
  hungCeilingAim,
  moduleBlockedCells,
  moduleEnvelope,
  placementBlocked,
  placementColliders,
  reconcileCeilingAfterEdit,
  reconcileCeilingModules,
  resolveCeilingMount,
  topBlockOver,
  topBlockZ,
} from '../src/sim/placement.ts'
import { blockIndex } from '../src/sim/blockIndex.ts'
import { lightCeilingZ } from '../src/sim/lights.ts'
import { hangerLiftFor, hangerSupports } from '../src/sim/hangers.ts'
import { moduleAim } from '../src/app/tools/moduleAim.ts'
import { removeCells, toState } from '../src/build/model.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { useStore } from '../src/app/store.ts'

const light = (x, y, z, cfg = {}) => ({
  id: `light-${x}-${y}-${z}`,
  type: 'light',
  x, y, z, rot: 0,
  cfg: { variant: 'circular', ...cfg },
})

const solid = (x, y, z, tags) => (tags ? { x, y, z, fill: 'solid', tags } : { x, y, z, fill: 'solid' })

test('a ceiling fitting hangs from the block over its own cell, not the nominal storey line', () => {
  // The fitting sits in the room under a slab at z = 3; the saved record has no
  // `ceilingAnchored` because the slab was built after it (or the save predates
  // the field). Rendering already reads the real underside, so the collision box
  // must do the same: it reserves the fitting's own cell, never the top cell of
  // the storey five metres up.
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 0, y: 0, z: 3, fill: 'solid' },
  ]
  const fitting = light(0, 0, 2)
  const modules = [fitting]
  assert.equal(topBlockOver(cells, fitting, modules), true)
  const box = moduleEnvelope(fitting, modules, cells)
  assert.ok(box)
  assert.equal(box.z1, 3, 'the slab above is its ceiling')
  assert.equal(box.z0, 3 - 0.08)

  const level = blockIndex(cells, modules)
  assert.equal(blockReason(cells, modules, 0, 0, 2, level).reason, 'equipment',
    'a block may not share the fitting’s own cell')
  assert.equal(blockReason(cells, modules, 0, 0, 6, level).ok, true,
    'the top cell of the storey is the next room, not the fitting’s')
  assert.equal(moduleBlockedCells(modules, 6, cells).has('0,0,6'), false)
})

test('a fitting with no real support still reads the nominal storey line', () => {
  // Nothing over the cell: `lightCeilingZ` is the only line there is, so the body
  // reserves the top cell the model draws it in — the long-standing reservation.
  const cells = [{ x: 0, y: 0, z: 0, fill: 'solid' }]
  const fitting = light(0, 0, 2)
  const modules = [fitting]
  assert.equal(topBlockOver(cells, fitting, modules), false)
  const box = moduleEnvelope(fitting, modules, cells)
  assert.ok(box)
  assert.equal(box.z1, lightCeilingZ(fitting))
  assert.equal(moduleBlockedCells(modules, 6, cells).has('0,0,6'), true)
  assert.equal(blockReason(cells, modules, 0, 0, 6).reason, 'equipment')
})

test('the saved flag still anchors a fitting when no grid is available', () => {
  const anchored = { ...light(0, 0, 2), ceilingAnchored: true }
  const box = moduleEnvelope(anchored, [])
  assert.ok(box)
  assert.equal(box.z1, 3, 'without cells the saved flag is the only answer')
})

test('stale ceilingAnchored=false on signs, clocks, TVs, CCTV and monitors still reserves below the ceiling, never the storey above', () => {
  const cells = [solid(14, -15, 1), solid(14, -15, 6)]
  const families = [
    { id: 'sign-ceiling-587', type: 'sign', x: 14, y: -15, z: 5, rot: 0, cfg: { mount: 'ceiling', front: [], back: [] } },
    { id: 'clock-584', type: 'clock', x: 14, y: -15, z: 5, rot: 0, cfg: {} },
    { id: 'tv-587', type: 'tv', x: 14, y: -15, z: 5, rot: 0, cfg: {} },
    { id: 'cctv-ptz-592', type: 'cctv', x: 14, y: -15, z: 5, rot: 0, cfg: { variant: 'ptz' } },
    { id: 'monitor-588', type: 'monitor', x: 14, y: -15, z: 5, rot: 0, w: 1, cfg: { mount: 'ceiling' } },
  ]
  for (const mod of families) {
    const modules = [mod]
    const box = moduleEnvelope(mod, modules, cells)
    assert.ok(box, mod.id)
    assert.equal(box.z0, 6 - ceilingHungDrop(mod), `${mod.id} reserves below the z=6 ceiling`)
    assert.equal(box.z1, 6, `${mod.id} stops at the z=6 ceiling`)
    const level = blockIndex(cells, modules)
    for (const above of [6, 7, 8, 9]) {
      assert.equal(blockReason(cells, modules, 14, -15, above, level).ok, true, `${mod.id} must not block storey above at z=${above}`)
      assert.equal(moduleBlockedCells(modules, above, cells).has(`14,-15,${above}`), false, `${mod.id} blocked set at z=${above}`)
    }
    const under = blockReason(cells, modules, 14, -15, 5, level)
    assert.equal(under.reason, 'equipment', `${mod.id} blocks cell directly below ceiling`)
    assert.deepEqual(under.blockers.map((b) => b.id), [mod.id])
    // Another ceiling piece at the same real ceiling collides properly instead of passing through.
    const rival = { id: 'rival', type: 'clock', x: 14, y: -15, z: 5, rot: 0, ceilingAnchored: true, cfg: {} }
    assert.equal(placementBlocked(modules, rival, cells), true, `${mod.id} collides with rival on the same ceiling`)
  }
})

test('a ceiling piece saved at a floor anchor below its real ceiling leaves no phantom occupied anchor cell', () => {
  // Mirrors sign-ceiling-582 at (21,-2,1) with real ceiling at z = 6.
  const cells = [solid(21, -2, 1), solid(21, -2, 6)]
  const sign = { id: 'sign-ceiling-582', type: 'sign', x: 21, y: -2, z: 1, rot: 0, cfg: { mount: 'ceiling', front: [], back: [] } }
  const modules = [sign]
  const box = moduleEnvelope(sign, modules, cells)
  assert.deepEqual([box.z0, box.z1], [6 - ceilingHungDrop(sign), 6])
  const level = blockIndex(cells, modules)
  assert.equal(moduleBlockedCells(modules, 1, cells).has('21,-2,1'), false, 'raw floor anchor cell must not be phantom-blocked')
  assert.equal(blockReason(cells, modules, 21, -2, 1, level).ok, true)
  const topAir = blockReason(cells, modules, 21, -2, 5, level)
  assert.equal(topAir.reason, 'equipment')
  assert.deepEqual(topAir.blockers.map((b) => b.id), ['sign-ceiling-582'])
  assert.deepEqual(equipmentBlockingCell(modules, 21, -2, 5, cells).map((b) => b.id), ['sign-ceiling-582'])
})

test('a hanger-mounted ceiling piece reserves beneath its crossbar and never creates a phantom floor anchor', () => {
  const cells = [solid(4, -1, 11), solid(4, 3, 17), solid(4, -4, 17)]
  const hanger = { id: 'hanger-roof-249', type: 'hanger', x: 4, y: 3, z: 11, rot: 3, w: 8, cfg: { mount: 'roof' } }
  const sign = { id: 'sign-ceiling-254', type: 'sign', x: 4, y: -1, z: 11, rot: 3, cfg: { mount: 'ceiling', front: [], back: [] } }
  const modules = [hanger, sign]
  assert.equal(resolveCeilingMount(sign, cells, modules).ceiling, 15.8)
  const box = moduleEnvelope(sign, modules, cells)
  assert.deepEqual([box.z0, box.z1], [15.8 - ceilingHungDrop(sign), 15.8])
  assert.equal(moduleBlockedCells(modules, 11, cells).has('4,-1,11'), false, 'no phantom anchor cell at hanger.z=11')
  assert.equal(blockReason(cells, modules, 4, -1, 15).reason, 'equipment')
  assert.deepEqual(equipmentBlockingCell(modules, 4, -1, 15, cells).map((b) => b.id), ['hanger-roof-249', 'sign-ceiling-254'])
  assert.deepEqual(equipmentBlockingCell(modules, 4, -1, 14, cells).map((b) => b.id), ['sign-ceiling-254'])
})

test('ceilingAnchored=true stays at its authored height even when a higher slab exists above', () => {
  const cells = [solid(118, 1, -20), solid(118, 1, -16), solid(118, 1, -15)]
  const monitor = {
    id: 'monitor-ceiling-730',
    type: 'monitor',
    x: 118, y: 1, z: -20, rot: 0, w: 1,
    ceilingAnchored: true,
    cfg: { mount: 'ceiling' },
  }
  const modules = [monitor]
  assert.equal(hangCeilingLocal(monitor, cells, modules), 0, 'authored ceilingAnchored stays at m.z + 1 instead of jumping up to z=-16')
  assert.equal(resolveCeilingMount(monitor, cells, modules).support, 'authored-anchor')
  const box = moduleEnvelope(monitor, modules, cells)
  assert.deepEqual([box.z0, box.z1], [-19 - ceilingHungDrop(monitor), -19])
  assert.equal(moduleBlockedCells(modules, -17, cells).has('118,1,-17'), false)
  assert.equal(moduleBlockedCells(modules, -20, cells).has('118,1,-20'), true)
})

test('ceiling fittings under rectangular and round tunnel undersides stay anchored to track.z - 1', () => {
  const cells = [solid(15, -107, -15), solid(15, -107, -6, ['suspended-ceiling']), solid(3, -101, -15), solid(3, -101, -5)]
  const rectTunnel = { id: 'track-rect', type: 'track', x: 14, y: -98, z: -10, w: 16, d: 3, rot: 3, cfg: { line: '11', dir: 'down', power: 'catenary', tunnel: true } }
  const roundTunnel = { id: 'track-round', type: 'track', x: 2, y: -150, z: -10, w: 64, d: 3, rot: 1, cfg: { line: '21', dir: 'up', power: 'third-rail', tunnel: true, tunnelLining: 'round' } }
  const underRect = { id: 'cctv-rect', type: 'cctv', x: 15, y: -107, z: -12, rot: 0, ceilingAnchored: true, cfg: {} }
  const underRoundShoulder = { id: 'cctv-shoulder', type: 'cctv', x: 3, y: -101, z: -12, rot: 0, ceilingAnchored: true, cfg: {} }
  const modules = [rectTunnel, roundTunnel, underRect, underRoundShoulder]
  for (const mod of [underRect, underRoundShoulder]) {
    assert.equal(topBlockOver(cells, mod, modules), true, `${mod.id} sees the tunnel underside at z=-11`)
    assert.equal(resolveCeilingMount(mod, cells, modules).ceiling, -11, `${mod.id} stays below the tunnel, never inside it`)
    assert.equal(reconcileCeilingModules(cells, modules).find((m) => m.id === mod.id).z, -12)
  }
})

test('cell edits and commit reconcile stale ceiling anchors without teleporting open-sky fixtures', () => {
  const previous = useStore.getState()
  try {
    // 1. Adding a slab above a floor-saved sign re-anchors it to ceiling - 1 with ceilingAnchored: true.
    const floorSign = { id: 'sign-floor', type: 'sign', x: 4, y: 4, z: 1, rot: 0, cfg: { mount: 'ceiling', front: [], back: [] } }
    const start = toState({ ...emptyStation(), cells: [solid(4, 4, 1)], modules: [floorSign] })
    useStore.setState({ station: start, past: [], future: [] })
    useStore.getState().commit({ ...start, cells: [...start.cells, solid(4, 4, 6)] })
    const afterAdd = useStore.getState().station.modules[0]
    assert.equal(afterAdd.z, 5)
    assert.equal(afterAdd.ceilingAnchored, true)

    // 2. Deleting a suspended ceiling under a higher slab keeps the hung prop at the same position.
    const withHigher = {
      ...useStore.getState().station,
      cells: [solid(4, 4, 1), solid(4, 4, 6, ['suspended-ceiling']), solid(4, 4, 11)],
      modules: [
        { ...floorSign, z: 5, ceilingAnchored: true },
        { id: 'light-hung', type: 'light', x: 4, y: 4, z: 5, rot: 0, ceilingAnchored: true, cfg: { variant: 'rectangular' } },
        // Legacy stale ceilingAnchored=false directly under the deleted suspended ceiling also stays in place.
        { id: 'tv-legacy-hung', type: 'tv', x: 4, y: 4, z: 5, rot: 0, cfg: {} },
      ],
    }
    const afterRemove = removeCells(withHigher, [[4, 4, 6]])
    for (const id of ['sign-floor', 'light-hung', 'tv-legacy-hung']) {
      const m = afterRemove.modules.find((mod) => mod.id === id)
      assert.equal(m.z, 5, `${id} must stay at z=5 when suspended ceiling is deleted`)
      assert.equal(m.ceilingAnchored, true, `${id} keeps ceilingAnchored=true`)
      assert.equal(resolveCeilingMount(m, afterRemove.cells, afterRemove.modules).ceiling, 6, `${id} stays at ceiling=6`)
      assert.equal(hangCeilingLocal(m, afterRemove.cells, afterRemove.modules), 0, `${id} local height stays 0`)
    }

    // 3. Deleting the remaining higher slab also leaves the fixture at its height.
    const openSky = removeCells(afterRemove, [[4, 4, 11]])
    assert.equal(openSky.modules.find((m) => m.id === 'sign-floor').z, 5)
    assert.equal(openSky.modules.find((m) => m.id === 'sign-floor').ceilingAnchored, true)

    // 4. Reconciling a stale-true hanger prop clears ceilingAnchored while keeping hanger.z.
    const hanger = { id: 'h1', type: 'hanger', x: 4, y: 4, z: 1, rot: 0, w: 4, cfg: { mount: 'post' } }
    const staleHangerTv = { id: 'tv-1', type: 'tv', x: 5, y: 4, z: 1, rot: 0, ceilingAnchored: true, cfg: {} }
    const rec = reconcileCeilingAfterEdit([solid(4, 4, 1)], [solid(4, 4, 1)], [], [hanger, staleHangerTv])
    const fixedTv = rec.find((m) => m.id === 'tv-1')
    assert.equal(fixedTv.z, 1)
    assert.equal(fixedTv.ceilingAnchored, undefined)
  } finally {
    useStore.setState({ station: previous.station, past: previous.past, future: previous.future })
  }
})

test('elevated roofs and wall-mounted pieces leave no phantom occupied anchor cell at m.z', () => {
  // Mirrors roof-116 (tapered-truss) anchored at (-55, -6, 11) whose body sits at z = 17..22.
  const roof = {
    id: 'roof-116', type: 'roof', x: -55, y: -6, z: 11, rot: 0, w: 4, d: 12,
    cfg: { variant: 'tapered-truss', finish: 'floor.concrete' },
  }
  const doorway = {
    id: 'exit-doorway-1', type: 'exit', x: 17, y: -25, z: 5, rot: 2,
    cfg: { name: 'I', inRate: 900, open: true, covered: true, bays: 4, style: 'doorway', mountZ: 6 },
  }
  const wallSign = {
    id: 'sign-wall-1', type: 'sign', x: 2, y: 3, z: 0, rot: 0,
    cfg: { mount: 'wall', front: [], back: [] },
  }
  const modules = [roof, doorway, wallSign]
  const level = blockIndex([], modules)

  assert.equal(moduleBlockedCells(modules, 11, []).has('-55,-6,11'), false, 'elevated roof anchor cell must not be phantom-blocked')
  assert.equal(blockReason([], modules, -55, -6, 11, level).ok, true)
  const atRoof = blockReason([], modules, -55, -6, 17, level)
  assert.equal(atRoof.reason, 'equipment')
  assert.deepEqual(atRoof.blockers.map((b) => b.id), ['roof-116'])

  assert.equal(moduleBlockedCells(modules, 5, []).has('17,-25,5'), false, 'doorway anchor cell must not be phantom-blocked')
  assert.equal(blockReason([], modules, 17, -25, 5, level).ok, true)
  const atDoorway = blockReason([], modules, 17, -25, 6, level)
  assert.equal(atDoorway.reason, 'equipment')
  assert.deepEqual(atDoorway.blockers.map((b) => b.id), ['exit-doorway-1'])

  assert.equal(moduleBlockedCells(modules, 0, []).has('2,3,0'), false, 'wall sign anchor cell must not be phantom-blocked')
  assert.equal(blockReason([], modules, 2, 3, 0, level).ok, true)
  const atSign = blockReason([], modules, 2, 3, 2, level)
  assert.equal(atSign.reason, 'equipment')
  assert.deepEqual(atSign.blockers.map((b) => b.id), ['sign-wall-1'])
})

test('ceiling props stick to thin roofs across lower, upper, and default plateSnap heights', () => {
  const floorCells = [solid(2, 2, 0), solid(4, 2, 0), solid(6, 2, 0)]
  const lowerRoof = { id: 'roof-lower', type: 'roof', x: 2, y: 2, z: 5, rot: 0, w: 2, d: 2, cfg: { plateSnap: 'lower' } }
  const upperRoof = { id: 'roof-upper', type: 'roof', x: 4, y: 2, z: 5, rot: 0, w: 2, d: 2, cfg: { plateSnap: 'upper' } }
  const defaultRoof = { id: 'roof-default', type: 'roof', x: 6, y: 2, z: 0, rot: 0, w: 2, d: 2, cfg: {} }
  const roofs = [lowerRoof, upperRoof, defaultRoof]

  assert.equal(flatRoofUnderside(lowerRoof), 5)
  assert.equal(flatRoofUnderside(upperRoof), 5.75)
  assert.equal(flatRoofUnderside(defaultRoof), 6)

  // 1. Aiming at the floor below each thin roof snaps up to the thin roof underside.
  assert.equal(topBlockZ(floorCells, 2, 2, 1, roofs), 5)
  assert.deepEqual(hungCeilingAim([2, 2, 0], [2, 2, 1], 0, floorCells, roofs), [2, 2, 4])

  assert.equal(topBlockZ(floorCells, 4, 2, 1, roofs), 5.75)
  assert.deepEqual(hungCeilingAim([4, 2, 0], [4, 2, 1], 0, floorCells, roofs), [4, 2, 5])

  assert.equal(topBlockZ(floorCells, 6, 2, 1, roofs), 6)
  assert.deepEqual(hungCeilingAim([6, 2, 0], [6, 2, 1], 0, floorCells, roofs), [6, 2, 5])

  // Aiming directly at the underside of a plateSnap:'upper' thin roof also resolves to z = 5.
  assert.deepEqual(hungCeilingAim([4, 2, 5], [4, 2, 4], 0, floorCells, roofs), [4, 2, 5])

  // 2. Support validation, mount resolution, and collision clearance under all three thin roofs.
  const lLower = light(2, 2, 4)
  const lUpper = light(4, 2, 5)
  const lDefault = light(6, 2, 5)
  for (const [fitting, expectedCeiling, expectedLocal] of [
    [lLower, 5, 0],
    [lUpper, 5.75, -0.25],
    [lDefault, 6, 0],
  ]) {
    assert.equal(topBlockOver(floorCells, fitting, roofs), true, fitting.id)
    assert.equal(ceilingMountMissing(floorCells, fitting, roofs), false, fitting.id)
    assert.equal(placementBlocked(roofs, fitting, undefined, floorCells), false, `${fitting.id} must not collide with its thin roof`)
    const mount = resolveCeilingMount(fitting, floorCells, roofs)
    assert.equal(mount.support, 'top-block', fitting.id)
    assert.equal(mount.ceiling, expectedCeiling, fitting.id)
    assert.equal(mount.local, expectedLocal, fitting.id)
    const box = moduleEnvelope(fitting, roofs, floorCells)
    assert.ok(box, fitting.id)
    assert.equal(box.z1, expectedCeiling, fitting.id)
    assert.equal(box.z0, expectedCeiling - 0.08, fitting.id)
  }

  // 3. Other ceiling-hung families (sign, tv, clock, cctv, vent, monitor) also stick to plateSnap:'upper' thin roof.
  const otherFamilies = [
    { id: 'vent-u', type: 'vent', x: 4, y: 2, z: 5, rot: 0, cfg: {} },
    { id: 'sign-u', type: 'sign', x: 4, y: 2, z: 5, rot: 0, cfg: { mount: 'ceiling', front: [], back: [] } },
    { id: 'clock-u', type: 'clock', x: 4, y: 2, z: 5, rot: 0, cfg: {} },
    { id: 'tv-u', type: 'tv', x: 4, y: 2, z: 5, rot: 0, cfg: {} },
    { id: 'cctv-u', type: 'cctv', x: 4, y: 2, z: 5, rot: 0, cfg: { variant: 'ptz' } },
    { id: 'mon-u', type: 'monitor', x: 4, y: 2, z: 5, rot: 0, w: 1, cfg: { mount: 'ceiling' } },
  ]
  for (const mod of otherFamilies) {
    assert.equal(ceilingMountMissing(floorCells, mod, roofs), false, mod.id)
    assert.equal(placementBlocked(roofs, mod, undefined, floorCells), false, mod.id)
    const mount = resolveCeilingMount(mod, floorCells, roofs)
    assert.equal(mount.ceiling, 5.75, mod.id)
    assert.equal(mount.local, -0.25, mod.id)
  }

  // 4. An unanchored floor-level prop reconciles up to the thin roof above it, and stays anchored if the roof is deleted.
  const floorLight = light(4, 2, 0)
  const reconciled = reconcileCeilingAfterEdit(floorCells, floorCells, [], [upperRoof, floorLight])
  const anchored = reconciled.find((m) => m.id === floorLight.id)
  assert.equal(anchored.z, 5)
  assert.equal(anchored.ceilingAnchored, true)
  assert.equal(resolveCeilingMount(anchored, floorCells, [upperRoof, anchored]).ceiling, 5.75)

  const afterRoofDelete = reconcileCeilingAfterEdit(floorCells, floorCells, [upperRoof, anchored], [anchored])
  const stayed = afterRoofDelete.find((m) => m.id === floorLight.id)
  assert.equal(stayed.z, 5)
  assert.equal(stayed.ceilingAnchored, true)
})

test('all ceiling-hung prop families (including light, vent, and ceiling monitor) stick to roof and post hangers', () => {
  const floorCells = [solid(2, 2, 0), solid(3, 2, 0), solid(4, 2, 0), solid(5, 2, 0)]
  const roofHanger = { id: 'h-roof', type: 'hanger', x: 2, y: 2, z: 0, rot: 0, w: 4, cfg: { mount: 'roof' } }
  const postHanger = { id: 'h-post', type: 'hanger', x: 2, y: 5, z: 0, rot: 0, w: 4, cfg: { mount: 'post' } }
  const station = { cells: floorCells, modules: [roofHanger, postHanger], levelBase: 0, storeyHeight: 5 }

  // Aiming at the floor under the hanger keeps the hanger's base anchor for every ceiling prop palette id.
  for (const paletteId of ['light', 'light-circular', 'light-rectangular', 'vent', 'monitor-ceiling']) {
    assert.deepEqual(
      moduleAim(station, paletteId, { cell: [3, 2, 0], place: [3, 2, 1], solid: true }),
      [3, 2, 0],
      `${paletteId} aims at hanger anchor`,
    )
  }

  const roofProps = [
    { id: 'l-rect', type: 'light', x: 3, y: 2, z: 0, rot: 0, cfg: { variant: 'rectangular', position: 0 } },
    { id: 'l-circ', type: 'light', x: 4, y: 2, z: 0, rot: 1, cfg: { variant: 'circular' } },
    { id: 'v-1', type: 'vent', x: 2, y: 2, z: 0, rot: 1, cfg: {} },
    { id: 'm-ceil', type: 'monitor', x: 5, y: 2, z: 0, rot: 0, w: 1, cfg: { mount: 'ceiling' } },
  ]
  for (const prop of roofProps) {
    assert.equal(hangerSupports(roofHanger, prop), true, `${prop.id} supported by roof hanger`)
    assert.equal(hangerLiftFor([roofHanger], prop), 1, `${prop.id} gets 1 m roof-hanger lift`)
    assert.equal(ceilingMountMissing(floorCells, prop, [roofHanger]), false, prop.id)
    assert.equal(placementBlocked([roofHanger], prop, undefined, floorCells), false, prop.id)
    const mount = resolveCeilingMount(prop, floorCells, [roofHanger])
    assert.equal(mount.support, 'hanger-roof', prop.id)
    assert.equal(mount.ceiling, 4.8, `${prop.id} sticks to roof hanger underside at 4.8 m`)
  }

  // Post hanger mounts at 3.8 m with zero roof lift.
  const postLight = { id: 'l-post', type: 'light', x: 3, y: 5, z: 0, rot: 0, cfg: { variant: 'rectangular', position: 0 } }
  assert.equal(hangerSupports(postHanger, postLight), true)
  assert.equal(hangerLiftFor([postHanger], postLight), 0)
  const postMount = resolveCeilingMount(postLight, floorCells, [postHanger])
  assert.equal(postMount.support, 'hanger-post')
  assert.equal(postMount.ceiling, 3.8)

  // Rectangular light rotated across the bar or shifted off the bar centreline is refused; wall monitor is never hanger-mounted.
  assert.equal(hangerSupports(roofHanger, { id: 'l-perp', type: 'light', x: 3, y: 2, z: 0, rot: 1, cfg: { variant: 'rectangular', position: 0 } }), false)
  assert.equal(hangerSupports(roofHanger, { id: 'l-off', type: 'light', x: 3, y: 2, z: 0, rot: 0, cfg: { variant: 'rectangular', position: 2 } }), false)
  assert.equal(hangerSupports(roofHanger, { id: 'm-wall', type: 'monitor', x: 3, y: 2, z: 0, rot: 0, w: 3, cfg: { mount: 'wall' } }), false)
})

test('ceiling-hung props clear an escalator upper landing under a full storey ceiling, but still collide when hung too low', () => {
  const escalator = {
    id: 'esc-1',
    type: 'escalator',
    x: 3, y: -46, z: 1, rot: 0,
    from: { x: 3, y: -37, z: 6 },
    to: { x: 3, y: -46, z: 1 },
    cfg: { incline: 30, dir: 'down', width: 2 },
  }
  const highCeiling = [solid(3, -37, 6), solid(4, -37, 6), solid(3, -37, 11), solid(4, -37, 11)]
  const families = [
    { id: 'sign-1', type: 'sign', x: 3, y: -37, z: 6, rot: 0, cfg: { mount: 'ceiling', front: [], back: [] } },
    { id: 'clock-1', type: 'clock', x: 3, y: -37, z: 6, rot: 0, cfg: {} },
    { id: 'tv-1', type: 'tv', x: 3, y: -37, z: 6, rot: 0, cfg: {} },
    { id: 'cctv-1', type: 'cctv', x: 3, y: -37, z: 6, rot: 0, cfg: { variant: 'bullet' } },
    { id: 'mon-1', type: 'monitor', x: 3, y: -37, z: 6, rot: 0, w: 1, cfg: { mount: 'ceiling' } },
  ]
  for (const prop of families) {
    assert.deepEqual(placementColliders([escalator], prop, highCeiling), [], `${prop.id} clears escalator landing under z=11 ceiling`)
    assert.equal(equipmentReason(highCeiling, [escalator], prop), '', `${prop.id} allowed over escalator landing`)
  }
  // A low slab at z = 9 hangs the sign into the escalator's 8.63 m headroom box (9 - 0.9 = 8.1 < 8.63).
  const lowCeiling = [solid(3, -37, 6), solid(4, -37, 6), solid(3, -37, 9), solid(4, -37, 9)]
  const lowSign = { id: 'sign-low', type: 'sign', x: 3, y: -37, z: 6, rot: 0, cfg: { mount: 'ceiling', front: [], back: [] } }
  assert.deepEqual(placementColliders([escalator], lowSign, lowCeiling).map((m) => m.id), ['esc-1'])
  assert.equal(equipmentReason(lowCeiling, [escalator], lowSign), 'occupied')
})

test('lights and ceiling-hung decor cannot be placed into a suspended ceiling, but still hang below its underside', () => {
  // B1 floor at z = -5, suspended ceiling at z = -1 directly under virtual ground z = 0;
  // plus 1F floor at z = 0, suspended ceiling at z = 4 directly under 2F floor slab at z = 5.
  const b1Cells = [solid(4, 4, -5), solid(4, 4, -1, ['suspended-ceiling'])]
  const upperCells = [solid(4, 4, 0), solid(4, 4, 4, ['suspended-ceiling']), solid(4, 4, 5)]

  const families = [
    { id: 'light-rect', type: 'light', cfg: { variant: 'rectangular', position: 0 } },
    { id: 'light-circ', type: 'light', cfg: { variant: 'circular' } },
    { id: 'vent-1', type: 'vent', cfg: {} },
    { id: 'sign-1', type: 'sign', cfg: { mount: 'ceiling', front: [], back: [] } },
    { id: 'clock-1', type: 'clock', cfg: {} },
    { id: 'tv-1', type: 'tv', cfg: {} },
    { id: 'cctv-1', type: 'cctv', cfg: { variant: 'ptz' } },
    { id: 'mon-1', type: 'monitor', w: 1, cfg: { mount: 'ceiling' } },
  ]

  for (const [label, cells, ceilingZ, floorZ] of [
    ['B1 suspended ceiling under virtual ground', b1Cells, -1, -5],
    ['1F suspended ceiling under 2F slab', upperCells, 4, 0],
  ]) {
    const station = { cells, modules: [], levelBase: 0, storeyHeight: 5 }
    for (const spec of families) {
      // Aiming at the top of the suspended ceiling must never validate inside it.
      const topAim = moduleAim(station, spec.type === 'sign' ? 'sign-ceiling' : spec.type === 'monitor' ? 'monitor-ceiling' : spec.type, {
        cell: [4, 4, ceilingZ],
        place: [4, 4, ceilingZ + 1],
        solid: true,
      })
      assert.deepEqual(topAim, [4, 4, ceilingZ], `${label}: ${spec.id} top aim falls back to suspended-ceiling cell`)

      const embedded = { ...spec, x: 4, y: 4, z: ceilingZ, rot: 0 }
      const embeddedAnchored = { ...embedded, ceilingAnchored: true }
      assert.equal(topBlockOver(cells, embedded, []), false, `${label}: ${spec.id} must not see overhead ceiling through solid suspended ceiling`)
      assert.notEqual(equipmentReason(cells, [], embedded), '', `${label}: ${spec.id} refused inside suspended ceiling`)
      assert.equal(equipmentReason(cells, [], embeddedAnchored), 'occupied', `${label}: ${spec.id} anchored inside suspended ceiling is occupied`)

      // Aiming at the floor below or the underside of the suspended ceiling still hangs cleanly below it.
      const underAim = moduleAim(station, spec.type === 'sign' ? 'sign-ceiling' : spec.type === 'monitor' ? 'monitor-ceiling' : spec.type, {
        cell: [4, 4, floorZ],
        place: [4, 4, floorZ + 1],
        solid: true,
      })
      assert.deepEqual(underAim, [4, 4, ceilingZ - 1], `${label}: ${spec.id} aims below suspended ceiling underside`)
      const hangingBelow = { ...spec, x: 4, y: 4, z: ceilingZ - 1, rot: 0, ceilingAnchored: true }
      assert.equal(topBlockOver(cells, hangingBelow, []), true, `${label}: ${spec.id} sees suspended ceiling underside`)
      assert.equal(equipmentReason(cells, [], hangingBelow), '', `${label}: ${spec.id} allowed hanging under suspended ceiling`)
    }
  }
})
