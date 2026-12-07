// Goods shelves (货架, GAME-SPEC §5.7): placeable, rotatable equipment that may
// stand inside a facility footprint. Facility rooms are footprint-only — placing
// a store builds no walls and stocks no shelves; the player fits the room out by
// hand, and legacy rooms are only marked stocked on load.
import test from 'node:test'
import assert from 'node:assert/strict'
import { moduleAt, placementBlocked } from '../src/sim/placement.ts'
import {
  addEquipment,
  createModule,
  facilityRect,
  facilityRectOf,
  facilityWallCells,
  placeFacility,
  removeFacility,
  removeModule,
  carveFacilityOpenings,
  toData,
  toState,
} from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'

/** Open floor: 10x10 slab at z = 0. */
function flatStation() {
  const cells = []
  for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  return toState({ name: 't', seed: 1, cells, modules: [], lines: [] })
}

const shop = (id = 'shop-1', cfg = { kind: 'store', door: [] }) => ({ id, type: 'shop', x: 0, y: 0, z: 0, w: 5, h: 5, cfg })
const booth = (id = 'booth-1') => ({ id, type: 'booth', x: 0, y: 0, z: 0, w: 3, h: 3, cfg: { kind: 'ticket' } })
const shelf = (x, y, z, id = 'shelf-1', rot = 0) => ({ id, type: 'shelf', x, y, z, rot, cfg: {} })
const gate = (x, y, z, id = 'gate-1') => ({ id, type: 'gate', x, y, z, cfg: { dir: 'both' } })
const bench = (x, y, z, id = 'bench-1') => ({ id, type: 'bench', x, y, z, cfg: {} })
const shelvesOf = (state) => state.modules.filter((m) => m.type === 'shelf')

test('a shelf is created with the hover rotation, like any equipment', () => {
  assert.equal(createModule('shelf', 1, 2, 3, 's')?.rot, 0)
  assert.equal(createModule('shelf', 1, 2, 3, 's', 2)?.rot, 2)
  assert.equal(createModule('shelf', 1, 2, 3, 's')?.type, 'shelf')
})

test('a shelf may stand inside a walled room or booth', () => {
  assert.equal(placementBlocked([shop()], shelf(2, 2, 0)), false)
  assert.equal(placementBlocked([booth()], shelf(1, 1, 0)), false)
  // Either side of the pair may be the candidate.
  assert.equal(placementBlocked([shelf(2, 2, 0)], shop()), false)
  // But shelves still collide with each other and with other equipment.
  assert.equal(placementBlocked([shelf(2, 2, 0, 'a')], shelf(2, 2, 0, 'b')), true)
  assert.equal(placementBlocked([gate(2, 2, 0)], shelf(2, 2, 0, 'b')), true)
  // The booth's own staff bench is furniture too, so it may stand inside a booth.
  assert.equal(placementBlocked([booth()], bench(1, 1, 0)), false)
})

test('moduleAt prefers furniture over the room around it', () => {
  const s = shop()
  const f = shelf(2, 2, 0)
  assert.equal(moduleAt([s, f], 2, 2, 0)?.id, f.id)
  assert.equal(moduleAt([f, s], 2, 2, 0)?.id, f.id)
  // Away from the furniture, the room itself still answers.
  assert.equal(moduleAt([s, f], 4, 4, 0)?.id, s.id)
})

test('placing a store lays a footprint only — no walls, no auto shelves', () => {
  const before = flatStation()
  const next = placeFacility(before, 'store', facilityRect([2, 2, 0], [6, 5, 0], 0), 'shop-1')
  const room = next.modules.find((m) => m.id === 'shop-1')
  assert.ok(room && room.type === 'shop', 'the room module comes first')
  assert.equal(room.cfg.kind, 'store', 'the brush fit-out was not recorded')
  assert.deepEqual(room.cfg.door, [], 'a fresh footprint should carry no door')
  assert.equal(room.cfg.stocked, true)
  assert.equal(shelvesOf(next).length, 0, 'placing a store stocked shelves')
  assert.equal(next.cells.length, before.cells.length, 'placing a store built wall cells')
  assert.ok(!next.cells.some((c) => c.z > 0), 'placing a store built walls')
  // The floor underneath is kept.
  assert.ok(next.cells.some((c) => c.x === 4 && c.y === 3 && c.z === 0), 'the floor under the footprint was removed')
})

