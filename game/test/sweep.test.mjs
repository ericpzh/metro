// The delete tool's same-type drag sweep (GAME-SPEC §9.5): holding the button on
// one 设备 / 装饰 piece and dragging across its neighbours collects every matching
// piece the pointer passes over, highlighted as it is crossed, and the release
// bulldozes the whole run as one edit. The 3D picking lives in the viewport, so
// this covers the pure half: which pieces may be swept together, where the
// pointer travelled between two move events, and the bulk teardown.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SWEEP_MAX_SAMPLES, SWEEP_STEP_PX, removeSweptModules, sameSweepFamily, sweepFamily, sweepSamples, sweepThrough } from '../src/app/sweep.ts'
import { toState } from '../src/build/model.ts'

const gate = (x, y, z, id = 'gate-1', rot = 0) => ({ id, type: 'gate', x, y, z, rot, cfg: { dir: 'both' } })
const tvm = (x, y, z, id = 'tvm-1') => ({ id, type: 'tvm', x, y, z, cfg: {} })
const bench = (x, y, z, variant, id = 'bench-1') => ({ id, type: 'bench', x, y, z, w: variant === 'steel-2' ? 2 : 1, cfg: { variant } })
const billboard = (x, y, z, variant, id = 'bb-1') => ({ id, type: 'billboard', x, y, z, rot: 0, w: 1, cfg: { variant } })
const door = (x, y, z, variant, id = 'door-1') => ({ id, type: 'door', x, y, z, rot: 0, w: (variant ?? '').endsWith('-2') ? 2 : 1, cfg: { variant } })
const fence = (x, y, z, id = 'f-1') => ({ id, type: 'fence', x, y, z, rot: 0, cfg: {} })
const track = (x, y, z, id = 'track-1') => ({ id, type: 'track', x, y, z, w: 6, d: 3, cfg: { line: 'A', power: 'third-rail' } })
const exit = (x, y, z, id = 'exit-1') => ({ id, type: 'exit', x, y, z, cfg: { name: 'A口', inRate: 900, outRate: 900, open: true } })
const stair = (x, y, z, id = 'stair-1') => ({ id, type: 'stair', x, y, z, rot: 0, to: { x, y: y + 3, z: z + 4 }, cfg: { width: 1 } })
const shop = (id = 'shop-1') => ({ id, type: 'shop', x: 0, y: 0, z: 0, w: 5, h: 5, cfg: { kind: 'store', door: [] } })
const platformEdge = (x, y, z, id = 'pe-1') => ({ id, type: 'platform-edge', x, y, z, w: 6, cfg: { name: '1站台', line: 'A', dir: 'up', side: 'left' } })
const sign = (x, y, z, mount, id = 'sign-1') => ({ id, type: 'sign', x, y, z, rot: 0, cfg: { mount, front: [], back: [] } })
const busstop = (x, y, z, variant, id = 'bus-1') => ({ id, type: 'busstop', x, y, z, rot: 0, cfg: { variant } })
const light = (x, y, z, variant, id = 'light-1') => ({ id, type: 'light', x, y, z, rot: 0, cfg: { variant } })
const guidepost = (x, y, z, id = 'gp-1') => ({ id, type: 'guidepost', x, y, z, rot: 0, cfg: {} })
const vent = (x, y, z, id = 'vent-1') => ({ id, type: 'vent', x, y, z, rot: 0, cfg: {} })

test('a sweep matches the same equipment type, whatever the rotation', () => {
  assert.equal(sweepFamily(gate(0, 0, 0)), 'gate')
  assert.equal(sameSweepFamily(gate(0, 0, 0, 'a'), gate(1, 0, 0, 'b')), true)
  // Two gate rows facing opposite ways are still one type: a queue line is a row.
  assert.equal(sameSweepFamily(gate(0, 0, 0, 'a', 0), gate(1, 0, 0, 'b', 2)), true)
  // A different type at the end of the row never joins the sweep.
  assert.equal(sameSweepFamily(gate(0, 0, 0, 'a'), tvm(1, 0, 0, 'b')), false)
  assert.equal(sameSweepFamily(tvm(0, 0, 0, 'a'), gate(1, 0, 0, 'b')), false)
})

