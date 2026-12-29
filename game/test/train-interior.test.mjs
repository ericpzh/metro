import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildTrain, createModelMaterials, disposeModelMaterials, disposeObject, setDoorsSides } from '../src/render/models.ts'
import { STOCK, STOCK_CLASSES, DOOR_HEAD_Z, CABIN_CEILING_Z, CABIN_FLOOR_Z, doorCentres, doorWidthAt } from '../src/sim/stock.ts'
import { carRoofSection, openRoofUnderside, carShellAt } from '../src/render/models/pieces/CarShellProfile.ts'
import { dHalfWidth } from '../src/render/models/pieces/DTrainShell.ts'
import { CAR_GAP } from '../src/render/models/pieces/TrainGangway.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

test('L passenger flooring stops at both cab seams and reaches the gangway', () => {
 const previous = globalThis.document
 globalThis.document = { createElement() { const canvas={width:0,height:0};const {g}=stubCanvas();g.canvas=canvas;canvas.getContext=()=>g;return canvas } }
 const mats = createModelMaterials()
 const root = buildTrain(mats, {x:0,y:0,z:0,stock:'L',cars:2,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0})
 try {
  root.updateMatrixWorld(true)
  for (const name of ['cabin-floor', 'cabin-aisle-floor']) {
   const floors = root.children.filter(mesh => mesh.name === name).sort((a,b) => a.position.x - b.position.x)
   assert.equal(floors.length, 2)
   const a = new THREE.Box3().setFromObject(floors[0]), b = new THREE.Box3().setFromObject(floors[1])
   const cabSeam = STOCK.L.length + (STOCK.L.cabExtension ?? 0) - 2
   assert.ok(Math.abs(a.min.x + cabSeam) < 1e-6, `${name} is behind the trailing cab`)
   assert.ok(Math.abs(b.max.x - cabSeam) < 1e-6, `${name} is behind the leading cab`)
   assert.ok(Math.abs(a.max.x + CAR_GAP / 2) < 1e-6, `${name} reaches the gangway bridge on the trailing car`)
   assert.ok(Math.abs(b.min.x - CAR_GAP / 2) < 1e-6, `${name} reaches the gangway bridge on the leading car`)
  }
 } finally {
  disposeObject(root); disposeModelMaterials(mats); globalThis.document = previous
 }
})

test('all Unity driver cabs have sealed passenger partitions, floors and clear windshields in High and Low', () => {
 const previous = globalThis.document
 globalThis.document = { createElement() { const {g}=stubCanvas();g.canvas.getContext=()=>g;return g.canvas } }
 const mats = createModelMaterials()
 try {
  for (const stock of STOCK_CLASSES) {
   for (const low of [false, true]) {
    const root = buildTrain(mats, { x:0,y:0,z:0,stock,cars:2,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0,detail:low?'low':'high' })
    const interiors = []
    root.traverse(node => {
     if (node.name === 'driver-cab-interior') interiors.push(node)
    })
    try {
     assert.equal(interiors.length, 2, `${stock} has two driving cabs`)
     root.updateMatrixWorld(true)
     for (const cab of interiors) {
      const section = STOCK[stock], length = section.cabLength ?? 2
      const partition = cab.getObjectByName(`${stock.toLowerCase()}-driver-cab-partition`)
      const floor = cab.getObjectByName('driver-cab-floor')
      const seat = cab.getObjectByName('driver-cab-seat')
      assert.ok((low || cab.getObjectByName('driver-cab-crew-door')) && seat)
      assert.ok(cab.getObjectByName('driver-cab-console') && cab.getObjectByName('driver-cab-instrument-display'))
      const cast = (origin, direction, target, far = 10) => new THREE.Raycaster(
       cab.localToWorld(new THREE.Vector3(...origin)), new THREE.Vector3(...direction).transformDirection(cab.matrixWorld), 0, far
      ).intersectObject(target)
      for (const y of [-section.width * .40,0,section.width * .40]) for (const z of [.65,1.6,2.56]) {
       assert.ok(cast([-length-.22,y,z],[1,0,0],partition,.4).length, `${stock} sealed passenger wall at ${y}, ${z}`)
      }
      const level = cast([-length*.55,0,1],[0,0,-1],floor)[0]?.point.z
      assert.ok(Math.abs(level-CABIN_FLOOR_Z)<1e-5, `${stock} has a level cab floor`)
      const y = stock === 'C' ? -section.width * .205 : 0
      const forward = cast([-length+.19,y,2.4],[1,0,0],root)
      assert.equal(forward[0]?.object.name, `${stock.toLowerCase()}-cab-windscreen`, `${stock} sees through the front opening in ${low?'Low':'High'}`)
      assert.ok(forward.every(hit => hit.object.material.transparent), `${stock} has no opaque skin behind the windscreen`)
      const eye = [seat.position.x, seat.position.y, seat.position.z + .86]
      const towardsTrack = [38 - eye[0], 0, -.65 - eye[2]]
      assert.equal(cast(eye,towardsTrack,root)[0]?.object.name, `${stock.toLowerCase()}-cab-windscreen`, `${stock} can see the track from the seat`)
     }
    } finally {
     disposeObject(root)
    }
   }
  }
 } finally { disposeModelMaterials(mats); globalThis.document = previous }
})

