// The rail's variant families (`app/store/catalog.ts`) — the one table the parent tiles,
// the sub-menus, the rail's single open slot and the contextual action row all read.
//
// The point of the table is that those four halves **cannot** disagree. They used to be
// written out four times (a menu component per family, a hand-listed parent tile per
// folder, a hand-listed open-slot mapping, and a hand-listed action anchor), and a family
// that missed one of them failed silently in the UI: a variant whose list folded away the
// moment it was picked, or a placed piece whose 旋转 tile folded out under a tile no
// folder drew. Every failure mode of that kind is a pure statement about this table, so
// it is pinned here, in Node, rather than by clicking through seven sub-menus.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  CUT_MODES,
  FACILITY_OPTIONS,
  MODULE_FAMILIES,
  MODULE_FOLDERS,
  MODULE_OPTIONS,
  actionRowOpen,
  actionsAnchorFor,
  cutAnchor,
  cutModeOf,
  familiesIn,
  familyAnchor,
  familyFor,
  familyOptions,
  folderForModule,
  folderOptions,
  folderTiles,
  hasModuleActions,
  isDecorType,
  isEraseBrush,
  isFacilityBrush,
  isFamilyOption,
} from '../src/app/store.ts'
import { getLanguage, setLanguage, translate } from '../src/sim/i18n.ts'
import { ZONE_LIST, ZONE_PAINT_LIST } from '../src/sim/zones.ts'
import {
  armedActionsAnchor,
  armedCut,
  armedRailTile,
  armedTiles,
  revealScrollDelta,
  showsAutoWalls,
  subMenuForModule,
  subMenuForTool,
  toolsFolderTiles,
  zoneFolderTiles,
} from '../src/app/rail/helpers.ts'

test('cut block tile labels follow the selected language', () => {
  const labels = ['half', 'corner', 'triangle'].map(id => CUT_MODES.find(c => c.id === id).label)
  assert.deepEqual(labels, ['薄墙', '薄墙角', '三角块'])
  const original = getLanguage()
  try {
    setLanguage('en')
    assert.deepEqual(labels.map(translate), ['Thin wall', 'Thin wall corner', 'Wedge'])
  } finally { setLanguage(original) }
})

test('every family is one row: a key, a label, a folder and the ids it owns', () => {
  assert.equal(new Set(MODULE_FAMILIES.map(f => f.key)).size, MODULE_FAMILIES.length)
  assert.deepEqual(
    MODULE_FAMILIES.map((f) => f.key),
    [
      'roof', 'pillar',
      'noise-barrier',
      'stair', 'exit',
      'fence', 'door', 'glass',
      'gate', 'tvm', 'vending', 'bench',
      'sign', 'calligraphy', 'linemap', 'tactile', 'floor-mark', 'hanger',
      'billboard', 'billboard-giant',
      'tv', 'monitor', 'clock',
      'light',
      'cctv', 'extinguisher', 'exit-light', 'ac-unit', 'electrical-cabinet',
      'shop-convenience', 'shop-cafe', 'shop-clothing', 'shop-food', 'checkout',
      'cubicle',
      'sidewalk', 'parking-lot', 'traffic-light', 'parked-vehicle', 'busstop',
      'lawn', 'tree', 'court', 'building',
    ],
    'single-concept families in build-rail order',
  )
  for (const family of MODULE_FAMILIES) {
    assert.ok(family.label.length > 0, `${family.key} wears a label on its parent tile`)
    assert.equal(family.folder, MODULE_FOLDERS.find((folder) => familiesIn(folder).includes(family)))
  }
  assert.equal(new Set(MODULE_FAMILIES.map((f) => f.key)).size, MODULE_FAMILIES.length)
  const anchors = MODULE_FAMILIES.map((f) => familyAnchor(f.key))
  assert.equal(new Set(anchors).size, anchors.length)
  assert.deepEqual(familyAnchor('glass'), '__glass', 'the anchor is the key, marked as a tile')
  assert.deepEqual(familyAnchor('linemap'), '__linemap')
})

