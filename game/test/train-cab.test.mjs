import test from 'node:test'
import { readFileSync } from 'node:fs'
import { blenderTrainStore, tryBuildBlenderTrain } from '../src/render/blenderTrains.ts'
import { driverStopProgress, poseTrainDriver, trainDriver } from '../src/render/stationStaffView.ts'
import { CREW_RETURN_SHARE, CREW_SEAT_FORWARD } from '../src/render/driverMotion.ts'
import { TRAIN_BERTH_HOLD, TRAIN_DEPART_HOLD } from '../src/sim/constants.ts'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import * as D_PROFILE from '../src/render/models/pieces/DTrainShell.ts'
import { carShellAt, curveCarDoor } from '../src/render/models/pieces/CarShellProfile.ts'
import { cabSkinGeometry } from '../src/render/models/pieces/CabSkin.ts'
import { cabShellGeometry } from '../src/render/models/pieces/TrainShell.ts'
import { buildCab } from '../src/render/models/pieces/CabModel.ts'
import { aCabPaintRegions } from '../src/render/models/pieces/ACabFace.ts'
import { bCabPaintRegions } from '../src/render/models/pieces/BCabFace.ts'
import { cCabPaintRegions } from '../src/render/models/pieces/CCabFace.ts'
import { lCabPaintRegions } from '../src/render/models/pieces/LCabFace.ts'
import { dCabSweepAt } from '../src/render/models/pieces/DTrainCabFace.ts'
import { buildStreamlinedCab } from '../src/render/models/pieces/StreamlinedCab.ts'
import { createTrainCabinRefit } from '../src/render/models/pieces/TrainCabinRefit.ts'
import { buildTrain, createModelMaterials, deriveCabAccentColour, disposeModelMaterials, disposeObject, setDoorsSides } from '../src/render/models.ts'
import { withModelDetail } from '../src/render/models/tierGeometry.ts'
import { STOCK, STOCK_CLASSES, trainScaleForStorey } from '../src/sim/stock.ts'
import { psdEndTrim } from '../src/sim/track.ts'
import { PSD_FULL_DOOR_WIDTH_SCALE } from '../src/sim/constants.ts'
import { trackPieceForLine } from '../src/build/rail.ts'
import { referenceStation, EXAMPLE_STATION_IDS } from '../src/data/reference-station.ts'
import { FORMATION_OPTIONS } from '../src/sim/headway.ts'
import { stubCanvas } from './support/stub-canvas.mjs'
function withKit(run) {
  const previous = globalThis.document
  globalThis.document = {createElement(){const c={width:0,height:0};const {g}=stubCanvas();g.canvas=c;c.getContext=()=>g;return c}}
  const mats=createModelMaterials()
  try {run(mats)} finally {disposeModelMaterials(mats);globalThis.document=previous}
}

test('the Blender driver follows the exported cushion behind the A wiper in both directions', t => {
  // Read just the GLB hierarchy. No browser or Draco workers are needed for the seat anchor.
  t.mock.method(blenderTrainStore, 'canFetchInBrowser', () => true)
  t.mock.method(blenderTrainStore, 'hasConsistParts', () => true)
  t.mock.method(blenderTrainStore, 'getPart', (tier, slug) => {
    const root = new THREE.Group()
    if (slug === 'train-a-cab-lead') {
      const glb = readFileSync(new URL(`../public/trains/${tier}/${slug}.glb`, import.meta.url))
      const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))
      const node = new THREE.Group()
      node.userData = doc.nodes[doc.scenes[doc.scene].nodes[0]].extras
      root.add(node)
    }
    return { root, slug }
  })
  withKit(mats => {
    for (const detail of ['high', 'balanced', 'low']) for (const dirSign of [-1, 1]) {
      const train = tryBuildBlenderTrain(mats, {
        x: 0, y: 0, z: 0, yaw: 0, colour: '#cc9944', cars: 2, stock: 'A', dirSign, detail,
      })
      const cab = train.getObjectByName('driver-cab-interior')
      const position = cab.localToWorld(cab.userData.driverSeat.position.clone())
      const expected = new THREE.Vector3(dirSign * 22.47, -dirSign * .745, .62)
      assert.ok(position.distanceTo(expected) < .001, `${detail} ${dirSign} driver at ${position.toArray()}`)
      disposeObject(train)
    }
  })
})

test('crew panels and driver follow the stop clock independently of the passenger banks', t => {
  t.mock.method(blenderTrainStore, 'canFetchInBrowser', () => true)
  t.mock.method(blenderTrainStore, 'hasConsistParts', () => true)
  t.mock.method(blenderTrainStore, 'getPart', (tier, slug) => {
    const root = new THREE.Group()
    if (slug.endsWith('-cab-lead') || slug.endsWith('-cab-trail')) {
      const glb = readFileSync(new URL(`../public/trains/${tier}/${slug}.glb`, import.meta.url))
      const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))
      const part = new THREE.Group()
      part.userData = doc.nodes[doc.scenes[doc.scene].nodes[0]].extras
      root.add(part)
      for (const n of doc.nodes.filter(n => n.name.startsWith('metro-crew-door-') || n.extras?.metro_crew_only)) {
        const bounds = doc.accessors[doc.meshes[n.mesh].primitives[0].attributes.POSITION]
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.Float32BufferAttribute([...bounds.min, ...bounds.max], 3))
        const panel = new THREE.Mesh(geo)
        panel.name = n.name
        panel.userData = n.extras ?? {}
        if (n.translation) panel.position.fromArray(n.translation)
        part.add(panel)
      }
    }
    return { root, slug }
  })
  withKit(mats => {
    for (const stock of STOCK_CLASSES) for (const dirSign of [-1, 1]) {
      const group = tryBuildBlenderTrain(mats, {
        x: 0, y: 0, z: 0, yaw: 0, colour: '#087f81', cars: 2, stock, dirSign, detail: 'low',
      })
      const cab = group.getObjectByName('driver-cab-interior')
      const { position, express } = cab.userData.driverSeat
      const driver = trainDriver(position, express, stock, 'low')
      cab.add(driver)
      const spot = position.clone()
      const panels = group.userData.crewPanels
      assert.equal(panels.length, 2)
      const pins = group.getObjectsByProperty('name', 'CrewHingePins')
      assert.equal(pins.length, 4, stock + ' two hinges per cab')
      const mounts = pins.map(pin => pin.getWorldPosition(new THREE.Vector3()))
      for (const point of mounts) {
        assert.ok(mounts.some(other => Math.abs(point.x + other.x) < .002 && Math.abs(point.y - other.y) < .002),
          stock + ' mirrored rear mount')
      }
      const panel = panels[dirSign > 0 ? 0 : 1]
      const opposite = panels.find(p => p !== panel)
      const sample = (phase, seconds) => poseTrainDriver(driver, panel, spot, dirSign,
        driverStopProgress({ phase, seconds }, 0), phase === 'hold')
      const pull = express ? .13 : .08
      // Stage 1-2: driver rises and walks toward the door while the door remains completely closed.
      sample('berth', TRAIN_BERTH_HOLD * .25)
      assert.equal(Math.abs(panel.rotation.z), 0)
      assert.ok(panel.position.equals(panel.userData.closed), `${stock} crew door stays shut until driver reaches it`)
      assert.ok(driver.geometry.getAttribute('passengerPose').getW(0) > 0, `${stock} driver walks toward door`)
      // Stage 3: driver stops in front of the door, reaches out (`door` clip, localTime=1), and unseats then swings the leaf.
      sample('berth', TRAIN_BERTH_HOLD * .48)
      assert.equal(Math.abs(panel.rotation.z), 0)
      assert.ok(Math.abs(panel.position.y - panel.userData.closed.y + dirSign * pull / 2) < 1e-6)
      assert.ok(driver.geometry.getAttribute('passengerActivity').getX(0) < 0, `${stock} driver uses door interaction clip`)
      assert.equal(driver.geometry.getAttribute('passengerActivity').getZ(0), 1)
      const unseating = panel.position.clone()
      sample('berth', TRAIN_BERTH_HOLD * .61)
      assert.ok(driver.geometry.getAttribute('passengerActivity').getX(0) < 0)
      assert.ok(Math.abs(panel.rotation.z) > .5)
      // Stage 4: door is fully open (90°) and driver walks out through the doorway.
      sample('berth', TRAIN_BERTH_HOLD * .81)
      assert.ok(driver.geometry.getAttribute('passengerPose').getW(0) > 0)
      const hinge = panel.userData.hinge
      const fixed = hinge.clone().add(panel.userData.closed)
      fixed.y -= dirSign * pull
      const tip = hinge.clone()
      tip.x += .45
      assert.ok(hinge.clone().applyQuaternion(panel.quaternion).add(panel.position).distanceTo(fixed) < 1e-6)
      assert.ok(Math.abs(tip.applyQuaternion(panel.quaternion).add(panel.position).y) < Math.abs(fixed.y) - .44)
      for (const phase of ['opening', 'dwell', 'closing']) {
        sample(phase, 0)
        assert.ok(cab.localToWorld(spot.clone()).y > STOCK[stock].width / 2)
        assert.ok(Math.abs(spot.x - position.x) < 3)
        assert.equal(driver.geometry.getAttribute('passengerPose').getW(0), 0)
        assert.ok(opposite.position.equals(opposite.userData.closed))
      }
      // Reverse: driver walks back in, interacts with door to swing and reseat it, walks back to seat, then pauses seated before launch.
      const returnDur = TRAIN_DEPART_HOLD * CREW_RETURN_SHARE
      sample('hold', returnDur * .19)
      assert.ok(driver.geometry.getAttribute('passengerPose').getW(0) > 0)
      assert.ok(Math.abs(panel.rotation.z) > 1.5, `${stock} door stays open while driver walks back in`)
      sample('hold', returnDur * .52)
      assert.ok(panel.position.distanceTo(unseating) < 1e-6)
      assert.equal(Math.abs(panel.rotation.z), 0)
      assert.ok(driver.geometry.getAttribute('passengerActivity').getX(0) < 0, `${stock} driver interacts with door while closing`)
      sample('hold', returnDur * .75)
      assert.ok(panel.position.equals(panel.userData.closed), `${stock} door is shut before driver walks back to seat`)
      assert.ok(driver.geometry.getAttribute('passengerPose').getW(0) > 0)
      sample('hold', returnDur)
      assert.ok(spot.distanceTo(new THREE.Vector3(position.x + CREW_SEAT_FORWARD, position.y, position.z)) < 1e-6)
      assert.ok(panel.position.equals(panel.userData.closed))
      assert.equal(Math.abs(panel.rotation.z), 0)
      assert.ok(driver.geometry.getAttribute('passengerActivity').getX(0) < 0)
      sample('hold', TRAIN_DEPART_HOLD)
      assert.ok(spot.distanceTo(new THREE.Vector3(position.x + CREW_SEAT_FORWARD, position.y, position.z)) < 1e-6)
      assert.ok(panel.position.equals(panel.userData.closed))
      disposeObject(group)
    }
  })
})

