import test from 'node:test'
import assert from 'node:assert/strict'
import { createModule, toState } from '../src/build/model.ts'
import { useStore } from '../src/app/store.ts'
import { DeleteTool } from '../src/app/tools/DeleteTool.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { LONG_PRESS_MS } from '../src/app/tools/geometry/pointer.ts'
import { liftExtendedDown, liftExtendedUp, liftModule, liftWithDoorSide } from '../src/sim/lifts.ts'

function setup() {
  const z = -4
  const cells = Array.from({ length: 6 }, (_, x) => Array.from({ length: 6 }, (_, y) => ({ x, y, z, fill: 'solid' }))).flat()
  useStore.setState({
    tool: 'delete',
    station: toState({ name: 'dig', seed: 1, cells, modules: [], lines: [] }),
    past: [], future: [], selected: null,
  })
  const previews = []
  const scene = {
    setGhost: (ghost) => previews.push(ghost),
    setModulePreview() {}, setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
    // The level slice: a piece on a hidden storey is invisible, so it is neither
    // picked nor resolved from the cell (the state below is flipped per test).
    isModuleVisible: () => false,
  }
  const ctx = {
    scene: () => scene,
    drag: { current: null },
    pickModule: () => null,
    solids: () => new Set(useStore.getState().station.cells.filter((c) => c.fill === 'solid').map((c) => `${c.x},${c.y},${c.z}`)),
    showMeasure() {}, clearMeasure() {},
  }
  const event = (x, y, shiftKey = false) => ({
    clientX: x * 20, clientY: y * 20, button: 0, buttons: 1, shiftKey,
    hit: { cell: [x, y, -4], place: [x, y, -3], solid: true, point: [x + 0.5, y + 0.5] },
    preventDefault() {},
  })
  return { tool: new DeleteTool(ctx), drag: ctx.drag, previews, event, scene }
}

for (const type of ['cctv', 'cctv-ptz', 'cctv-dome', 'clock', 'light-rectangular', 'light-circular', 'vent', 'sign-ceiling', 'monitor-ceiling']) {
  test(`floor triangle deletion does not snap to overhead ${type}; direct surface hits still delete it`, () => {
    const before = useStore.getState()
    try {
      const fixture = setup()
      const hung = createModule(type, 1, 1, -4, 'overhead')
      assert.ok(hung)
      const station = useStore.getState().station
      const cells = station.cells.map(c => c.x === 1 && c.y === 1 ? { ...c, tags: ['tri-upper:w'] } : c)
      useStore.setState({ station: { ...station, cells, modules: [hung] } })
      fixture.scene.isModuleVisible = () => true
      let preview
      fixture.scene.setModulePreview = value => { preview = value }
      fixture.scene.pickModuleHit = () => null
      const event = fixture.event(1, 1)
      fixture.tool.onMove(event)
      assert.equal(preview, null, 'hover keeps the floor triangle targeted')
      fixture.tool.onDown(event)
      assert.equal(fixture.drag.current.modules, undefined)
      fixture.tool.onUp(event)
      assert.equal(useStore.getState().station.cells.some(c => c.x === 1 && c.y === 1), false)
      assert.equal(useStore.getState().past.length, 1)
      useStore.getState().undo()
      assert.deepEqual(useStore.getState().station.cells.find(c => c.x === 1 && c.y === 1).tags, ['tri-upper:w'])
      fixture.scene.pickModuleHit = () => ({ moduleId: hung.id, point: [1.5, 1.5, 0] })
      fixture.tool.onMove(event)
      assert.equal(preview.id, hung.id)
      fixture.tool.onDown(event)
      assert.equal(fixture.drag.current.decorLine, true)
      assert.equal(fixture.drag.current.lineRemoveId, hung.id)
      fixture.tool.onUp(event)
      assert.equal(useStore.getState().station.modules.length, 0)
      assert.ok(useStore.getState().station.cells.some(c => c.x === 1 && c.y === 1))
    } finally { useStore.setState(before) }
  })
}

