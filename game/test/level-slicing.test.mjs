// The level slicing: 显示其他层, 隐藏天花板 and which storey a piece is drawn in.
//
// The rules live in `src/render/levelSlicing.ts` so they can be checked without
// a renderer. These are the regressions behind the bug they were extracted from:
// with 显示其他层 off, a side elevation still showed every storey (the floating
// plates above the active one), and a consist berthed at the level being edited
// disappeared.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { boundedLevelVisible, contactShadowVisible, crowdVisible, densityLevelVisible, levelSide, levelVisible, sliceOptions, storeyNear, trainVisible, unsupportedAbove } from '../src/render/levelSlicing.ts'
import { DENSE_STATION_MODULES, isDenseStation } from '../src/render/detailPolicy.ts'
import { storeyBand } from '../src/sim/constants.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { LevelSystem } from '../src/render/scene/systems/LevelSystem.ts'

test('contact shadows use actual floor bands, including shifted editing grids', () => {
  for (const base of [0, 2]) for (const active of [-5 + base, base, 5 + base]) {
    assert.equal(contactShadowVisible(active + 1, active, false, base), true)
    assert.equal(contactShadowVisible(active - 4, active, false, base), false)
    assert.equal(contactShadowVisible(active + 6, active, false, base), false)
    assert.equal(contactShadowVisible(active - 4, active, true, base), true)
  }
})

test('a piece is on the side of the storey it covers', () => {
  assert.equal(levelSide([0], 0), 'active')
  assert.equal(levelSide([-20], 0), 'below')
  assert.equal(levelSide([4], 0), 'above')
  assert.equal(levelSide(undefined, -10), 'active', 'an untagged piece (a decal) belongs to the active storey')
  assert.equal(levelSide([], -10), 'active')
})

test('a ramp or shaft that spans the active storey is in it, not beside it', () => {
  // A lift running -15 to -5 passes through -10: it is the lift in the room the
  // player is standing in, so it draws crisp rather than as a ghost.
  assert.equal(levelSide([-15, -5], -10), 'active')
  assert.equal(levelSide([-15, -5], -15), 'active')
  assert.equal(levelSide([-15, -5], -20), 'above')
  assert.equal(levelSide([-15, -5], 0), 'below')
})

test('显示其他层 off draws the active storey and nothing else, on any side', () => {
  const off = { ghost: false, autoCeiling: true }
  assert.equal(levelVisible('active', off), true)
  assert.equal(levelVisible('below', off), false)
  assert.equal(levelVisible('above', off), false)
  // 隐藏天花板 is a setting *about* the storey above: with the other storeys off
  // there is nothing left for it to hide, so it cannot re-open the cut.
  assert.equal(levelVisible('above', { ghost: false, autoCeiling: false, unsupported: true }), false)
  assert.equal(levelVisible('below', { ghost: false, autoCeiling: false }), false)
})

test('显示其他层 on ghosts the neighbours and keeps every unsupported plate', () => {
  const on = { ghost: true, autoCeiling: true }
  assert.equal(levelVisible('active', on), true)
  assert.equal(levelVisible('below', on), true, 'a lower storey shows whenever the toggle is on')
  // Above the active storey, only a plate with nothing under it survives: the
  // street outside is not the room's ceiling.
  assert.equal(levelVisible('above', { ...on, unsupported: false }), false)
  assert.equal(levelVisible('above', { ...on, unsupported: true }), true)
})

test('an occupied storey hides every storey above it', () => {
  // 天河公园 at -5 m: the -5 concourse is built, so nothing at 0 m (the street)
  // or above may draw — not even the street outside the building. The crowd and
  // trains already follow "active + below only"; this makes geometry match.
  const occupied = { ghost: true, autoCeiling: false, hideAbove: true }
  assert.equal(levelVisible('above', occupied), false, 'the floor over the room is its ceiling and is not drawn')
  assert.equal(levelVisible('above', { ...occupied, unsupported: true }), false, 'the street outside is the same storey')
  assert.equal(levelVisible('below', occupied), true, 'storeys below still ghost')
  assert.equal(levelVisible('active', occupied), true)
  // An empty storey keeps the ghost of the storeys above, so the editor can show
  // where they are; 隐藏天花板 still lifts their ceilings there.
  assert.equal(levelVisible('above', { ...occupied, hideAbove: false }), true)
})

