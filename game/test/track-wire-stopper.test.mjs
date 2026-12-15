import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { buildModule, createModelMaterials, disposeModelMaterials, disposeObject } from '../src/render/models.ts'
import { buildTrackCatenary } from '../src/render/models/pieces/CatenaryModel.ts'
import { buildTrackStopper } from '../src/render/models/pieces/TrackStopper.ts'
import { withModelDetail } from '../src/render/models/tierGeometry.ts'
import { trackGantryLayout } from '../src/render/models/pieces/TrackGantry.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { makeBridge, makeTrack, trackClearanceBlocked } from '../src/build/rail.ts'
import {
  bridgeStopperEnd,
  connectedRailRun,
  nextBridgeCatenaryStyle,
  trackCatenaryStyle,
  trackHeadroom,
  trainApproachSign,
} from '../src/sim/track.ts'
import { serialize, parse } from '../src/persistence/save.ts'
import { useStore } from '../src/app/store.ts'
import { placementPreviewKey } from '../src/app/store/catalog.ts'
import { adoptPickedModule } from '../src/app/tools/PickTool.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

function withKit(run) {
  const previous = globalThis.document
  globalThis.document = {
    createElement() {
      const c = { width: 0, height: 0 }
      const { g } = stubCanvas()
      g.canvas = c
      c.getContext = () => g
      return c
    },
  }
  const mats = createModelMaterials()
  const finish = () => new THREE.MeshStandardMaterial({ color: 0x808080 })
  try {
    run(mats, finish)
  } finally {
    disposeModelMaterials(mats)
    globalThis.document = previous
  }
}

const catBridge = (w, d, cfg = {}) => ({
  id: 'trk-b',
  type: 'track',
  x: 0,
  y: 0,
  z: 0,
  w,
  d,
  rot: 0,
  storeyHeight: 5,
  cfg: { line: '1', power: 'catenary', bridge: true, bridgeRailing: 'railing', ...cfg },
})

const collectNamed = (root, prefix) => {
  const out = []
  root.traverse((o) => {
    if (o.isMesh && typeof o.name === 'string' && (o.name === prefix || o.name.startsWith(prefix))) out.push(o)
  })
  return out
}

const boxOf = (obj) => {
  obj.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(obj)
}

const triangles = (geo) => (geo.index?.count ?? geo.getAttribute('position').count) / 3

test('bridge overhead wire styles resolve defaults, cycle gantry -> canopy -> none, and govern headroom', () => {
  assert.equal(trackCatenaryStyle(catBridge(16, 3)), 'gantry', 'legacy bridge without catenaryStyle defaults to gantry')
  assert.equal(trackCatenaryStyle(catBridge(16, 3, { catenaryStyle: 'gantry' })), 'gantry')
  assert.equal(trackCatenaryStyle(catBridge(16, 3, { catenaryStyle: 'canopy' })), 'canopy')
  assert.equal(trackCatenaryStyle(catBridge(16, 3, { catenaryStyle: 'none' })), 'none')

  assert.equal(nextBridgeCatenaryStyle('gantry'), 'canopy')
  assert.equal(nextBridgeCatenaryStyle('canopy'), 'none')
  assert.equal(nextBridgeCatenaryStyle('none'), 'gantry')

  assert.equal(trackHeadroom(catBridge(16, 3, { catenaryStyle: 'gantry' })), 4)
  assert.equal(trackHeadroom(catBridge(16, 3, { catenaryStyle: 'canopy' })), 3)
  assert.equal(trackHeadroom(catBridge(16, 3, { catenaryStyle: 'none' })), 3)

  const ceilingAt4 = { cells: [{ x: 0, y: 0, z: 4, fill: 'solid' }], modules: [] }
  assert.equal(trackClearanceBlocked(ceilingAt4, catBridge(8, 3, { catenaryStyle: 'gantry' })), true)
  assert.equal(trackClearanceBlocked(ceilingAt4, catBridge(8, 3, { catenaryStyle: 'canopy' })), false)
  assert.equal(trackClearanceBlocked(ceilingAt4, catBridge(8, 3, { catenaryStyle: 'none' })), false)
})

