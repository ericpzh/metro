import { trainDoorMotion } from '../src/render/trainDoorMotion.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { bakedGeometry, BATCH_SOURCE_LAYER } from '../src/render/batchGeometry.ts'
import { EquipmentBatches } from '../src/render/equipmentBatches.ts'
import { PanelAtlas, atlasUV } from '../src/render/panelAtlas.ts'
import { batchStaticParts } from '../src/render/batchStaticModule.ts'
import { batchTrainDoors, batchTrainStatic, batchTrainTransparent } from '../src/render/trainBatches.ts'
import { dCabPaintAt, D_CAB_MASK_INSET } from '../src/render/models/pieces/DTrainCabFace.ts'
import { buildTrain, createModelMaterials, disposeModelMaterials, disposeObject, setDoorsSides } from '../src/render/models.ts'
import { stubCanvas } from './support/stub-canvas.mjs'
import { passengerEligible } from '../src/render/passengerEligibility.ts'
import { STOCK, STOCK_CLASSES, doorCentres, doorWidthAt } from '../src/sim/stock.ts'
import { TrainSystem } from '../src/render/scene/systems/TrainSystem.ts'

function canvas() {
  const node = { width: 0, height: 0 }
  const { g, ops } = stubCanvas(); g.canvas = node
  node.getContext = () => g; node.ops = ops
  return node
}

test('A alternates five doors with four B-sized inset windows on each car side', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  const mats = createModelMaterials()
  const reference = buildTrain(mats, { x:0, y:0, z:0, stock:'B', cars:4, doorsOpen:false, colour:'#e45526', dirSign:1, yaw:0 })
  const size = mesh => new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3())
  const expected = size(reference.getObjectByName('b-car-window'))
  try {
    for (const cars of [6, 8]) for (const dirSign of [-1, 1]) {
      const root = buildTrain(mats, { x:0, y:0, z:0, stock:'A', cars, doorsOpen:false, colour:'#e45526', dirSign, yaw:0 })
      try {
        root.updateMatrixWorld(true)
        const parts = []; root.traverse(o => { if (o.isMesh) parts.push(o) })
        const windows = parts.filter(o => o.name === 'a-car-window')
        assert.equal(windows.length, cars * 4 * 2, 'only four inter-door windows per side, with painted end bays')
        const centres = doorCentres({ stock:'A', cars })
        for (let car = 0; car < cars; car++) for (const side of [-1, 1]) {
          const doors = centres.slice(car * 5, car * 5 + 5)
          const panes = windows.filter(o => Math.sign(o.position.y) === side && o.position.x > doors[0] && o.position.x < doors[4]).sort((a,b) => a.position.x - b.position.x)
          assert.equal(panes.length, 4)
          for (const [i, pane] of panes.entries()) {
            assert.ok(size(pane).distanceTo(expected) < 1e-5, 'A uses the same smaller aperture as B')
            const box = new THREE.Box3().setFromObject(pane)
            assert.ok(box.min.x > doors[i] + STOCK.A.doorWidth / 2 + .25)
            assert.ok(box.max.x < doors[i + 1] - STOCK.A.doorWidth / 2 - .25)
            const ray = new THREE.Raycaster(new THREE.Vector3(pane.position.x, side * 4, pane.position.z), new THREE.Vector3(0, -side, 0))
            assert.equal(ray.intersectObjects(parts, false)[0]?.object, pane, 'glass is visible through a real opening')
          }
        }
        assert.equal(root.userData.doors.length, cars * 5 * 4)
        const closed = root.userData.doors.map(o => o.position.x)
        setDoorsSides(root, 1, 0)
        root.userData.doors.forEach((door, i) => assert.equal(door.position.x === closed[i], door.userData.side === -1))
      } finally { disposeObject(root) }
    }
  } finally { disposeObject(reference); disposeModelMaterials(mats); globalThis.document = previous }
})

test('B keeps its shell with a single cab shield and three framed windows between four doorways', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  let mats
  try {
    mats = createModelMaterials()
    for (const cars of [4, 6]) for (const dirSign of [-1, 1]) {
      const root = buildTrain(mats, {x:0, y:0, z:0, stock:'B', cars, doorsOpen:false, colour:'#e45526', dirSign, yaw:0})
      try {
        root.updateMatrixWorld(true)
        const parts = []; root.traverse(o => { if (o.isMesh) parts.push(o) })
        const shields = parts.filter(o => o.name === 'b-cab-windscreen')
        assert.equal(shields.length, 2)
        for (const shield of shields) {
          const bounds = new THREE.Box3().setFromObject(shield)
          assert.ok(bounds.max.y - bounds.min.y > STOCK.B.width * .62, 'one broad tapered pane spans the cab')
        }
        assert.equal(parts.filter(o => o.name === 'cab-shell').length, 2)
        const windows = parts.filter(o => o.name === 'b-car-window')
        assert.equal(windows.length, cars * 3 * 2)
        const centres = doorCentres({ stock:'B', cars })
        for (let car = 0; car < cars; car++) {
          const doors = centres.slice(car * 4, car * 4 + 4)
          for (const side of [-1, 1]) {
            const panes = windows.filter(o => Math.sign(o.position.y) === side && o.position.x > doors[0] && o.position.x < doors[3])
            assert.equal(panes.length, 3)
            panes.sort((a,b) => a.position.x - b.position.x)
            for (const [i, pane] of panes.entries()) {
              const box = new THREE.Box3().setFromObject(pane)
              assert.ok(box.min.x > doors[i] + STOCK.B.doorWidth / 2 + .25)
              assert.ok(box.max.x < doors[i + 1] - STOCK.B.doorWidth / 2 - .25)
              const ray = new THREE.Raycaster(new THREE.Vector3(pane.position.x, side * 4, pane.position.z), new THREE.Vector3(0, -side, 0))
              const hits = ray.intersectObjects(parts, false)
              assert.equal(hits[0]?.object, pane, 'the pane is an open aperture, without an opaque panel behind it')
            }
          }
        }
        assert.equal(root.userData.doors.length, cars * 4 * 4)
        const closed = root.userData.doors.map(o => o.position.x)
        setDoorsSides(root, 1, 0)
        root.userData.doors.forEach((door, i) => assert.equal(door.position.x === closed[i], door.userData.side === -1))
      } finally { disposeObject(root) }
    }
    for (const stock of ['A', 'C', 'L']) {
      const root = buildTrain(mats, {x:0, y:0, z:0, stock, cars:4, doorsOpen:false, colour:'#e45526', dirSign:1, yaw:0})
      try { assert.equal(root.getObjectByName('b-cab-windscreen'), undefined); assert.equal(root.getObjectByName('b-car-window'), undefined) }
      finally { disposeObject(root) }
    }
  } finally { if (mats) disposeModelMaterials(mats); globalThis.document = previous }
})

