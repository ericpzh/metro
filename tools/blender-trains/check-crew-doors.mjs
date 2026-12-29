// Run after staging all car tiers. Exercise the same rig as Train Studio.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from '../../game/node_modules/three/build/three.module.js'
import { GLTFLoader } from '../../game/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import { bindDriverCab, StudioDriver } from '../../model/src/trains/driver.js'
import { bindSections, trainSection } from '../../game/src/render/trainSection.ts'
import { STAGING_ROOT, STOCK_SPECS } from './catalog.mjs'

// No texture decoding is needed for a vertex clearance check.
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({width:1, height:1})
const driver = Object.create(StudioDriver.prototype)
driver.rig = {root:new THREE.Group()}
const bands = [[.977,1.073],[1.467,1.563],[2.242,2.469]]

// Bound the trailing edge over each guide's entire height, including
// long triangles without a vertex inside the guide's vertical span.
function sampleEdges(leaf) {
  leaf.node.updateWorldMatrix(true,true)
  const points = []
  leaf.node.traverse(mesh => {
    if (!mesh.isMesh) return
    const {index,attributes:{position}} = mesh.geometry
    const p = Array.from({length:position.count},(_,i) =>
      new THREE.Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld))
    for (const v of p) if (bands.some(([a,b]) => v.y >= a && v.y <= b)) points.push(v)
    const levels = bands.flat()
    for (let i=0;i<(index?.count ?? p.length);i++) {
      const j = i%3 === 2 ? i-2 : i+1
      const a = p[index ? index.getX(i) : i], b = p[index ? index.getX(j) : j]
      for (const y of levels) if ((y-a.y)*(y-b.y)<0)
        points.push(a.clone().lerp(b,(y-a.y)/(b.y-a.y)))
    }
  })
  const inverse = leaf.hinge.matrixWorld.clone().invert()
  return points.map(p=>p.applyMatrix4(inverse))
}

for (const tier of ['high','balanced','low']) {
  let worst = Infinity, count = 0
  for (const stock of 'ABCDL') for (const end of ['lead','trail']) {
    const nose = end === 'lead' ? 1 : -1
    const bytes = readFileSync(join(STAGING_ROOT,tier,'train-'+stock.toLowerCase()+'-cab-'+end+'.glb'))
    const {scene} = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
    scene.updateMatrixWorld(true)
    const cab = bindDriverCab(scene,STOCK_SPECS[stock].width,stock)
    assert.equal(cab?.panels.length,2,stock+' cab doors')
    scene.updateMatrixWorld(true)
    const fit = bindSections(scene,new THREE.Matrix4(),true)
    for (const city of stock==='A' ? ['shanghai','guangzhou','shenzhen','zhengzhou','chengdu','shanghai'] : ['guangzhou']) {
      const section = trainSection(city,stock)
      fit(section)
      for (const leaf of cab.panels) {
        assert.equal(leaf.nose,nose)
        const frame = leaf.hardware.frame
        assert.equal(frame.scale.x,nose)
        if (stock === 'L') {
          const [waist, upper, lower] = section
          const p = new THREE.Vector3()
          frame.updateWorldMatrix(true,true)
          frame.traverse(mesh => {
            if (!mesh.isMesh) return
            const pos = mesh.geometry.attributes.position
            for (let i=0;i<pos.count;i++) {
              p.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld)
              const wall = STOCK_SPECS.L.width/2 - Math.max((waist-p.y)*lower,(p.y-waist)*upper)
              assert(Math.abs(p.z) < wall-.02, tier+' '+end+' exposed '+mesh.name)
            }
          })
        }
        if (stock === 'D') {
          const metal = new THREE.Box3().setFromObject(frame)
          assert(Math.max(-metal.min.z,metal.max.z) < 1.61, tier+' '+end+' exterior hinge')
          // Sight across the opening between the straight post and curved
          // seal. White lining must close the gap ahead of the partition.
          const portal = scene.getObjectByName('metro-door-portal')
          for (const height of [1.05,1.25,1.52,1.85,2.13,2.29]) {
            const ray = new THREE.Raycaster(new THREE.Vector3(leaf.x,height,-leaf.side*1.537),
              new THREE.Vector3(-nose,0,0),0,.42)
            const hit = ray.intersectObject(portal)[0]
            assert.equal(hit?.object.material.name,'cabinLining',tier+' '+end+' open jamb '+height)
          }
        }
        const fixed = new THREE.Box3().setFromObject(frame.getObjectByName('CrewHingeHousing'))
          .union(new THREE.Box3().setFromObject(frame.getObjectByName('CrewHingeRails')))
        const points = sampleEdges(leaf)
        assert(points.length && !fixed.isEmpty())
        const bank = leaf.side>0 ? 'plus' : 'minus'
        for (let i=0;i<=52;i++) {
          driver.pose(cab,'berth-hold',.44+i*.005,bank,0)
          leaf.hinge.updateWorldMatrix(true,false)
          const m = leaf.hinge.matrixWorld.elements
          for (const v of points) {
            const gap = nose * (m[0]*v.x+m[4]*v.y+m[8]*v.z+m[12]-(nose > 0 ? fixed.max.x : fixed.min.x))
            worst = Math.min(worst,gap)
            if (!(gap>.003)) assert.fail([tier,stock,end,city,bank,i,gap].join(' '))
          }
          count++
        }
        driver.pose(cab,'idle',0,bank,0)
      }
    }
  }
  console.log(tier,count,'poses, minimum longitudinal clearance',(worst*1000).toFixed(2),'mm')
}