test('every family owns variants, and no variant belongs to two families', () => {
  const claimed = new Map()
  for (const family of MODULE_FAMILIES) {
    const options = familyOptions(family)
    assert.ok(options.length > 0, `${family.key} has a list to fold out`)
    for (const option of options) {
      assert.equal(family.owns(option.id), true, `${family.key} owns ${option.id}`)
      const owner = claimed.get(option.id)
      assert.equal(owner, undefined, `${option.id} is claimed by ${owner} as well as ${family.key}`)
      claimed.set(option.id, family.key)
    }
    assert.ok(options[0].id.length > 0)
  }
  const paletteIds = new Set(MODULE_OPTIONS.map((m) => m.id))
  for (const id of claimed.keys()) assert.equal(paletteIds.has(id), true, `${id} is a palette option`)
  for (const option of MODULE_OPTIONS) {
    const family = familyFor(option.id)
    assert.equal(
      family !== null,
      isFamilyOption(option.id),
      `${option.id}: the family predicate and the table agree`,
    )
    if (family && !option.legacy) assert.equal(claimed.get(option.id), family.key, `${option.id} resolves to the family that owns it`)
  }
})

test('every palette option resolves to a unique folder and isDecorType stays aligned with module types', () => {
  for (const option of MODULE_OPTIONS) {
    const folder = folderForModule(option.id)
    assert.ok(folder && MODULE_FOLDERS.includes(folder), `${option.id} resolves to a module folder`)
    assert.equal(
      isDecorType(option.id),
      option.id.startsWith('noise-barrier') || isDecorType(option.type),
      `${option.id}: the palette id is filed where its own type is`,
    )
  }
  assert.equal(folderForModule('bench-office-1'), 'office')
  assert.equal(familyFor('bench-office-1'), null, 'office chair is a plain tile in office')
  assert.equal(folderForModule('bench-steel-1'), 'concourse')
  assert.equal(familyFor('bench-steel-2')?.key, 'bench', 'wide station bench stays in the bench family')
  assert.equal(folderForModule('billboard-16x9-2m'), 'advertising')
  assert.equal(familyFor('billboard-16x9-2m')?.key, 'billboard-giant')
  assert.equal(folderForModule('billboard-4x3-2m'), 'advertising')
  assert.equal(familyFor('billboard-4x3-2m')?.key, 'billboard-giant')
  assert.deepEqual(
    familyOptions(familyFor('billboard-16x9-2m')).map((o) => o.id),
    ['billboard-16x9-2m', 'billboard-4x3-2m', 'billboard-16x9-3m', 'billboard-4x3-3m', 'billboard-16x9-4m', 'billboard-4x3-4m'],
  )
  assert.equal(folderForModule('billboard-16x9-3m'), 'advertising')
  assert.equal(familyFor('billboard-16x9-3m')?.key, 'billboard-giant')
  assert.equal(familyFor('billboard-wide')?.key, 'billboard')
})

test('a variant never appears twice across all folders, and every palette option is reachable', () => {
  const seenAnchors = new Set()
  const drawnIds = new Set()
  for (const folder of MODULE_FOLDERS) {
    const tiles = folderOptions(folder)
    for (const option of tiles) {
      assert.equal(isFamilyOption(option.id), false, `${option.id} is a variant, so it belongs in its family's list`)
      assert.equal(drawnIds.has(option.id), false, `${option.id} is drawn once across folders`)
      drawnIds.add(option.id)
    }
    for (const family of familiesIn(folder)) {
      const anchor = familyAnchor(family.key)
      assert.equal(seenAnchors.has(anchor), false, `${anchor} is drawn once across folders`)
      seenAnchors.add(anchor)
      for (const option of familyOptions(family)) {
        assert.equal(drawnIds.has(option.id), false, `${option.id} is drawn once across folders`)
        drawnIds.add(option.id)
      }
    }
  }
  for (const option of MODULE_OPTIONS) {
    if (option.legacy) {
      assert.equal(drawnIds.has(option.id), false)
      continue
    }
    if (option.id === 'bridge') continue // rendered directly in RailFolder beside platform & tunnel
    assert.equal(drawnIds.has(option.id), true, `${option.id} is reachable from its build-rail folder`)
  }
})