test('each shelf deletes on its own, leaving room and neighbours', () => {
  let st = placeFacility(flatStation(), 'store', facilityRect([2, 2, 0], [6, 5, 0], 0), 'shop-1')
  st = addEquipment(st, createModule('shelf', 2, 2, 0, 'shelf-a', 0))
  st = addEquipment(st, createModule('shelf', 3, 2, 0, 'shelf-b', 0))
  const cut = removeModule(st, 'shelf-a')
  assert.equal(shelvesOf(cut).length, 1)
  assert.ok(cut.modules.some((m) => m.id === 'shelf-b'), 'the neighbouring shelf went too')
  assert.ok(cut.modules.some((m) => m.id === 'shop-1'), 'the room went with its shelf')
  assert.equal(cut.cells.length, st.cells.length, 'a shelf bulldoze touched the voxels')
})

test('bulldozing a room keeps hand-placed shelves and drops auto ones', () => {
  let st = placeFacility(flatStation(), 'store', facilityRect([2, 2, 0], [6, 5, 0], 0), 'shop-1')
  const hand = createModule('shelf', 4, 3, 0, 'hand-1', 1)
  st = addEquipment(st, hand)
  // An auto-flagged unit (what the old stocking used to lay) still goes with the room.
  st = { ...st, modules: [...st.modules, { id: 'auto-1', type: 'shelf', x: 3, y: 3, z: 0, rot: 0, cfg: { auto: true } }] }
  assert.equal(shelvesOf(st).length, 2)
  const gone = removeFacility(st, 'shop-1')
  assert.deepEqual(
    shelvesOf(gone).map((m) => m.id),
    ['hand-1'],
    'auto shelves stayed or the hand shelf went',
  )
  assert.equal(gone.cells.length, 100, 'the floor was changed')
})

/** Player-built wall ring around a rect: what the block tool lays, in test form. */
function wallRingCells(r) {
  const out = []
  for (let x = r.x0; x <= r.x1; x++) {
    for (let y = r.y0; y <= r.y1; y++) {
      if (!(x === r.x0 || x === r.x1 || y === r.y0 || y === r.y1)) continue
      for (let dz = 1; dz <= 3; dz++) out.push({ x, y, z: r.z + dz, fill: 'solid' })
    }
  }
  return out
}

test('opening every player-built wall drops the room; carving nothing is a no-op', () => {
  const st = placeFacility(flatStation(), 'store', facilityRect([2, 2, 0], [5, 5, 0], 0), 'shop-1')
  // A fresh footprint has no walls, so there is nothing to open.
  assert.equal(facilityWallCells(st.cells, st.modules[0]).length, 0, 'a fresh footprint has walls')
  assert.equal(carveFacilityOpenings(st, 'shop-1', []), st, 'carving nothing changed the room')
  const walled = { ...st, cells: [...st.cells, ...wallRingCells(facilityRect([2, 2, 0], [5, 5, 0], 0))] }
  const ring = facilityWallCells(walled.cells, walled.modules[0])
  assert.ok(ring.length > 0, 'the player-built ring was not found')
  const cut = carveFacilityOpenings(walled, 'shop-1', ring)
  assert.ok(!cut.modules.some((m) => m.type === 'shop'), 'the wall-less room survived')
  assert.ok(!cut.cells.some((c) => c.z > 0), 'walls were left behind')
})

test('extending a room stocks nothing and builds no walls', () => {
  const st = placeFacility(flatStation(), 'store', facilityRect([2, 2, 0], [5, 4, 0], 0), 'shop-1')
  const grown = placeFacility(st, 'store', facilityRect([4, 4, 0], [7, 6, 0], 0))
  const rooms = grown.modules.filter((m) => m.type === 'shop')
  assert.equal(rooms.length, 1, 'a second shop module was created')
  assert.equal(rooms[0].cfg.stocked, true)
  assert.equal(shelvesOf(grown).length, 0, 'extending a room stocked shelves')
  assert.equal(grown.cells.length, 100, 'extending a room built walls')
})

