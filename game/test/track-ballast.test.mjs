import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { buildModule, createModelMaterials, disposeModelMaterials, disposeObject } from '../src/render/models.ts'
import { ballastBedProfile, buildBallastTrackDetails } from '../src/render/models/pieces/BallastTrackModel.ts'
import { RAIL_BASE_DETAIL_Z, RAIL_HEAD_BOT_DETAIL_Z, SLEEPER_TOP_DETAIL_Z, buildTrackDetails } from '../src/render/models/pieces/TrackDetails.ts'
import { RAIL_HEAD_Z, TRACK_BED_DROP } from '../src/sim/constants.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { makeBridge, makeTrack, makeTunnel } from '../src/build/rail.ts'
import { nextTrackBedStyle, trackBedStyle } from '../src/sim/track.ts'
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

test('trackBedStyle defaults legacy tracks to concrete, toggles concrete <-> ballast, and preserves defaults in builders', () => {
  const legacy = makeTrack({ id: 'p0', lineId: '1', dir: 'up', power: 'catenary', rot: 0, x: 0, y: 0, z: 0, w: 20, d: 3 })
  assert.equal(legacy.cfg.trackBed, undefined, 'default concrete track omits cfg.trackBed for save compatibility')
  assert.equal(trackBedStyle(legacy), 'concrete')
  assert.equal(nextTrackBedStyle('concrete'), 'ballast')
  assert.equal(nextTrackBedStyle('ballast'), 'concrete')

  const ballasted = makeTrack({ id: 'p1', lineId: '1', dir: 'up', power: 'catenary', rot: 0, x: 0, y: 0, z: 0, w: 20, d: 3, trackBed: 'ballast' })
  assert.equal(ballasted.cfg.trackBed, 'ballast')
  assert.equal(trackBedStyle(ballasted), 'ballast')

  const inheritedTunnel = makeTunnel(ballasted, 1, 16, 't1')
  assert.equal(inheritedTunnel.cfg.trackBed, 'ballast', 'tunnel inherits ballasted bed from source track when unspecified')
  const concreteTunnel = makeTunnel(ballasted, 1, 16, 't2', 'concrete')
  assert.equal(concreteTunnel.cfg.trackBed, undefined, 'explicit concrete override omits cfg.trackBed')

  const ballastedBridge = makeBridge(legacy, 1, 16, 'b1', 'railing', 'gantry', false, 'ballast')
  assert.equal(ballastedBridge.cfg.trackBed, 'ballast')
  const concreteBridge = makeBridge(ballasted, 1, 16, 'b2', 'railing', 'gantry', false, 'concrete')
  assert.equal(concreteBridge.cfg.trackBed, undefined)
})