test('block deletion previews and commits a rectangle, while Shift keeps the drag diagonal', () => {
  const before = useStore.getState()
  try {
    const rectangle = setup()
    rectangle.tool.onDown(rectangle.event(1, 1))
    rectangle.drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
    rectangle.tool.onMove(rectangle.event(3, 3))
    assert.equal(rectangle.previews.at(-1).length, 9, 'the preview shows all cells in the rectangle')
    rectangle.tool.onUp(rectangle.event(3, 3))
    assert.equal(useStore.getState().station.cells.filter((c) => c.fill === 'solid').length, 27)

    const diagonal = setup()
    diagonal.tool.onDown(diagonal.event(1, 1, true))
    diagonal.drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
    diagonal.tool.onMove(diagonal.event(3, 3, true))
    assert.equal(diagonal.previews.at(-1).length, 3, 'Shift previews only the diagonal line')
    diagonal.tool.onUp(diagonal.event(3, 3, true))
    const remaining = useStore.getState().station.cells.filter((c) => c.fill === 'solid')
    assert.equal(remaining.length, 33)
    assert.deepEqual(remaining.some((c) => c.x === 2 && c.y === 1), true, 'off-line rectangle cells stay solid')
    assert.equal(useStore.getState().past.length, 1, 'the complete drag is one undo step')
  } finally {
    useStore.setState(before)
  }
})

test('a delete rectangle may empty the station: no minimum block count', () => {
  const before = useStore.getState()
  try {
    const fixture = setup()
    fixture.tool.onDown(fixture.event(0, 0))
    fixture.drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
    fixture.tool.onMove(fixture.event(5, 5))
    fixture.tool.onUp(fixture.event(5, 5))
    const state = useStore.getState()
    assert.deepEqual(state.station.cells, [], 'the last block is removable; the station may be emptied')
    assert.equal(state.notice, null, 'the release is not refused with a minimum-count notice')
    assert.equal(state.past.length, 1, 'the whole teardown is one undo step')
  } finally {
    useStore.setState(before)
  }
})

test('delete starts a block deletion when the module on the cell is hidden by the level slice', () => {
  const before = useStore.getState()
  try {
    const fixture = setup()
    const hidden = createModule('tvm', 1, 1, -4, 'hidden-tvm')
    useStore.setState({ station: { ...useStore.getState().station, modules: [hidden] } })
    fixture.tool.onDown(fixture.event(1, 1))
    assert.equal(fixture.drag.current.modules, undefined, 'the pointer starts a floor deletion, not a module deletion')
    // The same press with the piece visible resolves it from the cell the pointer
    // is on: the fallback exists, and the slice is what gates it.
    fixture.drag.current = null
    fixture.scene.isModuleVisible = () => true
    fixture.tool.onDown(fixture.event(1, 1))
    assert.equal(fixture.drag.current.decorLine, true)
    assert.equal(fixture.drag.current.lineRemoveId, 'hidden-tvm')
  } finally { useStore.setState(before) }
})

test('deleting a pointed top or bottom lift extension trims only that interval', () => {
  const before = useStore.getState()
  try {
    for (const [end, point, expectedFrom, expectedTo, expectedRises] of [
      ['top', [1.5, 1.5, 7], -3, 5, [3, 5]],
      ['bottom', [1.5, 1.5, -1], 0, 9, [5, 4]],
    ]) {
      const fixture = setup()
      let lift = liftModule({ x: 1, y: 1, z: 0 }, 0, `lift-${end}`, 5)
      lift = liftExtendedDown(lift, 3)
      lift = liftExtendedUp(lift, 4)
      lift = liftWithDoorSide(lift, -3, 'back')
      lift = liftWithDoorSide(lift, 5, 'both')
      useStore.setState({ station: { ...useStore.getState().station, modules: [lift] } })
      fixture.scene.pickModuleHit = () => ({ moduleId: lift.id, point })
      fixture.scene.isModuleVisible = () => true
      fixture.tool.onDown(fixture.event(1, 1))
      fixture.tool.onUp(fixture.event(1, 1))

      const kept = useStore.getState().station.modules.find((m) => m.id === lift.id)
      assert.ok(kept, `${end} extension leaves the shaft module in place`)
      assert.equal(kept.from.z, expectedFrom)
      assert.equal(kept.to.z, expectedTo)
      assert.deepEqual(kept.cfg.rises, expectedRises)
      assert.equal(useStore.getState().past.length, 1, 'trimming is one undoable edit')
      if (end === 'bottom') assert.equal(kept.cfg.doors?.['-3'], undefined, 'the removed bottom landing door is discarded')
      if (end === 'top') assert.equal(kept.cfg.doors?.['5'], undefined, 'the removed top landing door is discarded')
      useStore.setState(before)
    }
  } finally { useStore.setState(before) }
})