test('legacy rooms are marked stocked on load, with nothing materialised', () => {
  // A store drawn before shelves became modules: no units, no flags.
  const legacy = { name: 't', seed: 1, cells: flatStation().cells, modules: [shop()], lines: [] }
  const once = toState(legacy)
  const room = once.modules.find((m) => m.id === 'shop-1')
  assert.equal(room.cfg.stocked, true)
  assert.equal(shelvesOf(once).length, 0, 'shelves were materialised')
  // Reloading stays empty: everything is already stocked.
  const twice = toState(toData(once))
  assert.equal(shelvesOf(twice).length, 0, 'a reload stocked the room')
  assert.deepEqual(
    twice.modules.map((m) => m.id),
    once.modules.map((m) => m.id),
    'module ids moved across a reload',
  )
  // The dead `bare` flag buys nothing: a cleared room just comes back stocked
  // and empty, like any other legacy room.
  const cleared = toState({ ...legacy, modules: [shop('shop-1', { kind: 'store', door: [], bare: true })] })
  assert.equal(shelvesOf(cleared).length, 0, 'a cleared room was re-stocked')
  assert.equal(cleared.modules[0].cfg.stocked, true)
  // Toilets never stock shelves.
  const wc = toState({ ...legacy, modules: [{ id: 'wc', type: 'shop', x: 0, y: 0, z: 0, w: 5, h: 5, cfg: { kind: 'toilet', door: [] } }] })
  assert.equal(shelvesOf(wc).length, 0, 'a toilet was stocked')
})

test('a stocked room and its shelves survive the save round trip', () => {
  const placed = placeFacility(flatStation(), 'store', facilityRect([2, 2, 0], [6, 5, 0], 0), 'shop-1')
  const r = parse(serialize(placed))
  assert.equal(r.ok, true)
  assert.deepEqual(r.state.modules, placed.modules)
  assert.deepEqual(r.state.cells, placed.cells)
})


test('shelf variants keep their look through creation, save, preview and sweeping', async () => {
  const { SHELF_VARIANTS, shelfVariant } = await import('../src/sim/shelves.ts')
  const { moduleGhostKey } = await import('../src/render/moduleGhostKey.ts')
  const { sweepFamily } = await import('../src/app/sweep.ts')
  const { familiesIn, familyOptions, isDecorType, familyFor } = await import('../src/app/store/catalog.ts')
  const shelfIds = familiesIn('shops').flatMap(f => familyOptions(f).map(o => o.id)).filter(id => id.startsWith('shelf-'))
  assert.deepEqual(new Set(shelfIds), new Set(SHELF_VARIANTS.map(v => `shelf-${v}`)))
  assert.equal(familyFor('shelf-dark-tall')?.key, 'shop-convenience')
  assert.equal(familyFor('shelf-books')?.key, 'shop-cafe')
  assert.equal(familyFor('shelf-clothing-rail')?.key, 'shop-clothing')
  assert.equal(familyFor('shelf-food-snacks')?.key, 'shop-food')
  const pieces = SHELF_VARIANTS.map(v => createModule(`shelf-${v}`, 2, 2, 0, v, 3))
  for (const [i, m] of pieces.entries()) {
    assert.equal(m.cfg.variant, SHELF_VARIANTS[i])
    assert.equal(m.rot, 3)
    assert.equal(isDecorType(`shelf-${m.cfg.variant}`), true)
  }
  assert.equal(new Set(pieces.map(moduleGhostKey)).size, SHELF_VARIANTS.length, 'changing variants refreshes a stationary ghost')
  assert.equal(new Set(pieces.map(sweepFamily)).size, SHELF_VARIANTS.length, 'a sweep leaves other shelf styles behind')
  assert.equal(shelfVariant(undefined), 'dark-tall')
  assert.equal(shelfVariant('unknown'), 'dark-tall')
  const state = { ...flatStation(), modules: pieces }
  assert.deepEqual(parse(serialize(state)).state.modules, pieces)
})

test('every shelf draws inside its tile and agrees with its clearance height', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const { SHELF_VARIANTS, shelfSpec } = await import('../src/sim/shelves.ts')
  const { moduleEnvelope, equipmentReason } = await import('../src/sim/placement.ts')
  const mat = new THREE.MeshStandardMaterial()
  const mats = new Proxy({}, { get: () => mat })
  const model = new ShelfModel({ mats })
  for (const v of SHELF_VARIANTS) for (let rot = 0; rot < 4; rot++) {
    const m = createModule(`shelf-${v}`, 2, 2, 0, v, rot)
    const group = model.build(m)
    const box = new THREE.Box3().setFromObject(group)
    const envelope = moduleEnvelope(m)
    assert.ok(box.min.x >= envelope.x0 - 1e-6 && box.max.x <= envelope.x1 + 1e-6, `${v}: x outside its reserved run`)
    assert.ok(box.min.y >= envelope.y0 - 1e-6 && box.max.y <= envelope.y1 + 1e-6, `${v}: y outside its reserved tile`)
    assert.ok(Math.abs(box.max.z - 1 - shelfSpec(v).height) < 1e-6, `${v}: drawn height matches clearance`)
    assert.equal(moduleEnvelope(m).z1, 1 + shelfSpec(v).height)
    const stock = []; group.traverse(c => { if(c.name.startsWith('stock-')) stock.push(c) })
    assert.ok(stock.length >= 1, `${v}: visible merchandise`)
    if (shelfSpec(v).levels.length) {
      const goods = ['stock-bottles', 'stock-cans', 'stock-bags', 'stock-packages', 'stock-meals']
        .reduce((count, name) => count + (group.getObjectByName(name)?.count ?? 0), 0)
      assert.equal(goods, shelfSpec(v).levels.length * 16, 'each deck stocks two rows of eight products')
    }
    for (const child of group.children) {
      child.geometry?.dispose()
      if (child.isInstancedMesh) child.dispose()
    }
  }
  const cooler = createModule('shelf-cooler', 2, 2, 0, 'short')
  const tall = createModule('shelf-dark-tall', 2, 2, 0, 'tall')
  const ceiling = { x: 2, y: 2, z: 3, fill: 'solid' }
  // A 2 m ceiling clears the gondola but blocks the taller cooler.
  assert.equal(equipmentReason([ceiling], [], tall), '')
  assert.ok(equipmentReason([ceiling], [], cooler))
  mat.dispose()
})

