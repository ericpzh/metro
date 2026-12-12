// Exit head-house orientation. A surface exit is turned by the player (R), so its
// floor, street-opening node and glass/back walls must all follow the same
// quarter-turn the renderer applies — otherwise the crowd leaves through a wall.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EXIT_BACK, EXIT_BACK_Y, EXIT_GLASS_Y0, EXIT_GLASS_Y1, EXIT_LENGTH_GROWTH, EXIT_LENGTH_PIVOT, EXIT_REACH, EXIT_SIDE, EXIT_W } from '../src/sim/exits.ts'
import { attachedExitLift, exitBayCell, exitBayOffsets, exitBays, exitCentre, exitDoorCell, exitFloorAt, exitFloorBounds, exitFootprintCells, exitLandingBack, exitLengthMetrics, exitLiftBay, exitLiftDoorSideAllowed, exitLiftDoorTurns, exitRunHalf, exitRunOpenings, exitRunSnap, exitSide, exitSpan, exitWallPlanes, exitWellwaySpan, exitWidth, isExitHeadHouse, isExitLiftBay, snapExitToRamp, snapLiftToExitBay } from '../src/sim/exits.ts'
import { STAIR_WIDTH_DOUBLE } from '../src/sim/stairs.ts'
import { createModule, extendLift, toState } from '../src/build/model.ts'
import { liftExtendedDown, liftModule, liftWithDoorSide } from '../src/sim/lifts.ts'
import { moduleFloorOk, placementBlocked } from '../src/sim/placement.ts'
import { rotateLocal } from '../src/sim/track.ts'
import { buildGraph } from '../src/sim/station.ts'
import { buildSparseTopology } from '../src/sim/sparseGraph.ts'

const exit = (rot) => ({ id: 'e', type: 'exit', x: 0, y: 0, z: 0, rot, cfg: { name: 'A口', inRate: 900, open: true } })

test('a flush elevator bay fits either side in all rotations and serves the concourse', () => {
  const cells = []
  for (let x = -7; x <= 7; x++) for (let y = -7; y <= 7; y++) cells.push({ x, y, z: -5, fill: 'solid' })
  for (const rot of [0, 1, 2, 3]) {
    for (const side of [-1, 1]) {
      const head = exit(rot)
      const firstColumn = side === -1 ? -3 : 3
      const footprint = [firstColumn, firstColumn + 1].flatMap(x => [1, 2].map(y => rotateLocal(rot, x, y)))
      const x = Math.min(...footprint.map(point => point[0]))
      const y = Math.min(...footprint.map(point => point[1]))
      const street = liftModule({ x, y, z: 0 }, (rot + 2) % 4, 'lift', 3)
      street.cfg.style = 'steel'
      for (const [px, py] of footprint) {
        const aimed = { ...street, x: px, y: py }
        assert.deepEqual(snapLiftToExitBay(aimed, [head]), { ...street, cfg: { ...street.cfg, exitId: head.id } })
      }
      assert.equal(exitLiftBay(head, street)?.side, side)
      assert.equal(isExitLiftBay(street), false, 'a street shell without a lower stop is not attached')
      const lift = liftExtendedDown(street, 5)
      assert.equal(isExitLiftBay(lift), true)
      assert.equal(placementBlocked([head], lift), false)
      assert.equal(placementBlocked([lift], head), false)
      assert.equal(isExitLiftBay(liftWithDoorSide(lift, 0, 'none')), false)
      assert.equal(exitLiftBay(head, { ...lift, rot }), null, 'legacy attachment retains its original fit')
      const graph = buildGraph({ name: 't', seed: 1, cells, modules: [head, lift], lines: [] })
      const lower = graph.servers.find(server => server.kind === 'lift').lift.stops[0]
      const streetOpening = graph.exits[0].node
      const { topology } = buildSparseTopology(graph, 1)
      assert.ok(topology.canReach(streetOpening, lower, true))
      assert.ok(topology.canReach(lower, streetOpening, true))
    }
  }
})