test('curved door geometry caches exact inputs with independent disposable outputs and bounded eviction',()=>{
  const original=THREE.MathUtils.lerp,material=new THREE.MeshBasicMaterial(),meshes=[]
  let interpolations=0
  THREE.MathUtils.lerp=(...args)=>{interpolations++;return original(...args)}
  const make=(z=1.12345)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(.63,.031,1.91),material)
    mesh.position.z=z;curveCarDoor(mesh,2.812345,1);meshes.push(mesh);return mesh
  }
  try{
    const cold=make();assert.ok(interpolations>0)
    interpolations=0
    const warm=make();assert.equal(interpolations,0,'a repeated part performs no curve interpolation')
    assert.notEqual(cold.geometry,warm.geometry)
    assert.deepEqual(cold.geometry.attributes.position.array,warm.geometry.attributes.position.array)
    const wanted=warm.geometry.attributes.position.array.slice()
    cold.geometry.attributes.position.array.fill(0);cold.geometry.dispose()
    assert.deepEqual(warm.geometry.attributes.position.array,wanted,'editing or disposing another consist cannot damage its geometry')
    for(let i=0;i<70;i++)make(1.12345+i*.001)
    interpolations=0;make();assert.ok(interpolations>0,'old inputs leave the bounded cache')
  }finally{THREE.MathUtils.lerp=original;for(const mesh of meshes)disposeObject(mesh);material.dispose()}
})

test('D Low windshield stays above the coarse crown and solid rubber surround',()=>withKit(mats=>{
 const root=buildTrain(mats,{x:0,y:0,z:0,stock:'D',cars:1,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0,detail:'low'})
 try {
  root.traverse(p=>{if(p.isMesh)assert.equal(p.userData.lowDetailGeometry,undefined)})
  root.updateMatrixWorld(true)
  for(const cab of root.children.filter(p=>p.name==='streamlined-cab')) {
   const glass=cab.getObjectByName('d-cab-windscreen'),positions=glass.geometry.attributes.position
   for(const row of [4,8,12])for(const column of [4,9,14]) {
    const first=(row*18+column)*6,index=glass.geometry.index
    const p=new THREE.Vector3()
    for(let i=0;i<3;i++)p.add(new THREE.Vector3().fromBufferAttribute(positions,index.getX(first+i)))
    p.multiplyScalar(1/3)
    const origin=cab.localToWorld(p.clone().add(new THREE.Vector3(3,0,0)))
    const direction=new THREE.Vector3(-1,0,0).transformDirection(cab.matrixWorld)
    const parts = cab.children.filter(part => !part.name.startsWith('cab-wiper-'))
    const hit=new THREE.Raycaster(origin,direction).intersectObjects(parts)[0]
    assert.equal(hit?.object?.name,glass.name,`Low windshield sample ${row},${column} is unobstructed`)
   }
  }
 } finally {disposeObject(root)}
}))

test('D lamps and accents run parallel to the paint and quarter panes have real openings', () => withKit(mats => {
  const refit = createTrainCabinRefit()
  try {
    for (const head of [false, true]) for (const low of [false, true]) {
      const root = new THREE.Group()
      root.userData.ownedMats = []
      withModelDetail(low ? 'low' : 'high', () => buildStreamlinedCab(root, mats, STOCK.D, 0, 1, head, mats.trainBlue, undefined, refit))
      const cab = root.getObjectByName('streamlined-cab')
      const meshes = cab.children.filter(part => part.isMesh)
      const named = name => meshes.filter(part => part.name === name)
      const markers = named('d-cab-upper-marker-light')
      const projectors = named('d-cab-upper-projector')
      const chevrons = named(head ? 'd-cab-lamp-chevron' : 'd-taillight-chevron')
      const projectorPanels = named(head ? 'd-headlight' : 'd-cab-lower-projector-unlit')
      const glass = named('d-cab-quarter-window-glass')
      const windowSeals = named('d-cab-quarter-window-seal')
      const housings = named('d-cab-lamp-housing')
      const flashes = named('d-cab-accent-band')
      const inserts = named('d-cab-lamp-insert')
      const trim = named('d-cab-gold-trim')[0]
      assert.deepEqual([markers.length, projectors.length, chevrons.length, projectorPanels.length, glass.length], [4, 4, 6, 2, 2])
      assert.ok(markers.every(part => part.material === (head ? mats.headlight : mats.taillight)))
      assert.ok(chevrons.every(part => part.material === (head ? mats.trainSeat : mats.taillight)))
      const lining = cab.getObjectByName('driver-cab-lining')
      const probe = (mesh, fraction = .5) => {
        const { index, attributes: { position } } = mesh.geometry
        const first = Math.floor(index.count / 3 * fraction) * 3
        const centre = new THREE.Vector3(), point = new THREE.Vector3()
        for (let i = 0; i < 3; i++) centre.add(point.fromBufferAttribute(position, index.getX(first + i)))
        return centre.divideScalar(3)
      }
      try {
        {
          root.updateMatrixWorld(true)
          const frontRay = point => new THREE.Raycaster(new THREE.Vector3(5, point.y, point.z), new THREE.Vector3(-1, 0, 0))
          const columnCount = low ? 61 : 129
          const paintPositions = trim.geometry.attributes.position
          const paintEdge = Array.from({ length: columnCount }, (_, i) =>
            new THREE.Vector2(paintPositions.getX(i), paintPositions.getY(i)))
          const distanceToPaint = target => Math.min(...paintEdge.slice(1).map((b, i) => {
            const a = paintEdge[i], segment = b.clone().sub(a)
            const t = THREE.MathUtils.clamp(target.clone().sub(a).dot(segment) / segment.lengthSq(), 0, 1)
            return a.clone().addScaledVector(segment, t).distanceTo(target)
          }))
          for (const [index, housing] of housings.entries()) {
            const flash = flashes[index]
            const lamp = housing.geometry.attributes.position, accent = flash.geometry.attributes.position
            const planVertex = (attribute, i) => new THREE.Vector2(attribute.getX(i), attribute.getY(i))
            for (const rail of [0, 1, 2]) {
              const from = planVertex(accent, accent.count - 3 + rail)
              const to = planVertex(lamp, rail)
              assert.ok(from.distanceTo(to) < 1e-6, 'the whole accent edge meets the lamp housing')
              const approach = from.sub(planVertex(accent, accent.count - 6 + rail)).normalize()
              const departure = planVertex(lamp, rail + 3).sub(to).normalize()
              assert.ok(approach.dot(departure) > .998, 'the gold taper continues through the housing with no kink')
            }
            const insert = inserts[index].geometry.attributes.position
            const projector = projectorPanels[index].geometry.attributes.position
            const frame = windowSeals[index].geometry.attributes.position
            const pane = glass[index].geometry.attributes.position
            const side = Math.sign(lamp.getY(0))
            const frameVertices = Array.from({ length: frame.count }, (_, i) => planVertex(frame, i))
            const gaps = [0, 1, 2].map(rail => {
              const across = rail / 2
              const target = dCabSweepAt(2.388 - .13 * across, .093 + .160 * across)
              target.y *= side
              assert.ok(frameVertices.some(vertex => vertex.distanceTo(target) < 1e-5), 'the frame picks up the lamp end cut')
              return target.distanceTo(planVertex(lamp, lamp.count - 3 + rail))
            })
            assert.ok(gaps.every(gap => gap > .034 && gap < .040), `window and lamp have a narrow, raked joint (${gaps})`)
            assert.ok(Math.max(...gaps) - Math.min(...gaps) < .003, 'the joint stays consistent across both rails')
            const rails = [[accent, 2, .253], [lamp, 0, .093, .5], [lamp, 2, .253], [insert, 0, .109, .5], [insert, 2, .237],
              [projector, 0, .127, .75], [projector, 2, .220], [pane, 0, .108], [pane, 2, .238]]
            for (const [position, rail, wanted, start = 0] of rails) {
              const first = Math.ceil((position.count / 3 - 1) * start) * 3 + rail
              for (let i = first; i < position.count; i += 3) {
                const distance = distanceToPaint(planVertex(position, i))
                assert.ok(Math.abs(distance - wanted) < .0035, 'the long edge follows the paint at a fixed normal offset')
              }
            }
            const projectorFoot = distanceToPaint(planVertex(projector, 0))
            assert.ok(projectorFoot > .168 && projectorFoot < .191, 'the lens follows the narrowing outer rail near the badge')
          }
          for (const part of [...markers, ...projectors, ...chevrons, ...projectorPanels]) {
            const ray = frontRay(probe(part))
            assert.equal(ray.intersectObjects(meshes)[0]?.object, part, `${part.name} reads on ${low ? 'Low' : 'High'}`)
            if (chevrons.includes(part) || projectorPanels.includes(part)) {
              const backing = ray.intersectObjects(housings)[0]
              assert.ok(backing, 'each light stays within its swept housing')
            }
          }
          for (const pane of glass) {
            const wall = meshes.filter(part => part !== pane && !glass.includes(part))
            for (const fraction of [.2, .5, .8]) {
              const point = probe(pane, fraction)
              const ray = new THREE.Raycaster(new THREE.Vector3(point.x, point.y, 5), new THREE.Vector3(0, 0, -1))
              assert.equal(ray.intersectObjects(meshes)[0]?.object, pane, 'quarter glazing faces the exterior')
              const hit = ray.intersectObjects([...wall, lining])[0]
              assert.ok(!hit || hit.point.z < point.z - .5, 'quarter glazing has no opaque shell or lining behind it')
            }
          }
        }
      } finally {
        disposeObject(root)
      }
    }
  } finally {
    for (const material of Object.values(refit)) {
      material.map?.dispose()
      material.dispose()
    }
  }
}))

