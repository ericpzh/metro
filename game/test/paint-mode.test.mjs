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
import * as THREE from 'three'
import { useStore } from '../src/app/store.ts'
import { customFinishId, finishBaseId, finishDef, finishTint } from '../src/sim/finishes.ts'
import { customPaintColoursInStation } from '../src/app/rail/paintColours.ts'
import {
  cellKey,
  connectedRoofs,
  paintRoofModules,
  paintRoofSurface,
  surfaceRegion,
  surfaceRegionProgressive,
  volumeFaces,
  volumeFacesProgressive,
} from '../src/build/model.ts'
import { PaintTool } from '../src/app/tools/PaintTool.ts'
import { RoofModel } from '../src/render/models/pieces/RoofModel.ts'
import { withModelDetail } from '../src/render/models/tierGeometry.ts'
import { finishesInUse, moduleHasCustomFinish } from '../src/render/materials.ts'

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

test('progressive surface and volume searches emit batches of 10, 50, 100, 200, 500, 1000 and match full results', () => {
  const floorCells = []
  for (let x = 0; x < 50; x++) {
    for (let y = 0; y < 50; y++) {
      floorCells.push({ x, y, z: -5, fill: 'solid' })
    }
  }
  const floorStation = { cells: floorCells, modules: [], lines: [], levelBase: 0, storeyHeight: 5 }
  const fullSurf = surfaceRegion(floorStation, 25, 25, -5, 'top')
  assert.equal(fullSurf.overLimit, false)
  assert.equal(fullSurf.cells.length, 2500)

  const surfBatchSizes = []
  const surfCollected = new Set([cellKey(25, 25, -5)])
  const progSurf = surfaceRegionProgressive(floorStation, 25, 25, -5, 'top', (batch) => {
    surfBatchSizes.push(batch.length)
    for (const [x, y, z] of batch) {
      const k = cellKey(x, y, z)
      assert.equal(surfCollected.has(k), false, 'no duplicate cell in progressive surface batches')
      surfCollected.add(k)
    }
  })
  assert.equal(progSurf.overLimit, false)
  assert.equal(progSurf.anchorExposed, true)
  assert.deepEqual(surfBatchSizes, [10, 50, 100, 200, 500, 1000, 639])
  assert.equal(surfCollected.size, fullSurf.cells.length)

  // 6x5x4 cuboid at z = -5..-2 (clear of virtual ground at z = 0) -> 148 exterior faces
  const volCells = []
  for (let x = 2; x < 8; x++) {
    for (let y = 2; y < 7; y++) {
      for (let z = -5; z < -1; z++) {
        volCells.push({ x, y, z, fill: 'solid' })
      }
    }
  }
  const volStation = { cells: volCells, modules: [], lines: [], levelBase: 0, storeyHeight: 5 }
  const fullVol = volumeFaces(volStation, 2, 2, -3)
  assert.equal(fullVol.length, 148)

  const volBatchSizes = []
  const volCollected = new Set([`${cellKey(2, 2, -3)}:w`])
  const progVol = volumeFacesProgressive(volStation, 2, 2, -3, 'w', (batch) => {
    volBatchSizes.push(batch.length)
    for (const { cell: [x, y, z], face } of batch) {
      const k = `${cellKey(x, y, z)}:${face}`
      assert.equal(volCollected.has(k), false, 'no duplicate face target in progressive volume batches')
      volCollected.add(k)
    }
  })
  assert.equal(progVol.valid, true)
  assert.deepEqual(volBatchSizes, [10, 50, 87])
  assert.equal(volCollected.size, fullVol.length)
})