test('only an occupied underground storey asks the slice to hide what is above it', () => {
  const base = { ghost: true, autoCeiling: false, hideUI: false, cutaway: false }
  assert.equal(sliceOptions({ ...base, built: true, activeZ: -5 }).hideAbove, true, 'occupied underground level hides above')
  assert.equal(sliceOptions({ ...base, built: true, activeZ: -1 }).hideAbove, true, 'shifted underground level hides above')
  assert.equal(sliceOptions({ ...base, built: true, activeZ: 0 }).hideAbove, false, 'grade (0 m) ghosts elevated storeys above')
  assert.equal(sliceOptions({ ...base, built: true, activeZ: 5 }).hideAbove, false, 'elevated storeys ghost storeys above')
  assert.equal(sliceOptions({ ...base, built: true }).hideAbove, false, 'omitted activeZ defaults to grade (0 m)')
  assert.equal(sliceOptions({ ...base, built: false, activeZ: -5 }).hideAbove, false, 'empty underground storey still ghosts above')
  assert.equal(sliceOptions({ ...base, built: undefined, activeZ: -5 }).hideAbove, false)
  assert.equal(sliceOptions({ ...base, built: true, activeZ: -5, ghost: false }).hideAbove, false, '显示其他层 off hides them anyway')
  assert.equal(sliceOptions({ ...base, built: true, activeZ: -5, hideUI: true }).hideAbove, false, '隐藏界面 draws every storey')
  assert.equal(sliceOptions({ ...base, built: true, activeZ: -5, cutaway: true }).hideAbove, false, '剖切 only lets the plane hide')
})

test('隐藏天花板 off draws the ceiling of the storey above as well', () => {
  const noHide = { ghost: true, autoCeiling: false }
  assert.equal(levelVisible('above', { ...noHide, unsupported: false }), true)
  assert.equal(levelVisible('above', { ...noHide, unsupported: true }), true)
})

test('a dense station draws only the storeys next to the active one', () => {
  // 天河公园's storeys are -20/-15/-10/-5/0. The ghost slice had no bound on
  // document size, so from the -20 platform it drew four extra storeys (19,820
  // draws at home). The rule: on a dense document the ghost slice is the active
  // storey's neighbours, structure and furniture alike. Zoo and Tanwei are under
  // the budget and keep the full ghost.
  assert.equal(storeyNear([-15], -20), true)
  assert.equal(storeyNear([-20], -20), true)
  assert.equal(storeyNear([0], -20), false)
  assert.equal(storeyNear([-20, -15], -20), true, 'a shaft that reaches a neighbour counts as near')
  assert.equal(storeyNear([-10, 0], -20), false)
  assert.equal(storeyNear(undefined, -20), true, 'an untagged piece belongs to the active storey')

  const ghosted = { ghost: true, autoCeiling: false, hideAbove: false }
  assert.equal(boundedLevelVisible('above', [-15], -20, ghosted, true), true, 'an empty storey\'s above-neighbour stays')
  assert.equal(boundedLevelVisible('above', [-5], -20, ghosted, true), false, 'a far storey above is dropped')
  assert.equal(boundedLevelVisible('below', [0], -20, ghosted, true), false, 'a far storey below is dropped')
  assert.equal(boundedLevelVisible('active', [-20], -20, ghosted, true), true, 'the active storey is never bounded')
  // A normal document keeps the full ghost slice it always had.
  assert.equal(boundedLevelVisible('above', [-5], -20, ghosted, false), true)

  assert.equal(DENSE_STATION_MODULES, 20_000)
  assert.equal(isDenseStation(4_290), false, 'zoo')
  assert.equal(isDenseStation(9_697), false, 'tanwei')
  assert.equal(isDenseStation(76_436), true, 'tianhe')
})