test('L keeps its shell, single windshield and small-door-big-door-big-door-small side layout', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  const mats = createModelMaterials()
  try {
    for (const cars of [4, 6]) for (const dirSign of [-1, 1]) {
      const root = buildTrain(mats, { x:0, y:0, z:0, stock:'L', cars, doorsOpen:false, colour:'#3399bb', dirSign, yaw:0 })
      try {
        root.updateMatrixWorld(true)
        const parts = []; root.traverse(o => { if (o.isMesh) parts.push(o) })
        assert.equal(parts.filter(o => o.name === 'cab-shell').length, 2)
        assert.equal(parts.filter(o => o.name === 'car-roof').length, cars)
        const shields = parts.filter(o => o.name === 'l-cab-windscreen')
        assert.equal(shields.length, 2)
        for (const shield of shields) {
          const box = new THREE.Box3().setFromObject(shield)
          assert.ok(box.max.y - box.min.y > STOCK.L.width * .7)
        }
        const big = parts.filter(o => o.name === 'l-car-big-window')
        const small = parts.filter(o => o.name === 'l-car-small-window')
        assert.equal(parts.filter(o => o.name === 'l-cab-side-window').length, 4)
        assert.equal(big.length, cars * 4)
        assert.equal(small.length, cars * 4)
        const centres = doorCentres({ stock:'L', cars })
        for (let car = 0; car < cars; car++) for (const side of [-1, 1]) {
          const start = car * STOCK.L.length - cars * STOCK.L.length / 2 - (car === 0 ? (STOCK.L.cabExtension ?? 0) : 0)
          const inCar = list => list.filter(o => Math.sign(o.position.y) === side && o.position.x > start && o.position.x < (car + 1) * STOCK.L.length - cars * STOCK.L.length / 2 + (car === cars - 1 ? (STOCK.L.cabExtension ?? 0) : 0)).sort((a,b) => a.position.x - b.position.x)
          const bigPanes = inCar(big), smallPanes = inCar(small), doors = centres.slice(car * 3, car * 3 + 3)
          assert.equal(bigPanes.length, 2); assert.equal(smallPanes.length, 2)
          assert.ok(smallPanes[0].position.x < doors[0] && smallPanes[1].position.x > doors[2])
          for (const [i, pane] of bigPanes.entries()) {
            const box = new THREE.Box3().setFromObject(pane)
            assert.ok(box.max.x - box.min.x > 2.5)
            assert.ok(box.min.x > doors[i] + STOCK.L.doorWidth / 2 + .3)
            assert.ok(box.max.x < doors[i + 1] - STOCK.L.doorWidth / 2 - .3)
            const ray = new THREE.Raycaster(new THREE.Vector3(pane.position.x + .3, side * 4, pane.position.z), new THREE.Vector3(0, -side, 0))
            assert.equal(ray.intersectObjects(parts, false)[0]?.object, pane, 'glazing has a real aperture')
          }
          for (const pane of smallPanes) {
            const box = new THREE.Box3().setFromObject(pane)
            assert.ok(box.max.x - box.min.x < .75)
          }
        }
        assert.equal(root.userData.doors.length, cars * 12)
        const closed = root.userData.doors.map(o => o.position.x)
        setDoorsSides(root, 1, 0)
        root.userData.doors.forEach((door, i) => assert.equal(door.position.x === closed[i], door.userData.side === -1))
      } finally { disposeObject(root) }
    }
  } finally { disposeModelMaterials(mats); globalThis.document = previous }
})

test('C keeps two front panes, an evacuation door and small-door-big-door-big-door-big-door-small sides', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  const mats = createModelMaterials()
  try {
    for (const cars of [4, 6]) for (const dirSign of [-1, 1]) {
      const root = buildTrain(mats, { x:0, y:0, z:0, stock:'C', cars, doorsOpen:false, colour:'#3399bb', dirSign, yaw:0 })
      try {
        root.updateMatrixWorld(true)
        const parts = []; root.traverse(o => { if (o.isMesh) parts.push(o) })
        assert.equal(parts.filter(o => o.name === 'cab-shell').length, 2)
        assert.equal(parts.filter(o => o.name === 'car-roof').length, cars)
        const shields = parts.filter(o => o.name === 'c-cab-windscreen')
        assert.equal(shields.length, 2)
        for (const name of ['c-cab-door-window', 'c-cab-front-door-seam', 'c-cab-door-pull']) {
          assert.equal(parts.filter(o => o.name === name).length, 2, `${name} at both ends`)
        }
        const frontWindows = parts.filter(o => o.name === 'c-cab-door-window')
        for (const [i, shield] of shields.entries()) {
          const a = new THREE.Box3().setFromObject(shield), b = new THREE.Box3().setFromObject(frontWindows[i])
          assert.ok((a.min.y + a.max.y) * (b.min.y + b.max.y) < 0, 'two panes straddle the front pillar')
        }
        for (const shield of shields) {
          const box = new THREE.Box3().setFromObject(shield)
          assert.ok(box.max.y - box.min.y > STOCK.C.width * .3)
        }
        const skins = parts.filter(o => /^(cab-(shell|face-paint|livery-paint)|c-cab-(cheek|skirt)-)/.test(o.name))
        for (const pane of [...shields, ...frontWindows]) {
          const box = new THREE.Box3().setFromObject(pane), centre = box.getCenter(new THREE.Vector3())
          const outward = Math.sign(centre.x)
          const ray = new THREE.Raycaster(new THREE.Vector3(centre.x + outward * 3, centre.y, centre.z), new THREE.Vector3(-outward, 0, 0))
          assert.equal(ray.intersectObjects(parts, false)[0]?.object, pane, 'the glass face remains visible')
          assert.equal(ray.intersectObjects(skins, false).length, 0, 'the cab skin is cut open behind the glazing')
        }
        const marks = parts.filter(o => o.name === 'c-cab-mark')
        assert.equal(marks.length, 2)
        for (const mark of marks) {
          const box = new THREE.Box3().setFromObject(mark)
          assert.ok(box.max.y - box.min.y <= .241 && box.max.z - box.min.z <= .281, 'C uses the smaller emblem')
          const sameEnd = [...shields, ...frontWindows].filter(o => Math.sign(o.position.x) === Math.sign(mark.position.x))
          for (const pane of sameEnd) assert.ok(box.max.z < new THREE.Box3().setFromObject(pane).min.z, 'the entire emblem clears the glazing')
          const door = parts.find(o => o.name === 'c-cab-front-door-seam' && Math.sign(o.position.x) === Math.sign(mark.position.x))
          const doorBox = new THREE.Box3().setFromObject(door)
          assert.ok(box.max.y < doorBox.min.y || box.min.y > doorBox.max.y, 'the emblem also clears the front door')
        }
        for (const outward of [-1, 1]) {
          const leds = parts.filter(o => o.name === 'c-cab-lamp-led' && Math.sign(o.position.x) === outward)
          const tails = parts.filter(o => o.name === 'c-cab-tail-light' && Math.sign(o.position.x) === outward)
          assert.equal(leds.length, 16, 'both lower lamp clusters carry eight LEDs')
          assert.equal(tails.length, 2, 'both lower lamp clusters carry a tail-light strip')
          assert.ok(leds.every(o => o.material === (outward === dirSign ? mats.headlight : mats.darkSteel)), 'leading end lights white headlamps')
          assert.ok(tails.every(o => o.material === (outward === dirSign ? mats.exitRed : mats.taillight)), 'trailing end lights red tail lamps')
        }
        const big = parts.filter(o => o.name === 'c-car-big-window')
        const small = parts.filter(o => o.name === 'c-car-small-window')
        assert.equal(parts.filter(o => o.name === 'c-cab-side-window').length, 4)
        assert.equal(big.length, cars * 6)
        assert.equal(small.length, cars * 4)
        const centres = doorCentres({ stock:'C', cars })
        for (let car = 0; car < cars; car++) for (const side of [-1, 1]) {
          const start = car * STOCK.C.length - cars * STOCK.C.length / 2 - (car === 0 ? (STOCK.C.cabExtension ?? 0) : 0)
          const inCar = list => list.filter(o => Math.sign(o.position.y) === side && o.position.x > start && o.position.x < (car + 1) * STOCK.C.length - cars * STOCK.C.length / 2 + (car === cars - 1 ? (STOCK.C.cabExtension ?? 0) : 0)).sort((a,b) => a.position.x - b.position.x)
          const bigPanes = inCar(big), smallPanes = inCar(small), doors = centres.slice(car * 4, car * 4 + 4)
          assert.equal(bigPanes.length, 3); assert.equal(smallPanes.length, 2)
          assert.ok(smallPanes[0].position.x < doors[0] && smallPanes[1].position.x > doors[3])
          for (const [i, pane] of bigPanes.entries()) {
            const box = new THREE.Box3().setFromObject(pane)
            assert.ok(box.max.x - box.min.x > 1.7)
            assert.ok(box.min.x > doors[i] + STOCK.C.doorWidth / 2 + .3)
            assert.ok(box.max.x < doors[i + 1] - STOCK.C.doorWidth / 2 - .3)
            const ray = new THREE.Raycaster(new THREE.Vector3(pane.position.x + .3, side * 4, pane.position.z), new THREE.Vector3(0, -side, 0))
            assert.equal(ray.intersectObjects(parts, false)[0]?.object, pane, 'glazing has a real aperture')
          }
          for (const pane of smallPanes) {
            const box = new THREE.Box3().setFromObject(pane)
            assert.ok(box.max.x - box.min.x < .75)
          }
        }
        assert.equal(root.userData.doors.length, cars * 16)
        const closed = root.userData.doors.map(o => o.position.x)
        setDoorsSides(root, 1, 0)
        root.userData.doors.forEach((door, i) => assert.equal(door.position.x === closed[i], door.userData.side === -1))
      } finally { disposeObject(root) }
    }
  } finally { disposeModelMaterials(mats); globalThis.document = previous }
})

