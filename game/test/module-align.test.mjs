import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  defaultModuleAlign,
  defaultModuleSpanAlign,
  effectiveModuleAlign,
  effectiveModuleSpanAlign,
  moduleAlignDeltaX,
  moduleAlignDeltaY,
  moduleAlignWorldOffset,
  resolveToolModuleAlign,
  resolveToolModuleSpanAlign,
  supportsModuleAlign,
  supportsModuleSpanAlign,
} from '../src/sim/moduleAlign.ts'
import { tactileArmBoxes, tactileArms } from '../src/sim/floorDecor.ts'
import { createModule, toState } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { buildModule } from '../src/render/models.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { placementPreviewKey, useStore } from '../src/app/store.ts'
import { adoptPickedModule } from '../src/app/tools/PickTool.ts'
import { TactileTool } from '../src/app/tools/TactileTool.ts'
import { settingsFor } from '../src/unity-web/toolAdapter.ts'

function dummyCtx(modules = []) {
  if (typeof globalThis.document === 'undefined') {
    globalThis.document = {
      createElement: () => ({
        width: 128,
        height: 128,
        getContext: () => new Proxy({}, {
          get: (_t, p) => p === 'measureText' ? () => ({ width: 10 }) : p === 'createLinearGradient' || p === 'createRadialGradient' ? () => ({ addColorStop: () => {} }) : () => {},
          set: () => true,
        }),
      }),
    }
  }
  const mat = new THREE.MeshStandardMaterial()
  const mats = new Proxy({}, {
    get: (_t, p) => p === 'treeVariantBark' || p === 'treeVariantLeaves' ? Array(12).fill(mat) : mat,
  })
  return {
    mats,
    ads: { material: () => mat, quad: () => new THREE.PlaneGeometry(1, 1) },
    data: { name: 'AlignTest', cells: [], modules, lines: [], cityStyle: 'guangzhou' },
    trackCells: new Set(),
    tvPlate: () => new THREE.Texture(),
    finish: () => mat,
  }
}

function boxOf(mod) {
  const g = buildModule(mod, dummyCtx([mod]))
  assert.ok(g, `expected geometry for ${mod.type}`)
  g.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(g)
}

test('default alignment keeps current positions and omits cfg.align', () => {
  for (const id of ['door-steel-1', 'curtain-wall', 'tvm', 'vending', 'bin', 'extinguisher', 'shelf-dark-tall', 'sink', 'noise-barrier']) {
    assert.equal(supportsModuleAlign(id), true, id)
    assert.equal(defaultModuleAlign(id), 'edge', id)
    const mod = createModule(id, 0, 0, 0, 'm1', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'edge' })
    assert.ok(mod, id)
    assert.equal(mod.cfg.align, undefined, `${id} omits cfg.align when matching default`)
    assert.equal(moduleAlignDeltaY(mod), 0, `${id} has zero delta at default`)
  }
  for (const id of ['bench-steel-1', 'fence', 'gate', 'metal-detector', 'clock', 'sign-ceiling', 'hanger-roof', 'rail-signal', 'tactile-guide', 'tactile-warning', 'tactile-warning-strip', 'tree']) {
    assert.equal(supportsModuleAlign(id), true, id)
    assert.equal(defaultModuleAlign(id), 'center', id)
    const mod = createModule(id, 0, 0, 0, 'm1', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'center' })
    assert.ok(mod, id)
    assert.equal(mod.cfg.align, undefined, `${id} omits cfg.align when matching default`)
    assert.equal(moduleAlignDeltaY(mod), 0, `${id} has zero delta at default`)
  }
})

