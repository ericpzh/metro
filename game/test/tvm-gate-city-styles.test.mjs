import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CITY_STYLE_IDS, gateStyleFor, tvmStyleFor } from '../src/sim/cityStyles.ts'
import {
  CITY_GATE_STYLES,
  CITY_TVM_STYLES,
  gateUsesPrimaryLine,
  primaryStationLineHex,
  resolveGatePalette,
  resolveTvmPalette,
  tvmUsesPrimaryLine,
} from '../src/sim/concourseEquipmentStyles.ts'
import { createModule } from '../src/build/model/Equipment.ts'
import { buildModule } from '../src/render/models.ts'
import { createModelMaterials } from '../src/render/models/PieceBuilder.ts'
import { setGateWing } from '../src/render/models/pieces/GateModel.ts'
import { populationEdit } from '../src/sim/populationEdit.ts'
import { presentationKeepIds } from '../src/render/presentationEdit.ts'
import { equipmentReason, moduleEnvelope } from '../src/sim/placement.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { toState } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { activityStopPlaces } from '../src/sim/activityStops.ts'
import { paletteIdForModule } from '../src/app/tools/PickTool.ts'
import { moduleAim } from '../src/app/tools/moduleAim.ts'

function makeCanvasStub() {
  const noop = () => {}
  const ctx = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic',
    fillRect: noop, strokeRect: noop, clearRect: noop, fillText: noop, strokeText: noop, drawImage: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
    arc: noop, arcTo: noop, ellipse: noop, rect: noop, fill: noop, stroke: noop, save: noop, restore: noop,
    translate: noop, rotate: noop, scale: noop, setTransform: noop, resetTransform: noop, roundRect: noop, clip: noop, setLineDash: noop,
    measureText: (s) => ({ width: String(s).length * 10 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  }
  return { width: 0, height: 0, getContext: () => ctx }
}

const originalDocument = globalThis.document
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas')
    return makeCanvasStub()
  },
}
test.after(() => {
  globalThis.document = originalDocument
})

const mats = createModelMaterials()
const finish = () => mats.steel

function ctxFor(cityStyle, lineColour = '#00a3e0', modules = []) {
  return {
    mats,
    ads: {},
    trackCells: new Set(),
    finish,
    owned: [],
    data: {
      name: '测试站',
      nameEn: 'Test Station',
      cityStyle,
      cells: [],
      modules,
      lines: [{ id: '1', name: '1号线', colour: lineColour, psd: 'full', cars: 6, stock: 'A', power: 'overhead' }],
    },
  }
}

function meshByName(root, name) {
  let found = null
  root.traverse((o) => { if (!found && o.isMesh && o.name === name) found = o })
  return found
}

function hexOf(mat) {
  return `#${mat.color.getHexString()}`
}

test('recharge variants share city-independent geometry and survive a save round trip', () => {
  const modules = ['tvm', 'tvm-recharge', 'tvm-recharge-wall'].map(id => createModule(id, 0, 0, 0, id, 0))
  assert.equal(new Set(modules.map(moduleGhostKey)).size, 3)
  const roundTrip = parse(serialize(toState({ ...ctxFor('guangzhou').data, modules, seed: 1 }), new Date(0)))
  assert.equal(roundTrip.ok, true)
  assert.deepEqual(roundTrip.state.modules.map(m => m.cfg.variant), [undefined, 'recharge', 'recharge-wall'])
  assert.deepEqual(roundTrip.state.modules.map(paletteIdForModule), modules.map(m => m.id))

  for (const mod of modules.slice(1)) {
    const signatures = CITY_STYLE_IDS.map(city => {
      const root = buildModule(mod, ctxFor(city))
      const meshes = []
      root.traverse(mesh => {
        if (mesh.isMesh) meshes.push([mesh.name, mesh.position.toArray(), mesh.material.color.getHex()])
      })
      return JSON.stringify(meshes)
    })
    assert.equal(new Set(signatures).size, 1, mod.id)
  }
})

