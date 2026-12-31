import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Color, CubeTexture, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Raycaster, Scene, TextureLoader, Vector3, Vector4 } from 'three'
import { PanoramaGround } from '../src/render/scene/systems/PanoramaGround.ts'
import { TREE_VARIANTS } from '../src/sim/trees.ts'
import { CityBlocks } from '../src/render/scene/systems/CityBlocks.ts'
import { stationFrontage } from '../src/render/scene/systems/StationFrontage.ts'
import { SkyPanorama } from '../src/render/scene/systems/SkyPanorama.ts'
import { addStationLights } from '../src/render/scene/lightRig.ts'
import { outdoorDaylight, skyIntensity, SkySystem } from '../src/render/scene/systems/SkySystem.ts'
import { cloneState, toState } from '../src/build/model/State.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { normalizeSkyStyle, SKY_STYLES } from '../src/sim/skyStyles.ts'
import { cameraRig } from './support/camera-rig.mjs'

const HOUR = 3600

test('frontage uses surface limits and connects only unobstructed outer road ends', () => {
  const road = {type:'road',id:'r',x:-10,y:-3,z:0,rot:3,w:20,d:6,cfg:{direction:'two-way'}}
  const cells = [{x:120,y:0,z:-12,fill:'solid'},{x:14,y:7,z:0,fill:'void'}]
  const station = {cells,modules:[road]}
  const plan = stationFrontage(station)
  assert.equal(plan.bounds.x1,28)
  assert.deepEqual(plan.links.map(l => [l.vertical,l.high,l.lo,l.hi,l.length]),
    [[false,false,-3,3,14],[false,true,-3,3,19]])
  const dug = {cells:[...cells,{x:12,y:1,z:0,fill:'void'}],modules:[road]}
  assert.deepEqual(stationFrontage(dug).links,[plan.links[0]])
  const built = {cells,modules:[road,{type:'tree',id:'t',x:13,y:0,z:0,cfg:{}}]}
  assert.deepEqual(stationFrontage(built).links,[plan.links[0]])
  assert.equal(stationFrontage({cells,modules:[{...road,z:5}]}).links.length,0)
  const city = new CityBlocks(new Vector4(),new Color())
  const camera = new PerspectiveCamera()
  city.update('cbd',plan.bounds,camera,station)
  const apron = city.getObjectByName('Station frontage')
  assert.deepEqual(new Raycaster().intersectObject(apron),[])
  const count = apron.geometry.index.count
  city.update('cbd',plan.bounds,camera,station)
  assert.equal(city.getObjectByName('Station frontage'),apron)
  city.update('cbd',plan.bounds,camera,built)
  assert.notEqual(city.getObjectByName('Station frontage').geometry.index.count,count)
  city.update('cbd',plan.bounds,camera,station)
  assert.equal(city.getObjectByName('Station frontage').geometry.index.count,count)
  city.update('cbd',null,camera,station)
  assert.equal(city.visible,false)
  city.dispose()
})

test('Tanwei joins both ends of the main boulevard and the two clear perpendicular streets', () => {
  const station = JSON.parse(readFileSync(new URL('../src/data/tanwei-station.json',import.meta.url),'utf8'))
  const before = JSON.stringify(station)
  const {links,tracks} = stationFrontage(station)
  assert.deepEqual(links.map(l=>[l.vertical,l.high,l.lo,l.hi]),[
    [true,false,-26,-20],[true,false,32,38],[false,false,15,27],[false,true,15,27],
  ])
  assert.deepEqual(
    tracks.map(t=>[t.vertical,t.high,t.lo,t.hi,t.cap,t.z,t.railing]).sort((a,b)=>(a[1]-b[1])||(a[2]-b[2])),
    [
      [false,false,-9,-6,-90,11,'sound-barrier-half'],
      [false,false,6,9,-90,11,'sound-barrier-half'],
      [false,true,-9,-6,91,11,'sound-barrier-half'],
      [false,true,6,9,91,11,'sound-barrier-half'],
    ],
  )
  assert.equal(JSON.stringify(station)===before,true)
})