test('A/B/C/L fronts rake inward at the roof while their square rear seams and couplers stay fixed',()=>withKit(mats=>{
 for(const cls of ['A','B','C','L']) for(const outward of [-1,1]) {
  const root=new THREE.Group();buildCab(root,mats,STOCK[cls],0,outward,true);root.updateMatrixWorld(true)
  try {
   const ray=z=>new THREE.Raycaster(new THREE.Vector3(outward*4,-.4,z),new THREE.Vector3(-outward,0,0)).intersectObjects(root.children)[0]
   const high=ray(2.6), low=ray(1.8)
   assert.ok(high&&low)
   assert.ok(outward*(low.point.x-high.point.x)>.10,`${cls} upper front is recessed from lower front`)
   const shell=root.getObjectByName('cab-shell'), p=shell.geometry.attributes.position
   let seam=0
   for(let i=0;i<p.count;i++) {
    const v=shell.localToWorld(new THREE.Vector3().fromBufferAttribute(p,i))
    if(Math.abs(outward*v.x+2)<1e-5)seam++
   }
   assert.ok(seam>20,'rear cut remains at the body seam')
   const mark=root.getObjectByName(`${cls.toLowerCase()}-cab-mark`), box=new THREE.Box3().setFromObject(mark)
   assert.equal(mark.position.y,0)
   assert.ok(box.max.y-box.min.y<=.241&&box.max.z-box.min.z<=.281)
   const coupler=root.children.find(p=>p.geometry?.type==='ConeGeometry')
   assert.equal(coupler.position.x,outward*.79)
   if(cls==='C') {
    const door=new THREE.Box3().setFromObject(root.getObjectByName('c-cab-front-door-seam'))
    assert.ok(door.max.y<box.min.y||door.min.y>box.max.y,'door clears centered logo')
    assert.ok(door.max.y-door.min.y<.75)
   } else for(const side of [-1,1]) {
    const prefix=cls.toLowerCase(), find=name=>root.children.find(p=>p.name===`${prefix}-${name}`&&Math.sign(p.position.y)===side)
    const door=new THREE.Box3().setFromObject(find('crew-door-frame'))
    const glass=new THREE.Box3().setFromObject(find('cab-side-window'))
    assert.ok(door.max.z-door.min.z>1.79)
    assert.ok(glass.min.x>=door.min.x&&glass.max.x<=door.max.x)
    assert.ok(glass.min.z>door.min.z&&glass.max.z<door.max.z)
    assert.ok(find('crew-door-handle')&&find('crew-door-sill'))
   }
  }finally{disposeObject(root)}
 }
}))
test('Beijing lettering is 50% larger and preserves its dedicated lower position and atlas slot',()=>withKit(mats=>{
 assert.ok(mats.trainMark.alphaTest>0 && mats.trainMark.alphaTest<.1,'empty atlas pixels discard before depth writes while preserving antialiased lettering')
 for(const cls of ['A','B','C','L'])for(const outward of [-1,1]){
  const root=new THREE.Group();buildCab(root,mats,STOCK[cls],0,outward,true);root.updateMatrixWorld(true)
  try {
   const standard=root.getObjectByName(`${cls.toLowerCase()}-cab-mark`),beijing=root.getObjectByName(`${cls.toLowerCase()}-beijing-cab-mark`)
   const a=new THREE.Box3().setFromObject(standard),b=new THREE.Box3().setFromObject(beijing)
   assert.ok(Math.abs((b.max.y-b.min.y)/(a.max.y-a.min.y)-1.5)<1e-6)
   assert.ok(Math.abs((b.max.z-b.min.z)/(a.max.z-a.min.z)-1.5)<1e-6)
   assert.ok(Math.abs(b.getCenter(new THREE.Vector3()).z-(cls==='C'?.99:1.38))<1e-6)
   const chengdu=root.getObjectByName(`${cls.toLowerCase()}-chengdu-cab-mark`)
   for(const [mesh,lo,hi] of [[standard,0,1/3],[beijing,1/3,2/3],[chengdu,2/3,1]]) {
    const uv=mesh.geometry.attributes.uv
    for(let i=0;i<uv.count;i++)assert.ok(uv.getX(i)>=lo-1e-7&&uv.getX(i)<=hi+1e-7,'each footprint samples its own city artwork')
   }
  }finally{disposeObject(root)}
 }
}))

function lampSpanAt(mesh, y) {
  const points = mesh.geometry.attributes.position, index = mesh.geometry.index
  const a = new THREE.Vector3(), b = new THREE.Vector3()
  let bottom = Infinity, top = -Infinity
  for (let i = 0; i < (index?.count ?? points.count); i++) {
    const next = i % 3 === 2 ? i - 2 : i + 1
    a.fromBufferAttribute(points, index?.getX(i) ?? i).applyMatrix4(mesh.matrixWorld)
    b.fromBufferAttribute(points, index?.getX(next) ?? next).applyMatrix4(mesh.matrixWorld)
    if ((a.y <= y && y < b.y) || (b.y <= y && y < a.y)) {
      const z = THREE.MathUtils.lerp(a.z, b.z, (y - a.y) / (b.y - a.y))
      bottom = Math.min(bottom, z)
      top = Math.max(top, z)
    }
  }
  return [bottom, top]
}

function assertLightsCentred(bands, projectors, tailLights, visibleAt) {
  for (const band of bands) {
    const box = new THREE.Box3().setFromObject(band, true)
    const sameHousing = y => y > box.min.y && y < box.max.y
    const circles = projectors.filter(light => sameHousing(light.position.y))
    const ends = tailLights.map(light => [light, new THREE.Box3().setFromObject(light, true)])
      .filter(([, bounds]) => sameHousing(bounds.min.y) && sameHousing(bounds.max.y))
    assert.deepEqual([circles.length, ends.length], [2, 2])
    for (const circle of circles) {
      const { y, z } = circle.position
      const [bottom, top] = lampSpanAt(band, y)
      assert.ok(Math.abs(z - (bottom + top) / 2) < .004, 'the projector sits on the band centreline')
      assert.equal(visibleAt(y, z), circle)
    }
    for (const [light, bounds] of ends) {
      for (const t of [.32, .5, .68]) {
        const y = THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, t)
        const [bottom, top] = lampSpanAt(band, y)
        const [lensBottom, lensTop] = lampSpanAt(light, y)
        assert.ok(lensBottom > bottom + .008 && lensTop < top - .008, 'the lens follows the housing with a visible border')
        const inset = [Infinity, Infinity]
        for (let i = -15; i <= 15; i++) {
          const delta = i * .002
          const [edgeBottom, edgeTop] = lampSpanAt(band, y + delta)
          inset[0] = Math.min(inset[0], Math.hypot(delta, lensBottom - edgeBottom))
          inset[1] = Math.min(inset[1], Math.hypot(delta, lensTop - edgeTop))
        }
        for (const gap of inset)
          assert.ok(Math.abs(gap - .024) < .004, `the lens follows the housing at a uniform inset (got ${gap} m)`)
        assert.equal(visibleAt(y, (lensTop + lensBottom) / 2), light, 'the tail light is continuous')
      }
    }
  }
}

