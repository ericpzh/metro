import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { activateModuleBuilderShortcut, isStraightStairType, moduleBuilderAttributes, useStore } from '../src/app/store.ts'
import { dimensionBars, dimensionMarkAlign } from '../src/app/rail/shared/dimensionMark.ts'
import { builderAttributeState } from '../src/app/store/builderAttributes.ts'
import { sizeScaleLabel } from '../src/sim/scaleLabels.ts'

function stateWith(actions = {}) {
  return { ...useStore.getState(), ...actions }
}

test('closed action rows retain a rendered snapshot without hidden store subscribers',()=>{
  const source=fs.readFileSync(new URL('../src/app/rail/actions/ActionRow.tsx',import.meta.url),'utf8')
  assert.match(source,/useStore\(s=>open\?s:null\)/,'only an open row receives live store changes')
  assert.match(source,/<ActionTiles state=\{state\}/,'the closing animation retains the last state snapshot')
  const tiles=source.slice(source.indexOf('function ActionTiles('))
  assert.doesNotMatch(tiles,/useStore\(/,'retained child controls cannot independently subscribe to live state')
  const snapshot=builderAttributeState(useStore.getState())
  for(const key of ['station','past','future','graph','metrics'])assert.equal(key in snapshot,false,`${key} must not survive in a closing builder row`)
  assert.deepEqual(moduleBuilderAttributes('escalator',snapshot).map(a=>a.label),moduleBuilderAttributes('escalator',useStore.getState()).map(a=>a.label))
})

test('Exit exposes four variants and cycles only the three physical widths', async () => {
  const { familyFor, familyOptions } = await import('../src/app/store/catalog.ts')
  const { settingsFor } = await import('../src/unity-ui/toolAdapter.ts')
  const { dimensionSelection } = await import('../src/app/rail/shared/dimensionSelection.ts')
  const before = useStore.getState()
  const physical = ['exit', 'exit-uncovered-2', 'exit-doorway-1']
  const labels = ['极窄', '超窄', '窄', '宽', '超宽', '极宽']
  assert.deepEqual(familyOptions(familyFor('exit')).map(option => option.id), [...physical, 'exit-virtual'])
  try {
    for (const id of physical) {
      useStore.setState({ moduleType: id, exitWidth: 3 })
      for (let width = 3; width <= 8; width++) {
        const state = useStore.getState()
        const tile = moduleBuilderAttributes(id, state).find(attribute => attribute.kind === 'width')
        assert.equal(tile.shortcut, 'Tab')
        assert.equal(tile.label, labels[width - 3])
        assert.deepEqual(dimensionSelection('width', id, state), { selected: width - 3, count: 6 })
        assert.equal(settingsFor(state).exitWidth, width)
        tile.activate()
      }
      assert.equal(useStore.getState().exitWidth, 3)
    }
    assert.ok(!moduleBuilderAttributes('exit-virtual', useStore.getState()).some(attribute => attribute.kind === 'width'))
  } finally {
    useStore.setState(before)
  }
})

test('every size tile reads the same 2–7 option scale', () => {
  const state = stateWith()
  const roadWidth = (roadWidth) => moduleBuilderAttributes('road', stateWith({ roadWidth })).find(a => a.kind === 'width').label
  assert.deepEqual([6, 12, 18, 24].map(roadWidth), ['超窄', '窄', '宽', '超宽'])
  const curtainWidth = (curtainWidth) => moduleBuilderAttributes('curtain-wall', stateWith({ curtainWidth })).find(a => a.kind === 'width').label
  assert.deepEqual([1, 2, 3, 4].map(curtainWidth), ['超窄', '窄', '宽', '超宽'])
  const curtainHeight = (curtainHeight) => moduleBuilderAttributes('curtain-wall', stateWith({ curtainHeight })).find(a => a.kind === 'height').label
  assert.deepEqual([2, 3, 4].map(curtainHeight), ['矮', '中', '高'])
  // 2–7 options, one ladder: 窄/宽 and 短/长 swap in for the axis, never 超宽 at three.
  assert.equal(moduleBuilderAttributes('escalator', stateWith({ escalatorWidth: 3 })).find(a => a.kind === 'width').label, '宽')
  assert.equal(moduleBuilderAttributes('checkout', stateWith({ counterLength: 2 })).find(a => a.kind === 'length').label, '短')
  assert.equal(moduleBuilderAttributes('lift', stateWith({ liftInterval: 4 })).find(a => a.kind === 'length').label, '短')
  // The 7-rung ladders add a 中 centre, and the 间隔 tile reads the length one.
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => sizeScaleLabel('length', i, 7)), ['极短', '超短', '短', '中', '长', '超长', '极长'])
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => sizeScaleLabel('width', i, 7)), ['极窄', '超窄', '窄', '中', '宽', '超宽', '极宽'])
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => sizeScaleLabel('height', i, 7)), ['极矮', '超矮', '矮', '中', '高', '超高', '极高'])
})

