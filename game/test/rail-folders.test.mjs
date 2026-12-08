// The two folder ladders (`app/rail/helpers.ts`): **Shift+1** opens the build rail's
// first folder, the 工具 folder, and 2 through 0 follow the folders below it — while the
// 信息栏's stack answers to **Alt+1 through Alt+4** (信息, 视图, 出入口, 线路).
//
// One column, one table, one modifier: `RAIL_FOLDERS` is the rail's stack and
// `folderForShiftKey` reads it; `INSPECTOR_FOLDERS` is the inspector's and
// `folderForAltKey` reads that. Both halves are pinned here — the columns stack their
// folders in table order and print each key on the header, and the app's one keydown
// listener turns a modified number into the folder it names, wherever that folder lives.
//
// **视图's own body is pinned here too**, because it is the one folder whose *shape* is a
// decision rather than data: its nine tiles in reading order — the three modes, the three
// surfaces taken away, the two overlays — with 剖切's folded-out row at the foot of the row
// 剖切 sits in, the header's count matching the tiles, and the folder opening with the app.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { getLanguage, msg, setLanguage, tForLanguage, translate } from '../src/sim/i18n.ts'
import { folderTiles, familyFor, familyOptions } from '../src/app/store/catalog.ts'

test('隔音屏 lives in the rail folder with three variants and a sound-barrier parent preview', () => {
  const tile = folderTiles('rail').find((t) => t.anchor === '__noise-barrier')
  assert.ok(tile)
  assert.equal(tile.anchor, '__noise-barrier')
  assert.equal(tile.family.label, '隔音屏')
  const options = familyOptions(familyFor('noise-barrier'))
  assert.deepEqual(options.map(option => option.id), ['noise-barrier', 'noise-barrier-half', 'noise-barrier-railing'])
  assert.equal(options[0].id, 'noise-barrier', 'the parent tile uses the full sound barrier thumbnail')
})
import { INSPECTOR_FOLDERS, RAIL_FOLDERS, RAIL_FOLDER_LABEL_KEYS, RAIL_SECTIONS, RAIL_SECTION_LABEL_KEYS, RAIL_SHIFT_LADDER, folderForAltKey, folderForShiftKey, lineTileLabel, shiftKeyFromEvent } from '../src/app/rail/helpers.ts'

test('the rail groups single-concept folders under non-clickable section headers', () => {
  assert.deepEqual(
    RAIL_SECTIONS.map((s) => s.key),
    ['build', 'station', 'interiors', 'exterior', 'finishing'],
  )
  assert.deepEqual(
    RAIL_FOLDERS.map((f) => f.key),
    [
      'tools', 'structure', 'rail', 'access', 'partitions',
      'concourse', 'wayfinding', 'advertising', 'screens', 'utilities', 'security',
      'shops', 'restroom', 'office',
      'street', 'landscape',
      'surfaces', 'zones',
    ],
  )
  assert.deepEqual(
    RAIL_FOLDERS.map((f) => f.shift),
    RAIL_SHIFT_LADDER.slice(0, RAIL_FOLDERS.length),
    'every rail folder follows the 1234567890-=QWERTYUIOP[] ladder in stack order',
  )
  assert.deepEqual(RAIL_FOLDERS[0], { key: 'tools', section: 'build', title: '工具', shift: '1' })
  assert.deepEqual(RAIL_FOLDERS[1], { key: 'structure', section: 'build', title: '结构', shift: '2' })
  assert.deepEqual(RAIL_FOLDERS[2], { key: 'rail', section: 'build', title: '轨行区', shift: '3' })
  assert.equal(RAIL_FOLDERS.at(-1).key, 'zones', '分区 ends the column')
  for (const folder of RAIL_FOLDERS) {
    assert.ok(RAIL_SECTIONS.some((s) => s.key === folder.section), `${folder.key} belongs to a declared rail section`)
  }
  assert.deepEqual(
    RAIL_SECTIONS.map((s) => s.title),
    ['基础', '设施', '房间', '站外', '笔刷'],
  )
  assert.deepEqual(
    RAIL_SECTIONS.map((s) => tForLanguage('en', RAIL_SECTION_LABEL_KEYS[s.key])),
    ['Core', 'Facilities', 'Rooms', 'Exterior', 'Brushes'],
  )
  assert.deepEqual(
    RAIL_FOLDERS.map((f) => f.title),
    [
      '工具', '结构', '轨行区', '通道', '隔断',
      '客运', '导向', '广告', '显示屏', '机电', '安全',
      '商铺', '卫生间', '办公',
      '街道', '景观',
      '材质', '分区',
    ],
  )
  assert.deepEqual(
    RAIL_FOLDERS.map((f) => tForLanguage('en', RAIL_FOLDER_LABEL_KEYS[f.key])),
    [
      'Tools', 'Structure', 'Rail', 'Access', 'Enclosures',
      'Service', 'Wayfinding', 'Advertising', 'Displays', 'Utilities', 'Safety',
      'Shops', 'Restroom', 'Office',
      'Street', 'Landscape',
      'Surface', 'Zones',
    ],
  )
  // Keeping dedicated rail_* keys avoids clobbering room/zone/item labels.
  const initialLang = getLanguage()
  try {
    setLanguage('en')
    assert.equal(translate(msg('outside')), 'Outside')
    assert.equal(translate(msg('track')), 'Track')
    assert.equal(translate(msg('restroom')), 'Restroom')
    assert.equal(translate(msg('office')), 'Office')
  } finally {
    setLanguage(initialLang)
  }
})

