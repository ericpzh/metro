import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WALK_EYE_HEIGHT,
  WalkSession,
  buildWalkWorld,
  createWalkTrain,
  isWalkDropCameraKey,
  sampleWalkSurface,
  validateWalkDrop,
  walkableDropHighlightCells,
  walkableDropHighlightRects,
} from '../src/sim/walkMode.ts'
import { trainOriginForScale } from '../src/sim/stock.ts'
import { referenceStation } from '../src/data/reference-station.ts'
import { parseWalkHostState } from '../src/unity-ui/walkHostState.ts'
import { customToolCursorFor } from '../src/unity-ui/viewportCursor.ts'

function floorGrid(x0, x1, y0, y1, z, skip = null) {
  const cells = []
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (skip && skip(x, y)) continue
      cells.push({ x, y, z, fill: 'solid' })
    }
  }
  return cells
}

function makeStation(cells, modules = [], extra = {}) {
  return {
    version: 1,
    name: 'Walk Test',
    cells,
    modules,
    lines: [],
    floors: [
      { z: -5, label: 'B1' },
      { z: 0, label: '1F' },
      { z: 5, label: '2F' },
    ],
    ...extra,
  }
}

test('walk-mode: validateWalkDrop accepts solid floors and virtual street, rejects voids and walls', () => {
  const cells = [
    ...floorGrid(0, 5, 0, 5, -5),
    // Full-height wall column at (2,2) above B1 (z = -4, -3, -2, -1)
    { x: 2, y: 2, z: -4, fill: 'solid' },
    { x: 2, y: 2, z: -3, fill: 'solid' },
    { x: 2, y: 2, z: -2, fill: 'solid' },
    { x: 2, y: 2, z: -1, fill: 'solid' },
    // Ground cutout on street level
    { x: 1, y: 1, z: 0, fill: 'void' },
  ]
  const world = buildWalkWorld(makeStation(cells))

  const floorDrop = validateWalkDrop(world, 3.5, 3.5, -4)
  assert.equal(floorDrop.valid, true)
  assert.equal(floorDrop.footZ, -4)
  assert.equal(floorDrop.floorZ, -5)
  assert.equal(floorDrop.floorLabel, 'B1')

  const wallDrop = validateWalkDrop(world, 2.5, 2.5, -4)
  assert.equal(wallDrop.valid, false, 'standing inside a full-height wall column is invalid')

  const streetDrop = validateWalkDrop(world, 8.5, 8.5, 1)
  assert.equal(streetDrop.valid, true, 'virtual street plane outside cutouts is walkable')
  assert.equal(streetDrop.footZ, 1)
  assert.equal(streetDrop.floorZ, 0)
  assert.equal(streetDrop.floorLabel, '1F')

  const holeDrop = validateWalkDrop(world, 1.5, 1.5, 1)
  assert.equal(holeDrop.valid, false, 'void hole on street level is not walkable')

  const highlights = walkableDropHighlightCells(world, -5)
  assert.ok(highlights.length > 0, 'highlights walkable cells on B1')
  assert.ok(
    !highlights.some((c) => Math.floor(c[0]) === 2 && Math.floor(c[1]) === 2),
    'blocked wall cell is omitted from walkable highlight',
  )

  const multiFloorWorld = buildWalkWorld(
    makeStation([...floorGrid(0, 2, 0, 2, -5), ...floorGrid(0, 2, 0, 2, 0), ...floorGrid(0, 2, 0, 2, 5)]),
  )
  const singleFloor = walkableDropHighlightCells(multiFloorWorld, -5, false)
  const allFloors = walkableDropHighlightCells(multiFloorWorld, -5, true)
  assert.equal(singleFloor.length, 9, 'normal edit mode highlights only activeZ')
  assert.equal(allFloors.length, 27, 'Camera Mode (allFloors=true) highlights all walkable floors')

  // Raised platform at -20 m inside a floor defined at -21 m (e.g. B4 = -21 m, B3 = -15 m):
  // both single-level view and all-floors view must highlight flat ground anywhere within the
  // level band, while skipping tagged wall tops and low-headroom ledges.
  const raisedWorld = buildWalkWorld(
    makeStation(
      [
        ...floorGrid(0, 2, 0, 2, -20),
        { x: 0, y: 0, z: -19, fill: 'solid', tags: ['wall'] },
        { x: 0, y: 0, z: -18, fill: 'solid', tags: ['wall'] },
        { x: 0, y: 0, z: -17, fill: 'solid', tags: ['wall'] },
        { x: 0, y: 0, z: -16, fill: 'solid', tags: ['wall'] },
        ...floorGrid(0, 1, 0, 1, -15),
      ],
      [],
      {
        floors: [
          { z: -21, label: 'B4' },
          { z: -15, label: 'B3' },
          { z: 0, label: '1F' },
        ],
      },
    ),
  )
  const b4Highlights = walkableDropHighlightCells(raisedWorld, -21, false)
  assert.equal(b4Highlights.length, 8, 'highlights raised -20 m platform inside -21 m floor, excluding wall cell')
  assert.ok(
    b4Highlights.every((c) => Math.abs(c[2] - (-20 + 1.03)) < 1e-6),
    'raised platform highlights sit on top of the -20 m slab',
  )
  const allRaisedHighlights = walkableDropHighlightCells(raisedWorld, -21, true)
  assert.equal(allRaisedHighlights.length, 12, 'Camera Mode highlights raised -20 m platform plus B3 -15 m floor')

  // Modules placed directly on z = 0 virtual street ground (sidewalk, lawn, road, tree)
  // without explicit stored cells must also be highlighted on 1F (even when 1F is at +1 m).
  const groundModulesWorld = buildWalkWorld(
    makeStation(
      [{ x: 10, y: 10, z: 0, fill: 'void' }],
      [
        { id: 'sw-1', type: 'sidewalk', x: 1, y: 1, z: 0, rot: 0, cfg: {} },
        { id: 'ln-1', type: 'lawn', x: 2, y: 1, z: 0, rot: 0, cfg: { flat: true } },
        { id: 'rd-1', type: 'road', x: 4, y: 0, z: 0, w: 2, d: 3, rot: 0, cfg: {} },
        { id: 'tr-1', type: 'tree', x: 3, y: 1, z: 0, rot: 0, cfg: {} },
        // Sidewalk over a dug void hole must stay excluded
        { id: 'sw-hole', type: 'sidewalk', x: 10, y: 10, z: 0, rot: 0, cfg: {} },
      ],
      {
        floors: [
          { z: -5, label: 'B1' },
          { z: 1, label: '1F' },
        ],
      },
    ),
  )
  const groundHighlights = walkableDropHighlightCells(groundModulesWorld, 1, false)
  assert.equal(groundHighlights.length, 9, 'highlights sidewalk + lawn + 2x3 road + tree on z=0 virtual ground (excluding void hole)')
  const swCell = groundHighlights.find((c) => Math.floor(c[0]) === 1 && Math.floor(c[1]) === 1)
  assert.ok(swCell && Math.abs(swCell[2] - 1.13) < 1e-6, 'raised sidewalk highlight sits at 1.03 + 0.10 lift')
  assert.equal(walkableDropHighlightCells(groundModulesWorld, -5, false).length, 0, 'z=0 ground modules do not leak into B1')

  // Greedy rectangle merge collapses contiguous slabs into minimal quads with exact area coverage.
  const b1Rects = walkableDropHighlightRects(multiFloorWorld, -5, false)
  assert.equal(b1Rects.length, 1, '3x3 contiguous floor slab merges into 1 rectangle')
  assert.deepEqual(b1Rects[0].slice(0, 4), [0, 0, 3, 3])
  const groundRects = walkableDropHighlightRects(groundModulesWorld, 1, false)
  const groundRectArea = groundRects.reduce((sum, r) => sum + r[2] * r[3], 0)
  assert.equal(groundRectArea, groundHighlights.length, 'merged rect area equals raw cell count')
  assert.ok(groundRects.length <= 3, `expected <= 3 merged rects for sidewalk + lawn/tree + 2x3 road, got ${groundRects.length}`)

  // Camera navigation keys keep Walk drop active; all other shortcuts cancel it.
  for (const e of [
    { key: 'w', code: 'KeyW' },
    { key: 'a', code: 'KeyA' },
    { key: 's', code: 'KeyS' },
    { key: 'd', code: 'KeyD' },
    { key: 'W', code: 'KeyW', altKey: true },
    { key: 'q', code: 'KeyQ' },
    { key: 'e', code: 'KeyE' },
    { key: 'q', code: 'KeyQ', ctrlKey: true },
    { key: 'ArrowUp', code: 'ArrowUp' },
    { key: 'Shift' },
    { key: 'Control' },
  ]) {
    assert.equal(isWalkDropCameraKey(e), true, `expected camera key ${e.key} to keep walk drop active`)
  }
  for (const e of [
    { key: 'b', code: 'KeyB' },
    { key: 'x', code: 'KeyX' },
    { key: 'r', code: 'KeyR' },
    { key: ' ', code: 'Space' },
    { key: 'u', code: 'KeyU' },
    { key: 's', code: 'KeyS', ctrlKey: true },
    { key: 'z', code: 'KeyZ', ctrlKey: true },
    { key: 'Escape', code: 'Escape' },
  ]) {
    assert.equal(isWalkDropCameraKey(e), false, `expected shortcut ${e.key} to cancel walk drop`)
  }
})