test('module attributes use the shared priority and first two variant shortcuts', () => {
  const state = stateWith()
  const escalator = moduleBuilderAttributes('escalator', state)
  assert.deepEqual(escalator.map(({ kind }) => kind), ['rotation', 'width', 'length', 'span', 'direction', 'style'])
  assert.deepEqual(escalator.map(({ shortcut }) => shortcut), ['R', 'Tab', 'Shift+Tab', undefined, undefined, undefined])
  const widthTile = (width) => moduleBuilderAttributes('escalator', stateWith({ escalatorWidth: width })).find((a) => a.kind === 'width').label
  assert.deepEqual([1, 2, 3].map(widthTile), ['窄', '中', '宽'], 'the width tile names all three plan widths')

  const curtain = moduleBuilderAttributes('curtain-wall', state)
  assert.deepEqual(curtain.map(({ kind }) => kind), ['rotation', 'width', 'height'])
  assert.deepEqual(curtain.map(({ shortcut }) => shortcut), ['R', 'Tab', 'Shift+Tab'])

  const mirror = moduleBuilderAttributes('mirror', state)
  assert.deepEqual(mirror.map(({ kind }) => kind), ['rotation', 'width', 'height'])
  assert.deepEqual(mirror.map(({ shortcut }) => shortcut), ['R', 'Tab', 'Shift+Tab'])
  assert.deepEqual([1, 2, 3, 4].map(mirrorWidth => moduleBuilderAttributes('mirror', stateWith({ mirrorWidth })).find(a => a.kind === 'width').label), ['超窄', '窄', '宽', '超宽'])
  assert.deepEqual([1, 2, 3, 4].map(mirrorHeight => moduleBuilderAttributes('mirror', stateWith({ mirrorHeight })).find(a => a.kind === 'height').label), ['超矮', '矮', '高', '超高'])
})

test('the 自动步道 carries the escalator’s two shared tabs and its own level lengths', () => {
  const state = stateWith()
  const walkway = moduleBuilderAttributes('walkway', state)
  assert.deepEqual(walkway.map(({ kind }) => kind), ['rotation', 'width', 'length', 'direction', 'style'])
  assert.deepEqual(walkway.map(({ shortcut }) => shortcut), ['R', 'Tab', 'Shift+Tab', undefined, undefined])
  // 短 at the catalogue default (30 m) and only three sizes, not the escalator's four.
  assert.equal(walkway.find(a => a.kind === 'length').label, '短')
  const labels = ['short', 'medium', 'long'].map((walkwayLength) => moduleBuilderAttributes('walkway', stateWith({ walkwayLength })).find(a => a.kind === 'length').label)
  assert.deepEqual(labels, ['短', '中', '长'])

  const calls = []
  const cycles = stateWith({
    cycleEscalatorWidth: () => calls.push('width'),
    cycleWalkwayLength: () => calls.push('length'),
    cycleEscalatorDir: () => calls.push('direction'),
    rotateModule: () => calls.push('rotation'),
  })
  for (const key of ['Tab', 'Shift+Tab']) assert.equal(activateModuleBuilderShortcut('walkway', cycles, key), true)
  assert.equal(activateModuleBuilderShortcut('walkway', cycles, 'R'), true)
  assert.deepEqual(calls, ['width', 'length', 'rotation'], 'Tab takes the width, Shift+Tab the level length')
})

test('both ramp finish tiles update the placement preview and the eyedropper restores the saved finish', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { moduleGhostKey } = await import('../src/render/moduleGhostKey.ts')
  const { adoptPickedModule } = await import('../src/app/tools/PickTool.ts')
  const { createModule } = await import('../src/build/model.ts')
  const before = useStore.getState()
  try {
    for (const type of ['escalator', 'walkway']) {
      useStore.setState({ moduleType: type, balustradeStyle: 'glass' })
      const key = placementPreviewKey(useStore.getState())
      const tile = () => moduleBuilderAttributes(type, useStore.getState()).find(a => a.kind === 'style')
      assert.equal(tile().visual, 'balustrade-style', `${type} style tile uses balustrade-style preview art`)
      const glassLabel = tile().label
      tile().activate()
      assert.equal(useStore.getState().balustradeStyle, 'steel')
      assert.notEqual(tile().label, glassLabel)
      assert.notEqual(placementPreviewKey(useStore.getState()), key)
      assert.equal(useStore.getState().station, before.station)
      assert.equal(useStore.getState().past, before.past)

      const mod = createModule(type, 0, 0, 0, type)
      const legacyKey = moduleGhostKey(mod)
      mod.cfg.style = 'steel'
      assert.notEqual(moduleGhostKey(mod), legacyKey)
      tile().activate()
      adoptPickedModule(mod)
      assert.equal(useStore.getState().balustradeStyle, 'steel')
      useStore.getState().cancelPick()
      assert.equal(useStore.getState().balustradeStyle, 'glass')
    }
  } finally { useStore.setState(before, true) }
})