test('bridge catenary models render gantry, rigid canopy, and none cleanly', () =>
  withKit((mats, finish) => {
    // 1. Gantry: masts + sagging messenger wire + contact wire.
    const gantryMod = catBridge(16, 3, { catenaryStyle: 'gantry' })
    assert.ok(trackGantryLayout(gantryMod), 'gantry bridge allocates mast layout')
    const gantryRoot = new THREE.Group()
    buildTrackCatenary(gantryRoot, mats, gantryMod)
    try {
      assert.ok(collectNamed(gantryRoot, 'bridge-gantry-post').length > 0)
      assert.ok(collectNamed(gantryRoot, 'catenary-messenger-wire').length > 0)
      assert.equal(collectNamed(gantryRoot, 'catenary-rigid-flange').length, 0)
    } finally {
      disposeObject(gantryRoot)
    }

    // 2. Canopy: rigid conductor rail + ceiling hangers, no masts, no gantry cutouts.
    const canopyMod = catBridge(16, 3, { catenaryStyle: 'canopy', bridgeRailing: 'none' })
    assert.equal(trackGantryLayout(canopyMod), null, 'canopy bridge has no gantry masts')
    const canopyRoot = new THREE.Group()
    buildTrackCatenary(canopyRoot, mats, canopyMod)
    try {
      assert.ok(collectNamed(canopyRoot, 'catenary-contact-wire').length === 1)
      assert.ok(collectNamed(canopyRoot, 'catenary-rigid-flange').length === 1)
      assert.ok(collectNamed(canopyRoot, 'catenary-ceiling-plate').length >= 2)
      assert.equal(collectNamed(canopyRoot, 'bridge-gantry-post').length, 0)
      assert.equal(collectNamed(canopyRoot, 'catenary-messenger-wire').length, 0)
    } finally {
      disposeObject(canopyRoot)
    }

    // 3. None: emits zero catenary meshes and keeps ground deck flush when railing is none.
    const noneMod = catBridge(16, 3, { catenaryStyle: 'none', bridgeRailing: 'none' })
    assert.equal(trackGantryLayout(noneMod), null)
    const noneRoot = new THREE.Group()
    buildTrackCatenary(noneRoot, mats, noneMod)
    assert.equal(noneRoot.children.length, 0, 'none catenary style emits no overhead wire parts')

    const builtNone = buildModule(noneMod, { mats, finish, data: { cells: [], modules: [noneMod], lines: [] } })
    try {
      assert.equal(collectNamed(builtNone, 'catenary-').length, 0)
      const deck = collectNamed(builtNone, 'bridge-deck')[0]
      assert.ok(deck)
      const deckSize = boxOf(deck).getSize(new THREE.Vector3())
      assert.ok(Math.abs(deckSize.y - 3) < 0.01, `ground deck without railing or gantry stays flush at bed width 3 m (got ${deckSize.y})`)
    } finally {
      disposeObject(builtNone)
    }
  }))

test('makeBridge places stopper at the far end from the source track for both extension directions', () => {
  const src = makeTrack({ id: 'src', lineId: '1', dir: 'up', power: 'catenary', rot: 0, x: 10, y: 5, z: 0, w: 20, d: 3 })

  const fwd = makeBridge(src, 1, 16, 'b-fwd', 'railing', 'canopy', true)
  assert.equal(fwd.x, 30)
  assert.equal(fwd.cfg.catenaryStyle, 'canopy')
  assert.equal(fwd.cfg.bridgeStopper, 'end', 'extending +x places stopper at far +x end')
  assert.equal(bridgeStopperEnd(fwd), 1)

  const back = makeBridge(src, -1, 16, 'b-back', 'none', 'none', true)
  assert.equal(back.x, -6)
  assert.equal(back.cfg.catenaryStyle, 'none')
  assert.equal(back.cfg.bridgeStopper, 'start', 'extending -x places stopper at far -x end')
  assert.equal(bridgeStopperEnd(back), -1)

  const plain = makeBridge(src, 1, 16, 'b-plain', 'railing', 'gantry', false)
  assert.equal(plain.cfg.bridgeStopper, undefined, 'stopper off omits bridgeStopper')
  assert.equal(bridgeStopperEnd(plain), 0)
})