test('D has two small windows between each of four doorways, with a single doorway at each cab', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  const mats = createModelMaterials()
  try {
    for (const dirSign of [-1, 1]) {
      const pose = {x:0, y:0, z:0, stock:'D', cars:8, doorsOpen:false, colour:'#254eae', dirSign, yaw:0}
      const root = buildTrain(mats, pose)
      try {
        root.updateMatrixWorld(true)
        const parts = []; root.traverse(o => { if (o.isMesh) parts.push(o) })
        const windows = parts.filter(o => o.name === 'd-car-window').map(mesh => ({mesh, box:new THREE.Box3().setFromObject(mesh)}))
        assert.equal(windows.length, 8 * 6 * 2, 'six small windows on every side, with no extra end panes')
        const centres = doorCentres(pose)
        for (let car = 0; car < 8; car++) for (const side of [-1, 1]) {
          const doors = centres.slice(car * 4, car * 4 + 4)
          for (let bay = 0; bay < 3; bay++) {
            const panes = windows.filter(({box}) => Math.sign(box.min.y) === side && box.min.x > doors[bay] && box.max.x < doors[bay + 1])
            assert.equal(panes.length, 2, `car ${car}, side ${side}, bay ${bay}: exactly two panes`)
            for (const {mesh, box} of panes) {
              assert.ok(box.max.x - box.min.x <= .781 && box.max.x - box.min.x >= .77, 'the small pane width is retained')
              assert.ok(box.min.x > doors[bay] + doorWidthAt(pose, doors[bay]) / 2)
              assert.ok(box.max.x < doors[bay + 1] - doorWidthAt(pose, doors[bay + 1]) / 2)
              const point = box.getCenter(new THREE.Vector3())
              const ray = new THREE.Raycaster(new THREE.Vector3(point.x, side * 4, point.z), new THREE.Vector3(0, -side, 0))
              assert.equal(ray.intersectObjects(parts, false)[0]?.object, mesh, 'glass stays visible through its shell opening')
            }
          }
          const widths = doors.map(x => doorWidthAt(pose, x))
          assert.deepEqual(widths, [car === 0 ? .8 : 1.4, 1.4, 1.4, car === 7 ? .8 : 1.4])
        }
        assert.equal(root.userData.doors.length, 120, 'three passenger pairs per cab side and four per middle side')
        const closed = root.userData.doors.map(o => o.position.x)
        setDoorsSides(root, 1, 0)
        root.userData.doors.forEach((door, i) => assert.equal(door.position.x === closed[i], door.userData.side === -1))
      } finally { disposeObject(root) }
    }
  } finally { disposeModelMaterials(mats); globalThis.document = previous }
})