test('A cab retains its centre evacuation door, three separate openings and a recessed apron at both details', () => withKit(mats => {
  const refit = createTrainCabinRefit()
  try {
    for (const outward of [-1, 1]) for (const low of [false, true]) {
      const cab = new THREE.Group()
      const head = outward > 0
      withModelDetail(low ? 'low' : 'high', () => buildCab(cab, mats, STOCK.A, 0, outward, head, mats.trainTrim, undefined, refit))
      cab.updateMatrixWorld(true)
      const names = name => cab.children.filter(part => part.name === `a-cab-${name}`)
      const quarterPanes = names('quarter-windscreen')
      const centrePane = names('windscreen')[0]
      const housings = names('lower-lamp-housing')
      const projectors = names('lower-projector')
      const tailLights = names('lower-tail-light')
      const body = cab.children.filter(part => /^(cab-shell|cab-(face|livery)-paint|a-cab-apron-paint)$/.test(part.name))
      const lining = cab.getObjectByName('driver-cab-lining')
      const allMeshes = []
      cab.traverse(mesh => { if (mesh.isMesh) allMeshes.push(mesh) })
      try {
        assert.deepEqual([quarterPanes.length, housings.length, projectors.length, tailLights.length], [2, 2, 4, 4])
        assert.equal(names('centre-door-seam').length, low ? 0 : 1)
        assert.equal(names('upper-marker-bar').filter(part => part.material === mats.taillight).length, head ? 0 : 2)
        assert.ok(projectors.every(part => part.material === (head ? mats.headlight : mats.darkSteel)))
        assert.ok(tailLights.every(part => part.material === (head ? mats.rubber : mats.taillight)))
        assert.equal(allMeshes.filter(mesh => mesh.name === 'a-cab-bumper-grille-slat').length, 8)
        {
          const cast = (y, z, objects = cab.children) =>
            new THREE.Raycaster(new THREE.Vector3(outward * 4, y, z), new THREE.Vector3(-outward, 0, 0))
              .intersectObjects(objects, true)[0]
          // Probe clear of the parked blade, which crosses |y| = .80 at this height.
          for (const y of [-.91, 0, .91]) {
            const glass = cast(y, 2.35)?.object
            assert.ok(y === 0 ? glass === centrePane : quarterPanes.includes(glass))
            assert.equal(cast(y, 2.35, body), undefined, 'the cab skin is open behind the glass')
            const fromInside = new THREE.Raycaster(new THREE.Vector3(-outward * .6, y, 2.35), new THREE.Vector3(outward, 0, 0))
            assert.equal(fromInside.intersectObject(lining).length, 0, 'the driver lining clears all three panes')
          }
          for (const side of [-1, 1]) {
            assert.equal(cast(side * .4, 2.35)?.object.name, 'cab-face-paint', 'the centre door has a solid stile')
            assert.ok(quarterPanes.includes(cast(side * 1.06, 2.62)?.object), 'the upper glass flares outward')
            assert.equal(cast(side * 1.06, 1.87)?.object.name, 'cab-face-paint', 'the outer sill sweeps upward')
            assert.equal(cast(side * 1.10, .744, body), undefined, 'the vents are cut into the apron')
            assert.equal(cast(side * 1.10, .765)?.object.name, 'a-cab-bumper-grille-slat')
            assert.equal(cast(side * 1.10, .744)?.object.name, 'a-cab-bumper-grille-back')
            for (const z of [1.85, 2.35, 2.65, 2.75, 2.82, 2.88, 2.95, 3.05]) {
              const edgeY = carShellAt(STOCK.A.width, z, low).y - .003
              assert.equal(cast(side * edgeY, z, body)?.object.name, 'cab-face-paint',
                `Type A front face stays continuous along the outer shoulder at z=${z} (${low ? 'Low' : 'High'})`)
              const seam = -.42 - .18 * (z - .9)
              const sideHit = dx => new THREE.Raycaster(
                new THREE.Vector3(outward * (seam + dx), side * 4, z), new THREE.Vector3(0, -side, 0)
              ).intersectObjects(body, true)[0]?.object.name
              assert.equal(sideHit(.015), 'cab-face-paint',
                `Type A dark front reaches the raked tangent seam at z=${z} (${low ? 'Low' : 'High'})`)
              assert.equal(sideHit(-.015), 'cab-shell',
                `Type A dark front stops at the raked tangent seam without bleeding onto the car side at z=${z}`)
            }
          }
          assert.equal(cast(.84, .56, body), undefined, 'the coupler opening flares toward the floor')
          assert.ok(cast(.84, .81, body), 'the upper skirt hugs the sides of the drawgear')
          assert.equal(cast(0, .876)?.object.name, 'a-cab-bumper-coupler-rim')
          assert.equal(cast(0, .78)?.object.name, 'a-cab-bumper-coupler-back')
          assertLightsCentred(names('lower-lamp-insert'), projectors, tailLights, (y, z) => cast(y, z)?.object)
          for (const projector of projectors) {
            const { y, z } = projector.position
            assert.equal(cast(y, z)?.object, projector)
            assert.ok(cast(y, z, housings), 'both projectors fit the swept housing')
          }
        }
      } finally {
        disposeObject(cab)
      }
    }
  } finally {
    for (const material of Object.values(refit)) {
      material.map?.dispose()
      material.dispose()
    }
  }
}))

test('B cab has a tapered windshield, five brow markers and swept lamp clusters in High and Low', () => withKit(mats => {
  const refit = createTrainCabinRefit()
  try {
    for (const outward of [-1, 1]) for (const head of [false, true]) for (const low of [false, true]) {
      const cab = new THREE.Group()
      withModelDetail(low ? 'low' : 'high', () => buildCab(cab, mats, STOCK.B, 0, outward, head, mats.trainTrim, undefined, refit))
      cab.updateMatrixWorld(true)
      const glass = cab.getObjectByName('b-cab-windscreen')
      const parts = name => cab.children.filter(part => part.name === `b-cab-${name}`)
      const bars = parts('upper-marker-bar'), rounds = parts('upper-round-marker')
      const housings = parts('lower-lamp-housing'), projectors = parts('lower-projector'), tailLights = parts('lower-tail-light')
      try {
        assert.equal(glass.material, mats.glass)
        assert.deepEqual([bars.length, rounds.length, housings.length, projectors.length, tailLights.length], [3, 2, 2, 4, 4])
        assert.equal(bars.filter(part => part.material === mats.taillight).length, head ? 0 : 2)
        assert.ok([...rounds, ...projectors].every(lamp => (lamp.material === mats.headlight) === head))
        assert.ok(tailLights.every(lens => (lens.material === mats.taillight) === !head))
        {
          const ray = (y, z, objects = cab.children) =>
            new THREE.Raycaster(new THREE.Vector3(outward * 4, y, z), new THREE.Vector3(-outward, 0, 0)).intersectObjects(objects)[0]?.object
          for (const y of [-.84, 0, .84]) assert.equal(ray(y, 2.59), glass, 'the straight brow spans the wider top')
          assert.equal(ray(0, 1.688), glass, 'the glass extends lower at the centre')
          for (const y of [-.84, .84]) assert.notEqual(ray(y, 1.80), glass, 'the lower corners taper inward')
          for (const marker of [...bars, ...rounds]) assert.equal(ray(marker.position.y, marker.position.z), marker)
          for (const projector of projectors) {
            const { y, z } = projector.position
            assert.equal(ray(y, z), projector)
            assert.ok(ray(y, z, housings), 'both circular lenses sit inside their housing')
            const size = new THREE.Box3().setFromObject(projector).getSize(new THREE.Vector3())
            assert.ok(Math.abs(size.y - size.z) < 1e-5 && size.y > .10 && size.y < .11)
          }
          const body = cab.children.filter(part => /^(cab-shell|cab-(face|livery)-paint|b-cab-accent-paint)$/.test(part.name))
          for (const side of [-1, 1]) {
            assert.ok(ray(side * 1.22, 1.52, housings), 'the housing rises at the outer shoulder')
            assert.equal(ray(side * .67, 1.52, housings), undefined, 'the inner tip stays low')
            assert.equal(ray(side * 1.22, 1.62)?.name, 'cab-livery-paint', 'the line colour flares above the outer lamp')
            assert.equal(ray(side * 1.22, 1.36)?.name, 'b-cab-accent-paint', 'the accent follows the lower edge of the housing')
            assert.equal(ray(side * 1.22, 1.29)?.name, 'cab-shell', 'the lower bumper clears the lamps')
            const shoulderBands = [
              ...[1.55, 2.00, 2.45, 2.65, 2.75, 2.82, 2.88, ...(low ? [] : [2.94])].map(z => [z, 'cab-livery-paint']),
              [3.05, 'cab-face-paint'],
            ]
            for (const [z, expected] of shoulderBands) {
              const edgeY = carShellAt(STOCK.B.width, z, low).y - .003
              assert.equal(ray(side * edgeY, z, body)?.name, expected,
                `Type B front face stays continuous along the outer shoulder at z=${z} (${low ? 'Low' : 'High'})`)
              const seam = -.42 - .18 * (z - .9)
              const sideHit = dx => new THREE.Raycaster(
                new THREE.Vector3(outward * (seam + dx), side * 4, z), new THREE.Vector3(0, -side, 0)
              ).intersectObjects(body, true)[0]?.object.name
              assert.equal(sideHit(.015), expected,
                `Type B front paint reaches the raked tangent seam at z=${z} (${low ? 'Low' : 'High'})`)
              assert.equal(sideHit(-.015), 'cab-shell',
                `Type B front paint stops at the raked tangent seam without bleeding onto the car side at z=${z}`)
            }
          }
          assertLightsCentred(housings, projectors, tailLights, ray)
          assert.equal(ray(.24, 1.38)?.name, 'cab-face-paint', 'graphite carries through to the centre')
          assert.equal(ray(.24, 1.27)?.name, 'cab-livery-paint', 'a narrow band connects the blue cheeks')
          assert.equal(ray(.24, 1.22)?.name, 'b-cab-accent-paint')
          assert.equal(ray(.24, 1.15)?.name, 'cab-shell')
        }
      } finally {
        disposeObject(cab)
      }
    }
  } finally {
    for (const material of Object.values(refit)) {
      material.map?.dispose()
      material.dispose()
    }
  }
}))