test('both lift sizes follow a picked exit at every row, but one exit can own only one shaft', () => {
  for (const rot of [0, 1, 2, 3]) for (const size of [2, 3]) {
    const head = exit(rot)
    const make = (side, row, id) => {
      const [dx, dy] = rotateLocal(rot, side < 0 ? -1.46 : 2.46, row)
      const aim = liftModule({ x: Math.floor(dx + 0.5), y: Math.floor(dy + 0.5), z: 3 }, 0, id, 3, size)
      return snapLiftToExitBay(aim, [head], head.id, [dx + 0.5, dy + 0.5])
    }
    for (const side of [-1, 1]) for (let row = -5; row <= 2; row++) {
      const shaft = make(side, row, 'lift')
      const back = Math.min(row, 3 - size) - 0.5
      assert.deepEqual(exitLiftBay(head, shaft), { side, back, front: back + size, size, x: side === -1 ? -1.5 - size / 2 : 2.5 + size / 2 })
      assert.equal(shaft.z, 0)
      assert.equal(isExitLiftBay(shaft), true, 'a saved attachment renders from first placement')
    }
    const first = make(-1, -5, 'first')
    const second = make(1, 2, 'second')
    assert.equal(placementBlocked([head, first], second), true)
    assert.equal(placementBlocked([head], second), false)
    assert.equal(attachedExitLift(head, [first, second]), first)
    assert.equal(placementBlocked([head, first], liftExtendedDown(first, 5)), false, 'the same shaft can extend')
    const separate = liftModule({ x: 20, y: 20, z: 0 }, 0, 'standalone', 3, size)
    assert.equal(snapLiftToExitBay(separate, [head]), separate)
  }
})

test('covered and uncovered exits accept all exposed faces at the sides and rear, with downward extension only', () => {
  const cells = []
  for (let x = -10; x <= 10; x++) for (let y = -10; y <= 10; y++) cells.push({ x, y, z: -5, fill: 'solid' })
  for (const covered of [true, false]) for (const rot of [0, 1, 2, 3]) {
    const head = { ...exit(rot), cfg: { ...exit(rot).cfg, covered } }
    for (const [side, px, py, inward] of [[-1, -1.46, -2, 3], [1, 2.46, -2, 1], [0, 0.5, -5.5, 0]]) {
      const [dx, dy] = rotateLocal(rot, px, py)
      const doors = new Set()
      for (const armed of [0, 1, 2, 3]) {
        const draft = liftModule({ x: 0, y: 0, z: 3 }, armed, 'lift', 3)
        const lift = snapLiftToExitBay(draft, [head], head.id, [dx + 0.5, dy + 0.5])
        const bay = exitLiftBay(head, lift)
        assert.equal(bay.side, side)
        if (side === 0) assert.equal(bay.front, EXIT_BACK_Y)
        const [facing] = exitLiftDoorTurns(head, lift, bay)
        assert.notEqual(facing, inward)
        doors.add(facing)
        assert.equal(exitLiftDoorSideAllowed(head, lift, 'both'), (facing + 2) % 4 !== inward)
        const state = toState({ name: 'test', seed: 1, cells, modules: [head, lift], lines: [] })
        assert.equal(extendLift(state, lift.id, true, 5), state)
        assert.equal(extendLift(state, lift.id, false, 5).modules.find(m => m.id === lift.id).from.z, -5)
        assert.equal(placementBlocked([head], lift), false)
      }
      assert.equal(doors.size, 3)
    }
  }
})

test('warm exit floor queries skip unrelated equipment and invalidate with immutable module replacement',()=>{
  let reads=0
  const unrelated=Array.from({length:2000},(_,i)=>new Proxy({id:`bench-${i}`,type:'bench',x:i+100,y:100,z:0,rot:0,cfg:{}},{get(target,key){if(key==='type')reads++;return target[key]}}))
  const head=exit(0),modules=[...unrelated,head],point=exitFootprintCells(head)[0]
  assert.equal(exitFloorAt(modules,...point),true)
  reads=0
  for(let i=0;i<20;i++){
    assert.equal(exitFloorAt(modules,...point),true)
    assert.equal(exitFloorAt(modules,1000,1000,0),false)
  }
  assert.equal(reads,0)
  assert.equal(exitFloorAt(unrelated,...point),false)
  const moved={...head,x:head.x+20}
  assert.equal(exitFloorAt([...unrelated,moved],...exitFootprintCells(moved)[0]),true)
  assert.equal(exitFloorAt(modules,...point),true,'undo reuses the old immutable index')
})
const variant = (rot, cfg) => ({ id: 'e', type: 'exit', x: 0, y: 0, z: 0, rot, cfg: { name: 'A口', inRate: 900, open: true, ...cfg } })