test('PaintTool hover shows 1 cell immediately then appends progressive batches asynchronously', async () => {
  const cells = []
  const solids = new Set()
  for (let x = 0; x < 10; x++) {
    for (let y = 0; y < 10; y++) {
      cells.push({ x, y, z: -5, fill: 'solid' })
      solids.add(cellKey(x, y, -5))
    }
  }
  const station = { cells, modules: [], lines: [], levelBase: 0, storeyHeight: 5 }
  useStore.setState({ tool: 'paint', paintMode: 'surface', paintFinish: 'floor.granite', station })

  const setCalls = []
  const appendCalls = []
  const mockScene = {
    setFaceGhost: (batch, face, colour) => setCalls.push({ count: batch.length, face, colour }),
    appendFaceGhost: (batch, face, colour) => appendCalls.push({ count: batch.length, face, colour }),
    clearFaceGhost: () => {},
    setModulePreview: () => {},
    setCursor: () => {},
  }
  const tool = new PaintTool({
    scene: () => mockScene,
    solids: () => solids,
    thins: () => new Map(),
    slopes: () => new Map(),
    pickModule: () => null,
    paint: { current: null },
    multiPlace: {
      setNotice: () => {},
      deferPreview: (_s, _k, fn) => fn(),
      scheduleFrame: (_k, fn) => fn(),
      cancel: () => {},
    },
  })

  tool.onMove({
    clientX: 100,
    clientY: 100,
    button: 0,
    hit: { cell: [5, 5, -5], normal: [0, 0, 1], solid: true },
  })
  // Immediately after hover, only the single pointed cell is shown.
  assert.equal(setCalls.length, 1)
  assert.equal(setCalls[0].count, 1)
  assert.equal(appendCalls.length, 0)

  // Wait for async batches (10, 50, 39 -> total 1 + 99 = 100 cells) to drain.
  const deadline = Date.now() + 2000
  while (appendCalls.reduce((s, c) => s + c.count, 0) < 99 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10))
  }
  assert.deepEqual(appendCalls.map((c) => c.count), [10, 50, 39])
  // Wait one extra tick for completion message to finalize renderedHover cache.
  await new Promise((r) => setTimeout(r, 20))

  // Moving the mouse to a different cell on the SAME surface must skip regeneration completely.
  const setCountBefore = setCalls.length
  const appendCountBefore = appendCalls.length
  tool.onMove({
    clientX: 120,
    clientY: 100,
    button: 0,
    hit: { cell: [6, 5, -5], normal: [0, 0, 1], solid: true },
  })
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(setCalls.length, setCountBefore, 'moving within the same cached surface must not regenerate setFaceGhost')
  assert.equal(appendCalls.length, appendCountBefore, 'moving within the same cached surface must not trigger progressive batches')
  tool.clearHover()
})