test('convenience fixtures have distinct merchandise, doors and food displays', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const mat = new THREE.MeshStandardMaterial()
  const model = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) })
  const build = variant => model.build(createModule('shelf-' + variant, 0, 0, 0, variant))
  const cooler = build('cooler')
  const open = build('cooler-open')
  assert.ok(cooler.getObjectByName('cooler-door-hinge'))
  assert.ok(cooler.getObjectByName('cooler-pull-handle'))
  assert.equal(open.getObjectByName('cooler-door-glass'), undefined)
  assert.ok(open.getObjectByName('cooler-deck-light'))
  assert.ok(open.getObjectByName('stock-cans'))
  assert.ok(open.getObjectByName('stock-bottles'))
  assert.ok(open.getObjectByName('stock-meals'))
  assert.ok(build('food-snacks').getObjectByName('stock-bags'))
  assert.ok(build('food-bakery').getObjectByName('stock-bread'))
  assert.ok(build('oden-counter').getObjectByName('oden-pan-divider'))
  assert.ok(build('oden-counter').getObjectByName('stock-oden-skewers'))
  assert.ok(build('oven-counter').getObjectByName('oven-service-door'))
  assert.ok(build('oven-counter').getObjectByName('oven-warm-light'))
  const decal = open.getObjectByName('stock-printed-labels')
  assert.ok(decal.geometry.getAttribute('uv').count > 100)
  mat.dispose()
})


test('cooler shell joints and trim never duplicate the lid or plinth surfaces', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff })
  const dark = new THREE.MeshStandardMaterial({ color: 0x3c434c })
  const mats = new Proxy({ white, darkSteel: dark }, { get: (m, key) => m[key] ?? white })
  const model = new ShelfModel({ mats })
  for (const variant of ['cooler', 'cooler-dark']) {
    const group = model.build(createModule(`shelf-${variant}`, 0, 0, 0, variant))
    const mesh = name => group.getObjectByName(name)
    const bounds = name => new THREE.Box3().setFromObject(mesh(name))
    const lid = bounds('cooler-top'), base = bounds('shelf-base')
    assert.equal(mesh('cooler-top').material, variant === 'cooler' ? white : dark)
    for (const name of ['cooler-side-left', 'cooler-side-right', 'shelf-back', 'shelf-header']) {
      const box = bounds(name)
      assert.ok(box.max.z <= lid.min.z + 1e-6, `${variant}: ${name} stays below the lid's exposed top`)
      assert.ok(box.min.z >= base.max.z - 1e-6, `${variant}: ${name} stays above the plinth`)
    }
    assert.ok(bounds('shelf-base-trim').min.y < base.min.y - 0.005, 'black trim stands proud of the plinth face')
    assert.ok(bounds('shelf-deck-0').min.z > base.max.z, 'lowest deck clears the plinth top')
    for (const child of group.children) {
      child.geometry?.dispose()
      if (child.isInstancedMesh) child.dispose()
    }
  }
  white.dispose()
  dark.dispose()
})


