import * as artworkTest from '../src/render/artwork.ts'
import { trainCabinRefitFor } from '../src/render/models/pieces/TrainCabinRefit.ts'
import { trackTrainCentreV } from '../src/sim/track.ts'
import { TRACK_UNDERFLOOR_DROP, TRACK_BED_DROP, CONTACT_STRIP_Z, CONTACT_WIRE_Z } from '../src/sim/constants.ts'
// Every piece the station can draw, and the handles the scene animates it by.
//
// The module builders are the largest part of the renderer with no test of their
// own: a piece that silently draws nothing, half its parts, or the wrong size looks
// exactly like a slow frame, and nothing in the suite fails. `room-model`,
// `booth-model`, `tv-screen` and `tv-pair` pin their own pieces in detail; this file
// is the **coverage of the rest** — one row per palette piece, built through the real
// dispatcher and the real material kit, checking what it draws:
//
//   * the size it draws (metres, to the millimetre) and how many meshes it takes, so
//     a dropped part, a whole piece that stops being drawn, or one that stops being
//     instanced is a failure and not a silent hole in the station;
//   * the `userData` handles the scene animates a piece by (`wing`, `doors`,
//     `liftCabin`, `escalator`, `adScreen`, `wall`, …) — a piece that loses one stops
//     moving, and nothing throws;
//   * the dimensions that are **contracts with the sim**, not art: the 闸机's 1250 mm,
//     a screen door drawn to the height the graph reserves (`PSD_FULL_HEIGHT` /
//     `PSD_HALF_HEIGHT`), an exit that widens exactly one block per bay, a stair that
//     climbs `STAIR_RISE` over `STAIR_RUN`, a 2 m run that spans two cells;
//   * the consist: `cars × carLength` of body, both ends cabs, one leaf per modelled
//     door, and which end lights white;
//   * the four per-frame setters (`setGateWing`, `setDoors`, `setDoorsSides`,
//     `rollEscalator`), which are the only code that moves a piece already placed.
//
// A row that changes is not automatically a bug — it is a picture of the station
// changing, which is what the player would see too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'

/**
 * A 2D context just real enough for the model kit: style properties remember what
 * they are set to, and `measureText` answers with a width — several builders lay text
 * out from it, so returning nothing stops the build outright.
 */
function stubContext() {
  const store = {}
  return new Proxy(store, {
    get(target, key) {
      if (key in target) return target[key]
      if (key === 'measureText') return (text) => ({ width: String(text ?? '').length * 8 })
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} })
      if (key === 'canvas') return stubCanvas()
      return () => undefined
    },
    set(target, key, value) {
      target[key] = value
      return true
    },
  })
}
const stubCanvas = () => ({ width: 0, height: 0, getContext: () => stubContext() })
globalThis.document = { createElement: () => stubCanvas() }

// The kit and the dispatcher are imported after the DOM stub, the way the scene
// imports them behind a browser: `createModelMaterials` prints its textures at once.
const { buildModule, buildTrain, createModelMaterials, disposeObject, setDoors, setDoorsSides, setGateWing, rollEscalator } = await import('../src/render/models.ts')
const { createModule, toState } = await import('../src/build/model.ts')
const { equipmentReason, moduleFootprint } = await import('../src/sim/placement.ts')
const { buildGraph } = await import('../src/sim/station.ts')
const { cameraRig } = await import('./support/camera-rig.mjs')
const { EquipmentTool } = await import('../src/app/tools/EquipmentTool.ts')
const { PickTool } = await import('../src/app/tools/PickTool.ts')
const { DeleteTool } = await import('../src/app/tools/DeleteTool.ts')
const { SelectTool } = await import('../src/app/tools/SelectTool.ts')
const { MoveController } = await import('../src/app/tools/MoveController.ts')
const { ModuleSystem } = await import('../src/render/scene/systems/ModuleSystem.ts')
const { useStore } = await import('../src/app/store.ts')
const { STOCK, doorCentres, passengerDoorCentres, doorWidthAt, trainLength } = await import('../src/sim/stock.ts')
const { trainOriginForScale, trainScaleForStorey } = await import('../src/sim/stock.ts')
const { STAIR_RISE, STAIR_RUN, STAIR_WIDTH_DOUBLE, STAIR_WIDTH_NARROW, STAIR_WIDTH_TRIPLE, stairFlights, stairRight, stairTurnCells } = await import('../src/sim/stairs.ts')
const { LIFT_STEP, LIFT_RISE, liftExtendedUp, liftLandingRows, liftModule, liftWithDoorSide } = await import('../src/sim/lifts.ts')
const { ESCALATOR_SPEED, ESCALATOR_BALUSTRADE, ESCALATOR_SURFACE_CLEARANCE, ESCALATOR_BASE_BURY, HALF_WALL_T, PSD_FULL_HEIGHT, PSD_HALF_HEIGHT, PSD_FULL_DOOR_WIDTH_SCALE, STAIR_RAIL_PROUD } = await import('../src/sim/constants.ts')
const { RAMP_FOOT } = await import('../src/sim/openings.ts')
const { EXIT_BASE_HEIGHT } = await import('../src/sim/exitLanding.ts')

const { DOOR_SPECS } = await import('../src/sim/doors.ts')
const { TrainSystem } = await import('../src/render/scene/systems/TrainSystem.ts')
const { LiftSystem } = await import('../src/render/scene/systems/LiftSystem.ts')
const { exitHeaderCanvas } = await import('../src/render/models/pieces/ExitModel.ts')
const { buttonCell, plateCell } = await import('../src/render/models/pieces/LiftDetail.ts')
const { CITY_STYLE_IDS } = await import('../src/sim/cityStyles.ts')

test('every city renders exit plates at the aspect of the mesh for all four bay widths', () => {
  for (const cityStyle of CITY_STYLE_IDS) {
    for (const [kind, plateType] of [['exit', 'covered'], ['exit', 'uncovered'], ['exit-doorway-1', 'doorway']]) {
      for (const bays of [1, 2, 3, 4]) {
        const mod = createModule(kind, 0, 0, 0, 'plate')
        mod.cfg.bays = bays
        if (plateType === 'uncovered') mod.cfg.covered = false
        const root = buildModule(mod, { ...ctx, data: { ...data, cityStyle, modules: [mod] } })
        try {
          const faces = []
          root.traverse(object => {
            if (/(?:entrance-sign|rooftop-.*-sign|exit-doorway-sign)$/.test(object.name)) faces.push(object)
          })
          assert.equal(faces.length, cityStyle === 'beijing' && plateType === 'covered' ? 3 : 1)
          for (const face of faces) {
            assert.ok(face.material.isMeshBasicMaterial, `${cityStyle} ${plateType}: plate ink is independent of scene lighting`)
            const { width, height } = face.geometry.parameters
            const image = face.material.map.image
            assert.ok(Math.abs(image.height - image.width * height / width) <= .50001,
              `${cityStyle} ${plateType} ${bays} bays: ${face.name}`)
          }
        } finally {
          disposeObject(root)
        }
      }
    }
  }
})

test('reference city street fasciae clear the portal columns for every width and rotation', () => {
  for (const cityStyle of ['tianjin', 'hangzhou', 'xian', 'zhengzhou']) {
    for (const bays of [1, 2, 3, 4]) for (const rot of [0, 1, 2, 3]) {
      const mod = createModule('exit', 0, 0, 0, cityStyle)
      mod.cfg.bays = bays
      mod.rot = rot
      const root = buildModule(mod, { ...ctx, data: { ...data, cityStyle, modules: [mod] } })
      try {
        root.updateMatrixWorld(true)
        const face = root.getObjectByName(`${cityStyle}-entrance-sign`)
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(face.matrixWorld)
        for (const across of [-.49, 0, .49]) {
          const point = face.localToWorld(new THREE.Vector3(across * face.geometry.parameters.width, 0, 0))
          const ray = new THREE.Raycaster(point.addScaledVector(normal, 2), normal.clone().negate())
          assert.equal(ray.intersectObject(root, true)[0]?.object, face, `${cityStyle}, bays ${bays}, rotation ${rot}, x ${across}`)
        }
      } finally {
        disposeObject(root)
      }
    }
  }
})

test('Tianjin’s side pictogram clears the portal column for every width and rotation', () => {
  for (const bays of [1, 2, 3, 4]) for (const rot of [0, 1, 2, 3]) {
    const mod = createModule('exit', 0, 0, 0, 'tianjin')
    mod.cfg.bays = bays
    mod.rot = rot
    const root = buildModule(mod, { ...ctx, data: { ...data, cityStyle: 'tianjin', modules: [mod] } })
    try {
      root.updateMatrixWorld(true)
      const face = root.getObjectByName('tianjin-column-pictogram')
      const column = root.getObjectsByProperty('name', 'tianjin-portal-column')
        .filter(part => part.position.y > 0)
        .sort((a, b) => a.position.x - b.position.x)[0]
      const clearance = column.position.x - column.geometry.parameters.width / 2
        - (face.position.x + face.geometry.parameters.width / 2)
      assert.ok(clearance >= .09, `side sign clearance for ${bays} bays, rotation ${rot}`)
      for (const side of [-1, 1]) {
        const front = new THREE.Vector3(side * .32, 1, .12).transformDirection(face.parent.matrixWorld)
        for (const across of [-.49, .49]) {
          const point = face.localToWorld(new THREE.Vector3(across * face.geometry.parameters.width, 0, 0))
          const ray = new THREE.Raycaster(point.addScaledVector(front, 2), front.clone().negate())
          assert.equal(ray.intersectObject(root, true)[0]?.object.name, face.name, `street angle for ${bays} bays, rotation ${rot}`)
        }
      }
    } finally {
      disposeObject(root)
    }
  }
})

test('reference city entrance side profiles survive model construction', () => {
  for (const [cityStyle, profile] of [
    ['hangzhou', ['hangzhou-rising-stone-end', 'hangzhou-diagonal-glass-sill']],
    ['xian', ['xian-crimson-side-band', 'xian-steel-end']],
    ['zhengzhou', ['zhengzhou-side-glass']],
  ]) {
    const mod = createModule('exit', 0, 0, 0, cityStyle)
    const root = buildModule(mod, { ...ctx, data: { ...data, cityStyle, modules: [mod] } })
    try {
      for (const name of profile) {
        assert.equal(root.getObjectsByProperty('name', name).length, 2)
      }
      if (cityStyle === 'zhengzhou') {
        const roof = root.getObjectByName('zhengzhou-canopy-roof')
        const lining = root.getObjectByName('zhengzhou-champagne-soffit')
        assert.equal(lining.rotation.x, roof.rotation.x, 'the warm soffit tracks the cantilever')
        assert.ok(box(roof).max.y > box(root.getObjectByName('zhengzhou-portal-column')).max.y + .6)
        assert.equal(lining.material.color.getHexString(), 'c9b48a')
      }
    } finally {
      disposeObject(root)
    }
  }
})

test('city guideposts and virtual exits mount live artwork on every specified face', () => {
  for (const [cityStyle, count] of [['hangzhou', 2], ['tianjin', 4], ['xian', 4], ['zhengzhou', 4]]) {
    for (const kind of ['guidepost', 'exit-virtual']) {
      const mod = createModule(kind, 0, 0, 0, kind)
      const root = buildModule(mod, { ...ctx, data: { ...data, cityStyle, modules: [mod] } })
      try {
        const base = root.getObjectByName(`${cityStyle}-guide-plinth`)
        const faces = root.getObjectsByProperty('name', `${cityStyle}-guide-live-face`)
        assert.equal(faces.length, count)
        assert.equal(new Set(faces.map(face => face.rotation.z)).size, count)
        assert.equal(new Set(faces.map(face => face.material.map)).size, 1)
        if (cityStyle !== 'hangzhou') {
          const size = box(base).getSize(new THREE.Vector3())
          assert.equal(size.x, size.y)
        }
        if (cityStyle === 'tianjin') {
          const neck = root.getObjectByName('tianjin-guide-neck')
          const crown = root.getObjectByName('tianjin-guide-crown')
          const shaft = root.getObjectByName('tianjin-guide-pylon')
          assert.ok(crown.position.z > neck.position.z && neck.position.z > shaft.position.z)
          assert.ok(neck.geometry.parameters.width < shaft.geometry.parameters.width)
          assert.equal(root.getObjectsByProperty('name', 'tianjin-guide-crown-face').length, 4)
        }
      } finally {
        disposeObject(root)
      }
    }
  }
})

test('wide 地面 exit headers keep their text size and fill the full red background', () => {
  const drawHeader = (width) => {
    const recorded = { fills: [], words: [] }
    const context = {
      fillStyle: '#000', font: '', textAlign: '', textBaseline: '',
      fillRect: (...args) => recorded.fills.push({ colour: context.fillStyle, args }),
      fillText: (text, x, y) => recorded.words.push({ text, x, y, font: context.font }),
      measureText: text => ({ width: text.length * 7 }),
      save() {}, restore() {},
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {},
    }
    const previousDocument = globalThis.document
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) }
    try {
      const canvas = exitHeaderCanvas('动物园', 'A口', '', width)
      return { canvas, ...recorded }
    } finally {
      globalThis.document = previousDocument
    }
  }

  const standard = drawHeader(512)
  const wide = drawHeader(1024)
  assert.equal(standard.fills[0].colour, '#c22f28')
  assert.deepEqual(standard.fills[0].args, [0, 0, 512, 96])
  assert.deepEqual(wide.fills[0].args, [0, 0, 1024, 96], 'the wider texture must not leave its unused half transparent/black')
  assert.equal(wide.canvas.width, 1024)
  assert.deepEqual(wide.words.map(({ text, font }) => [text, font]), standard.words.map(({ text, font }) => [text, font]), 'wider bays add spacing without enlarging text')
  assert.equal(standard.words.find(({ text }) => text === '动物园站').x, 280)
  assert.equal(wide.words.find(({ text }) => text === '动物园站').x, 536)
  assert.equal(standard.words.find(({ text }) => text === 'A').x, 427)
  assert.equal(wide.words.find(({ text }) => text === 'A').x, 939)
})

const LINE = {
  id: '5',
  name: '5号线',
  colour: '#c8102e',
  stock: 'B',
  modelScale: .98,
  cars: 6,
  power: 'third-rail',
  psd: 'full',
  headwayProfile: { peak: 150, offpeak: 240, late: 480 },
  alightPerTrain: 420,
  terminus: 'through',
  direction: 'up',
  upTerminus: '文冲',
  downTerminus: '滘口',
  travelSign: 1,
  stations: [],
}

/**
 * The ad-artwork surface a 广告牌 / 电视 prints through, cut down to a lit pane: the
 * real module resolves its WebPs with Vite's `import.meta.glob`, which plain Node has
 * no implementation of. Nothing under test lives there.
 */
const adsStub = {
  adFace: (slug, w, h) => ({ material: new THREE.MeshBasicMaterial({ side: THREE.FrontSide }), geometry: new THREE.PlaneGeometry(w, h), slug }),
  adWindow: (w, h) => adsStub.adFace('metro-security', w, h),
  load: async () => {},
  dispose: () => {},
}

/** A 5 × 4 room footprint with its own perimeter wall columns — what a room draws. */
function roomCells(w = 5, h = 4) {
  const out = []
  for (let x = 4; x < 4 + w; x++) {
    for (let y = 4; y < 4 + h; y++) {
      out.push({ x, y, z: 0, fill: 'solid' })
      if (x !== 4 && x !== 4 + w - 1 && y !== 4 && y !== 4 + h - 1) continue
      for (let dz = 1; dz <= 3; dz++) out.push({ x, y, z: dz, fill: 'solid' })
    }
  }
  return out
}

const mats = createModelMaterials()
// The document the builders read: one line, and the room footprint a room needs.
// Every other piece draws from its own module alone.
let data = { name: '动物园', seed: 7654321, cells: roomCells(), modules: [], lines: [LINE] }
const ctx = {
  mats,
  ads: adsStub,
  data,
  trackCells: new Set(),
  tvPlate: () => new THREE.CanvasTexture(stubCanvas()),
  signFace: () => new THREE.MeshBasicMaterial(),
  finish: () => mats.steel,
  preview: false,
  ownedMats: [],
}

const round = (n) => Math.round(n * 1000) / 1000

test('a Guangzhou exit replaces its shared glazing with a stone elevator bay', () => {
  const exit = createModule('exit', 0, 0, 0, 'exit', 0)
  const shaft = createModule('lift', 3, 1, -5, 'lift', 2)
  shaft.cfg = { style: 'steel', rises: [5, 3] }
  shaft.to = { ...shaft.to, z: 3 }
  const assembled = { ...ctx, data: { ...data, modules: [exit, shaft] } }
  const root = buildModule(exit, assembled)
  const old = buildModule(exit, { ...ctx, data: { ...data, modules: [exit] } })
  const bay = root.getObjectByName('exit-elevator-bay')
  assert.ok(bay?.getObjectByName('exit-elevator-shared-wall'))
  const threshold = bay.getObjectByName('exit-elevator-threshold')
  assert.equal(round(threshold.position.z - 0.015), 0, 'the threshold starts at sidewalk grade')
  assert.ok(bay.getObjectByName('exit-elevator-door-canopy'))
  assert.ok(bay.getObjectByName('exit-elevator-sign').material.map)
  assert.equal(old.getObjectByName('exit-elevator-bay'), undefined)

  const glazingEnd = (model, side) => {
    let end = -Infinity
    model.traverse(mesh => {
      if (mesh.name === 'exit-side-glass' && Math.sign(mesh.position.x - 0.5) === side) {
        mesh.geometry.computeBoundingBox()
        end = Math.max(end, mesh.position.y + mesh.geometry.boundingBox.max.y)
      }
    })
    return round(end)
  }
  assert.equal(glazingEnd(root, 1), 0.5, 'the shared side stops at the lift wall')
  assert.equal(glazingEnd(root, -1), glazingEnd(old, -1), 'the opposite side still reaches the portal')
  const liftRoot = buildModule(shaft, assembled)
  assert.ok(liftRoot.userData.liftLandings.some(group => group.name === 'landing-doors-front'))
  const ghost = buildModule(shaft, { ...assembled, preview: true })
  const worldPosition = model => model.getObjectByName('exit-elevator-threshold').getWorldPosition(new THREE.Vector3()).toArray().map(round)
  assert.deepEqual(worldPosition(ghost), worldPosition(root), 'the proposed shaft previews the exact street portal')
  for (const model of [root, old, liftRoot, ghost]) disposeObject(model)
})

test('the exit casing picks the glass lift and grows it twice from the same street face', () => {
  const exit = createModule('exit', 0, 0, 0, 'exit', 0)
  const shaft = createModule('lift', 3, 1, 0, 'lift', 2)
  shaft.cfg = { style: 'glass', exitId: exit.id, rises: [3] }
  shaft.to = { ...shaft.to, z: 3 }
  const plan = []
  for (const z of [-9, -5, 0]) {
    for (let x = -2; x <= 8; x++) for (let y = -8; y <= 8; y++) plan.push({ x, y, z, fill: 'solid' })
  }
  const fixture = { ...data, cells: plan, modules: [exit, shaft] }
  const assembled = { ...ctx, data: fixture }
  const root = buildModule(exit, assembled)
  root.userData.moduleId = exit.id
  root.userData.moduleType = exit.type
  const meshes = new THREE.Group()
  meshes.add(root)
  meshes.updateMatrixWorld(true)
  const { cam, ctx: cameraContext } = cameraRig()
  cameraContext.stationData = fixture
  cam.modules = { moduleMeshes: meshes }
  const previous = useStore.getState()
  let grownRoot
  try {
    const scene = { setModulePreview() {}, setGhost() {}, setCursor() {} }
    const toolContext = { scene: () => scene, drag: { current: null }, hover: { current: null }, facing: () => undefined }
    const picker = new PickTool(toolContext)
    const equipment = new EquipmentTool(toolContext)
    useStore.setState({ station: toState(fixture), tool: 'pick', pickDraft: null, selected: null, past: [], future: [], liftStyle: 'steel' })
    const aim = (eye, at) => {
      cam.camera.position.set(...eye)
      cam.camera.lookAt(...at)
      cam.camera.updateMatrixWorld(true)
    }
    const placedSurface = () => cam.pick(640, 410, 0, true)
    const press = tool => cam.withPointerPick(() => {
      const hit = placedSurface()
      assert.ok(hit)
      tool.onDown({ clientX: 640, clientY: 410, button: 0, buttons: 1, hit })
    })
    aim([4, 2, 12], [4, 2.001, 4])
    assert.equal(placedSurface().exitLiftId, shaft.id)
    press(picker)
    assert.equal(useStore.getState().selected.key, shaft.id)
    assert.equal(useStore.getState().liftStyle, 'glass')
    aim([0, -1, 12], [0, -0.999, 4])
    assert.equal(placedSurface().moduleId, exit.id)
    assert.equal(placedSurface().exitLiftId, undefined)
    press(picker)
    assert.equal(useStore.getState().selected.key, exit.id)

    useStore.setState({ moduleType: 'lift', liftInterval: 5 })
    aim([9, 2, 1.5], [4, 2, 1.5])
    assert.equal(placedSurface().exitLiftId, shaft.id)
    press(equipment)
    useStore.setState({ liftInterval: 4 })
    press(equipment)
    const station = useStore.getState().station
    const grown = station.modules.find(m => m.id === shaft.id)
    assert.equal(grown.from.z, -9)
    assert.equal(grown.to.z, 3)
    assert.deepEqual(grown.cfg, { style: 'glass', exitId: exit.id, rises: [4, 5, 3] })
    aim([4, 2, 12], [4, 2.001, 4])
    press(equipment)
    assert.equal(useStore.getState().station, station, 'the casing roof still refuses upward growth')

    grownRoot = buildModule(grown, { ...ctx, data: station })
    const glass = []
    grownRoot.traverse(part => { if (part.name === 'shaft-glass') glass.push(part.getWorldPosition(new THREE.Vector3()).z) })
    assert.ok(glass.some(z => z < -4) && glass.some(z => z > -4 && z < 1))
    assert.ok(grownRoot.getObjectByName('cabin-glass'))
    for (const z of [-9, -5, 0]) {
      const group = grownRoot.userData.liftLandings.find(landing => landing.position.z === z - grown.from.z)
      assert.equal(group?.userData.doors[0].material.transparent, z < 0, 'only the street landing has steel doors')
    }
  } finally {
    useStore.setState(previous)
    cam.dispose()
    disposeObject(root)
    if (grownRoot) disposeObject(grownRoot)
  }
})