test('walk-mode: WASD walking, Shift sprint, wall sliding, and cliff-edge guard', () => {
  const cells = [
    ...floorGrid(0, 6, 0, 4, -5),
    // Wall barrier at x = 4 across y = 0..4
    ...floorGrid(4, 4, 0, 4, -4),
    ...floorGrid(4, 4, 0, 4, -3),
  ]
  const world = buildWalkWorld(makeStation(cells))
  const session = new WalkSession(world, 1.5, 2.5, -4, 0, 0) // facing +X

  const eyeStart = session.eyePosition()
  assert.ok(Math.abs(eyeStart[2] - (-4 + WALK_EYE_HEIGHT)) < 1e-6)

  // Normal walk forward (+X) for 0.5 s (10 ticks of 0.05 s)
  for (let i = 0; i < 10; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: true })
  }
  const walkedDist = session.x - 1.5
  assert.ok(walkedDist > 1.0 && walkedDist < 1.4, `expected ~1.2 m walk in 0.5 s, got ${walkedDist}`)

  // Sprint covers faster distance
  const xBeforeSprint = session.x
  for (let i = 0; i < 4; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: true, playing: true })
  }
  const sprintSpeed = (session.x - xBeforeSprint) / 0.2
  assert.ok(sprintSpeed > walkedDist / 0.5, 'sprint moves faster than walking')

  // Walking diagonally into wall at x = 4 stops before x = 4 - radius, while sliding along +Y
  for (let i = 0; i < 30; i++) {
    session.step(0.05, { forward: 1, right: -1, sprint: true, playing: true })
  }
  assert.ok(session.x < 3.85, `player must stop before wall at x=4, got x=${session.x}`)
  assert.ok(session.y > 3.0, `player slides along wall in +Y, got y=${session.y}`)

  // Cliff-edge guard: try walking off the x = 0 floor boundary toward -X
  const edgeSession = new WalkSession(world, 0.5, 2.5, -4, Math.PI, 0) // facing -X
  for (let i = 0; i < 30; i++) {
    edgeSession.step(0.05, { forward: 1, right: 0, sprint: false, playing: true })
  }
  assert.ok(edgeSession.x >= 0, `cliff guard keeps player on floor, got x=${edgeSession.x}`)
})