test('B has a flared coupler opening and two deep grille pockets in High and Low', () => withKit(mats => {
  const refit = createTrainCabinRefit()
  try {
    for (const outward of [-1, 1]) for (const low of [false, true]) {
      const cab = new THREE.Group()
      withModelDetail(low ? 'low' : 'high', () => buildCab(cab, mats, STOCK.B, 0, outward, true, mats.trainTrim, undefined, refit))
      cab.updateMatrixWorld(true)
      const body = cab.getObjectByName('cab-shell')
      const bumper = cab.getObjectByName('b-cab-bumper')
      try {
        assert.equal(bumper.children.filter(part => part.name.endsWith('grille-slat')).length, 12)
        {
          const cast = (y, z, target = cab) => new THREE.Raycaster(
            new THREE.Vector3(3 * outward, y, z), new THREE.Vector3(-outward, 0, 0)
          ).intersectObject(target, true)[0]
          assert.ok(!cast(0, .80, body), 'the steel skin is cut away above the drawgear')
          assert.ok(!cast(.73, .53, body) && cast(.73, .82, body), 'the opening widens toward the underside')
          assert.equal(cast(0, .92)?.object.name, 'b-cab-bumper-coupler-rim')
          const back = cast(0, .78)
          assert.equal(back?.object.name, 'b-cab-bumper-coupler-back')
          assert.ok(back.point.x * outward < -.5)
          for (const y of [-.995, .995]) {
            assert.ok(!cast(y, .75, body), 'the grille is cut through the outer skin')
            const slat = cast(y, .751)
            assert.equal(slat?.object.name, 'b-cab-bumper-grille-slat')
            assert.ok(slat.point.x * outward < -.08, 'the slats sit behind the nose surface')
            assert.equal(cast(y, .770)?.object.name, 'b-cab-bumper-grille-back')
          }
        }
      } finally {
        disposeObject(cab)
      }
    }
  } finally {
    for (const material of Object.values(refit)) {
      material.map?.dispose()
      material.dispose()
    }
  }
}))

test('C cab keeps the swept paint, separate glazing and hooked lamp clusters in High and Low', () => withKit(mats => {
  for (const outward of [-1, 1]) for (const head of [false, true]) for (const low of [false, true]) {
    const cab = new THREE.Group()
    withModelDetail(low ? 'low' : 'high', () => buildCab(cab, mats, STOCK.C, 0, outward, head, mats.trainTrim, mats.trainMark))
    const parts = name => cab.children.filter(mesh => mesh.name === `c-cab-${name}`)
    const paint = cab.children.filter(mesh => /^(cab-(shell|face-paint|livery-paint)|c-cab-(cheek|skirt)-)/.test(mesh.name))
    const lamps = ['lamp-gasket', 'lamp-bezel', 'lamp-insert', 'lamp-led', 'tail-light'].flatMap(parts)
    try {
      assert.equal(parts('lamp-led').length, 16)
      assert.equal(parts('tail-light').length, 2)
      assert.equal(parts('bumper-grille-slat').length, low ? 0 : 10)
      for (const led of parts('lamp-led')) assert.equal(led.material, head ? mats.headlight : mats.darkSteel)
      for (const strip of parts('tail-light')) assert.equal(strip.material, head ? mats.exitRed : mats.taillight)

      {
        cab.updateMatrixWorld(true)
        const hitFront = (meshes, y, z) => new THREE.Raycaster(new THREE.Vector3(4 * outward, y * outward, z),
          new THREE.Vector3(-outward, 0, 0)).intersectObjects(meshes, false)[0]
        const cast = (meshes, y, z) => hitFront(meshes, y, z)?.object
        const setback = outward * (hitFront(paint, 0, 1.25).point.x - hitFront(paint, 0, 2.60).point.x)
        assert.ok(Math.abs(setback - .29 * (2.60 - 1.25)) < .003, 'Type C has a 16-degree face rake')
        assert.equal(cast(paint, 0, 3.10)?.name, 'cab-shell', 'white brow above the mask')
        assert.equal(cast(paint, 0, 3.02)?.name, 'cab-face-paint')
        assert.equal(cast(paint, 0, 1.164)?.name, 'cab-livery-paint')
        assert.equal(cast(paint, 0, 1.03)?.name, 'cab-shell')
        assert.equal(cast(paint, 0, .76)?.name, 'c-cab-skirt-paint')
        for (const city of ['chengdu', 'chongqing']) {
          const mark = cab.getObjectByName(`c-${city}-cab-mark`)
          assert.ok(mark)
          assert.equal(cast([...paint, mark], .12, .99), mark, 'bumper mark is seated over the white apron')
        }
        for (const side of [-1, 1]) {
          const sidePaint = (x, z) => new THREE.Raycaster(
            new THREE.Vector3(outward * (x - 1.4 - .29 * (z - .9)), side * 4, z),
            new THREE.Vector3(0, -side, 0)).intersectObjects(paint, false)[0]?.object.name
          assert.equal(sidePaint(1.05, 2.35), 'cab-shell', 'white flank behind the patch')
          assert.equal(sidePaint(1.08, 2.35), 'c-cab-cheek-livery', 'line-colour rim follows the trailing curve')
          assert.equal(sidePaint(1.16, 2.35), 'c-cab-cheek-paint')
          assert.equal(sidePaint(1.30, 2.35), 'c-cab-cheek-paint', 'dark mask bridges the shoulder between cheek and face')
          assert.equal(sidePaint(1.35, 1.24), 'c-cab-cheek-livery', 'line-colour ribbon bridges lower corner into front chin')
          assert.equal(sidePaint(1.16, 2.95), 'c-cab-cheek-paint', 'patch reaches the upper shoulder')
          assert.equal(sidePaint(1.27, 1.24), 'cab-shell', 'patch finishes above the apron')
          assert.equal(cast(lamps, side * .70, 1.389)?.name, 'c-cab-tail-light', 'lower leg of the tail light')
          assert.equal(cast(lamps, side * .796, 1.482)?.name, 'c-cab-tail-light', 'raised outer leg of the tail light')
        }
        for (const [name, y] of [['windscreen', -.194], ['door-window', .217]]) {
          const pane = parts(name)[0]
          assert.equal(cast(paint, y * STOCK.C.width, 2.15), undefined, 'shell is open behind the glass')
          assert.equal(cast([pane], y * STOCK.C.width, 2.15), pane)
        }
        for (const led of parts('lamp-led')) {
          assert.equal(cast(lamps, outward * led.position.y, led.position.z), led)
          assert.ok(cast(parts('lamp-insert'), outward * led.position.y, led.position.z), 'LED sits inside the housing')
        }
      }
    } finally {
      disposeObject(cab)
    }
  }
}))