test('deleting, selecting, and hovering an attached exit elevator target only the elevator and isolate bounds', () => {
  const exit = createModule('exit', 0, 0, 0, 'exit', 0)
  const shaft = createModule('lift', 3, 1, 0, 'lift', 2)
  shaft.cfg = { style: 'glass', exitId: exit.id, rises: [3] }
  shaft.to = { ...shaft.to, z: 3 }
  const plan = []
  for (const z of [-5, 0]) {
    for (let x = -2; x <= 8; x++) for (let y = -8; y <= 8; y++) plan.push({ x, y, z, fill: 'solid' })
  }
  const fixture = { ...data, cells: plan, modules: [exit, shaft] }
  const assembled = { ...ctx, data: fixture }
  const exitRoot = buildModule(exit, assembled)
  exitRoot.userData.moduleId = exit.id
  exitRoot.userData.moduleType = exit.type
  const liftRoot = buildModule(shaft, assembled)
  liftRoot.userData.moduleId = shaft.id
  liftRoot.userData.moduleType = shaft.type
  const exitPreview = buildModule(exit, { ...assembled, preview: true })
  const liftPreview = buildModule(shaft, { ...assembled, preview: true })
  const { cam, ctx: cameraContext } = cameraRig()
  cameraContext.scene = new THREE.Scene()
  cameraContext.stationData = fixture
  const moduleSys = new ModuleSystem(cameraContext)
  moduleSys.moduleMeshes.add(exitRoot, liftRoot)
  moduleSys.moduleMeshes.updateMatrixWorld(true)
  moduleSys.moduleRootsById.set(exit.id, exitRoot)
  moduleSys.moduleRootsById.set(shaft.id, liftRoot)
  cam.modules = moduleSys
  const previous = useStore.getState()
  try {
    // Exit preview excludes the attached elevator bay; lift preview includes it.
    assert.equal(exitPreview.getObjectByName('exit-elevator-bay'), undefined, 'exit preview excludes attached elevator bay')
    assert.ok(liftPreview.getObjectByName('exit-elevator-bay'), 'lift preview includes attached elevator bay')

    // Selection bounds isolate exit head-house from elevator bay and include the bay on the lift.
    moduleSys.setSelection(exit.id)
    const exitBox = moduleSys.selectionHelper.box.clone()
    moduleSys.setSelection(shaft.id)
    const liftBox = moduleSys.selectionHelper.box.clone()
    assert.ok(exitBox.max.x < 3.2, `exit selection box stops before elevator bay (max.x=${exitBox.max.x})`)
    assert.ok(liftBox.min.x > 2.5 && liftBox.max.x > 5.0, `lift selection box wraps elevator bay (${liftBox.min.x}..${liftBox.max.x})`)
    assert.ok(liftBox.max.z > 4.0, `lift selection box reaches street bay cap (max.z=${liftBox.max.z})`)

    let previewed = null
    const scene = {
      setModulePreview(mod) { previewed = mod },
      setHoverHighlight() {},
      setCollisionHighlight() {},
      setFencePreview() {},
      setGhost() {},
      setCursor() {},
      pickAgent: () => null,
      pickPerson: () => null,
      pickModule: (x, y) => cam.pickModule(x, y),
      pickModuleHit: (x, y) => cam.pickModuleHit(x, y),
    }
    const toolContext = {
      scene: () => scene,
      drag: { current: null },
      hover: { current: null },
      facing: () => undefined,
      solids: () => new Set(),
      pickModule: (x, y) => cam.pickModule(x, y),
    }
    const del = new DeleteTool(toolContext)
    const select = new SelectTool(toolContext)
    const move = new MoveController(toolContext)
    const equipment = new EquipmentTool(toolContext)
    const aim = (eye, at) => {
      cam.camera.position.set(...eye)
      cam.camera.lookAt(...at)
      cam.camera.updateMatrixWorld(true)
    }

    // Oblique view across the elevator casing toward the exit head-house behind it.
    aim([9, 2, 2.5], [1, 1, 1.5])
    assert.equal(cam.pickModule(640, 410), shaft.id, 'pickModule on elevator casing returns attached lift')
    assert.equal(cam.pickModuleHit(640, 410)?.moduleId, shaft.id, 'pickModuleHit on elevator casing returns attached lift')

    useStore.setState({ station: toState(fixture), tool: 'delete', selected: null, moveDraft: null, past: [], future: [] })
    // Hovering Delete over elevator casing previews ONLY the elevator, even when hit.cell lies in the exit.
    cam.withPointerPick(() => {
      const hit = { cell: [1, 0, 0], place: [1, 0, 1], solid: true, normal: [0, 0, 1], point: [1.5, 0.5, 1] }
      del.onMove({ clientX: 640, clientY: 410, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
    })
    assert.equal(previewed?.id, shaft.id, 'Delete hover on elevator casing previews only the elevator')

    // Select hover & left-click on elevator casing select only the elevator.
    useStore.setState({ tool: 'select', selected: null })
    cam.withPointerPick(() => {
      const hit = { cell: [1, 0, 0], place: [1, 0, 1], solid: true, normal: [0, 0, 1], point: [1.5, 0.5, 1] }
      select.onMove({ clientX: 640, clientY: 410, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
      assert.equal(previewed?.id, shaft.id, 'Select hover on elevator casing highlights only the elevator')
      select.onDown({ clientX: 640, clientY: 410, button: 0, buttons: 1, shiftKey: false, hit, preventDefault() {} })
    })
    assert.equal(useStore.getState().selected?.key, shaft.id, 'Select click on elevator casing selects only the elevator')

    // Move tool on elevator casing does not lift the exit.
    useStore.setState({ tool: 'move', moveDraft: null })
    cam.withPointerPick(() => {
      const hit = { cell: [1, 0, 0], place: [1, 0, 1], solid: true, normal: [0, 0, 1], point: [1.5, 0.5, 1] }
      move.onMove({ clientX: 640, clientY: 410, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
      assert.equal(previewed?.id, shaft.id, 'Move hover on elevator casing highlights only the elevator')
      move.onDown({ clientX: 640, clientY: 410, button: 0, buttons: 1, shiftKey: false, hit, preventDefault() {} })
    })
    assert.equal(useStore.getState().moveDraft, null, 'Move click on elevator casing does not lift the exit')

    // Delete click on elevator casing removes ONLY the elevator and leaves the exit intact.
    useStore.setState({ tool: 'delete', selected: null })
    cam.withPointerPick(() => {
      const hit = { cell: [1, 0, 0], place: [1, 0, 1], solid: true, normal: [0, 0, 1], point: [1.5, 0.5, 1] }
      del.onDown({ clientX: 640, clientY: 410, button: 0, buttons: 1, shiftKey: false, hit, preventDefault() {} })
      del.onUp({ clientX: 640, clientY: 410, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
    })
    assert.deepEqual(useStore.getState().station.modules.map(m => m.id), [exit.id], 'Delete click on elevator removes only the elevator')

    // Restore and verify EquipmentTool lift right-click on elevator casing removes only the elevator.
    useStore.setState({ station: toState(fixture), tool: 'module', moduleType: 'lift', selected: null })
    cam.withPointerPick(() => {
      const hit = { cell: [1, 0, 0], place: [1, 0, 1], solid: true, normal: [0, 0, 1], point: [1.5, 0.5, 1] }
      equipment.onDown({ clientX: 640, clientY: 410, button: 2, buttons: 2, shiftKey: false, hit, preventDefault() {} })
    })
    assert.deepEqual(useStore.getState().station.modules.map(m => m.id), [exit.id], 'Lift right-click on elevator casing removes only the elevator')

    // Restore and verify Delete on the exit head-house removes ONLY the exit (leaving the elevator).
    useStore.setState({ station: toState(fixture), tool: 'delete', selected: null })
    aim([0, -1, 12], [0, -0.999, 4])
    assert.equal(cam.pickModule(640, 410), exit.id, 'pickModule on exit head-house returns the exit')
    cam.withPointerPick(() => {
      const hit = { cell: [3, 1, 0], place: [3, 1, 1], solid: true, normal: [0, 0, 1], point: [3.5, 1.5, 1] }
      del.onMove({ clientX: 640, clientY: 410, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
      assert.equal(previewed?.id, exit.id, 'Delete hover on exit head-house previews only the exit')
      del.onDown({ clientX: 640, clientY: 410, button: 0, buttons: 1, shiftKey: false, hit, preventDefault() {} })
      del.onUp({ clientX: 640, clientY: 410, button: 0, buttons: 0, shiftKey: false, hit, preventDefault() {} })
    })
    assert.deepEqual(useStore.getState().station.modules.map(m => m.id), [shaft.id], 'Delete click on exit head-house removes only the exit')
  } finally {
    useStore.setState(previous)
    moduleSys.disposeSelection()
    cam.dispose()
    disposeObject(exitRoot)
    disposeObject(liftRoot)
    disposeObject(exitPreview)
    disposeObject(liftPreview)
  }
})

test('a rear elevator bay trims the middle of its side and leaves the main doorway glazed', () => {
  const exit = createModule('exit', 0, 0, 0, 'exit', 0)
  const shaft = createModule('lift', 3, -4, 0, 'lift', 2)
  shaft.cfg = { size: 3, exitId: exit.id, rises: [3] }
  shaft.to = { ...shaft.to, z: 3 }
  const assembled = { ...ctx, data: { ...data, modules: [exit, shaft] } }
  const root = buildModule(exit, assembled)
  const bay = root.getObjectByName('exit-elevator-bay')
  assert.equal(round(bay.getObjectByName('exit-elevator-threshold').getWorldPosition(new THREE.Vector3()).y), -0.986)
  const glass = []
  root.traverse(part => {
    if (part.name === 'exit-side-glass' && part.position.x > 0.5) glass.push(part.position.y)
  })
  assert.ok(glass.some(y => y < -4.5))
  assert.ok(glass.some(y => y > -1.5))
  assert.ok(glass.every(y => y <= -4.5 || y >= -1.5))
  disposeObject(root)
})

test('an uncovered exit accepts a rear bay and draws its portal facing away from the hall', () => {
  const exit = createModule('exit-uncovered-2', 0, 0, 0, 'exit', 0)
  const shaft = createModule('lift', 0, -7, 0, 'lift', 0)
  shaft.cfg = { exitId: exit.id, rises: [3] }
  shaft.to = { ...shaft.to, z: 3 }
  const root = buildModule(exit, { ...ctx, data: { ...data, modules: [exit, shaft] } })
  const threshold = root.getObjectByName('exit-elevator-threshold').getWorldPosition(new THREE.Vector3())
  assert.equal(round(threshold.y), -7.014)
  assert.ok(root.getObjectByName('exit-elevator-shared-wall'))
  disposeObject(root)
})

const dims = (size) => size.split('×').map(Number)
const box = (group) => {
  group.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(group)
}
const sizeOf = (group) => {
  const s = box(group).getSize(new THREE.Vector3())
  return `${round(s.x)}×${round(s.y)}×${round(s.z)}`
}

/** Build one module the way the scene does, and measure what came back. */
function build(mod, preview = false) {
  ctx.data = data = { ...data, modules: [mod] }
  ctx.preview = preview
  const group = buildModule(mod, ctx)
  ctx.preview = false
  if (!group) return null
  let meshes = 0
  let instanced = 0
  const groupKeys = new Set(Object.keys(group.userData ?? {}))
  const meshKeys = new Set()
  group.traverse((o) => {
    if (!o.isMesh) return
    meshes++
    if (o.isInstancedMesh) instanced++
    for (const k of Object.keys(o.userData ?? {})) meshKeys.add(k)
  })
  return { group, meshes, instanced, size: sizeOf(group), groupKeys, meshKeys }
}

const palette = (id, rot = 0, dir = 'up', door = 'lane', at = [4, 4, 0]) => createModule(id, at[0], at[1], at[2], 'm-' + id, rot, undefined, dir, door, [LINE])

test('escalator newel lights show entry arrows and exit bars facing their landings', () => {
  for (const width of [1, 2, 3]) for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
    const { group } = build(createModule('escalator', 4, 4, 0, 'lights', rot, width, dir))
    group.updateMatrixWorld(true)
    const lights = []
    group.traverse((o) => { if (o.name === 'escalator-indicator') lights.push(o) })
    assert.equal(lights.length, 4, 'a light on each newel at both landings')
    const entry = lights.filter((o) => o.userData.indication === 'entry')
    const stop = lights.filter((o) => o.userData.indication === 'stop')
    assert.equal(entry.length, 2)
    assert.equal(stop.length, 2)
    const entryCentre = entry[0].getWorldPosition(new THREE.Vector3())
    const exitCentre = stop[0].getWorldPosition(new THREE.Vector3())
    assert.equal(Math.sign(exitCentre.z - entryCentre.z), dir === 'up' ? 1 : -1,
      'up enters below and stops above; down reverses the landing lights')
    const travel = new THREE.Vector3(1, 0, 0).applyQuaternion(group.quaternion)
    travel.z = 0
    travel.normalize()
    for (const light of lights) {
      const isEntry = light.userData.indication === 'entry'
      const symbol = light.getObjectByName(isEntry ? 'entry-arrow' : 'stop-bar')
      assert.ok(symbol)
      assert.equal(symbol.material, isEntry ? mats.ledGreen : mats.ledRed)
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(symbol.getWorldQuaternion(new THREE.Quaternion()))
      assert.ok(facing.dot(travel) * (isEntry ? -1 : 1) > 0.999, 'light faces the approaching passenger')
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(symbol.getWorldQuaternion(new THREE.Quaternion()))
      assert.ok(up.z > 0.8, 'arrow points upward on the display at every rotation')
    }
  }
})

test('a wider escalator has one continuous moving band and only two outer balustrades', () => {
  for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
    const narrow = build(createModule('escalator', 4, 4, 0, 'narrow', rot, 1, dir))
    for (const width of [2, 3]) {
      const wide = build(createModule('escalator', 4, 4, 0, 'wide', rot, width, dir))
      assert.equal(wide.meshes, narrow.meshes, 'widening adds no second escalator or centre rails')
      let bands = 0
      let glass = 0
      wide.group.traverse((o) => {
        if (o.userData.escalator) bands++
        if (o.isMesh && o.material === mats.glass) glass++
      })
      assert.equal(bands, 1)
      assert.equal(glass, 2, 'glass only at the outer edges')
      const part = wide.group.userData.escalator.parts[0]
      part.geometry.computeBoundingBox()
      assert.equal(round(part.geometry.boundingBox.max.y - part.geometry.boundingBox.min.y), width === 3 ? 1.74 : 1.16, 'thickened wide escalator shells keep realistic step proportions inside the exact plan profile')
      const bounds = box(wide.group)
      const size = bounds.getSize(new THREE.Vector3())
      assert.equal(round(rot % 2 === 0 ? size.x : size.y), width, 'landing aprons fit exactly inside the plan blocks')
      rollEscalator(wide.group.userData.escalator, 2)
      assert.ok(wide.group.userData.escalator.phase > 0)
    }
  }
})

test('double- and triple-storey escalators draw every plan width', () => {
  for (const span of ['double', 'triple']) for (const width of [2, 3]) {
    const mod = createModule('escalator', 4, 4, 0, `${span}-${width}`, 0, width, 'up', 'lane', [], undefined, {
      escalatorSpan: span, doubleRampLength: 'long', tripleRampLength: 'long',
    })
    const { group } = build(mod)
    const size = box(group).getSize(new THREE.Vector3())
    assert.equal(round(size.x), width, `${span} width ${width} draws its block span`)
    let bands = 0
    let glass = 0
    group.traverse((o) => {
      if (o.userData.escalator) bands++
      if (o.isMesh && o.material === mats.glass) glass++
    })
    assert.equal(bands, 1, `${span} width ${width} keeps one moving band`)
    assert.equal(glass, 2, `${span} width ${width} keeps two outer balustrades`)
    const part = group.userData.escalator.parts[0]
    part.geometry.computeBoundingBox()
    assert.equal(round(part.geometry.boundingBox.max.y - part.geometry.boundingBox.min.y), width === 3 ? 1.74 : 1.16)
  }
})

test('escalator glass fills the rounded handrail returns at both ends', () => {
  for (const width of [1, 2, 3]) for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
    const mod = createModule('escalator', 4, 4, 0, 'glass-ends', rot, width, dir)
    const { group } = build(mod)
    const panes = group.children.filter((o) => o.material === mats.glass)
    assert.equal(panes.length, 2, 'each outer side contains one merged panel mesh')
    const len = group.children.find((o) => o.name === 'truss').geometry.parameters.width
    for (const pane of panes) {
      pane.geometry.computeBoundingBox()
      const bounds = pane.geometry.boundingBox
      assert.equal(round(bounds.min.x), -0.5, 'glass reaches the centre of the starting rounded return')
      assert.equal(round(bounds.max.x), round(len + 0.5), 'glass reaches the centre of the other return')
      assert.ok(Math.abs(bounds.min.z) < 1e-6)
      assert.equal(round(bounds.max.z), 1)
      const positions = pane.geometry.attributes.position
      let left = 0, right = 0
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i), z = positions.getZ(i)
        if (x >= 0 && x <= len) continue
        const endX = x < 0 ? 0 : len
        assert.ok((x - endX) ** 2 + (z - 0.5) ** 2 <= 0.25 + 1e-6,
          'rounded infill stays within the handrail curve instead of adding square corners')
        if (x < -0.49) left++
        if (x > len + 0.49) right++
      }
      assert.ok(left > 0 && right > 0, 'both previously empty ends carry glass')
    }
  }
})

test('both ramp bands carry recessed treads and combs, with segmented glass or steel sides', () => {
  for (const type of ['escalator', 'walkway']) {
    const mod = createModule(type, 4, 4, 0, type, 0, 2)
    const { group } = build(mod)
    const roll = group.userData.escalator
    const tread = new THREE.Mesh(roll.parts[0].geometry, mats.rampTread)
    const ray = new THREE.Raycaster()
    const top = (mesh, y) => {
      ray.set(new THREE.Vector3(0, y, 1), new THREE.Vector3(0, 0, -1))
      return ray.intersectObject(mesh)[0].point.z
    }
    const width = type === 'escalator' ? 1.16 : 1.52, pitch = width / Math.round(width / 0.023)
    assert.ok(Math.abs(top(tread, -width / 2 + pitch * 0.2)) < 1e-6)
    assert.ok(Math.abs(top(tread, -width / 2 + pitch * 0.78) + 0.008) < 1e-6)
    const comb = new THREE.Mesh(group.getObjectByName('comb-plate').geometry, mats.rampSteel)
    assert.ok(Math.abs(top(comb, -width / 2 + pitch * 0.78) + 0.003) < 1e-6)

    const grip = group.getObjectByName('landing-grip-plate')
    assert.ok(Math.abs(Math.abs(grip.rotation.z - group.getObjectByName('comb-plate').rotation.z) - Math.PI / 2) < 1e-6,
      'landing grooves run across the belt')
    assert.ok(group.getObjectByName('side-skirt-trim'), 'the skirt has a kick strip and separate panels')
    assert.ok(group.getObjectByName('newel-shoe'), 'the handrail return seats in a shaped shoe')

    const pane = group.getObjectByName('escalator-balustrade')
    assert.equal(pane.material, mats.glass, 'saved ramps with no finish use glass')
    const seam = roll.inclineLen / Math.ceil(roll.inclineLen / 1.7)
    const glass = new THREE.Mesh(pane.geometry, pane.material)
    ray.set(new THREE.Vector3(seam, -1, 0.6), new THREE.Vector3(0, 1, 0))
    assert.equal(ray.intersectObject(glass).length, 0, 'adjacent panes have a real joint')
    ray.ray.origin.x += 0.02
    assert.ok(ray.intersectObject(glass).length > 0, 'glass starts again across the joint')

    mod.cfg.style = 'steel'
    const { group: metal } = build(mod)
    assert.equal(metal.getObjectByName('escalator-balustrade').material, mats.rampSteel)
    assert.equal(metal.getObjectByName('escalator-handrail').material, mats.rampRubber)
  }
})

test('escalator steps flatten smoothly at both combs and wrap while hidden', () => {
  for (const width of [1, 2, 3]) for (const dir of ['up', 'down']) {
    const { group } = build(createModule('escalator', 4, 4, 0, 'terminal', 0, width, dir))
    const roll = group.userData.escalator
    const matrix = new THREE.Matrix4()
    const scale = new THREE.Vector3()
    const position = new THREE.Vector3()
    const rotation = new THREE.Quaternion()
    let lowerFlat = false
    let upperFlat = false
    let partialRiser = false
    let hidden = false
    for (let frame = 0; frame < 64; frame++) {
      rollEscalator(roll, 0.07)
      for (let i = 0; i < roll.count; i++) {
        roll.parts[0].getMatrixAt(i, matrix)
        matrix.decompose(position, rotation, scale)
        if (matrix.getMaxScaleOnAxis() < 0.01) { hidden = true; continue }
        assert.ok(position.z >= 0.015 - 1e-5 && position.z <= 5.015 + 1e-5, 'no tread leaps above a landing')
        if (Math.abs(position.z - 0.015) < 1e-5) lowerFlat = true
        if (Math.abs(position.z - 5.015) < 1e-5) upperFlat = true
        roll.risers.getMatrixAt(i, matrix)
        matrix.decompose(position, rotation, scale)
        const riserScale = Math.abs(matrix.elements[10])
        assert.ok(riserScale <= 1.001, 'no terminal step keeps an oversized riser')
        if (riserScale < 1e-6) assert.ok(matrix.getMaxScaleOnAxis() < 1e-6, 'a collapsed riser disappears completely instead of leaving a flat strip past the comb')
        if (riserScale > 0.01 && riserScale < 0.99) partialRiser = true
      }
    }
    assert.ok(lowerFlat && upperFlat, 'both ends carry level steps')
    assert.ok(partialRiser, 'risers shrink gradually through the bend')
    assert.ok(hidden, 'step return is covered by the fixed combs')
    const skirts = []
    const shoes = []
    group.traverse((o) => {
      if (o.name === 'side-skirt') skirts.push(o)
      if (o.name === 'newel-shoe') shoes.push(o)
    })
    assert.equal(skirts.length, 2)
    const expectedSkirtWidth = width === 3 ? 0.62 : width === 2 ? 0.41 : 0.18
    const trussLen = group.getObjectByName('truss').geometry.parameters.width
    for (const skirt of skirts) {
      skirt.geometry.computeBoundingBox()
      assert.equal(round(skirt.geometry.boundingBox.max.y - skirt.geometry.boundingBox.min.y), expectedSkirtWidth,
        `the formed skirt retains its ${Math.round(expectedSkirtWidth * 100)} cm width`)
      assert.ok(skirt.geometry.boundingBox.min.x >= 0.004 && skirt.geometry.boundingBox.max.x <= trussLen - 0.004,
        'skirt end faces stay inset inside the truss end planes to avoid coplanar z-fighting')
    }
    if (width >= 2) {
      const outerLimit = width / 2 - 0.01
      for (const shoe of shoes) {
        shoe.geometry.computeBoundingBox()
        const maxAbsY = Math.max(
          Math.abs(shoe.position.y + shoe.geometry.boundingBox.min.y),
          Math.abs(shoe.position.y + shoe.geometry.boundingBox.max.y),
        )
        assert.ok(maxAbsY <= outerLimit - 0.004, 'newel shoe outer flank stays inset inside the side-skirt outer face')
      }
    }
  }
})

test('vending variants share shelf stock and reserve their rotated cabinet cells', () => {
  const wide = createModule('vending-wide', 4, 4, -5, 'wide', 1)
  const atm = createModule('atm', 2, 4, -5, 'atm', 0)
  const standard = createModule('vending', 1, 4, -5, 'vending', 0)
  const floor = (x, y) => ({ x, y, z: -5, fill: 'solid' })
  const cells = Array.from({ length: 18 }, (_, i) => floor(i % 6 + 1, 3 + Math.floor(i / 6)))
  assert.deepEqual(moduleFootprint(wide), [[4, 4], [4, 5]])
  assert.deepEqual(moduleFootprint(atm), [[2, 4]])
  assert.equal(equipmentReason(cells.filter(c => c.x !== 4 || c.y !== 5), [], wide), 'floor')
  assert.equal(equipmentReason(cells, [], wide), '')
  assert.equal(equipmentReason(cells, [wide], createModule('atm', 4, 5, -5, 'blocked', 0)), 'occupied')
  const graph = buildGraph({ cells, modules: [wide, atm, standard], lines: [], seed: 1 })
  assert.equal(graph.nodeIndex.has('4,5,-5'), false)
  assert.deepEqual(graph.stops.map(stop => stop.moduleId), ['wide', 'vending'])
  assert.equal(Math.floor(graph.stops[0].y), 5, 'passengers approach the wide payment console')

  for (const [mod, width, detail] of [
    [standard, .82, 'stock-bottles'], [wide, 2, 'stock-bags'], [atm, 1, 'safe-door'],
  ]) {
    const { group } = build({ ...mod, rot: 0 })
    assert.equal(round(box(group).getSize(new THREE.Vector3()).x), width)
    assert.ok(group.getObjectByName(detail), detail)
    assert.ok(group.getObjectByName('keypad-button'))
    assert.ok(group.getObjectByName('hatch-gap'))
    if (mod !== atm) assert.ok(group.getObjectByName('stock-printed-labels'))
  }
})

test('vending cabinet seams have a clear recess and ATM panels have a smooth finish', () => {
  for (const id of ['vending', 'vending-wide']) {
    const { group } = build(createModule(id, 0, 0, 0, id, 0))
    group.updateMatrixWorld(true)
    const panels = group.getObjectsByProperty('name', 'side-access-panel')
    assert.equal(panels.length, 2)
    assert.equal(group.getObjectByName('side-vent'), undefined)
    for (const panel of panels) {
      const side = Math.sign(panel.position.x)
      const cast = (y, z) => {
        const origin = panel.parent.localToWorld(new THREE.Vector3(side * 2, y, z))
        const ray = new THREE.Raycaster(origin, new THREE.Vector3(-side, 0, 0))
        return ray.intersectObject(group, true)[0]
      }
      const { y, z } = panel.position
      const halfDepth = panel.geometry.parameters.height / 2
      const skin = cast(y + halfDepth + .012, z)
      const insert = cast(y, z)
      const seam = cast(y + halfDepth + .002, z)
      assert.equal(skin.object.name, 'cabinet-side')
      assert.equal(insert.object, panel)
      assert.equal(seam.object.name, 'side-panel-recess')
      assert.ok(skin.distance < insert.distance && insert.distance < seam.distance)
    }
  }

  const { group } = build(createModule('atm', 0, 0, 0, 'atm', 0))
  for (const name of ['atm-rear-cabinet', 'safe-door']) {
    assert.equal(group.getObjectByName(name).material, mats.machineSteel)
    assert.equal(mats.machineSteel.map, null)
  }
})

test('machine UI textures match their physical face aspect ratios', () => {
  for (const id of ['vending', 'vending-wide', 'atm']) {
    const { group } = build(createModule(id, 0, 0, 0, id, 0))
    const faces = id === 'atm' ? ['atm-marquee', 'atm-display'] : ['vending-display', 'vending-base-label']
    for (const name of faces) {
      const face = group.getObjectByName(name)
      const { width, height } = face.geometry.parameters
      const texture = face.material.map.image
      assert.ok(Math.abs(texture.width / texture.height - width / height) < 1e-9, `${id} ${name}`)
    }
  }
})

test('escalator landing aprons sit above floor caps, with no coplanar top faces', () => {
  for (let rot = 0; rot < 4; rot++) for (const width of [1, 2, 3]) for (const dir of ['up', 'down']) {
    const mod = createModule('escalator', 4, 4, 0, 'clearance', rot, width, dir)
    const { group } = build(mod)
    const tops = []
    group.traverse((o) => { if (o.name === 'landing-deck') tops.push(box(o).max.z) })
    assert.deepEqual(tops.sort((a, b) => a - b).map(round), [1 + ESCALATOR_SURFACE_CLEARANCE, 6 + ESCALATOR_SURFACE_CLEARANCE], 'both metal aprons clear their floor by 5 mm')
  }
})
/**
 * A 站名 is cut from the **station's name**, not from its palette id, so it is
 * built through the whole document (`data.name` is 动物园 here): its panel is three
 * cells wide for a three-character name, which is the number the row below pins.
 */
const calligraphy = (id) => createModule(id, 4, 4, 0, 'm-' + id, 0, undefined, 'up', 'lane', data)
const room = (type, kind, extra = {}) => ({ id: `${type}-1`, type, x: 4, y: 4, z: 0, w: 5, h: 4, rot: 0, cfg: { kind, door: [[6, 4]], ...extra } })
const edge = (psd, side = 'left', dir = 'up') => ({ id: `edge-${psd}`, type: 'platform-edge', x: 4, y: 4, z: 0, w: 8, rot: 0, cfg: { name: '站台门', line: '5', dir, side, psd, from: 'track-1' } })

test('PSD station plaques and yellow lights stay centred over door openings on either bank', () => {
  for (const side of ['left', 'right']) for (const dir of ['up', 'down']) {
    const group = build({ ...edge('full', side, dir), w: 24 }).group
    const plaques = group.children.filter(o => o.name === 'psd-station-header')
    const lights = group.children.filter(o => o.name === 'psd-station-light')
    const leaves = group.userData.doors.filter(o => o.name === 'psd-door-glass')
    assert.ok(plaques.length > 1, 'station/route alternation recurs along the screen')
    assert.equal(plaques.length, leaves.length / 2)
    assert.equal(lights.length, plaques.length)
    for (let i = 0; i < plaques.length; i++) {
      assert.ok(Math.abs(plaques[i].position.x - (leaves[2*i].position.x + leaves[2*i+1].position.x) / 2) < 1e-6)
      assert.equal(lights[i].position.x, plaques[i].position.x)
      assert.ok(lights[i].position.z < plaques[i].position.z, 'yellow light sits below the station ink')
      assert.equal(lights[i].geometry.type, 'SphereGeometry', 'indicator is a raised oval lens')
      assert.equal(round(lights[i].scale.x * 2), 0.15, 'lens is 15 cm wide')
      assert.equal(round(lights[i].scale.z * 2), 0.064, 'lens is 6.4 cm tall')
      assert.equal(round(plaques[i].geometry.parameters.height), 0.6, 'header is 60 cm tall')
      assert.equal(round(leaves[0].geometry.parameters.height), 2.23, 'door glass sits cleanly between the 6 cm top and bottom rails')
      assert.equal(plaques[i].material.side, THREE.FrontSide)
    }
  }
})
test('D platform openings match the paired passenger doors and skip the narrow cab crew doors', () => {
  const line={...LINE,stock:'D',cars:8}
  for (const psd of ['half','full']) {
    const mod={...edge(psd),w:161}
    const group=buildModule(mod,{...ctx,data:{...data,lines:[line],modules:[mod]}})
    const leaves=group.userData.doors.filter(o=>o.name==='psd-door-glass')
    const centres=passengerDoorCentres(line)
    assert.equal(centres.length,doorCentres(line).length-2)
    assert.equal(leaves.length,centres.length*2)
    for (let i=0;i<centres.length;i++) {
      const centre=(leaves[i*2].position.x+leaves[i*2+1].position.x)/2+0.5-mod.w/2
      assert.ok(Math.abs(centre-centres[i])<1e-6,'screen opening keeps the train door centre')
      const scale=psd==='half'?1:PSD_FULL_DOOR_WIDTH_SCALE
      const expected=doorWidthAt(line,centres[i])*scale/2 + 0.20
      assert.ok(Math.abs(leaves[i*2].geometry.parameters.width-expected)<1e-6,'each screen opening uses its matching train doorway width')
    }
    disposeObject(group)
  }
})
const track = (cfg) => ({ id: 'track-1', type: 'track', x: 4, y: 4, z: 0, w: 8, d: 3, rot: 0, cfg: { line: '5', power: 'third-rail', dir: 'up', ...cfg } })

/**
 * One row per piece: the label, the module, the meshes it draws and the size its
 * bounding box spans in metres. The count is exact on purpose — a part that stops
 * being built is invisible in every other way.
 */
const PIECES = [
  ['闸机 lane', palette('gate'), 47, '1×1.5×1.02'],
    ['闸机 fence', palette('gate', 0, 'up', 'fence'), 59, '1.015×1.5×1.02'],
    ['玻璃围栏', palette('fence'), 18, '1.03×0.11×0.999'],
  ['售票机', palette('tvm'), 32, '0.74×0.671×1.84'],
  ['座椅 不锈钢 1 m', palette('bench-steel-1'), 22, '0.9×0.49×0.49'],
  ['座椅 不锈钢 2 m', palette('bench-steel-2'), 22, '1.9×0.49×0.49'],
  ['座椅 靠背 1 m', palette('bench-seat-1'), 55, '0.764×0.68×0.989'],
  ['座椅 连排 2 m', palette('bench-seat-2'), 123, '1.882×0.68×0.989'],
  ['座椅 冲孔 1 m', palette('bench-perforated-1'), 54, '0.764×0.68×0.991'],
  ['座椅 冲孔 2 m', palette('bench-perforated-2'), 108, '1.882×0.68×0.991'],
  ['货架', palette('shelf'), 26, '0.96×0.503×1.9'],
  ['办公桌', palette('desk'), 56, '0.98×0.965×1.22'],
  ['收银台', palette('checkout'), 45, '1×0.881×1.393'],
  ['厕所隔间', palette('cubicle'), 45, '1.07×1.064×1.978'],
  ['洗手池', palette('sink'), 22, '1×0.58×0.476'],
  ['镜子 1×1', palette('mirror'), 8, '1×0.032×1'],
  ['垃圾桶', palette('bin'), 32, '0.88×0.42×0.95'],
  ['灭火器', palette('extinguisher'), 20, '0.6×0.374×0.8'],
  ['时钟', palette('clock'), 131, '0.8×0.236×1.05'],
  ['监控 枪机', palette('cctv'), 24, '0.31×0.369×0.48'],
  ['灯具 圆形', palette('light-circular'), 2, '0.5×0.5×0.08'],
  ['灯具 直条', palette('light-rectangular'), 2, '0.8×0.12×0.08'],
  ['通风口', palette('vent'), 14, '0.7×0.7×0.06'],
  ['导向柱', palette('guidepost'), 17, '0.16×0.589×4'],
  // A 公交站's displays carry a black frame and a poster plate **per face**, and the route
  // cabinet adds an upright panel on its back — so the two rows below are two meshes per
  // lightbox face plus two for the upright one (21 and 30 before the back faces existed).
  // Every face mounts the shared `adArt` quad: one plate each, no duplicated geometry.
  ['公交站 短版', palette('busstop-short'), 38, '3.88×1.88×3'],
  ['公交站 长版', palette('busstop-long'), 54, '7.88×1.88×3'],
  ['广告牌 横版', palette('billboard-wide'), 3, '0.98×0.185×0.72'],
  ['广告牌 标准', palette('billboard-standard'), 3, '1.84×0.185×1'],
  ['广告牌 大横版', palette('billboard-large'), 3, '1.98×0.185×1.19'],
  ['广告牌 长幅', palette('billboard-panorama'), 3, '2.94×0.185×0.99'],
  ['广告牌 竖版', palette('billboard-portrait'), 3, '0.92×0.185×1.4'],
  ['广告牌 方形', palette('billboard-square'), 3, '0.92×0.185×1.04'],
  ['广告牌 横版 16:9 (2m)', palette('billboard-16x9-2m'), 3, '3.249×0.185×2'],
  ['广告牌 特大横版 16:9', palette('billboard-16x9-3m'), 3, '5.027×0.185×3'],
  ['广告牌 超大横版 16:9', palette('billboard-16x9-4m'), 3, '6.804×0.185×4'],
  ['广告牌 横版 4:3 (2m)', palette('billboard-4x3-2m'), 3, '2.467×0.185×2'],
  ['广告牌 特大横版 4:3', palette('billboard-4x3-3m'), 3, '3.8×0.185×3'],
  ['广告牌 超大横版 4:3', palette('billboard-4x3-4m'), 3, '5.133×0.185×4'],
  ['电视', palette('tv'), 12, '1.56×0.16×1.32'],
  ['指示牌 吊挂', palette('sign-ceiling'), 7, '1.9×0.16×0.85'],
  ['指示牌 墙面', palette('sign-wall'), 1, '1.9×0×0.4'],
  // The wall pieces (§5.7). A 玻璃板 is the outer frame and one pane whatever its
  // size — five meshes for a 1 × 1 band and for a 3 × 2 window alike, which is what
  // "no inner frame" means as a number. A 站名 is its single ink plane, cut to the
  // panel the name asked for. A 线网图 is a framed board, or a totem with a plinth, a
  // post and a lit face on each side — the **same two-cell board** on both mounts.
  ['玻璃板 1×1', palette('glass-1x1'), 30, '1×0.14×1'],
  ['玻璃板 3×1', palette('glass-3x1'), 46, '3×0.14×1'],
  ['玻璃板 3×2', palette('glass-3x2'), 54, '3×0.14×2'],
  // The 门 (§5.7) is a free-standing doorway. Stainless now includes exposed hardware;
  // wood retains its simpler pull and kick plate.
  ['门 不锈钢 窄', palette('door-steel-1'), 20, '1×0.19×1.99'],
  ['门 木 窄', palette('door-wood-1'), 12, '1×0.19×1.99'],
  ['站名 楷书 横排', calligraphy('calligraphy-kai-h'), 1, '3×0×1'],
  ['站名 楷书 竖排', calligraphy('calligraphy-kai-v'), 1, '0.98×0×2.6'],
  ['线网图 墙面', palette('linemap-wall'), 3, '1.92×0.185×1.94'],
  ['线网图 立式', palette('linemap-stand'), 5, '1.86×0.62×2.28'],
  ['出入口 有盖 单向', palette('exit-covered-1'), 82, '3.1×9.089×4.65'],
  ['出入口 有盖 双向', palette('exit'), 82, '4.1×9.089×4.65'],
  ['出入口 有盖 三向', palette('exit-covered-3'), 82, '5.1×10.049×4.65'],
  ['出入口 无盖 单向', palette('exit-uncovered-1'), 97, '3×8.365×1.55'],
  ['出入口 无盖 双向', palette('exit-uncovered-2'), 101, '4×8.365×1.55'],
  ['出入口 无盖 三向', palette('exit-uncovered-3'), 105, '5×9.287×1.55'],
  ['出入口 地面 单向', palette('exit-doorway-1'), 3, '3×0.072×0.78'],
  ['出入口 地面 双向', palette('exit-doorway-2'), 3, '4×0.072×0.78'],
  ['出入口 地面 三向', palette('exit-doorway-3'), 3, '5×0.072×0.78'],
  ['出入口 地面 四向', palette('exit-doorway-4'), 3, '6×0.072×0.78'],
  ['出入口 虚拟', palette('exit-virtual'), 17, '0.16×0.589×4'],
  ['扶梯', palette('escalator'), 39, '1×10.304×6.532'],
  ['电梯', palette('lift'), 148, '2.04×2.04×5'],
  // The 楼梯 pieces stand in the corner of the fixture's walled room, so the wall columns
  // around them are read: a flight or half-landing a wall hugs uses a wall-mounted rail
  // in place of that side's balustrade (`stairWallSides` / `stairLandingWalls`).
  // A turning leg is built block-wide (`stairBuildWidth`), so a 90° turn's box reaches the
  // corner cell's own edge on the open side, just as a 双跑楼梯's does.
  //
  // The height is the stringer's and soffit's **square-cut corners**, not an overhang: both
  // beams are trimmed by `thickness · tan θ` so they end on the treads' own edge, inside the
  // cell the cut shaves. An overhang put the piece's lowest point 0.36 m deep in the landing's
  // block, which is deliberately never cut — the flight's foot sank into the floor it stands on.
  ['楼梯 单跑', palette('stair-straight'), 95, '1×8.25×6.32'],
  ['楼梯 左转 90°', palette('stair-left90'), 125, '4.625×4.625×6.313'],
  ['楼梯 右转 90°', palette('stair-right90'), 125, '4.625×4.625×6.313'],
  ['楼梯 左双跑', palette('stair-left180'), 129, '2×4.655×6.313'],
  ['楼梯 右双跑', palette('stair-right180'), 129, '2×4.655×6.313'],
  ['售票亭', { id: 'booth-1', type: 'booth', x: 4, y: 4, z: 0, w: 3, h: 3, rot: 0, cfg: { kind: 'ticket' } }, 33, '3×3×2.4'],
  ['商店房间', room('shop', 'store'), 18, '5×4×3'],
  // 厕所 / 办公室 close their doorway with the shared 门 builder
  // (`render/models/pieces/DoorModel.ts`): the same standing doorway — threshold, posts,
  // head and the leaf between them — set into the opening they cut, so the room's box
  // grows by the threshold's own step past the wall's face and nothing more.
  ['厕所房间', room('shop', 'toilet'), 38, '5×4.09×3'],
  ['办公室房间', room('shop', 'office'), 38, '5×4.09×3'],
  ['零售外壳', room('retail', undefined), 18, '5×4×3'],
]

test('every piece the palette can lay draws a model, at the size it draws it', () => {
  for (const [label, mod, meshes, size] of PIECES) {
    const built = build(mod)
    assert.ok(built, `${label}: the dispatcher drew nothing at all`)
    assert.ok(built.meshes > 0, `${label}: a piece with no mesh is invisible in the station`)
    assert.equal(built.meshes, meshes, `${label}: mesh count`)
    assert.equal(built.size, size, `${label}: bounding box (x×y×z metres)`)
  }
})

test('bridge noise barrier panels and rails meet posts without overlapping exposed faces', () => {
  for (const railing of ['sound-barrier', 'sound-barrier-half']) {
    for (const power of ['catenary', 'third-rail']) {
      for (const w of [8, 17]) {
        for (const rot of [0, 1, 2, 3]) {
          const mod = { ...track({ bridge: true, power, bridgeRailing: railing }), w, rot }
          const group = build(mod).group
          const parts = []
          group.traverse((o) => {
            if (o.isMesh && (o.name.startsWith('bridge-barrier-') || o.name === 'bridge-gantry-post' || o.name === 'bridge-edge-concrete')) {
              parts.push({ name: o.name, box: new THREE.Box3().setFromObject(o) })
            }
          })
          assert.ok(parts.some((p) => p.name === 'bridge-barrier-glass'), 'the barrier retains its clear upper panels')
          const label = `${railing}, ${power}, ${w} m, rotation ${rot}`
          for (let i = 0; i < parts.length; i++) {
            for (let j = i + 1; j < parts.length; j++) {
              const a = parts[i].box
              const b = parts[j].box
              const axes = ['x', 'y', 'z']
              const overlap = axes.map((axis) => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]))
              assert.ok(!overlap.every((n) => n > 1e-6), `${label}: ${parts[i].name} must not pass through ${parts[j].name}`)
              if ((parts[i].name === 'bridge-barrier-glass') !== (parts[j].name === 'bridge-barrier-glass')) {
                const separation = Math.max(...axes.flatMap((axis) => [a.min[axis] - b.max[axis], b.min[axis] - a.max[axis]]))
                assert.ok(separation >= 0.003 - 1e-6,
                  `${label}: transparent glass needs 3 mm clearance from frame and gantry faces, including opposing faces`)
              }
              // Opposite faces may meet inside a butt joint. Faces pointing the
              // same way must never cover the same visible area (z-fighting).
              for (let k = 0; k < axes.length; k++) {
                if (!overlap.every((n, axis) => axis === k || n > 1e-6)) continue
                for (const face of ['min', 'max']) {
                  assert.ok(Math.abs(a[face][axes[k]] - b[face][axes[k]]) > 1e-6,
                    `${label}: ${parts[i].name} and ${parts[j].name} duplicate an exposed ${axes[k]} face`)
                }
              }
            }
          }
          disposeObject(group)
        }
      }
    }
  }
})

test('bridge barrier clears a neighbouring platform gantry at either end in every rotation', () => {
  const turn = (rot, x, y) => [[x, y], [-y, x], [-x, -y], [y, -x]][rot]
  for (const rot of [0, 1, 2, 3]) for (const end of ['start', 'end']) {
    for (const d of [3, 4]) for (const railing of ['sound-barrier', 'sound-barrier-half']) {
      const bridge = { ...track({ bridge: true, power: 'catenary', bridgeRailing: railing }), w: 16, d, rot }
      const [dx, dy] = turn(rot, end === 'end' ? bridge.w : -1, end === 'end' ? 0 : d - 1)
      const platform = { ...track({ power: 'catenary', catenaryStyle: 'gantry' }), id: 'platform-join',
        x: bridge.x + dx, y: bridge.y + dy, w: 16, d, rot: end === 'end' ? rot : (rot + 2) % 4 }
      const joinCtx = { ...ctx, data: { ...data, modules: [bridge, platform] } }
      const bridgeGroup = buildModule(bridge, joinCtx)
      const platformGroup = buildModule(platform, joinCtx)
      bridgeGroup.updateMatrixWorld(true)
      platformGroup.updateMatrixWorld(true)
      const barrier = [], posts = []
      bridgeGroup.traverse(o => { if (o.isMesh && (o.name.startsWith('bridge-barrier-') || o.name === 'bridge-edge-concrete')) barrier.push(o) })
      platformGroup.traverse(o => { if (o.isMesh && o.name === 'station-gantry-post') posts.push(o) })
      assert.equal(posts.length, 2, 'the platform draws one mast at each support position')
      for (const panel of barrier) for (const post of posts) {
        const a = new THREE.Box3().setFromObject(panel)
        const b = new THREE.Box3().setFromObject(post)
        const axes = ['x', 'y', 'z']
        const overlap = axes.map(axis => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]))
        const label = `${end}, rotation ${rot}, ${d} m, ${railing}: ${panel.name}`
        assert.ok(!overlap.every(n => n > 1e-6), `${label} must not penetrate the platform gantry`)
        if (panel.name === 'bridge-barrier-glass') {
          const separation = Math.max(...axes.flatMap(axis => [a.min[axis] - b.max[axis], b.min[axis] - a.max[axis]]))
          assert.ok(separation >= 0.003 - 1e-6, `${label} keeps glazing clearance at the module seam`)
        }
      }
      // A canopy has no end upright: removing the neighbouring gantry must
      // restore the full barrier, rather than permanently shortening the bridge.
      const canopy = { ...platform, cfg: { ...platform.cfg, catenaryStyle: 'canopy' } }
      const noGantry = buildModule(bridge, { ...joinCtx, data: { ...joinCtx.data, modules: [bridge, canopy] } })
      noGantry.updateMatrixWorld(true)
      const bounds = new THREE.Box3()
      const local = noGantry.matrixWorld.clone().invert()
      noGantry.traverse(o => {
        if (o.isMesh && o.name.startsWith('bridge-barrier-')) {
          bounds.union(new THREE.Box3().setFromObject(o).applyMatrix4(local))
        }
      })
      assert.ok(Math.abs(bounds.min.x + 0.5) < 1e-6 && Math.abs(bounds.max.x - (bridge.w - 0.5)) < 1e-6,
        'a platform without a gantry does not clip either bridge barrier end')
      disposeObject(bridgeGroup)
      disposeObject(platformGroup)
      disposeObject(noGantry)
    }
  }
})

test('screen doors, bridge barriers, ground barriers and both gantries share the same side line', () => {
  const turn = (rot, x, y) => [[x, y], [-y, x], [-x, -y], [y, -x]][rot]
  for (const rot of [0, 1, 2, 3]) for (const d of [3, 4]) {
    const platform = { ...track({ power: 'catenary', catenaryStyle: 'gantry' }), w: 16, d, rot }
    const [bx, by] = turn(rot, -16, 0)
    const bridge = { ...platform, id: 'bridge-align', x: platform.x + bx, y: platform.y + by,
      cfg: { ...platform.cfg, bridge: true, bridgeRailing: 'sound-barrier' } }
    const edges = ['right', 'left'].map(side => {
      const [dx, dy] = turn(rot, 0, side === 'right' ? -1 : d)
      return { id: `edge-${side}`, type: 'platform-edge', x: platform.x + dx, y: platform.y + dy, z: platform.z,
        w: platform.w, rot, cfg: { line: '5', dir: 'up', from: platform.id, side, psd: 'half' } }
    })
    const context = { ...ctx, data: { ...data, lines: [{ ...LINE, stock: d === 4 ? 'D' : 'B' }], modules: [platform, bridge, ...edges] } }
    const [ax, ay] = turn(rot, 0, 1)
    const across = mesh => {
      const centre = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3())
      return centre.x * ax + centre.y * ay
    }
    const screens = edges.map(edge => buildModule(edge, context))
    screens.forEach(screen => screen.updateMatrixWorld(true))
    const screenLines = screens.map(screen => across(screen.getObjectByName('psd-fixed-glass')))
    for (const barrier of ['railing', 'sound-barrier-half', 'sound-barrier']) {
      const candidate = { ...bridge, cfg: { ...bridge.cfg, bridgeRailing: barrier } }
      const group = buildModule(candidate, context)
      group.updateMatrixWorld(true)
      const actual = []
      group.traverse(o => {
        if (o.isMesh && (o.name.startsWith('bridge-barrier-') || o.name === 'bridge-railing-post' || o.name === 'bridge-gantry-post')) {
          const value = across(o)
          actual.push(value)
          assert.ok(screenLines.some(line => Math.abs(line - value) < 1e-6), `${barrier}: generated barriers and gantries continue the PSD line`)
        }
      })
      assert.ok(screenLines.every(line => actual.some(value => Math.abs(line - value) < 1e-6)), 'both bridge sides align')
      disposeObject(group)
    }
    const gantry = buildModule(platform, context)
    gantry.updateMatrixWorld(true)
    gantry.traverse(o => {
      if (o.name === 'station-gantry-post') assert.ok(screenLines.some(line => Math.abs(line - across(o)) < 1e-6), 'platform portal uprights sit on the PSD line')
    })
    for (let side = 0; side < edges.length; side++) {
      const edge = edges[side]
      for (const id of ['noise-barrier', 'noise-barrier-half', 'noise-barrier-railing']) {
        const mod = createModule(id, edge.x, edge.y, edge.z, id, (rot + (side === 0 ? 2 : 0)) % 4)
        const group = buildModule(mod, context)
        group.updateMatrixWorld(true)
        assert.ok(Math.abs(across(group) - screenLines[side]) < 1e-6, 'a placed barrier on the platform tile aligns with its screen door')
        disposeObject(group)
      }
    }
    disposeObject(gantry)
    screens.forEach(disposeObject)
  }
})