test('the entire cabin ceiling is raised continuously with clear door headers at High and Low', () => {
 const previous = globalThis.document
 globalThis.document = { createElement() { const canvas={width:0,height:0};const {g}=stubCanvas();g.canvas=canvas;canvas.getContext=()=>g;return canvas } }
 const mats=createModelMaterials()
 try {
  for(const stock of STOCK_CLASSES) {
   const line={stock,cars:2}, doors=doorCentres(line)
   for(const low of [false,true]) {
    const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:2,power:'catenary',doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0,detail:low?'low':'high'})
    try {
     const boards=root.children.filter(m=>m.name==='cabin-route-display')
     assert.equal(boards.length,doors.length*2)
     const ceilings=root.children.filter(m=>m.name.startsWith('cabin-ceiling')||m.name.startsWith('cabin-door-ceiling'))
     assert.equal(ceilings.length, 2, 'one continuous ceiling per car, with no doorway cut-outs')
     assert.ok(ceilings.every(m=>m.name==='cabin-ceiling'))
     {
      {
       for(const open of [0,1]) {
       setDoorsSides(root,open,open)
       root.updateMatrixWorld(true)
       for(const board of boards) {
        const bounds=new THREE.Box3().setFromObject(board)
        assert.ok(bounds.min.z>=DOOR_HEAD_Z+.029,`${stock}: board clears the full door head`)
        for(const ceiling of ceilings) {
         const overlap=bounds.clone().intersect(new THREE.Box3().setFromObject(ceiling))
         const size=overlap.getSize(new THREE.Vector3())
         assert.ok(size.x*size.y*size.z<1e-9,`${stock}: board is not buried in the ceiling`)
        }
        const x=board.position.x, y=board.position.y
        const eye=new THREE.Vector3(x,0,1.57)
        const target=bounds.getCenter(new THREE.Vector3()), sight=target.clone().sub(eye)
        const roof=root.children.filter(m=>m.name==='car-roof'||m.name==='d-car-roof'||m.name==='d-car-shoulder'||m.name==='cabin-roof-lining')
        const obstruction=new THREE.Raycaster(eye,sight.clone().normalize()).intersectObjects([...ceilings,...roof])[0]
        assert.ok(!obstruction||obstruction.distance>sight.length(),'raised board is visible from the aisle below the ceiling')
        const ceiling=ceilings.find(m=>{
          const bounds=new THREE.Box3().setFromObject(m)
          return x>=bounds.min.x && x<=bounds.max.x
        })
        assert.ok(ceiling)
        const ceilingBounds=new THREE.Box3().setFromObject(ceiling)
        const roofHalf=stock==='D'?dHalfWidth(ceilingBounds.max.z):carShellAt(STOCK[stock].width,ceilingBounds.max.z,low).y
        assert.ok(Math.max(Math.abs(ceilingBounds.min.y),Math.abs(ceilingBounds.max.y))<roofHalf,'lining stays inside the unchanged outer roof')
        assert.ok(ceilingBounds.min.z>=bounds.max.z+.039,'four centimetres of space above the board')
        const flatY=Math.sign(y)*Math.min(Math.abs(y),ceilingBounds.max.y-.01)
        for(const dx of [-.4,0,.4]) {
         const hit=new THREE.Raycaster(new THREE.Vector3(x+dx,flatY,DOOR_HEAD_Z),new THREE.Vector3(0,0,1)).intersectObjects(ceilings)[0]
         assert.ok(hit&&hit.point.z>bounds.max.z,'continuous ceiling clears the route board')
        }
       }
      }
      for(const ceiling of ceilings) {
       const box=new THREE.Box3().setFromObject(ceiling)
       for(const fraction of [.1,.3,.5,.7,.9])for(const y of [-.8,0,.8]) {
        const x=box.min.x+(box.max.x-box.min.x)*fraction
        const roof=root.children.filter(m=>m.name==='car-roof'||m.name==='d-car-roof'||m.name==='pantograph-roof-well')
        const hit=new THREE.Raycaster(new THREE.Vector3(x,y,2),new THREE.Vector3(0,0,1)).intersectObjects([...ceilings,...roof])[0]
        assert.ok(hit&&Math.abs(hit.point.z-2.94)<1e-6,'full cabin headroom stays raised between doors and under the collector')
       }
      }
      const linings=root.children.filter(m=>m.name==='cabin-roof-lining')
      assert.equal(linings.length,4,'both car shoulders have continuous inward lining')
      for(const ceiling of ceilings)for(const y of [-1,1]) {
       const ray=new THREE.Raycaster(new THREE.Vector3(ceiling.position.x,0,2.8),new THREE.Vector3(0,y,0))
       assert.ok(ray.intersectObjects(linings)[0],'inner roof shoulders close the cabin to the sky')
      }
      // Probe above the first fitted doorway, including the solid-nose procedural cab.
      const first = Math.min(...boards.map(board => board.position.x))
      const centre=new THREE.Raycaster(new THREE.Vector3(first,0,DOOR_HEAD_Z-.1),new THREE.Vector3(0,0,1)).intersectObjects(ceilings)[0]
      assert.ok(centre&&Math.abs(centre.point.z-(CABIN_CEILING_Z-.05))<1e-6,'centre ceiling is raised to the same 2.94 m underside')
     }
    }
   } finally {disposeObject(root)}
  }
  }
 } finally {disposeModelMaterials(mats);globalThis.document=previous}
})