test('a fixture above the active storey is unsupported when its column starts there', () => {
  // The column reaches the active storey, so the fixture is that room's ceiling.
  assert.equal(unsupportedAbove(-5, -5), false)
  assert.equal(unsupportedAbove(-5, -10), false, 'a column reaching below is grounded under it')
  // The column starts above the active storey: the fixture stands on a plate
  // hanging in space, so 隐藏天花板 keeps it.
  assert.equal(unsupportedAbove(-5, 0), true)
  assert.equal(unsupportedAbove(-5, undefined), false, 'an untagged fixture is never "hanging"')
})

test('a consist is drawn in the storey it stands in, never one up', () => {
  // The train rides half a metre under the platform, so its band comes from the
  // floor block it stands on — the bug was `z - 1` un-rounded, which banded a
  // -20 consist to -20.5 (below the level being edited) and hid it.
  assert.equal(storeyBand(Math.round(-15.5 - 1)), -20)
  assert.equal(levelSide([storeyBand(Math.round(-15.5 - 1))], -20), 'active')
  assert.equal(levelSide([storeyBand(Math.round(-15.5 - 1))], 0), 'below')

  assert.equal(trainVisible('active', false, false), true, 'the train at the platform you are editing shows')
  assert.equal(trainVisible('active', false, true), false, 'a parked consist never shows')
  assert.equal(trainVisible('below', true, false), true)
  assert.equal(trainVisible('below', false, false), false)
  assert.equal(trainVisible('above', true, false), false, 'its floor is hidden when hideAbove is true')
  assert.equal(trainVisible('above', true, false, false), true, 'elevated train ghosts when storeys above are visible')
  assert.equal(trainVisible('above', false, false, false), false, '显示其他层 off still hides trains above')
})

test('LevelSystem ghosts storeys (slabs, walls, props, trains) above 0 m and hides them above occupied underground floors', () => {
  const ctx = new SceneContextData(new THREE.Scene(), {})
  const level = new LevelSystem(ctx)
  const levelGroups = new Map()
  const addChunk = (lz, wall = false) => {
    let group = levelGroups.get(lz)
    if (!group) {
      group = new THREE.Group()
      levelGroups.set(lz, group)
    }
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x8899aa }))
    if (wall) mesh.userData.wall = true
    group.add(mesh)
    return mesh
  }
  const slabB1 = addChunk(-5)
  const slabG = addChunk(0)
  const slabUp = addChunk(5)
  const wallUp = addChunk(5, true)

  const moduleMeshes = new THREE.Group()
  const propUp = new THREE.Group()
  propUp.userData.levelZs = [5]
  const propUpMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x667788 }))
  propUp.add(propUpMesh)
  moduleMeshes.add(propUp)

  const trainGroup = new THREE.Group()
  const trainUp = new THREE.Group()
  trainUp.userData.levelZs = [5]
  const trainUpMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x3366cc }))
  trainUp.add(trainUpMesh)
  trainGroup.add(trainUp)

  level.chunks = { levelGroups, outlineSet: new Set(), meshRevision: 1 }
  level.modules = { moduleMeshes, syncBatches() {}, restoreMovingModule() {} }
  level.trains = { trainGroup }

  // At grade (0 m) with 显示其他层 ON: elevated (+5 m) slabs, walls, props and trains draw as 35% ghosts.
  level.setLevel(0, true)
  assert.equal(slabG.visible, true)
  assert.equal(slabG.material.transparent, false, 'active 0 m slab stays opaque')
  assert.equal(slabB1.visible, true)
  assert.equal(slabB1.material.opacity, 0.35, 'lower -5 m slab ghosts')
  assert.equal(slabUp.visible, true, 'elevated +5 m slab draws above 0 m')
  assert.equal(slabUp.material.opacity, 0.35, 'elevated +5 m slab draws as 35% ghost')
  assert.equal(wallUp.visible, true, 'elevated +5 m wall draws above 0 m')
  assert.equal(wallUp.material.opacity, 0.35, 'elevated +5 m wall draws as 35% ghost (not opaque)')
  assert.equal(propUp.visible, true, 'elevated +5 m prop draws above 0 m')
  assert.equal(propUpMesh.material.opacity, 0.35, 'elevated +5 m prop draws as 35% ghost')
  assert.equal(trainUp.visible, true, 'elevated +5 m train draws above 0 m')
  assert.equal(trainUpMesh.material.opacity, 0.35, 'elevated +5 m train draws as 35% ghost')

  // Stepping underground to occupied -5 m: hideAbove hides 0 m and +5 m completely.
  level.setLevel(-5, true)
  assert.equal(slabB1.visible, true)
  assert.equal(slabB1.material.transparent, false, 'active -5 m slab stays opaque')
  assert.equal(slabG.visible, false, '0 m hides above occupied underground -5 m')
  assert.equal(slabUp.visible, false, '+5 m hides above occupied underground -5 m')
  assert.equal(wallUp.visible, false)
  assert.equal(propUp.visible, false)
  assert.equal(trainUp.visible, false)
})

