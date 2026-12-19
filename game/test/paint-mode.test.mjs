// The 材质 brush setting (GAME-SPEC §4.3): each material submenu offers 单块 / 整面,
// Tab cycles them, and `I` 取色 only borrows the active mode. Choosing a texture — a plain finish tile or
// the 搪瓷板 colour picker — must not reset the mode, so the setting a player left
// the folder in is still there after a detour through another folder on the left
// rail; and eyedropping a face hands the brush back in the mode it was entered
// with instead of dropping it to 单块.
//
// The rail's tiles only call these store commands, so this covers the click.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { useStore } from '../src/app/store.ts'
import { customFinishId, finishBaseId, finishDef, finishTint } from '../src/sim/finishes.ts'
import { customPaintColoursInStation } from '../src/app/rail/paintColours.ts'

const paintFolder = readFileSync(new URL('../src/app/rail/folders/PaintFolder.tsx', import.meta.url), 'utf8')
const colourTiles = readFileSync(new URL('../src/app/rail/shared/ColourTile.tsx', import.meta.url), 'utf8')
const paintCss = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const appShell = readFileSync(new URL('../src/app/windows/AppShell.tsx', import.meta.url), 'utf8')

const st = () => useStore.getState()

// Every case starts from a cold rail: 工具 选择, 材质 单块 on 花岗岩.
test.beforeEach(() => {
  useStore.setState({
    tool: 'select',
    paintMode: 'single',
    paintBaseMode: 'single',
    paintFinish: 'floor.granite',
    enamelColour: finishDef('wall.enamel').tint,
    ceramicColour: finishDef('wall.ceramic').tint,
    floorTileColour: finishDef('floor.tile').tint,
    plasterColour: finishDef('wall.plaster').tint,
    aluzincColour: finishDef('roof.aluzinc').tint,
    marbleColour: finishDef('floor.marble').tint,
    moduleType: 'gate',
  })
})

test('a finish tile keeps the 单块 / 整面 mode', () => {
  st().setPaintMode('surface')
  st().selectPaintFinish('floor.concrete')
  assert.equal(st().paintFinish, 'floor.concrete')
  assert.equal(st().tool, 'paint')
  assert.equal(st().paintMode, 'surface', 'choosing a texture reset the mode')

  st().setPaintMode('single')
  st().selectPaintFinish('wall.tile')
  assert.equal(st().paintMode, 'single')
})

test('the mode survives a detour through another folder on the rail', () => {
  // 材质: 整面 on 花岗岩 …
  st().setPaintMode('surface')
  st().selectPaintFinish('floor.granite')
  // … 设备: pick a 闸机, which flips the shared tool like the rail's tile does …
  st().setModuleType('gate')
  st().setTool('module')
  assert.equal(st().paintMode, 'surface', 'leaving the folder must not change the brush')
  // … back to 材质 for a different texture: the folder's last setting stands.
  st().selectPaintFinish('floor.tile')
  assert.equal(st().paintMode, 'surface')
  assert.equal(st().tool, 'paint')
})

test('a fresh 搪瓷板 colour keeps the mode and reaches the brush', () => {
  st().setPaintMode('surface')
  st().setEnamelColour(0xff8800)
  st().selectPaintFinish(customFinishId('wall.enamel', 0xff8800))
  assert.equal(st().paintMode, 'surface')
  assert.equal(finishBaseId(st().paintFinish), 'wall.enamel')
  assert.equal(finishTint(st().paintFinish), 0xff8800, 'the brush must carry the picked colour, not the previous one')
})

test('瓷砖 remembers its own colour independently and keeps the brush mode', () => {
  st().setPaintMode('surface')
  st().setEnamelColour(0x1188ee)
  st().setCeramicColour(0xdfb9c1)
  st().selectPaintFinish(customFinishId('wall.ceramic', st().ceramicColour))
  assert.equal(st().paintMode, 'surface')
  assert.equal(finishBaseId(st().paintFinish), 'wall.ceramic')
  assert.equal(finishTint(st().paintFinish), 0xdfb9c1)
  assert.equal(st().enamelColour, 0x1188ee)
})

test('地砖 remembers its own colour independently and keeps the brush mode', () => {
  st().setPaintMode('surface')
  st().setCeramicColour(0xdfb9c1)
  st().setFloorTileColour(0xc8d2dc)
  st().selectPaintFinish(customFinishId('floor.tile', st().floorTileColour))
  assert.equal(st().paintMode, 'surface')
  assert.equal(finishBaseId(st().paintFinish), 'floor.tile')
  assert.equal(finishTint(st().paintFinish), 0xc8d2dc)
  assert.equal(st().ceramicColour, 0xdfb9c1)
})