test('walk-mode: straight stairs, turning stairs, and block stairs climb cleanly between floors', () => {
  // Leave a stairwell opening in the 1F slab above the stair shaft (x = 1..9, y = 0..3)
  const cells = [
    ...floorGrid(-2, 16, -2, 6, -5), // B1 floor (surface z = -4)
    ...floorGrid(-2, 16, -2, 6, 0, (x, y) => x >= 1 && x <= 9 && y >= 0 && y <= 3), // 1F floor with stairwell cutout
    ...floorGrid(1, 9, 0, 3, 0).map((c) => ({ ...c, fill: 'void' })),
  ]
  const modules = [
    // Straight stair from B1 (z=-5) to 1F (z=0), going +X from (1,1) to (10,1), width=2
    {
      id: 'st-straight',
      type: 'stair',
      x: 1,
      y: 1,
      z: -5,
      rot: 1,
      w: 2,
      d: 9,
      h: 5,
      from: { x: 1, y: 1, z: -5 },
      to: { x: 10, y: 1, z: 0 },
      cfg: { style: 'straight', width: 2 },
    },
    // Block stair stepping up by 1 m at (12, 2, -4)
    {
      id: 'st-block',
      type: 'stair',
      x: 12,
      y: 2,
      z: -4,
      rot: 1,
      w: 1,
      d: 1,
      h: 1,
      from: { x: 12, y: 2, z: -4 },
      to: { x: 12, y: 2, z: -3 },
      cfg: { block: true },
    },
  ]
  const world = buildWalkWorld(makeStation(cells, modules))
  assert.ok(world.stairs.length >= 2, 'straight and block stairs registered')

  // Walk up straight stair along its axis from just before bottom entry to upper landing
  const stair = world.stairs.find((s) => s.id === 'st-straight')
  assert.ok(stair)
  const yaw = Math.atan2(stair.dirY, stair.dirX)
  const session = new WalkSession(
    world,
    stair.fromX - stair.dirX * 0.4,
    stair.fromY - stair.dirY * 0.4,
    stair.fromZ,
    yaw,
    0,
  )
  let sawStairTransport = false
  for (let i = 0; i < 160; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: true })
    if (session.hudState().transport === 'stair') sawStairTransport = true
  }
  assert.equal(sawStairTransport, true, 'HUD reports stair transport during climb')
  assert.ok(session.footZ > 0.9, `climbed from B1 (-4) to 1F (+1), got footZ=${session.footZ}`)
  assert.equal(session.hudState().floorLabel, '1F')

  // Verify 180-degree turning stair builds two flights + intermediate landing
  const turnWorld = buildWalkWorld(
    makeStation(cells, [
      {
        id: 'st-turn',
        type: 'stair',
        x: 2,
        y: 1,
        z: -5,
        rot: 1,
        w: 4,
        d: 5,
        h: 5,
        from: { x: 2, y: 1, z: -5 },
        to: { x: 2, y: 3, z: 0 },
        cfg: {
          style: 'left180',
          width: 2,
          flights: [
            { from: { x: 2, y: 1, z: -5 }, to: { x: 6, y: 1, z: -2.5 }, dir: [1, 0] },
            { from: { x: 6, y: 3, z: -2.5 }, to: { x: 2, y: 3, z: 0 }, dir: [-1, 0] },
          ],
        },
      },
    ]),
  )
  assert.equal(turnWorld.stairs.length, 2, 'turn180 stair produces two flights')
  assert.ok(turnWorld.stairLandings.length >= 1, 'turn180 stair produces a mid-landing')
})

