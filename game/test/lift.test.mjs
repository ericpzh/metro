// Elevators (电梯) — GAME-SPEC.md §5.1 / §7.4a.
//
// A lift is a 2 × 2 m vertical shaft with a 1.5 × 1.5 m carriage and one car. Its
// base piece serves the floor one storey up (its model runs on to that floor's
// ceiling) and the player grows it a storey at a time; every walkable floor in
// the column is a stop and the one car delivers each rider to their floor. These
// tests pin down the geometry, the growth, the graph join, and — most
// importantly — that a passenger really rides: they walk into the cabin, are
// pinned to it while it moves, and step out above.
import test from 'node:test'
import assert from 'node:assert/strict'
import { addEquipment, createModule, extendLift, liftInColumn, toState } from '../src/build/model.ts'
import { LIFT_EXTEND, LIFT_RISE, LIFT_STEP, liftDoorDir, liftExtendedDown, liftExtendedUp, liftFootprintCells, liftLandingCells, liftLandingSide, liftModule, liftWithDoorSide } from '../src/sim/lifts.ts'
import { unpackActivity } from '../src/sim/activities.ts'
import { AgentRenderState } from '../src/sim/types.ts'
import { buildGraph, EDGE_KIND } from '../src/sim/station.ts'
import { liftAt, moduleEnvelope, placementBlocked, placementColliders } from '../src/sim/placement.ts'
import { World } from '../src/sim/world.ts'

/** Floors at every storey the tests reach, so a lift has a landing each end. */
function floors(levels) {
  const cells = []
  for (let x = 0; x <= 5; x++) {
    for (let y = 0; y <= 5; y++) {
      for (const z of levels) cells.push({ x, y, z, fill: 'solid' })
    }
  }
  return cells
}

const key = (p) => `${p.x},${p.y},${p.z}`

function edgeKind(g, a, b) {
  for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) if (g.adjTo[e] === b) return g.adjKind[e]
  return -1
}

/** One story above the base: two levels, 0 and LIFT_STEP, with the cap at 2×LIFT_STEP. */
const twoStorey = (x = 2, y = 2, z = 0, rot = 0) => liftExtendedUp(liftModule({ x, y, z }, rot, 'lift-1'), LIFT_STEP)

test('a fresh lift is one story: a 2×2 assembly whose cap is one interval up', () => {
  for (let rot = 0; rot < 4; rot++) {
    const m = createModule('lift', 3, 5, -5, 'l', rot)
    assert.ok(m && m.type === 'lift')
    assert.deepEqual(m.from, { x: 3, y: 5, z: -5 })
    // The top is this story's **cap**; the level it serves is its base, and a
    // story stacked above supplies that base's door and the cabin headroom.
    assert.deepEqual(m.to, { x: 3, y: 5, z: -5 + LIFT_RISE })
    assert.equal(m.rot, rot)
    // The assembly stands on a 2 × 2 m footprint, not one cell.
    assert.deepEqual(
      liftFootprintCells(m).sort(),
      [
        [3, 5],
        [3, 6],
        [4, 5],
        [4, 6],
      ].sort(),
    )
    const env = moduleEnvelope(m)
    assert.equal(env.x1 - env.x0, 2)
    assert.equal(env.y1 - env.y0, 2)
  }
})

test('extending a lift grows it one storey up or down, same column and id', () => {
  const base = liftModule({ x: 2, y: 2, z: 0 }, 0, 'lift-1')
  const up = liftExtendedUp(base)
  const down = liftExtendedDown(base)
  assert.equal(up.to.z, base.to.z + LIFT_EXTEND)
  assert.equal(down.from.z, base.from.z - LIFT_EXTEND)
  assert.deepEqual([up.x, up.y, up.id], [base.x, base.y, base.id])

  const state = toState({ name: 't', seed: 1, cells: floors([0, LIFT_STEP, LIFT_STEP * 2]), modules: [base], lines: [] })
  const grown = extendLift(state, 'lift-1', true)
  assert.equal(grown.modules[0].to.z, LIFT_RISE + LIFT_EXTEND)
  assert.equal(liftInColumn(grown.modules, 2, 2)?.id, 'lift-1')
  assert.equal(liftInColumn(grown.modules, 4, 2), undefined)
})