test('ballasted track builds trapezoidal gravel prism, tapered prestressed sleepers, and LOD0 3D stones at identical rail datum', () =>
  withKit((mats, finish) => {
    const profile = ballastBedProfile(3)
    const baseHalf = Math.abs(profile[0][0])
    const crestHalf = Math.abs(profile[2][0])
    assert.ok(baseHalf > crestHalf + 0.15, `trapezoidal ballast base (${baseHalf}) is wider than shoulder crest (${crestHalf})`)
    assert.ok(profile[2][1] > profile[0][1] + 0.08, 'ballast shoulder rises cleanly above sub-base')

    for (const kind of ['platform', 'bridge', 'tunnel']) {
      const baseCfg = {
        line: '1',
        power: 'catenary',
        dir: 'up',
        ...(kind === 'bridge' ? { bridge: true, bridgeRailing: 'railing', catenaryStyle: 'gantry' } : {}),
        ...(kind === 'tunnel' ? { tunnel: true } : {}),
      }
      const concreteMod = { id: `c-${kind}`, type: 'track', x: 0, y: 0, z: 0, w: 16, d: 3, rot: 0, storeyHeight: 5, cfg: baseCfg }
      const ballastMod = { ...concreteMod, id: `b-${kind}`, cfg: { ...baseCfg, trackBed: 'ballast' } }

      const concreteBuilt = buildModule(concreteMod, { mats, finish, data: { cells: [], modules: [concreteMod], lines: [] }, detail: 'high' })
      const ballastBuilt = buildModule(ballastMod, { mats, finish, data: { cells: [], modules: [ballastMod], lines: [] }, detail: 'high' })
      const ballastLow = buildModule(ballastMod, { mats, finish, data: { cells: [], modules: [ballastMod], lines: [] }, detail: 'low' })
      try {
        assert.equal(collectNamed(concreteBuilt, 'ballast-').length, 0, `${kind} concrete track emits no ballast meshes`)
        assert.equal(collectNamed(concreteBuilt, 'concrete sleepers').length, 1, `${kind} concrete track keeps slab sleepers`)

        const bed = collectNamed(ballastBuilt, 'ballast-bed')[0]
        const sleepers = collectNamed(ballastBuilt, 'ballast-sleepers')[0]
        const stones = collectNamed(ballastBuilt, 'ballast-stones')[0]
        assert.ok(bed, `${kind} ballasted track emits trapezoidal ballast-bed`)
        assert.ok(sleepers && sleepers.isInstancedMesh, `${kind} ballasted track emits instanced tapered sleepers`)
        assert.ok(stones && stones.isInstancedMesh, `${kind} ballasted track emits instanced 3D crushed gravel stones`)

        // Ballast bed has world-metric UVs and finite outward normals.
        const uv = bed.geometry.getAttribute('uv')
        const norm = bed.geometry.getAttribute('normal')
        assert.ok(uv && uv.count > 20, `${kind} ballast-bed carries UVs`)
        assert.ok(norm && norm.count === uv.count, `${kind} ballast-bed carries normals`)
        for (let i = 0; i < uv.array.length; i++) assert.ok(Number.isFinite(uv.array[i]))

        // Low LOD directly reduces sleepers to a simplified box and omits all 3D gravel stones.
        assert.equal(sleepers.userData.lowDetailGeometry, undefined)
        const lowSleepers = collectNamed(ballastLow, 'ballast-sleepers')[0]
        assert.ok(lowSleepers && lowSleepers.isInstancedMesh, `${kind} Low ballasted sleepers keep instanced box`)
        assert.ok(triangles(lowSleepers.geometry) < triangles(sleepers.geometry), 'Low LOD sleeper cuts triangles')
        assert.equal(collectNamed(ballastLow, 'ballast-stones').length, 0, '3D crushed gravel stones are omitted at Low LOD')
        assert.ok(stones.instanceColor, '3D crushed gravel stones carry deterministic per-stone colour variation')

        // Bridge deck survives on ballasted open tracks.
        if (kind === 'bridge') {
          assert.equal(collectNamed(ballastBuilt, 'bridge-deck').length, 1, 'ballasted open track keeps concrete viaduct deck')
        }

        // Exact vertical rail alignment across concrete vs ballasted tracks.
        const cBox = boxOf(concreteBuilt)
        const bBox = boxOf(ballastBuilt)
        assert.ok(Math.abs(cBox.min.z - bBox.min.z) < 0.02, `${kind} bottom datum matches (${cBox.min.z} vs ${bBox.min.z})`)
        assert.ok(Math.abs(cBox.max.z - bBox.max.z) < 0.02, `${kind} top datum matches (${cBox.max.z} vs ${bBox.max.z})`)
      } finally {
        disposeObject(concreteBuilt)
        disposeObject(ballastBuilt)
        disposeObject(ballastLow)
      }
    }

    // Ballast hardware detail is deterministic across repeated builds.
    const a = new THREE.Group()
    const b = new THREE.Group()
    buildBallastTrackDetails(a, mats, mats.trackRailWeb, 12, 3)
    buildBallastTrackDetails(b, mats, mats.trackRailWeb, 12, 3)
    try {
      const sa = collectNamed(a, 'ballast-stones')[0]
      const sb = collectNamed(b, 'ballast-stones')[0]
      assert.deepEqual(Array.from(sa.instanceMatrix.array), Array.from(sb.instanceMatrix.array), '3D stone scatter is 100% deterministic')
    } finally {
      disposeObject(a)
      disposeObject(b)
    }
  }))