test('ground and bridge tracks extend into the backdrop and clear corridor buildings and forest hills', () => {
  const trackA = {
    type:'track', id:'ta', x:0, y:0, z:1, w:20, d:3, rot:1,
    cfg:{ line:'1', power:'catenary', catenaryStyle:'gantry', bridge:true, trackBed:'ballast', bridgeRailing:'none', bridgeStopper:'start' },
  }
  const trackB = {
    type:'track', id:'tb', x:5, y:0, z:1, w:20, d:3, rot:1,
    cfg:{ line:'1', power:'catenary', catenaryStyle:'gantry', bridge:true, trackBed:'ballast', bridgeRailing:'none' },
  }
  const bridge = {
    type:'track', id:'br', x:12, y:6, z:11, w:16, d:3, rot:0,
    cfg:{ line:'2', power:'third-rail', bridge:true, bridgeRailing:'sound-barrier-half', bridgeStopper:'start' },
  }
  const tunnel = {
    type:'track', id:'tu', x:-12, y:0, z:1, w:16, d:3, rot:1,
    cfg:{ line:'1', power:'catenary', tunnel:true },
  }
  // Road below the elevated bridge on the east side must not block the bridge.
  const underRoad = { type:'road', id:'ur', x:29, y:4, z:0, rot:2, w:6, d:10, cfg:{ direction:'two-way' } }
  // Painted ground past the north track ends must not block ground track extension;
  // a wall at the south end of trackB blocks that south end.
  const cells = [
    { x:-1, y:20, z:0, fill:'solid', finish:'floor.gravel', tag:'painted-ground' },
    { x:4, y:20, z:0, fill:'solid', finish:'floor.gravel', tag:'painted-ground' },
    { x:3, y:-2, z:1, fill:'solid' },
    { x:4, y:-2, z:2, fill:'solid' },
  ]
  const station = { cells, modules:[trackA, trackB, bridge, tunnel, underRoad] }
  const plan = stationFrontage(station)
  assert.deepEqual(
    plan.tracks.map(t=>[t.vertical,t.high,t.lo,t.hi,t.z,t.ballast]).sort((a,b)=>(a[4]-b[4])||(a[2]-b[2])),
    [
      [true,true,-2,1,1,true],
      [true,true,3,6,1,true],
      [false,true,6,9,11,false],
    ],
  )
  // An excavation hole in front of trackA's north end blocks only trackA.
  const dugPlan = stationFrontage({ cells:[...cells, { x:0, y:22, z:0, fill:'void' }], modules:station.modules })
  assert.equal(dugPlan.tracks.length, 2)

  const camera = new PerspectiveCamera(60, 1.5, 0.5, 1000)
  camera.position.set(0, -40, 20)
  camera.lookAt(0, 10, 2)
  camera.updateMatrixWorld()

  for (const style of ['cbd', 'apartments', 'trees']) {
    const city = new CityBlocks(new Vector4(), new Color())
    city.update(style, plan.bounds, camera, station, 'high')
    city.updateMatrixWorld()
    const trackMeshes = []
    city.traverse(o => { if (o.isMesh && o.name === 'Backdrop tracks') trackMeshes.push(o) })
    assert.equal(trackMeshes.length, 2, `${style}: north ground tracks and east bridge track meshes`)
    for (const m of trackMeshes) {
      assert.deepEqual(new Raycaster().intersectObject(m), [])
      m.geometry.computeBoundingBox()
      assert.ok(m.geometry.boundingBox.max.y > 400, `${style}: extended tracks reach the horizon`)
    }
    const eastMesh = city.children[4].children[3].getObjectByName('Backdrop tracks')
    assert.ok(eastMesh, `${style}: east bridge track sits on always-visible street group`)
    eastMesh.geometry.computeBoundingBox()
    assert.ok(eastMesh.geometry.boundingBox.max.z > 11, `${style}: elevated bridge track keeps viaduct height`)

    if (style !== 'trees') {
      // No shop building on the north or east side may intrude into the extended rail corridors.
      const northShops = city.children[5].children[0]
      for (const shop of northShops.children) {
        shop.geometry.computeBoundingBox()
        const world = shop.geometry.boundingBox.clone().applyMatrix4(shop.matrixWorld)
        assert.ok(world.max.x <= -2 || world.min.x >= 6, `${style}: north shop clears ground tracks [${world.min.x}, ${world.max.x}]`)
      }
      const eastShops = city.children[5].children[3]
      for (const shop of eastShops.children) {
        shop.geometry.computeBoundingBox()
        const world = shop.geometry.boundingBox.clone().applyMatrix4(shop.matrixWorld)
        assert.ok(world.max.y <= 5.5 || world.min.y >= 9.5, `${style}: east shop clears elevated bridge [${world.min.y}, ${world.max.y}]`)
      }
    } else {
      // Forest tiles cut terrain flat inside the north rail corridor.
      const northStreet = city.children[4].children[0]
      for (const obj of northStreet.children) {
        if (!obj.isMesh || obj.name !== 'Forest tile') continue
        const pos = obj.geometry.getAttribute('position')
        const pt = new Vector3()
        for (let i = 0; i < pos.count; i++) {
          pt.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld)
          if (pt.x >= -1.5 && pt.x <= 5.5 && pt.y > plan.bounds.y1 + 12) {
            assert.ok(pt.z <= 1.25, `forest corridor vertex at (${pt.x.toFixed(1)},${pt.y.toFixed(1)}) stays flat, got z=${pt.z}`)
          }
        }
      }
    }

    // Rebuilding inside the same bounds when north/east ends are capped removes them and opens south/west ends.
    const capped = {
      cells,
      modules:[
        { ...trackA, cfg:{ ...trackA.cfg, bridgeStopper:'end' } },
        { ...trackB, cfg:{ ...trackB.cfg, bridgeStopper:'end' } },
        { ...bridge, cfg:{ ...bridge.cfg, bridgeStopper:'end' } },
        tunnel, underRoad,
      ],
    }
    city.update(style, plan.bounds, camera, capped, 'high')
    assert.equal(city.children[4].children[0].getObjectByName('Backdrop tracks'), undefined, `${style}: north end capped`)
    assert.equal(city.children[4].children[3].getObjectByName('Backdrop tracks'), undefined, `${style}: east end capped`)
    assert.ok(city.children[4].children[2].getObjectByName('Backdrop tracks'), `${style}: south end of trackA now open`)
    assert.ok(city.children[4].children[1].getObjectByName('Backdrop tracks'), `${style}: west end of bridge now open`)
    city.dispose()
  }
})