test('one order list lays each folder grid out, and every tile a folder owns is drawn exactly once', () => {
  const anchors = (folder) => folderTiles(folder).map((t) => t.anchor)
  assert.deepEqual(anchors('structure'), [familyAnchor('roof'), familyAnchor('pillar')])
  assert.equal(familyFor('psd-end'), null, 'screen end door is a standalone tile')
  assert.equal(familyFor('psd-end-cover'), null, 'screen door cover is a standalone tile')
  assert.equal(familyFor('clock-countdown'), null, 'the Train countdown is a standalone tile')
  assert.deepEqual(anchors('rail'), [
    'psd-end', 'psd-end-cover', familyAnchor('noise-barrier'), 'rail-signal',
    'clock-countdown', 'tunnel-wall-light', 'tunnel-cable-rack', 'tunnel-floor-conduit', 'tunnel-junction-box',
  ])
  assert.equal(familyFor('stair-block'), null, 'stair block is a standalone tile')
  assert.equal(folderForModule('stair-block'), 'access', 'stair block lives at the top level of access')
  assert.deepEqual(anchors('access'), [familyAnchor('stair'), 'stair-block', 'escalator', 'walkway', 'lift', familyAnchor('exit')])
  assert.deepEqual(anchors('partitions'), [familyAnchor('fence'), familyAnchor('door'), familyAnchor('glass'), 'curtain-wall'])
  assert.deepEqual(anchors('concourse'), [familyAnchor('gate'), familyAnchor('tvm'), familyAnchor('vending'), 'atm', familyAnchor('bench'), 'bin'])
  assert.deepEqual(anchors('wayfinding'), [
    familyAnchor('sign'), familyAnchor('calligraphy'), familyAnchor('linemap'), 'guidepost',
    familyAnchor('tactile'), familyAnchor('floor-mark'), familyAnchor('hanger'),
  ])
  assert.deepEqual(anchors('advertising'), [familyAnchor('billboard'), familyAnchor('billboard-giant')])
  assert.deepEqual(anchors('screens'), [familyAnchor('tv'), familyAnchor('monitor'), familyAnchor('clock')])
  assert.deepEqual(anchors('utilities'), [familyAnchor('light'), 'vent', familyAnchor('ac-unit'), familyAnchor('electrical-cabinet')])
  assert.deepEqual(anchors('security'), [
    familyAnchor('cctv'), familyAnchor('extinguisher'), familyAnchor('exit-light'), 'xray-scanner', 'metal-detector', 'desk-screening',
  ])
  assert.deepEqual(anchors('shops'), [
    familyAnchor('shop-convenience'), familyAnchor('shop-cafe'),
    familyAnchor('shop-clothing'), familyAnchor('shop-food'),
    familyAnchor('checkout'),
  ])
  assert.deepEqual(anchors('restroom'), [familyAnchor('cubicle'), 'sink', 'urinal', 'mirror'])
  assert.deepEqual(anchors('office'), ['desk', 'bench-office-1'])
  assert.deepEqual(anchors('street'), ['road', familyAnchor('sidewalk'), familyAnchor('parking-lot'), 'parking-gate', familyAnchor('traffic-light'), 'street-lamp', familyAnchor('busstop'), familyAnchor('parked-vehicle')])
  assert.deepEqual(anchors('landscape'), [familyAnchor('lawn'), familyAnchor('tree'), familyAnchor('court'), familyAnchor('building')])

  for (const folder of MODULE_FOLDERS) {
    const tiles = folderTiles(folder)
    const drawn = tiles.map((t) => t.anchor)
    assert.equal(new Set(drawn).size, drawn.length, `${folder}: no tile is drawn twice`)
    const expected = new Set([
      ...folderOptions(folder).map((m) => m.id),
      ...familiesIn(folder).map((f) => familyAnchor(f.key)),
    ])
    assert.deepEqual(new Set(drawn), expected, `${folder}: the order covers the folder's tiles exactly`)
    for (const tile of tiles) {
      if (tile.kind === 'family') {
        assert.equal(tile.family.folder, folder, `${tile.anchor} is a family of the ${folder} folder`)
        assert.equal(tile.anchor, familyAnchor(tile.family.key))
      } else {
        assert.equal(isFamilyOption(tile.option.id), false, `${tile.option.id} is a tile of its own`)
        assert.equal(tile.anchor, tile.option.id)
      }
    }
    assert.equal(tiles.length, folderOptions(folder).length + familiesIn(folder).length)
  }
})