test('D model keeps swept cabs inside the consist and plugs only the platform door bank', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  let mats, root
  try {
    mats = createModelMaterials()
    root = buildTrain(mats, {x:0, y:0, z:0, stock:'D', cars:8, doorsOpen:false, colour:'#254eae', dirSign:-1, yaw:0})
    const cabs = root.children.filter(o => o.name === 'streamlined-cab')
    assert.equal(cabs.length, 2)
    const parts = []
    root.traverse(o => { if (o.isMesh) parts.push(o) })
    assert.equal(parts.filter(o => o.name === 'd-car-roof').length, 8, 'every car has the dedicated D shell')
    assert.equal(parts.filter(o => o.name === 'car-roof').length, 0, 'no generic car roof behind the cab')
    const total = STOCK.D.length * 8
    for (const cab of cabs) {
      const bounds = new THREE.Box3().setFromObject(cab)
      assert.ok(bounds.min.x >= -total / 2 - 1e-5 && bounds.max.x <= total / 2 + 1e-5)
      const shell = cab.getObjectByName('d-cab-shell')
      const glass = cab.getObjectByName('d-cab-windscreen')
      assert.ok(shell && glass, 'a separate shell and sloped windscreen are present')
      const glassBounds = new THREE.Box3().setFromObject(glass)
      assert.ok(glassBounds.max.z - glassBounds.min.z > 0.7 && glassBounds.max.z - glassBounds.min.z < 0.95, 'windscreen preserves its physical U outline in the front view')
      const area = mesh => {
        const p = mesh.geometry.attributes.position, index = mesh.geometry.index
        const count = index ? index.count : p.count
        const at = i => index ? index.getX(i) : i
        const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
        let sum = 0
        for (let i = 0; i < count; i += 3) {
          a.fromBufferAttribute(p, at(i)); b.fromBufferAttribute(p, at(i + 1)); c.fromBufferAttribute(p, at(i + 2))
          sum += b.sub(a).cross(c.sub(a)).length() / 2
        }
        return sum
      }
      const mask = cab.getObjectByName('d-cab-mask')
      const maskBounds = new THREE.Box3().setFromObject(mask)
      const relativeWidth = (glassBounds.max.y - glassBounds.min.y) / (maskBounds.max.y - maskBounds.min.y)
      assert.ok(relativeWidth > 0.65 && relativeWidth < 0.85, 'slim central shield stays inside the narrower dark surround')
      assert.ok(glassBounds.max.y-glassBounds.min.y<1.34,'central windshield retains the slimmer width')
      const colour=cab.getObjectByName('d-cab-livery')
      assert.ok(area(colour)/area(mask)>0.5,'line colour covers a broad surround rather than a thin edge')
      colour.geometry.computeBoundingBox()
      assert.ok(colour.geometry.boundingBox.min.z<1.55,'coloured surround reaches down the front of the nose')
      assert.ok(area(glass) / area(mask) > 0.15, 'the shorter shield keeps a substantial glazed area')
      const quarterWindows = cab.children.filter(o => o.name === 'd-cab-quarter-window-glass')
      assert.equal(quarterWindows.length, 2, 'a tapered quarter window sits on each shoulder')
      const housings = cab.children.filter(o => o.name === 'd-cab-lamp-housing')
      assert.equal(housings.length, 2)
      for (const side of [-1, 1]) {
        const bounds = part => new THREE.Box3().setFromBufferAttribute(part.geometry.attributes.position)
        const pane = quarterWindows.map(bounds).find(box => Math.sign(box.min.y) === side)
        const housing = housings.map(bounds).find(box => Math.sign(box.min.y) === side)
        assert.ok(pane.max.x < -.9 && pane.min.x < -2.5, 'quarter glass sweeps back past the lamps')
        assert.ok(pane.max.z > housing.max.z, 'the quarter glass reaches above the lamp housing')
        assert.ok(housing.max.z - housing.min.z > .30, 'the lamp follows the steep shoulder')
      }
      assert.equal(cab.children.filter(o => o.name.startsWith('d-crew-door')).length, 0, 'no extra cab door beyond the passenger door run')
      assert.ok(cab.getObjectByName('d-cab-coupler-cover-seam'))
      assert.ok(cab.getObjectByName('d-cab-coupler-cover-split'))
      assert.ok(cab.getObjectByName('d-cab-roof-hatch-seam'))
      for (const z of [0.55,2.9,3.21]) {
        const edges=[]
        for (const offset of [-0.001,0.001]) {
          const origin=cab.localToWorld(new THREE.Vector3(-STOCK.D.cabLength+offset,5,z))
          const direction=new THREE.Vector3(0,-1,0).transformDirection(cab.matrixWorld)
          const hit=new THREE.Raycaster(origin,direction).intersectObject(root,true)[0]
          assert.ok(hit,'both sides of the cab/car seam are enclosed')
          edges.push(cab.worldToLocal(hit.point).y)
        }
        assert.ok(Math.abs(edges[0]-edges[1])<0.002,`cab and car shoulder edges coincide at height ${z}`)
        if (z===3.21) assert.ok(edges[1]<1.10,'rounded roof shoulders retreat inward instead of retaining the square crown')
        if (z===0.55) assert.ok(edges[1]<1.35,'rounded lower car corners follow the head silhouette')
      }
      // Compare the actual rear loft vertices to the adjoining car shoulder,
      // rather than just checking the cab's overall bounding box.
      const p = shell.geometry.attributes.position
      const n = shell.geometry.attributes.normal
      const quarterHit = new THREE.Raycaster(cab.localToWorld(new THREE.Vector3(-STOCK.D.cabLength / 4, 0, 5)), new THREE.Vector3(0, 0, -1)).intersectObject(glass)[0]
      assert.ok(quarterHit && Math.abs(quarterHit.point.z - 2.4137683 - .023) < 0.015, 'original long nose crown is preserved at the quarter-length landmark')
      let skirtMinZ = Infinity
      const back = []
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getX(i) + STOCK.D.cabLength / 2) < .2) skirtMinZ = Math.min(skirtMinZ, p.getZ(i))
        if (Math.abs(p.getX(i) + STOCK.D.cabLength) < 1e-5) back.push([p.getY(i), p.getZ(i)])
        if (Math.abs(p.getX(i)) < 1e-6) {
          assert.ok(n.getX(i) > 0.99, 'rounded pole normals meet smoothly without triangular shading seams')
          assert.ok(p.getZ(i) > 0.7 && p.getZ(i) < 0.85, 'nose tip is low rather than a raised bulb')
        }
      }
      assert.ok(skirtMinZ < 0.55, 'lower side skirt stays down near the car sill')
      assert.ok(Math.abs(Math.max(...back.map(v => v[1])) - 3.25) < 1e-5)
      const trim = cab.getObjectByName('d-cab-gold-trim').geometry.attributes.position
      assert.ok(Math.min(...Array.from({length:129},(_,i)=>trim.getZ(48*129+i))) + 0.45 < trim.getZ(48*129+64), 'trim curves from the lower nose back over the crown')
      const paintEdge = Array.from({length:129},(_,i)=>new THREE.Vector2(trim.getX(i),trim.getY(i)))
      const trimEdge = Array.from({length:129},(_,i)=>new THREE.Vector2(trim.getX(48*129+i),trim.getY(48*129+i)))
      const maskEdge = Array.from({length:129},(_,i)=>dCabPaintAt(i / 128 * Math.PI * 2, D_CAB_MASK_INSET))
      const maskPos = mask.geometry.attributes.position
      for (const [outline, offset] of [[trimEdge, .025], [maskEdge, -.33]]) {
        const size = new THREE.Box2().setFromPoints(outline).getSize(new THREE.Vector2())
        assert.ok(size.x / size.y > 1.4,'surround remains elongated along the original nose')
        assert.ok(outline[0].distanceTo(outline[128]) < 1e-5, 'the offset closes smoothly around the rear')
        for (let i = 1; i < 128; i++) {
          const delta = outline[i].clone().sub(paintEdge[i])
          const chord = paintEdge[i + 1].clone().sub(paintEdge[i - 1]).normalize()
          assert.ok(Math.abs(delta.length() - Math.abs(offset)) < 1e-5, 'paint offsets keep constant width')
          assert.ok(Math.abs(delta.dot(chord)) < 1e-5 && delta.cross(chord) * offset > 0, 'paint edges are parallel offsets')
        }
      }
      for (const i of [0, 32, 64, 96]) {
        let nearest = Infinity
        for (let v = 0; v < maskPos.count; v++) nearest = Math.min(nearest, Math.hypot(maskPos.getX(v) - maskEdge[i].x, maskPos.getY(v) - maskEdge[i].y))
        assert.ok(nearest < 1e-5, 'clipped mask retains its outer boundary vertices')
      }
      assert.equal(cab.getObjectByName('d-cab-rear-livery'),undefined,'no broad rectangular rear colour patch')
      const carShoulder = parts.find(o => o.name === 'd-car-shoulder')
      carShoulder.geometry.computeBoundingBox()
      assert.ok(Math.abs(carShoulder.geometry.boundingBox.max.z - Math.max(...back.map(v => v[1]))) < 1e-5, 'cab and carriage crowns meet at the same height')
      for (const y of [-0.50, 0.50]) assert.ok(back.some(v => Math.abs(v[0] - y) < 1e-5 && Math.abs(v[1] - 3.25) < 1e-5), 'narrow crown and rounded shoulders share the car section')
    }
    assert.ok(cabs[0].getObjectByName('d-headlight'))
    assert.ok(cabs[1].getObjectByName('d-taillight-chevron'))
    const roof=parts.find(o=>o.name==='d-car-roof')
    roof.geometry.computeBoundingBox()
    assert.ok(roof.geometry.boundingBox.max.y-roof.geometry.boundingBox.min.y<1.1,'flat roof strip is narrow between the broad curved shoulders')
    assert.ok(root.getObjectByName('d-transverse-seat'))
    assert.ok(root.getObjectByName('cabin-bench'))
    const gangways = parts.filter(o => o.name === 'd-intercar-gangway')
    assert.equal(gangways.length, 7)
    root.updateMatrixWorld(true)
    for (let c = 1; c < 8; c++) {
      const x = c * STOCK.D.length - total / 2
      const sideRay = new THREE.Raycaster(new THREE.Vector3(x, -5, 2), new THREE.Vector3(0, 1, 0))
      const topRay = new THREE.Raycaster(new THREE.Vector3(x, 0, 5), new THREE.Vector3(0, 0, -1))
      assert.ok(sideRay.intersectObjects(gangways).length, 'bellows close the view through each car gap')
      assert.ok(topRay.intersectObjects(gangways).length, 'gangway also encloses the roof gap')
    }
    const corners=parts.filter(o=>o.name==='d-door-upper-corner-infill')
    assert.equal(corners.length,doorCentres({stock:'D',cars:8}).length*4,'stationary upper corners cover both jambs on both sides')
    const crewX = Math.min(...parts.filter(o=>o.name==='d-crew-door').map(o=>new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).x))
    const passengerX = doorCentres({stock:'D',cars:8})[1]
    for (const x of [crewX, passengerX]) for (const side of [-1,1]) for (const jamb of [-1,1]) {
      const width=x===crewX ? STOCK.D.singleEndDoorWidth : STOCK.D.doorWidth
      const ray=new THREE.Raycaster(new THREE.Vector3(x+jamb*(width/2-0.025),side*5,2.61),new THREE.Vector3(0,-side,0))
      assert.ok(ray.intersectObjects(corners).length,'no uncovered top corner beside single or paired doors')
    }
    for (const cab of cabs) {
      assert.equal(cab.children.filter(o=>o.name==='d-cab-side-black-taper').length,2)
      for (const [cabName,carName,columns] of [
        ['d-cab-side-black-taper','d-car-window-surround',24],
        ['d-cab-side-livery-sweep','d-car-livery',8],
        ['d-cab-side-gold-sweep','d-car-gold-line',8],
      ]) for (const part of cab.children.filter(o=>o.name===cabName)) for (const index of [0,columns]) {
        const endpoint=part.localToWorld(new THREE.Vector3().fromBufferAttribute(part.geometry.attributes.position,index))
        let gap=Infinity
        for (const car of parts.filter(o=>o.name===carName)) {
          const p=car.geometry.attributes.position
          for (let i=0;i<p.count;i++) {
            const point=car.localToWorld(new THREE.Vector3().fromBufferAttribute(p,i))
            gap=Math.min(gap,point.distanceTo(endpoint))
          }
        }
        assert.ok(gap<0.00001,`${cabName} meets the carriage band without a step (${gap})`)
      }
      const colour=cab.getObjectByName('d-cab-livery')
      colour.geometry.computeBoundingBox()
      assert.ok(colour.geometry.boundingBox.min.x<-4.5,'upper colour extends back to the car joint')
      for (const name of ['d-cab-side-livery-sweep','d-cab-side-gold-sweep']) for (const part of cab.children.filter(o=>o.name===name)) {
        part.geometry.computeBoundingBox()
        assert.ok(part.geometry.boundingBox.min.z<0.6,'lower bands sweep into the skirt')
      }
    }
    const leaves = root.userData.doors
    assert.equal(leaves.length, doorCentres({stock:'D', cars:8}).length * 4 - 8, 'only paired passenger doors move at stops')
    assert.equal(parts.filter(o=>o.name==='d-crew-door').length,4,'crew access on both sides of both ends')
    for (const window of parts.filter(o=>o.name==='d-car-window')) {
      window.geometry.computeBoundingBox()
      const box=window.geometry.boundingBox
      assert.ok(box.max.x-box.min.x<0.8 && box.max.z-box.min.z<0.55,'small passenger panes sit within the black band')
    }
    for (const leaf of leaves) {
      assert.equal(leaf.name, 'd-passenger-double-door')
      const pane = leaf.getObjectByName('train-door-window')
      assert.ok(pane)
      pane.geometry.computeBoundingBox()
      const box = pane.geometry.boundingBox
      assert.ok(box.max.x - box.min.x < 0.30 && box.max.z - box.min.z > 1.1, 'every passenger door uses the tall narrow capsule window')
    }
    setDoorsSides(root, 1, 0)
    for (const leaf of leaves) {
      const side = leaf.userData.side
      assert.ok(Math.abs(leaf.position.y - leaf.userData.closedY - (side > 0 ? 0.09 : 0)) < 1e-8)
      assert.equal(leaf.position.x,leaf.userData.closedX+(side>0?leaf.userData.openSign*leaf.userData.travel:0),'paired leaves slide apart while the opposite bank stays shut')
    }
    setDoorsSides(root, 0, 0)
    for (const leaf of leaves) assert.equal(leaf.position.y, leaf.userData.closedY)
  } finally {
    if (root) { disposeObject(root); root.userData.ownedMats.forEach(m => m.dispose()) }
    if (mats) disposeModelMaterials(mats)
    globalThis.document = previous
  }
})
function surfaces(root) {
  const out = []
  root.traverseVisible(o => { if (o.isMesh && o.layers.isEnabled(0)) out.push(o) })
  return out
}
function matrixClose(a, b) { a.elements.forEach((v, i) => assert.ok(Math.abs(v - b.elements[i]) < 1e-5, `matrix ${i}`)) }