test('raised concrete bridge shoulders meet every sound barrier and railing footing', () => {
  for (const bridgeRailing of ['railing', 'sound-barrier-half', 'sound-barrier']) {
    for (const rot of [0, 1, 2, 3]) for (const power of ['third-rail', 'catenary']) {
      const mod = { ...track({ bridge: true, power, bridgeRailing }), w: 16, rot }
      const group = buildModule(mod, { ...ctx, data: { ...data, lines: [LINE], modules: [mod] } })
      group.updateMatrixWorld(true)
      const local = group.matrixWorld.clone().invert()
      const bounds = o => new THREE.Box3().setFromObject(o).applyMatrix4(local)
      const shoulders = [], feet = []
      group.traverse(o => {
        if (!o.isMesh) return
        if (o.name === 'bridge-edge-concrete') shoulders.push(bounds(o))
        if (o.name === 'bridge-barrier-lower-panel' || o.name === 'bridge-barrier-post' || o.name === 'bridge-railing-post') feet.push(bounds(o))
      })
      const top = bridgeRailing === 'railing' ? 0.55 : 0.5
      const scale = trainScaleForStorey()
      const bedTop = (0.45 - TRACK_BED_DROP) * scale + trainOriginForScale(scale) - (1 - 0.62) * scale
      assert.ok(shoulders.length >= 2, 'both bridge edges have raised concrete')
      for (const curb of shoulders) {
        assert.ok(Math.abs(curb.min.z - bedTop) < 1e-6 && Math.abs(curb.max.z - top) < 1e-6, 'concrete rises continuously from the recessed bed to the barrier footing')
        assert.ok(curb.max.y <= -0.5 + 1e-6 || curb.min.y >= (mod.d - 0.5) - 1e-6, 'raised concrete stays outside the rail bed and its drainage channels')
      }
      for (const foot of feet) {
        assert.ok(shoulders.some(curb => Math.abs(curb.max.z - foot.min.z) < 1e-6
          && Math.min(curb.max.x, foot.max.x) - Math.max(curb.min.x, foot.min.x) > 1e-6
          && Math.min(curb.max.y, foot.max.y) - Math.max(curb.min.y, foot.min.y) > 1e-6),
        `${bridgeRailing}, rotation ${rot}, ${power}: every panel and post stands on concrete without a gap`)
      }
      const deck = bounds(group.getObjectByName('bridge-deck'))
      assert.ok(Math.abs(deck.min.z + 1) < 1e-6 && Math.abs(deck.max.z - bedTop) < 1e-6, 'the recessed deck meets the scaled rail bed')
      disposeObject(group)
    }
  }
})

test('a hung piece hangs under the top block of its column, wherever it was aimed', () => {
  // `hungCeilingAim` puts every hanging item in the free cell under its column's **top block** —
  // `top block - 1` — and `hangCeilingLocal` mounts it at that cell's own top, so the block over it
  // *is* its ceiling. A piece that cell-for-cell sits one storey lower (an older save, or a column
  // with nothing over the floor) hangs from the same block the long way: the real slab overhead.
  const cells = [
    { x: 6, y: 6, z: 0, fill: 'solid' },
    { x: 6, y: 6, z: 4, fill: 'solid' }, // the slab over the room
  ]
  const previous = { ...ctx.data }
  try {
    data = { ...data, cells, modules: [] }
    for (const id of ['tv', 'sign-ceiling', 'clock', 'cctv', 'cctv-ptz', 'cctv-dome', 'monitor-ceiling', 'light-circular', 'vent']) {
      const mod = createModule(id, 6, 6, 0, 'm-' + id, 0, undefined, 'up', 'lane', [LINE])
      const fromFloor = box(build(mod).group)
      const fromTopBlock = box(build({ ...mod, z: 3 }).group)
      assert.ok(Math.abs(fromTopBlock.max.z - 4) < 0.02, `${id}: the mount sits on the top block`)
      assert.equal(round(fromTopBlock.min.z), round(fromFloor.min.z), `${id}: the same body, hanging from the cell under that block`)
    }
  } finally {
    ctx.data = data = previous
  }
})

test('left, centre and right forward stairs render both flights and the middle landing', () => {
  const previous = ctx.data
  try {
    for (const style of ['leftForward', 'centerForward', 'rightForward']) {
      for (const width of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE, STAIR_WIDTH_TRIPLE]) {
        for (let rot = 0; rot < 4; rot++) {
          const mod = createModule(`stair-${style}`, 0, 0, 0, `forward-${style}-${width}-${rot}`, rot, width)
          ctx.data = { ...previous, cells: [], modules: [mod] }
          const group = buildModule(mod, ctx)
          assert.equal(group.children.length, 3, `${style}/${width}/${rot}: two flights and one landing`)
          for (const [index, flight] of group.children.slice(0, 2).entries()) {
            assert.ok(flight.children.some((part) => part.geometry?.type === 'BoxGeometry'),
              `${style}/${width}/${rot}: flight ${index} has visible treads`)
            assert.ok(flight.children.some((part) => part.material === mats.glass),
              `${style}/${width}/${rot}: flight ${index} has its rail glazing`)
          }
          const landing = group.children[2]
          assert.ok(landing.children.some((part) => part.geometry?.type === 'BoxGeometry'),
            `${style}/${width}/${rot}: middle landing is visible`)
        }
      }
    }
  } finally {
    ctx.data = previous
  }
})

test('extra-long stair landing rails meet flight tips and frames fill the landing', () => {
  const previous = ctx.data
  try {
    for (const style of ['left90', 'right90', 'left180', 'right180', 'leftForward', 'centerForward', 'rightForward']) {
      for (const width of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE, STAIR_WIDTH_TRIPLE]) {
        for (let rot = 0; rot < 4; rot++) {
          const mod = createModule(`stair-${style}`, 0, 0, 0, 'joint', rot, width, 'up', 'lane', [], undefined, { rampLength: 'ultra-long' })
          ctx.data = { ...previous, cells: [], modules: [mod] }
          const group = buildModule(mod, ctx)
          group.updateMatrixWorld(true)
          const landing = group.children[2]
          const surface = box(landing.getObjectByName('stair-landing-surface'))
          const frame = box(landing.getObjectByName('stair-landing-frame'))
          for (const axis of ['x', 'y']) {
            assert.ok(Math.abs(surface.min[axis] - frame.min[axis]) < 1e-6)
            assert.ok(Math.abs(surface.max[axis] - frame.max[axis]) < 1e-6)
          }
          const isStairRail = p => p.material === mats.steel && p.geometry.type === 'CylinderGeometry'
          const rails = landing.children.filter(isStairRail).map(box)
          for (const [i, flight] of group.children.slice(0, 2).entries()) {
            const f = stairFlights(mod)[i]
            const run = Math.hypot(f.to.x - f.from.x, f.to.y - f.from.y)
            for (const support of flight.children.filter(p => ['stair-stringer', 'stair-soffit'].includes(p.name))) {
              const positions = support.geometry.getAttribute('position')
              let atJoint = 0
              for (let v = 0; v < positions.count; v++) {
                const p = new THREE.Vector3().fromBufferAttribute(positions, v).applyMatrix4(support.matrix)
                if (Math.abs(p.x - (i === 0 ? run - 0.5 : 0.5)) < 1e-5) atJoint++
              }
              assert.ok(atJoint >= 12, `${style}: all support end corners meet a vertical landing plane`)
            }
            const tips = flight.children.filter(p => isStairRail(p) && Math.abs(p.rotation.y) > 0.01)
            assert.equal(tips.length, 2)
            for (const rail of tips) {
              const tip = new THREE.Vector3((i === 0 ? 1 : -1) * rail.geometry.parameters.height / 2, 0, 0)
              rail.localToWorld(tip)
              const other = group.children[1 - i].children.filter(isStairRail).map(box)
              assert.ok([...rails, ...other].some(b => b.distanceToPoint(tip) < 0.04), `${style}/${width}/${rot}: rail tip ${tip.toArray()} meets landing (distances ${[...rails, ...other].map(b => b.distanceToPoint(tip))})`)
            }
          }
          disposeObject(group)
        }
      }
    }
  } finally { ctx.data = previous }
})

test('a 90° turn draws its quarter-landing as the square the sim lays', () => {
  // The drawn platform and the walkable floor are one rectangle, so the model must not invent
  // its own: it is the `lanes × lanes` **block square** the two perpendicular legs meet on
  // (`stairTurnCells`) — whole cells along the departing leg's run, the leg's band across it
  // and nothing more (the band's outer faces are its two balustrades, so the slab stops
  // `STAIR_RAIL_PROUD` short on those sides). A platform drawn a stair's width across (what a
  // quarter turn drew before) reaches half a block into the tiles beside it at 中 / 宽 and
  // leaves the landing cells the builder lays uncovered.
  const previous = ctx.data
  try {
    for (const [size, lanes] of [[STAIR_WIDTH_NARROW, 1], [STAIR_WIDTH_DOUBLE, 2], [STAIR_WIDTH_TRIPLE, 3]]) {
      for (const style of ['left90', 'right90']) {
        for (let rot = 0; rot < 4; rot++) {
          const mod = createModule(`stair-${style}`, 0, 0, 0, `${style}-${size}-${rot}`, rot, size)
          ctx.data = { ...previous, cells: [], modules: [mod] }
          const group = buildModule(mod, ctx)
          const where = `${style}/${size}/rot ${rot}`
          assert.equal(group.children.length, 3, `${where}: two flights and one landing`)
          // The block square, and the slab that must cover it: whole blocks along the run,
          // the band across.
          const cells = stairTurnCells(mod)
          const alongX = stairFlights(mod)[1].to.x !== stairFlights(mod)[1].from.x
          const span = (pick) => [Math.min(...cells.map(pick)), Math.max(...cells.map(pick)) + 1]
          const [alongLo, alongHi] = span((c) => (alongX ? c.x : c.y))
          const [acrossLo, acrossHi] = span((c) => (alongX ? c.y : c.x))
          const [lo, hi] = [acrossLo + STAIR_RAIL_PROUD, acrossHi - STAIR_RAIL_PROUD]
          const drawn = box(group.children[2].getObjectByName('stair-landing-surface'))
          const got = alongX ? [drawn.min.x, drawn.max.x, drawn.min.y, drawn.max.y] : [drawn.min.y, drawn.max.y, drawn.min.x, drawn.max.x]
          const want = [alongLo, alongHi, lo, hi]
          for (const [i, axis] of ['near', 'far', 'band near', 'band far'].entries()) {
            assert.ok(Math.abs(got[i] - want[i]) < 1e-6, `${where}: the platform's ${axis} edge is drawn at ${got[i]}, the sim lays ${want[i]}`)
          }
          assert.equal(new Set(cells.map((c) => c.x)).size, lanes, `${where}: the landing is not ${lanes} blocks across`)
          assert.equal(new Set(cells.map((c) => c.y)).size, lanes, `${where}: the landing is not ${lanes} blocks deep`)
          // Both legs still draw their own treads and rail glazing around that platform.
          for (const [index, flight] of group.children.slice(0, 2).entries()) {
            assert.ok(flight.children.some((part) => part.geometry?.type === 'BoxGeometry'), `${where}: flight ${index} has visible treads`)
            assert.ok(flight.children.some((part) => part.material === mats.glass), `${where}: flight ${index} has its rail glazing`)
          }
        }
      }
    }
  } finally {
    ctx.data = previous
  }
})

test('stair glass fills both sloped railings and landing returns around a continuous wide tread', () => {
  const previous = ctx.data
  try {
    for (const [width, treadWidth] of [[0.68, 0.79], [1.36, 1.79], [2.04, 2.79]]) {
      for (let rot = 0; rot < 4; rot++) {
        const mod = createModule('stair-straight', 0, 0, 0, 'stair', rot, width)
        ctx.data = { ...previous, cells: [], modules: [mod] }
        const group = buildModule(mod, ctx)
        const flight = group.children[0]
        const panes = flight.children.filter((o) => o.material === mats.glass)
        assert.equal(panes.length, 8, 'two sloping panels and two landing returns on each side')
        for (const pane of panes) {
          assert.ok(Math.abs(Math.abs(pane.position.y - 0.0125) - (treadWidth / 2 + 0.07)) < 1e-6,
            'all glass stays at the outer rails, with no divider in the stair centre')
          pane.geometry.computeBoundingBox()
          assert.ok(pane.geometry.boundingBox.getSize(new THREE.Vector3()).z > 0.5,
            'the glass fills the railing opening vertically')
        }
        const treads = flight.children.filter((o) => o.geometry.type === 'BoxGeometry'
          && Math.abs(o.geometry.parameters.depth - 0.09) < 1e-6)
        assert.equal(treads.length, 30, 'the full-width flight has one tread per step, without lane seams')
        for (const tread of treads) assert.ok(Math.abs(tread.geometry.parameters.height - treadWidth) < 1e-6)
      }
    }
  } finally {
    ctx.data = previous
  }
})

test('new medium and wide straight stairs shift from the hovered lane toward the run’s right side', () => {
  for (let rot = 0; rot < 4; rot++) {
    const narrow = createModule('stair-straight', 0, 0, 0, 'narrow', rot, STAIR_WIDTH_NARROW)
    const narrowFlight = build(narrow).group.children[0]
    const [rightX, rightY] = stairRight(rot)
    for (const [width, shift] of [[STAIR_WIDTH_DOUBLE, 0.5], [STAIR_WIDTH_TRIPLE, 1]]) {
      const wide = createModule('stair-straight', 0, 0, 0, `wide-${width}`, rot, width)
      const flight = build(wide).group.children[0]
      assert.ok(Math.abs(flight.position.x - narrowFlight.position.x - rightX * shift) < 1e-6,
        `width ${width}, rotation ${rot}: shift is ${shift} m along +stairRight`)
      assert.ok(Math.abs(flight.position.y - narrowFlight.position.y - rightY * shift) < 1e-6,
        `width ${width}, rotation ${rot}: preserve the same lateral anchor after rotation`)
      assert.equal(flight.position.z, narrowFlight.position.z, 'size changes do not move the flight vertically')
    }

    const legacy = createModule('stair-straight', 0, 0, 0, 'legacy', rot, 1.6)
    const legacyFlight = build(legacy).group.children[0]
    assert.ok(legacyFlight.position.distanceTo(narrowFlight.position) < 1e-6,
      'legacy off-grid width keeps its saved centre line')
  }
})

test('straight stairs fill their block edges with outer rails in every size and rotation', () => {
  const previous = ctx.data
  try {
    for (let rot = 0; rot < 4; rot++) {
      const [rx, ry] = stairRight(rot)
      for (const [width, blocks] of [[0.68, 1], [1.36, 2], [2.04, 3]]) {
        const mod = createModule('stair-straight', 0, 0, 0, 'stair', rot, width)
        ctx.data = { ...previous, cells: [], modules: [mod] }
        const group = buildModule(mod, ctx)
        const bounds = new THREE.Box3().setFromObject(group)
        const lo = rx ? bounds.min.x : bounds.min.y
        const hi = rx ? bounds.max.x : bounds.max.y
        const direction = rx || ry
        assert.ok(Math.abs(lo - (direction > 0 ? 0 : 1 - blocks)) < 1e-6,
          `size ${blocks}, rotation ${rot}: first outer rail meets the block edge`)
        assert.ok(Math.abs(hi - (direction > 0 ? blocks : 1)) < 1e-6,
          `size ${blocks}, rotation ${rot}: last outer rail meets the block edge`)
      }
    }
  } finally {
    ctx.data = previous
  }
})

test('the bin has an enclosed front, back, crown sides and inward hoppers in every rotation', () => {
  for (let rot = 0; rot < 4; rot++) {
    const { group, meshes, size } = build(palette('bin', rot))
    assert.equal(meshes, 32)
    assert.equal(size, rot % 2 ? '0.42×0.88×0.95' : '0.88×0.42×0.95')
    const ray = new THREE.Raycaster()
    const cast = (origin, direction) => {
      ray.set(group.localToWorld(new THREE.Vector3(...origin)), new THREE.Vector3(...direction).applyQuaternion(group.quaternion))
      return ray.intersectObject(group, true)[0]
    }
    assert.ok(cast([0, -0.5, 0.3], [0, 1, 0]), 'the lower front is a closed cabinet')
    // Full back wall and upper cabinet sides must stay solid from the cabinet body up to the top lip (0.95 m).
    for (const [x, z] of [[-0.35, 0.86], [0, 0.86], [0.35, 0.86], [0, 0.5]]) {
      const hit = cast([x, 0.5, z], [0, -1, 0])
      assert.ok(hit && hit.object.material === mats.binSteel, `rot ${rot}: back at (${x}, ${z}) hits solid steel`)
      assert.ok(hit.distance < 0.31, `rot ${rot}: back at (${x}, ${z}) hits the outer rear face instead of the interior`)
    }
    for (const side of [-1, 1]) {
      for (const [y, z] of [[0.18, 0.86], [0.05, 0.84], [0.0, 0.88]]) {
        const hit = cast([side * 0.7, y, z], [-side, 0, 0])
        assert.ok(hit && hit.object.material === mats.binSteel && hit.distance < 0.29, `rot ${rot}: upper side ${side} at (${y}, ${z}) is closed`)
      }
      const under = cast([side * 0.43, 0, 0.5], [0, 0, 1])
      assert.ok(under && under.object.material === mats.binSteel && under.distance > 0.35 && under.distance < 0.4, `rot ${rot}: sloped rim overhang ${side} is closed underneath`)
    }
    for (const cx of [-0.2085, 0.2085]) {
      for (const [x, y] of [[cx, 0.12], [cx, -0.15], [cx - 0.17, 0], [cx + 0.17, 0]]) {
        const hit = cast([x, y, 1.1], [0, 0, -1])
        assert.ok(hit && hit.point.z > group.position.z + 0.755, 'each inclined hopper face is visible from the open mouth')
        assert.ok(hit.face.normal.z > 0, 'the hopper faces upward into the cavity, without backface gaps')
      }
      assert.equal(cast([cx, 0, 1.1], [0, 0, -1]).object.material, mats.black, 'the mouth stays open onto its recessed dark well')
    }
    const decal = group.children.find((mesh) => mesh.material === mats.binLabels)
    assert.equal(decal.geometry.parameters.height, 0.57, 'large sorting stickers occupy the front panel')
    assert.ok(decal.position.y < -0.2, 'the stickers stand in front of the cabinet face')
  }
})

test('a piece the palette cannot lay draws nothing, and says so by returning null', () => {
  assert.equal(buildModule({ id: 'x', type: 'wall', x: 0, y: 0, z: 0, rot: 0, cfg: {} }, ctx), null)
})

test('glass lifts expose their frame and moving car; steel keeps its solid enclosure', () => {
  for (let rot = 0; rot < 4; rot++) {
    const mod = palette('lift', rot)
    const { group } = build(mod)
    const panels = []
    group.traverse((o) => { if (o.name === 'shaft-glass') panels.push(o) })
    assert.ok(panels.length >= 6)
    assert.ok(panels.every((p) => p.material.transparent && !p.material.depthWrite))
    const guideRails = []
    group.traverse((o) => { if (o.name === 'guide-rail') guideRails.push(o) })
    assert.equal(guideRails.length, 2)
    const guideRailXs = guideRails.map((rail) => rail.position.x).sort((a, b) => a - b)
    assert.deepEqual(guideRailXs, [-0.84, 0.84])
    assert.ok(guideRails.every((rail) => rail.position.y === 0 && rail.material === mats.darkSteel))
    const brackets = []
    group.traverse((o) => { if (o.name === 'guide-rail-bracket') brackets.push(o) })
    assert.ok(brackets.length > 0)
    assert.ok(brackets.every((bracket) => Math.abs(bracket.position.x) === 0.88 && bracket.position.y === 0))
    const cabin = group.userData.liftCabin
    const leaves = group.userData.doors
    assert.equal(leaves.length, 4)
    assert.ok(leaves.every((d) => d.parent === cabin && d.children.length > 0))
    const shut = leaves.map((d) => d.position.x)
    setDoors(group, 1)
    leaves.forEach((leaf, i) => assert.equal(leaf.position.x, shut[i] + leaf.userData.openSign * leaf.userData.travel))
    setDoors(group, 0)
    assert.equal(sizeOf(group), '2.04×2.04×5', `rot ${rot}`)
    const old = build({ ...mod, cfg: { style: 'steel' } })
    assert.equal(old.meshes, 137, 'the steel lift carries modular 1x2/1x1 welded cladding panels plus the shared hoistway kit, car top, interior and floor indicators')
    // The steel front wall makes the plan a centimetre asymmetric, so a quarter
    // turn swaps the two horizontal numbers. The foot ring is fitted inside the
    // 2 × 2 plan, so its 2.02 m bar is the short side now; the door side reaches
    // 2.022 m with the hall station's buttons proud of the portal.
    assert.ok(['2.02×2.022×5', '2.022×2.02×5'].includes(old.size), `steel rot ${rot}: ${old.size}`)
  }
})

test('the 大 lift scales its shaft, car and landing portals to the 3 × 3 plan', () => {
  for (const style of ['glass', 'steel']) {
    const mod = liftModule({ x: 4, y: 4, z: 0 }, 0, `big-${style}`, LIFT_STEP, 3)
    mod.cfg.style = style
    const cells = liftLandingRows(mod, 0).flat().map(([x, y]) => ({ x, y, z: 0, fill: 'solid' }))
    const before = data
    data = { ...data, cells }
    const { group } = build(mod)
    try {
      assert.equal(group.position.x, 5.5, `${style}: the shaft is centred on the 3 m plan`)
      assert.equal(group.position.y, 5.5)
      const shaft = box(group).getSize(new THREE.Vector3())
      assert.ok(shaft.x > 2.9 && shaft.x < 3.1, `${style}: the drawn shaft spans the 3 × 3 plan (${shaft.x})`)
      assert.ok(shaft.y > 2.9 && shaft.y < 3.1)
      const cabin = box(group.userData.liftCabin).getSize(new THREE.Vector3())
      assert.ok(cabin.x > 2.2 && cabin.x < 2.4, `${style}: the car grows with the shaft (${cabin.x})`)
      const landings = group.userData.liftLandings
      assert.equal(landings.length, 1)
      assert.equal(landings[0].userData.doors.length, 4, 'one landing still carries a telescoping pair per half')
    } finally {
      data = before
      ctx.data = before
    }
  }
})

test('lift panels telescope on separate tracks within the shaft at every opening fraction', () => {
  for (const style of ['glass', 'steel']) for (let rot = 0; rot < 4; rot++) {
    const mod = liftWithDoorSide(liftModule({ x: 4, y: 4, z: 0 }, rot, 'telescoping'), 0, 'both')
    mod.cfg.style = style
    const cells = liftLandingRows(mod, 0).flat().map(([x, y]) => ({ x, y, z: 0, fill: 'solid' }))
    const group = buildModule(mod, { ...ctx, data: { ...data, cells, modules: [mod] } })
    const owners = [group, ...group.userData.liftLandings]
    for (const owner of owners) {
      const banks = new Map()
      for (const leaf of owner.userData.doors) {
        const key = `${leaf.userData.side ?? 0},${leaf.userData.openSign}`
        if (!banks.has(key)) banks.set(key, [])
        banks.get(key).push(leaf)
      }
      for (const panels of banks.values()) {
        assert.equal(panels.length, 2)
        const [inner, outer] = panels
        const width = inner.geometry.parameters.width
        assert.ok(Math.abs(inner.position.y - outer.position.y) >= 0.074, 'separate tracks clear the metal frames')
        assert.ok(Math.abs(inner.position.x - outer.position.x) < width, 'closed panels overlap at their meeting seam')
        assert.ok(inner.userData.travel > outer.userData.travel, 'inner panel catches the slower outer panel')
        for (const fraction of [0, 0.25, 0.5, 0.75, 1, 0.5, 0]) {
          setDoors(owner, fraction)
          assert.ok(Math.abs(inner.position.x - outer.position.x) <= width, 'panels retain their lap while moving')
          for (const leaf of panels) {
            assert.ok(Math.abs(leaf.position.x) + width / 2 < 0.9, 'panels stay within the shaft')
            assert.ok(Math.abs(leaf.position.x - leaf.userData.closedX - leaf.userData.openSign * leaf.userData.travel * fraction) < 1e-8)
          }
          if (fraction === 1) {
            assert.ok(Math.abs(inner.position.x - outer.position.x) < 1e-8, 'open panels stack at the jamb')
            const clearWidth = 2 * (Math.abs(inner.position.x) - width / 2)
            assert.ok(clearWidth > 0.95 && clearWidth < 1.05, 'opening stays approximately one metre wide')
          }
        }
      }
    }
  }
})

test('landing doors close the shaft below its capped top and open only with the aligned car', () => {
  // A shaft is exactly its floor intervals, so its **top landing is capped** and has
  // no room for a portal. Every landing below it does: here a two-interval
  // shaft has doors at the base and the intermediate floor.
  for (const style of ['glass', 'steel']) for (let rot = 0; rot < 4; rot++) {
    const mod = liftModule({ x: 4, y: 4, z: -8 }, rot, 'doors')
    mod.to.z = 0
    mod.cfg.rises = [4, 4]
    mod.cfg.style = style
    const cells = [-8, -4, 0].flatMap((z) =>
      liftLandingRows(mod, z).flat().map(([x, y]) => ({ x, y, z, fill: 'solid' })))
    const group = buildModule(mod, { ...ctx, data: { ...data, cells, modules: [mod] } })
    const cabin = group.userData.liftCabin
    const landings = group.userData.liftLandings
    assert.deepEqual(landings.map((landing) => landing.position.z), [0, 4], 'doors below the capped top; the top itself has no portal')
    assert.ok(landings.every((landing) => landing.parent === group && landing.userData.doors.length === 4))
    const sceneCtx = { lastStateTime: 0, stateIntervalMs: 1000 }
    const system = new LiftSystem(sceneCtx)
    system.liftRigs.push({ key: '4,4,-8', group, cabin, originZ: -7, baseFrom: -7, baseTo: -7, doorFrom: 0, doorTo: 0, side: 1, have: false })
    const pose = (height, open, side = 1) => new Float32Array([4, 4, -8, 0, height, open, side])
    const checkDoors = (owner, fraction) => {
      for (const leaf of owner.userData.doors) {
        assert.ok(Math.abs(leaf.position.x - leaf.userData.closedX - leaf.userData.openSign * leaf.userData.travel * fraction) < 1e-6)
      }
    }
    system.setLifts(pose(-7, 1))
    system.updateLifts(1000)
    checkDoors(group, 1)
    checkDoors(landings[0], 1)
    checkDoors(landings[1], 0)
    system.setLifts(pose(-7, 0))
    system.updateLifts(500)
    checkDoors(group, 0.5)
    checkDoors(landings[0], 0.5)
    system.updateLifts(1000)
    system.setLifts(pose(-3, 0))
    system.updateLifts(500)
    assert.equal(cabin.position.z, 2)
    assert.deepEqual(landings.map((landing) => landing.position.z), [0, 4], 'landing doors stay on their floors as the car travels')
    landings.forEach((landing) => checkDoors(landing, 0))
    system.updateLifts(1000)
    system.setLifts(pose(-3, 1))
    system.updateLifts(500)
    checkDoors(group, 0.5)
    checkDoors(landings[0], 0)
    checkDoors(landings[1], 0.5)
    group.updateMatrixWorld(true)
    setDoors(landings[0], 0)
    const localOrigin = new THREE.Vector3(0, -2, 1.24)
    const origin = group.localToWorld(localOrigin)
    const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion)
    const ray = new THREE.Raycaster(origin, direction)
    assert.ok(ray.intersectObject(landings[0], true).length > 0, 'the empty lower floor is visibly closed by its own doors')
  }
})

test('a two-sided intermediate storey builds a landing and car door on both faces, and the car opens only the face it was called to', () => {
  // §5.1: a storey may be reconfigured to open on its front (local −y), its back
  // (local +y) or both. The shaft then has to carry a real landing and a real car
  // door on **each** face a storey serves — and the renderer must slide only the
  // face the sim named in the snapshot's side mask (bit 1 front, bit 2 back), so a
  // through-floor opens onto the landing the car was called to and not the other.
  // The top landing is capped and draws no portal.
  for (const style of ['glass', 'steel']) {
    // Lower storey opens to the back, intermediate to the front — one shaft, both faces.
    const mod = liftWithDoorSide(liftWithDoorSide(liftModule({ x: 4, y: 4, z: 0 }, 0, `through-${style}`), 0, 'back'), LIFT_STEP, 'front')
    mod.to.z = 2 * LIFT_STEP
    mod.cfg.rises = [LIFT_STEP, LIFT_STEP]
    mod.cfg.style = style
    const cells = [0, LIFT_STEP, 2 * LIFT_STEP].flatMap((z) =>
      liftLandingRows(mod, z).flat().map(([x, y]) => ({ x, y, z, fill: 'solid' })))
    const group = buildModule(mod, { ...ctx, data: { ...data, cells, modules: [mod] } })
    const cabin = group.userData.liftCabin
    const landings = group.userData.liftLandings
    assert.equal(landings.length, 2, `${style}: a portal for each served storey below the capped top`)
    const lower = landings.find((l) => l.userData.bank === 2)
    const upper = landings.find((l) => l.userData.bank === 1)
    assert.ok(lower, `${style}: the back storey's landing is on the back face`)
    assert.ok(upper, `${style}: the front storey's landing is on the front face`)
    assert.equal(lower.position.y, 0.82, `${style}: the back landing stands past the local +y wall`)
    assert.equal(upper.position.y, -0.82, `${style}: the front landing stands past the local −y wall`)

    // The car carries four telescoping panels per face, banked by their own ±y.
    const cabinDoors = group.userData.doors
    assert.equal(cabinDoors.length, 8, `${style}: four telescoping car panels on each face`)
    const backLeaves = cabinDoors.filter((d) => d.userData.side === 1)
    const frontLeaves = cabinDoors.filter((d) => d.userData.side === -1)
    assert.equal(backLeaves.length, 4)
    assert.equal(frontLeaves.length, 4)
    assert.ok(backLeaves.every((d) => d.position.y > 0), `${style}: the back leaves sit on +y`)
    assert.ok(frontLeaves.every((d) => d.position.y < 0), `${style}: the front leaves sit on −y`)

    const sceneCtx = { lastStateTime: 0, stateIntervalMs: 1000 }
    const system = new LiftSystem(sceneCtx)
    // group origin sits at from.z + 1; the cabin floor rides at world z, so its
    // local offset is `cabinZ − originZ` and the lower landing lines up at 1.
    system.liftRigs.push({ key: '4,4,0', group, cabin, originZ: 1, baseFrom: 1, baseTo: 1, doorFrom: 0, doorTo: 0, side: 1, have: false })
    const leaves = (owner) => owner.userData.doors
    const isOpen = (leaf) => Math.abs(leaf.position.x - leaf.userData.closedX) > 1e-9

    // Called to the lower (back) storey: the back face opens, the front stays shut.
    system.setLifts(new Float32Array([4, 4, 0, LIFT_STEP, 1, 1, 2]))
    system.updateLifts(1000)
    assert.ok(backLeaves.every(isOpen), `${style}: the back car doors open onto the back storey`)
    assert.ok(frontLeaves.every((d) => !isOpen(d)), `${style}: the front car doors stay shut`)
    assert.ok(leaves(lower).length > 0 && leaves(lower).every(isOpen), `${style}: the back landing opens with the car`)
    assert.ok(leaves(upper).every((d) => !isOpen(d)), `${style}: the front landing stays shut`)

    // Called to the intermediate (front) storey: now only the front face opens.
    system.setLifts(new Float32Array([4, 4, 0, LIFT_STEP, LIFT_STEP + 1, 1, 1]))
    system.updateLifts(2000)
    assert.ok(frontLeaves.every(isOpen), `${style}: the front car doors open onto the front storey`)
    assert.ok(backLeaves.every((d) => !isOpen(d)), `${style}: the back car doors stay shut`)
    assert.ok(leaves(upper).every(isOpen), `${style}: the front landing opens with the car`)
    assert.ok(leaves(lower).every((d) => !isOpen(d)), `${style}: the back landing stays shut`)
  }
})