test('涂料 remembers its own colour and keeps the surface brush mode', () => {
  st().setPaintMode('surface')
  st().setEnamelColour(0x1188ee)
  st().setPlasterColour(0xff8800)
  st().selectPaintFinish(customFinishId('wall.plaster', st().plasterColour))
  assert.equal(st().paintMode, 'surface')
  assert.equal(finishBaseId(st().paintFinish), 'wall.plaster')
  assert.equal(finishTint(st().paintFinish), 0xff8800)
  assert.equal(st().enamelColour, 0x1188ee, 'paint and enamel keep independent colours')
})

test('铝锌屋顶 remembers its own colour independently and keeps the brush mode', () => {
  st().setPaintMode('surface')
  st().setEnamelColour(0x1188ee)
  st().setPlasterColour(0xdddddd)
  st().setAluzincColour(0x3a4a5b)
  st().selectPaintFinish(customFinishId('roof.aluzinc', st().aluzincColour))
  assert.equal(st().paintMode, 'surface')
  assert.equal(finishBaseId(st().paintFinish), 'roof.aluzinc')
  assert.equal(finishTint(st().paintFinish), 0x3a4a5b)
  assert.equal(st().enamelColour, 0x1188ee)
  assert.equal(st().plasterColour, 0xdddddd)
})

test('金属吊顶 remembers its own colour independently and keeps the brush mode', () => {
  st().setPaintMode('surface')
  st().setEnamelColour(0x1188ee)
  st().setAluzincColour(0x3a4a5b)
  st().setMetalCeilingColour(0x8899aa)
  st().selectPaintFinish(customFinishId('ceil.metal', st().metalCeilingColour))
  assert.equal(st().paintMode, 'surface')
  assert.equal(finishBaseId(st().paintFinish), 'ceil.metal')
  assert.equal(finishTint(st().paintFinish), 0x8899aa)
  assert.equal(st().enamelColour, 0x1188ee)
  assert.equal(st().aluzincColour, 0x3a4a5b)
})

test('大理石 remembers its own colour independently and keeps the brush mode', () => {
  st().setPaintMode('surface')
  st().setEnamelColour(0x1188ee)
  st().setMarbleColour(0x3a3d42)
  st().selectPaintFinish(customFinishId('floor.marble', st().marbleColour))
  assert.equal(st().paintMode, 'surface')
  assert.equal(finishBaseId(st().paintFinish), 'floor.marble')
  assert.equal(finishTint(st().paintFinish), 0x3a3d42)
  assert.equal(st().enamelColour, 0x1188ee)
})

test('取色 borrows the brush and hands it back in the mode it was entered with', () => {
  st().setPaintMode('surface')
  st().setPaintMode('pick')
  assert.equal(st().paintMode, 'pick')
  assert.equal(st().paintBaseMode, 'surface', '取色 must not become the mode the brush returns to')
  st().resumePaintMode()
  assert.equal(st().paintMode, 'surface')

  st().setPaintMode('single')
  st().setPaintMode('pick')
  st().resumePaintMode()
  assert.equal(st().paintMode, 'single')

  // Clicking a texture while 取色 is armed leaves the eyedropper, too.
  st().setPaintMode('surface')
  st().setPaintMode('pick')
  st().selectPaintFinish('wall.tile')
  assert.equal(st().paintMode, 'surface')
})

test('station-used colors are collected for every colourable material including stock and enamel-blue tints', () => {
  const station = {
    cells: [
      { finish: { n: 'wall.enamel#f72b2b', top: 'wall.enamel#f72b2b' } },
      { finish: { e: 'wall.enamel#2f7ef2', s: 'wall.plaster#abcdef', top: 'roof.aluzinc#34495e', bottom: 'ceil.metal#556677', w: 'floor.marble#3c4044' } },
      { finish: { n: 'wall.ceramic', e: 'wall.ceramic#ffbecb', s: 'wall.ceramic#2f7ef2', top: 'floor.tile', bottom: 'ceil.metal' } },
    ],
    modules: [
      { cfg: { finish: 'wall.enamel#ff4242' } },
      { cfg: { bridgeFinish: 'wall.enamel#f94848' } },
      { cfg: { finish: 'wall.plaster#123456' } },
      { cfg: { finish: 'roof.aluzinc#223344' } },
      { cfg: { finish: 'floor.marble#c8ccd0' } },
      { cfg: { finish: 'floor.tile#c8d2dc' } },
      { cfg: { tunnelFinish: 'wall.ceramic#e7dfca' } },
    ],
  }
  assert.deepEqual(customPaintColoursInStation(station, 'wall.enamel'), [0x2f7ef2, 0xf72b2b, 0xf94848, 0xff4242])
  assert.deepEqual(customPaintColoursInStation(station, 'wall.ceramic'), [0x2f7ef2, 0xe7dfca, 0xffbecb])
  assert.deepEqual(customPaintColoursInStation(station, 'floor.tile'), [0xc8d2dc, 0xd7dbe1])
  assert.deepEqual(customPaintColoursInStation(station, 'wall.plaster'), [0x123456, 0xabcdef])
  assert.deepEqual(customPaintColoursInStation(station, 'roof.aluzinc'), [0x223344, 0x34495e])
  assert.deepEqual(customPaintColoursInStation(station, 'ceil.metal'), [0x556677, 0x6b7480])
  assert.deepEqual(customPaintColoursInStation(station, 'floor.marble'), [0x3c4044, 0xc8ccd0])
  assert.deepEqual(customPaintColoursInStation({ cells: [], modules: [] }, 'wall.ceramic'), [])
})