test('the crowd follows the same storeys as the floor under it', () => {
  assert.equal(crowdVisible(-19, -20, false), true, 'the platform crowd is on the storey you are editing')
  assert.equal(crowdVisible(-19, 0, false), false)
  assert.equal(crowdVisible(-19, 0, true), true)
  assert.equal(crowdVisible(1, -20, true), false, 'a storey above never shows its crowd')
  assert.equal(crowdVisible(-7, -5, false), false, 'the -10 storey is below -5, so it needs the toggle')
  assert.equal(crowdVisible(-7, -5, true), true)
  assert.equal(crowdVisible(1, -5, true), false, 'the 0 storey is above -5: never its crowd')
})

test('隐藏界面 is an asker, not a slice flag', () => {
  // The mode used to be a flag *in* the slice, and that was the bug behind the
  // dark shadow grid: a flag can turn a piece on, but it cannot undo the 35%
  // translucency the slice assigned it, so the slab a storey up ghosted *through*
  // the floor under the eye. 隐藏界面 therefore asks for a different slice
  // (`sliceOptions`) and `LevelSystem.applyLevel` hands each mesh its **base**
  // material back (see `cut-clipping.test.mjs`, which walks the real scene for it);
  // what is pinned here is that the slice never claims to answer for it on its own
  // — and that the crowd, whose flag *is* still read so a walker on another storey
  // is not invisible in a station drawn whole, does.
  const off = { ghost: false, autoCeiling: true }
  assert.equal(levelVisible('below', off), false, 'the slice is the slice: 显示其他层 off still hides a storey')
  assert.equal(trainVisible('below', false, false), false, 'nor is a consist on a hidden storey drawn by it')
  // The crowd keeps its own flag: the renderer asks `crowdVisible` per agent, so
  // that is where a station drawn whole has to be honoured.
  assert.equal(crowdVisible(-19, 0, false), false)
  assert.equal(crowdVisible(-19, 0, false, true), true, 'a mode that draws every storey draws its crowd too')
})

test('隐藏界面 and 剖切 ask for a slice with every storey drawn, no ceiling lifted', () => {
  // Every storey, not the active one alone: with the slice left off there would be
  // one storey left to look at, which is the opposite of what a player who turned
  // the storey slice off asked for. The ceiling comes back too, because the slab
  // over the room is part of the building the mode is showing. What makes the
  // picture read as a building rather than a drawing is then the material:
  // `applyLevel` skips the 35% ghost for it (and paints no ghost at all when a cut
  // is on — see `LevelSystem.applyLevel`).
  const plain = { ghost: true, autoCeiling: true, hideUI: false, cutaway: false }
  assert.deepEqual(sliceOptions(plain), { ghost: true, autoCeiling: true, hideAbove: false }, 'untouched, the slice is the rail\'s')
  const putAway = { ghost: true, autoCeiling: false, hideAbove: false }
  assert.deepEqual(sliceOptions({ ...plain, hideUI: true }), putAway)
  assert.deepEqual(sliceOptions({ ghost: true, autoCeiling: true, hideUI: true, cutaway: false }), putAway)
  // **剖切 puts the slice away too**, and that is the point of Q/E no longer
  // mattering while a cut is on: 显示其他层 off would otherwise leave one storey to
  // cut through, and 隐藏天花板 would lift the very slab the cut is slicing.
  assert.deepEqual(sliceOptions({ ghost: false, autoCeiling: true, hideUI: false, cutaway: true }), putAway)
  assert.deepEqual(sliceOptions({ ghost: false, autoCeiling: false, hideUI: false, cutaway: true }), putAway)
})