test('the 电梯 shaft is exactly the stacked floor intervals, with no extra storey', () => {
  // A piece is exactly its floor intervals: a 5 m lift is 5 m from the base floor's
  // surface to the top landing's own surface. It does not assume a whole extra
  // storey above the top landing any more.
  for (const [fromZ, toZ] of [
    [0, LIFT_RISE],
    [0, 2 * LIFT_RISE],
    [-12, -4],
    [-16, -8],
  ]) {
    const base = liftModule({ x: 4, y: 4, z: fromZ }, 0, `lift-${fromZ}-${toZ}`)
    const mod = { ...base, to: { x: base.to.x, y: base.to.y, z: toZ } }
    const size = dims(build(mod).size)
    assert.equal(size[2], toZ - fromZ, `电梯 ${fromZ} → ${toZ}: exactly its intervals`)
  }
})

test('the 电梯 sinks a centimetre below the floor plane so its top cap clears the slab above', () => {
  // The piece is exactly its intervals, so its top cap would otherwise be
  // coplanar with the floor above it and z-fight through the slab. The whole
  // piece (cabin rig included) stands 1 cm lower.
  for (const style of ['glass', 'steel']) {
    for (const [z, interval] of [[0, 5], [-12, 4]]) {
      const base = liftModule({ x: 4, y: 4, z }, 0, `sink-${style}-${z}`, interval)
      const mod = { ...base, cfg: { ...base.cfg, style } }
      const { group } = build(mod)
      assert.ok(Math.abs(group.position.z - (z + 1 - 0.01)) < 1e-9, `${style} ${z}: the shaft foot is 1 cm below the floor plane`)
      let cap
      let top = -Infinity
      group.traverse((o) => {
        if (!o.isMesh) return
        if (o.name === 'lift-cap-top') cap = o
        if (o.name === 'lift-cap-top' || o.name === 'lift-cap-rim' || o.name === 'lift-steel-panel') {
          const d = o.geometry.parameters?.depth ?? 0
          top = Math.max(top, group.position.z + o.position.z + d / 2)
        }
      })
      assert.ok(cap, `${style} ${z}: the top cap exists`)
      assert.ok(Math.abs(top - (mod.to.z + 1 - 0.01)) < 1e-6, `${style} ${z}: the cap's top sits 1 cm below the floor above`)
    }
  }
})

test('a shaft is capped at both ends, and extending moves the caps instead of leaving a middle one', () => {
  // Each placed segment closes at its top and bottom. Extending merges the pieces,
  // so the shared cap in the middle goes away and the caps move to the overall
  // ends: a 4 m shaft has caps at 4 and 0; a 4 m + 4 m shaft at 8 and 0, with
  // nothing at the old 4 m joint.
  const caps = (group) => {
    const z = []
    group.traverse((o) => {
      if (o.isMesh && (o.name === 'lift-cap-top' || o.name === 'lift-cap-bottom')) z.push(o.position.z)
    })
    return z
  }
  for (const style of ['glass', 'steel']) {
    const topCapZ = (h) => (style === 'steel' ? h - 0.076 : h - 0.07)
    const footCapZ = 0.0325
    const single = { ...liftModule({ x: 4, y: 4, z: 0 }, 0, 'cap-single', 4), cfg: { rises: [4], style } }
    const singleCaps = caps(build(single).group)
    assert.ok(singleCaps.some((z) => Math.abs(z - topCapZ(4)) < 1e-6), `${style}: a top cap at the interval's end`)
    assert.ok(singleCaps.every((z) => Math.abs(z - footCapZ) < 1e-6 || Math.abs(z - topCapZ(4)) < 1e-6), `${style}: only the two end caps`)
    const grown = { ...liftExtendedUp({ ...liftModule({ x: 4, y: 4, z: 0 }, 0, 'cap-grown', 4), cfg: { rises: [4] } }, 4), cfg: { rises: [4, 4], style } }
    const grownCaps = caps(build(grown).group)
    assert.ok(grownCaps.some((z) => Math.abs(z - topCapZ(8)) < 1e-6), `${style}: the top cap moved to the new total end`)
    assert.ok(grownCaps.every((z) => Math.abs(z - footCapZ) < 1e-6 || Math.abs(z - topCapZ(8)) < 1e-6), `${style}: no cap left at the middle joint`)
  }
})

test('steel lift cladding uses unstretched 1x2 and 1x1 panels with zero roof Z-fighting', () => {
  for (const size of [2, 3]) {
    const mod = { ...liftModule({ x: 4, y: 4, z: 0 }, 0, `steel-clad-${size}`, 5, size), cfg: { rises: [5], style: 'steel', size } }
    const { group } = build(mod)
    const k = size / 2
    const halfBay = 0.87 * k
    const panels = []
    let darkTopOverlap = 0
    group.traverse((o) => {
      if (!o.isMesh) return
      if (o.name === 'lift-steel-panel') panels.push(o)
      const p = o.geometry.parameters
      if (!p) return
      const zMax = o.position.z + p.depth / 2
      // Nothing outside the roof rim/roof panels may reach z = 5 (no wall/post Z-fighting with the roof cap).
      if (Math.abs(zMax - 5) < 1e-4 && o.name !== 'lift-cap-rim' && o.name !== 'lift-steel-panel') {
        darkTopOverlap++
      }
    })
    assert.equal(darkTopOverlap, 0, `size ${size}: no wall or corner post shares z = H with the roof cap`)
    assert.ok(panels.length >= 16, `size ${size}: modular cladding emits 1x2 and 1x1 panels`)
    const roofPanels = panels.filter((m) => Math.abs(m.position.z + m.geometry.parameters.depth / 2 - 5) < 1e-4)
    const wallPanels = panels.filter((m) => m.position.z + m.geometry.parameters.depth / 2 <= 5 - 0.14 + 1e-4)
    assert.equal(roofPanels.length + wallPanels.length, panels.length, `size ${size}: every panel is either on the roof or strictly below the roof cap`)
    assert.ok(roofPanels.length >= (size === 2 ? 3 : 6), `size ${size}: top cap is pieced out into 1x2 + 1x1 roof panels`)
    for (const rp of roofPanels) {
      const p = rp.geometry.parameters
      assert.ok(Math.abs(rp.position.x) + p.width / 2 < halfBay, `size ${size}: roof panel clears coping rim in x`)
      assert.ok(Math.abs(rp.position.y) + p.height / 2 < halfBay, `size ${size}: roof panel clears coping rim in y`)
    }
    // Check both wide (2x1) and square (1x1) panel shapes are present and UVs stay unstretched (<= 1.0).
    const hasWide = panels.some((m) => Math.max(m.geometry.parameters.width, m.geometry.parameters.height) > 1.2)
    const hasSquare = panels.some((m) => Math.max(m.geometry.parameters.width, m.geometry.parameters.height) < 1.0)
    assert.ok(hasWide && hasSquare, `size ${size}: both 1x2 and 1x1 steel sheets are used`)
    for (const m of panels) {
      const uv = m.geometry.getAttribute('uv')
      for (let i = 0; i < uv.count; i++) {
        assert.ok(uv.getX(i) >= -1e-6 && uv.getX(i) <= 1 + 1e-6, 'u stays inside [0, 1]')
        assert.ok(uv.getY(i) >= -1e-6 && uv.getY(i) <= 1 + 1e-6, 'v stays inside [0, 1]')
      }
    }
  }
})

test('the lift roof cap clears blocks around its two-metre footprint', () => {
  for (const style of ['glass', 'steel']) {
    const mod = { ...liftModule({ x: 4, y: 4, z: 0 }, 0, `cap-clearance-${style}`, 5), cfg: { rises: [5], style } }
    let cap
    build(mod).group.traverse((o) => {
      if (o.isMesh && o.name === 'lift-cap-top') cap = o
    })
    assert.ok(cap, `${style}: top cap exists`)
    const { width, height } = cap.geometry.parameters
    assert.ok(width < 2 && height < 2, `${style}: top cap stays inside the 2 × 2 m module footprint`)
    assert.ok(Math.abs(cap.position.x - width / 2 + 0.99) < 1e-6, `${style}: one-centimetre clearance on the left`)
    assert.ok(Math.abs(cap.position.x + width / 2 - 0.99) < 1e-6, `${style}: one-centimetre clearance on the right`)
    assert.ok(Math.abs(cap.position.y - height / 2 + 0.99) < 1e-6, `${style}: one-centimetre clearance at the front`)
    assert.ok(Math.abs(cap.position.y + height / 2 - 0.99) < 1e-6, `${style}: one-centimetre clearance at the back`)
  }
})

test('glass lift guide rails stop at the underside of the top cap', () => {
  const mod = { ...liftModule({ x: 4, y: 4, z: 0 }, 0, 'guide-rail-cap', 5), cfg: { rises: [5], style: 'glass' } }
  const group = build(mod).group
  const rails = []
  let cap
  group.traverse((o) => {
    if (!o.isMesh) return
    if (o.name === 'guide-rail') rails.push(o)
    if (o.name === 'lift-cap-top') cap = o
  })
  assert.equal(rails.length, 2, 'both side rails remain present')
  assert.ok(cap, 'the top plate remains present')
  const top = (mesh) => mesh.position.z + mesh.geometry.parameters.depth / 2
  const capBottom = cap.position.z - cap.geometry.parameters.depth / 2
  assert.ok(rails.every((rail) => Math.abs(top(rail) - capBottom) < 1e-6), 'rails meet the cap underside without passing through it')
})

test('lift push buttons and cabin hand stickers use smooth round discs and dedicated button cells', () => {
  assert.notEqual(buttonCell('1').y, plateCell('1').y, 'round button caps live in a dedicated atlas band')
  assert.ok(buttonCell('1').y >= 768, 'round button cells sit in the lower atlas rows')
  for (const style of ['glass', 'steel']) {
    const mod = { ...liftExtendedUp(liftModule({ x: 4, y: 4, z: 0 }, 0, `round-${style}`, 5), 5), cfg: { rises: [5, 5], style } }
    const { group } = build(mod)
    let cabinStickerDiscs = 0
    let hallButtonDiscs = 0
    let roundButtonCyls = 0
    group.traverse((o) => {
      if (!o.isMesh) return
      if (o.parent?.name === 'cabin-door-leaf' && o.geometry.type === 'CircleGeometry') {
        cabinStickerDiscs++
        assert.equal(o.geometry.parameters.segments, 24, `${style}: cabin hand sticker uses a 24-segment disc`)
      } else if (o.geometry.type === 'CircleGeometry') {
        hallButtonDiscs++
        assert.equal(o.geometry.parameters.segments, 24, `${style}: hall push button face uses a 24-segment disc`)
      }
      if (o.geometry.type === 'CylinderGeometry' && o.geometry.parameters?.radialSegments === 24) {
        roundButtonCyls++
      }
    })
    assert.equal(cabinStickerDiscs, 4, `${style}: all four cabin door leaves wear a round hand sticker disc`)
    assert.ok(hallButtonDiscs >= 1, `${style}: exterior hall call button emits a 24-segment circular face disc`)
    assert.ok(roundButtonCyls >= 2, `${style}: exterior hall call button emits 24-segment halo ring and cap cylinders`)
  }
})

test('an upper level whose slab is cut away under the cabin still draws its landing doors', () => {
  // The cabin passes through the upper slab, so the 2 × 2 shaft cells are holes in
  // the render data while the landing row in front of the door is solid floor. The
  // door must follow the landing row, not the shaft cell.
  const base = liftExtendedUp(liftModule({ x: 4, y: 4, z: 0 }, 0, 'upper-door', 4), 4)
  const cells = [
    ...[
      [4, 4],
      [5, 4],
      [4, 5],
      [5, 5],
    ].map(([x, y]) => ({ x, y, z: 0, fill: 'solid' })),
    ...[
      [4, 3],
      [5, 3],
      [4, 4],
      [5, 4],
    ].map(([x, y]) => ({ x, y, z: 0, fill: 'solid' })),
    // Upper level: only the landing row, not the shaft footprint.
    ...[
      [4, 3],
      [5, 3],
    ].map(([x, y]) => ({ x, y, z: 4, fill: 'solid' })),
  ]
  const group = buildModule(base, { ...ctx, data: { ...data, cells, modules: [base] } })
  assert.deepEqual(group.userData.liftLandings.map((l) => l.position.z), [0, 4], 'the upper level has its own landing doors')
  assert.ok(group.userData.liftLandings.every((l) => l.userData.doors.length === 4))
})

test('a both-side level opens both landing doors and both car faces in one pose', () => {
  const mod = liftWithDoorSide(liftWithDoorSide(liftExtendedUp(liftModule({ x: 4, y: 4, z: 0 }, 0, 'both-doors', 5), 5), 0, 'both'), LIFT_STEP, 'front')
  const cells = [0, LIFT_STEP].flatMap((z) =>
    liftLandingRows(mod, z).flat().map(([x, y]) => ({ x, y, z, fill: 'solid' })))
  const group = buildModule(mod, { ...ctx, data: { ...data, cells, modules: [mod] } })
  const cabin = group.userData.liftCabin
  const landings = group.userData.liftLandings
  assert.equal(landings.length, 3, 'front + back at the base level, front at the upper level')
  const base = landings.filter((l) => l.position.z === 0)
  assert.equal(base.length, 2, 'both base faces have a landing')
  const system = new LiftSystem({ lastStateTime: 0, stateIntervalMs: 1000 })
  system.liftRigs.push({ key: '4,4,0', group, cabin, originZ: 1, baseFrom: 1, baseTo: 1, doorFrom: 0, doorTo: 0, side: 1, have: false })
  // Mask 3 = front | back.
  system.setLifts(new Float32Array([4, 4, 0, LIFT_STEP, 1, 1, 3]))
  system.updateLifts(1000)
  const isOpen = (leaf) => Math.abs(leaf.position.x - leaf.userData.closedX) > 1e-9
  for (const landing of base) assert.ok(landing.userData.doors.every(isOpen), 'both base landings open together')
  for (const leaf of group.userData.doors) assert.ok(isOpen(leaf), 'both car faces open together')
  const upper = landings.find((l) => l.position.z === LIFT_STEP)
  assert.ok(upper && upper.userData.doors.every((d) => !isOpen(d)), 'the upper landing stays shut while the car is below')
})

test('the pieces the scene animates carry the handle it animates them by', () => {
  // The scene writes through these names every frame and has nothing to fall back
  // on: a piece that loses one simply stops moving.
  const gate = build(palette('gate'))
  assert.ok(gate.groupKeys.has('wing'), 'a lane 闸机 carries its sliding leaf')
  assert.ok(gate.meshKeys.has('edgeX') && gate.meshKeys.has('fullW'), 'the leaf carries the run it slides along')
  const fenceGate = build(palette('gate', 0, 'up', 'fence'))
  assert.equal(fenceGate.groupKeys.has('wing'), false, 'a fence machine has no lane to open')

  const lift = build(palette('lift'))
  assert.ok(lift.groupKeys.has('doors'), 'an 电梯 carries the doors its cabin slides')
  assert.ok(lift.groupKeys.has('liftCabin'), 'and the cabin the scene glides between stops')

  const escalator = build(palette('escalator'))
  assert.ok(escalator.groupKeys.has('escalator'), 'a 扶梯 carries the rolling step band')
  assert.ok(escalator.instanced >= 2, 'whose steps are instanced batches, not one mesh a step')

  const clock = build(palette('clock'))
  assert.ok(clock.groupKeys.has('clockRig'), 'a 时钟 carries the pivots its hands turn on')

  const psd = build(edge('full'))
  assert.ok(psd.groupKeys.has('doors'), 'a 站台门 carries its own leaves')
  assert.ok(psd.groupKeys.has('line'), 'and knows the line it belongs to')

  for (const label of ['广告牌 横版', '电视']) {
    const row = PIECES.find((p) => p[0] === label)
    const built = build(row[1])
    assert.ok(built.groupKeys.has('adScreen'), `${label}: the lit pane the ad artwork swaps`)
    assert.ok(built.meshKeys.has('adPoster'), `${label}: and the pane's own poster quad`)
  }
  const tv = build(palette('tv'))
  assert.ok(tv.meshKeys.has('adStationPlate'), 'a 电视 prints the station board on its own pane')
  assert.ok(tv.meshKeys.has('adWindow'), 'and the content window beside it')
  assert.ok(tv.meshKeys.has('sharedGeometry'), 'its shared quads are marked, so a teardown never frees them')

  const shop = build(room('shop', 'store'))
  assert.ok(shop.meshKeys.has('wall'), 'every room wall panel is tagged, so the level slice knows it is a wall')
})

test('half-height screen caps slide clear with each door leaf', () => {
  const { group } = build(edge('half'))
  const caps = group.userData.doors.filter((m) => m.name === 'half-door-cap')
  assert.ok(caps.length > 0, 'the low doors have moving black caps')
  const before = caps.map((m) => m.position.x)
  setDoors(group, 1)
  caps.forEach((cap, i) => {
    assert.equal(round(Math.abs(cap.position.x - before[i])), round(STOCK.B.doorWidth * 0.98 / 2), 'each cap travels a full scaled leaf width')
  })
  const openingCentre = (before[0] + before[1]) / 2
  group.updateMatrixWorld(true)
  const ray = new THREE.Raycaster(new THREE.Vector3(openingCentre + group.position.x, group.position.y - 3, group.position.z + 1 + PSD_HALF_HEIGHT), new THREE.Vector3(0, 1, 0))
  assert.equal(ray.intersectObject(group, true).length, 0, 'no fixed black rail crosses an open doorway')
  setDoors(group, 0)
  caps.forEach((cap, i) => assert.equal(cap.position.x, before[i], 'the cap returns with its door'))
})

test('train roofs share body paint and meet the cab without overlapping shells', () => {
  for (const stock of ['A', 'B', 'C', 'L']) {
    const g = buildTrain(mats, { x: 0, y: 0, z: 0, cars: 1, stock, doorsOpen: false, colour: '#1f5fd0', dirSign: 1, yaw: 0 })
    g.updateMatrixWorld(true)
    const roof = g.getObjectByName('car-roof')
    assert.equal(roof.material, mats.trainBody, 'the roof uses the same paint as the body')
    const roofBounds = box(roof)
    g.traverse((o) => {
      if (o.name !== 'cab-shell') return
      const bounds = box(o)
      if (o.position.x > 0) assert.ok(Math.abs(bounds.min.x - roofBounds.max.x) < 1e-5, 'front shell meets the roof at a single seam')
      else assert.ok(Math.abs(bounds.max.x - roofBounds.min.x) < 1e-5, 'rear shell meets the roof at a single seam')
    })
  }
})

test('train motion interpolates every frame and resumes from the drawn pose', () => {
  const ctx = { scene: new THREE.Scene(), modelMats: mats, levelBase: 0, lastStateTime: performance.now(), stateIntervalMs: 1000 }
  const system = new TrainSystem(ctx)
  system.level = { applyGroupLevel: (group) => { group.visible = true } }
  const pose = (x) => new Float32Array([x, 0, 0, 1, 3, 0, 0xc8102e, 1, 0, 1])
  system.setTrains(pose(0))
  ctx.lastStateTime = performance.now()
  system.setTrains(pose(10))
  const train = system.trainGroup.children[0]
  for (const [ms, x] of [[250, 2.5], [500, 5], [750, 7.5]]) {
    system.updateTrains(ctx.lastStateTime + ms, 0)
    assert.ok(Math.abs(train.position.x - x) < 1e-6, `the train should be at ${x} m between snapshots, got ${train.position.x}`)
  }
  ctx.lastStateTime = performance.now()
  system.setTrains(pose(20))
  system.updateTrains(ctx.lastStateTime + 500, 0)
  assert.ok(Math.abs(train.position.x - 13.75) < 1e-6, 'an early snapshot continues from the last drawn 7.5 m pose')
  system.setTrains(new Float32Array())
  ctx.lastStateTime = performance.now()
  system.setTrains(pose(-30))
  assert.equal(train.position.x, -30, 'a new service starts at its approach pose instead of interpolating backward')
  system.dispose()
})

test('half-height caps sit above black rails and keep a compact slide lane', () => {
  const { group } = build(edge('half'))
  const rails = group.children.filter((o) => o.name === 'psd-fixed-rail' || o.name === 'half-door-rail')
  const caps = group.children.filter((o) => o.name === 'psd-fixed-cap' || o.name === 'half-door-cap')
  for (const cap of caps) {
    const bounds = box(cap)
    assert.ok(Math.abs(bounds.min.z - (1 + PSD_HALF_HEIGHT - 0.05)) < 1e-6, 'the cap starts at the black rail top instead of intersecting it')
    assert.ok(Math.abs(bounds.max.z - (1 + PSD_HALF_HEIGHT)) < 1e-6, 'the cap stays inside the reserved height')
    assert.ok(bounds.getSize(new THREE.Vector3()).y < 0.101, 'the black cap is only 10 cm deep')
  }
  for (const rail of rails) assert.ok(Math.abs(box(rail).max.z - (1 + PSD_HALF_HEIGHT - 0.05)) < 1e-6)
  const pane = group.getObjectByName('psd-fixed-glass')
  const moving = group.getObjectByName('psd-door-glass')
  assert.ok(Math.abs(Math.abs(pane.position.y - moving.position.y) - 0.05) < 1e-6, 'the moving glass is flush with the fixed cap and pillar back faces')
  for (const glass of [pane, moving]) {
    assert.equal(glass.material.depthWrite, false, 'transparent glass cannot occlude another pane at grazing angles')
    assert.equal(glass.material.polygonOffset, true, 'PSD glass stays ahead of a flush platform wall in the depth buffer')
    assert.equal(glass.material.polygonOffsetFactor, -1)
    assert.equal(glass.geometry.type, 'PlaneGeometry', 'each pane draws a single glass surface')
  }
})

test('the cabin carries formed benches, seat-end guards, straps and ceiling lighting', () => {
  const g = buildTrain(mats, { x: 0, y: 0, z: 0, cars: 1, stock: 'L', doorsOpen: false, colour: '#c8102e', dirSign: 1, yaw: 0 })
  for (const name of ['cabin-bench', 'seat-end-panel', 'seat-end-handrail', 'overhead-handrail', 'hanging-strap', 'cabin-centre-pole', 'cabin-ring-light', 'cabin-light-strip', 'cabin-floor']) {
    assert.ok(g.getObjectByName(name), `the cabin is missing ${name}`)
  }
  const refit = trainCabinRefitFor(mats)
  assert.equal(g.getObjectByName('cabin-bench').material, refit.brushed, 'the formed bench uses brushed stainless steel')
  assert.equal(g.getObjectByName('seat-end-handrail').material, refit.brushed, 'the seat-end handrail uses brushed stainless steel')
  assert.equal(g.getObjectByName('seat-end-grip').material, refit.accent, 'the seat-end grip follows the red reference fittings')
})

test('train-door glazing sits in an aperture with no painted backing in any pose', () => {
  const g = buildTrain(mats, { x: 0, y: 0, z: 0, cars: 1, stock: 'B', doorsOpen: false, colour: '#1f5fd0', dirSign: 1, yaw: 0 })
  for (const t of [0, 0.5, 1]) {
    setDoors(g, t)
    g.updateMatrixWorld(true)
    for (const leaf of g.userData.doors) {
      const pane = leaf.getObjectByName('train-door-window')
      assert.ok(pane, 'each train door has a glazed aperture')
      const origin = leaf.localToWorld(new THREE.Vector3(0, -0.5, pane.position.z))
      const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, 1, 0))
      assert.equal(ray.intersectObject(leaf, false).length, 0, 'no opaque painted surface backs the window')
      assert.ok(ray.intersectObject(pane, false).length > 0, 'the window still contains a glass pane')
    }
  }
})

test('PSD visible track-side hardware stays fixed while clear-lidded releases and guide shoes follow leaves', () => {
  for (const height of ['full', 'half']) for (const side of ['left', 'right']) {
    const mod = { ...edge(height, side), w: 24 }
    const make = detail => buildModule(mod, { ...ctx, detail, data: { ...data, modules: [mod], lines: [LINE] } })
    const group = make('high')
    const named = name => group.children.filter(o => o.name === 'psd-' + name)
    const panes = named('door-glass')
    const half = height === 'half'
    const fixed = half
      ? [...named('pocket-lid'), ...named('pocket-mask'), ...named('inspection-cover'), ...named('cover-catch')]
      : [...named('transom-housing'), ...named('transom-door'), ...named('cover-catch'), ...named('panic-bar')]
    assert.ok(panes.length > 2)
    assert.ok(fixed.length > 0)
    // Permanently occluded internal drive machinery is omitted.
    for (const hidden of ['motor', 'pulley', 'timing-belt', 'linear-guide', 'hanger-track', 'load-roller', 'belt-clamp', 'bearing-block']) {
      assert.equal(named(hidden).length, 0, 'occluded internal ' + hidden + ' should be omitted')
    }
    assert.equal(named('release-lever').length, panes.length)
    assert.equal(named('guide-shoe').length, half ? 0 : panes.length)
    for (const lid of named('release-lid')) {
      assert.equal(lid.material, mats.glass, 'release-lid is clear glazing so red emergency lever is visible')
    }
    const covers = half ? ['pocket-mask', 'pocket-lid'] : ['transom-housing']
    const toward = side === 'right' ? 1 : -1
    const wall = named('fixed-glass')[0].position.y
    for (const name of covers) for (const cover of named(name)) {
      assert.equal(cover.material, mats.black)
      assert.ok((cover.position.y - wall) * toward > cover.geometry.parameters.height / 2)
    }
    if (!half) assert.ok(named('panic-bar').length > 0)
    const moving = ['release-housing', 'release-lid', 'release-lever', 'release-pivot', 'nose-trim', ...(half ? [] : ['guide-shoe'])]
    const parked = fixed.map(o => o.position.clone())
    for (const fraction of [0, .35, 1, 0]) {
      setDoors(group, fraction)
      group.updateMatrixWorld(true)
      fixed.forEach((o, i) => assert.ok(parked[i].equals(o.position)))
      for (const name of moving) {
        const parts = named(name)
        parts.forEach((part, i) => {
          const pane = panes[Math.floor(i * panes.length / parts.length)]
          assert.equal(part.userData.openSign, pane.userData.openSign)
          assert.equal(part.userData.travel, pane.userData.travel)
          assert.ok(Math.abs(part.position.y - pane.position.y) + part.geometry.parameters.height / 2 <= .060001,
            name + ' clears Type A plug doors')
          assert.ok(Math.abs((part.position.x - part.userData.closedX) - (pane.position.x - pane.userData.closedX)) < 1e-6)
        })
      }
    }
    const balanced = make('balanced'), low = make('low')
    assert.ok(balanced.getObjectByName('psd-release-lever'))
    assert.equal(balanced.getObjectByName('psd-cover-catch'), undefined)
    assert.equal(low.getObjectByName('psd-release-lever'), undefined)
    for (const name of covers) assert.equal(low.getObjectByName('psd-' + name).material, mats.black)
    for (const root of [group, balanced, low]) disposeObject(root)
  }
})

test('platform-edge static batching collapses fixed PSD mechanics into minimal draw calls', async () => {
  const { batchStaticModule } = await import('../src/render/batchStaticModule.ts')
  const { batchPlatformDoors } = await import('../src/render/trainBatches.ts')
  for (const height of ['full', 'half']) {
    const mod = { ...edge(height, 'right'), w: 140 }
    const countDraws = (detail) => {
      const root = buildModule(mod, { ...ctx, detail, data: { ...data, modules: [mod], lines: [LINE] } })
      batchStaticModule(root, 'platform-edge')
      batchPlatformDoors(root)
      let draws = 0
      root.traverse(o => { if (o.isMesh && o.layers.mask === 1) draws++ })
      disposeObject(root)
      return draws
    }
    const lowDraws = countDraws('low')
    const highDraws = countDraws('high')
    assert.ok(highDraws - lowDraws <= 10, `${height} 140 m PSD high mechanics added ${highDraws - lowDraws} draws (low=${lowDraws}, high=${highDraws})`)
  }
})

test('screen-door slide lanes clear fixed glass, posts and caps in every pose', () => {
  for (const height of ['half', 'full']) {
    for (const side of ['left', 'right']) {
      const mod = edge(height)
      mod.cfg.side = side
      const { group } = build(mod)
      const fixed = []
      group.traverse((o) => { if (o.name.startsWith('psd-fixed-') || o.name === 'psd-section-pillar' || o.name === 'psd-jamb-return') fixed.push(o) })
      for (const t of [0, 0.25, 0.5, 1]) {
        setDoors(group, t)
        group.updateMatrixWorld(true)
        for (const leaf of group.userData.doors) {
          const movingBox = box(leaf)
          for (const panel of fixed) {
            const fixedBox = box(panel)
            const gap = side === 'left' ? fixedBox.min.y - movingBox.max.y : movingBox.min.y - fixedBox.max.y
            if (leaf.geometry.type === 'PlaneGeometry' && leaf.name !== 'psd-door-glass') continue
            const intersectsXZ = ['x', 'z'].every(axis => Math.min(movingBox.max[axis], fixedBox.max[axis]) - Math.max(movingBox.min[axis], fixedBox.min[axis]) > 1e-6)
            if (intersectsXZ) assert.ok(gap >= -1e-6, `${height}/${side}/${t}: moving fittings must clear the fixed screen without interpenetration, got ${gap}`)
          }
        }
      }
    }
  }
})

test('all cities share a raised, unobstructed street portal and three drained flood steps', () => {
  for (const cityStyle of CITY_STYLE_IDS) for (const covered of [false, true]) {
    for (const detail of ['high', 'balanced', 'low']) for (const bays of [1, 2, 6]) {
      const mod = createModule('exit', 0, 0, 0, 'portal')
      mod.cfg = { ...mod.cfg, bays, width: bays + 2, covered }
      const root = buildModule(mod, { ...ctx, detail, data: { ...data, cityStyle, modules: [mod] } })
      const label = `${cityStyle} ${covered} ${detail} ${bays}`
      try {
        root.updateMatrixWorld(true)
        const steps = root.getObjectsByProperty('name', 'exit-granite-tread')
        assert.deepEqual(steps.map(m => round(box(m).min.z - 1)), [.15, .30, .45], label)
        for (const step of steps) assert.equal(round(box(step).getSize(new THREE.Vector3()).y), .30, label)
        assert.equal(round(box(root.getObjectByName('exit-drain-trench')).getSize(new THREE.Vector3()).y), .25)
        if (covered) {
          assert.equal(root.getObjectsByProperty('name', 'exit-flood-channel').length, 2)
          assert.equal(round(box(root.getObjectByName('exit-shutter-box')).min.z), 4.45)
        } else {
          assert.equal(root.getObjectsByProperty('name', 'exit-flood-channel').length, 0)
          assert.equal(root.getObjectByName('exit-shutter-box'), undefined)
          assert.ok(root.getObjectByName('exit-sign-board'), label)
        }
        assert.ok(root.getObjectByName('exit-step-handrail'), label)
        if (detail === 'high') {
          for (const name of covered ? ['exit-drain-grate', 'exit-anti-slip-nosing', 'exit-shutter-slot'] : ['exit-drain-grate', 'exit-anti-slip-nosing']) assert.ok(root.getObjectByName(name), name)
        }
        const cx = bays / 2
        const overhead = new THREE.Raycaster(new THREE.Vector3(cx, 0, 2), new THREE.Vector3(0, 0, 1))
        assert.equal(overhead.intersectObject(root, true).length > 0, covered, label)
        const entrance = new THREE.Raycaster(new THREE.Vector3(cx, 5, 2.8), new THREE.Vector3(0, -1, 0), 0, 4)
        assert.equal(entrance.intersectObject(root, true).length, 0, label)
        if (!covered) {
          assert.equal(root.getObjectsByProperty('name', 'exit-open-portal-column').length, 0)
          assert.equal(root.getObjectByName('exit-open-portal-cap'), undefined)
          assert.equal(root.getObjectsByProperty('name', 'exit-guard-glass').length, 3)
          assert.equal(round(box(root.getObjectByName('exit-guard-cap')).max.z), 2.55)
        }
      } finally {
        disposeObject(root)
      }
    }
  }
})

test('all physical exit widths reach the placed model and its preview', () => {
  for (const [id, trim] of [['exit', 0.1], ['exit-uncovered-2', 0], ['exit-doorway-1', 0]]) {
    for (let width = 3; width <= 8; width++) {
      const mod = createModule(id, 4, 4, 0, 'sized-exit', 0, undefined, 'up', 'lane', [LINE], undefined, { exitWidth: width })
      assert.equal(mod.cfg.width, width)
      assert.equal(mod.cfg.bays, width - 2)
      for (const preview of [false, true]) {
        const { group } = build(mod, preview)
        assert.equal(round(box(group).getSize(new THREE.Vector3()).x), width + trim, `${id}, ${width} m, preview=${preview}`)
        disposeObject(group)
      }
    }
  }
})