test('a sweep keeps the palette variant apart', () => {
  assert.equal(sweepFamily(bench(0, 0, 0, 'steel-1')), 'bench:steel-1')
  assert.equal(sameSweepFamily(bench(0, 0, 0, 'steel-1', 'a'), bench(2, 0, 0, 'steel-1', 'b')), true)
  // A dragged 2 m 座椅 leaves the 1 m ones standing.
  assert.equal(sameSweepFamily(bench(0, 0, 0, 'steel-1', 'a'), bench(2, 0, 0, 'steel-2', 'b')), false)
  assert.equal(sameSweepFamily(bench(0, 0, 0, 'steel-1', 'a'), bench(2, 0, 0, 'seat-1', 'b')), false)
  // A 横版 16:9 广告牌 does not take the portrait panels with it.
  assert.equal(sweepFamily(billboard(0, 0, 0, 'wide')), 'billboard:wide')
  assert.equal(sameSweepFamily(billboard(0, 0, 0, 'wide', 'a'), billboard(1, 0, 0, 'wide', 'b')), true)
  assert.equal(sameSweepFamily(billboard(0, 0, 0, 'wide', 'a'), billboard(1, 0, 0, 'portrait', 'b')), false)
  // A 双开 stainless 门 does not collect the single wooden ones beside it: the family
  // key is the variant, and the variant is the leaf count *and* the material.
  assert.equal(sweepFamily(door(0, 0, 0, 'steel-2')), 'door:steel-2')
  assert.equal(sameSweepFamily(door(0, 0, 0, 'steel-2', 'a'), door(2, 0, 0, 'steel-2', 'b')), true)
  assert.equal(sameSweepFamily(door(0, 0, 0, 'steel-2', 'a'), door(2, 0, 0, 'steel-1', 'b')), false)
  assert.equal(sameSweepFamily(door(0, 0, 0, 'steel-2', 'a'), door(2, 0, 0, 'wood-2', 'b')), false)
  // The two 指示牌 mounts are two pieces off one palette row: a drag takes the boards
  // hung over the concourse and leaves the ones bolted to the wall — and a legacy sign
  // with no mount at all is the hung board it was drawn as.
  assert.equal(sweepFamily(sign(0, 0, 0, 'wall')), 'sign:wall')
  assert.equal(sweepFamily(sign(0, 0, 0, 'ceiling')), 'sign:ceiling')
  assert.equal(sweepFamily(sign(0, 0, 0, undefined)), 'sign:ceiling')
  assert.equal(sameSweepFamily(sign(0, 0, 0, 'wall', 'a'), sign(1, 0, 0, 'wall', 'b')), true)
  assert.equal(sameSweepFamily(sign(0, 0, 0, 'wall', 'a'), sign(1, 0, 0, 'ceiling', 'b')), false)
  assert.equal(sameSweepFamily(sign(0, 0, 0, undefined, 'a'), sign(1, 0, 0, 'ceiling', 'b')), true)
  // A 公交站 sweeps by shelter length and a 灯具 by housing shape: a short
  // shelter leaves the long ones standing, and a round diffuser leaves the
  // rectangular battens — the key is the variant, as with benches and doors.
  assert.equal(sweepFamily(busstop(0, 0, 0, 'short')), 'busstop:short')
  assert.equal(sameSweepFamily(busstop(0, 0, 0, 'short', 'a'), busstop(1, 0, 0, 'short', 'b')), true)
  assert.equal(sameSweepFamily(busstop(0, 0, 0, 'short', 'a'), busstop(1, 0, 0, 'long', 'b')), false)
  assert.equal(sweepFamily(light(0, 0, 0, 'circular')), 'light-circular')
  assert.equal(sameSweepFamily(light(0, 0, 0, 'circular', 'a'), light(1, 0, 0, 'circular', 'b')), true)
  assert.equal(sameSweepFamily(light(0, 0, 0, 'circular', 'a'), light(1, 0, 0, 'rectangular', 'b')), false)
  // A 导向柱 and a 通风口 have no variant: the type alone is the family.
  assert.equal(sweepFamily(guidepost(0, 0, 0)), 'guidepost')
  assert.equal(sweepFamily(vent(0, 0, 0)), 'vent')
})