test('wall recharge machine fits its backing and puts the passenger in front of its screen', () => {
  const cells = [0, 1, 2].map(z => ({ x: 0, y: -1, z, fill: 'solid', tags: ['wall'] }))
  const mod = createModule('tvm-recharge-wall', 0, 0, 0, 'wall-recharge', 0)
  const station = { cells: [...cells, { x: 0, y: 0, z: 0, fill: 'solid', tags: [] }], modules: [] }
  const hit = { cell: [0, -1, 2], place: [0, 0, 2], point: [0.5, 0, 2.4], solid: true }
  assert.deepEqual(moduleAim(station, 'tvm-recharge-wall', hit), [0, 0, 0])
  assert.deepEqual(moduleAim(station, mod, hit), [0, 0, 0])
  const root = buildModule(mod, ctxFor('guangzhou'))
  assert.equal(equipmentReason(cells.slice(0, 2), [], mod), 'wall')
  assert.equal(equipmentReason(cells, [], mod), '')
  const bounds = new THREE.Box3().setFromObject(root)
  const envelope = moduleEnvelope(mod)
  assert.ok(Math.abs(bounds.min.y - envelope.y0) < 1e-6, 'cabinet back is flush with the wall edge')
  assert.ok(Math.abs(bounds.min.z - envelope.z0) < 1e-6, 'cabinet sits above the floor')
  const [stop] = activityStopPlaces(mod, [])
  assert.ok(stop.y > bounds.max.y)
  assert.equal(stop.yaw, -Math.PI / 2)
})

test('both recharge cabinets have inset rear service panels', () => {
  for (const id of ['tvm-recharge', 'tvm-recharge-wall']) {
    const mod = createModule(id, 0, 0, 0, id, 0)
    const root = buildModule(mod, ctxFor('guangzhou'))
    root.updateMatrixWorld(true)
    const cabinet = root.children[0]
    const facing = new THREE.Vector3(0, -1, 0).transformDirection(cabinet.matrixWorld)
    const shoot = (x) => new THREE.Raycaster(cabinet.localToWorld(new THREE.Vector3(x, 1, 1.39)), facing)
      .intersectObject(cabinet, true)[0]
    const cover = shoot(0)
    const frame = shoot(0.326)
    assert.equal(cover.object.name, 'inset-service-panels', id)
    assert.equal(frame.object.name, 'folded-cabinet-shell', id)
    assert.ok(cover.distance - frame.distance > 0.001, id + ' cover sits behind the rear skin')
  }
})

test('all 12 cities define distinct photo-verified TVM and turnstile styles', () => {
  const tvmSigs = new Set()
  const gateOldSigs = new Set()
  const gateNewSigs = new Set()
  for (const city of CITY_STYLE_IDS) {
    assert.equal(tvmStyleFor(city), city)
    assert.equal(gateStyleFor(city), city)
    assert.ok(CITY_TVM_STYLES[city], `missing TVM style for ${city}`)
    assert.ok(CITY_GATE_STYLES[city], `missing Gate style for ${city}`)
    tvmSigs.add(JSON.stringify(resolveTvmPalette(city, '#2288cc')))
    gateOldSigs.add(JSON.stringify(resolveGatePalette(city, 'old', '#2288cc')))
    gateNewSigs.add(JSON.stringify(resolveGatePalette(city, 'new', '#2288cc')))
  }
  assert.equal(tvmSigs.size, CITY_STYLE_IDS.length, 'every city has a unique resolved TVM palette')
  assert.equal(gateOldSigs.size, CITY_STYLE_IDS.length, 'every city has a unique classic turnstile palette')
  assert.equal(gateNewSigs.size, CITY_STYLE_IDS.length, 'every city has a unique modern turnstile palette')
})

test('primaryStationLineHex reads lines[0].colour and falls back to city line 1', () => {
  assert.equal(primaryStationLineHex({ cityStyle: 'chengdu', lines: [{ colour: '#FF6034' }] }), '#ff6034')
  assert.equal(primaryStationLineHex({ cityStyle: 'chengdu', lines: [] }), '#3c0899')
  assert.equal(primaryStationLineHex({ cityStyle: 'chongqing', lines: [] }), '#e4002b')
})