test('walk-mode: escalators carry standing player when playing and hold still when paused', () => {
  // Leave a floor opening in the 1F slab above the escalator shaft (x = 1..11, y = 1..3)
  const cells = [
    ...floorGrid(-2, 18, -2, 8, -5), // B1 floor (surface z = -4)
    ...floorGrid(-2, 18, -2, 8, 0, (x, y) => x >= 1 && x <= 11 && y >= 1 && y <= 3),
    ...floorGrid(1, 11, 1, 3, 0).map((c) => ({ ...c, fill: 'void' })),
  ]
  const modules = [
    // Up escalator from B1 (z=-5) to 1F (z=0), +X from (1,2) to (12,2)
    {
      id: 'esc-up',
      type: 'escalator',
      x: 1,
      y: 2,
      z: -5,
      rot: 1,
      w: 1,
      d: 11,
      h: 5,
      from: { x: 1, y: 2, z: -5 },
      to: { x: 12, y: 2, z: 0 },
      cfg: { dir: 'up', width: 1 },
    },
    // Horizontal moving walkway on B1 at y=5, +X from (1,5) to (7,5)
    {
      id: 'ww-1',
      type: 'walkway',
      x: 1,
      y: 5,
      z: -5,
      rot: 1,
      w: 1,
      d: 6,
      h: 1,
      from: { x: 1, y: 5, z: -5 },
      to: { x: 7, y: 5, z: -5 },
      cfg: { dir: 'up', width: 1 },
    },
  ]
  const world = buildWalkWorld(makeStation(cells, modules))
  assert.equal(world.belts.length, 2)

  const esc = world.belts.find((b) => b.id === 'esc-up')
  const ww = world.belts.find((b) => b.id === 'ww-1')
  assert.ok(esc && ww)

  // Stand on the escalator near the bottom entry
  const session = new WalkSession(world, esc.fromX + esc.dirX * 0.5, esc.fromY + esc.dirY * 0.5, esc.fromZ, 0, 0)
  session.step(0.05, { forward: 0, right: 0, sprint: false, playing: false })
  const pausedX = session.x
  const pausedZ = session.footZ
  // While paused, standing still does not move
  for (let i = 0; i < 20; i++) {
    session.step(0.05, { forward: 0, right: 0, sprint: false, playing: false })
  }
  assert.ok(Math.abs(session.x - pausedX) < 1e-4, 'escalator does not carry while sim is paused')

  // While playing, standing still carries the rider up to 1F
  let sawEscHud = false
  for (let i = 0; i < 450; i++) {
    session.step(0.05, { forward: 0, right: 0, sprint: false, playing: true })
    if (session.hudState().transport === 'escalator-up') sawEscHud = true
  }
  assert.equal(sawEscHud, true, 'HUD reports riding up escalator')
  assert.ok(session.x > pausedX + 8.0, `carried forward along escalator, x=${session.x}`)
  assert.ok(session.footZ > pausedZ + 4.0, `elevated onto 1F landing, footZ=${session.footZ}`)

  // Moving walkway carries player horizontally when playing
  const wwSession = new WalkSession(world, ww.fromX + ww.dirX * 0.5, ww.fromY + ww.dirY * 0.5, ww.fromZ, 0, 0)
  for (let i = 0; i < 20; i++) {
    wwSession.step(0.05, { forward: 0, right: 0, sprint: false, playing: true })
  }
  assert.ok(wwSession.x > ww.fromX + 0.9, `walkway carries standing rider forward, x=${wwSession.x}`)
  assert.equal(wwSession.hudState().transport, 'walkway')
})