test('L cab follows the windshield and stacked lamp layout at both ends and detail levels',()=>withKit(mats=>{
 const refit = createTrainCabinRefit()
 for(const outward of [-1,1]) for(const head of [false,true]) for(const low of [false,true]) {
  const root=new THREE.Group()
  withModelDetail(low ? 'low' : 'high', () => buildCab(root,mats,STOCK.L,0,outward,head,mats.trainTrim,undefined,refit))
  root.updateMatrixWorld(true)
  try {
   const glass=root.getObjectByName('l-cab-windscreen')
   const lamps=root.children.filter(part=>/^l-cab-(upper-marker-|lower-(headlamp|auxiliary|tail-lamp))/.test(part.name)&&!part.name.endsWith('-bezel'))
   assert.equal(lamps.length,10,'each side has two upper markers and three lower lenses')
   assert.equal(root.children.filter(part=>part.name==='l-cab-lower-lamp-housing').length,2)
   {
    const ray=(y,z)=>new THREE.Raycaster(new THREE.Vector3(outward*4,y,z),new THREE.Vector3(-outward,0,0)).intersectObjects(root.children)[0]?.object
    assert.equal(ray(0,2.54),glass,'the upper glass edge is below the markers')
    assert.equal(ray(.90,2.54),glass,'the upper edge stays level across the windscreen')
    assert.equal(ray(0,1.69),glass,'the glass dips at the centre')
    assert.notEqual(ray(.91,1.69),glass,'the lower edge rises toward the corners')
    assert.equal(ray(0,2.82)?.name,'cab-face-paint','the area between the upper lamps stays clear')
    for(const lamp of lamps) {
     assert.equal(ray(lamp.position.y,lamp.position.z),lamp,`${lamp.name} stays visible in ${low?'Low':'High'}`)
     const bounds=new THREE.Box3().setFromObject(lamp)
     const diameter=bounds.max.z-bounds.min.z
     assert.ok(Math.abs(diameter-(bounds.max.y-bounds.min.y))<1e-5,'the lens is round from the front')
     if(lamp.name.includes('upper')) {
      assert.ok(diameter>.10&&diameter<.12,'upper markers are approximately 110 mm wide')
      assert.ok(bounds.min.z>2.71)
     } else {
      assert.ok(diameter>.13&&diameter<.15,'lower lenses are approximately 140 mm wide')
      assert.ok(Math.abs(lamp.position.y)>.93&&bounds.max.z<1.70)
     }
    }
   }
   const active=lamps.filter(lamp=>lamp.material===(head?mats.headlight:mats.taillight))
   const names=head?['l-cab-upper-marker-inner','l-cab-lower-headlamp']:['l-cab-upper-marker-outer','l-cab-lower-tail-lamp']
   assert.equal(active.length,4)
   assert.ok(names.every(name=>active.filter(lamp=>lamp.name===name).length===2))
  } finally {
   disposeObject(root)
  }
 }
 for(const material of Object.values(refit)) {
  material.map?.dispose()
  material.dispose()
 }
}))

for(const city of ['chengdu','chongqing'])test(`${city} logos sit on the bumper strip on A/B/L at both ends and both detail levels`,()=>withKit(mats=>{
 for(const cls of ['A','B','L'])for(const outward of [-1,1])for(const low of [false,true]) {
  const root=new THREE.Group();withModelDetail(low?'low':'high',()=>buildCab(root,mats,STOCK[cls],0,outward,true,mats.trainTrim,city==='chongqing'?mats.trainMark:undefined));root.updateMatrixWorld(true)
  try {
   const mark=root.getObjectByName(`${cls.toLowerCase()}-${city}-cab-mark`)
   const paint=root.children.filter(m=>['cab-shell','cab-face-paint','cab-livery-paint','a-cab-apron-paint','b-cab-accent-paint'].includes(m.name))
   const expectedZ=cls==='L'?.99:1.106, expectedPaint=cls==='L'?'cab-livery-paint':'cab-shell'
   assert.ok(Math.abs(new THREE.Box3().setFromObject(mark).getCenter(new THREE.Vector3()).z-expectedZ)<1e-6)
   for(const y of [-.12,0,.12])for(const z of [expectedZ-.035,expectedZ+.035]) {
    const hit=new THREE.Raycaster(new THREE.Vector3(outward*4,y,z),new THREE.Vector3(-outward,0,0)).intersectObjects(paint)[0]
    assert.equal(hit?.object.name,expectedPaint,`${cls} ${outward} ${low?'Low':'High'}: lettering has ${expectedPaint} behind it`)
    const front=new THREE.Raycaster(new THREE.Vector3(outward*4,y,z),new THREE.Vector3(-outward,0,0)).intersectObjects([...paint,mark])[0]
    assert.equal(front?.object,mark,`${cls} ${outward} ${low?'Low':'High'}: lettering stays visible in front of ${expectedPaint}`)
   }
  }finally{disposeObject(root)}
 }
}))

for(const city of ['chengdu','chongqing'])test(`D ${city} logos follow the coloured livery ring at both ends and both detail levels`,()=>withKit(mats=>{
 for(const low of [false,true]) {
  const root=buildTrain(mats,{x:0,y:0,z:0,cars:1,stock:'D',doorsOpen:false,colour:'#a4343a',dirSign:1,yaw:0,detail:low?'low':'high'})
  root.updateMatrixWorld(true)
  try {
   const marks=[];root.traverse(m=>{if(m.name===`d-${city}-cab-mark`)marks.push(m)})
   assert.equal(marks.length,2)
   for(const mark of marks) {
    const paint=mark.parent.children.filter(m=>['d-cab-livery','d-cab-mask','d-cab-gold-trim'].includes(m.name))
    mark.geometry.computeBoundingBox();const point=city==='chongqing'?new THREE.Vector3().fromBufferAttribute(mark.geometry.attributes.position,Math.floor(mark.geometry.attributes.position.count/2)):mark.geometry.boundingBox.getCenter(new THREE.Vector3())
    const origin=mark.parent.localToWorld(point.clone().add(new THREE.Vector3(3,0,0))),direction=new THREE.Vector3(-1,0,0).transformDirection(mark.parent.matrixWorld)
    const ray=new THREE.Raycaster(origin,direction),back=ray.intersectObjects(paint)[0],decal=ray.intersectObject(mark)[0]
    assert.equal(back?.object.name,'d-cab-livery',`${city} ${low?'Low':'High'} at ${point.toArray()}`)
    assert.ok(decal&&decal.distance<back.distance,'the front-facing logo stays visible above the paint')
   }
  }finally{disposeObject(root)}
 }
}))

test('D Beijing lettering follows the lamp housing centre at both cab ends',()=>withKit(mats=>{
 const root=buildTrain(mats,{x:0,y:0,z:0,cars:1,stock:'D',doorsOpen:false,colour:'#a4343a',dirSign:1,yaw:0})
 root.updateMatrixWorld(true)
 try {
  const marks=[];root.traverse(m=>{if(m.name==='d-beijing-cab-mark')marks.push(m)})
  assert.equal(marks.length,2)
  for(const mark of marks){
   const lamps=new THREE.Box3();for(const child of mark.parent.children)if(child.name==='d-cab-lamp-housing')lamps.union(new THREE.Box3().setFromObject(child,true))
   const bounds=new THREE.Box3().setFromObject(mark,true)
   const delta=bounds.getCenter(new THREE.Vector3()).z-lamps.getCenter(new THREE.Vector3()).z
   assert.ok(Math.abs(delta)<.001,`D centre offset ${delta}`)
  }
 }finally{disposeObject(root)}
}))

test('every stock has two surface-fitted articulated wipers with authored Low geometry and single disposal',()=>withKit(mats=>{
 for(const stock of STOCK_CLASSES) {
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:1,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0})
  const parts=[];root.traverse(p=>{if(p.isMesh&&p.name.startsWith('cab-wiper-'))parts.push(p)})
  assert.equal(parts.length,6,`${stock} pivot, arm and blade at both ends`)
  root.updateMatrixWorld(true)
  const pivots=parts.filter(p=>p.name==='cab-wiper-pivot')
  for(const pivot of pivots) {
    const cab=stock==='D'?pivot.parent:root
    const panes=[];cab.traverse(p=>{if(p.isMesh&&(p.name.includes('windscreen')||stock==='A'&&p.material===mats.trainGlass&&Math.abs(p.position.y)<.01))panes.push(p)})
    const pivotBox=new THREE.Box3().setFromObject(pivot)
    const sameEnd=panes.filter(p=>stock==='D'||Math.sign(p.position.x)===Math.sign(pivot.position.x))
    assert.ok(sameEnd.length)
    for(const pane of sameEnd)assert.ok(pivotBox.max.z<new THREE.Box3().setFromObject(pane).min.z,`${stock}: entire pivot is below the glass (${pivotBox.max.z} < ${new THREE.Box3().setFromObject(pane).min.z})`)
  }
  const counts=new Map()
  for(const part of parts) {
   assert.equal(part.userData.lowDetailGeometry,undefined)
   const geometry=part.geometry
   counts.set(geometry,0);geometry.addEventListener('dispose',()=>counts.set(geometry,counts.get(geometry)+1))
   geometry.computeBoundingBox()
   const span=geometry.boundingBox.max.z-geometry.boundingBox.min.z
   assert.ok(span<1)
   if(part.name==='cab-wiper-blade') assert.ok(span>(stock==='D'?.56:.70),stock+' blade span')
  }
  if(stock==='D')for(const cab of root.children.filter(p=>p.name==='streamlined-cab')) {
   const blade=cab.getObjectByName('cab-wiper-blade')
   // Sample the actual wiping lip along its full length, including both tips.
   for(const i of [0,72,180,288,325]) {
    const p=new THREE.Vector3().fromBufferAttribute(blade.geometry.attributes.position,i)
    cab.updateMatrixWorld(true)
    const origin=cab.localToWorld(p.clone()), direction=new THREE.Vector3(-1,0,0).transformDirection(cab.matrixWorld)
    const hit=new THREE.Raycaster(origin,direction).intersectObject(cab.getObjectByName('d-cab-windscreen'))[0]
    assert.ok(hit&&hit.distance<.1,'D blade follows the curved windshield')
   }
  }
  disposeObject(root)
  for(const count of counts.values())assert.equal(count,1)
 }
}))