test('wider exits also grow lengthwise, keeping the head-house aspect', () => {
  const depth = (width) => {
    const mod = createModule('exit', 4, 4, 0, 'sized-exit', 0, undefined, 'up', 'lane', [LINE], undefined, { exitWidth: width })
    const { group } = build(mod)
    group.updateMatrixWorld(true)
    // The concrete plinth reaches the street cell edge, so it is not part of the
    // house's authored length; measure the canopy/house itself.
    const house = new THREE.Box3()
    group.traverse((part) => { if (part.isMesh && part.name !== 'exit-concrete-base') house.expandByObject(part) })
    const size = house.getSize(new THREE.Vector3())
    disposeObject(group)
    return round(size.y)
  }
  const reference = depth(4)
  assert.equal(depth(3), reference, 'the narrowest house keeps its authored length')
  const wide = [5, 6, 7, 8].map(depth)
  for (let i = 1; i < wide.length; i++) {
    const growth = wide[i] - wide[i - 1]
    assert.ok(growth > 0.3 && growth < 0.8, `each extra metre of width adds about half a metre of length (got ${round(growth)})`)
  }
  assert.ok(wide.at(-1) - reference > 1.6 && wide.at(-1) - reference < 2.5, 'the 8 m house is about 2 m longer than the reference')
})

test('a wider head-house opens its floor and keeps only one metre of plate at the back', async () => {
  const { exitLengthMetrics } = await import('../src/sim/exits.ts')
  for (const width of [4, 6, 8]) {
    const mod = createModule('exit', 0, 0, 0, `plate-${width}`, 0, undefined, 'up', 'lane', [LINE], undefined, { exitWidth: width })
    const { group } = build(mod)
    const pads = []
    group.traverse((o) => { if (o.name === 'exit-concrete-base') pads.push(o) })
    const boxes = pads.map((p) => box(p))
    const back = boxes.filter((b) => b.getCenter(new THREE.Vector3()).y > 0)
    const backDepth = back.reduce((sum, b) => sum + (b.max.y - b.min.y), 0)
    assert.ok(Math.abs(backDepth - 1) < 1e-6, `${width} m: only one metre of plate remains at the back (got ${round(backDepth)})`)
    for (const b of back) {
      assert.ok(Math.abs(b.max.x - b.min.x - width) < 1e-6, `${width} m: the back plate stays exactly the house width`)
    }
    const rear = boxes.sort((a, b) => a.min.y - b.min.y)[0]
    const length = exitLengthMetrics(mod)
    const mouthEdge = Math.floor(length.backY + 0.5) - 0.5
    assert.ok(Math.abs(rear.min.y - (0.5 + mouthEdge)) < 1e-6, `${width} m: the mouth plate reaches the removed street block`)
    assert.ok(rear.max.y - rear.min.y >= 1 - 1e-6, `${width} m: the mouth plate keeps its metre`)
    disposeObject(group)
  }
})

test('the sizes that are contracts hold, and not just the numbers above', () => {
  // The 闸机 is a 1020 mm machine, not a 1 m cube.
  assert.equal(round(box(build(palette('gate')).group).getSize(new THREE.Vector3()).z), 1.02)

  // A screen door is drawn to the height the graph reserves for it, so the glass the
  // player sees is the barrier the crowd queues behind.
  const full = box(build(edge('full')).group).max.z - 1
  const half = box(build(edge('half')).group).max.z - 1
  assert.ok(Math.abs(full - PSD_FULL_HEIGHT) < 0.1, `全高 is drawn to PSD_FULL_HEIGHT (${round(full)} vs ${PSD_FULL_HEIGHT})`)
  assert.ok(Math.abs(half - PSD_HALF_HEIGHT) < 0.1, `半高 is drawn to PSD_HALF_HEIGHT (${round(half)} vs ${PSD_HALF_HEIGHT})`)

  // An exit widens by exactly one block per bay; the 无盖 variant trades the canopy
  // for a glass railing over the same plan.
  const width = (id) => round(box(build(palette(id)).group).getSize(new THREE.Vector3()).x)
  assert.deepEqual([width('exit-covered-1'), width('exit'), width('exit-covered-3')], [3.1, 4.1, 5.1], '有盖: 单向 / 双向 / 三向 are 3 / 4 / 5 blocks across')
  assert.deepEqual([width('exit-uncovered-1'), width('exit-uncovered-2'), width('exit-uncovered-3')], [3, 4, 5], '无盖: the same plan under a railing')
  const open = build(palette('exit-uncovered-2')).group
  assert.equal(open.getObjectByName('exit-open-portal-cap'), undefined)
  assert.ok(open.getObjectByName('exit-sign-board'))
  assert.equal(open.getObjectByName('exit-canopy-segment'), undefined)
  disposeObject(open)

  // A stair climbs its own rise over its own run.
  const stair = box(build(palette('stair-straight')).group).getSize(new THREE.Vector3())
  assert.ok(stair.y > STAIR_RUN && stair.y < STAIR_RUN + 1, `a straight flight runs STAIR_RUN (${round(stair.y)} vs ${STAIR_RUN})`)
  assert.ok(stair.z > STAIR_RISE, `and climbs STAIR_RISE (${round(stair.z)} vs ${STAIR_RISE})`)

  // A two-cell run reaches into the second cell; the 1 m piece stays in its own.
  const span = (id) => round(box(build(palette(id)).group).getSize(new THREE.Vector3()).x)
  assert.ok(span('bench-steel-2') > 1.5 && span('bench-steel-1') < 1, 'the 2 m 座椅 spans two cells and the 1 m one does not')
  assert.ok(span('billboard-panorama') > 2.5, 'the 长幅 banner spans its three cells')

  // A 门 is a **full-height** panel and a 双开 one spans two cells, so what the piece
  // reserves off its wall is what it draws. (Micron slop: the group is turned by the
  // placement rotation, so `Box3.setFromObject` comes back a few ulps out.)
  const doorSize = (id) => box(build(palette(id)).group).getSize(new THREE.Vector3())
  const single = doorSize('door-steel-1')
  const pair = box(build(createModule('door-steel-2', 4, 4, 0, 'wide-door', 0)).group).getSize(new THREE.Vector3())
  assert.ok(Math.abs(single.z - 1.99) < 1e-6, `a 门 fits below a two-block wall opening (${round(single.z)})`)
  assert.equal(round(pair.x), 2, 'and a 双开 door spans the two cells it reserves')
  assert.equal(round(single.y), round(pair.y), 'every 门 is one panel deep, whatever its width')

  // The 办公室 / 厕所 doorway is the **same piece**, not a look-alike: the room's door
  // is drawn to the 门's own height, and its opening's width picks the leaf count off
  // the same builder (`render/models/pieces/DoorModel.ts`).
  const roomDoor = (door) => {
    const mod = { id: 'shop-1', type: 'shop', x: 4, y: 4, z: 0, w: 5, h: 4, rot: 0, cfg: { kind: 'office', door } }
    ctx.data = data = { ...data, modules: [mod] }
    const group = buildModule(mod, ctx)
    group.updateMatrixWorld(true)
    // The room's own panels are tagged (`buildRoom`); everything else it draws is the
    // doorway, so the door's own box is what is left.
    const box = new THREE.Box3()
    let meshes = 0
    group.traverse((o) => {
      if (o.isMesh && !o.userData.wall) {
        meshes++
        box.expandByObject(o)
      }
    })
    return { meshes, size: box.getSize(new THREE.Vector3()) }
  }
  const oneLeaf = roomDoor([[6, 4]])
  assert.ok(Math.abs(oneLeaf.size.z - 1.99) < 1e-6, `a room doorway is cut to the 门 piece's own height (${round(oneLeaf.size.z)})`)
  assert.ok(Math.abs(oneLeaf.size.x - single.x) < 1e-6, 'and a one-cell opening draws one leaf of it')
  assert.equal(oneLeaf.meshes, 20, 'a doorway draws exactly the parts a standing 门 does')
  const twoLeaves = roomDoor([
    [6, 4],
    [7, 4],
  ])
  assert.ok(Math.abs(twoLeaves.size.x - pair.x) < 1e-6, 'a two-cell opening draws the pair')
  // The second leaf adds its panel, hinges, two-face handles and studs.
  assert.equal(twoLeaves.meshes - oneLeaf.meshes, 13, 'the second leaf adds its mirrored fittings')

  // 供电: 接触网 hangs a wire overhead, 第三轨 guards a conductor rail at track level.
  const rail = box(build(track({ power: 'third-rail' })).group).getSize(new THREE.Vector3())
  const wire = box(build(track({ power: 'catenary' })).group).getSize(new THREE.Vector3())
  assert.equal(round(rail.x), 8, 'a rail is exactly as long as its run')
  assert.ok(wire.z > rail.z * 3, 'the catenary reaches over the train; the third rail does not')
  const contactStripZ = (cfg) => {
    const group = build(track({ power: 'catenary', ...cfg })).group
    group.updateMatrixWorld(true)
    const box = new THREE.Box3()
    group.traverse((o) => { if (o.isMesh && o.material === mats.wood) box.expandByObject(o) })
    return box.min.z
  }
  const contactHeights = [contactStripZ({}), contactStripZ({ catenaryStyle: 'gantry' }), contactStripZ({ tunnel: true }), contactStripZ({ bridge: true })]
  assert.ok(contactHeights.every(z => Math.abs(z - (track({}).z + CONTACT_STRIP_Z)) < 1e-6), 'all conductor strips meet the compact collector contact height')
  assert.ok(contactHeights.every((z) => Math.abs(z - contactHeights[0]) < 1e-6), 'station, tunnel and bridge contact strips share one rail-relative height')
  const bridgeBarrier = build(track({ bridge: true, power: 'catenary', bridgeRailing: 'sound-barrier' })).group
  bridgeBarrier.updateMatrixWorld(true)
  const barrierPostXs = []
  let bridgeGantryPosts = 0
  bridgeBarrier.traverse((o) => {
    if (!o.isMesh) return
    const bounds = new THREE.Box3().setFromObject(o)
    const size = bounds.getSize(new THREE.Vector3())
    const centre = bounds.getCenter(new THREE.Vector3())
    if (o.material === mats.steel && Math.abs(size.z - 3) < 1e-6) barrierPostXs.push(centre.x)
    if (o.name === 'bridge-gantry-post') bridgeGantryPosts++
  })
  assert.equal(bridgeGantryPosts, 1, 'bridge catenary uses one mast on the travel-right edge')
  assert.equal(barrierPostXs.length, 7, 'only the mast side omits its ordinary barrier post')
  assert.equal(barrierPostXs.filter((x) => Math.abs(x - (track({}).x + 0.5)) < 1e-6).length, 1, 'the opposite bank retains its ordinary start post')
  const thirdRailBarrier = build(track({ bridge: true, power: 'third-rail', bridgeRailing: 'sound-barrier' })).group
  thirdRailBarrier.updateMatrixWorld(true)
  let thirdRailBarrierPosts = 0
  thirdRailBarrier.traverse((o) => {
    if (!o.isMesh || o.material !== mats.steel) return
    const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3())
    if (Math.abs(size.z - 3) < 1e-6) thirdRailBarrierPosts++
  })
  assert.equal(thirdRailBarrierPosts, 8, 'without overhead gantries, the bridge keeps all four barrier posts per edge')
  const gantry = build(track({ power: 'catenary', catenaryStyle: 'gantry' })).group
  let hasPortalUpright = false
  gantry.traverse((o) => {
    if (!o.isMesh || o.material !== mats.darkSteel) return
    const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3())
    if (size.z > 3) hasPortalUpright = true
  })
  assert.ok(hasPortalUpright, 'the alternate station style adds tall portal supports around the same wire')
  assert.ok(Math.abs(box(gantry).max.z - (track({}).z + CONTACT_WIRE_Z + 0.82)) < 1e-6, 'the station posts clear the 5 m contact wire')
  const wideTrack = { ...track({ power: 'catenary', catenaryStyle: 'gantry' }), d: 4 }
  const wideEdge = { id: 'edge-wide', type: 'platform-edge', x: wideTrack.x, y: wideTrack.y, z: wideTrack.z, w: wideTrack.w, cfg: { line: '5', dir: 'up', side: 'left', psd: 'half', from: wideTrack.id } }
  const wideData = { ...data, lines: [{ ...LINE, stock: 'D', power: 'catenary', psd: 'half' }], modules: [wideTrack, wideEdge] }
  const wideGantry = buildModule(wideTrack, { ...ctx, data: wideData })
  wideGantry.updateMatrixWorld(true)
  const trainCentreY = wideTrack.y + 1.65
  const widePostClearances = []
  wideGantry.traverse((o) => {
    if (!o.isMesh || o.material !== mats.darkSteel) return
    const bounds = new THREE.Box3().setFromObject(o)
    if (bounds.getSize(new THREE.Vector3()).z < 3) return
    const centre = bounds.getCenter(new THREE.Vector3())
    widePostClearances.push(Math.abs(centre.y - trainCentreY) - 3.3 / 2)
  })
  const widePostClearance = Math.min(...widePostClearances)
  assert.ok(widePostClearance >= 0.16 - 1e-6, `wide D stock keeps 0.10 m to the post face on the screen-door line (${round(widePostClearance - 0.06)} m)`)
  const trackGroup = build(track({ power: 'third-rail' })).group
  const instance = (name) => trackGroup.getObjectByName(name)
  assert.equal(instance('concrete sleepers').count, 13, 'slab track seats a regular sleeper along the run')
  assert.equal(instance('rail seats').count, 26, 'both rail webs have a seat at every sleeper')
  assert.equal(instance('spring clips').count, 52, 'each seat is retained at both edges')
  assert.equal(instance('anchor bolts').count, 52, 'each rail seat is anchored at both edges')
  let railHeads = 0
  trackGroup.traverse((o) => { if (o.geometry?.type === 'ExtrudeGeometry' && o.material === mats.steel) railHeads++ })
  assert.equal(railHeads, 2, 'both running rails have a shaped steel head')
  // A tunnel's shell is the chunk mesher's, not the piece's: the model is the same.
  assert.equal(build(track({ tunnel: true })).meshes, build(track({})).meshes, 'a tunneled rail draws the same track')

  // A quarter turn moves the run from +y to +x; the piece is the same piece.
  const straight = build(palette('escalator', 0, 'up'))
  const turned = build(palette('escalator', 1, 'down'))
  assert.equal(straight.meshes, turned.meshes, 'the same 扶梯, turned')
  assert.deepEqual([...dims(straight.size)].sort((a, b) => a - b), [...dims(turned.size)].sort((a, b) => a - b), 'drawing the same band')
  assert.ok(dims(straight.size)[1] > dims(straight.size)[0], 'whose run lies along +y unturned')
  assert.ok(dims(turned.size)[0] > dims(turned.size)[1], 'and along +x after a quarter turn')

  // The retail shell is the store room the app's own fit-out builds.
  const store = build(room('shop', 'store'))
  const retail = build(room('retail', undefined))
  assert.equal(retail.meshes, store.meshes, 'the 零售 shell and a 商店 room are the same piece')
  assert.equal(retail.size, store.size, 'drawn to the same size')
  assert.notEqual(build(room('shop', 'toilet')).meshes, store.meshes, 'a 厕所 fits out its own interior')

  // The 指示牌's two mounts are a hung board and a stuck sheet. The **wall** board
  // is only its printed sheet, sitting 3 mm proud of the wall — no housing, no
  // lightbox — so the panel stands on the wall rather than floating in front of
  // it, and it hangs at reading height with no rods, while the
  // overhead board reaches the storey slab it is suspended from. Every box is in world
  // metres and the piece stands on a block top at z = 1, so the heights below are read
  // back off it.
  const wallSign = box(build(palette('sign-wall')).group)
  // A **hung** board is built on a column with nothing over the cell (the room's open middle), so
  // the storey's nominal slab is its ceiling exactly as it always was.
  const hungSign = box(build(palette('sign-ceiling', 0, 'up', 'lane', [6, 6, 0])).group)
  assert.equal(round(wallSign.min.y), 4.003, 'the wall sheet sits 3 mm proud of the wall plane')
  assert.ok(wallSign.max.y - wallSign.min.y < 0.001, 'and has no projecting back box')
  assert.equal(round(wallSign.min.z - 1), 1.45, 'the wall board hangs at the eye height its courses name')
  assert.equal(round(wallSign.max.z - 1), 1.85, 'and its panel crosses exactly the one wall course it asks for')
  assert.ok(hungSign.max.z - 1 > 2.9, 'a 吊挂 board reaches the ceiling its rods bolt to')
  // The hung board rides 0.65 m under the slab and the wall sheet at eye height, so the two are
  // read from different places in the room rather than stacked on one another.
  assert.ok(hungSign.min.z > wallSign.max.z, 'and hangs over the concourse rather than at reading height')
})

test('a 扶梯 carries its own solid under the truss, over the course the ground leaves', () => {
  // The ground under a run always stops **one course** short of the truss: the 方块 brush may not
  // lay that last course, whose top face would sit above the walking line. The renderer filled
  // that course (`rampFillKeys`, `sim/openings.ts`) as a derived cell, which belongs to the
  // ground and kept coming out as four walls with no lid. The escalator draws the body itself,
  // cut to exactly that course: where the ground's filling stood, and no deeper or further.
  const mod = palette('escalator')
  const built = build(mod)
  const solid = built.group.getObjectByName('undercroft')
  assert.ok(solid, 'the 扶梯 carries no solid under the truss')

  // A closed shell: every edge belongs to exactly two triangles, so no side of it — from below,
  // from above, or from the landing it climbs from — shows its own inside.
  const pos = solid.geometry.getAttribute('position')
  const edges = new Map()
  const at = (i) => {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i)
    return `${round(v.x)},${round(v.y)},${round(v.z)}`
  }
  for (let i = 0; i < pos.count; i += 3) {
    for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) {
      const edge = [at(i + u), at(i + v)].sort().join('|')
      edges.set(edge, (edges.get(edge) ?? 0) + 1)
    }
  }
  assert.ok(edges.size > 0, 'the undercroft drew no faces at all')
  for (const [edge, shared] of edges) assert.equal(shared, 2, `the undercroft's edge ${edge} is not shared by two faces`)

  // The frame the body is cut in: `slope` is the run's own rise over its horizontal run, and the
  // ground under a run is shaved to `RAMP_FOOT` below the walking line at any station.
  const slope = (mod.to.z - mod.from.z) / Math.hypot(mod.to.x - mod.from.x, mod.to.y - mod.from.y)
  const cutAt = (y) => mod.from.z + 1 + (y - (mod.from.y + 0.5)) * slope - RAMP_FOOT
  const b = box(solid)
  assert.equal(round(b.min.z), mod.from.z + 1 - ESCALATOR_BASE_BURY, 'the base is buried 2 cm below the floor to prevent coplanar faces')
  assert.equal(round(b.min.y), round(mod.from.y + 0.5 + 1.036), 'the undercroft begins where the five-metre incline clears its floor')
  const horizontal = Math.hypot(mod.to.x - mod.from.x, mod.to.y - mod.from.y)
  const end = Math.min(horizontal, 0.5 + Math.ceil((RAMP_FOOT + 1) / Math.abs(slope) - 0.5))
  assert.ok(Math.abs(b.max.y - (mod.from.y + 0.5 + end)) <= 0.2, 'it ends at the last course the ground cut crosses, within the casing clearance')
  assert.ok(Math.abs(b.max.z - (cutAt(b.max.y) - ESCALATOR_SURFACE_CLEARANCE)) <= 0.02, 'its lid stays within 2 cm of the ground cut and inside the truss')
  assert.ok(b.max.z > mod.from.z + 1 + 1, 'its lid flattens off at the course line instead of following the ground up')
  assert.equal(round(b.getSize(new THREE.Vector3()).x), round(ESCALATOR_BALUSTRADE - 2 * ESCALATOR_SURFACE_CLEARANCE), 'the flanks sit 5 mm inside the truss instead of sharing its faces')

  // Solid from below over that course — a ray straight up under the run meets the body, never the
  // gap between the truss and the floor — and no further: past it the run is the shell it was.
  const from = new THREE.Vector3(mod.from.x + 0.5, mod.from.y + 0.5, mod.from.z + 1)
  const to = new THREE.Vector3(mod.to.x + 0.5, mod.to.y + 0.5, mod.to.z + 1)
  const climb = to.clone().sub(from).normalize()
  // `s` is horizontal distance up the run, as the piece's own frame measures it — the first
  // 0.75 m of it is the trench the cut opens in the floor, which the truss box's own dip is
  // already inside.
  const across = new THREE.Vector3(climb.x, climb.y, 0).normalize()
  const under = (s) => {
    const p = from.clone().add(across.clone().multiplyScalar(s))
    const ray = new THREE.Raycaster(new THREE.Vector3(p.x, p.y, mod.from.z - 8), new THREE.Vector3(0, 0, 1))
    return ray.intersectObject(built.group, true)[0]?.object.name ?? 'nothing'
  }
  for (const s of [1.1, 1.5, 2, 2.4]) assert.equal(under(s), 'undercroft', `nothing solid under the run ${s} m up from the landing`)
  for (const s of [3.8, 4.5, 5.5]) assert.notEqual(under(s), 'undercroft', `the body reaches past the course the ground stops at (${s} m)`)

  // The lid stays 5 mm below that plane, to the body's very end. It remains
  // buried in the truss without sharing the terrain cap's depth or opening a
  // slit where a flat cap would stop short of the truss's underside.
  let worst = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(solid.matrixWorld)
    worst = Math.max(worst, v.z - cutAt(v.y))
  }
  assert.ok(Math.abs(worst + ESCALATOR_SURFACE_CLEARANCE) <= 0.025, `the body's lid must stay within 2.5 cm of the cut plane, got ${worst.toFixed(4)} m`)

  // And no slit under the truss. The body's lid has to sit **above** the truss box's own underside
  // wherever the two overlap, or its last stretch — and its end face — stands in the open with the
  // truss floating over it, which is exactly what a lid flattened off at the course line left.
  const alongRun = (mesh, pick) => {
    const p = mesh.geometry.getAttribute('position')
    const v = new THREE.Vector3()
    let best = pick === 'max' ? -Infinity : Infinity
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld)
      const plane = v.z - slope * v.y
      best = pick === 'max' ? Math.max(best, plane) : Math.min(best, plane)
    }
    return best
  }
  const lid = alongRun(solid, 'max')
  const trussUnderside = alongRun(built.group.getObjectByName('truss'), 'min')
  assert.ok(lid > trussUnderside, `the body stops ${(trussUnderside - lid).toFixed(4)} m short of the truss's underside`)

  // Direction only orders the travel the sim reads: a down run is the same body in the same
  // place, so the two directions of one bank fill the same space.
  const down = box(build(palette('escalator', 0, 'down')).group.getObjectByName('undercroft'))
  assert.deepEqual(down.min.toArray().map(round), b.min.toArray().map(round), 'a down run carries its solid somewhere else')
  assert.deepEqual(down.max.toArray().map(round), b.max.toArray().map(round), 'a down run carries its solid somewhere else')
})

test('a consist is cars × carLength of body, with a cab and its doors on both sides', () => {
  for (const stock of ['A', 'B', 'C', 'L']) {
    const pose = { x: 0, y: 0, z: 0, cars: 6, stock, doorsOpen: false, colour: '#1f5fd0', dirSign: 1, yaw: 0 }
    const g = buildTrain(mats, pose)
    const s = STOCK[stock]
    const length = trainLength({ stock, cars: pose.cars })
    const size = box(g).getSize(new THREE.Vector3())
    // The body is exactly the consist: only the coupler hangs past the nose.
    assert.ok(size.x > length && size.x < length + 1.8, `${stock}: only the two projecting couplers extend beyond trainLength (${round(size.x)} vs ${round(length)})`)
    // The shell is the stock's width; the sliding door lanes and kick plates
    // stand up to 12 cm proud on each side to clear the stationary seals.
    assert.ok(size.y >= s.width && size.y < s.width + 0.25, `${stock}: shell plus door fittings (${round(size.y)} vs ${s.width})`)
    // One leaf per modelled door, and every door has two leaves a side.
    const cadence = doorCentres({ stock, cars: pose.cars })
    assert.equal(g.userData.doors.length, cadence.length * 4, `${stock}: every door has two leaves a side`)
    // A leaf has to **read as a door** and wear the car's own paint. Both halves of that
    // were learned the hard way: `trainDark` is the value of the cabin shadow behind the
    // doorway, so a closed consist photographed as a row of black rectangles with no door
    // in it (sheets 05 and 11), and `steel` is `metalness: 0.72` — with no environment map
    // a metal has no diffuse, so the ambient light in the rig never reached the leaf and it
    // came out charcoal beside a near-white body.
    for (const leaf of g.userData.doors) {
      assert.equal(leaf.material, mats.trainBody, `${stock}: a door leaf does not wear the body's paint`)
      assert.ok(
        leaf.children.some((c) => c.material === mats.glass),
        `${stock}: a door leaf wears no window`,
      )
    }
    assert.equal(g.userData.ownedMats.length, stock === 'B' ? 4 : 3, `${stock}: the consist owns its livery, cabin floor, line badge${stock === 'B' ? ' and cab accent' : ''} materials`)

    // Both ends wear a cab, and only the lamps tell them apart: white leads, red trails.
    const head = []
    const tail = []
    g.traverse((o) => {
      if (!o.isMesh) return
      const p = new THREE.Vector3()
      o.getWorldPosition(p)
      if (o.material === mats.headlight) head.push(p.x)
      if (o.material === mats.taillight) tail.push(p.x)
    })
    assert.ok(head.length > 0 && tail.length > 0, `${stock}: both ends light up`)
    assert.ok(Math.min(...head) > 0, `${stock}: the leading end (+x) carries the white lamps`)
    assert.ok(Math.max(...tail) < 0, `${stock}: and the trailing end the red ones`)
  }
})

test('the per-frame setters move the piece they are given, and nothing else', () => {
  // The 闸机's leaf slides into its cabinet with its hinge end held fixed.
  const gate = build(palette('gate')).group
  const gateLeaves = gate.userData.wing.children
  for (const open of [0, 0.5, 1]) {
    setGateWing(gate, open)
    for (const leaf of gateLeaves) {
      const { fullW, edgeX, sign } = leaf.userData
      assert.equal(round(leaf.position.x - sign * fullW * leaf.scale.x / 2), round(edgeX), 'each cabinet edge stays fixed')
      assert.equal(round(leaf.scale.x), round(1 - open * (1 - 0.025 / fullW)))
    }
  }
  setGateWing(build(palette('gate', 0, 'up', 'fence')).group, 1) // a fence machine has no leaf: a no-op, not a throw

  // The 扶梯's band rolls with the clock, wraps in its own run, and reverses with the
  // direction, so a descending escalator carries its steps the other way.
  const up = build(palette('escalator', 0, 'up')).group.userData.escalator
  const down = build(palette('escalator', 0, 'down')).group.userData.escalator
  assert.equal(up.phase, 0, 'a fresh band is at its start')
  rollEscalator(up, 2)
  assert.equal(round(up.phase), round((ESCALATOR_SPEED * 2) % up.runLen), 'the band rolls at the escalator speed')
  rollEscalator(up, 1e6)
  assert.ok(up.phase >= 0 && up.phase < up.runLen, 'and wraps into its own run length')
  rollEscalator(down, 2)
  assert.equal(round(down.phase), round(down.runLen - ((ESCALATOR_SPEED * 2) % down.runLen)), 'a down escalator rolls the other way')

  // The train's two banks open independently, which is what keeps a tunnel-side bank
  // shut against the wall while the platform-side one opens.
  const train = buildTrain(mats, { x: 0, y: 0, z: 0, cars: 2, stock: 'B', doorsOpen: false, colour: '#1f5fd0', dirSign: 1, yaw: 0 })
  const leaves = train.userData.doors
  const moved = () => leaves.filter((d) => Math.abs(d.position.x - d.userData.closedX) > 1e-9).length
  setDoors(train, 0)
  assert.equal(moved(), 0, 'shut: every leaf is at its closed position')
  setDoors(train, 1)
  assert.equal(moved(), leaves.length, 'open: every leaf slid')
  setDoors(train, 0)
  setDoorsSides(train, 1, 0)
  const plus = leaves.filter((d) => (d.userData.side ?? 1) === 1)
  const minus = leaves.filter((d) => (d.userData.side ?? 1) === -1)
  assert.ok(plus.length > 0 && minus.length > 0, 'a consist has two banks')
  assert.ok(plus.every((d) => Math.abs(d.position.x - d.userData.closedX) > 1e-9), 'the bank with a platform to meet opens')
  assert.ok(minus.every((d) => Math.abs(d.position.x - d.userData.closedX) < 1e-9), 'and the wall side stays shut')
})

test('the track ghost carries the direction arrows a placed track does not', () => {
  // The player commits a rail on the strength of which way it runs, and the ghost is
  // the only place that is drawn: one arrow per ~18 m of run, capped at eight, flipped
  // for a 下行 piece.
  const glow = (group) => {
    let n = 0
    let flipped = 0
    group.traverse((o) => {
      if (!o.isMesh || o.material !== mats.glow) return
      n++
      for (let p = o.parent; p; p = p.parent) {
        if (Math.abs(Math.abs(p.rotation.z) - Math.PI) < 1e-9) {
          flipped++
          break
        }
      }
    })
    return { n, flipped }
  }
  const placed = build(track({}))
  assert.equal(glow(placed.group).n, 0, 'a placed track is a bed and rails, with no arrow left on it')
  assert.equal(glow(build(track({}), true).group).n, 1, 'an 8 m ghost carries one arrow')
  assert.equal(glow(build({ ...track({}), w: 40 }, true).group).n, 2, 'a 40 m one carries one per ~18 m')
  assert.equal(glow(build({ ...track({}), w: 400 }, true).group).n, 8, 'and never more than eight, however long the run')
  const down = glow(build(track({ dir: 'down' }), true).group)
  assert.equal(down.n, 1, 'a 下行 ghost draws its arrow too')
  assert.equal(down.flipped, 1, 'turned end for end, so the arrow points the other way')
})

test('a teardown frees every geometry a group owns — the instance buffers included — and keeps the shared kit', () => {
  // This is the leak the scene pays for on **every** rebuild, and it is invisible from
  // the outside: a batch whose instance buffers are never freed keeps its GL memory for
  // the session, and a *shared* quad freed here leaves the next rebuild drawing a
  // disposed geometry. Three pieces cover the cases between them — the 货架 and the
  // 扶梯 are instanced batches, the 广告牌 and 电视 carry a shared lit quad.
  const killed = new Set()
  for (const value of Object.values(mats)) {
    for (const m of Array.isArray(value) ? value : [value]) m.addEventListener('dispose', () => killed.add(m))
  }
  let instanced = 0
  let shared = 0
  for (const label of ['货架', '扶梯', '广告牌 横版', '电视']) {
    const group = build(PIECES.find((p) => p[0] === label)[1]).group
    const meshes = []
    group.traverse((o) => {
      if (o.isMesh) meshes.push(o)
    })
    const disposedGeometries = new Set()
    const disposedMeshes = new Set()
    for (const o of meshes) {
      o.geometry.addEventListener('dispose', () => disposedGeometries.add(o.geometry))
      o.addEventListener('dispose', () => disposedMeshes.add(o))
      if (o.isInstancedMesh) instanced++
      if (o.userData.sharedGeometry) shared++
    }
    disposeObject(group)
    for (const o of meshes) {
      if (o.userData.sharedGeometry) {
        assert.equal(disposedGeometries.has(o.geometry), false, `${label}: a shared quad keeps the geometry its owner still draws`)
      } else {
        assert.equal(disposedGeometries.has(o.geometry), true, `${label}: an owned geometry is freed`)
      }
      if (o.isInstancedMesh) {
        assert.equal(disposedMeshes.has(o), true, `${label}: an InstancedMesh is disposed itself, or its instance buffers leak`)
      }
    }
  }
  assert.ok(instanced > 0, 'the pieces under test draw instanced batches')
  assert.ok(shared > 0, 'and at least one shared lit quad')
  // The materials are the shared kit: a group never disposes them, because the next
  // rebuild (and every other piece in the station) still draws with them.
  assert.deepEqual([...killed], [], 'a group teardown never frees the shared material kit')
})

test('full-height platform doors seal the opening and carry their decals while sliding', () => {
  for (const side of ['left', 'right']) for (const stock of ['A', 'B', 'C', 'L']) {
    const mod = { id: 'psd-seals', type: 'platform-edge', x: 0, y: 0, z: 0, w: 24, cfg: { line: LINE.id, dir: 'up', side, psd: 'full' } }
    ctx.data = { ...data, lines: [{ ...LINE, stock }], modules: [mod] }
    const group = buildModule(mod, ctx)
    const leaves = group.userData.doors
    const glazing = leaves.filter((o) => o.name === 'psd-door-glass')
    const stiles = leaves.filter((o) => o.name === 'psd-door-meeting-frame')
    assert.ok(glazing.length >= 2)
    for (let i = 0; i < glazing.length; i += 2) {
      const left = glazing[i], right = glazing[i + 1]
      const leftStile = stiles[i], rightStile = stiles[i + 1]
      const leftW = left.geometry.parameters.width, rightW = right.geometry.parameters.width
      const seam = leftStile.position.x + leftStile.geometry.parameters.width / 2
      assert.ok(Math.abs(seam - (rightStile.position.x - rightStile.geometry.parameters.width / 2)) < 1e-6, 'closed meeting stiles meet without a centre opening')
      assert.ok(Math.abs(right.position.x + rightW / 2 + 0.06 - (left.position.x - leftW / 2 - 0.06) - (STOCK[stock].doorWidth * 1.5 * 0.98 + 0.4)) < 1e-6, 'scaled screen leaves overlap both fixed pockets by 20 cm')
      const bottom = left.position.z - left.geometry.parameters.height / 2
      assert.ok(Math.abs(bottom - 1.06) < 1e-6, 'glazing meets the 6 cm bottom rail without coplanar overlap')
      assert.ok(Math.abs(left.position.z + left.geometry.parameters.height / 2 - 3.29) < 1e-6, 'glazing meets the 6 cm top rail without coplanar overlap')
    }
    const decals = leaves.filter((o) => o.geometry.type === 'PlaneGeometry' && o.name !== 'psd-door-glass')
    assert.equal(decals.length, glazing.length * 3, 'each leaf carries a band, warning and opening arrow')
    const closed = leaves.map((o) => o.position.x)
    setDoors(group, 1)
    leaves.forEach((o, i) => assert.ok(Math.abs(o.position.x - closed[i] - o.userData.openSign * STOCK[stock].doorWidth * 1.5 * trainScaleForStorey() / 2) < 1e-6, 'frames and vinyl clear the scaled opening with the glazing'))
    setDoors(group, 0)
    leaves.forEach((o, i) => assert.equal(o.position.x, closed[i], 'closing restores the seal'))
    disposeObject(group)
  }
})