test('every staircase but the 楼梯块 carries the run length tile, and so does the 扶梯', () => {
  const state = stateWith()
  // A straight stair climbs its chosen rise in one flight; a turning stair
  // splits it into two flights with the platform at half the rise. Both read the
  // one armed length, so a bank of 扶梯 and 楼梯 is built to one size.
  for (const type of ['stair-straight', 'stair', 'stair-right180', 'stair-left90', 'stair-centerForward']) {
    const stair = moduleBuilderAttributes(type, state)
    assert.deepEqual(stair.map(({ kind }) => kind), ['rotation', 'width', 'length', 'span', 'style'], type)
    assert.deepEqual(stair.map(({ shortcut }) => shortcut), ['R', 'Tab', 'Shift+Tab', undefined, undefined], type)
    assert.equal(stair.find((a) => a.kind === 'length').label, '长', 'the run length tile is named 长 at the catalogue default')
  }
  // A 楼梯块 is a half-height block with no run at all: it keeps its own height tile.
  assert.deepEqual(moduleBuilderAttributes('stair-block', state).map(({ kind }) => kind), ['rotation', 'height'])

  // A 扶梯 has a second family beside the length: 单层 / 双层.
  const spanTile = moduleBuilderAttributes('escalator', state).find((a) => a.kind === 'span')
  assert.equal(spanTile.label, '单层', 'a fresh escalator is single-storey')
  const double = moduleBuilderAttributes('escalator', stateWith({ escalatorSpan: 'double' }))
  assert.equal(double.find((a) => a.kind === 'span').label, '双层')
  assert.equal(double.find((a) => a.kind === 'length').label, '长', 'the double family defaults to 长 10 m')

  // 电梯's plan is its first tile (大/小), the floor interval its second, the
  // housing its third.
  const lift = moduleBuilderAttributes('lift', state)
  assert.deepEqual(lift.map(({ kind }) => kind), ['rotation', 'size', 'length', 'style'])
  assert.deepEqual(lift.map(({ shortcut }) => shortcut), ['R', 'Tab', 'Shift+Tab', undefined])
  assert.equal(lift[1].label, '小')
  assert.equal(moduleBuilderAttributes('lift', stateWith({ liftSize: 3 }))[1].label, '大')
  // The tile names the rung, never the metres: the mark carries the size.
  assert.equal(lift[2].label, '中')
  assert.equal(moduleBuilderAttributes('lift', stateWith({ liftInterval: 7 }))[2].label, '超长')
})

test('the stair lift cycles through placement, save and eyedropper without committing option changes', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { moduleGhostKey } = await import('../src/render/moduleGhostKey.ts')
  const { adoptPickedModule } = await import('../src/app/tools/PickTool.ts')
  const { EquipmentTool } = await import('../src/app/tools/EquipmentTool.ts')
  const { settingsFor } = await import('../src/unity-ui/toolAdapter.ts')
  const { addEquipment, toState } = await import('../src/build/model.ts')
  const { parse, serialize } = await import('../src/persistence/save.ts')

  const before = useStore.getState()
  try {
    const station = toState({ name: 'Stair lift', seed: 1, cells: [], modules: [], lines: [] })
    useStore.setState({ station, stairLift: 'none', moduleType: 'stair-straight' })
    const tool = new EquipmentTool({})
    const previewKeys = new Set()
    const ghostKeys = new Set()
    const stairs = []
    for (const side of ['none', 'left', 'right']) {
      const state = useStore.getState()
      assert.equal(settingsFor(state).stairLift, side)
      previewKeys.add(placementPreviewKey(state))
      const [mod] = tool.buildPlacementModules('stair-straight', [0, 0, -5], 'stair-lift')
      assert.equal(mod.cfg.stairLift, side === 'none' ? undefined : side)
      ghostKeys.add(moduleGhostKey(mod))
      const saved = parse(serialize(addEquipment(station, mod)))
      assert.equal(saved.ok, true)
      assert.deepEqual(saved.state.modules[0], mod)
      stairs.push(mod)
      moduleBuilderAttributes('stair-straight', state).find(attr => attr.kind === 'style').activate()
    }
    assert.equal(previewKeys.size, 3)
    assert.equal(ghostKeys.size, 3)
    assert.equal(useStore.getState().station, station)
    assert.equal(useStore.getState().past, before.past)
    adoptPickedModule(stairs[2])
    assert.equal(useStore.getState().stairLift, 'right')
    useStore.getState().cancelPick()
    assert.equal(useStore.getState().stairLift, 'none')
  } finally { useStore.setState(before, true) }
})

test('the straight-stair predicate answers for the palette ids the rail arms', () => {
  // The rail folds a folder open and the tool guards the length by the **id** it is
  // armed with, before any module exists, so the predicate has to answer for a
  // palette id exactly as for the module type that id builds (`stair-*` ids are
  // matched as text, bare `stair` is what the room builder places).
  for (const id of ['stair', 'stair-straight']) assert.equal(isStraightStairType(id), true, id)
  for (const id of ['stair-block', 'stair-left90', 'stair-right180', 'stair-centerForward', 'escalator', 'lift']) {
    assert.equal(isStraightStairType(id), false, id)
  }
})

test('the one-floor length tile names the five sizes and cycles through them', () => {
  const state = stateWith()
  const tile = (rampLength) => moduleBuilderAttributes('stair-straight', stateWith({ rampLength })).find((a) => a.kind === 'length')
  assert.deepEqual(['ultra-short', 'short', 'medium', 'long', 'ultra-long'].map((id) => tile(id).label), ['超短', '短', '中', '长', '超长'])
  // Tab walks 超短 → 短 → 中 → 长 → 超长 and wraps, on the 楼梯 and the 单层 扶梯
  // alike; both carry the same five-rung family.
  useStore.setState({ moduleType: 'stair-straight', rampLength: 'ultra-short' })
  for (const next of ['short', 'medium', 'long', 'ultra-long', 'ultra-short']) {
    useStore.getState().cycleRampLength()
    assert.equal(useStore.getState().rampLength, next)
  }
  useStore.setState({ rampLength: 'ultra-long', moduleType: 'escalator', escalatorSpan: 'single' })
  assert.equal(moduleBuilderAttributes('escalator', useStore.getState()).find((a) => a.kind === 'length').label, '超长')
  useStore.getState().cycleRampLength()
  assert.equal(useStore.getState().rampLength, 'ultra-short', 'the escalator cycle wraps after its 超长')
  useStore.setState(state)
  const calls = []
  const cycles = stateWith({
    cycleStairWidth: () => calls.push('width'),
    cycleRampLength: () => calls.push('length'),
  })
  for (const key of ['Tab', 'Shift+Tab']) assert.equal(activateModuleBuilderShortcut('stair-straight', cycles, key), true)
  assert.deepEqual(calls, ['width', 'length'], 'Tab takes the width, Shift+Tab the run length, through the one list')
})

