import test from 'node:test'
import assert from 'node:assert/strict'
import { createModule, removeModule, toState } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import {
  aimWallMountedFace,
  allowsNarrowWallFace,
  autofaceWallMount,
  equipmentReason,
  moveCandidate,
  moduleEnvelope,
  placementColliders,
  wallDecorAnchorZ,
  wallFaceOf,
} from '../src/sim/placement.ts'
import { wallFaceSupported } from '../src/sim/bracketFaces.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'

function solid(x, y, z, ...tags) {
  return { x, y, z, fill: 'solid', ...(tags.length ? { tags } : {}) }
}

function floorGrid(x0 = 0, x1 = 10, y0 = 0, y1 = 10) {
  const out = []
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(solid(x, y, 0))
  return out
}

test('wall lights (spot & wall) snap and validate on half-walls, corners, plan triangles, and upper wedges', () => {
  // 1. Half-wall inner face (the exact bug scenario: light-spot on half-wall:n inner face at y = 5.5)
  const halfWall = [...floorGrid(), solid(4, 5, 2, 'half-wall:n')]
  for (const id of ['light-spot', 'light-wall']) {
    const draft = createModule(id, 4, 4, 1, 'l1', 0)
    const snapped = aimWallMountedFace(halfWall, draft, [4, 5, 2], [4, 4, 2], [4.5, 5.5, 2.5], halfWall.at(-1))
    assert.ok(snapped, `${id} snaps to half-wall:n inner face`)
    assert.equal(snapped.x, 4)
    assert.equal(snapped.y, 5)
    assert.equal(snapped.z, 1)
    assert.equal(snapped.cfg.wallFace.x, 0.5)
    assert.equal(snapped.cfg.wallFace.y, 0.5)
    assert.ok(Math.abs(Math.sin((snapped.cfg.wallFace.turn - 2) * Math.PI / 4)) < 1e-8)
    assert.equal(equipmentReason(halfWall, [], snapped), '', `${id} is accepted on half-wall inner face`)
    assert.equal(autofaceWallMount(halfWall, snapped, [4.5, 5.5], [], [0, 1]).rot, snapped.rot)
  }

  // 2. Thin corner & side/end of thin wall (0.5 m narrow faces): allowlist (light-spot, light-wall, tunnel-junction-box) fits; wider pieces refused
  const corner = [...floorGrid(), solid(6, 6, 2, 'half-corner:e')]
  for (const id of ['light-spot', 'light-wall', 'tunnel-junction-box']) {
    let draft = createModule(id, 6, 5, 1, `c-${id}`, 0)
    if (id === 'tunnel-junction-box') draft = { ...draft, z: wallDecorAnchorZ(draft, 2) }
    assert.equal(allowsNarrowWallFace(draft), true, `${id} is on the narrow-face allowlist`)
    const snapped = aimWallMountedFace(corner, draft, [6, 6, 2], [6, 5, 2], [6.7, 6.5, 2.5], corner.at(-1))
    assert.ok(snapped, `${id} snaps to thin corner`)
    assert.equal(snapped.cfg.wallFace.x, 0.75)
    assert.equal(snapped.cfg.wallFace.y, 0.5)
    assert.equal(equipmentReason(corner, [], snapped), '', `${id} fits on a 0.5 m thin corner face`)
  }
  // Side/end face of a thin wall (half-wall:n east end x = 1, y in [0.5, 1], width 0.5 m)
  for (const id of ['light-spot', 'light-wall', 'tunnel-junction-box']) {
    let draft = createModule(id, 5, 5, 1, `e-${id}`, 0)
    if (id === 'tunnel-junction-box') draft = { ...draft, z: wallDecorAnchorZ(draft, 2) }
    const snapped = aimWallMountedFace(halfWall, draft, [4, 5, 2], [5, 5, 2], [5, 5.75, 2.5], halfWall.at(-1))
    assert.ok(snapped, `${id} snaps to thin wall side/end face`)
    assert.equal(snapped.cfg.wallFace.x, 1)
    assert.equal(snapped.cfg.wallFace.y, 0.75)
    assert.equal(equipmentReason(halfWall, [], snapped), '', `${id} fits on a 0.5 m thin wall end face`)
  }
  // Non-allowlisted wider fixture is refused on a lone 0.5 m corner face
  const wideLight = createModule('tunnel-wall-light', 6, 5, 1, 'twl', 0)
  assert.equal(allowsNarrowWallFace(wideLight), false)
  const wideCorner = aimWallMountedFace(corner, wideLight, [6, 6, 2], [6, 5, 2], [6.7, 6.5, 2.5], corner.at(-1))
  assert.ok(wideCorner)
  assert.equal(equipmentReason(corner, [], wideCorner), 'wall', 'non-allowlisted 0.83 m tunnel-wall-light is refused on a 0.5 m corner')

  // 2b. Thick pillar mounting for allowlisted compact wall fixtures
  const thickPillar = { id: 'p-thick', type: 'pillar', x: 6, y: 2, z: 0, rot: 0, cfg: { size: 'thick', height: 5 } }
  const slimPillar = { id: 'p-slim', type: 'pillar', x: 8, y: 2, z: 0, rot: 0, cfg: { size: 'slim', height: 5 } }
  for (const id of ['light-wall', 'light-spot', 'tunnel-junction-box']) {
    const draft = createModule(id, 6, 3, 1, `p-${id}`, 0)
    const snapped = aimWallMountedFace(floorGrid(), draft, [6, 2, 2], [6, 3, 2], [6.5, 2.98, 2.5], undefined, thickPillar)
    assert.ok(snapped, `${id} snaps onto thick pillar`)
    assert.equal(snapped.cfg.pillarId, 'p-thick')
    assert.equal(snapped.x, 6)
    assert.equal(snapped.y, 2)
    assert.ok(Math.abs(snapped.cfg.wallFace.y - (0.5 + 0.488)) < 1e-6)
    assert.equal(equipmentReason(floorGrid(), [thickPillar], snapped), '', `${id} is accepted on thick pillar`)
    assert.deepEqual(placementColliders([thickPillar], snapped, floorGrid()), [], `${id} does not collide with host thick pillar`)
    // Deleting the thick pillar cascades to its attached fixture
    const withFixture = toState({ name: 'pillar-test', cells: floorGrid(), modules: [thickPillar, snapped], lines: [] })
    const afterDelete = removeModule(withFixture, 'p-thick')
    assert.equal(afterDelete.modules.length, 0, `deleting thick pillar removes attached ${id}`)
    // Slim pillar is not accepted
    assert.equal(aimWallMountedFace(floorGrid(), draft, [8, 2, 2], [8, 3, 2], [8.5, 2.8, 2.5], undefined, slimPillar), null)
  }
  // Non-allowlisted wide fixture does not snap onto thick pillar
  assert.equal(aimWallMountedFace(floorGrid(), createModule('mirror', 6, 3, 1, 'pm', 0), [6, 2, 2], [6, 3, 2], [6.5, 2.98, 2.5], undefined, thickPillar), null)

  // 3. Plan triangle 45° diagonal face
  const triPlan = [...floorGrid(), solid(6, 6, 2, 'tri-plan:w')]
  for (const id of ['light-spot', 'light-wall']) {
    const d = createModule(id, 7, 6, 1, 'tp', 0)
    const snapped = aimWallMountedFace(triPlan, d, [6, 6, 2], [7, 6, 2], [6.5, 6.5, 2.5], triPlan.at(-1))
    assert.ok(snapped)
    assert.ok(Math.abs(Math.sin((snapped.cfg.wallFace.turn - (-0.5)) * Math.PI / 4)) < 1e-8)
    assert.equal(snapped.cfg.wallFace.x, 0.5)
    assert.equal(snapped.cfg.wallFace.y, 0.5)
    assert.equal(equipmentReason(triPlan, [], snapped), '', `${id} mounts flush at 45° on tri-plan diagonal`)
  }

  // 4. Upper wedge triangular end face: light-spot shifts down (-0.12) and mounts near thick corner
  const triUpper = [...floorGrid(), solid(6, 6, 2, 'tri-upper:n')]
  const upperSpot = aimWallMountedFace(triUpper, createModule('light-spot', 7, 6, 1, 'tu', 0),
    [6, 6, 2], [7, 6, 2], [7, 6.85, 2.3], triUpper.at(-1))
  assert.ok(upperSpot)
  assert.equal(upperSpot.cfg.wallFace.lift, -0.12)
  assert.equal(equipmentReason(triUpper, [], upperSpot), '', 'light-spot mounts on tri-upper end face')
})