/** An up run whose upper landing is `(x, 0, 0)`: the base sits one storey down the mouth. */
const run = (id, x, z = -5) => {
  const m = createModule('escalator', x, -9, z, id, 0, undefined, 'up')
  if (!m) throw new Error('no escalator')
  return m
}

// A 双向 head-house is built around its two run columns (0 and 1): its centre
// sits on local x = 0.5, so its floor runs from local −1.5 to +2.5 — world
// x = −1 to 3 for an unrotated exit at the origin.
const CLOSE = 1e-9
const near = (a, b) => assert.ok(Math.abs(a - b) < CLOSE, `${a} != ${b}`)

test('an unrotated two-way exit is four blocks wide with a block each side', () => {
  const b = exitFloorBounds(exit(0))
  const { centre, half } = exitSpan(exit(0))
  near(centre, 0.5)
  near(half, 2)
  near(b.x0, -1.0)
  near(b.x1, 3.0)
  near(b.y0, 0.5 + EXIT_BACK_Y)
  near(b.y1, 0.5 + EXIT_BACK)
})

test('the floor turns with the placement rotation', () => {
  const rot = (r) => exitFloorBounds(exit(r))
  // rot 1: local −y (the mouth) maps to +x, so the long reach extends east, and
  // the four-block width is the y extent.
  const r1 = rot(1)
  near(r1.x0, 0.5 - EXIT_BACK)
  near(r1.x1, 0.5 - EXIT_BACK_Y)
  near(r1.y0, -1.0)
  near(r1.y1, 3.0)
  // rot 2: the mouth points +y.
  const r2 = rot(2)
  near(r2.y0, 0.5 - EXIT_BACK)
  near(r2.y1, 0.5 - EXIT_BACK_Y)
  // rot 3: the mouth points −x.
  const r3 = rot(3)
  near(r3.x0, 0.5 + EXIT_BACK_Y)
  near(r3.x1, 0.5 + EXIT_BACK)
})

test('the street opening turns with the exit and stays on its floor', () => {
  const centre = (c) => [c[0] + 0.5, c[1] + 0.5]
  for (let r = 0; r < 4; r++) {
    const m = exit(r)
    const [dx, dy] = centre(exitDoorCell(m))
    const b = exitFloorBounds(m)
    assert.ok(dx > b.x0 && dx < b.x1, `rot ${r}: door x off the floor`)
    assert.ok(dy > b.y0 && dy < b.y1, `rot ${r}: door y off the floor`)
  }
  // The doorway sits on the head-house's centre line: the middle cell of an even
  // four-block plan is column 1.
  assert.deepEqual(exitDoorCell(exit(0)), [1, 2, 0])
  assert.deepEqual(exitDoorCell(exit(1)), [-2, 1, 0])
  assert.deepEqual(exitDoorCell(exit(2)), [-1, -2, 0])
  assert.deepEqual(exitDoorCell(exit(3)), [2, -1, 0])
})

test('the solid planes turn with the exit', () => {
  const walls = (r) => exitWallPlanes(exit(r))
  // rot 0: two glass sides along y just inside the plan's edges (world x −0.94
  // and 2.94), one back wall along x.
  const w0 = walls(0)
  assert.equal(w0.length, 3)
  assert.ok(w0.every((w) => w.axis === 'x' || w.axis === 'y'))
  const sides0 = w0.filter((w) => w.axis === 'x')
  assert.equal(sides0.length, 2)
  near(Math.min(...sides0.map((w) => w.at)), -1.0 + 0.06)
  near(Math.max(...sides0.map((w) => w.at)), 3.0 - 0.06)
  for (const w of sides0) {
    near(w.min, 0.5 + EXIT_GLASS_Y0)
    near(w.max, 0.5 + EXIT_GLASS_Y1)
  }
  const back0 = w0.find((w) => w.axis === 'y')
  near(back0.at, 0.5 + EXIT_BACK_Y)

  // rot 1: the planes swap axes — glass runs along x, the back wall along y.
  const w1 = walls(1)
  const sides1 = w1.filter((w) => w.axis === 'y')
  assert.equal(sides1.length, 2)
  const back1 = w1.find((w) => w.axis === 'x')
  near(back1.at, 0.5 - EXIT_BACK_Y)
})

