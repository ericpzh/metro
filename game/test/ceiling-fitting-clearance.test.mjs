import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blockReason,
  equipmentBlockingCell,
  hangCeilingLocal,
  moduleBlockedCells,
  moduleEnvelope,
  placementBlocked,
  reconcileCeilingAfterEdit,
  reconcileCeilingModules,
  resolveCeilingMount,
  topBlockOver,
} from '../src/sim/placement.ts'
import { blockIndex } from '../src/sim/blockIndex.ts'
import { lightCeilingZ } from '../src/sim/lights.ts'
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
    assert.equal(box.z0, 3, `${mod.id} reserves below the z=6 ceiling`)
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
  assert.deepEqual([box.z0, box.z1], [3, 6])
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
  assert.deepEqual([box.z0, box.z1], [12.8, 15.8])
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
  assert.deepEqual([box.z0, box.z1], [-22, -19])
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