test('wall-mounted, 9-position, and grid-locked models are excluded from center/edge alignment', () => {
  for (const id of [
    'billboard-wide', 'glass-1x1', 'calligraphy-kai', 'linemap-wall', 'sign-wall', 'sign-bracket',
    'mirror', 'urinal', 'tvm-recharge-wall', 'monitor-wall', 'light-wall', 'light-spot',
    'pillar-slim', 'pillar-thick', 'light-rectangular',
    'sidewalk', 'lawn', 'floor-mark-boarding', 'roof', 'road', 'bridge',
    'stair-straight', 'escalator', 'walkway', 'lift', 'exit', 'psd-end', 'tree-forest',
  ]) {
    assert.equal(supportsModuleAlign(id), false, `${id} should not expose center/edge toggle`)
  }
})

test('switching door and curtain-wall to center and front places them symmetrically across the tile at every rotation', () => {
  for (const id of ['door-steel-1', 'curtain-wall', 'noise-barrier']) {
    for (const rot of [0, 1, 2, 3]) {
      const atEdge = createModule(id, 2, 3, 0, 'e', rot)
      const atCenter = createModule(id, 2, 3, 0, 'c', rot, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'center' })
      const atFront = createModule(id, 2, 3, 0, 'f', rot, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'front' })
      assert.equal(atCenter.cfg.align, 'center')
      assert.equal(atFront.cfg.align, 'front')
      const centerBox = boxOf(atCenter)
      const edgeBox = boxOf(atEdge)
      const frontBox = boxOf(atFront)
      const cx = (centerBox.min.x + centerBox.max.x) / 2
      const cy = (centerBox.min.y + centerBox.max.y) / 2
      assert.ok(Math.abs(cx - 2.5) < 0.02, `${id} rot=${rot} center X=${cx}`)
      assert.ok(Math.abs(cy - 3.5) < 0.02, `${id} rot=${rot} center Y=${cy}`)
      const ex = (edgeBox.min.x + edgeBox.max.x) / 2
      const ey = (edgeBox.min.y + edgeBox.max.y) / 2
      const fx = (frontBox.min.x + frontBox.max.x) / 2
      const fy = (frontBox.min.y + frontBox.max.y) / 2
      const dist = Math.hypot(cx - ex, cy - ey)
      assert.ok(dist > 0.3, `${id} rot=${rot} edge vs center must differ (dist=${dist})`)
      // Front edge mirrors back edge across the tile centre.
      assert.ok(Math.abs((ex + fx) / 2 - cx) < 0.02, `${id} rot=${rot} front/edge X symmetry`)
      assert.ok(Math.abs((ey + fy) / 2 - cy) < 0.02, `${id} rot=${rot} front/edge Y symmetry`)
    }
  }
})

test('switching edge-default equipment (tvm, bin, sink, shelf) to center and front shifts them cleanly', () => {
  for (const id of ['tvm', 'bin', 'sink', 'shelf-dark-tall']) {
    const atEdge = createModule(id, 0, 0, 0, 'e', 0)
    const atCenter = createModule(id, 0, 0, 0, 'c', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'center' })
    const atFront = createModule(id, 0, 0, 0, 'f', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'front' })
    assert.equal(atCenter.cfg.align, 'center')
    assert.equal(atFront.cfg.align, 'front')
    const eBox = boxOf(atEdge)
    const cBox = boxOf(atCenter)
    const fBox = boxOf(atFront)
    const ey = (eBox.min.y + eBox.max.y) / 2
    const cy = (cBox.min.y + cBox.max.y) / 2
    const fy = (fBox.min.y + fBox.max.y) / 2
    assert.ok(Math.abs(cy - 0.5) < 0.02, `${id} centered Y=${cy}`)
    assert.ok(Math.abs((ey + fy) / 2 - 0.5) < 0.02, `${id} front/edge mirror around 0.5 (ey=${ey}, fy=${fy})`)
  }
})