test('deleting the base or an interior lift interval still removes the whole shaft', () => {
  const before = useStore.getState()
  try {
    for (const point of [[1.5, 1.5, 2], [1.5, 1.5, 7]]) {
      const fixture = setup()
      let lift = liftModule({ x: 1, y: 1, z: 0 }, 0, 'lift-whole', 5)
      lift = liftExtendedDown(lift, 3)
      lift = liftExtendedUp(lift, 4)
      lift = liftExtendedUp(lift, 6)
      useStore.setState({ station: { ...useStore.getState().station, modules: [lift] } })
      fixture.scene.pickModuleHit = () => ({ moduleId: lift.id, point })
      fixture.scene.isModuleVisible = () => true
      fixture.tool.onDown(fixture.event(1, 1))
      fixture.tool.onUp(fixture.event(1, 1))
      assert.equal(useStore.getState().station.modules.some((m) => m.id === lift.id), false)
      assert.equal(useStore.getState().past.length, 1)
      useStore.setState(before)
    }
  } finally { useStore.setState(before) }
})

/** A paved street: six 人行道 tiles in a row, a 树木 two cells off the row. */
function paving() {
  const z = 0
  const cells = Array.from({ length: 9 }, (_, x) => Array.from({ length: 9 }, (_, y) => ({ x, y, z, fill: 'solid' }))).flat()
  const modules = []
  for (let x = 1; x <= 6; x++) modules.push(createModule('sidewalk', x, 2, z, `sidewalk-${x}`))
  modules.push(createModule('tree', 5, 5, z, 'tree-1'))
  useStore.setState({
    tool: 'delete',
    moduleType: 'sidewalk',
    station: toState({ name: 'paved', seed: 1, cells, modules, lines: [] }),
    past: [], future: [], selected: null, notice: '',
  })
  const previews = []
  const scene = {
    setGhost() {}, setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
    setModulePreview: (mods, blocked) => previews.push({
      ids: (Array.isArray(mods) ? mods : mods ? [mods] : []).map((m) => m.id),
      blocked,
    }),
  }
  const ref = (current = null) => ({ current })
  const drag = ref()
  // The scene pick is what the pointer's ray resolved; the cell under it is the
  // event's own `hit.cell`, exactly as the viewport computes them.
  const pick = { current: null }
  const ctx = {
    scene: () => scene,
    drag,
    hover: ref(),
    pickModule: () => pick.current,
    facing: () => undefined,
    solids: () => new Set(useStore.getState().station.cells.map((c) => `${c.x},${c.y},${c.z}`)),
    showMeasure() {}, clearMeasure() {},
  }
  const event = (x, y, button = 0) => ({
    clientX: x * 20, clientY: y * 20, button, buttons: button === 2 ? 2 : 1, shiftKey: false,
    hit: { cell: [x, y, z], place: [x, y, z + 1], solid: true, point: [x + 0.5, y + 0.5] },
    preventDefault() {},
  })
  const tileIds = () => useStore.getState().station.modules.filter((m) => m.type === 'sidewalk').map((m) => m.id)
  const voids = () => useStore.getState().station.cells.filter((c) => c.fill === 'void').length
  return { ctx, drag, previews, event, pick, tileIds, voids, deleteTool: new DeleteTool(ctx), tileTool: new EquipmentTool(ctx) }
}

test('Tanwei D roof hit wins over the road terrain behind it in hover and deletion', () => {
  const before = useStore.getState()
  try {
    const fixture = paving()
    const roof = { ...createModule('roof', 33, 45, 9, 'roof-898'), cfg: { plateSnap: 'lower', finish: 'ceil.steel' } }
    const road = createModule('road', 33, 50, 0, 'road-behind')
    useStore.setState({ station: { ...useStore.getState().station, modules: [road, roof] } })
    fixture.pick.current = roof.id
    const event = fixture.event(33, 50)
    event.hit.cell = [33, 50, 0]
    event.hit.place = [33, 50, 1]
    fixture.deleteTool.onMove(event)
    assert.deepEqual(fixture.previews.at(-1).ids, [roof.id])
    fixture.deleteTool.onDown(event)
    assert.deepEqual(fixture.drag.current.anchor, [33, 45, 9])
    fixture.deleteTool.onUp(event)
    assert.deepEqual(useStore.getState().station.modules.map(m => m.id), [road.id])
    assert.equal(useStore.getState().past.length, 1)
  } finally { useStore.setState(before) }
})