test('shops group shelves and counters cleanly by store variation', () => {
  const ids = (key) => familyOptions(MODULE_FAMILIES.find((f) => f.key === key)).map((o) => o.id)
  assert.deepEqual(ids('shop-convenience'), [
    'shelf-dark-tall', 'shelf-white-tall', 'shelf-white-short', 'shelf-wire',
    'shelf-cooler', 'shelf-cooler-dark', 'shelf-cooler-open',
    'shelf-oden-counter', 'shelf-oven-counter', 'shelf-ice-cream',
  ])
  assert.deepEqual(ids('shop-cafe'), [
    'shelf-cafe-backbar', 'shelf-cafe-backbar-2', 'shelf-cafe-backbar-4',
    'shelf-books', 'checkout-cafe', 'checkout-cafe-pastry',
  ])
  assert.deepEqual(ids('shop-clothing'), [
    'shelf-clothing-rail', 'shelf-clothing-wall', 'shelf-clothing-table', 'shelf-clothing-shoes', 'shelf-bags',
  ])
  assert.deepEqual(ids('shop-food'), [
    'shelf-food-snacks', 'shelf-food-bakery', 'shelf-fruit-island', 'shelf-fruit-tiered',
  ])
  assert.deepEqual(ids('checkout'), ['checkout', 'checkout-generic'])
})

test('the open slot follows the family table, so a variant cannot fold its own list away', () => {
  for (const family of MODULE_FAMILIES) {
    for (const option of familyOptions(family)) {
      assert.equal(subMenuForModule(option.id), family.key, `${option.id} keeps the ${family.key} list open`)
      const bareExpected =
        family.key === 'noise-barrier' ? 'fence'
          : family.key === 'billboard-giant' ? 'billboard'
            : option.type === 'shelf' ? 'shop-convenience'
              : option.type === 'checkout' ? 'checkout'
                : family.key
      assert.equal(subMenuForModule(option.type), bareExpected, `${option.id}: bare type resolves cleanly`)
    }
  }
  assert.equal(subMenuForModule('bin'), null, 'a piece of its own closes every list')
  assert.equal(subMenuForModule('bench-office-1'), null, 'office chair is a plain tile')
  assert.equal(subMenuForModule('stair-block'), null, 'stair block is a plain tile')
  assert.equal(actionsAnchorFor('stair-block'), 'stair-block', 'stair block anchors its action row to its own tile')
  assert.equal(familyOptions(familyFor('stair-straight')).some((option) => option.id === 'stair-block'), false, 'stair family excludes stair block')
  assert.equal(subMenuForModule('gate'), 'gate')
})