test('stopper geometry seats on the far end, faces approaching trains, clears bounds, and simplifies at Low LOD', () =>
  withKit((mats, finish) => {
    for (const end of [1, -1]) {
      for (const w of [4, 16, 32]) {
        const root = new THREE.Group()
        const lowRoot = new THREE.Group()
        withModelDetail('high', () => buildTrackStopper(root, mats, w, 3, end))
        withModelDetail('low', () => buildTrackStopper(lowRoot, mats, w, 3, end))
        try {
          const strike = collectNamed(root, 'stopper-strike-plate')[0]
          const springs = root.children.filter((o) => o.isMesh && o.name === 'stopper-spring')
          const frontLegs = collectNamed(root, 'stopper-front-leg')
          const rearWebs = collectNamed(root, 'stopper-rear-ibeam-web')
          const rearFlanges = collectNamed(root, 'stopper-rear-ibeam-flange')
          const rearShoes = collectNamed(root, 'stopper-rear-shoe')
          const crossTie = collectNamed(root, 'stopper-cross-tie')[0]

          assert.ok(strike, 'strike plate present')
          assert.equal(springs.length, 4, 'four heavy helical coil springs')
          assert.equal(frontLegs.length, 2, 'two front tension legs')
          assert.equal(rearWebs.length, 2, 'two rear compression I-beam webs')
          assert.equal(rearFlanges.length, 4, 'top and bottom flanges on each rear I-beam')
          assert.equal(rearShoes.length, 2, 'two rear rail shoes')
          assert.ok(crossTie, 'under-rail cross-tie bar present')

          const allBox = boxOf(root)
          assert.ok(allBox.min.x >= -0.5 + 0.05 && allBox.max.x <= w - 0.5 - 0.05,
            `stopper stays strictly inside track length [-0.5, ${w - 0.5}] (got [${allBox.min.x}, ${allBox.max.x}])`)

          const strikeCx = boxOf(strike).getCenter(new THREE.Vector3()).x
          const rearCx = boxOf(rearShoes[0]).getCenter(new THREE.Vector3()).x
          if (end > 0) {
            assert.ok(strikeCx < rearCx, 'end=+1 strike plate faces -x while rear I-beams brace toward +x far end')
            assert.ok(rearCx > w - 1.5, 'end=+1 stopper sits at far +x end')
          } else {
            assert.ok(strikeCx > rearCx, 'end=-1 strike plate faces +x while rear I-beams brace toward -x far end')
            assert.ok(rearCx < 0.5, 'end=-1 stopper sits at far -x end')
          }

          let high = 0
          let low = 0
          for (const part of root.children) {
            if (!part.isMesh) continue
            assert.equal(part.userData.lowDetailGeometry, undefined)
            high += triangles(part.geometry)
          }
          for (const part of lowRoot.children) {
            if (!part.isMesh) continue
            assert.equal(part.userData.lowDetailGeometry, undefined)
            low += triangles(part.geometry)
          }
          assert.ok(low > 0 && low < high * 0.5, `authored Low LOD cuts stopper tris >50% (${low}/${high})`)
        } finally {
          disposeObject(root)
          disposeObject(lowRoot)
        }
      }
    }

    // Verify full TrackModel assembly across all 4 rotations places strike plate at train coupler height (~0.72 m).
    for (const rot of [0, 1, 2, 3]) {
      const mod = { ...catBridge(16, 3, { catenaryStyle: 'none', bridgeStopper: 'end' }), rot }
      const built = buildModule(mod, { mats, finish, data: { cells: [], modules: [mod], lines: [] } })
      try {
        const strike = collectNamed(built, 'stopper-strike-plate')[0]
        assert.ok(strike)
        const sb = boxOf(strike)
        assert.ok(sb.min.z < 0.72 && sb.max.z > 0.72, `strike plate spans coupler height 0.72 m at rot=${rot} (got [${sb.min.z}, ${sb.max.z}])`)
      } finally {
        disposeObject(built)
      }
    }
  }))