test('black face and lower colour are disjoint paint sections of the white shell in High and Low',()=>{
 const area=geometry=>{
  const p=geometry.attributes.position,a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();let total=0
  for(let i=0;i<p.count;i+=3){a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);total+=b.sub(a).cross(c.sub(a)).length()/2}return total
 }
 for(const [width,regions,frontFacingOnly] of [[2.6],[2.8],[3],[3,aCabPaintRegions(3),true],[2.8,lCabPaintRegions(2.8)],[2.8,bCabPaintRegions(2.8),true],[2.6,cCabPaintRegions(2.6),true]])for(const segments of [1,5]){
  const original=cabShellGeometry(width,segments), skins=cabSkinGeometry(width,segments,regions,frontFacingOnly)
  try{
   assert.ok(Math.abs(skins.reduce((n,g)=>n+area(g),0)-area(original))<1e-5,'paint partitions conserve the original surface area without overlapping backing faces')
   const mesh=new THREE.Mesh(original,new THREE.MeshBasicMaterial())
   mesh.updateMatrixWorld(true)
   for(const skin of skins.slice(1)) {
    const p=skin.attributes.position
    for(let i=0;i<p.count;i+=51){
     const point=new THREE.Vector3().fromBufferAttribute(p,i)
       .add(new THREE.Vector3().fromBufferAttribute(p,i+1))
       .add(new THREE.Vector3().fromBufferAttribute(p,i+2)).divideScalar(3)
     const hit=new THREE.Raycaster(new THREE.Vector3(4,point.y,point.z),new THREE.Vector3(-1,0,0)).intersectObject(mesh)[0]
     assert.ok(hit&&Math.abs(hit.point.x-point.x)<1e-5,
       `paint lies exactly on the existing shell at ${point.toArray()} (hit ${hit?.point.x}, detail ${segments})`)
    }
   }
   mesh.material.dispose()
  }finally{original.dispose();skins.forEach(g=>g.dispose())}
 }
})

test('A/B/C/L passenger sides, lower skirts and roofs meet both cab cuts with the same cross-section in High and Low',()=>withKit(mats=>{
 for(const stock of ['A','B','C','L'])for(const low of [false,true]){
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:2,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0,detail:low?'low':'high'})
  const skins=root.children.filter(p=>['cab-shell','cab-face-paint','cab-livery-paint','car-roof','car-side-skin'].includes(p.name))
  try{
   root.updateMatrixWorld(true)
   for(const end of [-1,1])for(const side of [-1,1])for(const z of [.50,.60,.75,2.75,2.85,3.05]){
    const seam=end*(STOCK[stock].length+(STOCK[stock].cabExtension??0)-2)
    const hits=[-.01,.01].map(dx=>new THREE.Raycaster(new THREE.Vector3(seam+dx,side*4,z),new THREE.Vector3(0,-side,0)).intersectObjects(skins)[0])
    assert.ok(hits.every(Boolean),`${stock} closes both sides of the seam at ${z}`)
    assert.ok(Math.abs(hits[0].point.y-hits[1].point.y)<1e-4,`${stock} has no roof/skirt step at ${z}`)
   }
   assert.equal(root.children.filter(p=>p.material===mats.white&&p.position.z===.72).length,0,'floating white skirt blocks are removed')
  }finally{disposeObject(root)}
 }
}))

test('A/B/C/L front lower paint uses the consist line colour and Type B harmonises its lower accent',()=>withKit(mats=>{
 assert.equal(deriveCabAccentColour('#00629b').getHexString(),'83b3ce','sRGB harmonisation matches Unity TrainLiveryBinder')
 for(const stock of ['A','B','C','L']){
  const colour='#287db2'
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:2,doorsOpen:false,colour,dirSign:1,yaw:0})
  try{
   const expected=new THREE.Color(colour)
   const bands=root.children.filter(p=>p.name==='cab-livery-paint')
   assert.equal(bands.length,2,`${stock} has a line-coloured band on each cab`)
   for(const band of bands)assert.ok(band.material.color.equals(expected),`${stock} front strip matches ${colour}`)
   if(stock==='B'){
    const accents=root.children.filter(p=>p.name==='b-cab-accent-paint')
    assert.equal(accents.length,2,'B has a harmonised accent band on each cab')
    assert.ok(root.userData.cabAccentMaterial,'B exposes its per-consist accent material for live recolouring')
    const expectedAccent=deriveCabAccentColour(colour)
    for(const accent of accents){
     assert.equal(accent.material,root.userData.cabAccentMaterial)
     assert.ok(accent.material.color.equals(expectedAccent),`B accent harmonises with ${colour}`)
    }
   }
  }finally{disposeObject(root)}
 }
}))


test('A/B/C/L moving door leaves and thin perimeter seals follow the body skirt in both banks, rotations and LODs',()=>withKit(mats=>{
 for(const stock of ['A','B','C','L'])for(const low of [false,true]){
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:1,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0,detail:low?'low':'high'})
  const leaves=root.children.filter(p=>p.name==='passenger-curved-door')
  const selected=[-1,1].map(side=>leaves.find(p=>Math.sign(p.position.y)===side))
  try{
   for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5])for(const open of [0,1]){
    root.rotation.z=angle;setDoorsSides(root,open,open);root.updateMatrixWorld(true)
    for(const leaf of selected){
     const side=Math.sign(leaf.position.y),x=leaf.position.x
     for(const z of [.60,.70,.85,1.3]){
      const origin=root.localToWorld(new THREE.Vector3(x,side*4,z))
      const direction=new THREE.Vector3(0,-side,0).transformDirection(root.matrixWorld)
      const hit=new THREE.Raycaster(origin,direction).intersectObject(leaf,false)[0]
      assert.ok(hit,'curved leaf stays closed across its lower panel')
      const point=root.worldToLocal(hit.point)
      const inset=stock==='L'?(1.55-z)*.135:0
      assert.ok(Math.abs(Math.abs(point.y)-carShellAt(STOCK[stock].width,z,low).y+inset-open*.06)<1e-4,'door is flush with the skin when closed and clears it after plugging out')
     }
     const kick=leaf.children.find(p=>p.name==='train-door-perimeter-seal')
     assert.ok(kick,'each leaf has a thin perimeter rubber seal')
     const allowedRubber=new Set(['train-door-perimeter-seal','cabin-door-window-gasket','cabin-door-meeting-seal'])
     assert.ok(leaf.children.filter(p=>p.material===mats.rubber).every(p=>allowedRubber.has(p.name)),'only thin seals and window gasket use rubber; no broad black kick panel')
     if(!low){
      const p=kick.geometry.attributes.position;let lower=Infinity,upper=0
      for(let i=0;i<p.count;i++){
       const z=p.getZ(i)+kick.position.z+leaf.position.z,y=Math.abs(p.getY(i)+kick.position.y+leaf.position.y)
       if(z<.61)lower=Math.min(lower,y);if(z>.83)upper=Math.max(upper,y)
      }
      assert.ok(lower<upper-.12,'rubber perimeter curves inward with the leaf')
     }
    }
   }
  }finally{disposeObject(root)}
 }
}))


test('A/B/L crew doors and windows stay upright rectangular planes independently of the nose rake',()=>withKit(mats=>{
 for(const stock of ['A','B','L'])for(const outward of [-1,1]){
  const root=new THREE.Group();buildCab(root,mats,STOCK[stock],0,outward,true)
  try{
   for(const part of root.children.filter(p=>p.name.includes('-crew-')||p.name===`${stock.toLowerCase()}-cab-side-window`)){
    const p=part.geometry.attributes.position,box=new THREE.Box3().setFromBufferAttribute(p),top=[],bottom=[]
    for(let i=0;i<p.count;i++){
     if(Math.abs(p.getZ(i)-box.max.z)<1e-5)top.push(p.getX(i))
     if(Math.abs(p.getZ(i)-box.min.z)<1e-5)bottom.push(p.getX(i))
    }
    assert.ok(Math.abs(Math.min(...top)-Math.min(...bottom))<1e-5&&Math.abs(Math.max(...top)-Math.max(...bottom))<1e-5,'top and bottom edges share their x extents')
    assert.ok(box.max.y-box.min.y<.11,'crew fittings remain flat in the side plane')
   }
  }finally{disposeObject(root)}
 }
}))