test('every section fits within the blueprint diagonal folder-tab positions', () => {
  const css = read('../src/styles.css')
  const positions = [...css.matchAll(/\.folder:nth-of-type\((\d+)\)\s*\{\s*--tab-x:\s*(\d+)px;/g)]
    .map((match) => [Number(match[1]), Number(match[2])])
  assert.deepEqual(positions, Array.from({ length: 10 }, (_, i) => [i + 1, 8 + i * 10]))
  const maxPerSection = Math.max(...RAIL_SECTIONS.map((s) => RAIL_FOLDERS.filter((f) => f.section === s.key).length))
  assert.ok(maxPerSection <= positions.length, 'each section fits inside the defined folder tab diagonal')
})

test('the 信息栏 is Alt+1 through Alt+4 over its own four folders, in stack order', () => {
  assert.deepEqual(
    INSPECTOR_FOLDERS.map((f) => f.alt),
    ['1', '2', '3', '4'],
  )
  assert.deepEqual(
    INSPECTOR_FOLDERS.map((f) => f.key),
    ['info', 'view', 'exits', 'lines'],
    '信息 / 视图 / 出入口 / 线路, top to bottom',
  )
  assert.deepEqual(INSPECTOR_FOLDERS[1], { key: 'view', title: '视图', alt: '2' }, '视图 is the second row, on Alt+2')
  // Alt+5 is the next slot on the ladder — no folder stands there yet.
  assert.equal(folderForAltKey('5'), null)
})

test('a folder stands on one key and a key on one folder, within its own column', () => {
  // A rail folder and an inspector folder may share a **number**: they carry different
  // modifiers (Shift vs Alt), which is the whole point of the split.
  const railShifts = RAIL_FOLDERS.map((f) => f.shift).filter(Boolean)
  const inspectorAlts = INSPECTOR_FOLDERS.map((f) => f.alt)
  assert.equal(new Set(railShifts).size, railShifts.length, 'two rail folders on one Shift+number would fight over it')
  assert.equal(new Set(inspectorAlts).size, inspectorAlts.length, 'and two inspector folders on one Alt+number')
  assert.ok(railShifts.some((s) => inspectorAlts.includes(s)), 'the two columns share numbers 1 through 4')
  for (const rows of [RAIL_FOLDERS, INSPECTOR_FOLDERS]) {
    const keys = rows.map((f) => f.key)
    assert.equal(new Set(keys).size, keys.length, 'a folder listed twice would fold two headers at once')
  }
  assert.equal(RAIL_FOLDERS.some((f) => f.key === 'view'), false, '视图 is no longer a rail folder')
})

test('a modified key resolves to its own column and nothing else does', () => {
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit1', key: '!' })), 'tools')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit2', key: '@' })), 'structure')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit3', key: '#' })), 'rail')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit4', key: '$' })), 'access')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit5', key: '%' })), 'partitions')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit6', key: '^' })), 'concourse')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit7', key: '&' })), 'wayfinding')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit8', key: '*' })), 'advertising')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit9', key: '(' })), 'screens')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Digit0', key: ')' })), 'utilities')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Minus', key: '_' })), 'security')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'Equal', key: '+' })), 'shops')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'KeyQ', key: 'Q' })), 'restroom')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'KeyW', key: 'W' })), 'office')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'KeyE', key: 'E' })), 'street')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'KeyR', key: 'R' })), 'landscape')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'KeyT', key: 'T' })), 'surfaces')
  assert.equal(folderForShiftKey(shiftKeyFromEvent({ code: 'KeyY', key: 'Y' })), 'zones')
  assert.equal(shiftKeyFromEvent({ code: 'BracketLeft', key: '{' }), '[')
  assert.equal(shiftKeyFromEvent({ code: 'BracketRight', key: '}' }), ']')
  assert.equal(folderForShiftKey('u'), null, 'unused tail keys in the ladder return null')

  assert.equal(folderForAltKey('1'), 'info', 'Alt+1 is the 信息栏’s first row')
  assert.equal(folderForAltKey('2'), 'view')
  assert.equal(folderForAltKey('3'), 'exits')
  assert.equal(folderForAltKey('4'), 'lines')
  // Neither lookup answers for the other column: the modifier is what tells them apart.
  assert.equal(folderForAltKey('5'), null, 'Alt+5 names no 信息栏 folder')
  assert.equal(folderForAltKey('9'), null)
  assert.equal(folderForAltKey('0'), null, 'a number the ladder does not use hands the key back')
  assert.equal(folderForAltKey('alt'), null, 'the modifier alone is not a folder')
  assert.equal(folderForShiftKey(''), null)
  assert.equal(folderForAltKey(''), null)
})