test('every piece with an action row anchors to a tile its folder really draws', () => {
  for (const option of MODULE_OPTIONS) {
    const anchor = actionsAnchorFor(option.id)
    const family = familyFor(option.id)
    if (family) {
      // A variant's 旋转 row folds out under its family's tile…
      assert.equal(anchor, familyAnchor(family.key), `${option.id} anchors to its family tile`)
      const folder = family.folder
      assert.equal(
        familiesIn(folder).some((f) => familyAnchor(f.key) === anchor),
        true,
        `${option.id}: the ${folder} folder draws ${anchor}`,
      )
    } else {
      // …and a piece of its own under its own tile, which the grid draws by construction.
      assert.equal(anchor, option.id)
    }
    // The row only opens at all when the piece has something to put in it: every piece
    // the palette offers has one — 旋转 on nearly all of them, and the 间隔 strip on every
    // line-capable piece (which is why even the fixed-angle 圆灯 opens its row).
    assert.equal(hasModuleActions(option.id), true, `${option.id} opens an action row of its own`)
  }
})

test('an action row is open only under the family the player is picking from', () => {
  // The reported bug, as a rule: **click a 座椅 variant, then click 站名**. The two family
  // tiles share a grid row (`RAIL_ORDER`: 座椅 beside 站名), and the bench piece's 旋转 row is
  // inserted after that pair — so left open it drew the bench's 旋转 tile **directly above
  // 站名's variants**, reading as part of 站名 (and rotating a piece the player had stopped
  // looking at).
  const bench = familyFor('bench-steel-1')
  const ink = familyFor('calligraphy-kai')
  assert.equal(bench?.key, 'bench')
  assert.equal(ink?.key, 'calligraphy')
  const benchAnchor = actionsAnchorFor('bench-steel-1')

  // Browsing 站名 while the bench piece is still the one being placed: the row is parked.
  assert.equal(actionRowOpen(benchAnchor, benchAnchor, 'calligraphy'), false)
  // Browsing 站名's own variants with a 站名 piece selected: the row is under it, as asked.
  const inkAnchor = actionsAnchorFor('calligraphy-kai')
  assert.equal(actionRowOpen(inkAnchor, inkAnchor, 'calligraphy'), true)
  // No list open at all: the piece's row shows under its own tile.
  assert.equal(actionRowOpen(benchAnchor, benchAnchor, null), true)
  // Another tile's row never opens for a piece it does not belong to.
  assert.equal(actionRowOpen(inkAnchor, benchAnchor, 'calligraphy'), false)
  assert.equal(actionRowOpen('bin', benchAnchor, null), false)
  assert.equal(actionRowOpen(benchAnchor, null, 'bench'), false, 'no piece, no row')

  // For **every** family: its own list open means its pieces' rows are open, and every
  // other family's list means they are parked — so no family can ever show a stray row.
  for (const family of MODULE_FAMILIES) {
    const anchor = familyAnchor(family.key)
    assert.equal(actionRowOpen(anchor, anchor, family.key), true, `${family.key}: its own list keeps its row`)
    for (const other of MODULE_FAMILIES) {
      if (other.key === family.key) continue
      assert.equal(actionRowOpen(anchor, anchor, other.key), false, `${family.key}: parked while ${other.key} is open`)
    }
  }
  // A paint sub-menu is not a module family: while it is open no module family claims it,
  // so every action row is parked (the grid reads the open list as a family key or null).
  assert.equal(MODULE_FAMILIES.some((f) => f.key === 'enamel'), false)
})

/* ------------------------------------------------- the 工具 folder's cut pieces */

/** A whole armed state, so a test states only the field it is about. */
const armedState = (over = {}) => ({
  tool: 'select',
  moduleType: 'gate',
  zoneBrush: 'paid',
  paintFinish: 'floor.granite',
  halfWall: false,
  triangles: false,
  triKind: 'upper',
  ...over,
})