test('删除 (B) deletes the 人行道 tile under the pointer when the ray lands on a tree beyond it', () => {
  const before = useStore.getState()
  try {
    // The pointer is on the paving at (2,2); the ray crosses the 树木's canopy,
    // which stands two cells away — the canopy must not steal the delete.
    const fixture = paving()
    fixture.pick.current = 'tree-1'
    fixture.deleteTool.onDown(fixture.event(2, 2))
    fixture.deleteTool.onUp(fixture.event(2, 2))
    const ids = useStore.getState().station.modules.map((m) => m.id)
    assert.ok(!ids.includes('sidewalk-2'), 'the pointed tile is the piece B removes')
    assert.ok(ids.includes('tree-1'), 'the tree the ray crossed is left standing')
    assert.equal(fixture.voids(), 0, 'a piece under the pointer is never dug away')
    assert.equal(useStore.getState().past.length, 1)
  } finally { useStore.setState(before) }
})

test('删除 (B) removes a paved tile the ray missed instead of digging the ground under it', () => {
  const before = useStore.getState()
  try {
    const fixture = paving()
    fixture.pick.current = null
    fixture.deleteTool.onMove(fixture.event(2, 2))
    const ghost = fixture.previews.at(-1)
    assert.equal(ghost.ids.join(), 'sidewalk-2', 'the ghost is the tile, not the floor block')
    assert.equal(ghost.blocked, true, 'and it wears the delete tool’s red treatment')
    fixture.deleteTool.onDown(fixture.event(2, 2))
    fixture.deleteTool.onUp(fixture.event(2, 2))
    assert.ok(!fixture.tileIds().includes('sidewalk-2'))
    assert.equal(fixture.voids(), 0, 'no hole is cut where the paving stood')
    assert.equal(useStore.getState().station.cells.length, 81, 'the street keeps every block')
  } finally { useStore.setState(before) }
})

test('删除 (B) and the tile tool right-click tear paving down identically, drag and tap alike', () => {
  const before = useStore.getState()
  try {
    for (const [label, dragIt] of [['tap', false], ['run', true]]) {
      const shape = () => useStore.getState().station.modules.map((m) => `${m.id}@${m.x},${m.y},${m.z}`).join('|')

      const viaB = paving()
      viaB.pick.current = 'tree-1'
      viaB.deleteTool.onDown(viaB.event(1, 2))
      if (dragIt) viaB.deleteTool.onMove(viaB.event(6, 2))
      viaB.deleteTool.onUp(viaB.event(6, 2))
      const underB = shape()
      const undoB = useStore.getState().past.length

      // The same press as the armed 人行道 tool's right-click: the reference the
      // delete tool has to match, cell for cell and commit for commit.
      const viaClick = paving()
      viaClick.pick.current = 'tree-1'
      viaClick.tileTool.onDown(viaClick.event(1, 2, 2))
      if (dragIt) viaClick.tileTool.onMove(viaClick.event(6, 2))
      viaClick.tileTool.onUp(viaClick.event(6, 2))
      const underClick = shape()
      const undoClick = useStore.getState().past.length

      assert.equal(underB, underClick, `${label}: B removes exactly what right-click removes`)
      assert.equal(undoB, undoClick, `${label}: one commit either way`)
      assert.equal(useStore.getState().station.cells.length, 81, `${label}: no street block is touched`)
    }
    assert.equal(useStore.getState().past.length, 1, 'a paved run is one undo step, not one per tile')
  } finally { useStore.setState(before) }
})