function renderedTriangles(root) {
  let count = 0
  root.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.layers.isEnabled(0)) return
    if (mesh.isBatchedMesh) for (let i = 0; i < mesh.instanceCount; i++) count += mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i)).count / 3
    else count += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3 * (mesh.isInstancedMesh ? mesh.count : 1)
  })
  return count
}

test('profiling preserves reviewed passenger pools across legacy and explicit age metadata', () => {
  assert.equal(passengerEligible({ bag: false, hair: 'short' }, 'child'), true)
  assert.equal(passengerEligible({ bag: true, hair: 'short' }, 'child'), false)
  assert.equal(passengerEligible({ bag: false, hair: 'bald' }, 'child'), false)
  assert.equal(passengerEligible({ bag: true, hair: 'bald' }, 'adult'), true)
  assert.equal(passengerEligible({ bag: false, hair: 'short', adultEligible: false }, 'adult'), false)
  assert.equal(passengerEligible({ bag: true, hair: 'short', childEligible: true }, 'child'), true)
})

test('reflection baking retains FrontSide ray hits and winding for mirrored seats', () => {
  const source = new THREE.BoxGeometry(2, 3, 4)
  const transform = new THREE.Matrix4().makeScale(1, -1, 1)
  const geometry = bakedGeometry(source, transform)
  const original = new THREE.Mesh(source, new THREE.MeshBasicMaterial()); original.scale.y = -1
  const batch = new THREE.Mesh(geometry, original.material)
  original.updateMatrixWorld(); batch.updateMatrixWorld()
  const ray = new THREE.Raycaster(new THREE.Vector3(0, -5, 0), new THREE.Vector3(0, 1, 0))
  assert.equal(ray.intersectObject(original)[0].distance, ray.intersectObject(batch)[0].distance, 'outside face remains reachable rather than becoming back-facing')
  assert.equal(geometry.getAttribute('position').count, source.index.count, 'all triangles survive')
  source.dispose(); geometry.dispose(); original.material.dispose()
})