test('all other wall-mounted object types mount on multi-cell half-walls and 45° plan triangles', () => {
  // Build a 4-wide x 4-tall half-wall:n wall at x = 2..5, y = 5, z = 1..4
  const cells = [...floorGrid()]
  for (let x = 2; x <= 5; x++) {
    for (let z = 1; z <= 4; z++) cells.push(solid(x, 5, z, 'half-wall:n'))
  }
  const hitCell = cells.find(c => c.x === 3 && c.y === 5 && c.z === 2)

  // Multi-cell and single-cell wall-mounted types on half-wall:n inner face (y = 5.5)
  const cases = [
    ['billboard-wide', 3, 4, 0, true],
    ['glass-2x2', 3, 4, 1, false],
    ['mirror', 3, 4, 1, false],
    ['linemap-wall', 3, 4, 0, false],
    ['monitor-wall', 3, 4, 0, false],
    ['sign-wall', 3, 4, 0, true],
    ['urinal', 3, 4, 0, false],
    ['tvm-recharge-wall', 3, 4, 0, false],
    ['tunnel-wall-light', 3, 4, 1, true],
    ['exit-doorway-2', 3, 4, 0, false],
  ]

  for (const [paletteId, x, y, z, alignZ] of cases) {
    let draft = createModule(paletteId, x, y, z, `m-${paletteId}`, 0)
    if (draft.type === 'exit' && draft.cfg.style === 'doorway') draft.cfg.mountZ = 2
    if (alignZ) draft = { ...draft, z: wallDecorAnchorZ(draft, 2) }
    const snapped = aimWallMountedFace(cells, draft, [3, 5, 2], [3, 4, 2], [3.5, 5.5, 2.5], hitCell)
    assert.ok(snapped, `${paletteId} snaps onto half-wall inner face`)
    assert.ok(Math.abs(Math.sin((snapped.cfg.wallFace.turn - 2) * Math.PI / 4)) < 1e-8)
    assert.equal(equipmentReason(cells, [], snapped), '', `${paletteId} is accepted on half-wall run`)
  }

  // A 3 m wide monitor-wall is refused on a 1 m wide half-wall
  const narrow = [...floorGrid(), solid(3, 5, 1, 'half-wall:n'), solid(3, 5, 2, 'half-wall:n'), solid(3, 5, 3, 'half-wall:n')]
  const mon = aimWallMountedFace(narrow, createModule('monitor-wall', 3, 4, 0, 'mon', 0),
    [3, 5, 2], [3, 4, 2], [3.5, 5.5, 2.5], narrow.find(c => c.z === 2))
  assert.ok(mon)
  assert.equal(equipmentReason(narrow, [], mon), 'wall', '3 m monitor-wall is refused on 1 m half-wall')

  // 1 m wall mounts on a 45° tri-plan column (z = 1..3), and a 2-block diagonal for 2 m doorway exit
  const triCol = [...floorGrid(), solid(6, 6, 1, 'tri-plan:w'), solid(6, 6, 2, 'tri-plan:w'), solid(6, 6, 3, 'tri-plan:w')]
  const triHit = triCol.find(c => c.x === 6 && c.y === 6 && c.z === 2)
  for (const id of ['urinal', 'tvm-recharge-wall', 'mirror', 'tunnel-wall-light']) {
    const draft = createModule(id, 7, 6, id === 'mirror' || id === 'tunnel-wall-light' ? 1 : 0, `t-${id}`, 0)
    const snapped = aimWallMountedFace(triCol, draft, [6, 6, 2], [7, 6, 2], [6.5, 6.5, 2.5], triHit)
    assert.ok(snapped, `${id} snaps onto tri-plan diagonal`)
    assert.equal(equipmentReason(triCol, [], snapped), '', `${id} is accepted on tri-plan diagonal`)
  }
  // 3-block 45° diagonal (len = 3*sqrt(2) ≈ 4.24 m) supports a 3 m exit-doorway-1
  const triDiag = [...triCol, solid(7, 5, 2, 'tri-plan:w'), solid(5, 7, 2, 'tri-plan:w')]
  const exitDraft = createModule('exit-doorway-1', 7, 6, 0, 't-exit', 0)
  exitDraft.cfg.mountZ = 2
  const exitSnapped = aimWallMountedFace(triDiag, exitDraft, [6, 6, 2], [7, 6, 2], [6.5, 6.5, 2.5], triHit)
  assert.ok(exitSnapped)
  assert.equal(equipmentReason(triDiag, [], exitSnapped), '', 'exit-doorway-1 fits on a 3-block tri-plan diagonal')
})