test('Tanwei backdrop detail switches in place, releasing the previous meshes and preserving connections', t => {
  const data = JSON.parse(readFileSync(new URL('../src/data/tanwei-station.json',import.meta.url),'utf8'))
  const camera = new PerspectiveCamera()
  const {bounds,links} = stationFrontage(data)
  for (const style of ['cbd','apartments','trees']) {
    const city = new CityBlocks(new Vector4(),new Color())
    let previous, layout
    const totals = []
    for (const quality of ['high','balanced','low','high']) {
      const plan = stationFrontage(data,quality)
      assert.deepEqual(plan.bounds,bounds)
      assert.deepEqual(plan.links,links)
      city.update(style,bounds,camera,data,quality)
      if (previous) assert.equal(previous.size,0)
      const geometries = new Set(), placements = []
      let triangles = 0
      city.updateMatrixWorld()
      city.traverse(obj => {
        if (!obj.isMesh) return
        triangles += obj.geometry.index.count/3
        placements.push(obj.matrixWorld.toArray())
        geometries.add(obj.geometry)
      })
      if (layout) assert.deepEqual(placements,layout)
      layout = placements
      totals.push(triangles)
      for (const g of geometries) g.addEventListener('dispose',()=>geometries.delete(g))
      previous = geometries
      const row = city.children[0]
      city.update(style,bounds,camera,data,quality)
      assert.equal(city.children[0],row)
    }
    t.diagnostic(style+' triangles '+totals.join(' / '))
    assert.ok(totals[0]>totals[1] && totals[1]>totals[2] && totals[2]>0)
    const limit = style==='trees' ? .30 : .10
    assert.ok(totals[2] < limit*totals[0], 'Low exceeds its Tanwei triangle budget')
    assert.equal(totals[0],totals[3])
    city.update(style,null,camera,data,'low')
    assert.equal(previous.size,0)
    city.dispose()
    assert.equal(previous.size,0)
  }
})