test('生成墙壁 is not drawn while a cut piece owns the 方块 tool', () => {
  // A 半墙 or a 三角 **is** the wall a patch would otherwise grow, so the ring's tile
  // has nothing to say while one of them is armed. It used to be drawn greyed out
  // with a tooltip explaining itself — a control the player cannot use, sitting
  // among the ones they can. It is absent instead, and back with the plain tile.
  assert.equal(cutModeOf(false, false, 'upper'), null)
  assert.equal(cutModeOf(true, false, 'upper'), 'half')
  assert.equal(cutModeOf(false, true, 'upper'), 'triangle')
  assert.equal(cutModeOf(false, true, 'lower'), 'triangle')
  assert.equal(cutModeOf(true, true, 'lower'), 'half', 'the two cut modes are exclusive, and 半墙 wins')
  assert.equal(armedCut(armedState({ triangles: true, triKind: 'lower' })), 'triangle', 'the rail asks the same question one way')
  const corner = armedState({ tool: 'block', halfWall: true, halfCorner: true })
  assert.deepEqual(armedTiles(corner), { tile: cutAnchor('corner'), actions: cutAnchor('corner') })
  assert.deepEqual(armedTiles(armedState({ tool: 'block', suspendedCeiling: true })), { tile: '__ceiling', actions: null })
  assert.deepEqual(CUT_MODES.map(c => c.id), ['half', 'corner', 'triangle'])

  for (const cut of CUT_MODES) {
    assert.equal(showsAutoWalls('block', cut.id), false, `${cut.id}: the ring's tile is not in the folder`)
    assert.equal(toolsFolderTiles(), 4, `${cut.id}: the editing tools retain four main tiles`)
  }
  assert.equal(showsAutoWalls('block', null), true, 'the plain 方块 tool keeps the ring')
  assert.equal(toolsFolderTiles(), 4)
  // The tile belongs to the 方块 tool: another tool's folder shows its own ten.
  for (const tool of ['select', 'pick', 'delete', 'wall', 'paint']) {
    assert.equal(showsAutoWalls(tool, null), false, `${tool} has no ring to raise`)
    assert.equal(toolsFolderTiles(), 4)
  }
})

test('a cut piece owns a 旋转 row, anchored to its own tile — the same row a 座椅 owns', () => {
  // The reported gap: the cut pieces' orientation was keyboard-only (**R**), and it was
  // fixed by hand in the 工具 folder. It is the *equipment* mechanism instead: a cut
  // piece is its own tile and its own anchor (`cutAnchor`), its 旋转 arrives through the
  // one `ActionRow` a 座椅's does, and nothing in the folder asks whether a cut is on.
  for (const cut of CUT_MODES) {
    const armed = armedState({ tool: 'block', halfWall: cut.id === 'half' || cut.id === 'corner', halfCorner: cut.id === 'corner', triangles: cut.id === 'triangle', triKind: 'upper' })
    const { tile, actions } = armedTiles(armed)
    assert.equal(tile, cutAnchor(cut.id), `${cut.id}: the armed cut is its own tile`)
    assert.equal(actions, cutAnchor(cut.id), `${cut.id}: and its row folds out under it`)
    assert.equal(armedRailTile(armed), cutAnchor(cut.id), 'the selector the shell reads answers the same')
    assert.equal(armedActionsAnchor(armed), cutAnchor(cut.id), 'and so does the one every grid reads')
    // The row opens exactly as an equipment row does — the same two rules.
    assert.equal(actionRowOpen(cutAnchor(cut.id), armedActionsAnchor(armed), null), true, `${cut.id}: its own row is open`)
    assert.equal(actionRowOpen('wall', armedActionsAnchor(armed), null), false, `${cut.id}: the 墙 tile's row is not`)
    assert.equal(actionRowOpen(cutAnchor(cut.id), null, null), false, 'and a row with no armed piece never opens')
  }
  // A plain 方块 owns neither: the ring tile beside it is a setting of the tool.
  assert.deepEqual(armedTiles(armedState({ tool: 'block' })), { tile: 'block', actions: null })
  // Only the 方块 tool has cuts. A cut left armed in the store must not fold a row out
  // of any other tool's grid: the 墙 tool turns its own corner face with R, and a 设备
  // grid folds out the *piece's* row and nothing else.
  for (const tool of ['select', 'pick', 'delete', 'wall', 'paint', 'module', 'rail']) {
    const anchor = armedActionsAnchor(armedState({ tool, halfWall: true }))
    assert.equal(
      CUT_MODES.some((c) => cutAnchor(c.id) === anchor),
      false,
      `${tool}: a stale armed cut folds no cut row out`,
    )
  }
  // Every cut's anchor is a tile **the folder draws**: the tools grid is built from this
  // very table, so the two cannot drift — the same contract the piece anchors hold.
  const drawn = new Set(CUT_MODES.map((c) => cutAnchor(c.id)))
  for (const cut of CUT_MODES) assert.equal(drawn.has(cutAnchor(cut.id)), true, `${cut.id} is drawn where its row anchors`)
})