test('the pieces whose numbers come from the sim use the sim’s numbers', () => {
  // These are the values two modules have to agree on. A renderer that keeps its own
  // copy of one is a piece that stops matching the station the crowd walks.
  assert.equal(round(HALF_WALL_T), 0.5, 'a room panel is the half-block wall the 切角 tile lays')
  assert.ok(PSD_FULL_HEIGHT > PSD_HALF_HEIGHT, 'the two screen heights the graph reserves')
  assert.ok(STAIR_RUN > 0 && STAIR_RISE > 0, 'a flight runs and climbs, and the model draws both')
})


test('Tanwei B and snapped exits open under the actual 1/2/3 m stair band in every rotation', async () => {
  const { snapExitToRamp, exitRunOpenings, exitSpan } = await import('../src/sim/exits.ts')
  const { stairFlightSlides } = await import('../src/sim/stairs.ts')
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/tanwei-exit-b.json', import.meta.url), 'utf8'))
  const cases = [fixture]
  for (let rot = 0; rot < 4; rot++) for (const width of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE, STAIR_WIDTH_TRIPLE]) {
    const stair = createModule('stair-straight', -1, 40, -4, `band-${rot}-${width}`, rot, width)
    const exit = snapExitToRamp({ ...fixture.exit, cfg: { ...fixture.exit.cfg, bays: 3 } }, stair)
    cases.push({ stair, exit })
  }
  const previous = ctx.data
  try {
    for (const { stair, exit } of cases) {
      ctx.data = { ...data, modules: [exit, stair] }
      const portal = buildModule(exit, ctx), stairs = buildModule(stair, ctx)
      portal.updateMatrixWorld(true); stairs.updateMatrixWorld(true)
      const upper = stair.from.z > stair.to.z ? stair.from : stair.to
      const lower = stair.from.z < stair.to.z ? stair.from : stair.to
      const slide = stairFlightSlides(stair)[0]
      const centre = new THREE.Vector3(upper.x + 0.5 + slide.dx, upper.y + 0.5 + slide.dy, upper.z + 1)
      const uphill = new THREE.Vector3(upper.x - lower.x, upper.y - lower.y, 0).normalize()
      const right = new THREE.Vector3(uphill.y, -uphill.x, 0)
      const half = exitRunOpenings([stair], exit)[0].half
      const stairCentre = box(stairs).getCenter(new THREE.Vector3())
      assert.ok(Math.abs(stairCentre.dot(right) - centre.dot(right)) < 1e-6, 'probes follow the real rendered stair centerline')
      const pads = []
      portal.traverse((o) => { if (o.name === 'exit-concrete-base') pads.push(o) })
      const floorAt = (across) => {
        const point = centre.clone().addScaledVector(uphill, -1).addScaledVector(right, across)
        point.z = exit.z + 3
        return new THREE.Raycaster(point, new THREE.Vector3(0, 0, -1)).intersectObjects(pads, false).length > 0
      }
      for (const across of [-half + 0.05, 0, half - 0.05]) {
        assert.equal(floorAt(across), false, `${stair.id}: concrete must not cover either edge or the centre of the flight`)
      }
      // Only the flight itself is open; the rest of the house is concrete, with
      // the rim beside the frame and the floor right beside the flight filled.
      const { centre: houseCentre, half: houseHalf } = exitSpan(exit)
      const offset = houseCentre - exitRunOpenings([stair], exit)[0].column
      for (const across of [offset - houseHalf + 0.08, offset + houseHalf - 0.08]) {
        assert.equal(floorAt(across), true, `${stair.id}: a concrete rim remains beside the frame`)
      }
      for (const across of [-half - 0.1, half + 0.1]) {
        if (Math.abs(across - offset) < houseHalf - 0.05) assert.equal(floorAt(across), true, `${stair.id}: concrete fills beside the flight`)
      }
      disposeObject(portal); disposeObject(stairs)
    }
  } finally { ctx.data = previous }
})

test('a wide shared exit opening has no concrete or rails between spaced runs', () => {
  for (const covered of [true, false]) {
    const exit = { id: 'shared-exit', type: 'exit', x: 0, y: 0, z: 0, rot: 0, cfg: { bays: 5, width: 7, covered } }
    const stair = createModule('stair-straight', 0, -8, -5, 'left', 0)
    const escalator = createModule('escalator', 4, -8, -5, 'right', 0)
    ctx.data = { ...data, modules: [exit, stair, escalator], cityStyle: 'guangzhou' }
    const portal = buildModule(exit, ctx)
    portal.updateMatrixWorld(true)
    portal.traverse((part) => {
      if (!part.isMesh) return
      const b = box(part)
      if (b.max.z <= 1 || b.min.z >= 2.25) return
      assert.ok(b.max.x < 2.49 || b.min.x > 2.51 || b.max.y <= -4 || b.min.y >= 0,
        `${part.name || 'exit mesh'} crosses the shared opening`)
    })
    disposeObject(portal)
  }
})

test('a wide head-house opens only under its run and fills the sides with concrete', async () => {
  const { exitRunSnap, exitFloorBounds, exitRunOpenings } = await import('../src/sim/exits.ts')
  const exit = { id: 'wide-mouth', type: 'exit', x: 0, y: 0, z: 0, rot: 0, cfg: { bays: 6, width: 8, covered: true } }
  const snap = exitRunSnap([exit], 4, 0, 0)
  assert.ok(snap, 'the wide house snaps a run')
  const run = createModule('escalator', snap.base.x, snap.base.y, snap.base.z, 'wide-run', snap.rot, 2)
  ctx.data = { ...data, modules: [exit, run] }
  const portal = buildModule(exit, ctx)
  portal.updateMatrixWorld(true)
  const pads = []
  portal.traverse((o) => { if (o.name === 'exit-concrete-base') pads.push(o) })
  const at = (x, y) => new THREE.Raycaster(new THREE.Vector3(x, y, exit.z + 3), new THREE.Vector3(0, 0, -1)).intersectObjects(pads, false).length > 0
  const b = exitFloorBounds(exit)
  const y = b.y0 + 1.5
  const [open] = exitRunOpenings([run], exit)
  assert.equal(at(open.column, y), false, 'the run column stays open')
  for (const x of [b.x0 + 0.5, b.x1 - 0.5, open.column - 2, open.column + 2]) {
    if (x > b.x0 && x < b.x1) assert.equal(at(x, y), true, `${round(x)}: the floor beside the run is concrete`)
  }
  disposeObject(portal)
})

test('a wide head-house plate covers every street block removed under it', async () => {
  const { exitRunSnap, exitFloorBounds } = await import('../src/sim/exits.ts')
  for (const width of [6, 7, 8]) for (let rot = 0; rot < 4; rot++) {
    const exit = { id: `plate-${width}-${rot}`, type: 'exit', x: 0, y: 0, z: 0, rot, cfg: { bays: width - 2, width, covered: true } }
    const plan = exitFloorBounds(exit)
    const snap = exitRunSnap([exit], Math.floor((plan.x0 + plan.x1) / 2), Math.floor((plan.y0 + plan.y1) / 2), 0)
    assert.ok(snap, `${width} m rotation ${rot}: a run lands under the house`)
    const run = createModule('escalator', snap.base.x, snap.base.y, snap.base.z, 'plate-run', snap.rot, 2)
    ctx.data = { ...data, modules: [exit, run] }
    const portal = buildModule(exit, ctx)
    portal.updateMatrixWorld(true)
    const pads = []
    portal.traverse((o) => { if (o.name === 'exit-concrete-base') pads.push(o) })
    const covered = new THREE.Box3()
    for (const p of pads) covered.union(box(p))
    const b = exitFloorBounds(exit)
    const tag = `${width} m rotation ${rot}`
    // `generatedGround` drops whole cells under the house; the plate must reach
    // the same edges or the street shows through as a strip at the mouth.
    assert.ok(covered.min.x <= b.x0 + 1e-6, `${tag}: plate reaches the low-x cell edge`)
    assert.ok(covered.max.x >= b.x1 - 1e-6, `${tag}: plate reaches the high-x cell edge`)
    assert.ok(covered.min.y <= b.y0 + 1e-6, `${tag}: plate reaches the mouth cell edge`)
    assert.ok(covered.max.y >= b.y1 - 1e-6, `${tag}: plate reaches the street cell edge`)
    disposeObject(portal)
  }
})

test('raised concrete exits meet connected runs without covering escalator terminal tracks', async () => {
  const { exitRunSnap } = await import('../src/sim/exits.ts')
  const { escalatorRun } = await import('../src/sim/escalators.ts')
  const { EXIT_BASE_HEIGHT, exitLandingHeight } = await import('../src/render/models/pieces/ExitLanding.ts')
  for (let rot = 0; rot < 4; rot++) for (const covered of [true, false]) {
    const exit = { id: 'raised-exit', type: 'exit', x: 0, y: 0, z: 0, rot, cfg: { bays: 3, covered } }
    const snap = exitRunSnap([exit], 0, 0, 0)
    for (const width of [1, 2, 3]) for (const dir of ['up', 'down']) {
      const run = createModule('escalator', snap.base.x, snap.base.y, snap.base.z, 'run', snap.rot, width, dir)
      ctx.data = { ...data, modules: [exit, run] }
      const original = JSON.stringify(run)
      const portal = buildModule(exit, ctx)
      const escalator = buildModule(run, ctx)
      portal.updateMatrixWorld(true)
      const floor = exit.z + 1
      const pads = []
      portal.traverse((o) => { if (o.name === 'exit-concrete-base') pads.push(o) })
      assert.ok(pads.length >= 4)
      assert.equal(pads[0].material, ctx.finish('floor.concrete'))
      assert.equal(round(box(pads[0]).max.z), floor + EXIT_BASE_HEIGHT)
      assert.equal(round(box(pads[1]).max.z), floor + .15)
      assert.equal(round(box(pads[2]).max.z), floor + .30)
      assert.equal(round(box(pads[1]).min.z), floor)
      assert.ok(pads[0].geometry.getAttribute('color'), 'concrete supports finish vertex colours')
      assert.ok(pads[0].geometry.getAttribute('uv'), 'concrete uses metre-scaled texture UVs')
      const centred = escalatorRun(run)
      const top = centred.from.z > centred.to.z ? centred.from : centred.to
      assert.equal(exitLandingHeight([exit], top), EXIT_BASE_HEIGHT)
      assert.equal(exitLandingHeight([{ ...exit, cfg: { style: 'doorway' } }], top), 0)
      escalator.updateMatrixWorld(true)
      const roll = escalator.userData.escalator
      const terminal = roll.parts[0].localToWorld(roll.climb.clone().multiplyScalar(roll.inclineLen))
      assert.equal(round(terminal.z), floor + EXIT_BASE_HEIGHT, 'moving track reaches the raised landing')
      const decks = []
      escalator.traverse((o) => { if (o.name === 'landing-deck') decks.push(o) })
      assert.equal(round(Math.max(...decks.map((o) => box(o).max.z))), round(floor + EXIT_BASE_HEIGHT + ESCALATOR_SURFACE_CLEARANCE))
      for (const pad of pads) {
        const b = box(pad)
        // Probe the track at the centre and just before the upper comb.
        for (const distance of [0, 0.15]) {
          const point = roll.parts[0].localToWorld(roll.climb.clone().multiplyScalar(roll.inclineLen).add(new THREE.Vector3(roll.climb.x, roll.climb.y, 0).normalize().multiplyScalar(distance)))
          assert.equal(b.containsPoint(point), false, 'concrete leaves upper moving treads clear')
        }
      }
      assert.equal(JSON.stringify(run), original, 'render offsets preserve graph and module endpoints')
      disposeObject(portal); disposeObject(escalator)
    }
    const stair = createModule('stair-straight', snap.base.x, snap.base.y, snap.base.z, 'stair', snap.rot)
    ctx.data = { ...data, modules: [stair] }
    const plain = buildModule(stair, ctx)
    ctx.data = { ...data, modules: [exit, stair] }
    const raised = buildModule(stair, ctx)
    assert.equal(round(box(raised).max.z - box(plain).max.z), EXIT_BASE_HEIGHT, 'stair and its top rail meet the raised pad')
    assert.equal(raised.children[0].position.z, plain.children[0].position.z, 'lower stair landing stays on its floor')
    disposeObject(plain); disposeObject(raised)
  }
})


test('PSD sections keep track-side leaves, cadence pillars and gapless closed glazing', () => {
  for (const height of ['full', 'half']) for (const side of ['left', 'right']) for (const rot of [0, 1, 2, 3]) {
    const { group } = build({ ...edge(height, side), w: 30, rot })
    const toward = side === 'right' ? 1 : -1
    const fixed = group.getObjectByName('psd-fixed-glass')
    const panes = group.userData.doors.filter(o => o.name === 'psd-door-glass')
    const stiles = group.userData.doors.filter(o => o.name === 'psd-door-meeting-frame')
    const pillars = group.children.filter(o => o.name === 'psd-section-pillar')
    assert.equal(pillars.length, panes.length / 2 + 1)
    for (let i = 0; i < panes.length; i += 2) {
      const a = panes[i], b = panes[i + 1]
      const sa = stiles[i], sb = stiles[i + 1]
      assert.ok((a.position.y - fixed.position.y) * toward > 0)
      assert.ok(Math.abs(sa.position.x + sa.geometry.parameters.width / 2 - (sb.position.x - sb.geometry.parameters.width / 2)) < 1e-6)
      if (i > 0) assert.ok(Math.abs(pillars[i / 2].position.x - (panes[i - 2].position.x + panes[i - 1].position.x + a.position.x + b.position.x) / 4) < 1e-6)
    }
    const yellow = group.getObjectByName('platform-yellow-line')
    assert.ok((fixed.position.y - yellow.position.y) * toward > 0)
    assert.equal(yellow.userData.wall, undefined)
    disposeObject(group)
  }
  for (const rot of [0, 1, 2, 3]) {
    const { group } = build({ ...edge('none'), rot })
    assert.equal(group.children.length, 1)
    assert.equal(group.children[0].name, 'platform-yellow-line')
    assert.equal(group.userData.doors, undefined)
    disposeObject(group)
  }
})


test('PSD thresholds are flush, meeting stiles are black and fixed pillars meet the sliding glass without side gaps', () => {
 for (const height of ['half','full']) for (const side of ['left','right']) for (const rot of [0,1,2,3]) {
  const {group}=build({...edge(height,side),rot})
  assert.ok(Math.abs(box(group.getObjectByName('psd-threshold')).max.z-1)<1e-6)
  const threshold=group.getObjectByName('psd-threshold')
  const thresholdBox=box(threshold)
  const foundation=group.getObjectByName('psd-concrete-foundation'), foundationBox=box(foundation)
  assert.ok(Math.abs(foundationBox.max.z-thresholdBox.min.z)<1e-6,'concrete touches the sill underside')
  assert.ok(Math.abs(foundationBox.min.z)<1e-6,'concrete fills only the 1 m block the PSD sits on')
  for(const axis of ['x','y'])assert.ok(Math.abs(foundationBox.min[axis]-thresholdBox.min[axis])<1e-6&&Math.abs(foundationBox.max[axis]-thresholdBox.max[axis])<1e-6,'foundation supports the complete sill footprint')
  for(const t of [0,.5,1]) {
   setDoors(group,t)
   for(const leaf of group.userData.doors) {
    const bounds=box(leaf)
    const axis=rot%2===0?'y':'x'
    assert.ok(bounds.min[axis] >= thresholdBox.min[axis]-1e-6 && bounds.max[axis] <= thresholdBox.max[axis]+1e-6,'sill reaches under the full depth of the sliding doors')
   }
  }
  setDoors(group,0)
  const panes=group.userData.doors.filter(p=>p.name==='psd-door-glass')
  const stiles=group.userData.doors.filter(p=>p.name==='psd-door-meeting-frame')
  assert.equal(stiles.length,panes.length)
  for(const stile of stiles)assert.equal(stile.material,mats.black)
  const toward=side==='right'?1:-1
  for(const jamb of group.children.filter(p=>p.name==='psd-fixed-post' || p.name==='psd-section-pillar')) {
   const end=jamb.position.y+toward*jamb.geometry.parameters.height/2
   const stileFront=stiles[0].position.y-toward*stiles[0].geometry.parameters.height/2
   assert.ok(Math.abs((stileFront-end)*toward-0.002)<1e-6,'sliding leaf frame keeps 2 mm running clearance behind fixed pillars to prevent Z-fighting')
   assert.ok((panes[0].position.y-end)*toward>0.015,'recessed moving glass clears fixed pillars cleanly without coplanar overlap')
  }
  const stileOffsets=stiles.map((stile,i)=>stile.position.x-panes[i].position.x)
  for(const t of [0,.5,1]) {
   setDoors(group,t)
   stiles.forEach((stile,i)=>assert.ok(Math.abs(stile.position.x-panes[i].position.x-stileOffsets[i])<1e-8,'meeting frames remain attached to their glass through the slide'))
  }
  if(height==='half')for(const sticker of group.children.filter(p=>p.name==='psd-fixed-sticker'))assert.ok((panes[0].position.y-sticker.position.y)*toward>0.10,'stickers stay outside the pillar face without coplanar flicker')
  if(height==='half')for(const part of group.children.filter(p=>['psd-fixed-rail','psd-fixed-cap','half-door-rail','half-door-cap','psd-fixed-post','psd-section-pillar'].includes(p.name)))assert.equal(part.material,mats.black)
  if(rot===0){
   const frames=group.userData.doors.filter(p=>p.geometry instanceof THREE.BoxGeometry && p.name==='' && Math.abs(p.geometry.parameters.width-0.06)<1e-6 && Math.abs(p.geometry.parameters.depth-stiles[0].geometry.parameters.depth)<1e-6)
   const horizRails=group.userData.doors.filter(p=>p.geometry instanceof THREE.BoxGeometry && (p.name==='half-door-bottom-rail' || (height==='full' && p.name==='' && Math.abs(p.geometry.parameters.depth-0.06)<1e-6)))
   assert.equal(frames.length,panes.length,'each moving leaf has one outer vertical stile')
   assert.equal(horizRails.length,panes.length*(height==='full'?2:1),'each moving leaf has trimmed horizontal rails')
   for(const pane of panes){
    const pb=box(pane)
    for(const framePart of [...stiles,...frames,...horizRails]){
     const fb=box(framePart)
     const ox=Math.min(pb.max.x,fb.max.x)-Math.max(pb.min.x,fb.min.x)
     const oz=Math.min(pb.max.z,fb.max.z)-Math.max(pb.min.z,fb.min.z)
     assert.ok(!(ox>1e-5 && oz>1e-5),'moving leaf glazing must stay strictly inside leaf stiles and rails')
    }
   }
   for(const rail of horizRails){
    const rb=box(rail)
    for(const stile of [...stiles,...frames]){
     const sb=box(stile)
     const ox=Math.min(rb.max.x,sb.max.x)-Math.max(rb.min.x,sb.min.x)
     const oy=Math.min(rb.max.y,sb.max.y)-Math.max(rb.min.y,sb.min.y)
     const oz=Math.min(rb.max.z,sb.max.z)-Math.max(rb.min.z,sb.min.z)
     assert.ok(!(ox>1e-5 && oy>1e-5 && oz>1e-5),'moving leaf horizontal rails must stay strictly between meeting and outer vertical stiles')
    }
   }
  }
  const strips=group.children.filter(p=>p.name==='psd-warning-strip')
  assert.equal(strips.length,panes.length/2,'red warning strips span only the clear train doorways')
  for(const strip of strips){
   const sb=box(strip)
   for(const fixed of group.children.filter(p=>p.name==='psd-fixed-glass'||p.name==='psd-fixed-post'||p.name==='psd-section-pillar')){
    const fb=box(fixed)
    assert.ok(!['x','y','z'].every(axis=>Math.min(sb.max[axis],fb.max[axis])-Math.max(sb.min[axis],fb.min[axis])>1e-6),'red warning strip must clear fixed glass, jambs and pillars')
   }
  }
  disposeObject(group)
 }
 for(const rot of [0,1,2,3]) {
  const {group}=build({...track({}),rot})
  const scale = trainScaleForStorey()
  const bedTop = (0.45 - TRACK_BED_DROP) * scale + trainOriginForScale(scale) - (1 - 0.62) * scale
  assert.ok(Math.abs(box(group.getObjectByName('track-bed')).max.z - bedTop)<1e-6,'bed is recessed beneath the platform to accommodate the full underfloor height')
  disposeObject(group)
 }
})


test('single cantilever masts share third-rail side selection across PSD banks, directions and rotations',()=>{
 for(const dir of ['up','down'])for(const rot of [0,1,2,3])for(const d of [3,4])for(const bridge of [false,true]) {
  for(const banks of [[],['left'],['right'],['left','right'],['none-left','right']]) {
   const rail={...track({power:'catenary',catenaryStyle:'gantry',dir,bridge}),rot,d,w:17}
   const edges=banks.map((bank,i)=>({id:`screen-${i}`,type:'platform-edge',x:4,y:4,z:0,w:17,rot,cfg:{line:'5',from:rail.id,dir,side:bank==='none-left'?'left':bank,psd:bank==='none-left'?'none':'half'}}))
   const present=banks.filter(b=>b!=='none-left')
   const expected=bridge||present.length!==1?(dir==='up'?-1:1):(present[0]==='left'?-1:1)
   const group=buildModule(rail,{...ctx,data:{...data,modules:[rail,...edges]}})
   group.updateMatrixWorld(true)
   const posts=group.children.filter(o=>o.name===(bridge?'bridge-gantry-post':'station-gantry-post'))
   assert.equal(posts.length,3,'one mast per eight-metre support interval')
   for(const post of posts){const world=post.getWorldPosition(new THREE.Vector3());const local=group.worldToLocal(world);assert.ok(Math.abs(local.y-(d-1)/2-expected*(d/2+.16))<1e-6,'mast follows the actual PSD-free side or travel right fallback')}
   assert.equal(group.children.filter(o=>o.name==='catenary-cantilever-arm').length,posts.length)
   disposeObject(group)
  }
 }
})


test('wide D stock clears bridge railings and platform cantilever masts even on legacy narrow beds',()=>{
 for(const d of [3,4])for(const bridge of [false,true])for(let rot=0;rot<4;rot++){
  const mod=track({bridge,power:'catenary',catenaryStyle:'gantry',bridgeRailing:'railing'});mod.d=d;mod.rot=rot
  const edge={id:'wide-platform',type:'platform-edge',x:0,y:d,z:mod.z,w:mod.w,rot,cfg:{from:mod.id,line:LINE.id,side:'left',psd:'half',dir:'up'}}
  const modules=bridge?[mod]:[mod,edge]
  const group=buildModule(mod,{...ctx,data:{...data,lines:[{...LINE,stock:'D'}],modules}})
  try{
   group.rotation.z=0;group.position.set(0,0,0);group.updateMatrixWorld(true)
   const centre=trackTrainCentreV(mod,STOCK.D.width,bridge?[]:[edge])-.5
   const fixtures=[];group.traverse(p=>{if(['bridge-railing-post','bridge-railing-top','bridge-gantry-post','station-gantry-post'].includes(p.name))fixtures.push(p)})
   assert.ok(fixtures.length)
   for(const part of fixtures){
    const box=new THREE.Box3().setFromObject(part)
    assert.ok(box.max.y<centre-STOCK.D.width/2-.02||box.min.y>centre+STOCK.D.width/2+.02,`${part.name} remains outside the wide car body`)
   }
  }finally{disposeObject(group)}
 }
})


test('urinal retains its recessed bowl in High and Low and stays inside its placement bounds', async () => {
  const { moduleEnvelope } = await import('../src/sim/placement.ts')
  for (const rot of [0, 1, 2, 3]) {
    const mod = palette('urinal', rot)
    const { group } = build(mod)
    const bounds = box(group), envelope = moduleEnvelope(mod)
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(bounds.min[axis] >= envelope[axis + '0'] - .001, `${rot}: ${axis} minimum fits`)
      assert.ok(bounds.max[axis] <= envelope[axis + '1'] + .001, `${rot}: ${axis} maximum fits`)
    }
    if (rot === 0) {
      const lowGroup = buildModule(mod, { ...ctx, detail: 'low' })
      try {
        const highShell = group.getObjectByName('urinal-ceramic-shell')
        const lowShell = lowGroup.getObjectByName('urinal-ceramic-shell')
        assert.equal(highShell.userData.lowDetailGeometry, undefined)
        assert.ok(lowShell && lowShell.geometry.index.count < highShell.geometry.index.count / 2)
        for (const [root, shell] of [[group, highShell], [lowGroup, lowShell]]) {
          root.updateMatrixWorld(true)
          const hitAt = (x) => new THREE.Raycaster(
            new THREE.Vector3(mod.x + .5 + x, mod.y + 2, mod.z + 1.9),
            new THREE.Vector3(0, -1, 0),
          ).intersectObject(shell)[0]
          const centre = hitAt(0), side = hitAt(.22)
          assert.ok(centre && side, 'ceramic back and side wall both exist')
          assert.ok(side.point.y - centre.point.y > .08, 'opening reaches behind the side wall into a real cavity')
        }
      } finally { disposeObject(lowGroup) }
    }
    disposeObject(group)
  }
})


test('standalone toilet keeps the fixture without cubicle walls or door', () => {
  const toilet = createModule('cubicle-toilet', 0, 0, 0, 'toilet')
  assert.equal(toilet.cfg.variant, 'toilet')
  const group = buildModule(toilet, ctx)
  const names = []
  group.traverse(part => names.push(part.name))
  assert.ok(!names.some(name => name.startsWith('cubicle-') || name === 'passenger-swing-door'))
  assert.equal(group.userData.swingDoors, undefined)
  const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3())
  assert.ok(size.z > 0.7 && size.z < 0.8, `human-scale standalone toilet height (${size.z.toFixed(3)} m)`)
  assert.ok(size.x > 0.3 && size.x < 0.4, `human-scale standalone toilet width (${size.x.toFixed(3)} m)`)
  assert.ok(size.y > 0.55 && size.y < 0.65, `human-scale standalone toilet depth (${size.y.toFixed(3)} m)`)
  disposeObject(group)
})

for (const bays of [1,2,3]) for (const rot of [0,1,2,3]) test(`Shenzhen covered exit ${bays} bays rotation ${rot}: curved canopy, glass, stone and right-hand Metro sign`, () => {
  const mod = createModule(bays === 2 ? 'exit' : `exit-covered-${bays}`,0,0,0,'sz-exit')
  mod.rot = rot
  const local = { ...ctx, data: { ...data, cityStyle:'shenzhen' } }
  const root=buildModule(mod,local), names=[]
  root.traverse(o=>names.push(o.name))
  assert.equal(root.userData.exitCityStyle,'shenzhen')
  assert.equal(names.filter(n=>n==='shenzhen-curved-canopy').length,1)
  assert.equal(names.filter(n=>n==='shenzhen-canopy-soffit').length,1)
  assert.equal(names.filter(n=>n==='shenzhen-stone-plinth').length,2)
  assert.equal(names.filter(n=>n==='shenzhen-projecting-metro-sign').length,1)
  assert.equal(names.filter(n=>n==='shenzhen-side-glass').length,8)
  const face=root.getObjectByName('shenzhen-front-metro-sign-face')
  const roof=root.getObjectByName('shenzhen-curved-canopy')
  roof.geometry.computeBoundingBox()
  face.geometry.computeBoundingBox()
  assert.ok(face.position.x+face.geometry.boundingBox.max.x < roof.geometry.boundingBox.min.x,'decorative sign extends fully outside the right-hand side')
  assert.equal(face.rotation.z,Math.PI,'sign faces the doorway, not the pavement')
  assert.equal(names.filter(n=>n==='shenzhen-recessed-downlight').length,6)
  assert.ok(!names.includes('exit-canopy-segment'),'no Guangzhou wave remains')
  root.traverse(o=>{if(o.name==='shenzhen-curved-canopy')assert.equal(o.material.color.getHexString(),'343c40')})
  const glass=[],opaque=[]
  root.traverse(o=>{
    if(['shenzhen-side-glass','shenzhen-rear-glass'].includes(o.name))glass.push(o)
    if(['shenzhen-stone-plinth','shenzhen-glazing-mullion','shenzhen-front-jamb','shenzhen-glazing-base-gasket'].includes(o.name))opaque.push(o)
  })
  root.updateMatrixWorld(true)
  const rearGlass = root.getObjectByName('shenzhen-rear-glass')
  assert.ok(rearGlass, 'the rear glass panel is drawn')
  const rearBox = box(rearGlass)
  assert.equal(round(rearBox.min.z), mod.z + 2.2, 'rear glass sits on the 1.20 m knee wall')
  assert.equal(round(box(root.getObjectByName('shenzhen-rear-plinth')).max.z), round(rearBox.min.z))
  for(const pane of glass) for(const frame of opaque) {
    const overlap=new THREE.Box3().setFromObject(pane).intersect(new THREE.Box3().setFromObject(frame)).getSize(new THREE.Vector3())
    assert.ok(overlap.x*overlap.y*overlap.z < 1e-8,`${pane.name} must not overlap ${frame.name}`)
  }
  for(const base of opaque.filter(o=>o.name==='shenzhen-stone-plinth'))for(const post of opaque.filter(o=>o.name.includes('jamb')||o.name.includes('mullion'))) {
    const overlap=new THREE.Box3().setFromObject(base).intersect(new THREE.Box3().setFromObject(post)).getSize(new THREE.Vector3())
    assert.ok(overlap.x*overlap.y*overlap.z < 1e-8,'plinth and post meet without coincident side faces')
  }
  const gz=buildModule(mod,ctx)
  const decor=[]
  root.traverse(o=>{if(['shenzhen-projecting-metro-sign','shenzhen-front-metro-sign-face','shenzhen-metro-sign-bracket'].includes(o.name))decor.push(o)})
  const parents=decor.map(o=>o.parent);decor.forEach(o=>o.removeFromParent())
  const a=box(root),b=box(gz)
  decor.forEach((o,i)=>parents[i].add(o))
  assert.ok(a.min.x>=b.min.x-1e-5 && a.max.x<=b.max.x+1e-5)
  assert.ok(a.min.y>=b.min.y-1e-5 && a.max.y<=b.max.y+1e-5)
  assert.ok(a.max.z<=b.max.z+1e-5,'new shell fits the existing placement envelope')
  disposeObject(root);disposeObject(gz)
})

test('uncovered Shenzhen exits retain the open railing model',()=>{
  const mod=createModule('exit-uncovered-2',0,0,0,'open')
  const root=buildModule(mod,{...ctx,data:{...data,cityStyle:'shenzhen'}})
  const names=[];root.traverse(o=>names.push(o.name))
  assert.ok(!names.some(n=>n.startsWith('shenzhen-')))
  disposeObject(root)
})

test('Shenzhen canopy curves progressively down to the rear plinth', async()=>{
  const { shenzhenRoofHeight: height }=await import('../src/render/models/pieces/ShenzhenExitCanopy.ts')
  assert.equal(height(2.3),3.85)
  assert.ok(Math.abs(height(-5.6)-3.09)<1e-6)
  assert.ok(Math.abs(height(-1.65)-3.66)<1e-6)
  assert.ok(height(-3)-height(-4)>height(1)-height(0),'rear becomes steeper')
})

for(const id of ['guidepost','exit-virtual'])for(const rot of [0,1,2,3])test(`Shenzhen ${id} rotation ${rot}: grey column, green crown and bound names`,()=>{
  const mod=createModule(id,0,0,0,'sz-guide');mod.rot=rot
  const exit=createModule('exit-virtual',2,2,0,'bound-exit');exit.cfg.name='C口'
  if(id==='guidepost')mod.cfg.exitId=exit.id;else mod.cfg.name='C口'
  const local={...ctx,data:{...data,cityStyle:'shenzhen',nameEn:'Guangming Station',modules:[mod,exit]}}
  const root=buildModule(mod,local),names=[];root.traverse(o=>names.push(o.name))
  assert.equal(root.userData.guideCityStyle,'shenzhen')
  assert.equal(root.userData.guideLabels.exit,'C')
  for(const [name,count] of [['shenzhen-guide-grey-column',1],['shenzhen-guide-green-disc',1],['shenzhen-guide-crown-emblem',2],['shenzhen-guide-metro-panel',2],['shenzhen-guide-exit-station',4]])assert.equal(names.filter(n=>n===name).length,count,name)
  assert.ok(!names.includes('guide-yellow-logo-collar'))
  const bounds=box(root),size=bounds.getSize(new THREE.Vector3())
  assert.ok(size.x<=1&&size.y<=1&&size.z<=4.001,'both appearances fit the existing one-cell pylon footprint')
  const {prepareArtwork,repaintArtwork}=artworkTest
  prepareArtwork(root);assert.ok(repaintArtwork(root,{...local.data,name:'新站',modules:[{...mod,cfg:{...mod.cfg,name:'D口'}},{...exit,cfg:{...exit.cfg,name:'D口'}}]}))
  assert.equal(root.userData.guideLabels.station,'新站');assert.equal(root.userData.guideLabels.exit,'D')
  disposeObject(root)
})

