import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  defaultModuleAlign,
  effectiveModuleAlign,
  moduleAlignDeltaY,
  moduleAlignWorldOffset,
  resolveToolModuleAlign,
  supportsModuleAlign,
} from '../src/sim/moduleAlign.ts'
import { createModule, toState } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { buildModule } from '../src/render/models.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { placementPreviewKey, useStore } from '../src/app/store.ts'
import { adoptPickedModule } from '../src/app/tools/PickTool.ts'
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
  for (const id of ['bench-steel-1', 'fence', 'gate', 'metal-detector', 'clock', 'sign-ceiling', 'hanger-roof', 'rail-signal', 'tree']) {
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
    'sidewalk', 'lawn', 'tactile-guide', 'floor-mark-boarding', 'roof', 'road', 'bridge',
    'stair-straight', 'escalator', 'walkway', 'lift', 'exit', 'psd-end', 'tree-forest',
  ]) {
    assert.equal(supportsModuleAlign(id), false, `${id} should not expose center/edge toggle`)
  }
})

test('switching door and curtain-wall to center puts their geometry dead center in the tile at every rotation', () => {
  for (const id of ['door-steel-1', 'curtain-wall', 'noise-barrier']) {
    for (const rot of [0, 1, 2, 3]) {
      const atEdge = createModule(id, 2, 3, 0, 'e', rot)
      const atCenter = createModule(id, 2, 3, 0, 'c', rot, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'center' })
      assert.equal(atCenter.cfg.align, 'center')
      const centerBox = boxOf(atCenter)
      const edgeBox = boxOf(atEdge)
      const cx = (centerBox.min.x + centerBox.max.x) / 2
      const cy = (centerBox.min.y + centerBox.max.y) / 2
      assert.ok(Math.abs(cx - 2.5) < 0.02, `${id} rot=${rot} center X=${cx}`)
      assert.ok(Math.abs(cy - 3.5) < 0.02, `${id} rot=${rot} center Y=${cy}`)
      const ex = (edgeBox.min.x + edgeBox.max.x) / 2
      const ey = (edgeBox.min.y + edgeBox.max.y) / 2
      const dist = Math.hypot(cx - ex, cy - ey)
      assert.ok(dist > 0.3, `${id} rot=${rot} edge vs center must differ (dist=${dist})`)
    }
  }
})

test('switching edge-default equipment (tvm, bin, sink, shelf) to center centers them in the tile', () => {
  for (const id of ['tvm', 'bin', 'sink', 'shelf-dark-tall']) {
    const atCenter = createModule(id, 0, 0, 0, 'c', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'center' })
    assert.equal(atCenter.cfg.align, 'center')
    const box = boxOf(atCenter)
    const cy = (box.min.y + box.max.y) / 2
    assert.ok(Math.abs(cy - 0.5) < 0.02, `${id} centered Y=${cy}`)
  }
})

test('switching center-default models (bench, fence, metal-detector, sign-ceiling) to edge shifts them cleanly', () => {
  for (const id of ['bench-steel-1', 'fence', 'metal-detector', 'sign-ceiling']) {
    const atCenter = createModule(id, 0, 0, 0, 'c', 0)
    const atEdge = createModule(id, 0, 0, 0, 'e', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'edge' })
    assert.equal(atEdge.cfg.align, 'edge')
    const [dx, dy] = moduleAlignWorldOffset(atEdge)
    assert.ok(Math.abs(dx) < 1e-9 && Math.abs(dy) > 0.15, `${id} rot=0 edge shift=${dy}`)
    const cBox = boxOf(atCenter)
    const eBox = boxOf(atEdge)
    const shift = ((eBox.min.y + eBox.max.y) / 2) - ((cBox.min.y + cBox.max.y) / 2)
    assert.ok(Math.abs(shift - dy) < 0.01, `${id} box shift ${shift} matches delta ${dy}`)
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
    assert.equal(useStore.getState().moduleAlign, 'center')
    assert.notEqual(placementPreviewKey(useStore.getState()), keyBefore)
    assert.equal(settingsFor(useStore.getState()).moduleAlign, 'center')

    // Switching to another model resets to that model's default position.
    useStore.getState().setModuleType('bench-steel-1')
    assert.equal(useStore.getState().moduleAlign, 'default')
    assert.equal(resolveToolModuleAlign('bench-steel-1', useStore.getState().moduleAlign), 'center')

    // Ghost key distinguishes center vs edge.
    const centeredDoor = createModule('door-steel-1', 0, 0, 0, 'd1', 0, undefined, 'up', 'lane', [], undefined, { moduleAlign: 'center' })
    const edgeDoor = createModule('door-steel-1', 0, 0, 0, 'd2', 0)
    assert.notEqual(moduleGhostKey(centeredDoor), moduleGhostKey(edgeDoor))

    // PickTool adopts alignment and cancelPick restores prior state.
    useStore.setState({ tool: 'pick', moduleType: 'bench-steel-1', moduleAlign: 'default' })
    adoptPickedModule(centeredDoor, { select: false, notify: false })
    assert.equal(useStore.getState().moduleType, 'door-steel-1')
    assert.equal(useStore.getState().moduleAlign, 'center')
    useStore.getState().cancelPick()
    assert.equal(useStore.getState().moduleType, 'bench-steel-1')
    assert.equal(useStore.getState().moduleAlign, 'default')

    // Save/load round-trip preserves cfg.align and keeps legacy saves at default.
    const state = toState({ name: 'AlignSave', seed: 1, cells: [], modules: [centeredDoor, edgeDoor], lines: [] })
    const restored = parse(serialize(state))
    assert.equal(effectiveModuleAlign(restored.state.modules[0]), 'center')
    assert.equal(restored.state.modules[0].cfg.align, 'center')
    assert.equal(effectiveModuleAlign(restored.state.modules[1]), 'edge')
    assert.equal(restored.state.modules[1].cfg.align, undefined)
  } finally {
    useStore.setState(before, true)
  }
})