test('urban scenery stays outside the station, reuses models and clears near-side sight lines', () => {
  const city = new CityBlocks(new Vector4(), new Color())
  const bounds = {x0:-90, x1:89, y0:-45, y1:44}
  const camera = new OrthographicCamera()
  camera.position.set(0,-120,10)
  camera.lookAt(0,0,2)
  city.update('cbd', bounds, camera)
  assert.deepEqual(city.children.slice(0,4).map(row => row.visible), [true,false,false,false])
  const row = city.children[0]
  const meshes = []
  city.traverse(obj => { if (obj.isMesh) meshes.push(obj) })
  assert.ok(city.children[4].children.every(side=>side.visible), 'near-side streets remain visible')
  assert.ok(new Set(meshes.map(mesh => mesh.geometry)).size < meshes.length)
  city.updateMatrixWorld()
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox()
    const box = mesh.geometry.boundingBox
    const world = box.clone().applyMatrix4(mesh.matrixWorld)
    assert.ok(world.max.x <= bounds.x0 + 1e-5 || world.min.x >= bounds.x1 + 1 - 1e-5 ||
      world.max.y <= bounds.y0 + 1e-5 || world.min.y >= bounds.y1 + 1 - 1e-5)
    assert.ok(box.min.z >= 0)
    assert.equal(mesh.parent.position.z, 1)
    assert.deepEqual(new Raycaster().intersectObject(mesh), [])
  }
  assert.ok(meshes.some(mesh => mesh.position.y >= 400), 'distant blocks reach the haze')
  const near = meshes.find(mesh => mesh.position.y===0)
  assert.ok(meshes.find(mesh => mesh.position.y === 144).geometry.index.count < near.geometry.index.count / 5)
  assert.ok(near.geometry.attributes.paint.array.some((v,i) => i%4===3 && v===4), 'street trees')
  camera.lookAt(100,0,2)
  city.update('cbd', {...bounds}, camera)
  assert.equal(city.children[0], row)
  assert.ok(city.children[3].visible)
  camera.lookAt(0,-120,0)
  city.update('cbd', bounds, camera)
  assert.ok(city.children.every(side => side.visible), 'overhead views show a complete district')
  const maxHeight = () => {
    let height=0
    city.traverse(mesh=>{
      if (!mesh.isMesh) return
      mesh.geometry.computeBoundingBox()
      height=Math.max(height,mesh.geometry.boundingBox.max.z)
    })
    return height
  }
  assert.ok(maxHeight() > 60)
  city.update('apartments', bounds, camera)
  assert.ok(maxHeight() < 32)
  city.update('trees',bounds,camera)
  assert.ok(city.visible)
  assert.ok(maxHeight() > 35)
  city.update('clouds',bounds,camera)
  assert.equal(city.visible,false)
  city.update('cbd', null, camera)
  assert.equal(city.visible, false)
  city.dispose()
})

test('automatic city lots reuse Guangzhou buildings with stable footprints and night lighting', () => {
  const city = new CityBlocks(new Vector4(),new Color())
  const camera = new PerspectiveCamera()
  const {bounds} = stationFrontage({cells:[{x:14,y:7,z:0,fill:'void'}],modules:[]})
  for (const style of ['apartments','cbd']) {
    const expected = ['apartments','qilou','village','store','shopfront']
    if (style==='cbd') expected.push('mall','office','residence')
    let first
    for (const quality of ['high','balanced','low']) {
      city.update(style,bounds,camera,null,quality)
      const models = new Map(), lots = []
      city.traverse(mesh=>{
        const geo = mesh.geometry
        if (!geo?.name.startsWith('building-')) return
        const variant = geo.name.slice('building-'.length)
        if (models.has(variant)) assert.equal(models.get(variant),geo)
        models.set(variant,geo)
        geo.computeBoundingBox()
        const {min,max} = geo.boundingBox
        assert.ok(min.z>=.17 && min.y>=0 && max.y<=21)
        assert.ok(Math.max(-min.x,max.x)*mesh.scale.x<=12.001)
        if (max.z>32) assert.ok(mesh.position.y>=39)
        assert.ok(geo.attributes.paint.array.some((v,i)=>i%4===3 && v>=1 && v<=3))
        lots.push([variant,mesh.position.x,mesh.position.y,mesh.scale.x])
      })
      assert.deepEqual([...models.keys()].sort(),expected.sort())
      first ??= lots
      assert.deepEqual(lots,first)
    }
  }
  city.dispose()
})