test('删除 (B) and EquipmentTool right-click drag-delete identically across all loose equipment and decor including urinal', () => {
  const before = useStore.getState()
  try {
    const z = -4
    const cells = Array.from({ length: 12 }, (_, x) => Array.from({ length: 12 }, (_, y) => ({ x, y, z, fill: 'solid' }))).flat()
    // Representative palette id for every loose equipment/decor family (including urinal, mirror,
    // tunnel-fixture, tree, hanger, pillar, court, sign-bracket, psd-end-cover).
    const palettes = [
      'urinal', 'sink', 'mirror', 'cubicle', 'bench-steel-1', 'shelf', 'desk', 'checkout',
      'gate', 'tvm', 'vending', 'bin', 'extinguisher', 'ac-unit', 'electrical-cabinet',
      'xray-scanner', 'metal-detector', 'floor-mark-boarding', 'psd-end', 'psd-end-cover',
      'guidepost', 'busstop-short', 'vent', 'light-circular', 'tunnel-wall-light',
      'clock', 'cctv', 'billboard-standard', 'glass-1x1', 'door-steel-1', 'calligraphy-kai',
      'linemap-wall', 'monitor-ceiling', 'traffic-light', 'rail-signal', 'tv',
      'sign-ceiling', 'sign-bracket', 'tree', 'hanger-roof', 'pillar-slim', 'court-pickleball',
    ]

    for (const palette of palettes) {
      const makeRun = (toolMode) => {
        const a = createModule(palette, 1, 2, z, 'a')
        const b = createModule(palette, 5, 2, z, 'b')
        const off = createModule(palette, 5, 8, z, 'off')
        assert.ok(a && b && off, `createModule(${palette})`)
        useStore.setState({
          tool: toolMode,
          moduleType: palette,
          station: toState({ name: palette, seed: 1, cells, modules: [a, b, off], lines: [] }),
          past: [], future: [], selected: null, notice: '',
        })
        const drag = { current: null }
        const scene = {
          setGhost() {}, setModulePreview() {}, setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
          isModuleVisible: () => true,
          pickModuleHit: () => ({ moduleId: 'a', point: [1.5, 2.5, z + 0.5] }),
        }
        const ctx = {
          scene: () => scene,
          drag,
          hover: { current: null },
          pickModule: () => 'a',
          facing: () => undefined,
          solids: () => new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)),
          showMeasure() {}, clearMeasure() {},
        }
        const ev = (x, y, button) => ({
          clientX: x * 20, clientY: y * 20, button, buttons: button === 2 ? 2 : 1, shiftKey: false,
          hit: { cell: [x, y, z], place: [x, y, z + 1], solid: true, point: [x + 0.5, y + 0.5, z + 1] },
          preventDefault() {},
        })
        const ctrl = toolMode === 'delete' ? new DeleteTool(ctx) : new EquipmentTool(ctx)
        const btn = toolMode === 'delete' ? 0 : 2
        ctrl.onDown(ev(1, 2, btn))
        assert.equal(drag.current?.decorLine, true, `${palette} (${toolMode}) must arm decorLine drag delete`)
        drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
        ctrl.onMove(ev(5, 2, btn))
        ctrl.onUp(ev(5, 2, btn))
        const st = useStore.getState()
        return {
          ids: st.station.modules.map((m) => m.id),
          past: st.past.length,
          notice: st.notice,
        }
      }

      const viaB = makeRun('delete')
      const viaRight = makeRun('module')
      assert.deepEqual(viaB.ids, ['off'], `${palette}: DeleteTool (B) drag removes row and keeps off-line piece`)
      assert.deepEqual(viaB, viaRight, `${palette}: DeleteTool (B) and right-click drag must be 100% identical`)
      assert.equal(viaB.past, 1, `${palette}: one undo step`)
    }
  } finally { useStore.setState(before) }
})