test('platform and ground open-track previews reflect ballasted gravel bed', () =>
  withKit((mats, finish) => {
    const emptyStation = { cells: [], modules: [], lines: [] }
    const platConcrete = makeTrack({ id: 'p-c', lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 20, d: 3 })
    const platBallast = makeTrack({ id: 'p-b', lineId: '1', dir: 'up', power: 'third-rail', rot: 0, x: 0, y: 0, z: 0, w: 20, d: 3, trackBed: 'ballast' })
    const prevConcrete = buildModule(platConcrete, { mats, finish, data: emptyStation, preview: true })
    const prevBallast = buildModule(platBallast, { mats, finish, data: emptyStation, preview: true })
    try {
      assert.equal(collectNamed(prevConcrete, 'platform-ballast-guide').length, 0)
      assert.equal(collectNamed(prevBallast, 'platform-ballast-guide').length, 2, 'ballasted platform preview highlights gravel shoulders')
    } finally {
      disposeObject(prevConcrete)
      disposeObject(prevBallast)
    }

    const bridgeBallast = {
      id: 'b-prev',
      type: 'track',
      x: 0,
      y: 0,
      z: 0,
      w: 16,
      d: 3,
      rot: 0,
      storeyHeight: 5,
      cfg: { line: '1', power: 'third-rail', bridge: true, bridgeRailing: 'none', trackBed: 'ballast' },
    }
    const owned = []
    const prevBridge = buildModule(bridgeBallast, { mats, finish, data: emptyStation, preview: true, owned })
    try {
      assert.equal(prevBridge.userData.previewPortalCut, true, 'ground ballasted open track keeps portal trench cutout')
      assert.equal(collectNamed(prevBridge, 'ballast-bed').length, 1, 'ground ballasted open track preview shows 3D gravel prism')
      assert.equal(collectNamed(prevBridge, 'ballast-sleepers').length, 1)
    } finally {
      disposeObject(prevBridge)
      for (const m of owned) m.dispose()
    }
  }))

test('store, eyedropper, ghost keys, updateRail, save round-trip, and panels support concrete/ballast tracks', () => {
  const before = useStore.getState()
  try {
    useStore.setState({ tool: 'rail', trackBed: 'concrete', pickDraft: null })
    const k1 = placementPreviewKey(useStore.getState())
    useStore.getState().setTrackBed('ballast')
    const k2 = placementPreviewKey(useStore.getState())
    assert.notEqual(k1, k2, 'toggling trackBed invalidates placementPreviewKey')

    const platConcrete = makeTrack({ id: 'p1', lineId: '1', dir: 'up', power: 'catenary', rot: 0, x: 0, y: 0, z: 0, w: 20, d: 3 })
    const platBallast = makeTrack({ id: 'p2', lineId: '1', dir: 'up', power: 'catenary', rot: 0, x: 0, y: 0, z: 0, w: 20, d: 3, trackBed: 'ballast' })
    assert.notEqual(moduleGhostKey(platConcrete), moduleGhostKey(platBallast), 'platform ghost key tracks concrete vs ballast')

    const bridgeBallast = makeBridge(platConcrete, 1, 16, 'b1', 'railing', 'gantry', false, 'ballast')
    const tunnelBallast = makeTunnel(platConcrete, -1, 16, 't1', 'ballast')
    assert.notEqual(moduleGhostKey(makeBridge(platConcrete, 1, 16, 'b0')), moduleGhostKey(bridgeBallast))
    assert.notEqual(moduleGhostKey(makeTunnel(platConcrete, -1, 16, 't0')), moduleGhostKey(tunnelBallast))

    // Eyedropper picks trackBed from platform, bridge, and tunnel and restores on Esc cancelPick.
    for (const mod of [platBallast, bridgeBallast, tunnelBallast]) {
      useStore.setState({ tool: 'pick', trackBed: 'concrete', pickDraft: null })
      assert.equal(adoptPickedModule(mod, { select: false, notify: false }), true)
      assert.equal(useStore.getState().trackBed, 'ballast')
      assert.equal(useStore.getState().cancelPick(), true)
      assert.equal(useStore.getState().trackBed, 'concrete')
    }

    // updateRail switches an existing track concrete -> ballast -> concrete (omitting default).
    const baseLine = { id: '1', name: '1号线', colour: '#f2c94c', stock: 'A', cars: 6, power: 'catenary', psd: 'full', direction: 'up' }
    useStore.setState({
      station: { ...before.station, lines: [baseLine], modules: [platConcrete] },
    })
    useStore.getState().updateRail('p1', { trackBed: 'ballast' })
    assert.equal(useStore.getState().station.modules.find((m) => m.id === 'p1').cfg.trackBed, 'ballast')
    useStore.getState().updateRail('p1', { trackBed: 'concrete' })
    assert.equal(useStore.getState().station.modules.find((m) => m.id === 'p1').cfg.trackBed, undefined)

    // Save round-trip preserves trackBed: 'ballast'.
    const parsed = parse(serialize({ ...before.station, lines: [baseLine], modules: [platBallast, bridgeBallast, tunnelBallast] }))
    assert.equal(parsed.ok, true)
    for (const id of ['p2', 'b1', 't1']) {
      assert.equal(parsed.state.modules.find((m) => m.id === id).cfg.trackBed, 'ballast', `${id} preserves trackBed across save/load`)
    }

    // Both RailFolder (platform & tunnel) and StructurePanel (open track) expose the track bed toggle.
    const railFolderSrc = readFileSync(new URL('../src/app/rail/folders/RailFolder.tsx', import.meta.url), 'utf8')
    const structurePanelSrc = readFileSync(new URL('../src/app/rail/menus/StructurePanel.tsx', import.meta.url), 'utf8')
    assert.match(railFolderSrc, /track_bed_value/)
    assert.match(railFolderSrc, /track_bed_ballast/)
    assert.match(structurePanelSrc, /track_bed_value/)
    assert.match(structurePanelSrc, /track_bed_ballast/)
  } finally {
    useStore.setState({
      tool: before.tool,
      moduleType: before.moduleType,
      trackBed: before.trackBed,
      pickDraft: before.pickDraft,
      station: before.station,
    })
  }
})