for(const bays of [1,2,3])for(const rot of [0,1,2,3])test(`Chengdu covered exit ${bays} bays rotation ${rot}: green edges, slanted portal and retained sign`,async()=>{
  const mod=createModule(bays===2?'exit':`exit-covered-${bays}`,0,0,0,'cd');mod.rot=rot
  const saved=structuredClone(mod),local={...ctx,data:{...data,cityStyle:'chengdu',modules:[mod]}}
  const root=buildModule(mod,local),names=[];root.traverse(o=>names.push(o.name))
  assert.equal(root.userData.exitCityStyle,'chengdu')
  for(const [name,count] of [['chengdu-green-rolled-edge',2],['chengdu-slanted-front-jamb',2],['chengdu-side-glass',10]])assert.equal(names.filter(n=>n===name).length,count)
  assert.ok(names.includes('chengdu-silver-curved-roof'))
  const sign=root.getObjectByName('chengdu-entrance-sign'),map=sign.material.map,version=map.version
  const expectedWidth = Math.round((bays + 2 - .3) * 768)
  assert.equal(map.image.width,expectedWidth);assert.equal(map.image.height,384)
  const lowRoot=buildModule(mod,{...local,detail:'low'})
  try {
    for(const tierRoot of [root,lowRoot]) {
      tierRoot.updateMatrixWorld(true)
      const pieces=[];tierRoot.traverse(o=>{if(o.isMesh)pieces.push(o)})
      const skins=pieces.filter(m=>['chengdu-silver-curved-roof','chengdu-pale-soffit','chengdu-dark-edge-recess'].includes(m.name))
      const edges=pieces.filter(m=>m.name==='chengdu-green-rolled-edge')
      for(const skin of skins)for(const edge of edges) {
        const overlap=box(skin).intersect(box(edge)).getSize(new THREE.Vector3())
        assert.ok(overlap.x*overlap.y*overlap.z<1e-9,'silver roof/soffit must not penetrate green trim, including front caps')
      }
      const jambs=pieces.filter(m=>m.name==='chengdu-slanted-front-jamb')
      const fitted=pieces.filter(m=>['chengdu-stone-plinth','chengdu-green-sill','chengdu-side-glass'].includes(m.name))
      for(const jamb of jambs) {
        const p=jamb.geometry.attributes.position,n=jamb.geometry.attributes.normal
        let back
        for(let i=0;i<n.count;i++)if(n.getY(i)<-.9) {
          const normal=new THREE.Vector3().fromBufferAttribute(n,i).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(jamb.matrixWorld))
          back=new THREE.Plane().setFromNormalAndCoplanarPoint(normal,jamb.localToWorld(new THREE.Vector3().fromBufferAttribute(p,i)));break
        }
        assert.ok(back,'the actual column has an inclined rear face')
        for(const mesh of fitted) {
          const vertices=mesh.geometry.attributes.position
          for(let i=0;i<vertices.count;i++)assert.ok(back.distanceToPoint(mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(vertices,i)))>=.003,'stone, sill and glazing must clear the actual inclined column at High and Low')
        }
        jamb.geometry.computeBoundingBox();assert.equal(jamb.geometry.boundingBox.min.z,0,'the column seats on the entrance floor')
      }
      const bases=pieces.filter(m=>m.name==='chengdu-stone-plinth'),sills=pieces.filter(m=>m.name==='chengdu-green-sill'),panes=pieces.filter(m=>m.name==='chengdu-side-glass'),posts=pieces.filter(m=>m.name==='chengdu-glazing-mullion')
      for(const [left,right] of [[bases,sills],[panes,sills],[panes,posts]])for(const a of left)for(const b of right) {
        const size=box(a).intersect(box(b)).getSize(new THREE.Vector3())
        assert.ok(size.x*size.y*size.z<1e-9,'side base, sill, glass and mullions must not interpenetrate')
      }
      const tierSign=tierRoot.getObjectByName('chengdu-entrance-sign')
      const normal=new THREE.Vector3(0,0,1).transformDirection(tierSign.matrixWorld),w=tierSign.geometry.parameters.width,h=tierSign.geometry.parameters.height
      for(const u of [-.48,0,.48])for(const v of [-.4,0,.4]) {
        const target=tierSign.localToWorld(new THREE.Vector3(u*w,v*h,0)),origin=target.clone().addScaledVector(normal,3)
        const hit=new THREE.Raycaster(origin,normal.clone().negate()).intersectObject(tierRoot)[0]
        assert.equal(hit?.object,tierSign,`the complete plate must clear front columns at ${tierRoot===lowRoot?'Low':'High'}`)
      }
    }
  }finally{disposeObject(lowRoot)}
  artworkTest.prepareArtwork(root)
  assert.ok(artworkTest.repaintArtwork(root,{...local.data,name:'孵化园',nameEn:'Incubation Park Station',lines:[{...LINE,colour:'#123456'}]}))
  assert.equal(sign.material.map,map);assert.equal(map.version,version+1)
  assert.equal(map.image.width,expectedWidth);assert.equal(map.image.height,384,'repaint retains native resolution')
  assert.deepEqual(mod,saved,'preview geometry must not mutate authored placement')
  assert.ok(box(root).getSize(new THREE.Vector3()).z<5)
  disposeObject(root)
})

for(const id of ['guidepost','exit-virtual'])for(const rot of [0,1,2,3])test(`Chengdu ${id} rotation ${rot}: charcoal blade and bound live labels`,()=>{
  const mod=createModule(id,0,0,0,'cd-guide');mod.rot=rot
  const exit=createModule('exit-virtual',2,2,0,'cd-bound');exit.cfg.name='D1口'
  if(id==='guidepost')mod.cfg.exitId=exit.id;else mod.cfg.name='D1口'
  const local={...ctx,data:{...data,cityStyle:'chengdu',modules:[mod,exit]}}
  const root=buildModule(mod,local)
  assert.equal(root.userData.guideCityStyle,'chengdu');assert.equal(root.userData.guideLabels.exit,'D1')
  assert.ok(root.getObjectByName('chengdu-guide-blue-logo-box'))
  assert.ok(root.getObjectByName('chengdu-guide-charcoal-blade'))
  const foot=root.getObjectByName('chengdu-guide-triangular-base')
  const column=root.getObjectByName('chengdu-guide-charcoal-blade'),points=column.geometry.attributes.position
  const top=new Set(),bottom=new Set()
  for(let i=0;i<points.count;i++) {
    const key=`${points.getX(i).toFixed(6)},${points.getY(i).toFixed(6)}`
    if(points.getZ(i)<.001)bottom.add(key)
    if(points.getZ(i)>2.96)top.add(key)
  }
  assert.equal(top.size,3);assert.deepEqual(top,bottom,'black shaft keeps its triangular section')
  const collar=root.getObjectByName('chengdu-guide-blue-logo-box'),crown=root.getObjectByName('chengdu-guide-charcoal-crown')
  const plan=mesh=>{const p=mesh.geometry.attributes.position,seen=new Map();for(let i=0;i<p.count;i++)seen.set(`${p.getX(i).toFixed(6)},${p.getY(i).toFixed(6)}`,[p.getX(i),p.getY(i)]);return [...seen.values()]}
  const black=plan(column),blue=plan(collar),upper=plan(crown)
  assert.equal(blue.length,3);assert.deepEqual(upper,black,'upper black prism has the same section')
  for(const [section,side] of [[black,.30],[blue,.30],[plan(foot),.342]])for(let i=0;i<3;i++) {
    const a=section[i],b=section[(i+1)%3],c=section[(i+2)%3],ab=[b[0]-a[0],b[1]-a[1]],ac=[c[0]-a[0],c[1]-a[1]]
    assert.ok(Math.abs(Math.hypot(...ab)-side)<1e-6,'all three edges have equal length')
    const cosine=(ab[0]*ac[0]+ab[1]*ac[1])/(Math.hypot(...ab)*Math.hypot(...ac))
    assert.ok(Math.abs(cosine-.5)<1e-6,'every Chengdu corner is 60 degrees')
  }
  const cos=Math.cos(Math.PI/6),sin=Math.sin(Math.PI/6)
  for(const [x,y] of black)assert.ok(blue.some(([X,Y])=>Math.abs(X-(x*cos-y*sin))<1e-6&&Math.abs(Y-(x*sin+y*cos))<1e-6),'blue is the same equilateral section rotated 30 degrees about the shared centroid')
  column.geometry.computeBoundingBox();collar.geometry.computeBoundingBox();crown.geometry.computeBoundingBox()
  assert.ok(Math.abs(column.position.z+column.geometry.boundingBox.max.z-collar.position.z)<1e-6,'black stops at the blue section')
  assert.ok(Math.abs(collar.position.z+collar.geometry.boundingBox.max.z-crown.position.z)<1e-6,'upper black starts above the blue section')
  assert.equal(column.position.z,.07)
  artworkTest.prepareArtwork(root)
  artworkTest.repaintArtwork(root,{...local.data,name:'人民公园',modules:[{...mod,cfg:{...mod.cfg,name:'B口'}},{...exit,cfg:{...exit.cfg,name:'B口'}}]})
  assert.equal(root.userData.guideLabels.station,'人民公园');assert.equal(root.userData.guideLabels.exit,'B')
  const size=box(root).getSize(new THREE.Vector3());assert.ok(size.x<=1&&size.y<=1&&size.z<=4.001)
  disposeObject(root)
})

function assertSolidSides(mesh) {
  for(const [x,y] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const origin=mesh.localToWorld(new THREE.Vector3(x,y,0)),centre=mesh.localToWorld(new THREE.Vector3())
    assert.ok(new THREE.Raycaster(origin,centre.sub(origin).normalize()).intersectObject(mesh).length,`${mesh.name} must stay opaque from all four sides at Low`)
  }
}

for(const bays of [1,2,3])for(const rot of [0,1,2,3])test(`Beijing covered exit ${bays} bays rotation ${rot}: cut-out diamonds and three synchronized plates`,()=>{
  const mod=createModule(bays===2?'exit':`exit-covered-${bays}`,0,0,0,'bj');mod.rot=rot
  const saved=structuredClone(mod),local={...ctx,data:{...data,cityStyle:'beijing',modules:[mod]}}
  const root=buildModule(mod,local),lowRoot=buildModule(mod,{...local,detail:'low'}),panes=[],shells=[],signs=[]
  root.traverse(o=>{
    if(o.name==='beijing-diamond-glass')panes.push(o)
    if(o.name==='beijing-diamond-metal-panel')shells.push(o)
    if(['beijing-entrance-sign','beijing-rooftop-front-sign','beijing-rooftop-side-sign'].includes(o.name))signs.push(o)
  })
  assert.equal(root.userData.exitCityStyle,'beijing')
  assert.equal(panes.length,9);assert.equal(shells.length,9);assert.equal(signs.length,3)
  assert.ok(root.getObjectByName('beijing-stainless-canopy'))
  const maps = signs.map(sign => sign.material.map)
  const versions = maps.map(map => map.version)
  assert.equal(new Set(maps).size, 3, 'different plate proportions have their own layouts')
  artworkTest.prepareArtwork(root)
  assert.ok(artworkTest.repaintArtwork(root,{...local.data,name:'双井',nameEn:'SHUANGJING Station',lines:[{...LINE,colour:'#123456'}]}))
  assert.ok(signs.every((sign, i) => sign.material.map === maps[i] && maps[i].version === versions[i] + 1))
  // A view through each diamond must hit glass but no opaque metal, at High and Low.
  root.updateMatrixWorld(true);lowRoot.updateMatrixWorld(true)
  const lowColumns=lowRoot.children.flatMap(o=>o.children).filter(o=>o.name==='beijing-front-column')
  assert.equal(lowColumns.length,2)
  for(const column of lowColumns)assertSolidSides(column)
  for(const tierRoot of [root,lowRoot]) {
    const tPanes=[],tShells=[]
    tierRoot.traverse(o=>{
      if(o.name==='beijing-diamond-glass')tPanes.push(o)
      if(o.name==='beijing-diamond-metal-panel')tShells.push(o)
    })
    assert.equal(tPanes.length,9);assert.equal(tShells.length,9)
    for(let i=0;i<tPanes.length;i++) {
      const pane=tPanes[i],shell=tShells[i]
      pane.geometry.computeBoundingBox();const centre=pane.geometry.boundingBox.getCenter(new THREE.Vector3())
      const origin=pane.localToWorld(centre.clone().add(new THREE.Vector3(1,0,0)))
      const direction=pane.localToWorld(centre.clone()).sub(origin).normalize()
      const ray=new THREE.Raycaster(origin,direction)
      assert.ok(ray.intersectObject(pane).length,'the diamond contains actual glass')
      assert.equal(ray.intersectObject(shell).length,0,'opaque metal is cut away behind the glass')
    }
  }
  const gz=buildModule(mod,ctx),a=box(root),b=box(gz)
  for(const axis of ['x','y']){assert.ok(a.min[axis]>=b.min[axis]-1e-5);assert.ok(a.max[axis]<=b.max[axis]+1e-5)}
  assert.ok(a.max.z-a.min.z<5,'decorative rooftop signs stay below the next storey')
  assert.deepEqual(mod,saved,'decorative rooftop signs do not mutate simulation placement')
  disposeObject(root);disposeObject(lowRoot);disposeObject(gz)
})

for(const id of ['guidepost','exit-virtual'])for(const rot of [0,1,2,3])test(`Beijing ${id} rotation ${rot}: blue station pylon and bound labels`,()=>{
  const mod=createModule(id,0,0,0,'bj-guide');mod.rot=rot
  const exit=createModule('exit-virtual',2,2,0,'bj-bound');exit.cfg.name='C口'
  if(id==='guidepost')mod.cfg.exitId=exit.id;else mod.cfg.name='C口'
  const local={...ctx,data:{...data,cityStyle:'beijing',nameEn:'BEITUCHENG Station',modules:[mod,exit]}}
  const root=buildModule(mod,local),lowRoot=buildModule(mod,{...local,detail:'low'}),names=[];root.traverse(o=>names.push(o.name))
  assert.equal(root.userData.guideCityStyle,'beijing');assert.equal(root.userData.guideLabels.exit,'C')
  for(const [name,count] of [['beijing-guide-blue-column',1],['beijing-guide-square-crown',1],['beijing-guide-station-emblem',4],['beijing-guide-live-labels',4]])assert.equal(names.filter(n=>n===name).length,count,name)
  const size=box(root).getSize(new THREE.Vector3());assert.ok(size.x<=1&&size.y<=1&&size.z<=4.001)
  lowRoot.updateMatrixWorld(true)
  assertSolidSides(lowRoot.getObjectByName('beijing-guide-blue-column'))
  assertSolidSides(lowRoot.getObjectByName('beijing-guide-base'))
  artworkTest.prepareArtwork(root)
  assert.ok(artworkTest.repaintArtwork(root,{...local.data,name:'双井',modules:[{...mod,cfg:{...mod.cfg,name:'D口'}},{...exit,cfg:{...exit.cfg,name:'D口'}}]}))
  assert.equal(root.userData.guideLabels.station,'双井');assert.equal(root.userData.guideLabels.exit,'D')
  disposeObject(root);disposeObject(lowRoot)
})

for(const rot of [0,1,2,3])test(`Shanghai city models rotation ${rot}: covered shell and lantern pole`,()=>{
  for(const id of ['exit-covered-1','exit','exit-covered-3','guidepost','exit-virtual']){
    const mod=createModule(id,0,0,0,'sh');mod.rot=rot
    const root=buildModule(mod,{...ctx,data:{...data,cityStyle:'shanghai',modules:[mod]}})
    const names=[];root.traverse(o=>names.push(o.name))
    if(id==='guidepost'||id==='exit-virtual'){
      assert.equal(root.userData.guideCityStyle,'shanghai')
      assert.equal(names.filter(n=>n==='shanghai-guide-red-emblem').length,4)
      assert.ok(names.includes('shanghai-guide-mast'))
      assert.ok(names.includes('shanghai-guide-tapered-collar'))
    }else{
      assert.equal(root.userData.exitCityStyle,'shanghai')
      const roof = root.getObjectByName('shanghai-vaulted-canopy')
      assert.ok(roof.geometry.parameters.shapes.getPoints().length > 30)
      assert.equal(names.filter(n=>n==='shanghai-red-v-strut').length,4)
      assert.equal(names.filter(n=>n==='shanghai-side-glass').length,8)
      assert.equal(names.filter(n=>n==='shanghai-downlight').length,6)
      const panes=[],piers=[];root.traverse(o=>{if(o.name==='shanghai-side-glass')panes.push(o);if(o.name==='shanghai-logo-pier')piers.push(o)})
      root.updateMatrixWorld(true)
      for(const pane of panes)for(const pier of piers){const overlap=box(pane).intersect(box(pier)).getSize(new THREE.Vector3());assert.ok(overlap.x*overlap.y*overlap.z<1e-8,'logo pier must not overlap glazing')}

      assert.ok(!names.includes('shenzhen-curved-canopy'))
    }
    assert.ok(box(root).getSize(new THREE.Vector3()).z<5)
    disposeObject(root)
  }
})

for(const bays of [1,2,3,4])for(const rot of [0,1,2,3])test(`Wuhan ${bays} bays rotation ${rot}: sealed glass, open entrance and unobstructed navy plate in High/Low`,async()=>{
  const {EXIT_H,EXIT_BACK_Y,exitSpan}=await import('../src/sim/exits.ts')
  const mod=createModule('exit',0,0,0,'wh');mod.cfg.bays=bays;mod.cfg.name='C2口';mod.rot=rot
  const saved=structuredClone(mod),local={...ctx,data:{...data,cityStyle:'wuhan',nameEn:'Zhongyi Road',modules:[mod]}}
  const highRoot=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'})
  const {centre:cx,half}=exitSpan(mod)
  try{
    assert.equal(highRoot.userData.exitCityStyle,'wuhan');assert.deepEqual(mod,saved)
    assert.ok(highRoot.getObjectByName('wuhan-flat-silver-roof'));assert.ok(highRoot.getObjectByName('wuhan-perforated-shutter'))
    assert.equal(highRoot.getObjectByName('wuhan-entrance-guidepost'),undefined,'guide columns are placed separately')
    assert.equal(highRoot.getObjectByName('wuhan-guide-square-shaft'),undefined)
    for(const [low,root] of [[false,highRoot],[true,lowRoot]]){
      root.updateMatrixWorld(true)
      const panes=[];root.traverse(m=>{if(['wuhan-side-glass','wuhan-rear-glass'].includes(m.name))panes.push(m)})
      assert.equal(panes.length,3)
      const header=root.getObjectByName('wuhan-entrance-sign'),house=header.parent
      for(const pane of panes){
        for(const t of [.001,.25,.5,.75,.999])for(const z of [.7501,1,2,EXIT_H-.0801]){
          const side=pane.name==='wuhan-side-glass',x=side?pane.position.x:cx-half+.14+(2*half-.28)*t,y=side?EXIT_BACK_Y+(1.88-EXIT_BACK_Y)*t:EXIT_BACK_Y
          const p=house.localToWorld(new THREE.Vector3(x,y,z)),n=new THREE.Vector3(...(side?[Math.sign(x-cx),0,0]:[0,-1,0])).transformDirection(house.matrixWorld)
          assert.ok(new THREE.Raycaster(p.clone().addScaledVector(n,.2),n.clone().negate()).intersectObject(pane).length,`${low?'Low':'High'} ${pane.name} gap at ${t},${z}`)
        }
      }
      // All plate columns must be visible, including narrow one-bay entrances.
      for(const x of [-.46,-.25,0,.25,.46]){
        const p=header.localToWorld(new THREE.Vector3(x*header.geometry.parameters.width,0,0)),n=new THREE.Vector3(0,0,1).transformDirection(header.matrixWorld)
        assert.equal(new THREE.Raycaster(p.clone().addScaledVector(n,2),n.clone().negate()).intersectObject(root,true)[0]?.object,header)
      }
      const p=house.localToWorld(new THREE.Vector3(cx,3,1.3)),n=new THREE.Vector3(0,-1,0).transformDirection(house.matrixWorld)
      const hit=new THREE.Raycaster(p,n,0,1.5).intersectObject(root,true)[0];assert.equal(hit,undefined,'street doorway stays open')
    }
  }finally{disposeObject(highRoot);disposeObject(lowRoot)}
})

for(const id of ['guidepost','exit-virtual'])for(const rot of [0,1,2,3])test(`Wuhan ${id} rotation ${rot}: closed square shaft/cube with four logo and label faces`,()=>{
  const mod=createModule(id,0,0,0,'wh-guide');mod.rot=rot
  const exit=createModule('exit-virtual',3,3,0,'wh-exit');exit.cfg.name='C2口'
  if(id==='guidepost')mod.cfg.exitId=exit.id;else mod.cfg.name='C2口'
  const local={...ctx,data:{...data,cityStyle:'wuhan',nameEn:'Renhe Road',modules:[mod,exit]}}
  const root=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'}),meshes=[]
  root.traverse(m=>{if(m.isMesh)meshes.push(m)})
  try{
    assert.equal(root.userData.guideCityStyle,'wuhan');assert.equal(root.userData.guideLabels.exit,'C2')
    assert.equal(meshes.filter(m=>m.name==='wuhan-guide-logo-face').length,4);assert.equal(meshes.filter(m=>m.name==='wuhan-guide-live-labels').length,4)
    for(const [low,tierRoot] of [[false,root],[true,lowRoot]]){
      tierRoot.updateMatrixWorld(true)
      for(const name of ['wuhan-guide-square-shaft','wuhan-guide-logo-cube']){
        const m=tierRoot.getObjectByName(name)
        m.geometry.computeBoundingBox()
        const b=m.geometry.boundingBox,c=b.getCenter(new THREE.Vector3())
        for(const axis of ['x','y','z'])for(const s of [-1,1]){
          const p=c.clone();p[axis]=s<0?b.min[axis]:b.max[axis]
          const n=new THREE.Vector3();n[axis]=s;n.transformDirection(m.matrixWorld);m.localToWorld(p)
          assert.ok(new THREE.Raycaster(p.clone().addScaledVector(n,.1),n.clone().negate()).intersectObject(m).length,`${name} missing ${axis}/${s} face at ${low?'Low':'High'}`)
        }
      }
    }
    artworkTest.prepareArtwork(root);artworkTest.repaintArtwork(root,{...local.data,name:'中一路',modules:[{...mod,cfg:{...mod.cfg,name:'B1口'}},{...exit,cfg:{...exit.cfg,name:'B1口'}}]})
    assert.deepEqual(root.userData.guideLabels,{station:'中一路',exit:'B1'})
  }finally{disposeObject(root);disposeObject(lowRoot)}
})

for(const bays of [1,2,3,4])for(const rot of [0,1,2,3])test(`Chongqing ${bays} bays rotation ${rot}: silver entrance and unobstructed fascia without an attached guide`,()=>{
  const mod=createModule('exit',0,0,0,'cq');mod.cfg.bays=bays;mod.rot=rot
  const before=structuredClone(mod),local={...ctx,data:{...data,cityStyle:'chongqing',modules:[mod]}}
  const root=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'})
  try{
    assert.equal(root.userData.exitCityStyle,'chongqing');assert.deepEqual(mod,before)
    assert.ok(root.getObjectByName('chongqing-silver-roof'));assert.equal(root.getObjectByName('chongqing-entrance-guidepost'),undefined)
    assert.equal(root.getObjectByName('chongqing-guide-round-shaft'),undefined,'guide columns are placed separately')
    for(const tierRoot of [root,lowRoot]){
      tierRoot.updateMatrixWorld(true)
      const header=tierRoot.getObjectByName('chongqing-entrance-sign')
      const p=header.localToWorld(new THREE.Vector3()),normal=new THREE.Vector3(0,0,1).transformDirection(header.matrixWorld)
      const hits=new THREE.Raycaster(p.clone().addScaledVector(normal,2),normal.clone().negate()).intersectObject(tierRoot,true)
      assert.equal(hits[0]?.object,header,'the printed fascia is clear of portal columns and roof')
    }
  }finally{disposeObject(root);disposeObject(lowRoot)}
})

for(const id of ['guidepost','exit-virtual'])for(const rot of [0,1,2,3])test(`Chongqing ${id} rotation ${rot}: round shaft, open silver ring and double-sided CRT`,()=>{
  const mod=createModule(id,0,0,0,'cq-guide');mod.rot=rot
  const local={...ctx,data:{...data,cityStyle:'chongqing',modules:[mod]}}
  const root=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'})
  try{
    assert.equal(root.userData.guideCityStyle,'chongqing')
    const marks=[];root.traverse(m=>{if(m.name==='chongqing-guide-crt-mark')marks.push(m)})
    assert.equal(marks.length,2);assert.ok(root.getObjectByName('chongqing-guide-round-shaft'))
    const ring=root.getObjectByName('chongqing-guide-silver-ring'),lowRing=lowRoot.getObjectByName('chongqing-guide-silver-ring')
    assert.equal(ring.geometry.parameters.options.bevelEnabled,false)
    assert.equal(ring.userData.lowDetailGeometry,undefined)
    assert.ok(lowRing && lowRing.geometry.attributes.position.count < ring.geometry.attributes.position.count,'Low keeps the ring opening with fewer vertices')
    root.updateMatrixWorld(true)
    for(const mark of marks){const p=mark.localToWorld(new THREE.Vector3()),n=new THREE.Vector3(0,0,1).transformDirection(mark.matrixWorld)
      assert.equal(new THREE.Raycaster(p.clone().addScaledVector(n,2),n.clone().negate()).intersectObject(root,true)[0]?.object,mark)}
  }finally{disposeObject(root);disposeObject(lowRoot)}
})

test('Chongqing guide box has outward-facing ends, top and bottom in High and Low',()=>{
  const mod=createModule('guidepost',0,0,0,'cq-closed'),local={...ctx,data:{...data,cityStyle:'chongqing',modules:[mod]}}
  const highRoot=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'})
  try{
    for(const [low,root] of [[false,highRoot],[true,lowRoot]]){
      root.updateMatrixWorld(true)
      const guideBox=root.getObjectByName('chongqing-guide-green-box')
      for(const [p,n] of [[[.79,0,3.38],[1,0,0]],[[-.79,0,3.38],[-1,0,0]],[[0,0,3.74],[0,0,1]],[[0,0,3.02],[0,0,-1]]]){
        const point=root.localToWorld(new THREE.Vector3(...p)),normal=new THREE.Vector3(...n).transformDirection(root.matrixWorld)
        const hit=new THREE.Raycaster(point.clone().addScaledVector(normal,.2),normal.clone().negate()).intersectObject(guideBox)[0]
        assert.ok(hit,`${low?'Low':'High'}: missing housing face ${n}`);assert.ok(Math.abs(hit.distance-.2)<1e-5)
      }
    }
  }finally{disposeObject(highRoot);disposeObject(lowRoot)}
})

for(const bays of [1,2,3,4])for(const rot of [0,1,2,3])test(`Chongqing ${bays} bays rotation ${rot}: three glazed sides seal to roof, base and front columns`,async()=>{
  const {chongqingRoofHeight}=await import('../src/render/models/pieces/ChongqingExitCanopy.ts')
  const {EXIT_BACK_Y,EXIT_BACK,EXIT_H,exitSpan}=await import('../src/sim/exits.ts')
  const mod=createModule('exit',0,0,0,'cq-sealed');mod.cfg.bays=bays;mod.rot=rot
  const local={...ctx,data:{...data,cityStyle:'chongqing',modules:[mod]}}
  const highRoot=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'})
  const {centre:cx,half}=exitSpan(mod)
  try{
    for(const [low,root] of [[false,highRoot],[true,lowRoot]]){
      root.updateMatrixWorld(true)
      const panes=[];root.traverse(m=>{if(m.name==='chongqing-side-glass'||m.name==='chongqing-rear-glass')panes.push(m)})
      assert.equal(panes.length,3)
      const house=panes[0].parent
      const hit=(pane,point,normal)=>{
        const p=house.localToWorld(new THREE.Vector3(...point)),n=new THREE.Vector3(...normal).transformDirection(house.matrixWorld)
        assert.ok(new THREE.Raycaster(p.clone().addScaledVector(n,.2),n.clone().negate()).intersectObject(pane).length,`${pane.name} has a gap at ${point}`)
      }
      const height=y=>{if(!low)return chongqingRoofHeight(y);const mid=(EXIT_BACK_Y+EXIT_BACK)/2,a=y<mid?EXIT_BACK_Y:mid,b=y<mid?mid:EXIT_BACK;return chongqingRoofHeight(a)+(chongqingRoofHeight(b)-chongqingRoofHeight(a))*(y-a)/(b-a)}
      for(const pane of panes.filter(m=>m.name==='chongqing-side-glass')){
        pane.geometry.computeBoundingBox()
        const x=pane.geometry.boundingBox?.getCenter(new THREE.Vector3()).x??0,side=Math.sign(x-cx)
        for(let i=0;i<=24;i++){
          const y=EXIT_BACK_Y+.001+(1.35-EXIT_BACK_Y-.002)*i/24
          for(const z of [.7501,1.1,height(y)-.162])hit(pane,[x,y,z],[side,0,0])
        }
        for(const z of [.76,.8,1.5,2.2,2.9])hit(pane,[x,1.36+.70*z/(EXIT_H-.04)-.0001,z],[side,0,0])
      }
      const rear=panes.find(m=>m.name==='chongqing-rear-glass')
      for(const x of [cx-half+.151,cx,cx+half-.151])for(const z of [.7501,1.1,chongqingRoofHeight(EXIT_BACK_Y)-.1601])hit(rear,[x,EXIT_BACK_Y,z],[0,-1,0])
    }
  }finally{disposeObject(highRoot);disposeObject(lowRoot)}
})

for(const bays of [1,2,3,4])for(const rot of [0,1,2,3])test(`Nanjing ${bays} bays rotation ${rot}: three glazed sides seal to roof, base and front columns`,async()=>{
  const {nanjingRoofHeight}=await import('../src/render/models/pieces/NanjingExitCanopy.ts')
  const {EXIT_BACK_Y,EXIT_BACK,EXIT_H,exitSpan}=await import('../src/sim/exits.ts')
  const mod=createModule('exit',0,0,0,'nj-sealed');mod.cfg.bays=bays;mod.rot=rot
  const local={...ctx,data:{...data,cityStyle:'nanjing',modules:[mod]}}
  const highRoot=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'})
  const {centre:cx,half}=exitSpan(mod)
  try{
    for(const [low,root] of [[false,highRoot],[true,lowRoot]]){
      root.updateMatrixWorld(true)
      const panes=[];root.traverse(m=>{if(m.name==='nanjing-side-glass'||m.name==='nanjing-rear-glass')panes.push(m)})
      assert.equal(panes.length,3)
      const house=panes[0].parent
      const hit=(pane,point,normal)=>{
        const p=house.localToWorld(new THREE.Vector3(...point)),n=new THREE.Vector3(...normal).transformDirection(house.matrixWorld)
        assert.ok(new THREE.Raycaster(p.clone().addScaledVector(n,.2),n.clone().negate()).intersectObject(pane).length,`${pane.name} has a gap at ${point}`)
      }
      const height=y=>{if(!low)return nanjingRoofHeight(y);const mid=(EXIT_BACK_Y+EXIT_BACK)/2,a=y<mid?EXIT_BACK_Y:mid,b=y<mid?mid:EXIT_BACK;return nanjingRoofHeight(a)+(nanjingRoofHeight(b)-nanjingRoofHeight(a))*(y-a)/(b-a)}
      for(const pane of panes.filter(m=>m.name==='nanjing-side-glass')){
        pane.geometry.computeBoundingBox()
        const x=pane.geometry.boundingBox?.getCenter(new THREE.Vector3()).x??0,side=Math.sign(x-cx)
        for(let i=0;i<=24;i++){
          const y=EXIT_BACK_Y+.001+(.54-EXIT_BACK_Y-.002)*i/24
          for(const z of [.7501,1.1,height(y)-.162])hit(pane,[x,y,z],[side,0,0])
        }
        for(const z of [.76,.8,1.5,2.2,2.8])hit(pane,[x,0.55+.55*z/(EXIT_H-.04)-.0001,z],[side,0,0])
      }
      const rear=panes.find(m=>m.name==='nanjing-rear-glass')
      for(const x of [cx-half+.151,cx,cx+half-.151])for(const z of [.7501,1.1,nanjingRoofHeight(EXIT_BACK_Y)-.1601])hit(rear,[x,EXIT_BACK_Y,z],[0,-1,0])
    }
  }finally{disposeObject(highRoot);disposeObject(lowRoot)}
})

for(const id of ['exit','exit-covered-1','exit-covered-3','guidepost','exit-virtual'])for(const rot of [0,1,2,3])test(`Nanjing ${id} rotation ${rot}: inclined portals and separate white guide pylon`,()=>{
 const mod=createModule(id,0,0,0,'nj');mod.rot=rot
 const exit=createModule('exit-virtual',5,5,0,'nj-bound');exit.cfg.name='1A口'
 if(id==='guidepost')mod.cfg.exitId=exit.id;else mod.cfg.name='4口'
 const local={...ctx,data:{...data,cityStyle:'nanjing',nameEn:'Chengxindadao',modules:[mod,exit]}}
 const root=buildModule(mod,{...local,detail:'high'}),lowRoot=buildModule(mod,{...local,detail:'low'}),meshes=[]
 root.traverse(m=>{if(m.isMesh)meshes.push(m)})
 try{
  if(id==='guidepost'||id==='exit-virtual'){
   assert.equal(root.userData.guideCityStyle,'nanjing');assert.ok(root.getObjectByName('nanjing-guide-white-pylon'))
   assert.equal(meshes.filter(m=>m.name==='nanjing-guide-live-face').length,2)
   for(const [low,tierRoot] of [[false,root],[true,lowRoot]]){
    tierRoot.updateMatrixWorld(true)
    const body=tierRoot.getObjectByName('nanjing-guide-white-pylon');body.geometry.computeBoundingBox();const b=body.geometry.boundingBox,c=b.getCenter(new THREE.Vector3())
    for(const axis of ['x','y','z'])for(const sign of [-1,1]){
     const p=c.clone();p[axis]=sign<0?b.min[axis]:b.max[axis];body.localToWorld(p)
     const n=new THREE.Vector3();n[axis]=sign;n.transformDirection(body.matrixWorld)
     assert.ok(new THREE.Raycaster(p.clone().addScaledVector(n,.1),n.clone().negate()).intersectObject(body).length,`${axis} cap at ${low}`)
    }
   }
   artworkTest.prepareArtwork(root);artworkTest.repaintArtwork(root,{...local.data,name:'万寿',modules:[{...mod,cfg:{...mod.cfg,name:'2口'}},{...exit,cfg:{...exit.cfg,name:'2口'}}]});assert.equal(root.userData.guideLabels.exit,'2')
  }else{
   assert.equal(root.userData.exitCityStyle,'nanjing');assert.equal(root.getObjectByName('nanjing-guide-white-pylon'),undefined,'guideposts are separate')
   assert.ok(root.getObjectByName('nanjing-sloped-silver-roof'));assert.equal(meshes.filter(m=>m.name==='nanjing-portal-live-label').length,2)
   assert.ok(root.getObjectByName('nanjing-rooftop-blossom'));assert.ok(root.getObjectByName('nanjing-rooftop-sign-stem'))
   for(const m of meshes.filter(m=>m.name==='nanjing-inclined-front-jamb')){
    m.geometry.computeBoundingBox();assert.ok(Math.abs(m.geometry.boundingBox.getSize(new THREE.Vector3()).y-1.75)<1e-5,'column side is 1.2 m deep with a .55 m incline')
   }
   for(const m of meshes.filter(m=>m.name==='nanjing-portal-live-label')){
    const n=new THREE.Vector3().fromBufferAttribute(m.geometry.attributes.normal,0)
    assert.ok(Math.abs(n.x)>.999&&Math.abs(n.y)<1e-5,'labels face outward from the side, not the front')
   }

   for(const tierRoot of [root,lowRoot]){
    tierRoot.updateMatrixWorld(true)
    const header=tierRoot.getObjectByName('nanjing-entrance-sign')
    for(const x of [-.46,0,.46]){
     const p=header.localToWorld(new THREE.Vector3(x*header.geometry.parameters.width,0,0)),n=new THREE.Vector3(0,0,1).transformDirection(header.matrixWorld)
     assert.equal(new THREE.Raycaster(p.clone().addScaledVector(n,1),n.clone().negate()).intersectObject(tierRoot,true)[0]?.object,header,'fascia clears portal columns')
    }
   }
  }
 }finally{disposeObject(root);disposeObject(lowRoot)}
})