test('multi-cell drag from second cell, drag-back shrink, and single click on co-located pieces match between B and right-click', () => {
  const before = useStore.getState()
  try {
    const z = -4
    const cells = Array.from({ length: 10 }, (_, x) => Array.from({ length: 10 }, (_, y) => ({ x, y, z, fill: 'solid' }))).flat()

    const run = (toolMode, modules, pickId, downCell, moveCells, upCell) => {
      useStore.setState({
        tool: toolMode,
        moduleType: 'urinal',
        station: toState({ name: 'parity', seed: 1, cells, modules, lines: [] }),
        past: [], future: [], selected: null, notice: '',
      })
      const drag = { current: null }
      const scene = {
        setGhost() {}, setModulePreview() {}, setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
        isModuleVisible: () => true,
        pickModuleHit: () => ({ moduleId: pickId, point: [downCell[0] + 0.5, downCell[1] + 0.5, z + 0.5] }),
      }
      const ctx = {
        scene: () => scene, drag, hover: { current: null }, pickModule: () => pickId, facing: () => undefined,
        solids: () => new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)), showMeasure() {}, clearMeasure() {},
      }
      const ev = (c, button) => ({
        clientX: c[0] * 20, clientY: c[1] * 20, button, buttons: button === 2 ? 2 : 1, shiftKey: false,
        hit: { cell: [c[0], c[1], z], place: [c[0], c[1], z + 1], solid: true, point: [c[0] + 0.5, c[1] + 0.5, z + 1] },
        preventDefault() {},
      })
      const ctrl = toolMode === 'delete' ? new DeleteTool(ctx) : new EquipmentTool(ctx)
      const btn = toolMode === 'delete' ? 0 : 2
      ctrl.onDown(ev(downCell, btn))
      if (moveCells.length > 0) {
        drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
        for (const c of moveCells) ctrl.onMove(ev(c, btn))
      }
      ctrl.onUp(ev(upCell, btn))
      return useStore.getState().station.modules.map((m) => m.id)
    }

    // 1. Multi-cell 2 m bench dragged from its 2nd cell (5, 5) to adjacent piece at (6, 5).
    const multiB = run('delete', [createModule('bench-steel-2', 4, 5, z, 'wide'), createModule('bench-steel-1', 6, 5, z, 'next')], 'wide', [5, 5], [[6, 5]], [6, 5])
    const multiR = run('module', [createModule('bench-steel-2', 4, 5, z, 'wide'), createModule('bench-steel-1', 6, 5, z, 'next')], 'wide', [5, 5], [[6, 5]], [6, 5])
    assert.deepEqual(multiB, [])
    assert.deepEqual(multiB, multiR)

    // 2. Dragging out and returning to anchor shrinks back to only the pressed urinal.
    const shrinkB = run('delete', [createModule('urinal', 1, 2, z, 'u1'), createModule('urinal', 4, 2, z, 'u2')], 'u1', [1, 2], [[4, 2], [1, 2]], [1, 2])
    const shrinkR = run('module', [createModule('urinal', 1, 2, z, 'u1'), createModule('urinal', 4, 2, z, 'u2')], 'u1', [1, 2], [[4, 2], [1, 2]], [1, 2])
    assert.deepEqual(shrinkB, ['u2'])
    assert.deepEqual(shrinkB, shrinkR)

    // 3. Single click on one co-located piece deletes only that piece.
    const singleB = run('delete', [createModule('urinal', 2, 2, z, 'u1'), createModule('mirror', 2, 2, z, 'm1')], 'u1', [2, 2], [], [2, 2])
    const singleR = run('module', [createModule('urinal', 2, 2, z, 'u1'), createModule('mirror', 2, 2, z, 'm1')], 'u1', [2, 2], [], [2, 2])
    assert.deepEqual(singleB, ['m1'])
    assert.deepEqual(singleB, singleR)
  } finally { useStore.setState(before) }
})

test('fence right-drag previews red 3D models and deletes immediately on move without LONG_PRESS_MS', () => {
  const before = useStore.getState()
  try {
    const z = 0
    const cells = Array.from({ length: 8 }, (_, x) => ({ x, y: 0, z, fill: 'solid' }))
    const fences = [1, 2, 3].map((x) => createModule('fence-street-picket', x, 0, z, `f-${x}`, 0))
    useStore.setState({
      tool: 'module',
      moduleType: 'fence-road-hoop',
      station: toState({ name: 'fence-right-drag', seed: 1, cells, modules: fences, lines: [] }),
      past: [], future: [], selected: null, notice: '',
    })
    const drag = { current: null }
    let previewMods = null
    let previewBlocked = false
    let ghostCells = []
    const scene = {
      setGhost: (g) => { ghostCells = g },
      setModulePreview: (m, b) => { previewMods = m; previewBlocked = !!b },
      setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
      isModuleVisible: () => true,
    }
    const ctx = {
      scene: () => scene, drag, hover: { current: null }, pickModule: () => 'f-1',
      solids: () => new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)), showMeasure() {}, clearMeasure() {},
    }
    const tool = new EquipmentTool(ctx)
    const ev = (x) => ({
      clientX: x * 20, clientY: 0, button: 2, buttons: 2, shiftKey: false,
      hit: { cell: [x, 0, z], place: [x, 0, z + 1], solid: true, point: [x + 0.5, 0.5, z + 1] },
      preventDefault() {},
    })
    tool.onDown(ev(1))
    assert.deepEqual(ghostCells, [], 'fence right-down uses 3D model preview, not red cell boxes')
    assert.equal(previewBlocked, true)
    assert.deepEqual(previewMods.map((m) => m.id), ['f-1'])
    // Drag immediately without waiting for LONG_PRESS_MS.
    tool.onMove(ev(3))
    assert.deepEqual(previewMods.map((m) => m.id), ['f-1', 'f-2', 'f-3'])
    tool.onUp(ev(3))
    assert.deepEqual(useStore.getState().station.modules, [])
    assert.equal(useStore.getState().past.length, 1)
  } finally { useStore.setState(before) }
})