test('a sweep collects the floor equipment by variant, and never the tactile', () => {
  const psd = (height, id = 'psd-1') => ({ id, type: 'psd-end', x: 0, y: 0, z: 0, cfg: { psd: height } })
  const mark = (variant, id = 'mark-1') => ({ id, type: 'floor-mark', x: 0, y: 0, z: 0, cfg: { variant } })
  const unit = (id = 'ac-1') => ({ id, type: 'ac-unit', x: 0, y: 0, z: 0, cfg: {} })
  const cabinet = (id = 'cab-1') => ({ id, type: 'electrical-cabinet', x: 0, y: 0, z: 0, cfg: {} })
  const strip = (variant, id = 'tac-1') => ({ id, type: 'tactile', x: 0, y: 0, z: 0, cfg: { variant } })
  // A 屏蔽端门 sweeps by screen height: a 半高 return leaves the 全高 ones standing.
  assert.equal(sweepFamily(psd('half')), 'psd-end:half')
  assert.equal(sweepFamily(psd('full')), 'psd-end:full')
  assert.equal(sameSweepFamily(psd('half', 'a'), psd('half', 'b')), true)
  assert.equal(sameSweepFamily(psd('half', 'a'), psd('full', 'b')), false)
  // A 地面指示 sweeps by marking: a boarding queue leaves the waiting boxes alone.
  assert.equal(sweepFamily(mark('boarding')), 'floor-mark:boarding')
  assert.equal(sameSweepFamily(mark('boarding', 'a'), mark('boarding', 'b')), true)
  assert.equal(sameSweepFamily(mark('boarding', 'a'), mark('waiting', 'b')), false)
  // A legacy 设备柜 sweeps as switchgear, separate from the other cabinet styles.
  assert.equal(sweepFamily(unit()), 'ac-unit')
  const compactFloor = { id: 'ac-cf', type: 'ac-unit', x: 0, y: 0, z: 0, cfg: { variant: 'compact' } }
  const compactWall = { id: 'ac-cw', type: 'ac-unit', x: 0, y: 0, z: 0, cfg: { variant: 'compact', mount: 'wall' } }
  assert.equal(sweepFamily(compactFloor), 'ac-unit-compact')
  assert.equal(sweepFamily(compactWall), 'ac-unit-compact:wall')
  assert.equal(sameSweepFamily(unit('a'), compactFloor), false)
  assert.equal(sameSweepFamily(compactFloor, compactWall), false)
  assert.equal(sweepFamily(cabinet()), 'electrical-cabinet')
  assert.equal(sameSweepFamily(cabinet('a'), { ...cabinet('b'), cfg: { variant: 'switchgear' } }), true)
  assert.equal(sameSweepFamily(cabinet('a'), { ...cabinet('b'), cfg: { variant: 'regulated' } }), false)
  assert.equal(sameSweepFamily(unit('a'), unit('b')), true)
  assert.equal(sameSweepFamily(unit('a'), cabinet('b')), false)
  // A 盲道 is deliberately unswept: it is laid (and torn out) as a straight run
  // by its own drag, so a delete sweep must not collect it.
  assert.equal(sweepFamily(strip('guide')), null)
  assert.equal(sweepFamily(strip('warning')), null)
  assert.equal(sweepFamily(strip('warning-strip')), null)
  assert.equal(sameSweepFamily(strip('guide', 'a'), strip('guide', 'b')), false)
})

test('a legacy piece with no variant reads as the palette default it is drawn as', () => {
  // A pre-variant save (or a station built by an older room builder) carries no
  // `cfg.variant`; the family key comes from the same spec table the model is
  // drawn from, so it still matches a freshly placed piece of that default.
  assert.equal(sweepFamily(bench(0, 0, 0, undefined)), sweepFamily(bench(0, 0, 0, 'steel-1')))
  assert.equal(sweepFamily(billboard(0, 0, 0, undefined)), sweepFamily(billboard(0, 0, 0, 'wide')))
  assert.equal(sameSweepFamily(bench(0, 0, 0, undefined, 'a'), bench(2, 0, 0, 'steel-1', 'b')), true)
  assert.equal(sweepFamily(door(0, 0, 0, undefined)), sweepFamily(door(0, 0, 0, 'steel-1')), 'a 门 with no variant is the 单开 不锈钢 door')
})

test('a room, a rail, an exit, a staircase or a 围栏 is never swept', () => {
  // Each of these is one structure with its own teardown: a room folds its auto
  // walls away, a rail goes through the line manager, an exit frees its letter,
  // a staircase spans storeys, and a 围栏 already drags out a straight run.
  const unSweepable = [fence(0, 0, 0), track(0, 0, 0), exit(0, 0, 0), stair(0, 0, 0), shop(), platformEdge(0, 0, 0)]
  for (const mod of unSweepable) {
    assert.equal(sweepFamily(mod), null, `${mod.type} must not be sweepable`)
    assert.equal(sameSweepFamily(mod, { ...mod, id: 'other' }), false, `${mod.type} must not match itself`)
  }
})