test('real train batches preserve both door banks, moving glass, and train-local transforms', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  let mats, root
  try {
    mats = createModelMaterials()
    root = buildTrain(mats, { x: 10, y: 20, z: -15.5, cars: 4, stock: 'B', doorsOpen: false, colour: '#336699', dirSign: 1, yaw: Math.PI / 2 })
    const before = surfaces(root).length
    const leaves = root.userData.doors.slice()
    batchTrainStatic(root)
    batchTrainDoors(root); batchTrainTransparent(root)
    assert.ok(surfaces(root).length < before / 3 && surfaces(root).length <= 80, 'most repeated train parts collapse across nested refit groups')
    assert.deepEqual(root.userData.doors, leaves, 'door rigs keep their original references')
    assert.ok(root.userData.trainDoorBatches.length >= 2, 'frames and kick plates both instance')
    const glass = root.userData.trainGlassBatches.find(b => b.sources.some(s => s.name === 'train-door-window'))
    assert.ok(glass); assert.equal(glass.mesh.sortObjects, true, 'transparent surfaces keep depth sorting')
    for (const [plus, minus] of [[1, 0], [0, 1], [0.3, 0.8], [0, 0]]) {
      setDoorsSides(root, plus, minus)
      root.updateWorldMatrix(true, true)
      const inverse = root.matrixWorld.clone().invert(), matrix = new THREE.Matrix4()
      for (const batch of root.userData.trainDoorBatches) for (let i = 0; i < batch.sources.length; i++) {
        batch.mesh.getMatrixAt(i, matrix)
        matrixClose(matrix, inverse.clone().multiply(batch.sources[i].matrixWorld))
      }
      for (let i = 0; i < glass.sources.length; i++) {
        glass.mesh.getMatrixAt(i, matrix)
        matrixClose(matrix, inverse.clone().multiply(glass.sources[i].matrixWorld))
      }
      for (const leaf of leaves) assert.equal(leaf.position.x, leaf.userData.closedX + leaf.userData.openSign * leaf.userData.travel * trainDoorMotion(leaf.userData.side >= 0 ? plus : minus).slide)
    }
    let released = 0
    for (const mesh of surfaces(root)) if (mesh.isBatchedMesh || mesh.isInstancedMesh) mesh.addEventListener('dispose', () => released++)
    const expected = surfaces(root).filter(m => m.isBatchedMesh || m.isInstancedMesh).length
    disposeObject(root); root = null
    assert.equal(released, expected, 'instance buffers and batched matrix textures are released with the consist')
  } finally { if (root) disposeObject(root); if (mats) disposeModelMaterials(mats); globalThis.document = previous }
})

test('all stock classes retain geometry and door poses in all track rotations', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  let mats
  try {
    mats = createModelMaterials()
    for (const stock of STOCK_CLASSES) for (const yaw of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const root = buildTrain(mats, { x: -50, y: 20, z: -7.5, cars: 2, stock, doorsOpen: false, colour: '#336699', dirSign: -1, yaw })
      try {
        const triangles = renderedTriangles(root), before = new THREE.Box3().setFromObject(root)
        batchTrainStatic(root); batchTrainDoors(root); batchTrainTransparent(root)
        assert.ok(surfaces(root).length <= 80, `${stock}/${yaw}: cross-group static batching bounds draw calls (${surfaces(root).length})`)
        assert.equal(renderedTriangles(root), triangles, `${stock}/${yaw}: fewer draws must not remove or duplicate triangles`)
        const after = new THREE.Box3().setFromObject(root)
        assert.ok(before.min.distanceTo(after.min) < 1e-5 && before.max.distanceTo(after.max) < 1e-5, 'rounded body/cabs stay in their original world-space envelope')
        for (const [plus, minus] of [[0.25, 0.75], [1, 0], [0, 1]]) {
          setDoorsSides(root, plus, minus); root.updateWorldMatrix(true, true)
          const inverse = root.matrixWorld.clone().invert(), matrix = new THREE.Matrix4()
          for (const batch of [...root.userData.trainDoorBatches, ...root.userData.trainGlassBatches]) for (let i = 0; i < batch.sources.length; i++) {
            batch.mesh.getMatrixAt(i, matrix); matrixClose(matrix, inverse.clone().multiply(batch.sources[i].matrixWorld))
          }
        }
      } finally { disposeObject(root); root.userData.ownedMats.forEach(m => m.dispose()) }
    }
  } finally { if (mats) disposeModelMaterials(mats); globalThis.document = previous }
})

test('actual train system holds paused/hidden door buffers and evicts their GPU resources', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  let mats, trains
  try {
    mats = createModelMaterials()
    const ctx = { scene: new THREE.Scene(), modelMats: mats, levelBase: 0, lastStateTime: 1000, stateIntervalMs: 1000 }
    trains = new TrainSystem(ctx); trains.level = { applyGroupLevel(root) { root.visible = true } }
    const pose = new Float32Array([0, 0, -15.5, 2, 1, 1, 0x336699, 1, 0, 1])
    trains.setTrains(pose); const root = trains.trainGroup.children[0]
    trains.updateTrains(2000, 1)
    const attributes = root.userData.trainDoorBatches.map(b => b.mesh.instanceMatrix), versions = attributes.map(a => a.version)
    const poses = attributes.map(a => a.array.slice())
    trains.setPlaying(false); trains.updateTrains(4000, 100)
    assert.deepEqual(attributes.map(a => a.version), versions, 'paused doors make no buffer uploads')
    attributes.forEach((a, i) => assert.deepEqual(a.array, poses[i]))
    root.visible = false; trains.setPlaying(true); trains.updateTrains(5000, 1)
    assert.deepEqual(attributes.map(a => a.version), versions, 'hidden train visuals hold their buffers')
    root.visible = true; trains.updateTrains(6000, 1)
    assert.ok(attributes.some((a, i) => a.version > versions[i]), 'visible doors resume towards the commanded bank')
    let released = 0, expected = 0
    root.traverse(o => { if (o.isInstancedMesh || o.isBatchedMesh) { expected++; o.addEventListener('dispose', () => released++) } })
    for (let i = 0; i < 5; i++) trains.setTrains(new Float32Array())
    assert.equal(root.visible, false)
    trains.setTrains(pose)
    assert.equal(trains.trainGroup.children[0], root, 'the next service reuses the same consist and GPU allocations')
    for (let index = 0; index < 9; index++) {
      // Colour, yaw and door sides reuse geometry. Different stock/power pairs
      // still need separate models and exercise bounded GPU eviction.
      const other = pose.slice(); other[3] = 1; other[4] = Math.floor(index/2); other[9] = (index%2 ? 4 : 0) | 1
      trains.setTrains(other)
    }
    assert.equal(trains.trainGroup.children.length, 9, 'one active train plus eight dormant configurations bounds the cache')
    assert.equal(released, expected, 'evicting the least recently used consist releases every instance buffer and batch texture')
    trains.setTrains(pose); trains.setDrawBatching(false)
    assert.equal(trains.trainGroup.children[0].userData.trainDoorBatches, undefined, 'profiling ablation creates the original door rendering')
    trains.setDrawBatching(true); assert.ok(trains.trainGroup.children[0].userData.trainDoorBatches.length)
  } finally { trains?.dispose(); if (mats) disposeModelMaterials(mats); globalThis.document = previous }
})