test('heat map (density) follows visible floor settings and hides other floors when 显示其他层 is off', () => {
  const showOtherOff = sliceOptions({ ghost: false, autoCeiling: true, hideUI: false, cutaway: false, built: true, activeZ: 10 })
  assert.equal(densityLevelVisible(11, 10, showOtherOff, false, false), true, 'active elevated floor (+10 m) stays visible')
  assert.equal(densityLevelVisible(6, 10, showOtherOff, false, false), false, 'lower floor (+5 m) hides when 显示其他层 is off')
  assert.equal(densityLevelVisible(1, 10, showOtherOff, false, false), false, 'ground floor (0 m) hides when 显示其他层 is off')
  assert.equal(densityLevelVisible(-4, 10, showOtherOff, false, false), false, 'underground floor (-5 m) hides when 显示其他层 is off')
  assert.equal(densityLevelVisible(16, 10, showOtherOff, false, false), false, 'upper floor (+15 m) hides when 显示其他层 is off')

  // 显示其他层 ON at occupied underground -5 m: active + below visible, above hidden.
  const undergroundOn = sliceOptions({ ghost: true, autoCeiling: false, hideUI: false, cutaway: false, built: true, activeZ: -5 })
  assert.equal(densityLevelVisible(-4, -5, undergroundOn, false, false), true, 'active underground floor visible')
  assert.equal(densityLevelVisible(-9, -5, undergroundOn, false, false), true, 'lower floor (-10 m) visible with 显示其他层 on')
  assert.equal(densityLevelVisible(1, -5, undergroundOn, false, false), false, 'ground (0 m) hides above occupied underground -5 m')

  // 显示其他层 ON at grade 0 m: elevated floor above visible when 隐藏天花板 is off, hidden when 隐藏天花板 is on.
  const gradeNoCeil = sliceOptions({ ghost: true, autoCeiling: false, hideUI: false, cutaway: false, built: true, activeZ: 0 })
  assert.equal(densityLevelVisible(1, 0, gradeNoCeil, false, false), true, 'grade floor visible')
  assert.equal(densityLevelVisible(-4, 0, gradeNoCeil, false, false), true, 'below floor visible')
  assert.equal(densityLevelVisible(6, 0, gradeNoCeil, false, false), true, 'above floor ghosts visibly at grade when 隐藏天花板 is off')
  const gradeHideCeil = sliceOptions({ ghost: true, autoCeiling: true, hideUI: false, cutaway: false, built: true, activeZ: 0 })
  assert.equal(densityLevelVisible(6, 0, gradeHideCeil, false, false), false, 'above floor hides when 隐藏天花板 is on')

  // 隐藏地面 hides the street plane (z = 0 cell -> walk surface z = 1) even in straight/cutaway mode.
  assert.equal(densityLevelVisible(1, 0, gradeNoCeil, false, false, true), false, '隐藏地面 hides z = 1 street density')
  assert.equal(densityLevelVisible(1, 0, gradeNoCeil, true, false, true), false, '隐藏地面 hides z = 1 street density in cutaway/straight mode')
  assert.equal(densityLevelVisible(-4, 0, gradeNoCeil, true, false, true), true, '隐藏地面 keeps underground floors visible')

  // Dense station bounds non-active floors to adjacent neighbours.
  assert.equal(densityLevelVisible(-14, -5, undergroundOn, false, true), false, 'dense station hides distant -15 m from -5 m')
  assert.equal(densityLevelVisible(-9, -5, undergroundOn, false, true), true, 'dense station keeps adjacent -10 m from -5 m')

  // Cutaway / 隐藏界面 (straight = true) draws all non-ground-hidden floors regardless of 显示其他层.
  assert.equal(densityLevelVisible(-9, 10, showOtherOff, true, true), true, 'straight mode draws all storeys')
})