test('PaintTool over-limit surface displays every explored cell in red instead of a single cell', async () => {
  // Build a 300×100 + 1 = 30,001-cell floor exceeding MAX_PAINT_CELLS (30,000).
  const cells = []
  const solids = new Set()
  for (let x = 0; x < 300; x++) {
    for (let y = 0; y < 100; y++) {
      cells.push({ x, y, z: -5, fill: 'solid' })
      solids.add(cellKey(x, y, -5))
    }
  }
  cells.push({ x: 300, y: 0, z: -5, fill: 'solid' })
  solids.add(cellKey(300, 0, -5))
  const station = { cells, modules: [], lines: [], levelBase: 0, storeyHeight: 5 }
  useStore.setState({ tool: 'paint', paintMode: 'surface', paintFinish: 'floor.granite', station })

  const setCalls = []
  const appendCalls = []
  const mockScene = {
    setFaceGhost: (batch, face, colour) => setCalls.push({ count: batch.length, face, colour }),
    appendFaceGhost: (batch, face, colour) => appendCalls.push({ count: batch.length, face, colour }),
    clearFaceGhost: () => {},
    setModulePreview: () => {},
    setCursor: () => {},
  }
  const tool = new PaintTool({
    scene: () => mockScene,
    solids: () => solids,
    thins: () => new Map(),
    slopes: () => new Map(),
    pickModule: () => null,
    paint: { current: null },
    multiPlace: {
      setNotice: () => {},
      deferPreview: (_s, _k, fn) => fn(),
      scheduleFrame: (_k, fn) => fn(),
      cancel: () => {},
    },
  })

  tool.onMove({
    clientX: 100,
    clientY: 100,
    button: 0,
    hit: { cell: [150, 50, -5], normal: [0, 0, 1], solid: true },
  })
  const deadline = Date.now() + 5000
  while (!setCalls.some((c) => c.colour === 0xff7a7a) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15))
  }
  const redCall = setCalls.findLast((c) => c.colour === 0xff7a7a)
  assert.ok(redCall, 'over-limit surface hover must render a red face ghost')
  assert.equal(redCall.count, 30001, 'over-limit surface hover must color every explored cell red, not just 1 cell')

  // Hovering another cell inside the same explored over-limit surface must stay red without resetting to 1 cell.
  const setCountBefore = setCalls.length
  tool.onMove({
    clientX: 120,
    clientY: 100,
    button: 0,
    hit: { cell: [151, 50, -5], normal: [0, 0, 1], solid: true },
  })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(setCalls.length, setCountBefore, 'moving within the cached over-limit surface must keep the red surface without rebuilding')

  // Clicking on the over-limit surface must also show all explored cells red and refuse to commit.
  tool.onDown({
    clientX: 120,
    clientY: 100,
    button: 0,
    preventDefault: () => {},
    hit: { cell: [151, 50, -5], normal: [0, 0, 1], solid: true },
  })
  const downRed = setCalls[setCalls.length - 1]
  assert.equal(downRed.colour, 0xff7a7a)
  assert.equal(downRed.count, 30001, 'over-limit surface click must color every explored cell red')
  tool.clearHover()
})

test('PaintTool shows drag size numbers on floor, wall, and roof drags and clears on release', () => {
  const cells = []
  const solids = new Set()
  for (let x = 0; x < 6; x++) {
    for (let y = 0; y < 5; y++) {
      cells.push({ x, y, z: 0, fill: 'solid' })
      solids.add(cellKey(x, y, 0))
    }
  }
  for (let y = 0; y < 4; y++) {
    for (let z = 1; z <= 3; z++) {
      cells.push({ x: 0, y, z, fill: 'solid' })
      solids.add(cellKey(0, y, z))
    }
  }
  const station = { cells, modules: [], lines: [], levelBase: 0, storeyHeight: 5 }
  useStore.setState({ tool: 'paint', paintMode: 'single', paintFinish: 'floor.granite', station })

  const measures = []
  let cleared = 0
  const mockScene = {
    setFaceGhost: () => {},
    clearFaceGhost: () => {},
    setModulePreview: () => {},
    setCursor: () => {},
  }
  const paintRef = { current: null }
  const tool = new PaintTool({
    scene: () => mockScene,
    solids: () => solids,
    thins: () => new Map(),
    slopes: () => new Map(),
    pickModule: () => null,
    paint: paintRef,
    showMeasure: (x, y, text) => measures.push({ x, y, text }),
    clearMeasure: () => { cleared++ },
    multiPlace: {
      setNotice: () => {},
      deferPreview: (_s, _k, fn) => fn(),
      scheduleFrame: (_k, fn) => fn(),
      cancel: () => {},
    },
  })

  // Hover alone must not show size numbers.
  tool.onMove({ clientX: 50, clientY: 60, button: 0, hit: { cell: [1, 1, 0], normal: [0, 0, 1], solid: true } })
  assert.equal(measures.length, 0, 'hovering with paint tool must not show a drag measure')

  // Floor (top face) press & drag: X × Y.
  tool.onDown({
    clientX: 100, clientY: 100, button: 0, preventDefault: () => {},
    hit: { cell: [1, 1, 0], normal: [0, 0, 1], solid: true },
  })
  assert.equal(measures.length, 1)
  assert.match(measures[0].text, /1.*1/)

  tool.onMove({
    clientX: 180, clientY: 150, button: 0,
    hit: { cell: [4, 3, 0], normal: [0, 0, 1], solid: true },
  })
  assert.match(measures[measures.length - 1].text, /4.*3/)

  tool.onUp({
    clientX: 180, clientY: 150, button: 0,
    hit: { cell: [4, 3, 0], normal: [0, 0, 1], solid: true },
  })
  assert.equal(cleared, 1, 'releasing a paint drag must clear the measure badge')

  // Vertical wall (east face) press & drag: Y × Z.
  tool.onDown({
    clientX: 200, clientY: 200, button: 0, preventDefault: () => {},
    hit: { cell: [0, 0, 1], normal: [1, 0, 0], solid: true },
  })
  tool.onMove({
    clientX: 240, clientY: 160, button: 0,
    hit: { cell: [0, 3, 3], normal: [1, 0, 0], solid: true },
  })
  assert.match(measures[measures.length - 1].text, /4.*3/)
  tool.onUp({
    clientX: 240, clientY: 160, button: 0,
    hit: { cell: [0, 3, 3], normal: [1, 0, 0], solid: true },
  })
  assert.equal(cleared, 2)
})