test('compact forward A/B/L crew doors clear the entire nearest passenger leaf opening sweep',()=>withKit(mats=>{
 for(const stock of ['A','B','L'])for(const dirSign of [-1,1]){
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:2,doorsOpen:false,colour:'#287db2',dirSign,yaw:0})
  try{
   for(const open of [0,.5,1]){
    setDoorsSides(root,open,open);root.updateMatrixWorld(true)
    for(const end of [-1,1])for(const side of [-1,1]){
     const crew=root.children.find(p=>p.name===`${stock.toLowerCase()}-crew-door-frame`&&Math.sign(p.position.x)===end&&Math.sign(p.position.y)===side)
     const nearest=root.userData.doors.filter(p=>Math.sign(p.position.y)===side).sort((a,b)=>end*(b.position.x-a.position.x))[0]
     const a=new THREE.Box3().setFromObject(crew),b=new THREE.Box3().setFromObject(nearest)
     const gap=end>0?a.min.x-b.max.x:b.min.x-a.max.x
     assert.ok(gap>.10,`${stock} crew door clears fully opening leaf by at least 10 cm (${gap})`)
    }
   }
  }finally{disposeObject(root)}
 }
}))


test('all passenger doors slide shut before seating flush, with sealed centre joins',()=>withKit(mats=>{
 for(const stock of STOCK_CLASSES) {
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:1,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0})
  try {
   const leaves=root.userData.doors
   assert.ok(leaves.length>0)
   const widths=leaves.map(p=>{p.geometry.computeBoundingBox();return p.geometry.boundingBox.clone()})
   setDoorsSides(root,0,0)
   for(let i=0;i+1<leaves.length;i+=2) {
    const a=leaves[i],b=leaves[i+1]
    assert.notEqual(a.name,'d-crew-door','crew doors are excluded from animated passenger leaves')
    assert.notEqual(b.name,'d-crew-door','crew doors are excluded from animated passenger leaves')
    if(a.userData.side!==b.userData.side)continue
    assert.ok(Math.abs(a.position.x+widths[i].max.x-b.position.x-widths[i+1].min.x)<1e-6,'closed leaves meet with no air gap')
   }
   // Closing from fully open: lateral travel finishes first, then the plug seats.
   for(const t of [1,.6,.18,.09,0]) {
    setDoorsSides(root,t,0)
    for(const leaf of leaves) {
     if(leaf.userData.side<0){assert.equal(leaf.position.x,leaf.userData.closedX);assert.equal(leaf.position.y,leaf.userData.closedY);continue}
     if(t<=.18)assert.equal(leaf.position.x,leaf.userData.closedX,'leaves stay together throughout inward seating')
     if(t>=.18)assert.ok(Math.abs(leaf.position.y-leaf.userData.closedY-leaf.userData.plugTravel)<1e-8,'longitudinal slide happens outside the skin')
     if(t===0)assert.equal(leaf.position.y,leaf.userData.closedY)
    }
   }
   // A/B/C/L paint lies exactly on the curved shell; D uses its own curved profile.
   if(stock==='D') {
    const {dHalfWidth}=D_PROFILE
    for(const leaf of leaves){const p=leaf.geometry.attributes.position;for(let i=0;i<p.count;i++)assert.ok(Math.abs(Math.abs(p.getY(i))-dHalfWidth(p.getZ(i)))<1e-6,'D painted door closes flush with its curved outer skin')}
   }
  } finally {disposeObject(root)}
 }
}))


test('every passenger leaf has its own continuous rubber perimeter that follows both motion phases',()=>withKit(mats=>{
 for(const stock of STOCK_CLASSES){
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:1,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0})
  try{
   for(const leaf of root.userData.doors){
    const seal=leaf.children.find(p=>p.name==='train-door-perimeter-seal'||p.userData.doorPerimeter)
    assert.ok(seal,`${stock}: each leaf has a perimeter`);assert.equal(seal.material,mats.rubber)
    seal.geometry.computeBoundingBox();leaf.geometry.computeBoundingBox()
    const a=seal.geometry.boundingBox,b=leaf.geometry.boundingBox
    assert.ok(a.min.x<=b.min.x+.001&&a.max.x>=b.max.x-.001&&a.min.z<=b.min.z+.001&&a.max.z>=b.max.z-.001,'rubber reaches all four leaf edges')
    for(const t of [0,.09,.5,1]){setDoorsSides(root,t,t);assert.equal(seal.parent,leaf)}
   }
  }finally{disposeObject(root)}
 }
}))

test('A/B single cab crew doors align outside trimmed PSD ends while open PSD leaves stay inside across all formations and shipped demos',()=>withKit(mats=>{
 const scale=trainScaleForStorey()
 for(const stock of ['A','B'])for(const cars of FORMATION_OPTIONS){
  const line={stock,cars,modelScale:scale}
  const trackW=trackPieceForLine(line).w
  const trim=psdEndTrim(line,trackW)
  const psdHalf=trackW/2-trim
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars,modelScale:scale,doorsOpen:false,colour:'#c70541',dirSign:1,yaw:0})
  try{
   root.updateMatrixWorld(true)
   const frames=root.children.filter(p=>p.name===`${stock.toLowerCase()}-crew-door-frame`)
   assert.equal(frames.length,4,`${stock}-${cars}c has four cab crew doors`)
   for(const frame of frames){
    const box=new THREE.Box3().setFromObject(frame)
    const inner=Math.min(Math.abs(box.min.x),Math.abs(box.max.x))
    assert.ok(inner>psdHalf+.15,`${stock}-${cars}c crew door inner edge (${inner.toFixed(2)}) sits outside PSD end (${psdHalf.toFixed(2)})`)
   }
  }finally{disposeObject(root)}
 }
 for(const id of EXAMPLE_STATION_IDS){
  const data=referenceStation(id)
  for(const edge of data.modules.filter(m=>m.type==='platform-edge')){
   if(edge.cfg.psd==='none')continue // Unscreened edges have no sliding leaf or end partition.
   const track=data.modules.find(m=>m.id===edge.cfg.from&&m.type==='track')
   const line=data.lines.find(l=>l.id===edge.cfg.line)
   if(!track||!line||!['A','B'].includes(line.stock))continue
   const s=STOCK[line.stock], ms=line.modelScale??scale
   const crewInner=(s.length*line.cars/2+(s.cabExtension??0)-1.295)*ms
   const psdHalf=edge.w/2
   assert.ok(crewInner>psdHalf+.15,`${id} ${edge.id}: crew door (${crewInner.toFixed(2)}) clears PSD half (${psdHalf.toFixed(2)})`)
   const outerDoor=(s.length*line.cars/2-2.8)*ms
   const openLeaf=outerDoor+s.doorWidth*ms*PSD_FULL_DOOR_WIDTH_SCALE+.20
   assert.ok(openLeaf<psdHalf-.15,`${id} ${edge.id}: open PSD leaf (${openLeaf.toFixed(2)}) clears PSD end (${psdHalf.toFixed(2)})`)
  }
 }
}))

for(const stock of STOCK_CLASSES)test(`Nanjing ${stock}: four outward side emblems seated on the body in High and Low`,()=>withKit(mats=>{
 for(const low of [false,true]){
  const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:2,doorsOpen:false,colour:'#009a44',dirSign:1,yaw:0,detail:low?'low':'high'}),marks=[],allMeshes=[]
  root.traverse(m=>{if(m.isMesh)allMeshes.push(m);if(m.name.endsWith('-nanjing-side-mark'))marks.push(m)})
  try{
   assert.equal(marks.length,4)
   root.updateMatrixWorld(true)
   for(const m of marks){
    const p=new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()),side=Math.sign(p.y),n=new THREE.Vector3(0,side,0)
    assert.ok(Math.abs(p.y)>STOCK[stock].width/2-.03,'logo faces out from the carriage side')
    const hit=new THREE.Raycaster(p.clone().addScaledVector(n,.3),n.clone().negate()).intersectObject(root,true)[0]
    assert.equal(hit?.object,m,`${stock} emblem must be visible from the side at ${low?'Low':'High'}`)
    const backing=new THREE.Raycaster(p.clone().addScaledVector(n,-.001),n.clone().negate()).intersectObjects(allMeshes.filter(o=>!marks.includes(o)),false)[0]
    assert.ok(backing&&backing.distance<.045,'side logo stays seated on the body/window band')
    if(stock==='D'){
      assert.ok(STOCK.D.length-Math.abs(p.x)<4.9,'D emblem is ahead of the narrow doorway, toward the nose')
      assert.equal(backing.object.name,'d-cab-side-black-taper','D emblem is seated on the black cab panel')
    }
   }
  }finally{disposeObject(root)}
 }
}))