test('Tab, Shift+Tab and R dispatch through the module capability list', () => {
  const calls = []
  const state = stateWith({
    cycleEscalatorWidth: () => calls.push('width'),
    cycleRampLength: () => calls.push('length'),
    rotateModule: () => calls.push('rotation'),
  })
  assert.equal(activateModuleBuilderShortcut('escalator', state, 'Tab'), true)
  assert.equal(activateModuleBuilderShortcut('escalator', state, 'Shift+Tab'), true)
  assert.equal(activateModuleBuilderShortcut('escalator', state, 'R'), true)
  assert.deepEqual(calls, ['width', 'length', 'rotation'])

  const slimPillar = moduleBuilderAttributes('pillar-slim', state)
  assert.equal(slimPillar[0].kind, 'position')
  assert.equal(slimPillar[0].shortcut, 'R', 'R moves the slim pillar across its in-cell positions')

  // 电梯: Tab is the 大/小 plan, Shift+Tab the floor interval.
  const liftCalls = []
  const liftState = stateWith({
    cycleLiftSize: () => liftCalls.push('size'),
    cycleLiftInterval: () => liftCalls.push('interval'),
    cycleLiftStyle: () => liftCalls.push('style'),
    rotateModule: () => liftCalls.push('rotation'),
  })
  assert.equal(activateModuleBuilderShortcut('lift', liftState, 'Tab'), true)
  assert.equal(activateModuleBuilderShortcut('lift', liftState, 'Shift+Tab'), true)
  assert.equal(activateModuleBuilderShortcut('lift', liftState, 'R'), true)
  assert.deepEqual(liftCalls, ['size', 'interval', 'rotation'])
})

test('width marks centre on the tile midline and length marks keep the start edge', () => {
  assert.equal(dimensionMarkAlign('width'), 'center', '窄 / 宽 and 窄 / 中 / 宽 are one gauge')
  for (const kind of ['length', 'height', 'direction', 'position', 'style']) {
    assert.equal(dimensionMarkAlign(kind), 'start', kind)
  }

  // The escalator / walkway width (2), a 楼梯's 窄 / 中 / 宽 (3) and the four-step
  // 幕墙 / 道路 widths all read as one gauge: each option's bar shares the middle.
  const close = (a, b) => Math.abs(a - b) < 1e-9
  for (const count of [2, 3, 4]) {
    const bars = dimensionBars(count, { align: 'center' })
    assert.equal(bars.length, count)
    bars.forEach((bar, i) => {
      assert.ok(close(bar.x + bar.width / 2, 10), `centred width bar ${i} of ${count}`)
      assert.ok(close(bar.width, 5 + 12 * (i + 1) / count), `width bar ${i} of ${count} keeps its size`)
    })
  }

  // 超短 短 中 长 超长 grows away from the same start edge; the tunnel and bridge
  // controls use this mark too.
  for (const count of [2, 3, 4, 5]) {
    const bars = dimensionBars(count)
    assert.equal(bars.length, count)
    bars.forEach((bar, i) => {
      assert.equal(bar.x, 1.5, `start-aligned length bar ${i} of ${count}`)
      if (i > 0) assert.ok(bar.width > bars[i - 1].width, `length bar ${i} of ${count} grows`)
    })
  }

  // Height marks keep their vertical lanes, bottom-aligned at the same baseline.
  for (const bar of dimensionBars(3, { vertical: true })) {
    assert.equal(bar.width, 2.4)
    assert.ok(close(bar.y + bar.height, 18.5))
  }
})