test('terminal train approach avoids ends closed by a buffer stop', () => {
  const line = { id: '1', name: '1号线', colour: '#f2c94c', stock: 'A', cars: 6, power: 'catenary', psd: 'full', direction: 'up' }
  const plat = makeTrack({ id: 'plat', lineId: '1', dir: 'terminal', power: 'catenary', rot: 0, x: 0, y: 0, z: 0, w: 40, d: 3 })
  const shortStoppedBack = makeBridge(plat, -1, 4, 'b-back', 'railing', 'none', true)
  const longOpenFwd = makeBridge(plat, 1, 64, 'b-fwd', 'railing', 'gantry', false)

  const runBackStopped = connectedRailRun(plat, [plat, shortStoppedBack, longOpenFwd])
  assert.equal(runBackStopped.backStopped, true)
  assert.equal(runBackStopped.fwdStopped, false)
  assert.equal(trainApproachSign(plat, line, runBackStopped), -1, 'terminal approaches from open +x side away from -x stopper')

  const longOpenBack = makeBridge(plat, -1, 64, 'b-back2', 'railing', 'gantry', false)
  const shortStoppedFwd = makeBridge(plat, 1, 4, 'b-fwd2', 'railing', 'none', true)
  const runFwdStopped = connectedRailRun(plat, [plat, longOpenBack, shortStoppedFwd])
  assert.equal(runFwdStopped.backStopped, false)
  assert.equal(runFwdStopped.fwdStopped, true)
  assert.equal(trainApproachSign(plat, line, runFwdStopped), 1, 'terminal approaches from open -x side away from +x stopper')
})

test('store, eyedropper, ghost keys, save round-trip, and StructurePanel expose wire style and stopper toggles', () => {
  const before = useStore.getState()
  try {
    useStore.setState({
      tool: 'module',
      moduleType: 'bridge',
      bridgeCatenaryStyle: 'gantry',
      bridgeStopper: false,
      pickDraft: null,
    })
    const key1 = placementPreviewKey(useStore.getState())
    useStore.getState().setStructureOptions({ bridgeCatenaryStyle: 'none', bridgeStopper: true })
    const key2 = placementPreviewKey(useStore.getState())
    assert.notEqual(key1, key2, 'changing bridgeCatenaryStyle / bridgeStopper invalidates placement preview key')

    const m1 = catBridge(16, 3, { catenaryStyle: 'gantry' })
    const m2 = catBridge(16, 3, { catenaryStyle: 'canopy' })
    const m3 = catBridge(16, 3, { catenaryStyle: 'none', bridgeStopper: 'end' })
    assert.notEqual(moduleGhostKey(m1), moduleGhostKey(m2))
    assert.notEqual(moduleGhostKey(m2), moduleGhostKey(m3))

    // Eyedropper picks bridge wire style and stopper and restores on Esc cancelPick.
    useStore.setState({ bridgeCatenaryStyle: 'gantry', bridgeStopper: false, pickDraft: null })
    assert.equal(adoptPickedModule(m3, { select: false, notify: false }), true)
    assert.equal(useStore.getState().bridgeCatenaryStyle, 'none')
    assert.equal(useStore.getState().bridgeStopper, true)
    assert.equal(useStore.getState().cancelPick(), true)
    assert.equal(useStore.getState().bridgeCatenaryStyle, 'gantry')
    assert.equal(useStore.getState().bridgeStopper, false)

    // Save round-trip preserves catenaryStyle and bridgeStopper.
    const st = {
      ...before.station,
      modules: [m3],
      lines: [{ id: '1', name: '1号线', colour: '#f2c94c', stock: 'A', cars: 6, power: 'catenary', psd: 'full', direction: 'up' }],
    }
    const parsed = parse(serialize(st))
    assert.equal(parsed.ok, true)
    const loaded = parsed.state.modules.find((m) => m.id === 'trk-b')
    assert.equal(loaded.cfg.catenaryStyle, 'none')
    assert.equal(loaded.cfg.bridgeStopper, 'end')

    // StructurePanel renders both toggles.
    const panelSrc = readFileSync(new URL('../src/app/rail/menus/StructurePanel.tsx', import.meta.url), 'utf8')
    assert.match(panelSrc, /catenary_style_value/)
    assert.match(panelSrc, /catenary_none/)
    assert.match(panelSrc, /bridge_stopper_on/)
    assert.match(panelSrc, /bridge_stopper_off/)
  } finally {
    useStore.setState({
      tool: before.tool,
      moduleType: before.moduleType,
      bridgeCatenaryStyle: before.bridgeCatenaryStyle,
      bridgeStopper: before.bridgeStopper,
      pickDraft: before.pickDraft,
    })
  }
})