test('the graph joins the shaft’s levels with one lift car, both ways', () => {
  const data = {
    name: 't',
    seed: 1,
    cells: floors([0, LIFT_STEP, LIFT_STEP * 2]),
    modules: [twoStorey()],
    lines: [],
  }
  const g = buildGraph(data)
  const liftServers = g.servers.filter((s) => s.kind === 'lift')
  assert.equal(liftServers.length, 1, 'a shaft is one car, not one per direction')
  const s = liftServers[0]
  assert.equal(s.lift.stops.length, 2, 'two stories serve 0 and the level above (4)')
  const bottom = g.nodeIndex.get('2,1,0')
  const top = g.nodeIndex.get("2,1,5")
  assert.equal(edgeKind(g, bottom, top), EDGE_KIND.lift)
  assert.equal(edgeKind(g, top, bottom), EDGE_KIND.lift)
})

test('a multi-storey shaft stops at every level in its column', () => {
  const levels = [0, LIFT_STEP, LIFT_STEP * 2, LIFT_STEP * 3]
  const mod = liftExtendedUp(liftExtendedUp(liftExtendedUp(liftModule({ x: 2, y: 2, z: 0 }, 0, 'lift-1'))))
  const g = buildGraph({ name: 't', seed: 1, cells: floors(levels), modules: [mod], lines: [] })
  const s = g.servers.find((x) => x.kind === 'lift')
  assert.equal(s.lift.stops.length, 4)
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      if (i === j) continue
      assert.equal(edgeKind(g, s.lift.stops[i], s.lift.stops[j]), EDGE_KIND.lift)
    }
  }
})

test('only the door landing boards; the whole shaft interior is not walkable', () => {
  const data = {
    name: 't',
    seed: 1,
    cells: floors([0, LIFT_STEP, LIFT_STEP * 2]),
    modules: [twoStorey()],
    lines: [],
  }
  const g = buildGraph(data)
  // The four footprint cells are cabin interior: none may be a graph node.
  assert.equal(g.nodeIndex.get('2,2,0'), undefined, 'the lower-left corner is cabin interior')
  assert.equal(g.nodeIndex.get('3,2,0'), undefined, 'a shaft cell must not be walkable')
  assert.equal(g.nodeIndex.get('2,3,0'), undefined)
  assert.equal(g.nodeIndex.get('3,3,0'), undefined)
  // rot 0: the door faces −y, so the boarding tiles are (2,1) and (3,1).
  assert.notEqual(g.nodeIndex.get('2,1,0'), undefined, 'the door landing is the boarding node')
  const s = g.servers.find((x) => x.kind === 'lift')
  assert.equal(s.lift.stops[0], g.nodeIndex.get('2,1,0'))
})

test('a rotated lift boards only through the door it faces', () => {
  // rot 1 turns the opening to +x, so the landing row is east of the shaft.
  const m = liftExtendedUp(liftModule({ x: 2, y: 2, z: 0 }, 1, 'lift-1'), LIFT_STEP)
  assert.deepEqual(liftLandingCells(m, 0), [
    [4, 2],
    [4, 3],
  ])
  const g = buildGraph({ name: 't', seed: 1, cells: floors([0, LIFT_STEP]), modules: [m], lines: [] })
  const s = g.servers.find((x) => x.kind === 'lift')
  // The stop is the east landing, not the south-west anchor the old code used.
  assert.equal(s.lift.stops[0], g.nodeIndex.get('4,2,0'))
  assert.equal(g.nodeIndex.get('2,2,0'), undefined, 'the corner behind the door is not a stop')
})

test('a shaft may run past a floorless level; only real levels are stops', () => {
  // Three stories (levels 0, 4 and 8) with floors at 0 and 8 but none at 4: two
  // stops, not three; the top of the last story is its cap.
  const data = {
    name: 't',
    seed: 1,
    cells: floors([0, LIFT_STEP * 2]),
    modules: [liftExtendedUp(liftExtendedUp(liftModule({ x: 2, y: 2, z: 0 }, 0, 'lift-1')))],
    lines: [],
  }
  const g = buildGraph(data)
  const s = g.servers.find((x) => x.kind === 'lift')
  assert.equal(s.lift.stops.length, 2, 'the floorless middle level is not a stop')
  const bottom = g.nodeIndex.get('2,1,0')
  const top = g.nodeIndex.get("2,1,10")
  assert.equal(edgeKind(g, bottom, top), EDGE_KIND.lift)
  assert.equal(g.nodeIndex.get("2,1,5"), undefined)
})