test('the bay count scales the width, side by side: 3 / 4 / 5 / 6 blocks', () => {
  assert.equal(exitBays(variant(0, {})), 2, 'a bare exit is the reference two-bay piece')
  assert.equal(exitBays(variant(0, { bays: 1 })), 1)
  assert.equal(exitBays(variant(0, { bays: 3 })), 3)
  assert.equal(exitBays(variant(0, { bays: 4 })), 4)
  // The runs stand side by side in adjacent columns.
  assert.deepEqual(exitBayOffsets(1), [0])
  assert.deepEqual(exitBayOffsets(2), [0, 1])
  assert.deepEqual(exitBayOffsets(3), [0, 1, 2])
  assert.deepEqual(exitBayOffsets(4), [0, 1, 2, 3])
  assert.equal(exitCentre(1), 0)
  assert.equal(exitCentre(2), 0.5)
  assert.equal(exitCentre(3), 1)
  assert.equal(exitCentre(4), 1.5)
  near(exitWidth(1), 3)
  near(exitWidth(2), EXIT_W)
  near(exitWidth(3), 5)
  assert.ok(Math.abs(exitWidth(4) - exitWidth(3) - 1) < CLOSE, 'the four-way ground exit is 1 m wider than the three-way')
  near(EXIT_W, 4)
})

test('the floor and side planes widen with the bay count', () => {
  const one = exitFloorBounds(variant(0, { bays: 1 }))
  near(one.x0, -1.0)
  near(one.x1, 2.0)
  const three = exitFloorBounds(variant(0, { bays: 3 }))
  near(three.x0, -1.0)
  near(three.x1, 4.0)
  const sides = exitWallPlanes(variant(0, { bays: 3 })).filter((w) => w.axis === 'x')
  assert.equal(sides.length, 2)
  near(Math.min(...sides.map((w) => w.at)), -1.0 + 0.06)
  near(Math.max(...sides.map((w) => w.at)), 4.0 - 0.06)
  near(exitSide(3), 2.44)
  near(exitSide(4), 2.94)
})

test('wider head-houses stretch lengthwise above the 4 m reference', () => {
  const sized = (width) => variant(0, { width, bays: width - 2 })
  const scaleOf = (width) => exitLengthMetrics(sized(width)).scale
  // The narrow two keep the authored 3 / 4 m house unchanged.
  assert.equal(scaleOf(3), 1)
  assert.equal(scaleOf(4), 1)
  assert.deepEqual(exitLengthMetrics(sized(4)), {
    scale: 1, back: EXIT_BACK, backY: EXIT_BACK_Y,
    glassY0: EXIT_GLASS_Y0, glassY1: EXIT_GLASS_Y1, reach: -5.6,
  })
  const referenceLength = EXIT_BACK + EXIT_REACH
  for (const width of [5, 6, 7, 8]) {
    const scale = 1 + ((width - 4) * EXIT_LENGTH_GROWTH) / referenceLength
    const metrics = exitLengthMetrics(sized(width))
    near(metrics.scale, scale)
    near(metrics.back, EXIT_LENGTH_PIVOT + (EXIT_BACK - EXIT_LENGTH_PIVOT) * scale)
    near(metrics.backY, EXIT_LENGTH_PIVOT + (EXIT_BACK_Y - EXIT_LENGTH_PIVOT) * scale)
    near(metrics.glassY0, EXIT_LENGTH_PIVOT + (EXIT_GLASS_Y0 - EXIT_LENGTH_PIVOT) * scale)
    // The street doorway's distance up the run does not move (its x follows the
    // widening centre line, as before).
    assert.equal(exitDoorCell(sized(width))[1], EXIT_LENGTH_PIVOT)
  }
  // The sim floor and walls follow the drawn, longer plan, at the gentler rate.
  const wideScale = 1 + ((8 - 4) * EXIT_LENGTH_GROWTH) / referenceLength
  const wide = exitFloorBounds(sized(8))
  near(wide.y0, 0.5 + EXIT_LENGTH_PIVOT + (EXIT_BACK_Y - EXIT_LENGTH_PIVOT) * wideScale)
  near(wide.y1, 0.5 + EXIT_LENGTH_PIVOT + (EXIT_BACK - EXIT_LENGTH_PIVOT) * wideScale)
  const back = exitWallPlanes(sized(8)).find((w) => w.axis === 'y')
  near(back.at, 0.5 + EXIT_LENGTH_PIVOT + (EXIT_BACK_Y - EXIT_LENGTH_PIVOT) * wideScale)
})