test('switching center-default models (bench, fence, metal-detector, sign-ceiling) to edge and front mirrors cleanly', () => {
  for (const id of ['bench-steel-1', 'fence', 'metal-detector', 'sign-ceiling']) {
    const atCenter = createModule(id, 0, 0, 0, 'c', 0)
    const atEdge = createModule(id, 0, 0, 0, 'e', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'edge' })
    const atFront = createModule(id, 0, 0, 0, 'f', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'front' })
    assert.equal(atEdge.cfg.align, 'edge')
    assert.equal(atFront.cfg.align, 'front')
    const [dx, dy] = moduleAlignWorldOffset(atEdge)
    const [fdx, fdy] = moduleAlignWorldOffset(atFront)
    assert.ok(Math.abs(dx) < 1e-9 && Math.abs(dy) > 0.15, `${id} rot=0 edge shift=${dy}`)
    assert.ok(Math.abs(fdx) < 1e-9 && Math.abs(fdy + dy) < 1e-9, `${id} rot=0 front shift=${fdy} vs -${dy}`)
    const cBox = boxOf(atCenter)
    const eBox = boxOf(atEdge)
    const fBox = boxOf(atFront)
    const shift = ((eBox.min.y + eBox.max.y) / 2) - ((cBox.min.y + cBox.max.y) / 2)
    const frontShift = ((fBox.min.y + fBox.max.y) / 2) - ((cBox.min.y + cBox.max.y) / 2)
    assert.ok(Math.abs(shift - dy) < 0.01, `${id} box shift ${shift} matches delta ${dy}`)
    assert.ok(Math.abs(frontShift - fdy) < 0.01, `${id} front box shift ${frontShift} matches delta ${fdy}`)
  }
})

test('ToolSlice, preview keys, PickTool, toolAdapter, and save/load preserve moduleAlign', () => {
  const before = useStore.getState()
  try {
    useStore.getState().setModuleType('door-steel-1')
    assert.equal(useStore.getState().moduleAlign, 'default')
    assert.equal(resolveToolModuleAlign('door-steel-1', useStore.getState().moduleAlign), 'edge')

    const keyBefore = placementPreviewKey(useStore.getState())
    useStore.getState().toggleModuleAlign()
    assert.equal(useStore.getState().moduleAlign, 'front')
    assert.notEqual(placementPreviewKey(useStore.getState()), keyBefore)
    assert.equal(settingsFor(useStore.getState()).moduleAlign, 'front')

    useStore.getState().toggleModuleAlign()
    assert.equal(useStore.getState().moduleAlign, 'center')
    assert.equal(settingsFor(useStore.getState()).moduleAlign, 'center')

    useStore.getState().toggleModuleAlign()
    assert.equal(useStore.getState().moduleAlign, 'edge')

    // Switching to another model resets to that model's default position.
    useStore.getState().setModuleType('bench-steel-1')
    assert.equal(useStore.getState().moduleAlign, 'default')
    assert.equal(resolveToolModuleAlign('bench-steel-1', useStore.getState().moduleAlign), 'center')
    useStore.getState().toggleModuleAlign()
    assert.equal(useStore.getState().moduleAlign, 'edge')
    useStore.getState().toggleModuleAlign()
    assert.equal(useStore.getState().moduleAlign, 'front')
    useStore.getState().toggleModuleAlign()
    assert.equal(useStore.getState().moduleAlign, 'center')

    // Ghost key distinguishes center, edge, and front.
    const centeredDoor = createModule('door-steel-1', 0, 0, 0, 'd1', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'center' })
    const edgeDoor = createModule('door-steel-1', 0, 0, 0, 'd2', 0)
    const frontDoor = createModule('door-steel-1', 0, 0, 0, 'd3', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'front' })
    assert.notEqual(moduleGhostKey(centeredDoor), moduleGhostKey(edgeDoor))
    assert.notEqual(moduleGhostKey(frontDoor), moduleGhostKey(edgeDoor))
    assert.notEqual(moduleGhostKey(frontDoor), moduleGhostKey(centeredDoor))

    // PickTool adopts alignment and cancelPick restores prior state.
    useStore.setState({ tool: 'pick', moduleType: 'bench-steel-1', moduleAlign: 'default' })
    adoptPickedModule(frontDoor, { select: false, notify: false })
    assert.equal(useStore.getState().moduleType, 'door-steel-1')
    assert.equal(useStore.getState().moduleAlign, 'front')
    useStore.getState().cancelPick()
    assert.equal(useStore.getState().moduleType, 'bench-steel-1')
    assert.equal(useStore.getState().moduleAlign, 'default')

    // Save/load round-trip preserves cfg.align and keeps legacy saves at default.
    const state = toState({ name: 'AlignSave', seed: 1, cells: [], modules: [centeredDoor, edgeDoor, frontDoor], lines: [] })
    const restored = parse(serialize(state))
    assert.equal(effectiveModuleAlign(restored.state.modules[0]), 'center')
    assert.equal(restored.state.modules[0].cfg.align, 'center')
    assert.equal(effectiveModuleAlign(restored.state.modules[1]), 'edge')
    assert.equal(restored.state.modules[1].cfg.align, undefined)
    assert.equal(effectiveModuleAlign(restored.state.modules[2]), 'front')
    assert.equal(restored.state.modules[2].cfg.align, 'front')
  } finally {
    useStore.setState(before, true)
  }
})