test('wallFace checks clearance against blocking solids, persists through save/load, and strips when moved to full wall', () => {
  const halfWall = [...floorGrid(), solid(4, 5, 2, 'half-wall:n')]
  const spot = aimWallMountedFace(halfWall, createModule('light-spot', 4, 4, 1, 'l1', 0),
    [4, 5, 2], [4, 4, 2], [4.5, 5.5, 2.5], halfWall.at(-1))
  assert.equal(equipmentReason(halfWall, [], spot), '')

  // Blocking solid cell directly in front of the inner face
  const blocked = [...halfWall, solid(4, 4, 2)]
  // Note: light-spot projects 0.44 m from y = 5.5 -> y = 5.06 (still inside y in [5, 6]),
  // while a half-wall:s at (4, 5, 2) or a full block overlapping its projection blocks it:
  const blockedInCell = [...floorGrid(), solid(4, 5, 2, 'half-wall:n'), solid(4, 5, 2, 'half-wall:s')]
  assert.ok(moduleEnvelope(spot).y0 >= 5.05 && moduleEnvelope(spot).y1 <= 5.51)
  assert.equal(equipmentReason(blockedInCell, [], spot), 'occupied', 'solid overlapping front projection is refused')
  assert.equal(equipmentReason(blocked, [], spot), '', 'solid across cell boundary beyond 0.44 m projection does not collide')

  // Save/load round-trip preserves wallFace
  const state = toState({ name: 'wall-face-test', cells: halfWall, modules: [spot], lines: [] })
  const parsed = parse(serialize(state))
  assert.ok(parsed.ok)
  const restored = parsed.state.modules.find(m => m.id === 'l1')
  assert.deepEqual(restored.cfg.wallFace, spot.cfg.wallFace)
  assert.equal(equipmentReason(parsed.state.cells, [], restored), '')
  assert.notEqual(moduleGhostKey(spot), moduleGhostKey({ ...spot, cfg: { ...spot.cfg, wallFace: undefined } }))

  // Moving onto a normal full wall strips wallFace
  const fullWall = [...floorGrid(), solid(8, 8, 2)]
  const moved = moveCandidate(fullWall, [spot], spot, { x: 8, y: 9, z: 1 }, 0, [8.5, 9])
  assert.equal(moved.reason, '')
  assert.equal(wallFaceOf(moved.module), undefined)
})