test('every 设备 / 装饰 type a sweep may collect is listed', () => {
  // The list is deliberately explicit: adding a palette piece without deciding
  // its teardown leaves it un-sweepable (a safe default), and this test is where
  // that decision is written down.
  const sweepable = ['gate', 'tvm', 'vending', 'escalator', 'walkway', 'lift', 'bench', 'shelf', 'desk', 'checkout', 'cubicle', 'sink', 'urinal', 'mirror', 'guidepost', 'busstop', 'bin', 'extinguisher', 'vent', 'light', 'tunnel-fixture', 'clock', 'cctv', 'billboard', 'glass', 'door', 'calligraphy', 'linemap', 'tv', 'sign', 'psd-end', 'floor-mark', 'ac-unit', 'electrical-cabinet', 'tree', 'hanger', 'pillar', 'court']
  // A 灯具 and a 公交站 only exist with a variant, so the list entry carries
  // the palette default the piece is drawn as — and so do the 屏蔽端门 and the
  // 地面指示, whose sweep family is their height and their marking.
  const variantCfg = {
    busstop: { variant: 'short' },
    light: { variant: 'circular' },
    'psd-end': { psd: 'half' },
    'floor-mark': { variant: 'boarding' },
    'tunnel-fixture': { variant: 'wall-light' },
    hanger: { mount: 'roof' },
    pillar: { size: 'slim', height: 5 },
    court: { variant: 'pickleball' },
  }
  for (const type of sweepable) {
    const mod = { id: `m-${type}`, type, x: 0, y: 0, z: 0, cfg: variantCfg[type] ?? {} }
    const family = sweepFamily(mod)
    assert.ok(family === type || family.startsWith(`${type}:`) || family.startsWith(`${type}-`), `${type} should be sweepable, got ${family}`)
    // The same piece turned a quarter is the same target.
    assert.equal(sameSweepFamily(mod, { ...mod, id: 'other', rot: 3 }), true, `${type} should match its own type`)
  }
})

test('the pointer path between two move events is sampled, both ends included', () => {
  // A 6 px hop is one sample — the event position itself.
  assert.deepEqual(sweepSamples({ x: 10, y: 10 }, { x: 13, y: 14 }), [{ x: 13, y: 14 }])
  // A still pointer samples its own position, so a press that never moves is
  // still tested once.
  assert.deepEqual(sweepSamples({ x: 4, y: 4 }, { x: 4, y: 4 }), [{ x: 4, y: 4 }])
  // A real jump is walked end to end: the last sample is exactly the event
  // position, so a piece under the pointer is never missed by rounding.
  const step = sweepSamples({ x: 0, y: 0 }, { x: 60, y: 0 })
  assert.equal(step.length, Math.ceil(60 / SWEEP_STEP_PX))
  assert.deepEqual(step[step.length - 1], { x: 60, y: 0 })
  assert.ok(Math.abs(step[0].x - SWEEP_STEP_PX) < 1e-9, `first sample after one step, got ${step[0].x}`)
  // Samples are evenly spaced and strictly forward, so a line of 1 m cells at
  // any zoom is crossed in order.
  for (let i = 1; i < step.length; i++) assert.ok(step[i].x > step[i - 1].x)
})

test('a teleport is sampled at a bounded resolution, never skipped', () => {
  const far = sweepSamples({ x: 0, y: 0 }, { x: 100000, y: 0 })
  assert.equal(far.length, SWEEP_MAX_SAMPLES)
  assert.deepEqual(far[far.length - 1], { x: 100000, y: 0 })
  // A diagonal keeps the direction of travel: every sample is on the segment.
  const diag = sweepSamples({ x: 0, y: 0 }, { x: 30, y: 30 })
  for (const p of diag) assert.ok(Math.abs(p.x - p.y) < 1e-9)
})