test('hollowing the roof underside leaves exterior High/Low ray hits unchanged',()=>{
 const material=new THREE.MeshBasicMaterial()
 try{for(const stock of ['A','B','C','L'])for(const low of [false,true])for(const well of [undefined,2.85]) {
  const geometry=new THREE.ExtrudeGeometry(carRoofSection(STOCK[stock].width,low,well),{depth:8,bevelEnabled:false})
  geometry.rotateY(Math.PI/2);geometry.rotateX(Math.PI/2)
  const mesh=new THREE.Mesh(geometry,material);mesh.updateMatrixWorld(true)
  const probes=[-.9,-.4,0,.4,.9].map(y=>new THREE.Raycaster(new THREE.Vector3(4,y,4),new THREE.Vector3(0,0,-1)))
  const before=probes.map(ray=>ray.intersectObject(mesh)[0]?.point.z)
  openRoofUnderside(geometry)
  assert.deepEqual(probes.map(ray=>ray.intersectObject(mesh)[0]?.point.z),before,'outer crown, shoulders and collector well keep their height')
  geometry.dispose()
 }}finally{material.dispose()}
})

test('Unity metro cabins keep the shell envelope and have readable screens and an open, level gangway', () => {
  const previous = globalThis.document
  globalThis.document = { createElement() { const { g } = stubCanvas(); g.canvas.getContext = () => g; return g.canvas } }
  const mats = createModelMaterials()
  try {
    for (const stock of ['A', 'B', 'C', 'L']) {
      const pose = { x: 0, y: 0, z: 0, stock, cars: 2, power: 'catenary', doorsOpen: false, colour: '#287db2', dirSign: 1, yaw: 0 }
      const train = buildTrain(mats, pose)
      try {
        const envelope = new THREE.Box3().setFromObject(train)
        assert.ok(envelope.max.y - envelope.min.y >= STOCK[stock].width - .02 && envelope.max.y - envelope.min.y <= STOCK[stock].width + .22, `${stock}: exterior width envelope`)
        assert.ok(envelope.max.x - envelope.min.x >= STOCK[stock].length * pose.cars, `${stock}: exterior length envelope`)
        const doors = doorCentres(pose)
        const displays = train.children.filter(node => node.name === 'cabin-route-display')
        const tvs = train.children.filter(node => node.name === 'cabin-tv')
        const jambs = train.children.filter(node => node.name === 'cabin-door-jamb-stripe')
        const emergency = train.children.filter(node => node.name === 'cabin-door-emergency-label')
        const thresholds = train.children.filter(node => node.name === 'cabin-door-threshold')
        assert.equal(displays.length, doors.length * 2)
        assert.equal(tvs.length, (doors.length - pose.cars) * 2)
        assert.equal(jambs.length, doors.length * 4)
        assert.equal(emergency.length, doors.length * 2)
        assert.equal(thresholds.length, doors.length * 2)
        for (const tv of tvs) {
          const bounds = new THREE.Box3().setFromObject(tv)
          bounds.expandByScalar(.004)
          assert.ok(jambs.every(stripe => !bounds.intersectsBox(new THREE.Box3().setFromObject(stripe))), `${stock}: TV clears the jamb tape`)
        }
        const fixedFittings = [...jambs, ...emergency, ...thresholds]
        const fixedPositions = fixedFittings.map(mesh => mesh.getWorldPosition(new THREE.Vector3()).toArray())
        const marks = train.userData.doors.map(leaf => {
          const mark = leaf.getObjectByName('cabin-door-leaf-warnings')
          assert.equal(mark.parent, leaf, `${stock}: every warning moves with its own leaf`)
          assert.ok(mark.material.map)
          assert.ok(leaf.getObjectByName('cabin-door-pull-recess'))
          return mark
        })
        const closedPositions = marks.map(mesh => mesh.getWorldPosition(new THREE.Vector3()))
        setDoorsSides(train, 1, 0)
        assert.deepEqual(fixedFittings.map(mesh => mesh.getWorldPosition(new THREE.Vector3()).toArray()), fixedPositions)
        for (const [i, mark] of marks.entries()) {
          const travel = mark.getWorldPosition(new THREE.Vector3()).sub(closedPositions[i])
          if (mark.parent.userData.side === 1) {
            assert.ok(Math.abs(Math.abs(travel.x) - STOCK[stock].doorWidth / 2) < 1e-6)
            assert.ok(Math.abs(travel.y - .06) < 1e-6)
          } else assert.equal(travel.length(), 0, `${stock}: opposite bank stays shut`)
        }
        setDoorsSides(train, 0, 0)
        for (const panel of [...displays, ...tvs]) {
          const screen = panel.getObjectByName(`${panel.name}-screen`)
          assert.ok(screen.material.map, `${stock}: ${panel.name} is textured`)
          if (panel.name === 'cabin-route-display') {
            assert.ok(doors.includes(panel.position.x))
            assert.ok(new THREE.Box3().setFromObject(panel).min.z > DOOR_HEAD_Z)
          }
        }
        for (const low of [false, true]) {
          const tierTrain = low ? buildTrain(mats, { ...pose, detail: 'low' }) : train
          try {
          tierTrain.updateMatrixWorld(true)
          const tierDisplays = tierTrain.children.filter(node => node.name === 'cabin-route-display')
          const tierTvs = tierTrain.children.filter(node => node.name === 'cabin-tv')
          const windowHalfW = (STOCK[stock].doorWidth / 2 - .18) / 2
          for (const leaf of tierTrain.userData.doors) {
            const gasket = leaf.getObjectByName('cabin-door-window-gasket')
            const pane = leaf.getObjectByName('train-door-window')
            const centre = gasket.getWorldPosition(new THREE.Vector3())
            const side = leaf.userData.side
            const inward = new THREE.Vector3(0, side, 0)
            const outward = new THREE.Vector3(0, -side, 0)
            const ray = new THREE.Raycaster(new THREE.Vector3(centre.x, 0, centre.z), inward)
            assert.equal(ray.intersectObject(gasket).length, 0, `${stock}: gasket leaves glazing clear`)
            const throughCenter = ray.intersectObject(leaf)
            assert.ok(throughCenter.length > 0 && throughCenter.every(hit => hit.object === pane), `${stock}: door window is unbacked`)
            ray.ray.origin.z += .423
            assert.ok(ray.intersectObject(gasket).length > 0, `${stock}: cabin-side gasket survives detail selection`)
            // Both exterior and interior faces have a rounded black rubber surround at the window corners.
            const cornerX = centre.x + windowHalfW - .016
            const cornerZ = centre.z + .414 - .016
            const fromInside = new THREE.Raycaster(new THREE.Vector3(cornerX, 0, cornerZ), inward).intersectObject(leaf)[0]
            const fromOutside = new THREE.Raycaster(new THREE.Vector3(cornerX, side * 4, cornerZ), outward).intersectObject(leaf)[0]
            assert.equal(fromInside?.object, gasket, `${stock}: interior door window corner is rounded rubber (Low=${low})`)
            assert.equal(fromOutside?.object, gasket, `${stock}: exterior door window corner is rounded rubber (Low=${low})`)
          }
          const roof = tierTrain.children.filter(node => node.name === 'car-roof' || node.name === 'car-roof-well-end')
          for (const y of [-.9, 0, .9]) {
            const underRoof = new THREE.Raycaster(new THREE.Vector3(-STOCK[stock].length / 2, y, 2.8), new THREE.Vector3(1, 0, 0), 0, STOCK[stock].length / 2)
            assert.equal(underRoof.intersectObjects(roof).length, 0, `${stock}: no roof caps in the cabin`)
          }
          for (const direction of [-1, 1]) {
            const intoWellEnd = new THREE.Raycaster(new THREE.Vector3(-2.125, 0, 3), new THREE.Vector3(direction, 0, 0))
            assert.equal(intoWellEnd.intersectObjects(roof)[0]?.object.name, 'car-roof-well-end', `${stock}: collector well has end walls`)
          }
          const obstruction = tierTrain.children.filter(node => node.name === 'car-end-bulkhead' || node.name === 'cabin-gangway-frame' || node.name === 'cabin-gangway-interior')
          for (const y of [-.55, 0, .55]) {
            for (const z of [.68, 1.68, 2.62]) {
              const passage = new THREE.Raycaster(new THREE.Vector3(-.4, y, z), new THREE.Vector3(1, 0, 0), 0, .8)
              assert.equal(passage.intersectObjects(obstruction).length, 0, `${stock}: clear passage at ${y}, ${z}, Low=${low}`)
            }
          }
          for (const x of [-.23, -.14, 0, .14, .23]) {
            const down = new THREE.Raycaster(new THREE.Vector3(x, 0, 1), new THREE.Vector3(0, 0, -1))
            const floor = down.intersectObject(tierTrain)[0]
            assert.ok(Math.abs(floor.point.z - CABIN_FLOOR_Z) < .005, `${stock}: level floor through joint at ${x}`)
          }
          // Off-centre inside the gangway portal (outside cabin-aisle-floor), car-end-bulkhead and
          // cabin-gangway-frame sills must sit cleanly below cabin-floor with zero coplanar Z-fighting.
          for (const y of [-.55, .55]) {
            for (const x of [-.215, -.165, .165, .215]) {
              const hits = new THREE.Raycaster(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1)).intersectObject(tierTrain)
              const floorHit = hits[0]
              assert.equal(floorHit?.object.name, 'cabin-floor', `${stock}: cabin-floor tops joint sill at (${x}, ${y}), Low=${low}`)
              const conflict = hits.find(h =>
                (h.object.name === 'car-end-bulkhead' || h.object.name === 'cabin-gangway-frame') &&
                Math.abs(h.point.z - floorHit.point.z) < .008)
              assert.equal(conflict, undefined, `${stock}: no coplanar bulkhead/frame Z-fighting with cabin-floor at (${x}, ${y}), Low=${low}`)
            }
          }
          if (!low) {
            setDoorsSides(tierTrain, 1, 1)
            tierTrain.updateMatrixWorld(true)
            const w = STOCK[stock].width
            for (const leaf of tierTrain.userData.doors) {
              const side = leaf.userData.side
              const inv = leaf.matrixWorld.clone().invert()
              const leafBox = new THREE.Box3().setFromBufferAttribute(leaf.geometry.getAttribute('position'))
              for (const child of leaf.children) {
                if (!['cabin-door-meeting-seal', 'cabin-door-pull-rim', 'cabin-door-pull-recess', 'cabin-door-kick-rail', 'cabin-door-leaf-warnings'].includes(child.name)) continue
                const pos = child.geometry?.getAttribute('position')
                if (!pos) continue
                const v = new THREE.Vector3()
                let minShellClear = Infinity
                const localBox = new THREE.Box3()
                for (let i = 0; i < pos.count; i++) {
                  v.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld)
                  const inset = stock === 'L' ? Math.max((1.55-v.z)*.135,(v.z-1.55)*.020) : 0
                  minShellClear = Math.min(minShellClear, side * v.y - carShellAt(w, v.z).y + inset)
                  localBox.expandByPoint(v.clone().applyMatrix4(inv))
                }
                assert.ok(minShellClear >= .003, `${stock} ${child.name}: clears exterior car skin when door is open (${(minShellClear * 1000).toFixed(2)} mm)`)
                if (child.name === 'cabin-door-meeting-seal') {
                  assert.ok(localBox.min.x >= leafBox.min.x + .0005 && localBox.max.x <= leafBox.max.x - .0005,
                    `${stock}: cabin-door-meeting-seal stays inset from door side edge to avoid Z-fighting`)
                }
              }
            }
            setDoorsSides(tierTrain, 0, 0)
            tierTrain.updateMatrixWorld(true)
          }
          for (const panel of [...tierDisplays, ...tierTvs]) {
            const screen = panel.getObjectByName(`${panel.name}-screen`)
            const target = screen.getWorldPosition(new THREE.Vector3())
            const visible = [-.4, 0, .4].some(offset => {
              const eye = new THREE.Vector3(panel.position.x + offset, Math.sign(panel.position.y) * .18, 1.94)
              const toward = target.clone().sub(eye).normalize()
              return new THREE.Raycaster(eye, toward).intersectObject(tierTrain)[0]?.object === screen
            })
            assert.ok(visible, `${stock}: ${panel.name} visible from the aisle, Low=${low}`)
          }
          } finally { if (low) disposeObject(tierTrain) }
        }
      } finally {
        disposeObject(train)
      }
    }
  } finally {
    disposeModelMaterials(mats)
    globalThis.document = previous
  }
})