test('all wall decor snaps cleanly onto both sides of centered thin walls and centered corners', () => {
  // 4-wide x 4-tall centered X thin wall at x = 2..5, y = 5, z = 1..4 (y in [5.25, 5.75])
  const cells = [...floorGrid()]
  for (let x = 2; x <= 5; x++) {
    for (let z = 1; z <= 4; z++) cells.push(solid(x, 5, z, 'half-wall:cx'))
  }
  const hitCell = cells.find(c => c.x === 3 && c.y === 5 && c.z === 2)

  // Multi-cell and single-cell wall decor on BOTH north (y = 5.75) and south (y = 5.25) faces
  const cases = [
    ['light-wall', 3, 4, 1, false],
    ['light-spot', 3, 4, 1, false],
    ['exit-light-wall', 3, 4, 1, false],
    ['tunnel-junction-box', 3, 4, 1, false],
    ['billboard-wide', 3, 4, 0, true],
    ['glass-2x2', 3, 4, 1, false],
    ['mirror', 3, 4, 1, false],
    ['linemap-wall', 3, 4, 0, false],
    ['monitor-wall', 3, 4, 0, false],
    ['sign-wall', 3, 4, 0, true],
    ['urinal', 3, 4, 0, false],
    ['tvm-recharge-wall', 3, 4, 0, false],
    ['tunnel-wall-light', 3, 4, 1, true],
    ['exit-doorway-2', 3, 4, 0, false],
  ]

  for (const [paletteId, x, y, z, alignZ] of cases) {
    for (const [sideLabel, placeY, pointY, expectedTurn, expectedLocalY] of [
      ['south', 4, 5.25, 2, 0.25],
      ['north', 6, 5.75, 0, 0.75],
    ]) {
      let draft = createModule(paletteId, x, placeY, z, `c-${paletteId}-${sideLabel}`, 0)
      if (draft.type === 'exit' && draft.cfg.style === 'doorway') draft.cfg.mountZ = 2
      if (alignZ) draft = { ...draft, z: wallDecorAnchorZ(draft, 2) }
      const snapped = aimWallMountedFace(cells, draft, [3, 5, 2], [3, placeY, 2], [3.5, pointY, 2.5], hitCell)
      assert.ok(snapped, `${paletteId} snaps onto centered thin wall ${sideLabel} face`)
      assert.equal(snapped.cfg.wallFace.y, expectedLocalY, `${paletteId} sits at y=${expectedLocalY} on ${sideLabel} face`)
      assert.ok(Math.abs(Math.sin((snapped.cfg.wallFace.turn - expectedTurn) * Math.PI / 4)) < 1e-8)
      assert.equal(equipmentReason(cells, [], snapped), '', `${paletteId} accepted on centered thin wall ${sideLabel} face`)
    }
  }

  // Compact fixtures snap onto all 4 faces of a centered corner (half-corner:c)
  const centerCorner = [...floorGrid(), solid(6, 6, 2, 'half-corner:c')]
  const ccCell = centerCorner.at(-1)
  for (const [place, pt, expX, expY] of [
    [[6, 7, 2], [6.5, 6.75, 2.5], 0.5, 0.75],
    [[6, 5, 2], [6.5, 6.25, 2.5], 0.5, 0.25],
    [[7, 6, 2], [6.75, 6.5, 2.5], 0.75, 0.5],
    [[5, 6, 2], [6.25, 6.5, 2.5], 0.25, 0.5],
  ]) {
    const snapped = aimWallMountedFace(centerCorner, createModule('light-wall', place[0], place[1], 1, 'ccl', 0), [6, 6, 2], place, pt, ccCell)
    assert.ok(snapped)
    assert.equal(snapped.cfg.wallFace.x, expX)
    assert.equal(snapped.cfg.wallFace.y, expY)
    assert.equal(equipmentReason(centerCorner, [], snapped), '', 'light-wall accepted on centered corner')
  }

  // Non-wallFace mount on adjacent air cell is refused (must snap flush to y=0.25/0.75)
  const floating = createModule('billboard-wide', 3, 4, 0, 'float-bb', 2)
  assert.equal(equipmentReason(cells, [], floating), 'wall', 'non-wallFace mount on adjacent cell is refused for centered thin wall')
})