test('a dragged sweep collects every matching piece the pointer passes through', () => {
  // A gate line along x at 100 px per cell, and a TVM sitting at the far end.
  // The picker stands in for `scene.pickModule`: it answers with whatever piece
  // covers that pixel column.
  const mods = [gate(0, 0, 0, 'g0'), gate(1, 0, 0, 'g1'), gate(2, 0, 0, 'g2'), tvm(3, 0, 0, 't0')]
  const pick = (x) => mods.find((m) => x >= m.x * 100 && x < (m.x + 1) * 100)?.id ?? null

  // Press on the first gate, then drag one cell to the right: the second joins.
  const ids = ['g0']
  assert.equal(sweepThrough(ids, 'gate', { x: 50, y: 50 }, { x: 150, y: 50 }, pick, mods), 1)
  assert.deepEqual(ids, ['g0', 'g1'])
  // A fast flick that jumps two cells still tests the ground it crossed, so the
  // middle gate is not skipped by a frame that landed past it.
  assert.equal(sweepThrough(ids, 'gate', { x: 150, y: 50 }, { x: 350, y: 50 }, pick, mods), 1)
  assert.deepEqual(ids, ['g0', 'g1', 'g2'])
  // The TVM at the end of the row never joins the gate sweep.
  assert.equal(sweepThrough(ids, 'gate', { x: 250, y: 50 }, { x: 380, y: 50 }, pick, mods), 0)
  assert.deepEqual(ids, ['g0', 'g1', 'g2'])
  // Crossing back over a piece already pending adds nothing (and never drops one).
  assert.equal(sweepThrough(ids, 'gate', { x: 350, y: 50 }, { x: 50, y: 50 }, pick, mods), 0)
  assert.deepEqual(ids, ['g0', 'g1', 'g2'])
  // Bare floor on the way contributes nothing.
  assert.equal(sweepThrough(ids, 'gate', { x: 350, y: 50 }, { x: 900, y: 50 }, pick, mods), 0)
  assert.deepEqual(ids, ['g0', 'g1', 'g2'])
})

test('a sweep of one is the plain single-piece bulldoze', () => {
  const mods = [gate(0, 0, 0, 'g0'), tvm(4, 0, 0, 't0')]
  const ids = ['g0']
  // A drag that crosses only its own piece leaves the list at one id, which the
  // release routes through the ordinary single-module teardown.
  assert.equal(sweepThrough(ids, 'gate', { x: 10, y: 10 }, { x: 30, y: 12 }, () => 'g0', mods), 0)
  assert.deepEqual(ids, ['g0'])
})

test('a swept run is bulldozed in one state, leaving everything else standing', () => {
  const state = toState({
    name: 't',
    seed: 1,
    cells: [
      { x: 0, y: 0, z: 0, fill: 'solid' },
      { x: 1, y: 0, z: 0, fill: 'solid' },
    ],
    modules: [gate(0, 0, 0, 'g1'), gate(1, 0, 0, 'g2'), gate(2, 0, 0, 'g3'), tvm(3, 0, 0, 't1')],
    lines: [],
  })
  const next = removeSweptModules(state, ['g1', 'g3'])
  assert.deepEqual(next.modules.map((m) => m.id), ['g2', 't1'])
  // The floor the pieces stood on is untouched: a bulldoze never digs.
  assert.deepEqual(next.cells, state.cells)
  // Nothing swept, no new state: the caller can commit unconditionally and a
  // no-op release still leaves the undo stack alone.
  assert.equal(removeSweptModules(state, []), state)
  assert.equal(removeSweptModules(state, ['missing']), state)
})

test('traffic-light sweeps separate cantilever lengths and pedestrian signals while matching legacy poles', () => {
  const tl = (variant, id = 'tl-1') => ({ id, type: 'traffic-light', x: 0, y: 0, z: 0, rot: 0, cfg: variant ? { variant } : {} })
  assert.equal(sweepFamily(tl(undefined)), 'traffic-light')
  assert.equal(sweepFamily(tl('pole')), 'traffic-light')
  assert.equal(sweepFamily(tl('arm-3')), 'traffic-light-arm-3')
  assert.equal(sweepFamily(tl('arm-6')), 'traffic-light-arm-6')
  assert.equal(sweepFamily(tl('arm-9')), 'traffic-light-arm-9')
  assert.equal(sweepFamily(tl('arm-12')), 'traffic-light-arm-12')
  assert.equal(sweepFamily(tl('pedestrian')), 'traffic-light-pedestrian')
  assert.equal(sameSweepFamily(tl(undefined, 'a'), tl('pole', 'b')), true)
  assert.equal(sameSweepFamily(tl('arm-6', 'a'), tl('arm-6', 'b')), true)
  assert.equal(sameSweepFamily(tl('arm-6', 'a'), tl('arm-3', 'b')), false)
  assert.equal(sameSweepFamily(tl('arm-6', 'a'), tl('pedestrian', 'b')), false)
})