test('all three backdrops match Unity tier budgets and release forest tiles on resize', () => {
  const city = new CityBlocks(new Vector4(),new Color())
  const camera = new PerspectiveCamera()
  const data = {cells:[{x:14,y:7,z:0,fill:'void'}],modules:[]}
  const {bounds} = stationFrontage(data)
  // Match StationRenderTests.HideUiPanoramaSwitchesDetailWithoutMovingTheCity.
  const expected = {
    cbd: [334522,159868,30274],
    apartments: [295404,152008,28634],
    trees: [312536,214760,90344],
  }
  for (const [style,totals] of Object.entries(expected)) {
    const counts = ['high','balanced','low'].map(quality=>{
      city.update(style,bounds,camera,data,quality)
      let triangles = 0
      city.traverse(m=>{
        if (m.isMesh && m.name!=='Station frontage') triangles+=m.geometry.index.count/3
      })
      if (style==='trees') {
        const tile = city.getObjectByName('Forest tile')
        assert.ok(tile.geometry.getAttribute('paint').array.some((v,i)=>i%4===3 && v===4))
        camera.lookAt(1,0,0)
        city.update(style,bounds,camera,data,quality)
        assert.equal(city.getObjectByName('Forest tile'),tile)
      }
      return triangles
    })
    assert.deepEqual(counts,totals)
  }
  const tile = city.getObjectByName('Forest tile')
  let disposed = false
  tile.geometry.addEventListener('dispose',()=>{disposed=true})
  city.update('trees',{...bounds,x1:bounds.x1+30},camera,null,'low')
  assert.ok(disposed)
  city.dispose()
})

test('frontage replaces distant proxies with shared station props only near the camera', () => {
  const material = new MeshBasicMaterial()
  const mats = {outdoorSurface:material,benchWood:material,benchPowderCoat:material,steel:material,benchWeld:material,
    treeVariantBark:TREE_VARIANTS.map(()=>material),treeVariantLeaves:TREE_VARIANTS.map(()=>material)}
  const city = new CityBlocks(new Vector4(),new Color(),mats)
  const camera = new PerspectiveCamera(140,2,.1,500)
  const data = {cells:[{x:14,y:7,z:0,fill:'void'}],modules:[]}
  const {bounds} = stationFrontage(data)
  try {
    for (const quality of ['high','balanced','low']) for (const style of ['trees','cbd','apartments']) {
      const draw = () => {
        camera.lookAt(14,7,1)
        camera.updateMatrixWorld()
        city.update(style,bounds,camera,data,quality)
      }
      camera.position.set(14,7,180)
      draw()
      const apron = city.getObjectByName('Station frontage')
      const distant = apron.geometry.index.array.slice()
      const verge = city.getObjectByName(style==='trees'?'Forest tile':'City verge')
      const proxies = verge.geometry.index.array.slice()
      camera.position.set(14,7,19)
      draw()
      const oak = apron.getObjectByName('Frontage oak')
      assert.ok(oak.isInstancedMesh && oak.count>0)
      assert.ok(apron.getObjectByName('Frontage bench').count>0)
      assert.ok(apron.getObjectByName('Frontage bush').count>0)
      assert.equal(!!apron.getObjectByName('Frontage grass'),quality!=='low')
      assert.ok(verge.children.some(m=>m.count>0),style)
      assert.ok(verge.geometry.index.array.some((v,i)=>v!==proxies[i]),style)
      if (style!=='trees' && quality!=='low') {
        assert.ok(verge.getObjectByName('Frontage grass').count>0)
        assert.ok(city.getObjectsByProperty('name','Frontage bush').some(m=>m.parent!==apron && m.count>0))
      }

      assert.notEqual(oak.material, material)
      assert.ok(oak.material.customProgramCacheKey().includes('backdrop-haze'))
      const shader = {
        uniforms: {},
        vertexShader: '#include <common>\n#include <project_vertex>',
        fragmentShader: '#include <fog_pars_fragment>\n#include <fog_fragment>',
      }
      oak.material.onBeforeCompile(shader, null)
      assert.ok(shader.uniforms.backdropHaze)
      assert.ok(shader.uniforms.backdropInnerBounds)
      assert.equal(shader.uniforms.backdropDepthLimit.value, 440)
      assert.ok(shader.vertexShader.includes('vBackdropWorldXY'))
      assert.ok(shader.fragmentShader.includes('exp(-bdOutDist * 0.0085)'))
      assert.notDeepEqual(apron.geometry.index.array,distant)
      assert.deepEqual(new Raycaster().intersectObject(apron),[])
      camera.position.z = 180
      draw()
      assert.ok(apron.children.every(m=>!m.visible))
      assert.deepEqual(apron.geometry.index.array,distant)
      assert.ok(verge.geometry.index.array.every((v,i)=>v===proxies[i]))
      camera.position.z = 19
      draw()
      assert.ok(apron.getObjectByName('Frontage oak')===oak)
    }
  } finally {
    city.dispose()
    material.dispose()
  }
})