test('tactile supports center/edge/front alignment and snaps strictly within the same mode', () => {
  const centerWarn = createModule('tactile-warning', 0, 0, 0, 'cw', 0)
  const centerGuide = createModule('tactile-guide', 1, 0, 0, 'cg', 0)
  const edgeWarn = createModule('tactile-warning', 0, 0, 0, 'ew', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'edge' })
  const edgeGuideEast = createModule('tactile-guide', 1, 0, 0, 'ege', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'edge' })
  const edgeGuideOpp = createModule('tactile-guide', 1, 0, 0, 'ego', 2, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'edge' })
  const edgeGuideSouthWest = createModule('tactile-guide', 0, -1, 0, 'egsw', 1, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'edge' })
  const frontWarn = createModule('tactile-warning', 0, 0, 0, 'fw', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'front' })
  const frontGuideEast = createModule('tactile-guide', 1, 0, 0, 'fge', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'front' })

  // Edge mode shifts flush to the +Y tile edge (y in [0.55, 1.00]); front mode shifts flush to -Y (y in [0.00, 0.45]).
  const edgeBox = boxOf(edgeGuideEast)
  assert.ok(Math.abs(edgeBox.min.y - 0.55) < 0.01 && Math.abs(edgeBox.max.y - 1.0) < 0.01)
  const frontBox = boxOf(frontGuideEast)
  assert.ok(Math.abs(frontBox.min.y - 0.0) < 0.01 && Math.abs(frontBox.max.y - 0.45) < 0.01)

  // Center snaps to center, never to edge or front.
  assert.deepEqual(tactileArms(centerWarn, [centerWarn, centerGuide]), [[1, 0]])
  assert.deepEqual(tactileArms(centerWarn, [centerWarn, edgeGuideEast]), [])
  assert.deepEqual(tactileArms(centerWarn, [centerWarn, frontGuideEast]), [])

  // Edge snaps to edge on the same edge, never to center or opposite edge.
  assert.deepEqual(tactileArms(edgeWarn, [edgeWarn, centerGuide]), [])
  assert.deepEqual(tactileArms(edgeWarn, [edgeWarn, edgeGuideOpp]), [])
  assert.deepEqual(tactileArms(edgeWarn, [edgeWarn, frontGuideEast]), [])
  assert.deepEqual(tactileArms(edgeWarn, [edgeWarn, edgeGuideEast]), [[1, 0]])

  // Front snaps to front on the same edge and to a 180-deg rotated edge tile on that same physical edge.
  assert.deepEqual(tactileArms(frontWarn, [frontWarn, frontGuideEast]), [[1, 0]])
  assert.deepEqual(tactileArms(frontWarn, [frontWarn, edgeGuideOpp]), [[1, 0]])
  assert.deepEqual(tactileArms(frontWarn, [frontWarn, edgeGuideEast]), [])

  // Edge 90-degree L-corner bridges flush to perpendicular West-edge run on South neighbour.
  const lArms = tactileArmBoxes(edgeWarn, [edgeWarn, edgeGuideEast, edgeGuideSouthWest])
  assert.equal(lArms.length, 2)
  const southArm = lArms.find((a) => a.dy === -1)
  assert.ok(southArm)
  assert.ok(Math.abs(southArm.cx - (-0.275)) < 1e-4)
  assert.ok(Math.abs(southArm.sy - 1.0) < 1e-4)
})