test('a head-house keeps its fixed width regardless of placed runs', () => {
  // The house is 3 / 4 / 5 blocks for 1 / 2 / 3 bays — runs never widen it.
  const m = exit(0)
  assert.deepEqual(exitSpan(m), { centre: 0.5, half: 2 })
  assert.deepEqual(exitSpan(variant(0, { bays: 1 })), { centre: 0, half: 1.5 })
  assert.deepEqual(exitSpan(variant(0, { bays: 3 })), { centre: 1, half: 2.5 })
  // and its walls follow that plan.
  const sides = exitWallPlanes(m).filter((w) => w.axis === 'x')
  near(Math.min(...sides.map((w) => w.at)), -1.0 + 0.06)
  near(Math.max(...sides.map((w) => w.at)), 3.0 - 0.06)
})

test('an uncovered exit keeps its barrier planes, only the look differs', () => {
  // 无盖 draws railings where the walls were, so the sim must see the same
  // side/back planes as the covered piece: the crowd still cannot cross them.
  const covered = exitWallPlanes(variant(0, { covered: true, bays: 2 }))
  const open = exitWallPlanes(variant(0, { covered: false, bays: 2 }))
  assert.deepEqual(open, covered)
  assert.equal(exitWidth(exitBays(variant(0, { covered: false, bays: 3 }))), 5)
})

test('a bay cell turns with the exit, so the floor pad finds its run', () => {
  // The renderer opens the pad only where a run lands; that cell must follow
  // the placement rotation exactly as the drawn head-house does.
  assert.deepEqual(exitBayCell(exit(0), 0), [0, 0, 0])
  assert.deepEqual(exitBayCell(exit(0), -1), [-1, 0, 0])
  assert.deepEqual(exitBayCell(exit(0), 1), [1, 0, 0])
  assert.deepEqual(exitBayCell(exit(1), 1), [0, 1, 0])
  assert.deepEqual(exitBayCell(exit(2), 1), [-1, 0, 0])
  assert.deepEqual(exitBayCell(exit(3), 1), [0, -1, 0])
})

test('placing a head-house from a picked straight stair centers a bay on its upper landing', () => {
  for (let rot = 0; rot < 4; rot++) {
    const stair = createModule('stair-straight', 3, -5, -5, `stair-${rot}`, rot)
    assert.ok(stair)
    const upper = stair.from.z > stair.to.z ? stair.from : stair.to
    const snapped = snapExitToRamp(variant(2, { bays: 2 }), stair)
    assert.ok(snapped)
    assert.equal(snapped.rot, (4 - rot) % 4, `rotation ${rot}: the mouth faces down the stair`)
    assert.deepEqual(exitBayCell(snapped, 0), [upper.x, upper.y, upper.z], `rotation ${rot}: selected stair fits bay 0`)
    assert.equal(snapped.z, upper.z)
  }
})

test('placing a head-house from an escalator follows its uphill end in either travel direction', () => {
  for (let rot = 0; rot < 4; rot++) for (const direction of ['up', 'down']) for (const width of [1, 2]) {
    const escalator = createModule('escalator', 3, -5, -5, `escalator-${rot}-${direction}-${width}`, rot, width, direction)
    assert.ok(escalator)
    const upper = escalator.from.z > escalator.to.z ? escalator.from : escalator.to
    const snapped = snapExitToRamp(variant(0, { bays: 3 }), escalator)
    assert.ok(snapped)
    assert.equal(snapped.rot, (4 - rot) % 4, `${direction}, rotation ${rot}: the mouth faces down the slope`)
    const bay = width === 2 ? 0 : 1
    assert.deepEqual(exitBayCell(snapped, bay), [upper.x, upper.y, upper.z], `${direction}, rotation ${rot}: the first occupied bay meets the landing`)
    assert.equal(exitRunOpenings([escalator], snapped)[0].column, bay + (width - 1) / 2, 'the wellway follows the full width of the escalator')
  }
})