test('all width action tiles use the shared width glyph and the shell delegates module keys', () => {
  const actions = fs.readFileSync(new URL('../src/app/rail/actions/ActionRow.tsx', import.meta.url), 'utf8')
  const shell = fs.readFileSync(new URL('../src/app/windows/AppShell.tsx', import.meta.url), 'utf8')
  assert.match(actions, /<DimensionArt vertical=/)
  assert.match(actions, /align=\{dimensionMarkAlign\(attribute\.kind\)\}/)
  assert.match(actions, /<StoreyArt span=\{state\.escalatorSpan\}/)
  assert.match(actions, /<LiftSizeArt size=\{state\.liftSize\}/)
  assert.match(actions, /<BalustradeStyleArt kind=\{moduleType === 'walkway' \? 'walkway' : 'escalator'\} style=\{state\.balustradeStyle\}/)
  const structure = fs.readFileSync(new URL('../src/app/rail/menus/StructurePanel.tsx', import.meta.url), 'utf8')
  assert.match(structure, /DimensionArt selected=\{TRACK_RUN_LENGTHS\.indexOf\(bridgeLength/)
  const rail = fs.readFileSync(new URL('../src/app/rail/folders/RailFolder.tsx', import.meta.url), 'utf8')
  assert.match(rail, /DimensionArt selected=\{TRACK_RUN_LENGTHS\.indexOf\(tunnelLength/)
  assert.match(shell, /activateModuleBuilderShortcut\(st\.moduleType, st, 'R'\)/)
  assert.match(shell, /activateModuleBuilderShortcut\(st\.moduleType, st, e\.shiftKey \? 'Shift\+Tab' : 'Tab'\)/)
})

 test('dimension marks track every size as its builder action cycles', async () => {
  const { dimensionSelection } = await import('../src/app/rail/shared/dimensionSelection.ts')
  for (const [type, kind, key, values] of [
    ['road', 'width', 'roadWidth', [6,12,18,24]],
    ['escalator', 'width', 'escalatorWidth', [1,2,3]],
    ['walkway', 'width', 'escalatorWidth', [1,2,3]],
    ['curtain-wall', 'height', 'curtainHeight', [2,3,4]],
    ['mirror', 'width', 'mirrorWidth', [1,2,3,4]],
    ['mirror', 'height', 'mirrorHeight', [1,2,3,4]],
    ['pillar', 'length', 'pillarLength', [2,3,4,5,6]],
    ['walkway', 'length', 'walkwayLength', ['short','medium','long']],
    ['lift', 'length', 'liftInterval', [3,4,5,6,7]],
    ['bridge', 'length', 'bridgeLength', [4,16,32,64,128]],
    ['psd-end', 'height', 'psdEndHeight', ['half','full']],
  ]) values.forEach((value, selected) => assert.deepEqual(dimensionSelection(kind, type, stateWith({ [key]: value })), { selected, count: values.length }))
  // A 楼梯 and a 单层 扶梯 both mark the fifth, 超长 6 m rung.
  assert.deepEqual(dimensionSelection('length', 'stair-straight', stateWith({ rampLength: 'ultra-long' })), { selected: 4, count: 5 })
  assert.deepEqual(dimensionSelection('length', 'escalator', stateWith({ escalatorSpan: 'single', rampLength: 'ultra-long' })), { selected: 4, count: 5 })
  assert.equal(dimensionSelection('direction', 'road', stateWith()), undefined)
 })


test('every counter shares the 1–4 m length control and refreshes its ghost without a document edit', async () => {
  const { counterPaletteId, COUNTER_VARIANTS } = await import('../src/sim/counters.ts')
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { dimensionSelection } = await import('../src/app/rail/shared/dimensionSelection.ts')
  const before = useStore.getState()
  try {
    for (const variant of COUNTER_VARIANTS) {
      useStore.setState({ moduleType: counterPaletteId(variant), counterLength: 1 })
      const keys = []
      for (const length of [1, 2, 3, 4]) {
        const state = useStore.getState(), attrs = moduleBuilderAttributes(state.moduleType, state)
        assert.deepEqual(attrs.map(a => a.kind), ['rotation', 'length'])
        assert.equal(attrs[1].shortcut, 'Tab')
        assert.equal(attrs[1].label, ['超短', '短', '长', '超长'][length - 1])
        assert.equal(state.counterLength, length)
        assert.deepEqual(dimensionSelection('length', state.moduleType, state), { selected: length - 1, count: 4 })
        keys.push(placementPreviewKey(state))
        assert.equal(activateModuleBuilderShortcut(state.moduleType, state, 'Tab'), true)
      }
      assert.equal(useStore.getState().counterLength, 1)
      assert.equal(new Set(keys).size, 4)
      assert.equal(useStore.getState().station, before.station)
      assert.equal(useStore.getState().past, before.past)
    }
  } finally { useStore.setState(before, true) }
})

test('every tactile variant exposes a Tab-cycled colour swatch and refreshes its ghost without a document edit', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { TACTILE_COLOURS, tactileColourCss } = await import('../src/sim/floorDecor.ts')
  const before = useStore.getState()
  try {
    for (const id of ['tactile-guide', 'tactile-warning', 'tactile-warning-strip']) {
      useStore.setState({ moduleType: id, tactileColour: 'default' })
      const keys = []
      for (const colour of TACTILE_COLOURS) {
        const state = useStore.getState(), attrs = moduleBuilderAttributes(state.moduleType, state)
        assert.deepEqual(attrs.map(a => a.kind), ['rotation', 'style'])
        assert.equal(attrs[1].shortcut, 'Tab')
        assert.equal(attrs[1].tone, tactileColourCss(colour))
        assert.equal(state.tactileColour, colour)
        keys.push(placementPreviewKey(state))
        assert.equal(activateModuleBuilderShortcut(state.moduleType, state, 'Tab'), true)
      }
      assert.equal(useStore.getState().tactileColour, 'default')
      assert.equal(new Set(keys).size, 3)
      assert.equal(useStore.getState().station, before.station)
      assert.equal(useStore.getState().past, before.past)
    }
  } finally { useStore.setState(before, true) }
})

test('every sidewalk variant exposes a Tab-toggled flush/raised height control and refreshes its ghost without a document edit', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { SIDEWALK_VARIANTS, sidewalkPaletteId } = await import('../src/sim/outdoorSurfaces.ts')
  const { dimensionSelection } = await import('../src/app/rail/shared/dimensionSelection.ts')
  const { adoptPickedModule } = await import('../src/app/tools/PickTool.ts')
  const { createModule } = await import('../src/build/model.ts')
  const before = useStore.getState()
  try {
    for (const variant of SIDEWALK_VARIANTS) {
      const id = sidewalkPaletteId(variant)
      useStore.setState({ moduleType: id, sidewalkFlat: false })
      const raisedState = useStore.getState()
      const raisedAttrs = moduleBuilderAttributes(id, raisedState)
      assert.deepEqual(raisedAttrs.map(a => a.kind), ['rotation', 'height'], id)
      assert.equal(raisedAttrs[1].shortcut, 'Tab', id)
      assert.equal(raisedAttrs[1].visual, 'slab-thickness', id)
      assert.equal(raisedAttrs[1].label, '凸起', id)
      assert.deepEqual(dimensionSelection('height', id, raisedState), { selected: 1, count: 2 })
      const raisedKey = placementPreviewKey(raisedState)

      assert.equal(activateModuleBuilderShortcut(id, raisedState, 'Tab'), true)
      const flatState = useStore.getState()
      assert.equal(flatState.sidewalkFlat, true)
      const flatAttrs = moduleBuilderAttributes(id, flatState)
      assert.equal(flatAttrs[1].label, '平铺', id)
      assert.deepEqual(dimensionSelection('height', id, flatState), { selected: 0, count: 2 })
      assert.notEqual(placementPreviewKey(flatState), raisedKey)
      assert.equal(flatState.station, before.station)
      assert.equal(flatState.past, before.past)
    }
    adoptPickedModule(createModule('sidewalk-stripe', 0, 0, 0, 'picked-flat', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: true }))
    assert.equal(useStore.getState().moduleType, 'sidewalk-stripe')
    assert.equal(useStore.getState().sidewalkFlat, true)
    adoptPickedModule(createModule('sidewalk-granite', 1, 0, 0, 'picked-raised', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: false }))
    assert.equal(useStore.getState().moduleType, 'sidewalk-granite')
    assert.equal(useStore.getState().sidewalkFlat, false)
  } finally { useStore.setState(before, true) }
})