test('tall and short gondolas keep their toe strip in front of the plinth', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const mat = new THREE.MeshStandardMaterial()
  const model = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) })
  for (const variant of ['dark-tall', 'white-tall', 'white-short']) {
    const group = model.build(createModule(`shelf-${variant}`, 0, 0, 0, variant))
    const bounds = name => new THREE.Box3().setFromObject(group.getObjectByName(name))
    const base = bounds('shelf-base'), trim = bounds('shelf-base-trim')
    assert.ok(base.min.y - trim.min.y >= 0.011, `${variant}: toe strip must stand at least 11 mm proud, never flush`)
    for (const name of ['shelf-back', 'shelf-post-left', 'shelf-post-right']) {
      assert.ok(bounds(name).min.z >= base.max.z - 1e-6, `${variant}: frame must start above the plinth`)
    }
    const disjoint = (a, b, label) => {
      const overlap = a.clone().intersect(b).getSize(new THREE.Vector3())
      assert.ok(Math.min(overlap.x, overlap.y, overlap.z) < 1e-6, `${variant}: ${label}`)
    }
    const back = bounds('shelf-back'), header = bounds('shelf-header')
    disjoint(back, header, 'header sits cleanly in front of back panel')
    for (const postName of ['shelf-post-left', 'shelf-post-right']) {
      const post = bounds(postName)
      disjoint(back, post, `back panel clears ${postName}`)
      disjoint(header, post, `header clears ${postName}`)
      for (const child of group.children) {
        if (child.name.startsWith('shelf-deck-')) disjoint(new THREE.Box3().setFromObject(child), post, `${child.name} clears ${postName}`)
      }
    }
    for (const child of group.children) {
      child.geometry?.dispose()
      if (child.isInstancedMesh) child.dispose()
    }
  }
  mat.dispose()
})


test('ice-cream stock sits in the open freezer cavity below its sliding glass lids', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const mat = new THREE.MeshStandardMaterial()
  const model = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) })
  const root = model.build(createModule('shelf-ice-cream', 0, 0, 0, 'freezer'))
  const bounds = name => new THREE.Box3().setFromObject(root.getObjectByName(name))
  assert.equal(root.getObjectByName('stock-packages').count, 24)
  assert.ok(bounds('stock-packages').min.z > bounds('freezer-well').max.z)
  assert.ok(bounds('stock-packages').max.z < bounds('freezer-sliding-glass').min.z)
  assert.ok(bounds('stock-packages').min.y > bounds('freezer-wall').max.y)
  mat.dispose()
})


test('fixture shell joints butt cleanly without overlapping freezer rims, fruit posts or rear headers', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const mat = new THREE.MeshStandardMaterial()
  const model = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) })
  const parts = (root, name) => {
    const out = []; root.traverse(o => { if (o.name === name) out.push(new THREE.Box3().setFromObject(o)) }); return out
  }
  const disjoint = (a, b, label) => {
    const overlap = a.clone().intersect(b).getSize(new THREE.Vector3())
    assert.ok(Math.min(overlap.x, overlap.y, overlap.z) < 1e-6, `${label}: no shared volume or coplanar skin`)
  }
  try {
    for (const rot of [0, 1, 2, 3]) {
      const freezer = model.build(createModule('shelf-ice-cream', 0, 0, 0, 'freezer', rot))
      for (const wall of [...parts(freezer, 'freezer-side'), ...parts(freezer, 'freezer-wall')]) {
        for (const rim of parts(freezer, 'freezer-red-rim')) disjoint(wall, rim, 'white shell ends below the red rim')
      }
      const fruit = model.build(createModule('shelf-fruit-island', 0, 0, 0, 'fruit', rot))
      for (const panel of [...parts(fruit, 'fruit-side'), ...parts(fruit, 'fruit-island-slat'), ...parts(fruit, 'fruit-bin-floor'), ...parts(fruit, 'fruit-bin-side'), ...parts(fruit, 'fruit-bin-lip')]) {
        for (const post of [...parts(fruit, 'fruit-end-post'), ...parts(fruit, 'fruit-front-post')]) disjoint(panel, post, 'fruit cladding and crates clear corner posts')
      }
      const rail = parts(fruit, 'fruit-centre-rail')[0], divider = parts(fruit, 'fruit-centre-divider')[0]
      assert.ok(rail && divider, 'fruit island has centre wood rail under glass divider')
      disjoint(rail, divider, 'glass divider rises cleanly above centre wood rail')
      for (const post of [...parts(fruit, 'fruit-end-post'), ...parts(fruit, 'fruit-front-post')]) {
        assert.ok(post.max.z <= rail.max.z + 1e-6, 'fruit island corner posts do not poke above crate rim')
      }
      const tiered = model.build(createModule('shelf-fruit-tiered', 0, 0, 0, 'fruit-tiered', rot))
      for (const piece of [...parts(tiered, 'fruit-bin-floor'), ...parts(tiered, 'fruit-bin-side'), ...parts(tiered, 'fruit-bin-lip'), ...parts(tiered, 'fruit-tier-bracket')]) {
        for (const post of parts(tiered, 'fruit-end-post')) disjoint(piece, post, 'tiered fruit crates and brackets clear rear posts')
      }
      for (const variant of ['food-snacks', 'food-bakery']) {
        const root = model.build(createModule('shelf-' + variant, 0, 0, 0, variant, rot))
        const header = parts(root, 'food-header')[0]
        const topGuardZ = Math.max(...parts(root, 'food-shelf-guard').map(b => b.max.z))
        disjoint(header, parts(root, 'food-back')[0], 'rear panel ends below its header')
        const uprights = parts(root, 'fixture-upright')
        for (const post of uprights) disjoint(header, post, 'header fits between the posts')
        assert.equal(uprights.filter(p => p.max.z <= topGuardZ + 1e-6).length, 2, `${variant}: front posts end flush at top shelf guard`)
        assert.equal(uprights.filter(p => p.max.z > header.min.z).length, 2, `${variant}: only rear posts rise to frame header`)
      }
      for (const [variant, deck] of [['clothing-wall', 'clothing-top-deck'], ['clothing-shoes', 'shoe-display-deck']]) {
        const root = model.build(createModule('shelf-' + variant, 0, 0, 0, variant, rot))
        const top = parts(root, deck).sort((a, b) => b.max.z - a.max.z)[0]
        for (const post of parts(root, 'fixture-upright')) disjoint(top, post, 'upright stops beneath the top deck')
      }
    }
  } finally { mat.dispose() }
})