test('every city TVM builds cleanly, tags city style, and follows primary line colour where photo-verified', () => {
  const mod = createModule('tvm', 0, 0, 0, 'tvm-1', 0)
  for (const city of CITY_STYLE_IDS) {
    const ctxA = ctxFor(city, '#df007a', [mod])
    const rootA = buildModule(mod, ctxA)
    assert.ok(rootA, `${city} TVM should build`)
    assert.equal(rootA.userData.tvmCityStyle, city)
    const consoleMeshA = meshByName(rootA, 'tvm-console')
    const instrMeshA = meshByName(rootA, 'tvm-instructions')
    assert.ok(consoleMeshA && instrMeshA, `${city} TVM keeps named console & instructions meshes`)
    const palA = resolveTvmPalette(city, '#df007a')
    assert.equal(hexOf(consoleMeshA.material), palA.consoleHex, `${city} TVM console colour`)
    assert.equal(hexOf(instrMeshA.material), palA.instructionsHex, `${city} TVM instructions colour`)

    const ctxB = ctxFor(city, '#10a860', [mod])
    const rootB = buildModule(mod, ctxB)
    const consoleMeshB = meshByName(rootB, 'tvm-console')
    const instrMeshB = meshByName(rootB, 'tvm-instructions')
    if (tvmUsesPrimaryLine(city)) {
      assert.equal(rootB.userData.tvmLineHex, '#10a860')
      const changed = hexOf(consoleMeshA.material) !== hexOf(consoleMeshB.material)
        || hexOf(instrMeshA.material) !== hexOf(instrMeshB.material)
      assert.equal(changed, true, `${city} TVM should follow primary line colour`)
    } else {
      assert.equal(hexOf(consoleMeshA.material), hexOf(consoleMeshB.material), `${city} TVM stays fixed across line colours`)
      assert.equal(hexOf(instrMeshA.material), hexOf(instrMeshB.material), `${city} TVM header stays fixed across line colours`)
    }
  }
})

test('standard TVMs have real recesses in the cabinet and control surfaces', () => {
  const mod = createModule('tvm', 0, 0, 0, 'tvm-detail', 0)
  for (const city of CITY_STYLE_IDS) {
    const root = buildModule(mod, ctxFor(city))
    root.updateMatrixWorld(true)
    const hit = (origin, direction) => new THREE.Raycaster(
      root.localToWorld(new THREE.Vector3(...origin)),
      new THREE.Vector3(...direction).transformDirection(root.matrixWorld),
    ).intersectObject(root, true)[0]
    const rear = hit([0, 1, 1.0], [0, -1, 0])
    const side = hit([1, 0, 0.60], [-1, 0, 0])
    const hopper = hit([0, -1, 0.64], [0, 1, 0])
    const vent = hit([0, 0.08, 3], [0, 0, -1])
    assert.equal(rear.object.name, 'tvm-service-covers', city)
    assert.equal(side.object.name, 'tvm-service-covers', city)
    assert.equal(hopper.object.name, 'tvm-front-recesses', city)
    assert.equal(vent.object.name, 'tvm-vent-and-hatch-recesses', city)
    const rearFrame = hit([0.34, 1, 1.0], [0, -1, 0])
    const sideFrame = hit([1, 0, 0.84], [-1, 0, 0])
    assert.ok(rear.distance - rearFrame.distance > 0.001, city + ' rear cover is inset')
    assert.ok(side.distance - sideFrame.distance > 0.001, city + ' side cover is inset')
    assert.ok(hopper.distance > 0.77, city + ' collection cavity has depth')
    assert.ok(vent.distance > 1.17, city + ' vent is cut into the top')
    assert.ok(meshByName(root, 'tvm-fasteners-and-hinges'), city)
  }
})

