import { buildTrain, createModelMaterials, disposeModelMaterials, disposeObject } from '../../game/src/render/models.ts'
import { withModelDetail } from '../../game/src/render/models/tierGeometry.ts'
import { stubCanvas } from '../../game/test/support/stub-canvas.mjs'
import { writeFileSync } from 'node:fs'

globalThis.document = {createElement(){const c={width:0,height:0};const {g}=stubCanvas();g.canvas=c;c.getContext=()=>g;return c}}
const mats=createModelMaterials()
const result={}
for(const stock of 'ABCDL'){
  const root=withModelDetail('high',()=>buildTrain(mats,{x:0,y:0,z:0,stock,cars:1,doorsOpen:false,colour:'#287db2',dirSign:1,yaw:0}))
  root.updateMatrixWorld(true)
  const parts=result[stock.toLowerCase()]={}
  root.traverse(o=>{
    if(!o.isMesh||!o.name.startsWith('cab-wiper-'))return
    const g=o.geometry.clone().applyMatrix4(o.matrixWorld)
    g.computeBoundingBox()
    if(g.boundingBox.min.x>0) parts[o.name]=Array.from(g.attributes.position.array)
    g.dispose()
  })
  disposeObject(root)
}
disposeModelMaterials(mats)
writeFileSync('.preview/wipers.json',JSON.stringify(result))