test('picking either run aligns a wide exit to the same continuous opening', () => {
  for (let rot = 0; rot < 4; rot++) {
    const reference = variant(rot, { bays: 5, width: 7 })
    const stairSnap = exitRunSnap([reference], ...exitBayCell(reference, 0))
    const escalatorSnap = exitRunSnap([reference], ...exitBayCell(reference, 4))
    const stair = createModule('stair-straight', stairSnap.base.x, stairSnap.base.y, stairSnap.base.z, 'bank-stair', stairSnap.rot)
    const escalator = createModule('escalator', escalatorSnap.base.x, escalatorSnap.base.y, escalatorSnap.base.z, 'bank-escalator', escalatorSnap.rot, 1, 'down')
    const bank = [stair, escalator]
    for (const picked of bank) {
      const snapped = snapExitToRamp(reference, picked, bank)
      assert.deepEqual([snapped.x, snapped.y, snapped.z, snapped.rot], [reference.x, reference.y, reference.z, rot])
      assert.deepEqual(exitWellwaySpan(exitRunOpenings(bank, snapped)), { lo: -0.5, hi: 4.5 })
      const hole = { x: snapped.x, y: snapped.y, z: snapped.z, fill: 'void' }
      assert.equal(moduleFloorOk([hole], bank, snapped), true, 'street access supports an exit over a carved shaft')
    }
  }
})

test('snapping a 7 m exit to a staggered 1-stair + two 2-wide escalator bank agrees from every run', () => {
  for (let rot = 0; rot < 4; rot++) {
    const reference = variant(rot, { bays: 5, width: 7 })
    const stairSnap = exitRunSnap([reference], ...exitBayCell(reference, 0))
    const esc1Snap = exitRunSnap([reference], ...exitBayCell(reference, 1))
    const esc2Snap = exitRunSnap([reference], ...exitBayCell(reference, 3))
    const stair = createModule('stair-straight', stairSnap.base.x, stairSnap.base.y, stairSnap.base.z, 'bank-stair', stairSnap.rot)
    const esc1 = createModule('escalator', esc1Snap.base.x, esc1Snap.base.y, esc1Snap.base.z, 'bank-esc-1', esc1Snap.rot, 2, 'up')
    const esc2 = createModule('escalator', esc2Snap.base.x, esc2Snap.base.y, esc2Snap.base.z, 'bank-esc-2', esc2Snap.rot, 2, 'down')
    const bank = [stair, esc1, esc2]
    for (const picked of bank) {
      const snapped = snapExitToRamp(reference, picked, bank)
      assert.deepEqual([snapped.x, snapped.y, snapped.z, snapped.rot], [reference.x, reference.y, reference.z, rot])
      const runs = exitRunOpenings(bank, snapped)
      assert.equal(runs.length, 3)
      assert.deepEqual(exitWellwaySpan(runs), { lo: -0.5, hi: 3.5 + exitRunHalf(esc2) })
      assert.equal(exitLandingBack(runs, 2.2), 1.5)
    }
  }
})

test('snapping an 8 m (6 m internal) exit to a 6 m rise 2-cell staggered bank agrees from every run', () => {
  for (let rot = 0; rot < 4; rot++) {
    const reference = variant(rot, { bays: 6, width: 8 })
    // 6 m ultra-long rise: stair run = 9 (row -1), escalator run = 11 (row +1) around anchor row 0.
    const stairSnap = exitRunSnap([reference], ...exitBayCell(reference, 0), 9, 6)
    const esc1Snap = exitRunSnap([reference], ...exitBayCell(reference, 2), 9, 6)
    const esc2Snap = exitRunSnap([reference], ...exitBayCell(reference, 4), 9, 6)
    const [fx, fy] = [stairSnap.top.x - stairSnap.base.x, stairSnap.top.y - stairSnap.base.y].map(Math.sign)
    const stair = createModule('stair-straight', stairSnap.base.x - fx, stairSnap.base.y - fy, stairSnap.base.z, 'u-stair', stairSnap.rot, STAIR_WIDTH_DOUBLE, 'up', 'lane', [], undefined, { rampLength: 'ultra-long' })
    const esc1 = createModule('escalator', esc1Snap.base.x - fx, esc1Snap.base.y - fy, esc1Snap.base.z, 'u-esc-1', esc1Snap.rot, 2, 'up', 'lane', [], undefined, { rampLength: 'ultra-long' })
    const esc2 = createModule('escalator', esc2Snap.base.x - fx, esc2Snap.base.y - fy, esc2Snap.base.z, 'u-esc-2', esc2Snap.rot, 2, 'down', 'lane', [], undefined, { rampLength: 'ultra-long' })
    const bank = [stair, esc1, esc2]
    for (const picked of bank) {
      const snapped = snapExitToRamp(reference, picked, bank)
      assert.deepEqual([snapped.x, snapped.y, snapped.z, snapped.rot], [reference.x, reference.y, reference.z, rot])
      const runs = exitRunOpenings(bank, snapped)
      assert.equal(runs.length, 3)
      assert.deepEqual(exitWellwaySpan(runs), { lo: -0.5, hi: 4.5 + exitRunHalf(esc2) })
      assert.equal(exitLandingBack(runs, 2.2), 1.5)
    }
  }
})

