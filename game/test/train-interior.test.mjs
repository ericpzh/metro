import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildTrain, createModelMaterials, disposeModelMaterials, disposeObject, setDoorsSides } from '../src/render/models.ts'
import { STOCK, STOCK_CLASSES, DOOR_HEAD_Z, CABIN_CEILING_Z, CABIN_FLOOR_Z, doorCentres } from '../src/sim/stock.ts'
import { carRoofSection, openRoofUnderside, carShellAt } from '../src/render/models/pieces/CarShellProfile.ts'
import { dHalfWidth } from '../src/render/models/pieces/DTrainShell.ts'
import { modelDetailGeometry } from '../src/render/modelDetail.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

test('the entire cabin ceiling is raised continuously with clear door headers at High and Low', () => {
 const previous = globalThis.document
 globalThis.document = { createElement() { const canvas={width:0,height:0};const {g}=stubCanvas();g.canvas=canvas;canvas.getContext=()=>g;return canvas } }
 const mats=createModelMaterials()
 try {
  for(const stock of STOCK_CLASSES) {
   const line={stock,cars:2}, doors=doorCentres(line)
   const root=buildTrain(mats,{x:0,y:0,z:0,stock,cars:2,power:'catenary',doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0})
   try {
    const boards=root.children.filter(m=>m.name==='cabin-route-panel')
    assert.equal(boards.length,doors.length*2)
    const ceilings=root.children.filter(m=>m.name.startsWith('cabin-ceiling')||m.name.startsWith('cabin-door-ceiling'))
    assert.equal(ceilings.length, 2, 'one continuous ceiling per car, with no doorway cut-outs')
    assert.ok(ceilings.every(m=>m.name==='cabin-ceiling'))
    for(const low of [false,true]) {
     const originals=new Map()
     root.traverse(m=>{if(m.isMesh){originals.set(m,m.geometry);if(low)m.geometry=modelDetailGeometry(m)??m.geometry}})
     try {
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
        const ceiling=ceilings.find(m=>x>=m.position.x-m.geometry.parameters.width/2&&x<=m.position.x+m.geometry.parameters.width/2)
        assert.ok(ceiling)
        const ceilingBounds=new THREE.Box3().setFromObject(ceiling)
        const roofHalf=stock==='D'?dHalfWidth(ceilingBounds.max.z):carShellAt(STOCK[stock].width,ceilingBounds.max.z,low).y
        assert.ok(Math.max(Math.abs(ceilingBounds.min.y),Math.abs(ceilingBounds.max.y))<roofHalf,'lining stays inside the unchanged outer roof')
        assert.ok(ceilingBounds.min.z>=bounds.max.z+.039,'four centimetres of space above the board')
        for(const dx of [-.4,0,.4]) {
         const hit=new THREE.Raycaster(new THREE.Vector3(x+dx,y,DOOR_HEAD_Z),new THREE.Vector3(0,0,1)).intersectObjects(ceilings)[0]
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
      const centre=new THREE.Raycaster(new THREE.Vector3(doors[0],0,DOOR_HEAD_Z-.1),new THREE.Vector3(0,0,1)).intersectObjects(ceilings)[0]
      assert.ok(centre&&Math.abs(centre.point.z-(CABIN_CEILING_Z-.05))<1e-6,'centre ceiling is raised to the same 2.94 m underside')
     } finally {for(const [mesh,geometry] of originals)mesh.geometry=geometry}
    }
   } finally {disposeObject(root)}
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
      const legacy = buildTrain(mats, pose)
      const train = buildTrain(mats, { ...pose, refitCabin: true })
      try {
        assert.deepEqual(new THREE.Box3().setFromObject(train), new THREE.Box3().setFromObject(legacy), `${stock}: exterior envelope`)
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
          train.traverse(node => {
            if (node.isMesh && low) node.geometry = modelDetailGeometry(node) ?? node.geometry
          })
          train.updateMatrixWorld(true)
          for (const leaf of train.userData.doors) {
            const gasket = leaf.getObjectByName('cabin-door-window-gasket')
            const centre = gasket.getWorldPosition(new THREE.Vector3())
            const inward = new THREE.Vector3(0, leaf.userData.side, 0)
            const ray = new THREE.Raycaster(new THREE.Vector3(centre.x, 0, centre.z), inward)
            assert.equal(ray.intersectObject(gasket).length, 0, `${stock}: gasket leaves glazing clear`)
            ray.ray.origin.z += .423
            assert.ok(ray.intersectObject(gasket).length > 0, `${stock}: cabin-side gasket survives detail selection`)
          }
          const roof = train.children.filter(node => node.name === 'car-roof' || node.name === 'car-roof-well-end')
          for (const y of [-.9, 0, .9]) {
            const underRoof = new THREE.Raycaster(new THREE.Vector3(-STOCK[stock].length / 2, y, 2.8), new THREE.Vector3(1, 0, 0), 0, STOCK[stock].length / 2)
            assert.equal(underRoof.intersectObjects(roof).length, 0, `${stock}: no roof caps in the cabin`)
          }
          for (const direction of [-1, 1]) {
            const intoWellEnd = new THREE.Raycaster(new THREE.Vector3(-2.125, 0, 3), new THREE.Vector3(direction, 0, 0))
            assert.equal(intoWellEnd.intersectObjects(roof)[0]?.object.name, 'car-roof-well-end', `${stock}: collector well has end walls`)
          }
          const obstruction = train.children.filter(node => node.name === 'car-end-bulkhead' || node.name === 'cabin-gangway-frame' || node.name === 'cabin-gangway-interior')
          for (const y of [-.55, 0, .55]) {
            for (const z of [.68, 1.68, 2.62]) {
              const passage = new THREE.Raycaster(new THREE.Vector3(-.4, y, z), new THREE.Vector3(1, 0, 0), 0, .8)
              assert.equal(passage.intersectObjects(obstruction).length, 0, `${stock}: clear passage at ${y}, ${z}, Low=${low}`)
            }
          }
          for (const x of [-.23, -.14, 0, .14, .23]) {
            const down = new THREE.Raycaster(new THREE.Vector3(x, 0, 1), new THREE.Vector3(0, 0, -1))
            const floor = down.intersectObject(train)[0]
            assert.ok(Math.abs(floor.point.z - CABIN_FLOOR_Z) < .005, `${stock}: level floor through joint at ${x}`)
          }
          for (const panel of [...displays, ...tvs]) {
            const screen = panel.getObjectByName(`${panel.name}-screen`)
            const target = screen.getWorldPosition(new THREE.Vector3())
            const visible = [-.4, 0, .4].some(offset => {
              const eye = new THREE.Vector3(panel.position.x + offset, Math.sign(panel.position.y) * .18, 1.94)
              const toward = target.clone().sub(eye).normalize()
              return new THREE.Raycaster(eye, toward).intersectObject(train)[0]?.object === screen
            })
            assert.ok(visible, `${stock}: ${panel.name} visible from the aisle, Low=${low}`)
          }
        }
      } finally {
        disposeObject(legacy)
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
  const original = buildTrain(mats, pose)
  const train = buildTrain(mats, { ...pose, refitCabin: true })
  try {
    assert.deepEqual(new THREE.Box3().setFromObject(train), new THREE.Box3().setFromObject(original), 'D exterior envelope')
    const partitions = train.children.filter(mesh => mesh.name === 'd-driver-cab-partition')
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
    assert.equal(parts.length, original.userData.doors.length)
    assert.equal(parts.filter(leaf => leaf.name === 'd-passenger-single-door').length, 4)
    assert.ok(parts.every(leaf => leaf.getObjectByName('cabin-door-leaf-warnings')))
    for (const low of [false, true]) {
      if (low) train.traverse(mesh => { if (mesh.isMesh) mesh.geometry = modelDetailGeometry(mesh) ?? mesh.geometry })
      train.updateMatrixWorld(true)
      for (const cab of partitions) {
        const x = cab.position.x, direction = Math.sign(x)
        for (const y of [-1.04, 0, 1.04]) for (const z of [.67, 1.55, 2.55]) {
          const across = new THREE.Raycaster(new THREE.Vector3(x - direction * .4, y, z), new THREE.Vector3(direction, 0, 0), 0, .6)
          assert.ok(across.intersectObject(cab).length > 0, 'solid from both cab approaches')
        }
      }
      for (const x of [-STOCK.D.length / 2, STOCK.D.length / 2]) {
        const across = new THREE.Raycaster(new THREE.Vector3(x - .4, 0, 1.55), new THREE.Vector3(1, 0, 0), 0, .8)
        assert.equal(across.intersectObjects(gangways).length, 0, 'open passage between passenger cars')
        const down = new THREE.Raycaster(new THREE.Vector3(x, 0, 1), new THREE.Vector3(0, 0, -1))
        assert.ok(Math.abs(down.intersectObject(train)[0].point.z - CABIN_FLOOR_Z) < .004, 'flush floor bridge')
      }
      for (const leaf of parts) {
        const pane = leaf.getObjectByName('train-door-window')
        const x = pane.getWorldPosition(new THREE.Vector3()).x
        const through = new THREE.Raycaster(new THREE.Vector3(x, 0, 1.77), new THREE.Vector3(0, leaf.userData.side, 0))
        const hits = through.intersectObject(leaf)
        assert.ok(hits.length > 0 && hits.every(hit => hit.object === pane), 'glazing has a real visible aperture at each detail level')
      }
    }
  } finally {
    disposeObject(train)
    disposeObject(original)
    disposeModelMaterials(mats)
    globalThis.document = previous
  }
})