test('UIC60 running rails house the 31.5 mm inner wheel flange above the web and emit dual shoulders, clips, and bolts', () =>
  withKit((mats) => {
    const railTop = RAIL_HEAD_Z + TRACK_BED_DROP
    assert.ok(railTop - RAIL_HEAD_BOT_DETAIL_Z >= 0.035, 'rail head height clears 31.5 mm wheel flange cleanly')
    assert.ok(RAIL_BASE_DETAIL_Z - SLEEPER_TOP_DETAIL_Z >= 0.009, 'rail pad sits cleanly between sleeper and rail foot')

    for (const kind of ['slab', 'ballast']) {
      const g = new THREE.Group()
      if (kind === 'slab') buildTrackDetails(g, mats, mats.concrete, mats.trackRailWeb, 12, 3)
      else buildBallastTrackDetails(g, mats, mats.trackRailWeb, 12, 3)
      try {
        const seats = g.getObjectByName('rail seats')
        const shoulders = g.getObjectByName('rail shoulders')
        const clips = g.getObjectByName('spring clips')
        const bolts = g.getObjectByName('anchor bolts')
        assert.ok(seats?.isInstancedMesh && seats.count === 40, `${kind} emits 2 rail seats per sleeper`)
        assert.ok(shoulders?.isInstancedMesh && shoulders.count === 80, `${kind} emits 4 shoulder gauge blocks per sleeper`)
        assert.ok(clips?.isInstancedMesh && clips.count === 80, `${kind} emits 4 curved spring clips per sleeper`)
        assert.ok(bolts?.isInstancedMesh && bolts.count === 80, `${kind} emits 4 hex anchor bolts per sleeper`)
        let heads = 0
        let webs = 0
        g.traverse((o) => {
          if (o.geometry?.type !== 'ExtrudeGeometry') return
          if (o.material === mats.steel) heads++
          else if (o.material === mats.trackRailWeb) webs++
        })
        assert.equal(heads, 2, `${kind} emits two shaped bright-steel rail heads`)
        assert.equal(webs, 2, `${kind} emits two continuous Vignoles oxide rail foot+web extrusions`)
      } finally {
        disposeObject(g)
      }
    }
  }))