test('two lifts may not share space, but a 2 m gap is free', () => {
  const a = liftModule({ x: 2, y: 2, z: 0 }, 0, 'a')
  const same = liftModule({ x: 2, y: 2, z: 0 }, 0, 'b')
  const overlapping = liftModule({ x: 3, y: 2, z: 0 }, 0, 'c')
  const beside = liftModule({ x: 4, y: 2, z: 0 }, 0, 'd')
  assert.equal(placementBlocked([a], same), true)
  assert.equal(placementBlocked([a], overlapping), true, 'a 2×2 shaft overlaps the next cell')
  assert.equal(placementBlocked([a], beside), false, 'the next 2 m bay is free')
})

test('placing a lift appends it and keeps its landings', () => {
  const state = toState({ name: 't', seed: 1, cells: floors([0, LIFT_STEP, LIFT_STEP * 2]), modules: [], lines: [] })
  const mod = createModule('lift', 2, 2, 0, 'lift-1', 0)
  assert.ok(mod)
  const next = addEquipment(state, mod)
  assert.equal(next.modules.length, 1)
  assert.ok(next.cells.some((c) => c.x === 2 && c.y === 2 && c.z === 0))
  assert.ok(next.cells.some((c) => c.x === 2 && c.y === 2 && c.z === LIFT_RISE))
})

test('a passenger rides the car up: walks in, stays in the cabin, steps out above', () => {
  const data = {
    name: 't',
    seed: 1,
    cells: floors([0, LIFT_STEP, LIFT_STEP * 2]),
    modules: [twoStorey()],
    lines: [],
  }
  const w = new World(data, 1)
  const g = w.graph
  const s = g.servers.find((x) => x.kind === 'lift')
  const bottom = g.nodeIndex.get('2,1,0')
  const top = g.nodeIndex.get("2,1,5")
  const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, g.nodeX[bottom], g.nodeY[bottom], g.nodeZ[bottom], 0)
  a.state = 2
  a.server = s.id
  a.liftBoard = bottom
  a.liftDest = top
  a.liftWaitX = g.nodeX[bottom]
  a.liftWaitY = g.nodeY[bottom]
  s.queue.push(a.id)

  let sawAboard = false
  let stayedInCabin = true
  let releasedZ = null
  for (let i = 0; i < 160; i++) {
    w.tickOnce()
    if (a.liftServer >= 0 && a.liftPhase === 1) {
      sawAboard = true
      // Pinned to the cabin: the plan position stays in the 1.5 m carriage,
      // centred on the 2 × 2 assembly (anchor corner + 1 m each way).
      if (Math.abs(a.x - 3) > 0.55 || Math.abs(a.y - 3) > 0.55) stayedInCabin = false
    }
    if (releasedZ === null && a.liftServer === -1 && a.liftBoard === -1) releasedZ = a.z
  }
  assert.ok(sawAboard, 'the passenger never boarded the car')
  assert.ok(stayedInCabin, 'the passenger drifted out of the cabin while riding')
  assert.notEqual(releasedZ, null, 'the passenger never got off')
  assert.ok(Math.abs(releasedZ - g.nodeZ[top]) < 0.05, `released at z=${releasedZ}, expected ${g.nodeZ[top]}`)
})