test('wooden seating keeps five slats and office seating reuses the workstation chair', () => {
  for (const id of ['bench-wood-1', 'bench-wood-2']) {
    const g = build(createModule(id, 4, 4, 0, id, 0)).group
    let slats = 0
    g.traverse(o => { if (o.name === 'wood-bench-slat') slats++ })
    assert.equal(slats, 5)
    const size = box(g).getSize(new THREE.Vector3())
    assert.ok(Math.abs(size.x - (id.endsWith('-2') ? 1.9 : .9)) < 1e-5)
    assert.ok(size.z < .5)
  }
  const chair = build(palette('bench-office-1')).group
  for (const name of ['chair-seat', 'chair-mesh', 'chair-caster', 'chair-armrest']) {
    assert.ok(chair.getObjectByName(name), name)
    assert.ok(build(palette('desk')).group.getObjectByName(name), `desk retains ${name}`)
  }
})

test('lift previews, hover, and selection show door-direction arrows matching rotation, door sides, and exit bays', () => {
  const expectedFrontDirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]
  const arrowWorldPoints = (root) => {
    root.updateMatrixWorld(true)
    const meshes = []
    root.traverse((o) => { if (o.isMesh && o.name === 'preview-direction-arrow') meshes.push(o) })
    const pts = []
    const v = new THREE.Vector3()
    for (const mesh of meshes) {
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        pts.push(v.clone())
      }
    }
    return { meshes, pts }
  }
  const assertPointsAlong = (pts, cx, cy, dx, dy, k, label) => {
    const projs = pts.map((p) => (p.x - cx) * dx + (p.y - cy) * dy)
    const minP = Math.min(...projs)
    const maxP = Math.max(...projs)
    assert.ok(minP > k + 0.15, `${label}: arrow clears shaft outer face (${minP} > ${k + 0.15})`)
    assert.ok(maxP > minP + 0.8, `${label}: arrow has full shaft + head length (${maxP - minP})`)
    const tipPts = pts.filter((p) => (p.x - cx) * dx + (p.y - cy) * dy >= maxP - 0.01)
    const tipCenter = tipPts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tipPts.length)
    assert.ok(Math.max(...tipPts.map((p) => p.distanceTo(tipCenter))) < 0.01, `${label}: apex tapers to one point`)
    const tailPts = pts.filter((p) => (p.x - cx) * dx + (p.y - cy) * dy <= minP + 0.01)
    const tailCenter = tailPts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tailPts.length)
    assert.ok(Math.max(...tailPts.map((p) => p.distanceTo(tailCenter))) > 0.08, `${label}: tail is flat shaft`)
  }

  for (const size of [2, 3]) {
    const k = size / 2
    for (let rot = 0; rot < 4; rot++) {
      const mod = liftModule({ x: 4, y: 4, z: 0 }, rot, `lift-dir-${size}-${rot}`, 5, size)
      const placed = buildModule(mod, { ...ctx, data: { ...data, modules: [mod] } })
      const preview = buildModule(mod, { ...ctx, preview: true, detail: 'high', data: { ...data, modules: [mod] } })
      const previewLow = buildModule(mod, { ...ctx, preview: true, detail: 'low', data: { ...data, modules: [mod] } })
      try {
        assert.equal(placed.getObjectByName('preview-direction-arrow'), undefined, `placed lift (${size}, rot=${rot}) has no baked arrow`)
        const { meshes, pts } = arrowWorldPoints(preview)
        assert.equal(meshes.length, 2, `single-face lift preview (${size}, rot=${rot}) has shaft + head`)
        assert.equal(arrowWorldPoints(previewLow).meshes.length, 2, 'direction arrow is preserved in Low detail')
        for (const m of meshes) {
          assert.equal(m.userData.previewOpacity, 0.90)
          assert.equal(m.userData.previewTint, 0x48e08a)
          assert.equal(m.userData.previewBlockedTint, 0xff4b42)
        }
        const [dx, dy] = expectedFrontDirs[rot]
        assertPointsAlong(pts, mod.x + k, mod.y + k, dx, dy, k, `size=${size} rot=${rot}`)
        assert.ok(Math.min(...pts.map((p) => p.z)) >= 1.0 + 0.09, `size=${size} rot=${rot}: arrow clears raised sidewalk`)
      } finally {
        disposeObject(placed)
        disposeObject(preview)
        disposeObject(previewLow)
      }
    }
  }

  // Door-side configurations: back, both, none, and multi-storey.
  const backMod = liftWithDoorSide(liftModule({ x: 4, y: 4, z: 0 }, 0, 'lift-back', 5, 2), 0, 'back')
  const bothMod = liftWithDoorSide(liftModule({ x: 4, y: 4, z: 0 }, 0, 'lift-both', 5, 2), 0, 'both')
  const noneMod = liftWithDoorSide(liftModule({ x: 4, y: 4, z: 0 }, 0, 'lift-none', 5, 2), 0, 'none')
  const multiMod = liftWithDoorSide(
    liftWithDoorSide(liftExtendedUp(liftModule({ x: 4, y: 4, z: -5 }, 1, 'lift-multi', 5, 2), 5), -5, 'both'),
    0, 'front',
  )
  const multiCells = [-5, 0].flatMap((z) =>
    liftLandingRows(multiMod, z).flat().map(([x, y]) => ({ x, y, z, fill: 'solid' })))

  const backPrev = buildModule(backMod, { ...ctx, preview: true, data: { ...data, modules: [backMod] } })
  const bothPrev = buildModule(bothMod, { ...ctx, preview: true, data: { ...data, modules: [bothMod] } })
  const nonePrev = buildModule(noneMod, { ...ctx, preview: true, data: { ...data, modules: [noneMod] } })
  const multiPrev = buildModule(multiMod, { ...ctx, preview: true, data: { ...data, cells: multiCells, modules: [multiMod] } })
  try {
    const backInfo = arrowWorldPoints(backPrev)
    assert.equal(backInfo.meshes.length, 2)
    assertPointsAlong(backInfo.pts, 5, 5, 0, 1, 1, 'back-only lift points along +y')

    const bothInfo = arrowWorldPoints(bothPrev)
    assert.equal(bothInfo.meshes.length, 4, 'both-side lift has 2 arrows (4 meshes)')
    assertPointsAlong(bothInfo.pts.filter((p) => p.y < 5), 5, 5, 0, -1, 1, 'both-side front arrow')
    assertPointsAlong(bothInfo.pts.filter((p) => p.y > 5), 5, 5, 0, 1, 1, 'both-side back arrow')

    assert.equal(nonePrev.getObjectByName('preview-direction-arrow'), undefined, 'sealed none lift has no arrow')

    const multiInfo = arrowWorldPoints(multiPrev)
    assert.equal(multiInfo.meshes.length, 6, 'multi-storey lift has 2 arrows at z=-5 + 1 arrow at z=0')
  } finally {
    for (const root of [backPrev, bothPrev, nonePrev, multiPrev]) disposeObject(root)
  }

  // Exit-attached street lift preview shows arrow through the street doorway and never into the shared hall wall.
  const exit = createModule('exit', 0, 0, 0, 'exit-dir', 0)
  const attached = liftWithDoorSide(createModule('lift', 3, 1, 0, 'lift-exit-dir', 1), 0, 'both')
  attached.cfg.exitId = exit.id
  const attachedPreview = buildModule(attached, { ...ctx, preview: true, data: { ...data, modules: [exit, attached] } })
  try {
    assert.ok(attachedPreview.getObjectByName('exit-elevator-bay'), 'attached lift preview builds exit bay')
    const info = arrowWorldPoints(attachedPreview)
    // Lift at x=3..5 on +x side of exit (rot=0): rot=1 has front=(+1,0) outward and back=(-1,0) into hall wall!
    assert.equal(info.meshes.length, 2, 'shared hall wall face is excluded so only outward door shows an arrow')
    assertPointsAlong(info.pts, 4, 2, 1, 0, 1, 'exit-attached lift arrow points outward away from hall')
  } finally {
    disposeObject(attachedPreview)
  }

  // Placed lift hover & selection overlays in ModuleSystem.
  const placedLift = liftWithDoorSide(liftModule({ x: 4, y: 4, z: 0 }, 2, 'lift-placed-sel', 5, 2), 0, 'front')
  const station = { ...data, modules: [placedLift] }
  const liftRoot = buildModule(placedLift, { ...ctx, data: station })
  liftRoot.userData.moduleId = placedLift.id
  liftRoot.userData.moduleType = placedLift.type
  const scene = new THREE.Scene()
  const moduleSys = new ModuleSystem({ scene, stationData: station, modelMats: mats })
  moduleSys.moduleMeshes.add(liftRoot)
  moduleSys.moduleRootsById.set(placedLift.id, liftRoot)
  try {
    moduleSys.setHoverHighlight(placedLift.id)
    assert.ok(scene.getObjectByName('preview-direction-arrow'), 'hovering a placed lift shows door-direction arrow')
    const hoverInfo = arrowWorldPoints(scene)
    assert.equal(hoverInfo.meshes.length, 2)
    assertPointsAlong(hoverInfo.pts, 5, 5, 0, 1, 1, 'hovered placed lift rot=2 points along +y')

    moduleSys.setHoverHighlight(null)
    assert.equal(scene.getObjectByName('preview-direction-arrow'), undefined, 'clearing hover removes lift arrow')

    moduleSys.setSelection(placedLift.id)
    assert.ok(scene.getObjectByName('preview-direction-arrow'), 'selecting a placed lift shows door-direction arrow')
    moduleSys.setHoverHighlight(placedLift.id)
    assert.equal(arrowWorldPoints(scene).meshes.length, 2, 'hovering selected lift does not duplicate arrow')

    moduleSys.setSelection(null)
    moduleSys.setHoverHighlight(null)
    assert.equal(scene.getObjectByName('preview-direction-arrow'), undefined, 'clearing selection removes lift arrow')
  } finally {
    moduleSys.disposeSelection()
    disposeObject(liftRoot)
  }
})

test('escalator and walkway previews, hover, and selection use evenly spaced compact green/red direction arrows along the run', () => {
  const arrowParts = (root) => {
    root.updateMatrixWorld(true)
    const meshes = []
    root.traverse((o) => { if (o.isMesh && o.name === 'preview-direction-arrow') meshes.push(o) })
    const byMesh = meshes.map((mesh) => {
      const pos = mesh.geometry.attributes.position
      const pts = []
      const v = new THREE.Vector3()
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        pts.push(v.clone())
      }
      return { mesh, pts }
    })
    return { meshes, byMesh, pts: byMesh.flatMap((entry) => entry.pts) }
  }
  const assertCompactArrowsAlong = (info, travelVec, expectedCount, expectedRunLen, label) => {
    assert.equal(info.meshes.length, expectedCount * 2, `${label}: expected ${expectedCount} shaft+head pairs`)
    const expectedDir = travelVec.clone().normalize()
    const arrowGroup = info.meshes[0].parent
    arrowGroup.updateMatrixWorld(true)
    const dir = new THREE.Vector3(1, 0, 0).transformDirection(arrowGroup.matrixWorld)
    assert.ok(dir.dot(expectedDir) > 0.99, `${label}: arrow axis aligns with travel direction (dot=${dir.dot(expectedDir)})`)
    const centers = []
    for (let i = 0; i < expectedCount; i++) {
      const pair = info.byMesh.slice(i * 2, i * 2 + 2)
      const pairPts = pair.flatMap((entry) => entry.pts)
      const allProjs = pairPts.map((p) => p.dot(dir))
      const minP = Math.min(...allProjs), maxP = Math.max(...allProjs)
      assert.ok(Math.abs((maxP - minP) - 1.40) < 0.02, `${label} #${i}: compact 1.40 m total length (got ${maxP - minP})`)
      // Shaft end must meet cone base with zero gap along the band tangent.
      const ranges = pair.map(({ pts }) => {
        const ps = pts.map((p) => p.dot(dir))
        return [Math.min(...ps), Math.max(...ps)]
      }).sort((a, b) => a[0] - b[0])
      assert.ok(Math.abs(ranges[0][1] - ranges[1][0]) < 1e-4, `${label} #${i}: shaft meets cone base with zero gap`)
      const tipPts = pairPts.filter((p) => p.dot(dir) >= maxP - 0.01)
      const tipCenter = tipPts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tipPts.length)
      assert.ok(Math.max(...tipPts.map((p) => p.distanceTo(tipCenter))) < 0.01, `${label} #${i}: pointed forward apex`)
      const tailPts = pairPts.filter((p) => p.dot(dir) <= minP + 0.01)
      const tailCenter = tailPts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tailPts.length)
      assert.ok(Math.max(...tailPts.map((p) => p.distanceTo(tailCenter))) > 0.08, `${label} #${i}: wide shaft tail`)
      centers.push((minP + maxP) * 0.5)
    }
    if (expectedCount > 1) {
      const expectedStep = expectedRunLen / expectedCount
      for (let i = 1; i < centers.length; i++) {
        const gap = centers[i] - centers[i - 1]
        assert.ok(Math.abs(gap - expectedStep) < 0.05, `${label}: even spacing ${expectedStep.toFixed(2)} m (got ${gap.toFixed(2)})`)
      }
    }
  }

  const cases = [
    {
      label: 'up escalator (1-storey)',
      mod: {
        id: 'esc-up', type: 'escalator', x: 2, y: 4, z: 0, rot: 0,
        from: { x: 2, y: 4, z: 0 }, to: { x: 11, y: 4, z: 5 },
        cfg: { incline: 30, dir: 'up', width: 1 },
      },
      travel: new THREE.Vector3(9, 0, 5),
      count: 1,
      runLen: 10,
    },
    {
      label: 'down escalator (1-storey)',
      mod: {
        id: 'esc-down', type: 'escalator', x: 2, y: 8, z: 0, rot: 0,
        from: { x: 11, y: 8, z: 5 }, to: { x: 2, y: 8, z: 0 },
        cfg: { incline: 30, dir: 'down', width: 2 },
      },
      travel: new THREE.Vector3(-9, 0, -5),
      count: 1,
      runLen: 10,
    },
    {
      label: 'double-storey up escalator (20 m)',
      mod: {
        id: 'esc-2f-up', type: 'escalator', x: 2, y: 10, z: 0, rot: 0,
        from: { x: 2, y: 10, z: 0 }, to: { x: 20, y: 10, z: 10 },
        cfg: { incline: 30, dir: 'up', width: 1 },
      },
      travel: new THREE.Vector3(18, 0, 10),
      count: 3,
      runLen: 20,
    },
    {
      label: 'triple-storey down escalator (30 m)',
      mod: {
        id: 'esc-3f-down', type: 'escalator', x: 2, y: 16, z: 0, rot: 0,
        from: { x: 28, y: 16, z: 15 }, to: { x: 2, y: 16, z: 0 },
        cfg: { incline: 30, dir: 'down', width: 1 },
      },
      travel: new THREE.Vector3(-26, 0, -15),
      count: 4,
      runLen: 30,
    },
    {
      label: 'forward 20 m walkway',
      mod: {
        id: 'walk-fwd', type: 'walkway', x: 2, y: 12, z: 0, rot: 0,
        from: { x: 2, y: 12, z: 0 }, to: { x: 22, y: 12, z: 0 },
        cfg: { dir: 'up', width: 1 },
      },
      travel: new THREE.Vector3(20, 0, 0),
      count: 3,
      runLen: 20,
    },
    {
      label: 'reversed 30 m walkway',
      mod: {
        id: 'walk-rev', type: 'walkway', x: 2, y: 14, z: 0, rot: 0,
        from: { x: 32, y: 14, z: 0 }, to: { x: 2, y: 14, z: 0 },
        cfg: { dir: 'down', width: 1 },
      },
      travel: new THREE.Vector3(-30, 0, 0),
      count: 4,
      runLen: 30,
    },
  ]

  for (const { label, mod, travel, count, runLen } of cases) {
    const placed = buildModule(mod, { ...ctx, data: { ...data, modules: [mod] } })
    const preview = buildModule(mod, { ...ctx, preview: true, data: { ...data, modules: [mod] } })
    try {
      assert.equal(placed.getObjectByName('preview-direction-arrow'), undefined, `${label}: placed has no baked arrow`)
      const info = arrowParts(preview)
      for (const m of info.meshes) {
        assert.equal(m.userData.previewOpacity, 0.90, `${label}: preview opacity matches lift`)
        assert.equal(m.userData.previewTint, 0x48e08a, `${label}: preview green tint matches lift`)
        assert.equal(m.userData.previewBlockedTint, 0xff4b42, `${label}: preview blocked red tint matches lift`)
      }
      assertCompactArrowsAlong(info, travel, count, runLen, `${label} preview`)
    } finally {
      disposeObject(placed)
      disposeObject(preview)
    }
  }

  // Hover and selection overlays on placed escalators (1-storey & 3-storey) and walkway in ModuleSystem.
  const escMod = cases[1].mod
  const longEscMod = cases[3].mod
  const walkMod = cases[5].mod
  const station = { ...data, modules: [escMod, longEscMod, walkMod] }
  const escRoot = buildModule(escMod, { ...ctx, data: station })
  const longEscRoot = buildModule(longEscMod, { ...ctx, data: station })
  const walkRoot = buildModule(walkMod, { ...ctx, data: station })
  escRoot.userData.moduleId = escMod.id
  escRoot.userData.moduleType = escMod.type
  longEscRoot.userData.moduleId = longEscMod.id
  longEscRoot.userData.moduleType = longEscMod.type
  walkRoot.userData.moduleId = walkMod.id
  walkRoot.userData.moduleType = walkMod.type
  const scene = new THREE.Scene()
  const moduleSys = new ModuleSystem({ scene, stationData: station, modelMats: mats })
  moduleSys.moduleMeshes.add(escRoot, longEscRoot, walkRoot)
  moduleSys.moduleRootsById.set(escMod.id, escRoot)
  moduleSys.moduleRootsById.set(longEscMod.id, longEscRoot)
  moduleSys.moduleRootsById.set(walkMod.id, walkRoot)
  try {
    moduleSys.setHoverHighlight(escMod.id)
    assertCompactArrowsAlong(arrowParts(scene), cases[1].travel, 1, 10, 'hovered placed down escalator')

    moduleSys.setHoverHighlight(longEscMod.id)
    assertCompactArrowsAlong(arrowParts(scene), cases[3].travel, 4, 30, 'hovered placed triple-storey down escalator')

    moduleSys.setHoverHighlight(null)
    assert.equal(scene.getObjectByName('preview-direction-arrow'), undefined)

    moduleSys.setSelection(walkMod.id)
    assertCompactArrowsAlong(arrowParts(scene), cases[5].travel, 4, 30, 'selected placed reversed 30 m walkway')

    moduleSys.setHoverHighlight(walkMod.id)
    assert.equal(arrowParts(scene).meshes.length, 8, 'hovering selected 30 m walkway does not duplicate arrows')

    moduleSys.setSelection(null)
    moduleSys.setHoverHighlight(null)
    assert.equal(scene.getObjectByName('preview-direction-arrow'), undefined)
  } finally {
    moduleSys.disposeSelection()
    disposeObject(escRoot)
    disposeObject(longEscRoot)
    disposeObject(walkRoot)
  }
})

test('toilet cubicle and standalone toilet previews, hover, and selection show door-direction arrows across all rotations', () => {
  const expectedFrontDirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]
  const arrowWorldPoints = (root) => {
    root.updateMatrixWorld(true)
    const meshes = []
    root.traverse((o) => { if (o.isMesh && o.name === 'preview-direction-arrow') meshes.push(o) })
    const pts = []
    const v = new THREE.Vector3()
    for (const mesh of meshes) {
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        pts.push(v.clone())
      }
    }
    return { meshes, pts }
  }
  const assertPointsAlong = (pts, cx, cy, dx, dy, label) => {
    const projs = pts.map((p) => (p.x - cx) * dx + (p.y - cy) * dy)
    const minP = Math.min(...projs)
    const maxP = Math.max(...projs)
    assert.ok(minP > 0.58, `${label}: arrow clears cubicle door face (${minP} > 0.58)`)
    assert.ok(maxP < 1.35, `${label}: arrow fits within the 1 m approach cell (${maxP} < 1.35)`)
    assert.ok(maxP - minP > 0.60, `${label}: arrow has full shaft + head length (${maxP - minP})`)
    const tipPts = pts.filter((p) => (p.x - cx) * dx + (p.y - cy) * dy >= maxP - 0.01)
    const tipCenter = tipPts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tipPts.length)
    assert.ok(Math.max(...tipPts.map((p) => p.distanceTo(tipCenter))) < 0.01, `${label}: apex tapers to one point`)
    const tailPts = pts.filter((p) => (p.x - cx) * dx + (p.y - cy) * dy <= minP + 0.01)
    const tailCenter = tailPts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tailPts.length)
    assert.ok(Math.max(...tailPts.map((p) => p.distanceTo(tailCenter))) > 0.06, `${label}: tail is flat shaft`)
  }

  for (const kind of ['cubicle', 'cubicle-toilet']) {
    for (let rot = 0; rot < 4; rot++) {
      const mod = createModule(kind, 4, 4, 0, `${kind}-dir-${rot}`, rot)
      const placed = buildModule(mod, { ...ctx, data: { ...data, modules: [mod] } })
      const preview = buildModule(mod, { ...ctx, preview: true, detail: 'high', data: { ...data, modules: [mod] } })
      const previewLow = buildModule(mod, { ...ctx, preview: true, detail: 'low', data: { ...data, modules: [mod] } })
      try {
        assert.equal(placed.getObjectByName('preview-direction-arrow'), undefined, `placed ${kind} (rot=${rot}) has no baked arrow`)
        const { meshes, pts } = arrowWorldPoints(preview)
        assert.equal(meshes.length, 2, `${kind} preview (rot=${rot}) has shaft + head`)
        assert.equal(arrowWorldPoints(previewLow).meshes.length, 2, 'direction arrow is preserved in Low detail')
        for (const m of meshes) {
          assert.equal(m.userData.previewOpacity, 0.90)
          assert.equal(m.userData.previewTint, 0x48e08a)
          assert.equal(m.userData.previewBlockedTint, 0xff4b42)
        }
        const [dx, dy] = expectedFrontDirs[rot]
        assertPointsAlong(pts, mod.x + 0.5, mod.y + 0.5, dx, dy, `${kind} rot=${rot}`)
        assert.ok(Math.min(...pts.map((p) => p.z)) >= 1.0 + 0.10, `${kind} rot=${rot}: arrow clears raised sidewalk`)
      } finally {
        disposeObject(placed)
        disposeObject(preview)
        disposeObject(previewLow)
      }
    }
  }

  // Placed cubicle hover & selection overlays in ModuleSystem.
  const placedCubicle = createModule('cubicle', 4, 4, 0, 'cubicle-placed-sel', 2)
  const station = { ...data, modules: [placedCubicle] }
  const cubicleRoot = buildModule(placedCubicle, { ...ctx, data: station })
  cubicleRoot.userData.moduleId = placedCubicle.id
  cubicleRoot.userData.moduleType = placedCubicle.type
  const scene = new THREE.Scene()
  const moduleSys = new ModuleSystem({ scene, stationData: station, modelMats: mats })
  moduleSys.moduleMeshes.add(cubicleRoot)
  moduleSys.moduleRootsById.set(placedCubicle.id, cubicleRoot)
  try {
    moduleSys.setHoverHighlight(placedCubicle.id)
    assert.ok(scene.getObjectByName('preview-direction-arrow'), 'hovering a placed cubicle shows door-direction arrow')
    const hoverInfo = arrowWorldPoints(scene)
    assert.equal(hoverInfo.meshes.length, 2)
    assertPointsAlong(hoverInfo.pts, 4.5, 4.5, 0, 1, 'hovered placed cubicle rot=2 points along +y')

    moduleSys.setHoverHighlight(null)
    assert.equal(scene.getObjectByName('preview-direction-arrow'), undefined, 'clearing hover removes cubicle arrow')

    moduleSys.setSelection(placedCubicle.id)
    assert.ok(scene.getObjectByName('preview-direction-arrow'), 'selecting a placed cubicle shows door-direction arrow')
    moduleSys.setHoverHighlight(placedCubicle.id)
    assert.equal(arrowWorldPoints(scene).meshes.length, 2, 'hovering selected cubicle does not duplicate arrow')

    moduleSys.setSelection(null)
    moduleSys.setHoverHighlight(null)
    assert.equal(scene.getObjectByName('preview-direction-arrow'), undefined, 'clearing selection removes cubicle arrow')
  } finally {
    moduleSys.disposeSelection()
    disposeObject(cubicleRoot)
  }
})

test('bullet camera (枪机) preview includes viewing-direction arrow pointing outward for all rotations', () => {
  const expectedFrontDirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]

  const arrowWorldPoints = (root) => {
    const meshes = []
    root.updateMatrixWorld(true)
    root.traverse((o) => { if (o.isMesh && o.name === 'preview-direction-arrow') meshes.push(o) })
    const pts = []
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        pts.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrixWorld))
      }
    }
    return { meshes, pts }
  }

  for (const variant of ['bullet', undefined]) {
    for (let rot = 0; rot < 4; rot++) {
      const mod = {
        id: `cctv-dir-${variant ?? 'default'}-${rot}`,
        type: 'cctv',
        x: 4,
        y: 4,
        z: 0,
        rot,
        cfg: variant ? { variant } : {},
      }
      const placed = buildModule(mod, { ...ctx, data: { ...data, modules: [mod] } })
      const preview = buildModule(mod, { ...ctx, preview: true, detail: 'high', data: { ...data, modules: [mod] } })
      const previewLow = buildModule(mod, { ...ctx, preview: true, detail: 'low', data: { ...data, modules: [mod] } })
      try {
        assert.equal(placed.getObjectByName('preview-direction-arrow'), undefined, `placed bullet cctv (rot=${rot}) has no baked arrow`)
        const { meshes, pts } = arrowWorldPoints(preview)
        assert.equal(meshes.length, 2, `bullet cctv preview (rot=${rot}) has shaft + head`)
        assert.equal(arrowWorldPoints(previewLow).meshes.length, 2, 'direction arrow is preserved in Low detail')
        for (const m of meshes) {
          assert.equal(m.userData.previewOpacity, 0.90)
          assert.equal(m.userData.previewTint, 0x48e08a)
          assert.equal(m.userData.previewBlockedTint, 0xff4b42)
        }
        const [dx, dy] = expectedFrontDirs[rot]
        const cx = mod.x + 0.5
        const cy = mod.y + 0.5
        const projs = pts.map((p) => (p.x - cx) * dx + (p.y - cy) * dy)
        const minP = Math.min(...projs)
        const maxP = Math.max(...projs)
        assert.ok(minP > 0.22, `bullet cctv rot=${rot}: arrow clears front hood/lens (${minP} > 0.22)`)
        assert.ok(maxP - minP > 0.30, `bullet cctv rot=${rot}: arrow has full shaft + head length (${maxP - minP})`)
        const tipPts = pts.filter((p) => (p.x - cx) * dx + (p.y - cy) * dy >= maxP - 0.01)
        const tipCenter = tipPts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(tipPts.length)
        assert.ok(Math.max(...tipPts.map((p) => p.distanceTo(tipCenter))) < 0.01, `bullet cctv rot=${rot}: apex tapers to one point`)
      } finally {
        disposeObject(placed)
        disposeObject(preview)
        disposeObject(previewLow)
      }
    }
  }

  for (const variant of ['ptz', 'dome', 'post']) {
    const mod = { id: `cctv-${variant}`, type: 'cctv', x: 4, y: 4, z: 0, rot: 0, cfg: { variant } }
    const preview = buildModule(mod, { ...ctx, preview: true, detail: 'high', data: { ...data, modules: [mod] } })
    try {
      assert.equal(preview.getObjectByName('preview-direction-arrow'), undefined, `${variant} cctv preview omits directional arrow`)
    } finally {
      disposeObject(preview)
    }
  }
})


test('all 12 cities: covered exit rear wall is completely sealed across High, Balanced, and Low', async () => {
  const { CITY_STYLE_IDS } = await import('../src/sim/cityStyles.ts')
  const { EXIT_BACK_Y, exitSpan } = await import('../src/sim/exits.ts')
  const raycaster = new THREE.Raycaster()
  for (const detail of ['high', 'balanced', 'low']) {
    for (const city of CITY_STYLE_IDS) {
      const mod = createModule('exit', 0, 0, 0, `rear-seal-${city}-${detail}`)
      const local = { ...ctx, detail, canonicalExitLength: true, data: { ...data, cityStyle: city, modules: [mod] } }
      const root = buildModule(mod, local)
      try {
        root.position.set(0, 0, 0)
        root.rotation.set(0, 0, 0)
        root.updateMatrixWorld(true)
        const meshes = []
        root.traverse((o) => { if (o.isMesh) meshes.push(o) })
        const prevSides = meshes.map((m) => m.material.side)
        const { centre: cx, half } = exitSpan(mod)
        const yBack = EXIT_BACK_Y
        const zBase = EXIT_BASE_HEIGHT
        let checked = 0
        for (let x = cx - half + 0.08; x <= cx + half - 0.08; x += 0.08) {
          meshes.forEach((m) => { if (!Array.isArray(m.material)) m.material.side = THREE.DoubleSide })
          raycaster.set(new THREE.Vector3(x, yBack + 0.30, zBase + 0.05), new THREE.Vector3(0, 0, 1))
          const upInside = raycaster.intersectObjects(meshes, false)
          const roofHit = upInside.find((h) => Math.abs(h.face.normal.clone().transformDirection(h.object.matrixWorld).z) > 0.2)
          let roofZ = roofHit ? roofHit.point.z : 0
          if (roofHit) {
            const probeZ = Math.min(roofHit.point.z - 0.15, zBase + 0.55)
            if (probeZ > zBase + 0.02) {
              raycaster.set(new THREE.Vector3(x, yBack + 0.03, probeZ), new THREE.Vector3(0, 0, 1))
              const nearHits = raycaster.intersectObjects(meshes, false).filter((h) =>
                Math.abs(h.face.normal.clone().transformDirection(h.object.matrixWorld).z) > 0.2 && h.point.z > zBase + 0.6)
              if (nearHits.length) roofZ = Math.min(roofZ, nearHits[0].point.z)
            }
          }
          meshes.forEach((m, i) => { if (!Array.isArray(m.material)) m.material.side = prevSides[i] })
          if (roofZ <= zBase + 0.05) continue
          for (let z = zBase + 0.015; z <= roofZ - 0.01; z += 0.05) {
            checked++
            raycaster.set(new THREE.Vector3(x, yBack - 1.5, z), new THREE.Vector3(0, 1, 0))
            const hits = raycaster.intersectObjects(meshes, false).filter((h) => h.point.y >= yBack - 0.45 && h.point.y <= yBack + 0.45)
            assert.ok(hits.length > 0, `${city} (${detail}): rear opening gap at x=${x.toFixed(2)}, z=${(z - zBase).toFixed(3)}`)
          }
        }
        assert.ok(checked > 200, `${city} (${detail}): expected full rear sweep (got ${checked})`)
      } finally {
        disposeObject(root)
      }
    }
  }
})

test('reference city exits and Wuhan: side plinth and reveal clear portal columns without coplanar conflict', async () => {
  const { REFERENCE_CITY_STYLES } = await import('../src/sim/cityStyles.ts')
  for (const city of [...REFERENCE_CITY_STYLES, 'wuhan']) {
    for (const bays of [1, 2, 3, 4]) {
      for (const detail of ['high', 'low']) {
        const mod = createModule('exit', 0, 0, 0, `no-conflict-${city}-${bays}-${detail}`)
        mod.cfg.bays = bays
        const root = buildModule(mod, { ...ctx, detail, canonicalExitLength: true, data: { ...data, cityStyle: city, modules: [mod] } })
        try {
          root.position.set(0, 0, 0)
          root.rotation.set(0, 0, 0)
          root.updateMatrixWorld(true)
          const columns = []
          const others = []
          root.traverse((o) => {
            if (!o.isMesh) return
            if (o.name === `${city}-portal-column`) columns.push(o)
            else if (!o.name.includes('glass') && !o.name.includes('roof') && o.name !== 'exit-concrete-base') others.push(o)
          })
          assert.ok(columns.length >= 2, `${city}: expected portal columns`)
          for (const col of columns) {
            const cb = box(col)
            for (const other of others) {
              if (other.material === col.material) continue
              const ob = box(other)
              const ox = Math.min(cb.max.x, ob.max.x) - Math.max(cb.min.x, ob.min.x)
              const oy = Math.min(cb.max.y, ob.max.y) - Math.max(cb.min.y, ob.min.y)
              const oz = Math.min(cb.max.z, ob.max.z) - Math.max(cb.min.z, ob.min.z)
              if (ox <= 0.002 || oy <= 0.002 || oz <= 0.002) continue
              const coplanarSide =
                Math.abs(cb.min.x - ob.min.x) < 0.002 ||
                Math.abs(cb.max.x - ob.max.x) < 0.002 ||
                Math.abs(cb.min.y - ob.min.y) < 0.002 ||
                Math.abs(cb.max.y - ob.max.y) < 0.002
              assert.equal(coplanarSide, false, `${city} (${bays} bays, ${detail}): ${other.name || 'plinth/reveal'} coplanar with ${col.name}`)
            }
          }
        } finally {
          disposeObject(root)
        }
      }
    }
  }
})