function equipment(x, id, geometry, material, type = 'bench') {
  const group = new THREE.Group(); group.position.x = x
  group.userData = { moduleId: id, moduleType: type, levelZs: [0] }
  group.add(new THREE.Mesh(geometry, material)); return group
}

test('equipment batch size follows quality and keeps source picking and local allocations', () => {
  const modules = new THREE.Group(), material = new THREE.MeshBasicMaterial()
  for (const [x, id] of [[0, 'a'], [3, 'b'], [32, 'c'], [35, 'd'], [64, 'e'], [67, 'f']]) modules.add(equipment(x, id, new THREE.BoxGeometry(), material))
  const batches = new EquipmentBatches()
  try {
    batches.sync(modules)
    assert.equal(batches.root.children.length, 3, 'High keeps separate 16 m buckets')
    assert.ok(batches.root.children.every(m => m.isInstancedMesh), 'identical models share their vertex buffer')
    const far = batches.root.children.find(m => m.boundingBox.min.x > 60)
    const ray = new THREE.Raycaster(new THREE.Vector3(0, -5, 0), new THREE.Vector3(0, 1, 0)); ray.layers.enable(BATCH_SOURCE_LAYER)
    assert.equal(ray.intersectObjects(modules.children, true)[0].object.parent.userData.moduleId, 'a', 'picking still resolves the source module')
    modules.children[0].position.x = 1
    batches.sync(modules)
    assert.ok(batches.root.children.includes(far), 'editing a near bucket preserves the far allocation')
    modules.children[4].visible = modules.children[5].visible = false
    batches.sync(modules)
    assert.equal(batches.root.children.length, 2, 'hidden equipment submits no batch')
    modules.children[4].visible = modules.children[5].visible = true
    batches.sync(modules); assert.equal(batches.root.children.length, 3, 'showing a storey restores its equipment')
    batches.graphicsQuality = 'low'; batches.sync(modules)
    assert.equal(batches.root.children.length, 2, 'Low joins adjacent 16 m regions inside a 64 m bucket')
    batches.graphicsQuality = 'high'; batches.sync(modules)
    assert.equal(batches.root.children.length, 3, 'returning to High restores finer buckets')
  } finally { batches.clear(); modules.traverse(o => { if (o.isMesh) o.geometry.dispose() }); material.dispose() }
})

test('equipment merge retains mirrored geometry, material boundaries and preview visibility', () => {
  const modules = new THREE.Group(), material = new THREE.MeshBasicMaterial(), batches = new EquipmentBatches()
  modules.add(equipment(0, 'a', new THREE.BoxGeometry(), material, 'fence'))
  modules.add(equipment(2, 'b', new THREE.BoxGeometry(2, 1, 1), material, 'fence'))
  modules.children[1].scale.y = -1
  try {
    batches.sync(modules)
    assert.equal(batches.root.children.length, 1)
    assert.equal(batches.root.children[0].geometry.getAttribute('position').count, 72, '24 box triangles retain their transformed winding')
    modules.children.forEach(g => g.visible = false); batches.sync(modules)
    assert.equal(batches.root.children.length, 0, 'committed fences disappear while the drag preview owns their drawing')
    modules.children.forEach(g => g.visible = true); batches.sync(modules)
    material.transparent = true; material.opacity = 0.35; batches.sync(modules)
    assert.equal(batches.root.children[0].isBatchedMesh, true, 'ghosted equipment keeps per-surface sorting')
  } finally { batches.clear(); modules.traverse(o => { if (o.isMesh) o.geometry.dispose() }); material.dispose() }
})

test('panel atlas retains full resolution, correct UV orientation and live screen repaints', () => {
  const previous = globalThis.document; globalThis.document = { createElement: canvas }
  const atlas = new PanelAtlas(128), a = canvas(), b = canvas()
  a.width = b.width = 32; a.height = b.height = 16
  const textures = [a, b].map(c => new THREE.CanvasTexture(c))
  const materials = textures.map(map => new THREE.MeshBasicMaterial({ map }))
  try {
    const regions = materials.map(m => atlas.resolve(m))
    assert.equal(regions[0].material, regions[1].material, 'different label textures can share one material')
    assert.equal(regions[0].w * 128, 32, 'label resolution stays 32 pixels wide')
    const geometry = new THREE.PlaneGeometry(); atlasUV(geometry, regions[0])
    const uv = geometry.getAttribute('uv')
    assert.equal(uv.getY(0), regions[0].v + regions[0].h, 'top of the label stays at the top of the atlas slot')
    const page = regions[0].material.map
    const initialVersion = page.version
    atlas.update(); assert.equal(page.version, initialVersion, 'unchanged screens do not re-upload')
    textures[0].needsUpdate = true; atlas.update()
    assert.equal(page.version, initialVersion + 1, 'a countdown repaint reaches the page')
    assert.equal(atlas.resolve(materials[0]).u, regions[0].u, 'repaint does not move a panel UV region')
    atlas.retain(new Set([textures[1]]))
    const version = page.version; textures[0].needsUpdate = true; atlas.update()
    assert.equal(page.version, version, 'deleted screens stop causing atlas uploads')
    const replacement = new THREE.CanvasTexture(a), replacementMaterial = new THREE.MeshBasicMaterial({ map: replacement })
    assert.equal(atlas.resolve(replacementMaterial).u, regions[0].u, 'deleted panel slots recycle instead of growing pages across undo/rebuilds')
    replacement.dispose(); replacementMaterial.dispose()
    geometry.dispose()
  } finally { atlas.dispose(); textures.forEach(t => t.dispose()); materials.forEach(m => m.dispose()); globalThis.document = previous }
})