test('the car pose is deterministic and reports a door fraction in 0..1', () => {
  const make = () => {
    const data = {
      name: 't',
      seed: 1,
      cells: floors([0, LIFT_STEP, LIFT_STEP * 2]),
      modules: [twoStorey()],
      lines: [],
    }
    const w = new World(data, 7)
    const s = w.graph.servers.find((x) => x.kind === 'lift')
    const bottom = w.graph.nodeIndex.get('2,1,0')
    const top = w.graph.nodeIndex.get("2,1,5")
    const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, w.graph.nodeX[bottom], w.graph.nodeY[bottom], w.graph.nodeZ[bottom], 0)
    a.state = 2
    a.server = s.id
    a.liftBoard = bottom
    a.liftDest = top
    s.queue.push(a.id)
    return w
  }
  const a = make()
  const b = make()
  for (let i = 0; i < 60; i++) {
    a.tickOnce()
    b.tickOnce()
  }
  assert.deepEqual([...a.liftRenderState()], [...b.liftRenderState()])
  const pose = a.liftRenderState()
  assert.equal(pose.length, 7)
  assert.ok(pose[5] >= 0 && pose[5] <= 1, `door fraction out of range: ${pose[5]}`)
  assert.ok(pose[6] === 1 || pose[6] === 2, `door side out of range: ${pose[6]}`)
})

test('glazed lift doors keep non-overlapping frame members and a clean centre seam', async () => {
  const THREE = await import('three')
  const { buildModule, createModelMaterials, disposeModelMaterials, disposeObject } = await import('../src/render/models.ts')
  const prevDoc = globalThis.document
  const ctx2d = new Proxy({}, { get: (_t, k) => k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {} })
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) }
  try {
    const mats = createModelMaterials()
    const lift = { ...twoStorey(), cfg: { ...twoStorey().cfg, style: 'glass' } }
    const data = { name: 't', seed: 1, cells: floors([0, LIFT_STEP]), modules: [lift], lines: [] }
    const owned = []
    const root = buildModule(lift, { mats, data, trackCells: new Set(), finish: () => mats.steel, owned })
    try {
      root.updateMatrixWorld(true)
      const landings = root.userData.liftLandings ?? []
      assert.ok(landings.length > 0, 'glazed lift builds landing doors')
      for (const landing of landings) {
        const leaves = landing.userData.doors ?? []
        assert.equal(leaves.length, 4, 'four telescoping leaves per landing')
        // Inner leaves (|x| < 0.3) share the same Y track and must not overlap at x = 0.
        const inner = leaves.filter((l) => Math.abs(l.position.x) < 0.3)
        assert.equal(inner.length, 2)
        const [a, b] = inner.map((l) => {
          const box = new THREE.Box3()
          for (const c of l.children) if (c.isMesh && c.name !== 'door-astragal') box.expandByObject(c)
          return box
        }).sort((p, q) => p.min.x - q.min.x)
        assert.ok(b.min.x >= a.max.x - 1e-6, `inner door leaves must not overlap (${a.max.x} vs ${b.min.x})`)
        // Each glazed leaf's steel frame pieces (2 stiles, 1 top rail, 1 kickplate) must never overlap in volume.
        for (const leaf of leaves) {
          const frameBoxes = leaf.children
            .filter((c) => c.isMesh && c.geometry.type === 'BoxGeometry' && c.name !== 'door-astragal')
            .map((c) => new THREE.Box3().setFromObject(c))
          assert.equal(frameBoxes.length, 4, 'two stiles, one top rail, one kickplate')
          for (let i = 0; i < frameBoxes.length; i++) {
            for (let j = i + 1; j < frameBoxes.length; j++) {
              const p = frameBoxes[i], q = frameBoxes[j]
              const ox = Math.min(p.max.x, q.max.x) - Math.max(p.min.x, q.min.x)
              const oy = Math.min(p.max.y, q.max.y) - Math.max(p.min.y, q.min.y)
              const oz = Math.min(p.max.z, q.max.z) - Math.max(p.min.z, q.min.z)
              assert.ok(ox <= 1e-4 || oy <= 1e-4 || oz <= 1e-4, `glazed door frame pieces ${i} and ${j} overlap (${ox}, ${oy}, ${oz})`)
            }
          }
        }
      }
      // Side shaft-crossbeams must not be coplanar on X with landing sills at the doorway corners.
      const invRoot = root.matrixWorld.clone().invert()
      const sideBeams = []
      const sills = []
      root.traverse((o) => {
        if (!o.isMesh || o.geometry.type !== 'BoxGeometry') return
        const box = new THREE.Box3().setFromObject(o).applyMatrix4(invRoot)
        const sx = box.max.x - box.min.x, sy = box.max.y - box.min.y, sz = box.max.z - box.min.z
        if (o.name === 'shaft-crossbeam' && sy > 1.5) sideBeams.push(box)
        if (sx > 1.6 && sy > 0.2 && sy < 0.25 && Math.abs(sz - 0.07) < 0.005) sills.push(box)
      })
      assert.ok(sideBeams.length > 0 && sills.length > 0, 'found glazed shaft side beams and landing sills')
      for (const sill of sills) {
        for (const beam of sideBeams) {
          assert.ok(Math.abs(sill.max.x - beam.max.x) > 0.01 && Math.abs(sill.min.x - beam.min.x) > 0.01,
            `landing sill X [${sill.min.x}, ${sill.max.x}] must stay clear of side crossbeam X [${beam.min.x}, ${beam.max.x}]`)
        }
      }
    } finally {
      disposeObject(root)
      for (const m of owned) { if (m.map) m.map.dispose(); m.dispose() }
      disposeModelMaterials(mats)
    }
  } finally {
    globalThis.document = prevDoc
  }
})