test('every city turnstile (classic & modern) builds cleanly, animates wings, and keeps accents within cabinet envelope', () => {
  for (const variant of ['old', 'new']) {
    const paletteId = variant === 'new' ? 'gate-new' : 'gate'
    const mod = createModule(paletteId, 0, 0, 0, `gate-${variant}`, 0)
    for (const city of CITY_STYLE_IDS) {
      const ctx = ctxFor(city, '#f67599', [mod])
      const root = buildModule(mod, ctx)
      assert.ok(root, `${city} ${variant} gate should build`)
      assert.equal(root.userData.gateCityStyle, city)

      const pal = resolveGatePalette(city, variant, '#f67599')
      const belt = meshByName(root, 'gate-belt')
      const leftLeaf = meshByName(root, 'left-leaf')
      const rightLeaf = meshByName(root, 'right-leaf')
      assert.ok(belt && leftLeaf && rightLeaf, `${city} ${variant} gate preserves belt and wing leaves`)
      assert.equal(hexOf(belt.material), pal.beltHex, `${city} ${variant} gate belt colour`)
      assert.equal(hexOf(leftLeaf.material), pal.wingHex, `${city} ${variant} gate wing colour`)
      assert.equal(!!leftLeaf.material.transparent, pal.wingOpacity < 0.999, `${city} ${variant} wing translucency`)

      // Verify Guangzhou adds zero extra accent boxes.
      const accentMeshes = []
      root.traverse((o) => {
        if (o.isMesh && (o.name.startsWith('gate-city-') || o.name.startsWith('gate-facial-'))) accentMeshes.push(o)
      })
      if (city === 'guangzhou') {
        assert.equal(accentMeshes.length, 0, 'Guangzhou gate must remain untouched')
      } else {
        assert.ok(accentMeshes.length > 0, `${city} ${variant} gate has city-specific hardware accents`)
        root.updateMatrixWorld(true)
        const inv = root.matrixWorld.clone().invert()
        for (const m of accentMeshes) {
          const box = new THREE.Box3().setFromObject(m).applyMatrix4(inv)
          assert.ok(box.min.x >= -0.505 && box.max.x <= -0.195, `${city} ${variant} ${m.name} stays inside cabinet X (${box.min.x.toFixed(3)}..${box.max.x.toFixed(3)})`)
          assert.ok(box.max.z <= 1.30, `${city} ${variant} ${m.name} stays within FLAT_HEIGHT.gate (${box.max.z.toFixed(3)})`)
        }
      }

      // Wing animation still retracts cleanly.
      setGateWing(root, 1)
      assert.ok(leftLeaf.scale.x < 0.2 && rightLeaf.scale.x < 0.2, `${city} ${variant} wings retract`)
    }
  }
})