test('the procedural sky renders immediately without photo requests', t => {
  t.mock.method(TextureLoader.prototype, 'load', () => assert.fail('unexpected photo request'))
  const scene = new Scene()
  const panorama = new SkyPanorama(scene)
  const clouds = new CubeTexture()
  const mesh = scene.getObjectByName('Distant sky panorama')
  panorama.show(new Vector4(),new Color(),clouds)
  assert.equal(mesh.material.uniforms.clouds.value,clouds)
  assert.ok(mesh.visible)
  const camera = new PerspectiveCamera()
  for (const sign of [-1,1]) {
    camera.lookAt(-1,sign*.001,0)
    camera.updateMatrixWorld()
    mesh.onBeforeRender({},scene,camera)
    assert.deepEqual(mesh.material.uniforms.viewToWorld.value,camera.matrixWorld)
  }
  panorama.dispose()
  clouds.dispose()
  assert.equal(scene.children.length,0)
})

test('shallow orthographic panoramas keep the near street in frame and restore editor clipping', () => {
  const { cam, ctx } = cameraRig()
  ctx.stationData = { skyStyle: 'cbd' }
  ctx.hideUI = true
  cam.camera.position.set(0, -120, 14)
  cam.camera.lookAt(0, 0, 2)
  cam.setOrtho(true)
  cam.ortho.updateMatrixWorld()
  const bottom = new Vector3(0, -1, -1).unproject(cam.ortho)
  assert.ok(bottom.z > 1, 'the lowest ray starts above the street')
  ctx.hideGround = true
  cam.syncOrtho()
  assert.equal(cam.ortho.near, 0.1)
  ctx.hideGround = false
  ctx.hideUI = false
  cam.syncOrtho()
  assert.equal(cam.ortho.near, 0.1)
})

test('underground views hide the generated streets and pavement until the camera resurfaces', () => {
  const pavement = new MeshBasicMaterial()
  const sky = new SkySystem(new Scene(), pavement)
  sky.clouds = new CubeTexture() // Skip browser canvas generation.
  const data = {cells:[{x:14,y:7,z:0,fill:'void'}],modules:[]}
  const {bounds} = stationFrontage(data)
  try {
    for (const style of ['cbd','apartments','trees']) {
      sky.setStyle(style)
      for (const camera of [new PerspectiveCamera(),new OrthographicCamera()]) {
        for (const z of [3,0.99,-14,1]) {
          camera.position.set(14,7,z)
          camera.updateMatrixWorld()
          sky.update(true,bounds,camera,data,'low')
          assert.equal(sky.ground.visible,z>=1)
          assert.equal(sky.city.visible,z>=1)
          assert.ok(sky.city.getObjectByName('Station frontage'))
        }
      }
    }
  } finally {
    sky.dispose()
    pavement.dispose()
  }
})