test('the Xilang bank centres over a three-flight straight stair and both escalators from any pick', () => {
  const point = (x, y, z) => ({ x, y, z })
  const flight = (fromY, fromZ, toY, toZ) => ({ from: point(86, fromY, fromZ), to: point(86, toY, toZ) })
  const stair = {
    id: 'stair', type: 'stair', x: 86, y: 14, z: -10, rot: 2,
    from: point(86, 14, -10), to: point(86, -2, 0),
    cfg: { style: 'centerForward', width: 1.79, flights: [flight(14, -10, 10, -7.5), flight(10, -7.5, 2, -2.5), flight(2, -2.5, -2, 0)] },
  }
  const bank = [stair, ...[88, 90].map(x => ({
    id: `esc-${x}`, type: 'escalator', x, y: 16, z: -10, rot: 2,
    from: point(x, -2, 0), to: point(x, 16, -10), cfg: { dir: 'down', width: 2 },
  }))]
  const house = exit(0)
  Object.assign(house.cfg, { bays: 6, width: 8 })
  for (const run of bank) {
    const snapped = snapExitToRamp(house, run, bank)
    assert.deepEqual([snapped.x, snapped.y, snapped.z, snapped.rot], [90, -2, 0, 2], run.id)
  }
})

test('head-house placement from a ramp rejects virtual exits and turning stairs', () => {
  const turning = createModule('stair-right90', 0, 0, -5, 'turning', 0)
  const virtual = createModule('exit-virtual', 0, 0, 0, 'virtual')
  const straight = createModule('stair-straight', 0, 0, -5, 'straight', 0)
  assert.ok(turning && virtual && straight)
  assert.equal(snapExitToRamp(variant(0, { bays: 2 }), turning), null)
  assert.equal(snapExitToRamp(virtual, straight), null)
})

test('a ramp snapped into an exit lands on the bay and descends to the floor below', () => {
  const mods = [exit(0)]
  // Hovering a bay snaps the run's upper landing to it and drops its base a
  // storey below, back toward the mouth (−y for an unrotated exit).
  const one = exitRunSnap(mods, 1, 0, 0)
  assert.ok(one)
  assert.equal(one.bay, 1)
  assert.deepEqual(one.top, { x: 1, y: 0, z: 0 })
  assert.deepEqual(one.base, { x: 1, y: -8, z: -5 })
  assert.equal(one.rot, 0, 'the run climbs base → top toward +y')
  // The first bay, and a pointer west of the group clamping into it: the runs are
  // side by side, so there is no bay on the far side of the house.
  const first = exitRunSnap(mods, 0, 0, 0)
  assert.ok(first)
  assert.equal(first.bay, 0)
  assert.deepEqual(first.base, { x: 0, y: -8, z: -5 })
  const west = exitRunSnap(mods, -1, 0, 0)
  assert.ok(west)
  assert.equal(west.bay, 0)
  assert.deepEqual(west.top, { x: 0, y: 0, z: 0 })
})

test('the snapped run follows the head-house rotation', () => {
  // rot 1 turns the mouth to +x, so the run descends toward +x and its base is
  // east of the bay; the placement rotation must match that climb direction.
  const snap = exitRunSnap([exit(1)], 0, 1, 0)
  assert.ok(snap)
  assert.deepEqual(snap.top, { x: 0, y: 1, z: 0 })
  assert.deepEqual(snap.base, { x: 8, y: 1, z: -5 })
  assert.equal(snap.rot, 3)
})