test('signs support lateral spanAlign (cell vs seam) independently of center/edge alignment', () => {
  assert.equal(supportsModuleSpanAlign('sign-ceiling'), true)
  assert.equal(supportsModuleSpanAlign('sign-wall'), true)
  assert.equal(supportsModuleSpanAlign('sign-bracket'), false)
  assert.equal(supportsModuleSpanAlign('bench-steel-1'), false)
  assert.equal(defaultModuleSpanAlign('sign-ceiling'), 'cell')

  // Default cell alignment omits cfg.spanAlign and produces zero local-X shift.
  const cellSign = createModule('sign-ceiling', 2, 3, 0, 's0', 0, undefined, 'up', 'lane', [], undefined, { moduleSpanAlign: 'cell' })
  assert.equal(cellSign.cfg.spanAlign, undefined)
  assert.equal(moduleAlignDeltaX(cellSign), 0)

  // Seam alignment shifts +0.5 m along local X across all 4 rotations and combines cleanly with edge depth alignment.
  const expectedOffsets = [
    [0.5, 0.42],
    [-0.42, 0.5],
    [-0.5, -0.42],
    [0.42, -0.5],
  ]
  for (let rot = 0; rot < 4; rot++) {
    const base = createModule('sign-ceiling', 2, 3, 0, `sb${rot}`, rot)
    const seamEdge = createModule('sign-ceiling', 2, 3, 0, `se${rot}`, rot, undefined, 'up', 'lane', [], undefined, {
      moduleAlign: 'edge',
      moduleSpanAlign: 'seam',
    })
    assert.equal(seamEdge.cfg.align, 'edge')
    assert.equal(seamEdge.cfg.spanAlign, 'seam')
    assert.equal(moduleAlignDeltaX(seamEdge), 0.5)
    assert.equal(moduleAlignDeltaY(seamEdge), 0.42)
    const [dx, dy] = moduleAlignWorldOffset(seamEdge)
    assert.ok(Math.abs(dx - expectedOffsets[rot][0]) < 1e-9, `rot=${rot} dx=${dx}`)
    assert.ok(Math.abs(dy - expectedOffsets[rot][1]) < 1e-9, `rot=${rot} dy=${dy}`)
    const baseBox = boxOf(base)
    const seamBox = boxOf(seamEdge)
    const shiftX = ((seamBox.min.x + seamBox.max.x) / 2) - ((baseBox.min.x + baseBox.max.x) / 2)
    const shiftY = ((seamBox.min.y + seamBox.max.y) / 2) - ((baseBox.min.y + baseBox.max.y) / 2)
    assert.ok(Math.abs(shiftX - dx) < 0.01, `rot=${rot} box shiftX=${shiftX} vs ${dx}`)
    assert.ok(Math.abs(shiftY - dy) < 0.01, `rot=${rot} box shiftY=${shiftY} vs ${dy}`)
  }

  // Wall sign supports seam shift on flat walls, omits center/edge align, and ignores seam when bound to a booth.
  const wallSeam = createModule('sign-wall', 1, 1, 0, 'sw1', 0, undefined, 'up', 'lane', [], undefined, {
    moduleAlign: 'edge',
    moduleSpanAlign: 'seam',
  })
  assert.equal(wallSeam.cfg.align, undefined)
  assert.equal(wallSeam.cfg.spanAlign, 'seam')
  assert.deepEqual(moduleAlignWorldOffset(wallSeam), [0.5, 0])
  assert.equal(moduleAlignDeltaX({ ...wallSeam, cfg: { ...wallSeam.cfg, boothId: 'b1' } }), 0)

  // Store, preview keys, ghost key, PickTool, toolAdapter, and save/load preserve moduleSpanAlign.
  const before = useStore.getState()
  try {
    useStore.getState().setModuleType('sign-ceiling')
    assert.equal(useStore.getState().moduleSpanAlign, 'default')
    assert.equal(resolveToolModuleSpanAlign('sign-ceiling', useStore.getState().moduleSpanAlign), 'cell')

    const keyBefore = placementPreviewKey(useStore.getState())
    useStore.getState().toggleModuleSpanAlign()
    assert.equal(useStore.getState().moduleSpanAlign, 'seam')
    assert.notEqual(placementPreviewKey(useStore.getState()), keyBefore)
    assert.equal(settingsFor(useStore.getState()).moduleSpanAlign, 'seam')

    const seamSign = createModule('sign-ceiling', 0, 0, 0, 'sc1', 0, undefined, 'up', 'lane', [], undefined, { moduleSpanAlign: 'seam' })
    assert.notEqual(moduleGhostKey(seamSign), moduleGhostKey(cellSign))

    useStore.setState({ tool: 'pick', moduleType: 'bench-steel-1', moduleSpanAlign: 'default' })
    adoptPickedModule(seamSign, { select: false, notify: false })
    assert.equal(useStore.getState().moduleType, 'sign-ceiling')
    assert.equal(useStore.getState().moduleSpanAlign, 'seam')
    useStore.getState().cancelPick()
    assert.equal(useStore.getState().moduleType, 'bench-steel-1')
    assert.equal(useStore.getState().moduleSpanAlign, 'default')

    const state = toState({ name: 'SpanAlignSave', seed: 1, cells: [], modules: [seamSign, cellSign], lines: [] })
    const restored = parse(serialize(state))
    assert.equal(effectiveModuleSpanAlign(restored.state.modules[0]), 'seam')
    assert.equal(restored.state.modules[0].cfg.spanAlign, 'seam')
    assert.equal(effectiveModuleSpanAlign(restored.state.modules[1]), 'cell')
    assert.equal(restored.state.modules[1].cfg.spanAlign, undefined)
  } finally {
    useStore.setState(before, true)
  }
})