test('walk-mode: interactive multi-floor elevator call, board, floor pick, ride, and exit', () => {
  // Shaft footprint is (3..4, 3..4); leave floor openings in 1F & 2F slabs for the shaft
  const inShaft = (x, y) => x >= 3 && x <= 4 && y >= 3 && y <= 4
  const cells = [
    ...floorGrid(0, 8, 0, 8, -5), // B1 (surface -4)
    ...floorGrid(0, 8, 0, 8, 0, inShaft), // 1F (surface 1)
    ...floorGrid(3, 4, 3, 4, 0).map((c) => ({ ...c, fill: 'void' })),
    ...floorGrid(0, 8, 0, 8, 5, inShaft), // 2F (surface 6)
  ]
  const modules = [
    // Lift shaft at (3,3), serving B1 (-5), 1F (0), and 2F (5) with cap at z = 10
    {
      id: 'lift-1',
      type: 'lift',
      x: 3,
      y: 3,
      z: -5,
      rot: 0,
      w: 2,
      d: 2,
      h: 15,
      from: { x: 3, y: 3, z: -5 },
      to: { x: 3, y: 3, z: 10 },
      cfg: { doors: 'front', rises: [5, 5, 5] },
    },
  ]
  const world = buildWalkWorld(makeStation(cells, modules))
  assert.equal(world.lifts.length, 1)
  const lift = world.lifts[0]
  assert.equal(lift.levels.length, 3, 'lift serves B1, 1F, and 2F')

  // Stand right outside front landing door on B1: looking AWAY hides prompt & blocks E
  const startX = lift.cx + lift.doorDirX * (lift.half + 0.6)
  const startY = lift.cy + lift.doorDirY * (lift.half + 0.6)
  const faceIntoYaw = Math.atan2(-lift.doorDirY, -lift.doorDirX)
  const faceAwayYaw = Math.atan2(lift.doorDirY, lift.doorDirX)
  const session = new WalkSession(world, startX, startY, -4, faceAwayYaw, 0)
  session.step(0.05, { forward: 0, right: 0, sprint: false, playing: false })
  assert.equal(session.hudState().nearbyLift, null, 'looking away from elevator hides the E prompt')
  assert.equal(session.interactElevator(), false, 'cannot open elevator menu while looking away')

  // Turn camera toward the elevator door: prompt appears immediately
  session.yaw = faceIntoYaw
  const hudNear = session.hudState()
  assert.ok(hudNear.nearbyLift, 'detects nearby elevator when camera points at it')
  assert.equal(hudNear.nearbyLift.id, 'lift-1')

  // Press E to open the forced floor-selection menu
  assert.equal(session.interactElevator(), true)
  assert.equal(session.isLiftSelecting, true)
  assert.equal(session.hudState().activeLift?.phase, 'selecting')
  assert.equal(session.hudState().activeLift?.selectedLevelIndex, 1, 'pre-selects nearest other floor (1F)')

  // Movement is frozen while selecting a floor
  const frozenX = session.x
  const frozenY = session.y
  for (let i = 0; i < 20; i++) {
    session.step(0.05, { forward: 1, right: 1, sprint: true, playing: false })
  }
  assert.equal(session.x, frozenX, 'cannot move X while elevator floor menu is open')
  assert.equal(session.y, frozenY, 'cannot move Y while elevator floor menu is open')

  // Esc cancels selection back to normal walking, then E reopens it
  assert.equal(session.cancelLiftSelection(), true)
  assert.equal(session.isLiftSelecting, false)
  assert.equal(session.hudState().activeLift, null)
  assert.equal(session.interactElevator(), true)

  // Step selection up to top floor (2F, level index 2) and confirm
  assert.equal(session.stepLiftSelection(1), true)
  assert.equal(session.hudState().activeLift?.selectedLevelIndex, 2)
  assert.equal(session.confirmLiftSelection(), true)
  assert.equal(session.isLiftSelecting, false)

  // Teleported directly to fixed elevator cabin centre and stays locked there while riding
  assert.ok(Math.abs(session.x - lift.cx) < 1e-6, 'teleported to cabin center X')
  assert.ok(Math.abs(session.y - lift.cy) < 1e-6, 'teleported to cabin center Y')
  assert.equal(session.hudState().activeLift?.inside, true)

  let sawRiding = false
  const yawBeforeLook = session.yaw
  session.lookBy(80, -30)
  assert.notEqual(session.yaw, yawBeforeLook, 'camera angle stays free via mouse while riding')
  for (let i = 0; i < 200; i++) {
    session.step(0.05, { forward: 1, right: 1, sprint: true, playing: false })
    const phase = session.hudState().activeLift?.phase
    if (phase === 'riding') {
      sawRiding = true
      assert.ok(Math.abs(session.x - lift.cx) < 1e-6, 'position stays locked to cabin center X during ride')
      assert.ok(Math.abs(session.y - lift.cy) < 1e-6, 'position stays locked to cabin center Y during ride')
    }
    if (phase === 'open') break
  }
  assert.equal(sawRiding, true, 'elevator transitions through riding phase')
  assert.ok(Math.abs(session.footZ - 6) < 0.05, `arrived at 2F (footZ=6), got ${session.footZ}`)
  assert.equal(session.hudState().floorLabel, '2F')
  assert.equal(session.hudState().activeLift?.phase, 'open', 'doors open automatically on arrival')

  // Walk out onto 2F landing once doors open
  session.yaw = Math.atan2(lift.doorDirY, lift.doorDirX)
  for (let i = 0; i < 60; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: false })
  }
  assert.equal(session.hudState().activeLift, null, 'leaving cabin releases elevator control')
  assert.equal(session.liftOverride(), null, 'lift override cleared after stepping away')
})