test('every lawn variant exposes the same Tab-toggled flush/raised height control and eyedropper adopts variant and thickness', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { LAWN_VARIANTS, lawnPaletteId } = await import('../src/sim/outdoorSurfaces.ts')
  const { dimensionSelection } = await import('../src/app/rail/shared/dimensionSelection.ts')
  const { adoptPickedModule } = await import('../src/app/tools/PickTool.ts')
  const { createModule } = await import('../src/build/model.ts')
  const before = useStore.getState()
  try {
    for (const variant of LAWN_VARIANTS) {
      const id = lawnPaletteId(variant)
      useStore.setState({ moduleType: id, sidewalkFlat: false })
      const raisedState = useStore.getState()
      const raisedAttrs = moduleBuilderAttributes(id, raisedState)
      assert.deepEqual(raisedAttrs.map(a => a.kind), ['rotation', 'height'], id)
      assert.equal(raisedAttrs[1].shortcut, 'Tab', id)
      assert.equal(raisedAttrs[1].visual, 'slab-thickness', id)
      assert.equal(raisedAttrs[1].label, '凸起', id)
      assert.deepEqual(dimensionSelection('height', id, raisedState), { selected: 1, count: 2 })
      const raisedKey = placementPreviewKey(raisedState)

      assert.equal(activateModuleBuilderShortcut(id, raisedState, 'Tab'), true)
      const flatState = useStore.getState()
      assert.equal(flatState.sidewalkFlat, true)
      const flatAttrs = moduleBuilderAttributes(id, flatState)
      assert.equal(flatAttrs[1].label, '平铺', id)
      assert.deepEqual(dimensionSelection('height', id, flatState), { selected: 0, count: 2 })
      assert.notEqual(placementPreviewKey(flatState), raisedKey)
      assert.equal(flatState.station, before.station)
      assert.equal(flatState.past, before.past)
    }
    adoptPickedModule(createModule('lawn-meadow', 0, 0, 0, 'picked-flat-lawn', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: true }))
    assert.equal(useStore.getState().moduleType, 'lawn-meadow')
    assert.equal(useStore.getState().sidewalkFlat, true)
    adoptPickedModule(createModule('lawn-grass-paver', 1, 0, 0, 'picked-raised-lawn', 0, undefined, 'up', 'lane', [], undefined, { sidewalkFlat: false }))
    assert.equal(useStore.getState().moduleType, 'lawn-grass-paver')
    assert.equal(useStore.getState().sidewalkFlat, false)
  } finally { useStore.setState(before, true) }
})