test('live panel repaints upload one guttered rectangle and retain complete context-restore pixels', () => {
  const previous = globalThis.document
  let ink = 20
  let accent = false
  globalThis.document = { createElement: () => {
    const c = canvas(), g = c.getContext('2d')
    g.getImageData = (x, y, w, h) => {
      const data = new Uint8ClampedArray(w * h * 4)
      for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4
        data.set([accent && row === 3 && col === 5 ? 220 : ink, y + row, x + col, 255], i)
      }
      return { data }
    }
    return c
  } }
  const atlas = new PanelAtlas(128), textures = [], materials = [], copies = []
  const panel = live => {
    const c = canvas(); c.width = 32; c.height = 16
    const t = new THREE.CanvasTexture(c); t.userData.livePanel = live; textures.push(t)
    const m = new THREE.MeshBasicMaterial({ map: t }); materials.push(m)
    return atlas.resolve(m)
  }
  const renderer = { initTexture() {}, copyTextureToTexture(src, dst, region, position) {
    copies.push({ width: src.image.width, height: src.image.height, pixels: src.image.data.slice(), dst, position: position.clone() })
  } }
  try {
    const live = panel(true), fixed = panel(false), page = live.material.map
    assert.ok(page.isDataTexture)
    assert.ok(fixed.material.map.isCanvasTexture, 'static labels keep their canvas pages')
    assert.notEqual(page, fixed.material.map, 'live panels never invalidate a static page')
    assert.equal(page.flipY, false)
    const x = live.u * 128 - 2, y = live.v * 128 - 2, width = 36, height = 20
    const version = page.version, fixedVersion = fixed.material.map.version
    atlas.update(renderer); assert.equal(copies.length, 0)
    ink = 70; textures[0].needsUpdate = true; atlas.update(renderer)
    assert.equal(copies.length, 1)
    const copy = copies[0]
    assert.deepEqual([copy.width, copy.height], [width, height])
    assert.deepEqual(copy.position.toArray(), [x, y], 'destination uses bottom-left WebGL coordinates')
    assert.equal(copy.pixels.length, width * height * 4, 'upload is bounded by the panel, not the atlas area')
    for (let row = 0; row < height; row++) {
      const offset = ((y + row) * 128 + x) * 4
      assert.deepEqual(page.image.data.slice(offset, offset + width * 4), copy.pixels.slice(row * width * 4, (row + 1) * width * 4))
    }
    assert.deepEqual(Array.from(copy.pixels.slice(0, 4)), [70, 19, 0, 255], 'canvas bottom row becomes the first GPU row')
    assert.equal(page.version, version, 'live update never schedules a full-page upload')
    assert.equal(fixed.material.map.version, fixedVersion)
    accent = true; textures[0].needsUpdate = true; atlas.update(renderer)
    assert.equal(copies.length, 2)
    assert.deepEqual([copies[1].width, copies[1].height], [1, 1], 'a localized repaint transfers only changed pixels')
    assert.deepEqual(copies[1].position.toArray(), [x + 5, y + height - 4])
    const accentOffset = ((y + height - 4) * 128 + x + 5) * 4
    assert.equal(page.image.data[accentOffset], 220, 'context restoration includes the partial update')
    textures[0].needsUpdate = true; atlas.update(renderer)
    assert.equal(copies.length, 2, 'a repaint with identical pixels uploads nothing')
    atlas.retain(new Set([textures[1]])); textures[0].needsUpdate = true; atlas.update(renderer)
    assert.equal(copies.length, 2, 'removed panels stop updating')
    const replacement = panel(true)
    assert.equal(replacement.u, live.u); assert.equal(replacement.v, live.v)
    ink = 90; textures[2].needsUpdate = true; atlas.update()
    assert.ok(page.version > version, 'headless/structural fallback retains a complete upload')
    const other = panel(true)
    ink = 100
    textures[2].needsUpdate = true; textures[3].needsUpdate = true
    const start = copies.length
    atlas.update(renderer)
    assert.equal(copies.length, start + 1, 'simultaneous screen changes upload one panel per frame')
    assert.equal(atlas.pendingUpdates, true, 'paused renderer can request another frame')
    textures[2].needsUpdate = true; textures[3].needsUpdate = true; ink = 110
    atlas.update(renderer)
    assert.equal(copies.length, start + 2)
    assert.equal(copies.at(-1).position.x, other.u * 128 - 2, 'a repeatedly changing first panel cannot starve its neighbour')
    assert.equal(copies.at(-1).pixels[0], 110, 'queued work reads the newest pixels')
    atlas.update(renderer)
    assert.equal(atlas.pendingUpdates, false)
    textures[2].needsUpdate = true; textures[3].needsUpdate = true; atlas.update(renderer)
    atlas.retain(new Set([textures[2]]))
    assert.equal(atlas.pendingUpdates, false, 'removal cancels queued updates')
  } finally {
    atlas.dispose(); textures.forEach(t => t.dispose()); materials.forEach(m => m.dispose()); globalThis.document = previous
  }
})

test('equipment batching leaves door, wing, clock and cabin descendants live', () => {
  const modules = new THREE.Group(), material = new THREE.MeshBasicMaterial(), batches = new EquipmentBatches()
  const root = equipment(0, 'gate', new THREE.BoxGeometry(), material, 'gate')
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), material))
  const wing = new THREE.Group(), moving = new THREE.Mesh(new THREE.BoxGeometry(), material)
  wing.add(moving); root.add(wing); root.userData.wing = wing
  const hand = new THREE.Group(), arm = new THREE.Mesh(new THREE.BoxGeometry(), material)
  hand.add(arm); root.add(hand); root.userData.clockRig = { hour: [hand], minute: [] }
  modules.add(root)
  try {
    batches.sync(modules)
    assert.equal(batches.root.children.length, 1, 'static cabinet parts can share a draw')
    assert.equal(moving.layers.mask, 1); assert.equal(arm.layers.mask, 1, 'animated descendants keep their own draw')
    wing.scale.x = 0.1; hand.rotation.y = 1
    assert.equal(moving.parent, wing); assert.equal(arm.parent, hand, 'the actual pivots still own the visible surfaces')
  } finally { batches.clear(); modules.traverse(o => { if (o.isMesh) o.geometry.dispose() }); material.dispose() }
})

test('recycled atlas slots invalidate baked sign UVs without changing source geometry', () => {
  for (const cached of [false, true]) {
    const previous = globalThis.document; globalThis.document = { createElement: canvas }
    const modules = new THREE.Group(), batches = new EquipmentBatches()
    const image = canvas(); image.width = 32; image.height = 16
    const source = new THREE.CanvasTexture(image), replacement = new THREE.CanvasTexture(image)
    const material = new THREE.MeshBasicMaterial({ map: source })
    const otherMaterial = new THREE.MeshBasicMaterial({ map: replacement })
    const root = equipment(0, 'original-sign', new THREE.PlaneGeometry(), material, 'sign')
    const copy = equipment(2, 'copied-sign', new THREE.PlaneGeometry(), material, 'sign')
    modules.add(root, copy)
    const sync = () => batches.sync(modules, cached ? 'same-view' : undefined,
      cached ? 'same-generation' : undefined, cached ? 'prepared-view' : undefined)
    try {
      sync()
      const before = batches.root.children[0]
      const oldUV = [...before.geometry.getAttribute('uv').array]
      // Recycle the former slot for another panel, then bring this source back.
      // Its mesh, geometry and transform stay identical; only its atlas UVs move.
      batches.atlas.retain(new Set())
      const otherRegion = batches.atlas.resolve(otherMaterial)
      const region = batches.atlas.resolve(material)
      assert.notEqual(region.u, otherRegion.u)
      sync()
      const after = batches.root.children[0]
      assert.notEqual(after, before, 'the old UV geometry cannot be reused')
      assert.notDeepEqual([...after.geometry.getAttribute('uv').array], oldUV)
      const expected = root.children[0].geometry.toNonIndexed(); atlasUV(expected, region)
      const expectedUV = [...expected.getAttribute('uv').array]
      assert.deepEqual([...after.geometry.getAttribute('uv').array], [...expectedUV, ...expectedUV])
      expected.dispose()
      sync()
      assert.equal(batches.root.children[0], after, 'an unchanged atlas mapping retains its allocation')
    } finally {
      batches.clear(); root.children[0].geometry.dispose(); copy.children[0].geometry.dispose(); material.dispose(); otherMaterial.dispose()
      source.dispose(); replacement.dispose(); globalThis.document = previous
    }
  }
})