test('walk-mode: Unity host state parser and viewport cursor suppression', () => {
  const parsed = parseWalkHostState({
    phase: 'walking',
    cursorLocked: true,
    hud: {
      x: 4.2,
      y: 3.1,
      footZ: 1,
      floorZ: 0,
      floorLabel: '1F',
      transport: 'escalator-up',
      activeLift: null,
    },
  })
  assert.ok(parsed)
  assert.equal(parsed.phase, 'walking')
  assert.equal(parsed.cursorLocked, true)
  assert.equal(parsed.hud?.transport, 'escalator-up')
  assert.equal(parsed.hud?.floorLabel, '1F')

  assert.equal(customToolCursorFor({ tool: 'delete', walkPhase: 'off' }), 'delete')
  assert.equal(customToolCursorFor({ tool: 'delete', walkPhase: 'dropping' }), null)
  assert.equal(customToolCursorFor({ tool: 'move', walkPhase: 'walking' }), null)
})

test('walk-mode: real shipped station escalators (up & down) and stairs traverse floors with uncarved slabs', () => {
  // Real stations keep solid slab/infill cells in doc.cells where the 3D mesh carves ramp openings.
  // Verify every belt (up & down) and stair flight in Zoo and Tianhe Park steps cleanly onto its destination floor.
  for (const stationId of ['zoo', 'tianhe']) {
    const world = buildWalkWorld(referenceStation(stationId))
    assert.ok(world.belts.length > 0 && world.stairs.length > 0)

    for (const belt of world.belts) {
      const startX = belt.fromX - belt.dirX * 0.7
      const startY = belt.fromY - belt.dirY * 0.7
      const endX = belt.toX + belt.dirX * 0.7
      const endY = belt.toY + belt.dirY * 0.7
      const sSurf = sampleWalkSurface(world, startX, startY, belt.fromZ, 1.0, 1.0)
      const sx = sSurf ? startX : belt.fromX + belt.dirX * 0.1
      const sy = sSurf ? startY : belt.fromY + belt.dirY * 0.1
      const sz = sSurf ? sSurf.z : belt.fromZ
      const yaw = Math.atan2(belt.dirY, belt.dirX)
      const session = new WalkSession(world, sx, sy, sz, yaw, 0)
      for (let i = 0; i < 450; i++) {
        session.step(1 / 30, { forward: 1, right: 0, sprint: false, playing: true })
        if (Math.hypot(session.x - endX, session.y - endY) < 0.35 && Math.abs(session.footZ - belt.toZ) < 0.25) break
      }
      assert.ok(
        Math.hypot(session.x - endX, session.y - endY) < 0.6 && Math.abs(session.footZ - belt.toZ) < 0.25,
        `${stationId} belt ${belt.id} (${belt.dir}) failed to reach destination floor: pos=(${session.x.toFixed(2)},${session.y.toFixed(2)},${session.footZ.toFixed(2)}) vs toZ=${belt.toZ}`,
      )
    }

    for (const stair of world.stairs) {
      // Climb up (from -> to)
      const upYaw = Math.atan2(stair.dirY, stair.dirX)
      const up = new WalkSession(world, stair.fromX, stair.fromY, stair.fromZ, upYaw, 0)
      for (let i = 0; i < 450; i++) {
        up.step(1 / 30, { forward: 1, right: 0, sprint: false, playing: true })
        if (Math.hypot(up.x - stair.toX, up.y - stair.toY) < 0.25 && Math.abs(up.footZ - stair.toZ) < 0.2) break
      }
      assert.ok(
        Math.hypot(up.x - stair.toX, up.y - stair.toY) < 0.4 && Math.abs(up.footZ - stair.toZ) < 0.2,
        `${stationId} stair ${stair.id} failed climbing UP: pos=(${up.x.toFixed(2)},${up.y.toFixed(2)},${up.footZ.toFixed(2)}) vs toZ=${stair.toZ}`,
      )

      // Descend down (to -> from)
      const dnYaw = Math.atan2(-stair.dirY, -stair.dirX)
      const dn = new WalkSession(world, stair.toX, stair.toY, stair.toZ, dnYaw, 0)
      for (let i = 0; i < 450; i++) {
        dn.step(1 / 30, { forward: 1, right: 0, sprint: false, playing: true })
        if (Math.hypot(dn.x - stair.fromX, dn.y - stair.fromY) < 0.25 && Math.abs(dn.footZ - stair.fromZ) < 0.2) break
      }
      assert.ok(
        Math.hypot(dn.x - stair.fromX, dn.y - stair.fromY) < 0.4 && Math.abs(dn.footZ - stair.fromZ) < 0.2,
        `${stationId} stair ${stair.id} failed descending DOWN: pos=(${dn.x.toFixed(2)},${dn.y.toFixed(2)},${dn.footZ.toFixed(2)}) vs fromZ=${stair.fromZ}`,
      )
    }
  }
})