test('every calligraphy font variant exposes a Tab-toggled horizontal/vertical control and refreshes its ghost', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { CALLIGRAPHY_STYLE_LIST } = await import('../src/sim/calligraphy.ts')
  const { adoptPickedModule } = await import('../src/app/tools/PickTool.ts')
  const { createModule } = await import('../src/build/model.ts')
  const before = useStore.getState()
  try {
    for (const style of CALLIGRAPHY_STYLE_LIST) {
      const id = `calligraphy-${style}`
      useStore.setState({ moduleType: id, calligraphyAxis: 'h' })
      const hState = useStore.getState()
      const hAttrs = moduleBuilderAttributes(id, hState)
      assert.deepEqual(hAttrs.map(a => a.kind), ['rotation', 'direction'], id)
      assert.equal(hAttrs[1].shortcut, 'Tab', id)
      assert.equal(hAttrs[1].visual, 'calligraphy-axis', id)
      assert.equal(hAttrs[1].label, '横排', id)
      const hKey = placementPreviewKey(hState)

      assert.equal(activateModuleBuilderShortcut(id, hState, 'Tab'), true)
      const vState = useStore.getState()
      assert.equal(vState.calligraphyAxis, 'v')
      const vAttrs = moduleBuilderAttributes(id, vState)
      assert.equal(vAttrs[1].label, '竖排', id)
      assert.notEqual(placementPreviewKey(vState), hKey)
      assert.equal(vState.station, before.station)
      assert.equal(vState.past, before.past)
    }
    adoptPickedModule(createModule('calligraphy-mashanzheng', 0, 0, 0, 'picked-v', 0, undefined, 'up', 'lane', [], undefined, { calligraphyAxis: 'v' }))
    assert.equal(useStore.getState().moduleType, 'calligraphy-mashanzheng')
    assert.equal(useStore.getState().calligraphyAxis, 'v')
    assert.equal(useStore.getState().cancelPick(), true)
    assert.equal(useStore.getState().calligraphyAxis, 'v')
    adoptPickedModule(createModule('calligraphy-zhimangxing', 0, 0, 0, 'picked-h', 0, undefined, 'up', 'lane', [], undefined, { calligraphyAxis: 'h' }))
    assert.equal(useStore.getState().moduleType, 'calligraphy-zhimangxing')
    assert.equal(useStore.getState().calligraphyAxis, 'h')

    useStore.getState().setCalligraphyColour('#D93829')
    assert.equal(useStore.getState().calligraphyColour, '#d93829')
    const colourKey = placementPreviewKey(useStore.getState())
    useStore.getState().setCalligraphyColour('#123456')
    assert.notEqual(placementPreviewKey(useStore.getState()), colourKey)
    adoptPickedModule(createModule('calligraphy-kai', 0, 0, 0, 'picked-c', 0, undefined, 'up', 'lane', [], undefined, { calligraphyAxis: 'h', calligraphyColour: '#00AA55' }))
    assert.equal(useStore.getState().calligraphyColour, '#00aa55')
    assert.equal(useStore.getState().cancelPick(), true)
    assert.equal(useStore.getState().calligraphyColour, '#123456')

    const actionRow = fs.readFileSync(new URL('../src/app/rail/actions/ActionRow.tsx', import.meta.url), 'utf8')
    const colourTileIdx = actionRow.indexOf('<ColourTile')
    const spacingTileIdx = actionRow.indexOf('<SpacingTile')
    const signTileIdx = actionRow.indexOf("icon=\"board\"")
    assert.ok(colourTileIdx > 0, 'ActionRow renders a ColourTile for calligraphy')
    assert.ok(spacingTileIdx > colourTileIdx, 'SpacingTile renders after calligraphy ColourTile')
    assert.ok(spacingTileIdx > signTileIdx, 'SpacingTile is always the last tile in ActionRow')
  } finally { useStore.setState(before, true) }
})

test('turnstiles expose direction and 3D-preview door toggles, update ghosts and Unity settings, and round-trip via eyedropper', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { adoptPickedModule } = await import('../src/app/tools/PickTool.ts')
  const { createModule } = await import('../src/build/model.ts')
  const { settingsFor } = await import('../src/unity-ui/toolAdapter.ts')
  const before = useStore.getState()
  try {
    for (const id of ['gate', 'gate-new']) {
      useStore.setState({ moduleType: id, gateDoor: 'lane', gateDir: 'both' })
      const keys = new Set()
      for (const [dir, expectedLabel] of [['both', '双向'], ['in', '正向'], ['out', '逆向']]) {
        const state = useStore.getState()
        const attrs = moduleBuilderAttributes(id, state)
        assert.deepEqual(attrs.map(a => a.kind), ['rotation', 'direction', 'style'], id)
        assert.deepEqual(attrs.map(a => a.shortcut), ['R', 'Tab', 'Shift+Tab'], id)
        assert.equal(attrs[1].label, expectedLabel, `${id}:${dir}`)
        assert.equal(state.gateDir, dir)
        assert.equal(settingsFor(state).gateDir, dir)
        keys.add(placementPreviewKey(state))
        assert.equal(activateModuleBuilderShortcut(id, state, 'Tab'), true)
      }
      assert.equal(useStore.getState().gateDir, 'both', 'cycles back to default two-way')
      assert.equal(keys.size, 3, 'every direction state produces a distinct preview key')
      assert.equal(activateModuleBuilderShortcut(id, useStore.getState(), 'Shift+Tab'), true)
      assert.equal(useStore.getState().gateDoor, 'fence')
    }
    const actionRow = fs.readFileSync(new URL('../src/app/rail/actions/ActionRow.tsx', import.meta.url), 'utf8')
    assert.match(actionRow, /gateThumb = isGateType\(moduleType\) && attribute\.kind === 'style'/, 'turnstile door tile uses 3D thumbnail')
    assert.doesNotMatch(actionRow, /'turnstile'/, 'turnstile door tile no longer uses line icon')

    const mod = createModule('gate-new', 1, 2, 0, 'picked-gate', 2, undefined, 'up', 'lane', [], undefined, { gateDir: 'out' })
    adoptPickedModule(mod)
    assert.equal(useStore.getState().moduleType, 'gate-new')
    assert.equal(useStore.getState().gateDir, 'out')
    assert.equal(useStore.getState().gateDoor, 'lane')
    useStore.getState().cancelPick()
    assert.equal(useStore.getState().gateDir, 'both')
  } finally { useStore.setState(before, true) }
})