test('hanging sweaters and jackets keep the lower sleeve nearly vertical', async () => {
  const { hangingClothingGeometry } = await import('../src/render/models/pieces/ClothingStock.ts')
  for (const fabric of ['knit', 'denim']) {
    const geometry = hangingClothingGeometry(fabric)
    try {
      const vertices = geometry.getAttribute('position')
      const centers = [[.13, .23], [.25, .38], [.39, .48]].map(([low, high]) => {
        const edge = []
        for (let i = 0; i < vertices.count; i++) {
          if (vertices.getX(i) > .27 && vertices.getZ(i) > low && vertices.getZ(i) < high) edge.push(vertices.getX(i))
        }
        assert.ok(edge.length, `${fabric} sleeve is present at height ${low}`)
        return Math.max(...edge)
      })
      assert.ok(Math.max(...centers) - Math.min(...centers) < .012, `${fabric} sleeve hangs in a straight line`)
    } finally { geometry.dispose() }
  }
})

test('the clothing rail has two top end bars connecting all four uprights to the hanging rail', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const mat = new THREE.MeshStandardMaterial()
  const root = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) }).build(createModule('shelf-clothing-rail', 0, 0, 0, 'rail'))
  const bars = root.children.filter(o => o.name === 'clothing-top-end-bar')
  const posts = root.children.filter(o => o.name === 'fixture-upright')
  const rail = new THREE.Box3().setFromObject(root.getObjectByName('clothing-hanging-rail'))
  assert.equal(bars.length, 2)
  for (const bar of bars) {
    const bounds = new THREE.Box3().setFromObject(bar).expandByScalar(1e-6)
    assert.equal(posts.filter(post => bounds.intersectsBox(new THREE.Box3().setFromObject(post))).length, 2)
    assert.ok(bounds.intersectsBox(rail), 'the hanging bar is supported at each end')
  }
  mat.dispose()
})


test('the café back-bar keeps its prep worktop open below stocked upper cubbies', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const mat = new THREE.MeshStandardMaterial()
  const root = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) }).build(createModule('shelf-cafe-backbar', 0, 0, 0, 'backbar'))
  const box = name => new THREE.Box3().setFromObject(root.getObjectByName(name))
  assert.equal(root.children.filter(o => o.name === 'backbar-stock-deck').length, 3)
  assert.equal(root.children.filter(o => o.name === 'backbar-cubby-divider').length, 6)
  assert.ok(box('backbar-prep-machine').min.z >= box('backbar-worktop').max.z - 1e-6)
  assert.ok(box('backbar-prep-machine').max.z < box('backbar-stock-deck').min.z)
  assert.ok(box('stock-jars').max.z < box('backbar-cap').min.z)
  assert.ok(Math.abs(box('backbar-cap').min.z - box('backbar-side').max.z) < 1e-6)
  mat.dispose()
})