test('walk-mode: Tanwei lifts detect gaze at 1F doors, skip doorless B1, and ride to 2F', () => {
  const world = buildWalkWorld(referenceStation('tanwei'))
  assert.equal(world.lifts.length, 2)
  for (const lift of world.lifts) {
    assert.ok(
      !lift.levels.some((l) => l.cellZ === -5),
      `${lift.id} omits doorless pass-through B1 (z=-5) from selectable stops`,
    )
    const f1 = lift.levels.find((l) => l.cellZ === 1)
    const f2Index = lift.levels.findIndex((l) => l.cellZ === 6)
    assert.ok(f1 && f2Index >= 0, `${lift.id} serves 1F and 2F`)
    const sideSign = f1.front ? 1 : -1
    const sx = lift.cx + lift.doorDirX * (lift.half + 0.6) * sideSign
    const sy = lift.cy + lift.doorDirY * (lift.half + 0.6) * sideSign
    const yaw = Math.atan2(-lift.doorDirY * sideSign, -lift.doorDirX * sideSign)
    const session = new WalkSession(world, sx, sy, f1.surfaceZ, yaw, 0)
    assert.equal(session.hudState().nearbyLift?.id, lift.id, `${lift.id} detected from 1F door`)
    assert.equal(session.interactElevator(), true)
    assert.equal(session.selectLiftFloor(f2Index), true)
    for (let i = 0; i < 200; i++) {
      session.step(0.05, { forward: 0, right: 0, sprint: false, playing: false })
      if (session.hudState().activeLift?.phase === 'open') break
    }
    assert.ok(Math.abs(session.footZ - 7) < 0.05, `${lift.id} arrived at 2F (footZ=7), got ${session.footZ}`)
  }
})

test('walk-mode: E opens/closes doors and allows walking through doors embedded in glass curtain walls', () => {
  // Real Tanwei 3F air-conditioned waiting room door (`door-glass-1-437` sharing cell with `curtain-wall-434`)
  const world = buildWalkWorld(referenceStation('tanwei'))
  const door = world.doorsById.get('door-glass-1-437')
  assert.ok(door, 'Tanwei waiting room glass door registered')

  // Stand outside the door at (-6.0, -0.5, 12) facing -X toward the door at x = -6.5
  const session = new WalkSession(world, -5.8, -0.5, 12, 0, 0) // facing +X (away)
  assert.equal(session.hudState().nearbyDoor, null, 'looking away from door hides prompt')
  assert.equal(session.interact(), false, 'E does nothing while looking away')

  // Face the closed door (-X): prompt shows "open", walking forward is blocked
  session.yaw = Math.PI
  assert.deepEqual(session.hudState().nearbyDoor, { id: 'door-glass-1-437', open: false })
  for (let i = 0; i < 30; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: false })
  }
  assert.ok(session.x > -6.45, `closed door blocks walking through, got x=${session.x}`)

  // Press E to open the door: swings open smoothly even when sim is paused, then walk straight through!
  assert.equal(session.interact(), true)
  assert.deepEqual(session.hudState().nearbyDoor, { id: 'door-glass-1-437', open: true })
  for (let i = 0; i < 18; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: false })
  }
  assert.ok(session.x < -7.1, `open door embedded in glass curtain wall lets player walk through, got x=${session.x}`)
  assert.ok((session.doorOverrides()?.get('door-glass-1-437') ?? 0) > 0.99, 'door leaf animated to full open')

  // Turn back toward the open door and press E to close it
  session.yaw = 0
  assert.deepEqual(session.hudState().nearbyDoor, { id: 'door-glass-1-437', open: true })
  assert.equal(session.interact(), true)
  assert.deepEqual(session.hudState().nearbyDoor, { id: 'door-glass-1-437', open: false })
  for (let i = 0; i < 30; i++) {
    session.step(0.05, { forward: 0, right: 0, sprint: false, playing: false })
  }
  assert.equal(session.doorOverrides()?.get('door-glass-1-437'), 0, 'door leaf animated shut')
})