test('road tool width ticks map 1 tick = 1 lane per direction and expose auto-fixtures toggle', async () => {
  const { placementPreviewKey } = await import('../src/app/store/catalog.ts')
  const { adoptPickedModule } = await import('../src/app/tools/PickTool.ts')
  const { settingsFor } = await import('../src/unity-ui/toolAdapter.ts')
  const { dimensionSelection } = await import('../src/app/rail/shared/dimensionSelection.ts')
  const before = useStore.getState()
  try {
    useStore.setState({ tool: 'module', moduleType: 'road', roadDirection: 'two-way', roadWidth: 6, roadAutoFixtures: true })

    // Two-way: 4 ticks = 6, 12, 18, 24 m (2, 4, 6, 8 lanes total).
    const twoWayWidths = []
    for (let i = 0; i < 4; i++) {
      const s = useStore.getState()
      twoWayWidths.push(s.roadWidth)
      assert.deepEqual(dimensionSelection('width', 'road', s), { selected: i, count: 4 })
      s.cycleRoadWidth()
    }
    assert.deepEqual(twoWayWidths, [6, 12, 18, 24])
    assert.equal(useStore.getState().roadWidth, 6)

    // Toggling to one-way preserves tick index (0 -> 3 m = 1 lane) and cycles 3, 6, 9, 12 m.
    useStore.getState().toggleRoadDirection()
    assert.equal(useStore.getState().roadDirection, 'one-way')
    assert.equal(useStore.getState().roadWidth, 3)
    const oneWayWidths = []
    for (let i = 0; i < 4; i++) {
      const s = useStore.getState()
      oneWayWidths.push(s.roadWidth)
      assert.deepEqual(dimensionSelection('width', 'road', s), { selected: i, count: 4 })
      assert.equal(settingsFor(s).roadWidth, s.roadWidth)
      s.cycleRoadWidth()
    }
    assert.deepEqual(oneWayWidths, [3, 6, 9, 12])

    // Toggling back to two-way from tick 2 (9 m) maps to tick 2 (18 m).
    useStore.setState({ roadDirection: 'one-way', roadWidth: 9 })
    useStore.getState().toggleRoadDirection()
    assert.equal(useStore.getState().roadDirection, 'two-way')
    assert.equal(useStore.getState().roadWidth, 18)

    // Auto-fixtures toggle defaults on, exposes a style tile, updates preview key + Unity settings, and round-trips via pick/Esc.
    const onAttrs = moduleBuilderAttributes('road', useStore.getState())
    assert.deepEqual(onAttrs.map(a => a.kind), ['rotation', 'width', 'direction', 'style', 'style'])
    assert.deepEqual(onAttrs.map(a => a.shortcut), ['R', 'Tab', 'Shift+Tab', undefined, undefined])
    assert.equal(onAttrs[3].visual, 'road-fixtures')
    assert.equal(onAttrs[3].label, '路灯信号 开')
    assert.equal(onAttrs[4].label, '无辅道')
    assert.equal(settingsFor(useStore.getState()).roadAutoFixtures, true)
    assert.equal(settingsFor(useStore.getState()).roadRoadside, 'none')
    const keyOn = placementPreviewKey(useStore.getState())

    onAttrs[3].activate()
    assert.equal(useStore.getState().roadAutoFixtures, false)
    assert.equal(moduleBuilderAttributes('road', useStore.getState())[3].label, '路灯信号 关')
    assert.equal(settingsFor(useStore.getState()).roadAutoFixtures, false)
    assert.notEqual(placementPreviewKey(useStore.getState()), keyOn)

    // Roadside mode cycles 无辅道 -> 非机动车道 -> 路边停车 -> 无辅道.
    const keyRoadside = placementPreviewKey(useStore.getState())
    onAttrs[4].activate()
    assert.equal(useStore.getState().roadRoadside, 'bike-lane')
    assert.equal(moduleBuilderAttributes('road', useStore.getState())[4].label, '非机动车道')
    assert.equal(settingsFor(useStore.getState()).roadRoadside, 'bike-lane')
    assert.notEqual(placementPreviewKey(useStore.getState()), keyRoadside)
    moduleBuilderAttributes('road', useStore.getState())[4].activate()
    assert.equal(useStore.getState().roadRoadside, 'parking')
    assert.equal(moduleBuilderAttributes('road', useStore.getState())[4].label, '路边停车')
    moduleBuilderAttributes('road', useStore.getState())[4].activate()
    assert.equal(useStore.getState().roadRoadside, 'none')

    // Eyedropper adopts width, direction, and autoFixtures, and Esc restores prior values.
    useStore.setState({ roadDirection: 'two-way', roadWidth: 12, roadAutoFixtures: true })
    adoptPickedModule({ id: 'road-picked', type: 'road', x: 0, y: 0, z: 0, w: 9, d: 30, rot: 0, cfg: { direction: 'one-way', autoFixtures: false } })
    assert.equal(useStore.getState().roadDirection, 'one-way')
    assert.equal(useStore.getState().roadWidth, 9)
    assert.equal(useStore.getState().roadAutoFixtures, false)
    useStore.getState().cancelPick()
    assert.equal(useStore.getState().roadDirection, 'two-way')
    assert.equal(useStore.getState().roadWidth, 12)
    assert.equal(useStore.getState().roadAutoFixtures, true)
  } finally { useStore.setState(before, true) }
})