test('presentationKeepIds rebuilds TVMs and gates on city switch and line-coupled colour edits', () => {
  const tvm = createModule('tvm', 1, 1, 0, 'tvm-a', 0)
  const gateOld = createModule('gate', 2, 1, 0, 'gate-old', 0)
  const gateNew = createModule('gate-new', 3, 1, 0, 'gate-new', 0)
  const base = {
    name: 'Test',
    nameEn: 'Test',
    cityStyle: 'guangzhou',
    cells: [],
    modules: [tvm, gateOld, gateNew],
    lines: [{ id: '1', name: '1号线', colour: '#edcf3b', psd: 'full', cars: 6, stock: 'A', power: 'overhead' }],
  }

  // City switch guangzhou -> chengdu replaces TVM and both gates.
  const toChengdu = { ...base, cityStyle: 'chengdu' }
  const cityEdit = populationEdit(base, toChengdu)
  assert.ok(cityEdit)
  const keepCity = presentationKeepIds(base, toChengdu, cityEdit)
  assert.equal(keepCity.has('tvm-a'), false)
  assert.equal(keepCity.has('gate-old'), false)
  assert.equal(keepCity.has('gate-new'), false)

  // Primary line colour edit in Chengdu rebuilds TVM + both gates.
  const chengduRecolour = {
    ...toChengdu,
    lines: [{ ...toChengdu.lines[0], colour: '#70d1df' }],
  }
  const cdEdit = populationEdit(toChengdu, chengduRecolour)
  assert.ok(cdEdit)
  const keepCd = presentationKeepIds(toChengdu, chengduRecolour, cdEdit)
  assert.equal(keepCd.has('tvm-a'), false, 'Chengdu TVM follows line colour')
  assert.equal(keepCd.has('gate-old'), false, 'Chengdu classic gate follows line colour')
  assert.equal(keepCd.has('gate-new'), false, 'Chengdu modern gate follows line colour')

  // Primary line colour edit in Zhengzhou rebuilds ONLY gate-new (not TVM, not gate-old).
  const zz = { ...base, cityStyle: 'zhengzhou' }
  const zzRecolour = { ...zz, lines: [{ ...zz.lines[0], colour: '#920783' }] }
  const zzEdit = populationEdit(zz, zzRecolour)
  assert.ok(zzEdit)
  const keepZz = presentationKeepIds(zz, zzRecolour, zzEdit)
  assert.equal(keepZz.has('tvm-a'), true, 'Zhengzhou TVM is fixed colour')
  assert.equal(keepZz.has('gate-old'), true, 'Zhengzhou classic gate is fixed colour')
  assert.equal(keepZz.has('gate-new'), false, 'Zhengzhou modern gate follows line colour')

  // Primary line colour edit in Beijing retains TVM and both gates.
  const bj = { ...base, cityStyle: 'beijing' }
  const bjRecolour = { ...bj, lines: [{ ...bj.lines[0], colour: '#0092bc' }] }
  const bjEdit = populationEdit(bj, bjRecolour)
  assert.ok(bjEdit)
  const keepBj = presentationKeepIds(bj, bjRecolour, bjEdit)
  assert.equal(keepBj.has('tvm-a'), true)
  assert.equal(keepBj.has('gate-old'), true)
  assert.equal(keepBj.has('gate-new'), true)
})

test('line-coupled predicate flags exact photo-verified cities', () => {
  assert.deepEqual(
    CITY_STYLE_IDS.filter(c => tvmUsesPrimaryLine(c)),
    ['chengdu', 'chongqing', 'wuhan'],
  )
  assert.deepEqual(
    CITY_STYLE_IDS.filter(c => gateUsesPrimaryLine(c, 'old')),
    ['chengdu', 'chongqing'],
  )
  assert.deepEqual(
    CITY_STYLE_IDS.filter(c => gateUsesPrimaryLine(c, 'new')),
    ['chengdu', 'chongqing', 'zhengzhou'],
  )
})

test('TVM rear service door lid side returns face outward into the gap rather than inward', () => {
  const mod = createModule('tvm', 0, 0, 0, 'tvm-rear-returns', 0)
  const root = buildModule(mod, ctxFor('guangzhou', '#00a3e0', [mod]))
  const seams = meshByName(root, 'tvm-vent-and-hatch-recesses')
  assert.ok(seams, 'TVM emits vent and hatch recesses')
  const pos = seams.geometry.attributes.position
  const norm = seams.geometry.attributes.normal
  // The rear service door lid sits at y ∈ [0.294, 0.298] with its +x edge at x ≈ 0.2997.
  // Its return wall must face +x (outward into the gap between lid and recess), not -x.
  let checked = 0
  for (let i = 0; i < pos.count; i += 3) {
    const xs = [pos.getX(i), pos.getX(i + 1), pos.getX(i + 2)]
    const ys = [pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)]
    const maxY = Math.max(...ys), minY = Math.min(...ys)
    if (Math.abs(minY - 0.294) < 1e-4 && Math.abs(maxY - 0.298) < 1e-4) {
      const avgX = (xs[0] + xs[1] + xs[2]) / 3
      const nx = norm.getX(i)
      if (Math.abs(avgX - 0.2997) < 0.002) {
        assert.ok(nx > 0.9, `rear lid +x return must face +x (got nx=${nx})`)
        checked++
      } else if (Math.abs(avgX + 0.2997) < 0.002) {
        assert.ok(nx < -0.9, `rear lid -x return must face -x (got nx=${nx})`)
        checked++
      }
    }
  }
  assert.ok(checked >= 4, `verified all rear lid side-return triangles (got ${checked})`)
})