test('TactileTool reflects all four rotations in single-cell hover preview', () => {
  const before = useStore.getState()
  try {
    const station = toState({ name: 'TactileRot', seed: 1, cells: [{ x: 2, y: 3, z: 0, s: 1 }], modules: [], lines: [] })
    useStore.setState({ tool: 'module', moduleType: 'tactile-guide', moduleRot: 0, moduleAlign: 'edge', station })
    let lastPreview = null
    const scene = {
      setGhost: () => {},
      setModulePreview: (mods) => { lastPreview = mods },
      setCollisionHighlight: () => {},
      setCursor: () => {},
    }
    const ctx = {
      scene: () => scene,
      hover: { current: null },
      drag: { current: null },
      showMeasure: () => {},
      hideMeasure: () => {},
    }
    const tool = new TactileTool(ctx)
    tool.onMove({ hit: { cell: [2, 3, 0], place: [2, 3, 1], solid: true }, clientX: 0, clientY: 0, button: 0, preventDefault: () => {} })
    for (const rot of [0, 3, 2, 1]) {
      useStore.getState().setModuleRot(rot)
      tool.refreshHover()
      assert.equal(Array.isArray(lastPreview) && lastPreview.length, 1, `rot=${rot}`)
      assert.equal(lastPreview[0].rot, rot, `preview rot should match moduleRot=${rot}`)
      assert.equal(lastPreview[0].cfg.align, 'edge', `preview align should stay edge for rot=${rot}`)
    }
  } finally {
    useStore.setState(before, true)
  }
})