test('prep cabinets have continuous worktops and different pantry, dish and wet-prep layouts', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const { shelfSpec } = await import('../src/sim/shelves.ts')
  const { disposeObject } = await import('../src/render/models.ts')
  const mat = new THREE.MeshStandardMaterial()
  const model = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) })
  const roots = ['cafe-backbar','cafe-backbar-2','cafe-backbar-4'].map(v => model.build(createModule('shelf-'+v,0,0,0,v)))
  try {
    assert.deepEqual(['cafe-backbar','cafe-backbar-2','cafe-backbar-4'].map(v => shelfSpec(v).label), ['短备餐柜','中备餐柜','长备餐柜'])
    for (const [i,root] of roots.entries()) {
      const tops=[];root.traverse(o=>{if(o.name==='backbar-worktop')tops.push(o)})
      assert.equal(tops.length,1,'one continuous worktop, no repeated one-metre cabinets')
      assert.equal(Number(new THREE.Box3().setFromObject(tops[0]).getSize(new THREE.Vector3()).x.toFixed(2)),[.96,1.96,3.96][i])
    }
    assert.equal(roots[1].getObjectByName('backbar-sink-well'),undefined)
    assert.ok(roots[2].getObjectByName('backbar-sink-well'))
    assert.ok(roots[2].getObjectByName('backbar-fridge-door'))
    assert.equal(roots[1].children.filter(o=>o.name==='backbar-stock-deck').length,5)
    assert.equal(roots[2].children.filter(o=>o.name==='backbar-stock-deck').length,8)
    for(const root of roots.slice(1)) {
      const stock = new THREE.Box3().setFromObject(root.getObjectByName('stock-jars'))
      assert.ok(stock.max.z < new THREE.Box3().setFromObject(root.getObjectByName('backbar-cap')).min.z,'upper stock clears the roof')
    }
  } finally { roots.forEach(disposeObject); mat.dispose() }
})


test('wooden bookcase and bag cubbies have their own stocked organization', async () => {
  const THREE=await import('three')
  const {ShelfModel}=await import('../src/render/models/pieces/ShelfModel.ts')
  const {disposeObject}=await import('../src/render/models.ts')
  const mat=new THREE.MeshStandardMaterial(), model=new ShelfModel({mats:new Proxy({},{get:()=>mat})})
  const books=model.build(createModule('shelf-books',0,0,0,'books'))
  const bags=model.build(createModule('shelf-bags',0,0,0,'bags'))
  try {
    assert.equal(books.children.filter(o=>o.name==='display-deck').length,7)
    assert.equal(books.children.filter(o=>o.name==='display-divider').length,6)
    assert.equal(books.getObjectByName('stock-books').count,180)
    assert.ok(books.getObjectByName('stock-pages').count>100)
    assert.ok(books.getObjectByName('stock-printed-labels').geometry.getAttribute('uv').count>30)
    assert.equal(bags.children.filter(o=>o.name==='display-divider').length,20)
    const bagBatches=['stock-bags','stock-flap-bags','stock-bucket-bags','stock-saddle-bags']
    for(const name of bagBatches) assert.ok(bags.getObjectByName(name)?.count>0,`${name} silhouette present`)
    assert.equal(bagBatches.reduce((sum,name)=>sum+bags.getObjectByName(name).count,0),25)
    assert.equal(bags.children.filter(o=>o.name.startsWith('stock-bag-handles-')).reduce((sum,o)=>sum+o.count,0),25)
    for(const root of [books,bags]) {
      const goods=new THREE.Box3().setFromObject(root.getObjectByName(root===books?'stock-books':'stock-bags'))
      const back=new THREE.Box3().setFromObject(root.getObjectByName('display-back'))
      assert.ok(goods.max.y<back.min.y,'stock is in front of the backing')
      assert.ok(root.getObjectByName('display-shelf-light'),'warm shelf lighting present')
      assert.ok(root.getObjectByName('retail-printed-labels'),'section fascia plaque present')
    }
  } finally {disposeObject(books);disposeObject(bags);mat.dispose()}
})