test('PaintTool whole-face mode previews connected roofs on hover, refreshHover, and press', () => {
  const roofs = [
    { id: 'r1', type: 'roof', x: 0, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: {} },
    { id: 'r2', type: 'roof', x: 1, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { finish: 'roof.aluzinc' } },
    { id: 'r3', type: 'roof', x: 1, y: 1, z: 0, w: 1, d: 1, rot: 0, cfg: {} },
    // Disconnected roof on same plane must not be included
    { id: 'r-far', type: 'roof', x: 5, y: 5, z: 0, w: 1, d: 1, rot: 0, cfg: {} },
    // Different plateSnap at same z must not be included
    { id: 'r-low', type: 'roof', x: 2, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { plateSnap: 'lower' } },
  ]
  const station = { cells: [], modules: roofs, lines: [], levelBase: 0, storeyHeight: 5 }
  useStore.setState({ tool: 'paint', paintMode: 'surface', paintFinish: 'roof.tile', station })

  const previews = []
  const mockScene = {
    setFaceGhost: () => {},
    clearFaceGhost: () => {},
    setModulePreview: (mods, blocked, tint) => {
      previews.push({
        ids: mods ? (Array.isArray(mods) ? mods.map((m) => m.id) : [mods.id]) : [],
        blocked,
        tint,
      })
    },
    setCursor: () => {},
  }
  const paintRef = { current: null }
  const tool = new PaintTool({
    scene: () => mockScene,
    solids: () => new Set(),
    thins: () => new Map(),
    slopes: () => new Map(),
    pickModuleSurface: () => ({ moduleId: 'r1', normal: [0, 0, 1] }),
    pickModule: () => 'r1',
    paint: paintRef,
    multiPlace: {
      setNotice: () => {},
      deferPreview: (_s, _k, fn) => fn(),
      scheduleFrame: (_k, fn) => fn(),
      cancel: () => {},
    },
  })

  // Hover in whole-face (surface) mode must preview all 3 connected roofs.
  tool.onMove({ clientX: 50, clientY: 60, button: 0, hit: null })
  assert.deepEqual(previews[previews.length - 1].ids.sort(), ['r1', 'r2', 'r3'])
  assert.equal(previews[previews.length - 1].tint, finishDef('roof.tile').tint)

  // Switching mode via Tab (single -> refreshHover) shrinks preview to the single roof.
  useStore.setState({ paintMode: 'single' })
  tool.refreshHover()
  assert.deepEqual(previews[previews.length - 1].ids, ['r1'])

  // Switching back to surface and pressing previews all connected roofs before release.
  useStore.setState({ paintMode: 'surface' })
  tool.refreshHover()
  assert.deepEqual(previews[previews.length - 1].ids.sort(), ['r1', 'r2', 'r3'])

  tool.onDown({ clientX: 50, clientY: 60, button: 0, preventDefault: () => {}, hit: null })
  assert.deepEqual(previews[previews.length - 1].ids.sort(), ['r1', 'r2', 'r3'])
  tool.onUp({ clientX: 50, clientY: 60, button: 0, hit: null })

  const after = useStore.getState().station.modules
  for (const id of ['r1', 'r2', 'r3']) {
    assert.equal(after.find((m) => m.id === id).cfg.finish, 'roof.tile')
  }
  assert.equal(after.find((m) => m.id === 'r-far').cfg.finish, undefined)
  assert.equal(after.find((m) => m.id === 'r-low').cfg.finish, undefined)
  assert.deepEqual(connectedRoofs(roofs, roofs[0]).map((m) => m.id).sort(), ['r1', 'r2', 'r3'])
  tool.clearHover()
})