test('lift envelope matches physical shaft [lo + 1, hi + 1] so clearing escalators and stairs fit above its roof', () => {
  // 4 m lift on B1 (z = -5 -> -1): physical shaft spans [-4, 0], top cap flush with z = 0.
  const lift4 = liftModule({ x: 0, y: 0, z: -5 }, 0, 'lift-4', 4)
  const env4 = moduleEnvelope(lift4)
  assert.deepEqual(env4, { x0: 0, y0: 0, z0: -4, x1: 2, y1: 2, z1: 0 })
  assert.equal(liftAt([lift4], 0, 0, -5)?.id, 'lift-4', 'base level resolves the lift')
  assert.equal(liftAt([lift4], 1, 1, -1)?.id, 'lift-4', 'top cap level still resolves the lift for extension')
  assert.equal(liftAt([lift4], 1, 1, 0), undefined, 'level above the cap is outside the lift')

  // 5 m escalator (B1 -> 1F) whose upper landing sits over the lift's right column (x = 1):
  // its underside clears z = 0 (z0 ≈ +0.072), so both placement orders must be allowed.
  const escClear = createModule('escalator', 10, 0, -5, 'esc-clear', 3)
  assert.deepEqual(placementColliders([lift4], escClear), [], 'escalator clearing the lift roof is allowed')
  assert.deepEqual(placementColliders([escClear], lift4), [], 'lift under a clearing escalator is allowed')

  // Shifted 1 cell further over the lift (upper landing at x = 0): sloped body dips below z = 0 into the shaft.
  const escClip = createModule('escalator', 9, 0, -5, 'esc-clip', 3)
  assert.equal(placementBlocked([lift4], escClip), true, 'escalator dipping into the lift shaft is blocked')

  // 5 m straight stair: upper landing at x = 1 clears the lift; shifted to x = 0 clips into the roof.
  const stairClear = createModule('stair-straight', 9, 0, -5, 'stair-clear', 3)
  const stairClip = createModule('stair-straight', 8, 0, -5, 'stair-clip', 3)
  assert.deepEqual(placementColliders([lift4], stairClear), [], 'stair clearing the lift roof is allowed')
  assert.equal(placementBlocked([lift4], stairClip), true, 'stair dipping into the lift shaft is blocked')

  // Extending the 4 m lift upward through the clearing escalator is still blocked.
  const grown = liftExtendedUp(lift4, 5)
  assert.equal(placementBlocked([escClear], grown), true, 'extending a lift upward into an escalator is blocked')

  // 5 m lift (z = -5 -> 0, top cap at z = 1): upper-storey escalator/stair climbing over its roof clear z = 1.
  const lift5 = liftModule({ x: 0, y: 0, z: -5 }, 0, 'lift-5', 5)
  const escUpperClear = createModule('escalator', -2, 0, 0, 'esc-upper-clear', 1)
  const stairUpperClear = createModule('stair-straight', -2, 0, 0, 'stair-upper-clear', 1)
  const escUpperClip = createModule('escalator', 0, 0, 0, 'esc-upper-clip', 1)
  assert.deepEqual(placementColliders([lift5], escUpperClear), [], 'upper-storey escalator clearing a 5 m lift is allowed')
  assert.deepEqual(placementColliders([lift5], stairUpperClear), [], 'upper-storey stair clearing a 5 m lift is allowed')
  assert.equal(placementBlocked([lift5], escUpperClip), true, 'upper-storey escalator dipping into a 5 m lift cap is blocked')
})