/* ------------------------------------------------------------- 视图's own shape */

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

/** 视图's tile grid, as the JSX in that one block reads — labels in render order. */
function viewTiles() {
  const src = read('../src/app/rail/folders/ViewFolder.tsx')
  const open = src.indexOf('<div className="blockGrid viewGrid">')
  assert.ok(open > 0, 'ViewFolder renders no blockGrid')
  const grid = src.slice(open, src.indexOf('</div>', open))
  return {
    grid,
    labels: [...grid.matchAll(/label=\{t\('([^']+)'\)\}/g)].map((m) => msg(m[1])),
  }
}

test('视图 draws twelve tiles, with explosion, statistics and demand on the last row', () => {
  const { labels } = viewTiles()
  // Three rows of the 3-wide grid: the modes that decide how the station is drawn, the
  // surfaces taken away under them, and the overlays that paint the station.
  assert.deepEqual(
    labels,
    ['显示其他层', '剖切', '隐藏界面', '隐藏天花板', '隐藏墙壁', '隐藏地面', '隐藏屋顶', '分区图', '热力图', '爆炸视图', '统计图', '客流'],
    'the 视图 folder’s tiles moved',
  )
  // The header's count is the tiles the folder can show — the one number that would
  // quietly disagree with the grid, so it is derived from it here rather than repeated.
  const inspector = read('../src/app/windows/inspector/Inspector.tsx')
  const count = inspector.match(/view:\s*\{\s*count:\s*(\d+)/)
  assert.ok(count, 'the inspector no longer counts 视图’s tiles')
  assert.equal(Number(count[1]), labels.length, '视图’s header count disagrees with the tiles it draws')
})

test('剖切’s folded-out row is at the foot of the row 剖切 sits in', () => {
  // A folded-out row spans the grid and can only be inserted **between** rows: placed
  // beside the tile it belongs to, it would break the row after two tiles and leave the
  // third cell of the 3-wide grid empty (`ViewFolder.tsx`'s note on `<CutControls>`).
  const { grid } = viewTiles()
  const cut = grid.indexOf('<CutControls')
  assert.ok(cut > 0, '剖切 folds nothing out')
  assert.ok(cut > grid.indexOf("label={t('hide_ui')}"), 'the cut row is inside the first row rather than after it')
  assert.ok(cut < grid.indexOf("label={t('hide_ceilings')}"), 'the cut row broke the row after it')
  // The row itself is the cut's own two controls, 旋转 wearing the angle it turns to.
  const src = read('../src/app/rail/folders/ViewFolder.tsx')
  assert.ok(src.includes("label={t('hide_section_plane')}"), '隐藏剖切面 left the cut row')
  assert.ok(/RotateTile[^>]*label=\{t\('rotate_value', next\)\}/.test(src), 'the cut row lost its 旋转 tile')
})

test('half-height and no-screen catenary platforms expose a canopy/gantry tile beside rotation', () => {
  const src = read('../src/app/rail/folders/RailFolder.tsx')
  assert.match(src, /railLine\?\.power === 'catenary' && \(railLine\.psd === 'half' \|\| railLine\.psd === 'none'\)/, 'the alternate wire tile is limited to catenary lines with half-height or absent doors')
  assert.match(src, /<RotateTile[\s\S]*?<Block[\s\S]*catenary_style_value/, 'the wire-style tile shares the rotation row')
  assert.match(src, /updateRail\(track\.id, \{ catenaryStyle: next \}\)/, 'a selected track gets a document edit')
  assert.match(src, /setRailCatenaryStyle\(next\)/, 'the tile changes the placement default when no track is selected')
})

test('platform and floor-guide line tiles follow each line’s actual name instead of its internal id', () => {
  assert.equal(lineTileLabel({ id: '1', name: '1号线' }), '1号线')
  assert.equal(lineTileLabel({ id: '2', name: '10号线' }), '10号线')
  assert.equal(lineTileLabel({ id: '4', name: ' 广佛线 ' }), '广佛线')
  assert.equal(lineTileLabel({ id: '3', name: '   ' }), '3', 'blank line names fall back to the line id')
  assert.equal(lineTileLabel({ id: '3' }), '3')

  const railFolder = read('../src/app/rail/folders/RailFolder.tsx')
  const lineItem = read('../src/app/rail/items/LineItem.tsx')
  const actionRow = read('../src/app/rail/actions/ActionRow.tsx')
  assert.match(railFolder, /<LineItem[\s\S]*?lineId=\{l\.id\}[\s\S]*?name=\{l\.name\}/, 'RailFolder passes each line’s authored name to LineItem')
  assert.match(lineItem, /label=\{lineTileLabel\(\{ id: lineId, name \}\)\}[\s\S]*?rawLabel/, 'LineItem renders the authored line name verbatim')
  assert.match(actionRow, /label=\{lineTileLabel\(line\)\}\s+rawLabel/, 'floor-guide line tiles share the same authored line name helper')
})

test('视图 opens with the app, like every other row of the 信息栏', () => {
  const inspector = read('../src/app/windows/inspector/Inspector.tsx')
  const seed = inspector.match(/useState<Record<InspectorFolderKey, boolean>>\(\{([\s\S]*?)\}\)/)
  assert.ok(seed, 'the inspector no longer seeds its folders')
  const open = Object.fromEntries([...seed[1].matchAll(/(\w+):\s*(true|false)/g)].map((m) => [m[1], m[2] === 'true']))
  assert.deepEqual(Object.keys(open), ['info', 'view', 'exits', 'lines'], 'the seeded rows are not the column’s folders')
  assert.equal(open.view, true, '视图 starts folded again')
  assert.ok(
    Object.values(open).every(Boolean),
    'a row of the 信息栏 starts folded: every one of them is a read-out the player opened the panel for',
  )
})