test('each material owns a two-mode submenu, with Tab cycling and no current-color tile row', () => {
  const panelAt = paintFolder.indexOf('<InlinePanel key=')
  const gridAt = paintFolder.indexOf('<div className="blockGrid">', panelAt)
  const gridEnd = paintFolder.indexOf('</div>', gridAt)
  const modeGrid = paintFolder.slice(gridAt, gridEnd)
  assert.match(paintFolder, /const menu = `paint:\$\{anchor\}`/)
  assert.match(modeGrid, /id: 'single'/)
  assert.match(modeGrid, /id: 'surface'/)
  assert.doesNotMatch(modeGrid, /ColourTile|NewColorTile/)
  assert.match(paintFolder, /shortcut="Tab"/)
  assert.match(appShell, /if \(st\.tool === 'paint'\) st\.setPaintMode\(st\.paintMode === 'single' \? 'surface' : 'single'\)/)
})

test('used colors select the brush; the current color and New Color open pure-DOM popovers', () => {
  assert.match(paintFolder, /savedColours\.map\(\(colour\) => \(\s*<ColourTile key=\{colour\}/)
  assert.match(paintFolder, /const savedColours = colourMenu \? customPaintColoursInStation\(station, anchor\)\.filter\(\(colour\) => colour !== currentColour\)/)
  assert.match(paintFolder, /<ColourTile key="current" colour=\{currentColour\} current/)
  assert.match(paintFolder, /<NewColorTile colour=\{currentColour\}/)
  assert.doesNotMatch(paintFolder, /blockGrid three/)
  assert.match(colourTiles, /if \(!current\)\s*\{\s*return <Block[^\n]*onClick=\{\(\) => onChange\(colour\)\}/)
  assert.match(colourTiles, /popover="auto"/)
  assert.match(colourTiles, /beginPointerDrag/)
  assert.doesNotMatch(colourTiles, /type="color"/, 'native color inputs are invisible in Unity Desktop WebView2')
  assert.match(paintCss, /\.bpNewColourPlus\s*\{[^}]*color:\s*#fff/i)
  assert.match(paintCss, /\.bpNewColourTile \.bpBlockLabel\s*\{[^}]*color:\s*#fff/i)
})

test('the current colour editor survives its own edits and leaves only colours still worn', () => {
  // The native picker emits onChange while the player drags, so the current tile
  // must keep one DOM node: a key that followed the colour would remount the input
  // and close the picker before the player could confirm.
  assert.match(paintFolder, /<ColourTile key="current" colour=\{currentColour\} current/)
  assert.doesNotMatch(paintFolder, /<ColourTile key=\{currentColour\}/)

  // The palette is still read from the station: a colour worn by a face remains
  // listed after the brush moves past it; one that was never applied is simply not
  // returned, so editing it replaced the only swatch rather than adding another.
  const worn = { cells: [{ finish: { n: 'wall.enamel#f72b2b' } }], modules: [] }
  assert.deepEqual(customPaintColoursInStation(worn, 'wall.enamel'), [0xf72b2b])
  const withoutOld = { cells: [{ finish: { n: 'wall.enamel#123456' } }], modules: [] }
  assert.equal(customPaintColoursInStation(withoutOld, 'wall.enamel').includes(0xf72b2b), false)
})

test('customPaintColoursInStation tolerates modules with missing cfg', () => {
  const station = {
    cells: [],
    modules: [
      { id: 'bad-1', type: 'pillar', x: 0, y: 0, z: 0 },
      { id: 'bad-2', type: 'roof', x: 0, y: 0, z: 0, cfg: null },
      { id: 'good', type: 'pillar', x: 1, y: 0, z: 0, cfg: { finish: 'wall.enamel#224466' } },
    ],
  }
  assert.deepEqual(customPaintColoursInStation(station, 'wall.enamel'), [0x224466])
})