test('lift passengers face into the door while queuing, walk forward boarding and alighting, and face out inside the cabin', () => {
  for (let rot = 0; rot < 4; rot++) for (const doorSide of ['front', 'back']) {
    const base = twoStorey(2, 2, 0, rot)
    const mod = liftWithDoorSide(liftWithDoorSide(base, 0, doorSide), LIFT_STEP, doorSide)
    const w = new World({ name: 'lift-facing', seed: 1, cells: floors([0, LIFT_STEP, LIFT_STEP * 2]), modules: [mod], lines: [] }, 1)
    const g = w.graph
    const s = g.servers.find((x) => x.kind === 'lift')
    const car = s.lift
    const board = car.stops[0]
    const dest = car.stops[1]
    const [fx, fy] = liftDoorDir(car.rot)
    const front = liftLandingSide(car, g.nodeX[board], g.nodeY[board]) === 1
    const ox = front ? fx : -fx, oy = front ? fy : -fy
    const intoDoorYaw = Math.atan2(-oy, -ox)
    const outOfDoorYaw = Math.atan2(oy, ox)

    const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, g.nodeX[board] + ox * 0.15, g.nodeY[board] + oy * 0.15, g.nodeZ[board], 0)
    a.liftBoard = board
    a.liftDest = dest
    a.liftWaitX = g.nodeX[board] + ox * 0.15
    a.liftWaitY = g.nodeY[board] + oy * 0.15
    w.joinServer(a, s.id)

    const out = new Float32Array(6)
    w.writeTransfer(out)
    const [qKind, , qYaw] = unpackActivity(out[4])
    assert.equal(qKind, 12, `rot=${rot} ${doorSide} queuing passenger packs Wait activity`)
    assert.ok(Math.cos(qYaw - intoDoorYaw) > 0.99, `rot=${rot} ${doorSide} queuing passenger must face INTO elevator door, got cos=${Math.cos(qYaw - intoDoorYaw).toFixed(3)}`)

    let sawBoardWalk = false
    let sawCabinFacingOut = false
    let sawExitWalk = false
    for (let t = 0; t < 160; t++) {
      const prevPhase = a.liftPhase
      const prevServer = a.liftServer
      w.tickOnce()
      w.writeTransfer(out)
      const renderState = out[3]
      const [actKind, , actYaw] = unpackActivity(out[4])
      if (prevServer < 0 && a.liftServer >= 0) {
        // Boarding tick: moving from landing into cabin must animate Walking with no backwards override.
        assert.equal(renderState, AgentRenderState.Walking, `rot=${rot} ${doorSide} boarding tick must walk, not slide`)
        assert.equal(actKind, 0, `rot=${rot} ${doorSide} boarding tick must not override yaw with Lift/Wait`)
        sawBoardWalk = true
      } else if (prevPhase === 1 && a.liftPhase === 1 && a.liftServer >= 0) {
        assert.equal(renderState, AgentRenderState.Riding, `rot=${rot} ${doorSide} cabin ride stands still`)
        assert.ok(actKind === 8 || actKind === 12, `rot=${rot} ${doorSide} cabin rider faces door via Lift/Wait, got ${actKind}`)
        assert.ok(Math.cos(actYaw - outOfDoorYaw) > 0.99, `rot=${rot} ${doorSide} cabin rider must face OUT door`)
        sawCabinFacingOut = true
      } else if (prevServer >= 0 && a.liftServer < 0) {
        assert.equal(renderState, AgentRenderState.Walking, `rot=${rot} ${doorSide} alighting tick must walk out`)
        assert.equal(actKind, 0, `rot=${rot} ${doorSide} alighting tick clears cabin activity`)
        sawExitWalk = true
        break
      }
    }
    assert.ok(sawBoardWalk && sawCabinFacingOut && sawExitWalk, `rot=${rot} ${doorSide} full lift cycle observed`)
  }
})