test('panorama pavement meets the inclusive street edges and leaves the station open', () => {
  const ground = new PanoramaGround(new MeshBasicMaterial())
  const bounds = { x0: -12, x1: 19, y0: 3, y1: 14 }
  const camera = new PerspectiveCamera(45, 2, 0.5, 2000)
  ground.update(bounds, camera)
  assert.equal(ground.geometry.index.count, 24)
  const positions = ground.geometry.attributes.position
  const version = positions.version
  camera.position.set(10, 5, 40)
  ground.update(bounds, camera)
  assert.equal(positions.version, version, 'ordinary camera movement reuses the same buffers')

  // The presentation mesh opts out of picking. Probe its triangles directly.
  const ray = new Raycaster(new Vector3(0, 0, 10), new Vector3(0, 0, -1))
  const surface = (x, y) => {
    ray.ray.origin.set(x, y, 10)
    const hits = []
    Mesh.prototype.raycast.call(ground, ray, hits)
    return hits[0]?.point.z
  }
  for (const [x, y] of [[-12.01, 8], [20.01, 8], [2, 2.99], [2, 15.01], [500, -500]]) {
    assert.equal(surface(x, y), 1)
    assert.deepEqual(ray.intersectObject(ground), [])
  }
  assert.equal(surface(19.99, 14.99), undefined)
  assert.equal(surface(0, 8), undefined)
  const ortho = new OrthographicCamera(-5000, 5000, 2000, -2000)
  ortho.position.x = 12000
  ground.update({ ...bounds, x1: 30 }, ortho)
  assert.equal(surface(25, 8), undefined)
  assert.equal(surface(16999, 8), 1)
  ground.geometry.dispose()
  ground.material.dispose()
})

test('outdoor lights dim at dusk and can restore their daytime intensities', () => {
  const scene = new Scene()
  const setDaylight = addStationLights(scene)
  const noon = scene.children.map(light => light.intensity)
  setDaylight(outdoorDaylight(18 * HOUR))
  const dusk = scene.children.map(light => light.intensity)
  setDaylight(outdoorDaylight(0))
  scene.children.forEach((light, index) => {
    assert.ok(dusk[index] < noon[index] && dusk[index] > light.intensity)
    assert.ok(light.intensity < noon[index] / 10)
  })
  setDaylight(outdoorDaylight(12 * HOUR))
  assert.deepEqual(scene.children.map(light => light.intensity), noon)
})

test('sky style survives cloning and save/reopen, with clouds for legacy saves', () => {
  const legacy = toState({ name: 'Station', seed: 1, cells: [], modules: [], lines: [] })
  for (const skyStyle of SKY_STYLES) {
    const saved = serialize(cloneState({ ...legacy, skyStyle }))
    const opened = parse(saved)
    assert.ok(opened.ok)
    assert.equal(opened.state.skyStyle, skyStyle)
  }
  const opened = parse(serialize(legacy))
  assert.ok(opened.ok)
  assert.equal(normalizeSkyStyle(opened.state.skyStyle), 'clouds')
})

test('sky has bright days, dark nights and gradual dawn/dusk', () => {
  const noon = skyIntensity(12 * HOUR)
  const midnight = skyIntensity(0)
  assert.equal(noon, 1)
  assert.ok(midnight > 0 && midnight < noon / 20, 'cloud silhouettes remain faintly visible at night')
  assert.equal(skyIntensity(23 * HOUR), midnight)
  for (const hour of [5.25, 5.5, 6, 6.5, 6.75]) {
    assert.ok(skyIntensity((hour - .01) * HOUR) < skyIntensity(hour * HOUR), 'dawn brightens gradually')
    assert.ok(skyIntensity((hour + 12 - .01) * HOUR) > skyIntensity((hour + 12) * HOUR), 'dusk darkens gradually')
  }
})

test('sky follows SIM time across midnight, backwards seeks and multiple days', () => {
  for (const hour of [0, 5.5, 6, 12, 17.5, 18.5, 23.99]) {
    const expected = skyIntensity(hour * HOUR)
    for (const day of [-2, -1, 0, 1, 12]) {
      assert.ok(Math.abs(skyIntensity((day * 24 + hour) * HOUR) - expected) < 1e-10)
    }
  }
  const paused = skyIntensity(18 * HOUR)
  skyIntensity(12 * HOUR)
  assert.equal(skyIntensity(18 * HOUR), paused, 'seeking back restores the same sky')
  assert.equal(skyIntensity(24 * HOUR - 1), skyIntensity(24 * HOUR), 'no midnight flash')
})

test('SceneRenderer applies night daylight only in Hide UI mode and keeps editing bright as daytime', () => {
  const src = readFileSync(new URL('../src/render/scene/SceneRenderer.ts', import.meta.url), 'utf8')
  assert.match(src, /!this\.standalonePresentation\s*&&\s*this\.ctx\.hideUI\s*\?\s*this\.daylight\s*:\s*1/,
    'night lighting must only apply in Hide UI mode; normal editing mode stays at full daytime brightness')
})