test('ground-level bridge preview builds a 3D portal trench cutout with inner concrete walls, and skips portal meshes when elevated', () =>
  withKit((mats, finish) => {
    const emptyStation = { cells: [], modules: [], lines: [] }

    // z = 1 and z = 0 over virgin street ground (z = 0 slab [0, 1]): builds stencil mask,
    // depth-reset (AlwaysDepth), lit inner trench walls (with vertex colors), hairline rim, and real 3D stopper.
    for (const z of [1, 0]) {
      const mod = { ...catBridge(20, 3, { bridgeRailing: 'none', catenaryStyle: 'none', bridgeStopper: 'end' }), z }
      const owned = []
      const built = buildModule(mod, { mats, finish, data: emptyStation, preview: true, owned })
      built.updateMatrixWorld(true)
      try {
        assert.equal(built.userData.previewPortalCut, true, `z=${z} sets previewPortalCut`)
        const mask = collectNamed(built, 'bridge-portal-mask')[0]
        const reset = collectNamed(built, 'bridge-portal-depth-reset')[0]
        const walls = collectNamed(built, 'bridge-portal-trench-wall')[0]
        const rim = collectNamed(built, 'bridge-perimeter')[0]
        const arrows = collectNamed(built, 'bridge-direction-arrow')
        const stopper = collectNamed(built, 'stopper-strike-plate')[0]

        assert.ok(mask, `z=${z} builds portal stencil mask`)
        assert.ok(reset, `z=${z} builds portal depth-reset`)
        assert.ok(walls, `z=${z} builds inner concrete trench walls`)
        assert.ok(rim, `z=${z} builds hairline perimeter rim`)
        assert.ok(arrows.length >= 1, `z=${z} builds direction arrows`)
        assert.ok(stopper, `z=${z} keeps real 3D stopper inside the excavated trench`)
        assert.equal(mask.renderOrder, 5)
        assert.equal(mask.material.stencilZPass, THREE.ReplaceStencilOp)
        assert.equal(reset.renderOrder, 6)
        assert.equal(reset.material.depthTest, true, 'WebGL requires depthTest=true + AlwaysDepth to write depth')
        assert.equal(reset.material.depthFunc, THREE.AlwaysDepth)
        assert.equal(reset.material.depthWrite, true)
        assert.equal(reset.material.stencilFunc, THREE.EqualStencilFunc)
        assert.equal(reset.material.stencilZPass, THREE.ZeroStencilOp)
        assert.ok(walls.geometry.getAttribute('color'), 'trench wall carries vertex colors for floor.concrete material')
        const maskBox = boxOf(mask)
        assert.ok(maskBox.max.z > 1.002 && maskBox.max.z < 1.01, `z=${z} portal mask sits above 1.002 grid (got ${maskBox.max.z})`)
      } finally {
        disposeObject(built)
        for (const m of owned) m.dispose()
      }
    }

    // z = 5 elevated in open air: real 3D bridge deck & rails are completely visible, so no portal cut is emitted.
    const z5Mod = { ...catBridge(20, 3, { bridgeRailing: 'none', catenaryStyle: 'none', bridgeStopper: 'end' }), z: 5 }
    const z5 = buildModule(z5Mod, { mats, finish, data: emptyStation, preview: true })
    try {
      assert.equal(z5.userData.previewPortalCut, undefined, 'elevated bridge sets no previewPortalCut')
      assert.equal(collectNamed(z5, 'bridge-portal-mask').length, 0, 'elevated bridge emits no portal mask')
      assert.equal(collectNamed(z5, 'bridge-portal-depth-reset').length, 0, 'elevated bridge emits no depth reset')
      assert.equal(collectNamed(z5, 'bridge-portal-trench-wall').length, 0, 'elevated bridge emits no trench walls')
      assert.equal(collectNamed(z5, 'stopper-strike-plate').length, 1, 'elevated bridge keeps 3D stopper')
    } finally {
      disposeObject(z5)
    }
  }))