test('escalator, walkway, and lift support right-drag same-family sweep and single right-click lift extension trim', () => {
  const before = useStore.getState()
  try {
    const z = 0
    const cells = Array.from({ length: 12 }, (_, x) => Array.from({ length: 12 }, (_, y) => ({ x, y, z, fill: 'solid' }))).flat()
    for (const [palette, modules] of [
      ['escalator', [createModule('escalator', 1, 1, z, 'e-1', 0), createModule('escalator', 3, 1, z, 'e-2', 0), createModule('bench-steel-1', 5, 1, z, 'keep', 0)]],
      ['walkway', [createModule('walkway', 1, 1, z, 'w-1', 0), createModule('walkway', 3, 1, z, 'w-2', 0), createModule('bench-steel-1', 5, 1, z, 'keep', 0)]],
      ['lift', [liftModule({ x: 1, y: 1, z }, 0, 'l-1', 5), liftModule({ x: 4, y: 1, z }, 0, 'l-2', 5), createModule('bench-steel-1', 7, 1, z, 'keep', 0)]],
    ]) {
      useStore.setState({
        tool: 'module',
        moduleType: palette,
        station: toState({ name: `sweep-${palette}`, seed: 1, cells, modules, lines: [] }),
        past: [], future: [], selected: null, notice: '',
      })
      const ids = modules.map((m) => m.id)
      const pickAt = (x) => (x < 50 ? ids[0] : x < 110 ? ids[1] : ids[2])
      const drag = { current: null }
      const scene = {
        setGhost() {}, setModulePreview() {}, setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
        isModuleVisible: () => true,
        pickModule: (cx) => pickAt(cx),
        pickModuleHit: (cx) => ({ moduleId: pickAt(cx), point: [1.5, 1.5, 2] }),
      }
      const ctx = {
        scene: () => scene, drag, hover: { current: null }, pickModule: (cx) => pickAt(cx),
        solids: () => new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)), showMeasure() {}, clearMeasure() {},
      }
      const tool = new EquipmentTool(ctx)
      const ev = (cx) => ({
        clientX: cx, clientY: 10, button: 2, buttons: 2, shiftKey: false,
        hit: { cell: [Math.floor(cx / 20), 1, z], place: [Math.floor(cx / 20), 1, z + 1], solid: true, point: [cx / 20, 1.5, z + 1] },
        preventDefault() {},
      })
      tool.onDown(ev(20))
      assert.deepEqual(drag.current?.modules, [ids[0]], `${palette} right-down arms module sweep`)
      tool.onMove(ev(80))
      tool.onMove(ev(140))
      tool.onUp(ev(140))
      assert.deepEqual(useStore.getState().station.modules.map((m) => m.id), ['keep'], `${palette} right-drag sweeps same-family pieces only`)
      assert.equal(useStore.getState().past.length, 1)
    }

    // Single right-click on an outer lift extension while holding lift trims only that extension.
    let lift = liftModule({ x: 1, y: 1, z: 0 }, 0, 'lift-ext', 5)
    lift = liftExtendedUp(lift, 4)
    useStore.setState({
      tool: 'module',
      moduleType: 'lift',
      station: toState({ name: 'lift-trim', seed: 1, cells, modules: [lift], lines: [] }),
      past: [], future: [], selected: null, notice: '',
    })
    const drag = { current: null }
    const scene = {
      setGhost() {}, setModulePreview() {}, setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
      isModuleVisible: () => true,
      pickModule: () => lift.id,
      pickModuleHit: () => ({ moduleId: lift.id, point: [1.5, 1.5, 7] }),
    }
    const ctx = {
      scene: () => scene, drag, hover: { current: null }, pickModule: () => lift.id,
      solids: () => new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)), showMeasure() {}, clearMeasure() {},
    }
    const tool = new EquipmentTool(ctx)
    const ev = { clientX: 20, clientY: 20, button: 2, buttons: 2, shiftKey: false, hit: { cell: [1, 1, 0], place: [1, 1, 1], solid: true, point: [1.5, 1.5, 7] }, preventDefault() {} }
    tool.onDown(ev)
    tool.onUp(ev)
    const remaining = useStore.getState().station.modules.find((m) => m.id === lift.id)
    assert.ok(remaining, 'single right-click trims outer lift extension instead of deleting whole shaft')
    assert.equal(remaining.to.z, 5)
  } finally { useStore.setState(before) }
})