test('walk-mode: walk onto train interior through open doors, traverse gangways, ride moving train, and return on despawn', () => {
  // Platform floor on B1 (z=-5, surface z=-4) spanning y = 4..8, x = -25..25.
  // Track bed occupies y = 0..3 (void / no floor cells), train centred at y = 2.0.
  const cells = floorGrid(-25, 25, 4, 8, -5)
  const world = buildWalkWorld(makeStation(cells))
  const scale = 0.98
  const trainZ = -5 + trainOriginForScale(scale)

  // 2-car Type B consist centred at (0, 2.0), facing +X (platform is on +Y = doorOpenPlus side)
  const closedTrain = createWalkTrain({
    id: 'train-1',
    x: 0,
    y: 2.0,
    z: trainZ,
    fx: 1,
    fy: 0,
    stock: 'B',
    cars: 2,
    scale,
    doorOpenPlus: 0,
    doorOpenMinus: 0,
  })
  const firstDoor = closedTrain.doors[0]
  assert.ok(firstDoor, 'train has passenger doors')
  assert.ok(Math.abs(closedTrain.floorZ - -4) < 1e-6, 'cabin floor matches platform top (-4)')

  // 1. Standing on platform facing closed train door (-Y): cannot step into train
  const session = new WalkSession(world, firstDoor.offset, 4.6, -4, -Math.PI / 2, 0)
  for (let i = 0; i < 30; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: true }, [closedTrain])
  }
  assert.ok(session.y >= 4.0, `closed train door blocks entry, got y=${session.y}`)
  assert.equal(session.hudState().transport, 'none')

  // 2. Open the platform-side doors: player walks smoothly across the gap into the cabin interior
  const openTrain = createWalkTrain({
    id: 'train-1',
    x: 0,
    y: 2.0,
    z: trainZ,
    fx: 1,
    fy: 0,
    stock: 'B',
    cars: 2,
    scale,
    doorOpenPlus: 1,
    doorOpenMinus: 0,
  })
  for (let i = 0; i < 30; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: true }, [openTrain])
  }
  assert.ok(
    session.y < 2.8 && session.y >= 2.0 - openTrain.interiorHalfWidth - 1e-3,
    `player walked inside train cabin, got y=${session.y}`,
  )
  assert.equal(session.hudState().transport, 'train')
  assert.equal(session.ridingTrainId, 'train-1')

  // 3. Cannot walk out the closed opposite side (-Y wall)
  for (let i = 0; i < 20; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: false, playing: true }, [openTrain])
  }
  assert.ok(
    session.y >= 2.0 - openTrain.interiorHalfWidth - 1e-3,
    `closed opposite train wall holds player inside, got y=${session.y}`,
  )

  // 4. Move to centre aisle (y = 2.0) and walk along +X through the inter-car gangway at x = 0 into car 2
  session.y = 2.0
  session.yaw = 0 // face +X
  const startX = session.x
  assert.ok(startX < 0, 'starts in car 1 (x < 0)')
  for (let i = 0; i < 120; i++) {
    session.step(0.05, { forward: 1, right: 0, sprint: true, playing: true }, [openTrain])
  }
  assert.ok(session.x > 2.0, `walked through inter-car gangway into car 2, got x=${session.x}`)
  assert.equal(session.hudState().transport, 'train')

  // 5. Doors close and train departs along +X: player is carried seamlessly with the train
  const xBeforeDepart = session.x
  const departingTrain = createWalkTrain({
    id: 'train-1',
    x: 12.0,
    y: 2.0,
    z: trainZ,
    fx: 1,
    fy: 0,
    stock: 'B',
    cars: 2,
    scale,
    doorOpenPlus: 0,
    doorOpenMinus: 0,
  })
  session.step(0.05, { forward: 0, right: 0, sprint: false, playing: true }, [departingTrain])
  assert.ok(Math.abs(session.x - (xBeforeDepart + 12.0)) < 1e-6, 'player carried seamlessly with moving train')
  assert.equal(session.hudState().transport, 'train')

  // 6. Train despawns after leaving station: player returns safely to the boarding platform
  session.step(0.05, { forward: 0, right: 0, sprint: false, playing: true }, [])
  assert.ok(session.y >= 4.0, `player returned safely to boarding platform, got y=${session.y}`)
  assert.equal(session.ridingTrainId, null)
  assert.equal(session.hudState().transport, 'none')

  // 7. Walk back onto an open train and then walk back out onto the platform through the open door
  const exitSession = new WalkSession(world, firstDoor.offset, 4.6, -4, -Math.PI / 2, 0)
  for (let i = 0; i < 25; i++) {
    exitSession.step(0.05, { forward: 1, right: 0, sprint: false, playing: true }, [openTrain])
  }
  assert.equal(exitSession.hudState().transport, 'train')
  exitSession.yaw = Math.PI / 2 // face +Y back toward platform
  for (let i = 0; i < 30; i++) {
    exitSession.step(0.05, { forward: 1, right: 0, sprint: false, playing: true }, [openTrain])
  }
  assert.ok(exitSession.y >= 4.2, `walked back out onto platform, got y=${exitSession.y}`)
  assert.equal(exitSession.hudState().transport, 'none')
  assert.equal(exitSession.ridingTrainId, null)

  // Verify Unity bridge host state parser accepts 'train' transport
  const parsed = parseWalkHostState({
    phase: 'walking',
    cursorLocked: true,
    hud: { x: 0, y: 2, footZ: -4, floorZ: -5, floorLabel: 'B1', transport: 'train' },
  })
  assert.equal(parsed?.hud?.transport, 'train')
})