test('thin roof bottom is independently materializable, pickable, and rendered with two single-material meshes', () => {
  const roofs = [
    { id: 'r1', type: 'roof', x: 0, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { finish: 'roof.tile' } },
    { id: 'r2', type: 'roof', x: 1, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { finish: 'roof.tile' } },
  ]
  const station = { cells: [], modules: roofs, lines: [], levelBase: 0, storeyHeight: 5 }
  useStore.setState({ tool: 'paint', paintMode: 'single', paintFinish: 'ceil.metal#aabbcc', station })

  let activeNormal = [0, 0, -1]
  const mockScene = {
    setFaceGhost: () => {},
    clearFaceGhost: () => {},
    setModulePreview: () => {},
    setCursor: () => {},
  }
  const paintRef = { current: null }
  const tool = new PaintTool({
    scene: () => mockScene,
    solids: () => new Set(),
    thins: () => new Map(),
    slopes: () => new Map(),
    pickModuleSurface: () => ({ moduleId: 'r1', normal: activeNormal }),
    pickModule: () => 'r1',
    paint: paintRef,
    multiPlace: {
      setNotice: () => {},
      deferPreview: (_s, _k, fn) => fn(),
      scheduleFrame: (_k, fn) => fn(),
      cancel: () => {},
    },
  })

  // Single click on bottom face sets bottomFinish without changing top finish.
  tool.onDown({ clientX: 50, clientY: 60, button: 0, preventDefault: () => {}, hit: null })
  tool.onUp({ clientX: 50, clientY: 60, button: 0, hit: null })
  let r1 = useStore.getState().station.modules.find((m) => m.id === 'r1')
  assert.equal(r1.cfg.finish, 'roof.tile')
  assert.equal(r1.cfg.bottomFinish, 'ceil.metal#aabbcc')

  // Custom bottom finish is tracked in finishesInUse, moduleHasCustomFinish, and used-colours palette.
  assert.equal(moduleHasCustomFinish(r1), true)
  assert.equal(finishesInUse(useStore.getState().station).has('ceil.metal#aabbcc'), true)
  assert.deepEqual(customPaintColoursInStation(useStore.getState().station, 'ceil.metal'), [0xaabbcc])

  // Eyedropper (pick) from below lifts bottomFinish; from above lifts top finish.
  useStore.setState({ paintMode: 'pick', paintFinish: 'floor.granite' })
  activeNormal = [0, 0, -1]
  tool.onDown({ clientX: 50, clientY: 60, button: 0, preventDefault: () => {}, hit: null })
  assert.equal(useStore.getState().paintFinish, 'ceil.metal#aabbcc')

  useStore.setState({ paintMode: 'pick', paintFinish: 'floor.granite' })
  activeNormal = [0, 0, 1]
  tool.onDown({ clientX: 50, clientY: 60, button: 0, preventDefault: () => {}, hit: null })
  assert.equal(useStore.getState().paintFinish, 'roof.tile')

  // Whole-face (surface) click from below paints bottomFinish on all connected thin roofs.
  useStore.setState({ paintMode: 'surface', paintFinish: 'wall.plaster' })
  activeNormal = [0, 0, -1]
  tool.onDown({ clientX: 50, clientY: 60, button: 0, preventDefault: () => {}, hit: null })
  tool.onUp({ clientX: 50, clientY: 60, button: 0, hit: null })
  for (const id of ['r1', 'r2']) {
    const m = useStore.getState().station.modules.find((mod) => mod.id === id)
    assert.equal(m.cfg.finish, 'roof.tile')
    assert.equal(m.cfg.bottomFinish, 'wall.plaster')
  }

  // Right-click erase on bottom clears bottomFinish while preserving top finish.
  tool.onDown({ clientX: 50, clientY: 60, button: 2, preventDefault: () => {}, hit: null })
  tool.onUp({ clientX: 50, clientY: 60, button: 2, hit: null })
  r1 = useStore.getState().station.modules.find((m) => m.id === 'r1')
  assert.equal(r1.cfg.finish, 'roof.tile')
  assert.equal(r1.cfg.bottomFinish, undefined)

  // Volume mode on thin roof paints both top and bottom uniformly (clears bottomFinish).
  const bothState = paintRoofModules(useStore.getState().station, ['r2'], 'floor.marble', 'both')
  const r2Both = bothState.modules.find((m) => m.id === 'r2')
  assert.equal(r2Both.cfg.finish, 'floor.marble')
  assert.equal(r2Both.cfg.bottomFinish, undefined)

  // RoofModel emits a separate single-material 'roof-flat-bottom' mesh only when bottomFinish differs.
  const topMat = new THREE.MeshStandardMaterial({ name: 'top' })
  const botMat = new THREE.MeshStandardMaterial({ name: 'bottom' })
  const builder = new RoofModel({
    finish: (id) => (id === 'wall.plaster' ? botMat : topMat),
    mats: {},
    preview: true,
  })
  const splitGroup = builder.build({ id: 'split', type: 'roof', x: 0, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { finish: 'roof.tile', bottomFinish: 'wall.plaster' } })
  const splitMeshes = []
  splitGroup.traverse((o) => { if (o.isMesh) splitMeshes.push(o) })
  assert.equal(splitMeshes.length, 2)
  assert.equal(splitMeshes.some((m) => m.name === 'roof-flat-bottom' && m.material === botMat), true)
  assert.equal(splitMeshes.some((m) => m.name !== 'roof-flat-bottom' && m.material === topMat), true)

  const uniformGroup = builder.build({ id: 'same', type: 'roof', x: 0, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { finish: 'roof.tile' } })
  const uniformMeshes = []
  uniformGroup.traverse((o) => { if (o.isMesh) uniformMeshes.push(o) })
  assert.equal(uniformMeshes.length, 1)
  assert.equal(uniformMeshes[0].material, topMat)

  // Low LOD keeps the full 6-face closed slab volume (12 triangles) for both uniform and split-bottom thin roofs.
  const countTris = (g) => {
    let n = 0
    g.traverse((o) => { if (o.isMesh) n += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 })
    return n
  }
  withModelDetail('low', () => {
    assert.equal(countTris(builder.build({ id: 'low-same', type: 'roof', x: 0, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { finish: 'roof.tile' } })), 12)
    assert.equal(countTris(builder.build({ id: 'low-split', type: 'roof', x: 0, y: 0, z: 0, w: 1, d: 1, rot: 0, cfg: { finish: 'roof.tile', bottomFinish: 'wall.plaster' } })), 12)
  })
  assert.equal(paintRoofSurface(station, 'r1', 'wall.plaster', false, 'bottom').modules[0].cfg.bottomFinish, 'wall.plaster')
  tool.clearHover()
})