test('vertical wall face deletion creates a vertical rectangle (and Shift line) on that section plane', () => {
  const before = useStore.getState()
  try {
    // Build a 6-wide × 5-tall south-facing vertical wall at y = 2 (z = 1..5),
    // including a half-wall course at (2, 2, 3), plus a backing layer at y = 3
    // that must stay untouched.
    const cells = []
    for (let x = 0; x < 6; x++) {
      for (let z = 1; z <= 5; z++) {
        cells.push({
          x, y: 2, z, fill: 'solid',
          ...(x === 2 && z === 3 ? { tags: ['wall', 'half-wall:s'] } : {}),
        })
        cells.push({ x, y: 3, z, fill: 'solid' })
      }
    }
    useStore.setState({
      tool: 'delete',
      station: toState({ name: 'wall-rect', seed: 1, cells, modules: [], lines: [] }),
      past: [], future: [], selected: null, notice: '',
    })
    const previews = []
    const measures = []
    let planePick = null
    const scene = {
      setGhost: (ghost) => previews.push(ghost),
      setModulePreview() {}, setFencePreview() {}, setCollisionHighlight() {}, setCursor() {},
      isModuleVisible: () => false,
      pickVerticalPlane: () => planePick,
    }
    const ctx = {
      scene: () => scene,
      drag: { current: null },
      pickModule: () => null,
      solids: () => new Set(useStore.getState().station.cells.filter((c) => c.fill === 'solid').map((c) => `${c.x},${c.y},${c.z}`)),
      showMeasure: (_x, _y, text) => measures.push(text),
      clearMeasure() {},
    }
    const tool = new DeleteTool(ctx)
    const wallEvent = (x, y, z, normal, shiftKey = false, hitPresent = true) => ({
      clientX: x * 20, clientY: (6 - z) * 20, button: 0, buttons: 1, shiftKey,
      hit: hitPresent
        ? { cell: [x, y, z], place: [x + normal[0], y + normal[1], z + normal[2]], solid: true, normal, point: [x + 0.5, y, z + 0.5] }
        : null,
      preventDefault() {},
    })

    // Drag a 3 × 4 vertical rectangle from (1, 2, 5) down to (3, 2, 2) on the south face.
    tool.onDown(wallEvent(1, 2, 5, [0, -1, 0]))
    assert.equal(ctx.drag.current?.verticalFace, 's')
    ctx.drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
    tool.onMove(wallEvent(3, 2, 2, [0, -1, 0]))
    assert.equal(previews.at(-1).length, 12, 'preview covers the 3 × 4 vertical wall rectangle')
    assert.match(measures.at(-1), /3.*4/, 'measure shows vertical rectangle width × height')

    // Dragging off the wall (hit: null) projects onto the vertical plane cleanly.
    planePick = [4, 2, 2]
    tool.onMove(wallEvent(4, 2, 2, [0, -1, 0], false, false))
    assert.equal(previews.at(-1).length, 16, 'off-wall pointer extends the 4 × 4 vertical rectangle via plane projection')

    tool.onUp(wallEvent(4, 2, 2, [0, -1, 0], false, false))
    const remaining = useStore.getState().station.cells
    assert.equal(remaining.filter((c) => c.y === 3).length, 30, 'backing wall layer at y = 3 is untouched')
    assert.equal(remaining.filter((c) => c.y === 2).length, 14, '16 cells removed from y = 2 in one commit')
    assert.equal(remaining.some((c) => c.x === 2 && c.y === 2 && c.z === 3), false, 'half-wall inside vertical rect is removed')
    assert.equal(useStore.getState().past.length, 1, 'whole vertical deletion is one undo frame')

    // Undo restores all 16 cells, then Shift-drag on an east face deletes only a diagonal line.
    useStore.getState().undo()
    assert.equal(useStore.getState().station.cells.length, 60)

    planePick = null
    tool.onDown(wallEvent(5, 2, 5, [1, 0, 0], true))
    assert.equal(ctx.drag.current?.verticalFace, 'e')
    ctx.drag.current.downTime = performance.now() - LONG_PRESS_MS - 1
    tool.onMove(wallEvent(5, 3, 4, [1, 0, 0], true))
    assert.equal(previews.at(-1).length, 2, 'Shift on an east vertical face previews a 2-cell vertical diagonal line')
    tool.onUp(wallEvent(5, 3, 4, [1, 0, 0], true))
    assert.equal(useStore.getState().station.cells.length, 58)
  } finally { useStore.setState(before) }
})