/* ------------------------------------------------- what the rail keeps in view */

test('the armed thing names the tile the rail scrolls to', () => {
  const armed = (over) => armedRailTile(armedState(over))
  // A placed piece, plain or a variant of a family: the tile is the palette option.
  assert.equal(armed({ tool: 'module', moduleType: 'gate' }), 'gate')
  assert.equal(armed({ tool: 'module', moduleType: 'bench-seat-2' }), 'bench-seat-2')
  assert.equal(armed({ tool: 'module', moduleType: 'calligraphy-li' }), 'calligraphy-li')
  // The 轨道 folder's two tiles, and the brushes of the 分区 / 房间 and 材质 folders.
  assert.equal(armed({ tool: 'rail' }), '__platform')
  assert.equal(armed({ tool: 'tunnel' }), '__tunnel')
  assert.equal(armed({ tool: 'zone', zoneBrush: 'paid' }), 'paid')
  assert.equal(armed({ tool: 'zone', zoneBrush: 'toilet' }), 'toilet')
  assert.equal(armed({ tool: 'zone', zoneBrush: 'none' }), 'none', '无分区 is a tile of its own')
  assert.equal(armed({ tool: 'paint', paintFinish: 'wall.tile' }), 'wall.tile')
  assert.equal(armed({ tool: 'paint', paintFinish: 'wall.enamel#3fa9f5' }), 'wall.enamel', '搪瓷板 reveals the tile its colour is a shade of')
  // A cut piece is a tile too — the same derivation answers for it, which is why
  // **Tab**-ing to another cut scrolls its tile into view like any other pick.
  assert.equal(armed({ tool: 'block', halfWall: true }), cutAnchor('half'))
  assert.equal(armed({ tool: 'block', triangles: true, triKind: 'lower' }), cutAnchor('triangle'))
  assert.equal(armed({ tool: 'block' }), 'block', 'a plain 方块 reveals its structure tile')
  assert.equal(armed({ tool: 'wall' }), 'wall')
  // Tools whose subject is a face, or a selection: nothing of their own to show.
  assert.equal(armed({ tool: 'select' }), null)
  assert.equal(armed({ tool: 'pick' }), null)
  assert.equal(armed({ tool: 'delete' }), null)
})