test('Unity D cabins have opposed seating, passable gangways and a solid partition at each driving cab', () => {
  const previous = globalThis.document
  globalThis.document = { createElement() { const { g } = stubCanvas(); g.canvas.getContext = () => g; return g.canvas } }
  const mats = createModelMaterials()
  const pose = { x: 0, y: 0, z: 0, stock: 'D', cars: 3, power: 'catenary', doorsOpen: false, colour: '#364c9c', dirSign: 1, yaw: 0 }
  const train = buildTrain(mats, pose)
  try {
    const envelope = new THREE.Box3().setFromObject(train)
    assert.ok(envelope.max.x - envelope.min.x <= STOCK.D.length * pose.cars + .02, 'D exterior length stays inside consist envelope')
    const partitions = []
    train.traverse(mesh => { if (mesh.name === 'd-driver-cab-partition') partitions.push(mesh) })
    assert.equal(partitions.length, 2)
    const seats = train.children.filter(mesh => mesh.name === 'd-transverse-seat')
    assert.ok(train.children.some(mesh => mesh.name === 'cabin-bench'))
    const rows = Map.groupBy(seats, mesh => mesh.position.x)
    assert.ok(rows.size >= 2)
    assert.ok([...rows.values()].every(row => row.length === 4), 'two seats per side in every transverse row')
    assert.ok(seats.some(mesh => mesh.rotation.z === 0) && seats.some(mesh => mesh.rotation.z === Math.PI), 'there are seats facing both ways')
    assert.ok(seats.every(mesh => {
      const seat = new THREE.Box3().setFromObject(mesh)
      return seat.min.y >= .42 || seat.max.y <= -.42
    }), 'transverse shells leave a clear aisle')
    const gangways = train.children.filter(node => ['car-end-bulkhead', 'cabin-gangway-frame', 'cabin-gangway-interior'].includes(node.name))
    const parts = train.userData.doors
    assert.equal(parts.length, (doorCentres(pose).length - 2) * 4)
    assert.equal(train.children.filter(leaf => leaf.name === 'd-crew-door').length, 4)
    assert.ok(parts.every(leaf => leaf.getObjectByName('cabin-door-leaf-warnings')))
    for (const low of [false, true]) {
      const tierTrain = low ? buildTrain(mats, { ...pose, detail: 'low' }) : train
      try {
      tierTrain.updateMatrixWorld(true)
      const tierPartitions = []
      tierTrain.traverse(mesh => { if (mesh.name === 'd-driver-cab-partition') tierPartitions.push(mesh) })
      const tierGangways = tierTrain.children.filter(node => ['car-end-bulkhead', 'cabin-gangway-frame', 'cabin-gangway-interior'].includes(node.name))
      const tierParts = tierTrain.userData.doors
      for (const cab of tierPartitions) {
        const x = cab.getWorldPosition(new THREE.Vector3()).x, direction = Math.sign(x)
        for (const y of [-1.04, 0, 1.04]) for (const z of [.67, 1.55, 2.55]) {
          const across = new THREE.Raycaster(new THREE.Vector3(x - direction * .4, y, z), new THREE.Vector3(direction, 0, 0), 0, .6)
          assert.ok(across.intersectObject(cab).length > 0, 'solid from both cab approaches')
        }
      }
      for (const x of [-STOCK.D.length / 2, STOCK.D.length / 2]) {
        const across = new THREE.Raycaster(new THREE.Vector3(x - .4, 0, 1.55), new THREE.Vector3(1, 0, 0), 0, .8)
        assert.equal(across.intersectObjects(tierGangways).length, 0, 'open passage between passenger cars')
        const down = new THREE.Raycaster(new THREE.Vector3(x, 0, 1), new THREE.Vector3(0, 0, -1))
        assert.ok(Math.abs(down.intersectObject(tierTrain)[0].point.z - CABIN_FLOOR_Z) < .004, 'flush floor bridge')
        for (const y of [-.55, .55]) {
          for (const dx of [-.215, -.165, .165, .215]) {
            const hits = new THREE.Raycaster(new THREE.Vector3(x + dx, y, 1), new THREE.Vector3(0, 0, -1)).intersectObject(tierTrain)
            const floorHit = hits[0]
            assert.equal(floorHit?.object.name, 'cabin-floor', `D: cabin-floor tops joint sill at (${x + dx}, ${y}), Low=${low}`)
            const conflict = hits.find(h =>
              (h.object.name === 'car-end-bulkhead' || h.object.name === 'cabin-gangway-frame') &&
              Math.abs(h.point.z - floorHit.point.z) < .008)
            assert.equal(conflict, undefined, `D: no coplanar bulkhead/frame Z-fighting with cabin-floor at (${x + dx}, ${y}), Low=${low}`)
          }
        }
      }
      for (const leaf of tierParts) {
        const pane = leaf.getObjectByName('train-door-window')
        const innerGasket = leaf.getObjectByName('cabin-door-window-gasket')
        const outerGasket = leaf.getObjectByName('d-door-window-exterior-gasket')
        const x = pane.getWorldPosition(new THREE.Vector3()).x
        const side = leaf.userData.side
        const through = new THREE.Raycaster(new THREE.Vector3(x, 0, 1.77), new THREE.Vector3(0, side, 0))
        const hits = through.intersectObject(leaf)
        assert.ok(hits.length > 0 && hits.every(hit => hit.object === pane), 'glazing has a real visible aperture at each detail level')
        // Smooth circular top and bottom caps (not hexagonal chords) on both glazing and gaskets.
        for (const z of [2.4016, 1.2884]) {
          for (const sign of [-1, 1]) {
            const innerGlass = new THREE.Raycaster(new THREE.Vector3(x + sign * .065, 0, z), new THREE.Vector3(0, side, 0)).intersectObject(leaf)
            assert.ok(innerGlass.length > 0 && innerGlass.every(hit => hit.object === pane),
              `D door window stays smoothly rounded at z=${z} (Low=${low})`)
            const hitIn = new THREE.Raycaster(new THREE.Vector3(x + sign * .102, 0, z), new THREE.Vector3(0, side, 0)).intersectObject(leaf)[0]
            const hitOut = new THREE.Raycaster(new THREE.Vector3(x + sign * .102, side * 4, z), new THREE.Vector3(0, -side, 0)).intersectObject(leaf)[0]
            assert.equal(hitIn?.object, innerGasket, `D interior window gasket stays concentric and rounded at z=${z} (Low=${low})`)
            assert.equal(hitOut?.object, outerGasket, `D exterior window gasket stays concentric and rounded at z=${z} (Low=${low})`)
          }
        }
      }
      // Every closed D doorway is sealed from inside with no sky gaps at the header, corners, or jambs.
      for (const dx of doorCentres(pose)) {
        const w = doorWidthAt(pose, dx)
        for (const side of [-1, 1]) {
          const probes = [
            [dx, DOOR_HEAD_Z - .006],
            [dx - w / 2 + .018, DOOR_HEAD_Z - .04], [dx + w / 2 - .018, DOOR_HEAD_Z - .04],
            [dx - w / 2 + .008, 1.70], [dx + w / 2 - .008, 1.70],
            [dx - w / 2 + .018, CABIN_FLOOR_Z + .02], [dx + w / 2 - .018, CABIN_FLOOR_Z + .02],
          ]
          for (const [px, pz] of probes) {
            const hit = new THREE.Raycaster(new THREE.Vector3(px, 0, pz), new THREE.Vector3(0, side, 0)).intersectObject(tierTrain)[0]
            assert.ok(hit && !hit.object.material.transparent,
              `D closed doorway is opaque at (${px.toFixed(2)}, ${pz.toFixed(2)}), side=${side}, Low=${low}`)
          }
          for (const jamb of [-1, 1]) {
            const eye = new THREE.Vector3(dx - jamb * 1.4, 0, 1.85)
            const target = new THREE.Vector3(dx + jamb * (w / 2 - .002), side * (dHalfWidth(1.9) - .035), 1.9)
            const oblique = new THREE.Raycaster(eye, target.sub(eye).normalize()).intersectObject(tierTrain)[0]
            assert.ok(oblique && !oblique.object.material.transparent,
              `D doorway jamb pocket seals oblique aisle views (jamb=${jamb}, side=${side}, Low=${low})`)
          }
        }
      }
      } finally { if (low) disposeObject(tierTrain) }
    }
  } finally {
    disposeObject(train)
    disposeModelMaterials(mats)
    globalThis.document = previous
  }
})