test('a three-bay exit snaps into its three side-by-side bays', () => {
  const mods = [variant(0, { bays: 3 })]
  const east = exitRunSnap(mods, 2, 0, 0)
  assert.ok(east)
  assert.equal(east.bay, 2)
  assert.deepEqual(east.base, { x: 2, y: -8, z: -5 })
  const mid = exitRunSnap(mods, 1, 0, 0)
  assert.ok(mid)
  assert.equal(mid.bay, 1)
  assert.deepEqual(mid.base, { x: 1, y: -8, z: -5 })
  // Past the far end of the group the pointer clamps back into it.
  const clamped = exitRunSnap(mods, 3, 0, 0)
  assert.ok(clamped)
  assert.equal(clamped.bay, 2)
  // A 单向 holds one column only.
  assert.equal(exitRunSnap([variant(0, { bays: 1 })], 1, 0, 0).bay, 0)
})

test('a head-house opens a wellway per run, one block wide', () => {
  const m = exit(0)
  assert.deepEqual(exitRunOpenings([m], m), [], 'a bare head-house opens nothing')
  // A pair side by side: one block each, so the pad keeps a full block beside it.
  assert.deepEqual(exitRunOpenings([m, run('w', 0), run('e', 1)], m), [
    { column: 0, row: 0, half: 0.5 },
    { column: 1, row: 0, half: 0.5 },
  ])
  const offsetStair = createModule('stair-straight', 0, -7, -5, 'offset-top', 0)
  assert.ok(offsetStair)
  const offsetOpening = exitRunOpenings([m, offsetStair], m)
  assert.equal(offsetOpening[0]?.row, 1, 'the opening follows the stair upper landing row')
  assert.equal(exitLandingBack(offsetOpening, 2.2), 1.5, 'floor cut extends past that upper landing')
  assert.equal(exitLandingBack([{ column: 0, row: 0, half: 0.5 }], 2.2), 0.5, 'aligned stairs keep the normal opening edge')
  // A run wider than a block opens wider, so its rails never surface through the
  // floor beside it. A medium straight stair fills two blocks including its rails.
  const wide = createModule('stair-straight', 0, -8, -5, 'wide', 0, STAIR_WIDTH_DOUBLE)
  assert.ok(wide)
  assert.equal(exitRunHalf(wide), 1, 'a medium stair opens a two-block wellway')
  assert.equal(exitRunOpenings([m, wide], m)[0].half > 0.5, true)
  // A run that lands off the head-house, or stands on another level, does not
  // open anything: the pad follows the run that really descends through it.
  assert.deepEqual(exitRunOpenings([m, run('away', 8)], m), [])
  assert.deepEqual(exitRunOpenings([m, run('up', 0, 0)], m), [])
})

test('a pointer off the exit, or on another level, does not snap', () => {
  const mods = [exit(0)]
  assert.equal(exitRunSnap(mods, 10, 10, 0), null)
  assert.equal(exitRunSnap(mods, 0, 0, -4), null, 'the exit floor is only at its own level')
})

test('a 虚拟 exit is a 1x1 surface pillar: its own cell, no walls, no floor, no snap', () => {
  // Reuses the 导向柱 model: one block, no head-house planes, and the crowd's
  // node is the pillar's own cell rather than a street doorway two cells out.
  const m = createModule('exit-virtual', 5, 5, 0, 'v')
  assert.ok(m)
  assert.equal(m.type, 'exit')
  assert.equal(m.cfg.style, 'virtual')
  assert.equal(m.cfg.bays, 1)
  assert.equal(isExitHeadHouse(m), false)
  assert.deepEqual(exitFloorBounds(m), { x0: 5, y0: 5, x1: 6, y1: 6 })
  assert.deepEqual(exitDoorCell(m), [5, 5, 0])
  assert.deepEqual(exitWallPlanes(m), [])
  assert.equal(exitFloorAt([m], 5, 5, 0), false, 'lays no floor a ramp could land through')
  assert.equal(exitRunSnap([m], 5, 5, 0), null, 'a ramp cannot snap into a pillar')
})