test('other retail shelves have sculpted merchandise, lighting and printed signage', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const { disposeObject } = await import('../src/render/models.ts')
  const mat = new THREE.MeshStandardMaterial()
  const model = new ShelfModel({ mats: new Proxy({}, { get: () => mat }) })
  const built = []
  const build = (variant) => {
    const root = model.build(createModule('shelf-' + variant, 0, 0, 0, variant))
    built.push(root)
    return root
  }
  try {
    const freezer = build('ice-cream')
    assert.equal(freezer.getObjectByName('stock-packages').count, 24)
    assert.ok(freezer.getObjectByName('stock-tubs').count >= 6)
    assert.ok(freezer.getObjectByName('stock-sticks'))
    assert.ok(freezer.getObjectByName('freezer-cold-light'))
    assert.ok(freezer.getObjectByName('retail-printed-labels'))
    assert.ok(freezer.getObjectByName('stock-printed-labels'))

    const island = build('fruit-island')
    const tiered = build('fruit-tiered')
    for (const produce of [island, tiered]) {
      for (const name of ['stock-apples', 'stock-pears', 'stock-produce', 'stock-bananas', 'retail-printed-labels', 'retail-price-labels']) {
        assert.ok(produce.getObjectByName(name), `${name} present on fruit display`)
      }
    }
    assert.ok(tiered.getObjectByName('stock-grapes'))
    assert.ok(tiered.getObjectByName('stock-berries'))
    assert.ok(tiered.getObjectByName('fruit-header-light'))

    const rail = build('clothing-rail')
    const wall = build('clothing-wall')
    const table = build('clothing-table')
    const shoes = build('clothing-shoes')
    for (const rack of [rail, wall]) {
      for (const name of ['stock-garments', 'stock-jackets', 'stock-sweaters', 'retail-printed-labels']) {
        assert.ok(rack.getObjectByName(name), `${name} present on clothing rack`)
      }
    }
    assert.ok(rail.getObjectByName('stock-sneakers'), 'clothing rail merchandises its lower deck')
    assert.ok(table.getObjectByName('table-sign-stand'), 'folding table styles its top riser')
    assert.ok(table.getObjectByName('retail-printed-labels'))
    for (const name of ['stock-sneakers', 'stock-loafers', 'stock-boots', 'stock-totes', 'clothing-led-strip', 'retail-printed-labels']) {
      assert.ok(shoes.getObjectByName(name), `${name} present on shoe rack`)
    }

    for (const variant of ['cafe-backbar', 'cafe-backbar-2', 'cafe-backbar-4']) {
      const bar = build(variant)
      for (const name of ['stock-bottles', 'stock-bean-bags', 'stock-cups', 'backbar-task-light', 'retail-printed-labels', 'stock-printed-labels']) {
        assert.ok(bar.getObjectByName(name), `${variant}: ${name} present`)
      }
    }
  } finally {
    built.forEach(disposeObject)
    mat.dispose()
  }
})


test('freezer rim and snack header stay opaque and flared cups recess coffee below the rim', async () => {
  const THREE = await import('three')
  const { ShelfModel } = await import('../src/render/models/pieces/ShelfModel.ts')
  const { flaredCupGeometry } = await import('../src/render/models/pieces/ShopStock.ts')
  const { disposeObject } = await import('../src/render/models.ts')
  const opaque = new THREE.MeshStandardMaterial({ color: 0xc22f28 })
  const alpha = new THREE.MeshStandardMaterial({ color: 0xbc3a2f, transparent: true, opacity: 0.82 })
  const base = new THREE.MeshStandardMaterial()
  const mats = new Proxy({ exitRed: opaque, gateRed: alpha }, { get: (m, key) => m[key] ?? base })
  const model = new ShelfModel({ mats })
  const freezer = model.build(createModule('shelf-ice-cream', 0, 0, 0, 'ice-cream'))
  const snacks = model.build(createModule('shelf-food-snacks', 0, 0, 0, 'food-snacks'))
  const cupGeo = flaredCupGeometry()
  try {
    freezer.traverse(o => { if (o.name === 'freezer-red-rim') assert.equal(o.material.transparent, false, 'freezer red rim must be opaque') })
    assert.equal(snacks.getObjectByName('food-header').material.transparent, false, 'snack shelf header must be opaque')
    const pos = cupGeo.getAttribute('position')
    let centerZ = Infinity
    for (let i = 0; i < pos.count; i++) {
      if (Math.hypot(pos.getX(i), pos.getY(i)) < 1e-4 && pos.getZ(i) > 0) centerZ = Math.min(centerZ, pos.getZ(i))
    }
    assert.ok(centerZ < 0.35 && centerZ > 0.2, `flared cup inner bowl should sit recessed below the +0.5 rim, got ${centerZ}`)
  } finally {
    cupGeo.dispose()
    disposeObject(freezer)
    disposeObject(snacks)
    opaque.dispose()
    alpha.dispose()
    base.dispose()
  }
})


test('book and bag shelves are the final shelf catalogue entries', async () => {
  const {SHELF_VARIANTS}=await import('../src/sim/shelves.ts')
  assert.deepEqual(SHELF_VARIANTS.slice(-2), ['books','bags'])
})