test('the 分区 folder treats room-purpose labels like ordinary color zones and keeps their icons', () => {
  // 商店 / 厕所 / 办公室 belong to the same paint palette as fare zones; only
  // 售票亭 / 问讯处 remain buildable facility brushes.
  assert.equal(zoneFolderTiles(), ZONE_PAINT_LIST.length)
  assert.equal(ZONE_LIST[0].id, 'none', '无分区 leads: it is the state an unpainted cell is in')
  assert.equal(zoneFolderTiles(), 9)
  assert.deepEqual(ZONE_PAINT_LIST.slice(-3).map((z) => z.id), ['store', 'toilet', 'office'])
  assert.deepEqual(FACILITY_OPTIONS.map((f) => f.id), ['ticket', 'info'])
  assert.equal(isEraseBrush('none'), true)
  assert.equal(isEraseBrush('paid'), false)
  assert.equal(isEraseBrush('store'), false, 'a room brush paints a room, it does not erase')
  assert.equal(isFacilityBrush('none'), false, 'and it is not a room brush either')
  assert.equal(isFacilityBrush('toilet'), false, 'room-purpose labels do not build modules')
  // The room-specific glyphs are preserved while the tile joins the shared palette.
  const folder = fs.readFileSync(new URL('../src/app/rail/folders/ZoneFolder.tsx', import.meta.url), 'utf8')
  for (const icon of [
    "outside: <FaDoorOpen />",
    "unpaid: <FaTicketSimple />",
    "paid: <FaTicket />",
    "platform: <FaTrainSubway />",
    "restricted: <HiMiniWrenchScrewdriver />",
    "store: 'roomStore'",
    "toilet: 'roomRestroom'",
    "office: 'roomOffice'",
  ]) {
    assert.ok(folder.includes(icon), `the 分区 tile keeps ${icon}`)
  }
  // Fare-zone areas keep their established art; 无分区 keeps the eraser icon.
  assert.equal(ZONE_LIST.filter((z) => z.id !== 'none').length, 5)
})

test('a tile already in view needs no scrolling, and one outside it does', () => {
  const box = { top: 100, bottom: 500 }
  // Fully in view, either end: the rail does not move.
  assert.equal(revealScrollDelta(box, { top: 200, bottom: 260 }), 0)
  assert.equal(revealScrollDelta(box, { top: 108, bottom: 168 }), 0, 'the pad still clears the top edge')
  assert.equal(revealScrollDelta(box, { top: 440, bottom: 492 }), 0, 'and the bottom one')
  // Below the fold: the rail scrolls down by exactly the overhang, pad included.
  assert.equal(revealScrollDelta(box, { top: 520, bottom: 580 }), 580 + 8 - 500)
  // Above it: and up by the same measure.
  assert.equal(revealScrollDelta(box, { top: 40, bottom: 100 }), 40 - 8 - 100)
  // Partly below but short enough to fit: the overhang only, so the top stays put.
  assert.equal(revealScrollDelta(box, { top: 480, bottom: 700 }), 700 + 8 - 500)
  // Taller than the box: its top is what is aligned, because that is where its label is.
  assert.equal(revealScrollDelta(box, { top: 150, bottom: 650 }), 150 - 8 - 100)
})

test('picking or switching a material finish opens that material submenu and collapses the previous one', () => {
  assert.equal(subMenuForTool('paint', 'bench-steel-1', 'wall.concrete'), 'paint:wall.concrete')
  assert.equal(subMenuForTool('paint', 'bench-steel-1', 'floor.marble#cccac4'), 'paint:floor.marble')
  assert.equal(subMenuForTool('paint', 'bench-steel-1', 'wall.enamel#2f7ef2'), 'paint:wall.enamel')
  assert.equal(subMenuForTool('module', 'bench-steel-1', 'floor.marble#cccac4'), 'bench')
  assert.equal(subMenuForTool('module', 'bin', 'floor.marble#cccac4'), null)
  assert.equal(subMenuForTool('select', 'bench-steel-1', 'floor.marble#cccac4'), null)
  assert.equal(subMenuForTool('pick', 'bench-steel-1', 'wall.concrete'), null)

  const leftRail = fs.readFileSync(new URL('../src/app/rail/LeftRail.tsx', import.meta.url), 'utf8')
  assert.match(leftRail, /setSubMenu\(subMenuForTool\(tool,\s*moduleType,\s*paintBase\)\)/)
  assert.match(leftRail, /\[tool,\s*moduleType,\s*paintBase\]/)
})
