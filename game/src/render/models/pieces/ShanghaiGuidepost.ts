import * as THREE from 'three'
import { plate, ownedMaterial, canvasTexture, placeLocal, type ModuleContext } from '../PieceBuilder.ts'
import { drawMetroMark } from '../../cityBranding.ts'
import { isHighDetail, tierCylinderGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import type { Module } from '../../../sim/types.ts'

/** SJTU street lantern with a black mast and a tapered collar below the white crown. */
export function buildShanghaiGuidepost(ctx:ModuleContext,mod:Extract<Module,{type:'guidepost'}>):THREE.Group {
  const g=new THREE.Group();g.userData.guideCityStyle='shanghai'
  const grey=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#303439',roughness:.7}))
  const white=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#deded5',roughness:.8}))
  const pole=new THREE.Mesh(tierCylinderGeometry(.065,.085,2.85,24,8,4,true),grey)
  pole.rotation.x=Math.PI/2;pole.position.z=1.425;pole.name='shanghai-guide-mast';g.add(pole)
  const panel=(mat:THREE.Material,z:number,sx:number,sy:number,sz:number)=>{
    const m=new THREE.Mesh(tierPanelGeometry(sx,sy,sz,'y'),mat);m.position.z=z;g.add(m);return m
  }
  const housing=panel(white,3.49,.56,.56,.74);housing.name='shanghai-guide-lantern'
  panel(grey,.5,.18,.18,1)
  const collar=new THREE.Mesh(new THREE.CylinderGeometry(.285*Math.SQRT2,.11*Math.SQRT2,.32,4,1,!isHighDetail()),grey)
  collar.rotation.set(Math.PI/2,Math.PI/4,0,'XYZ')
  collar.position.z=2.97;collar.name='shanghai-guide-tapered-collar';g.add(collar)
  panel(grey,3.87,.60,.60,.035)
  if(typeof document!=='undefined') {
    const ink=ownedMaterial(ctx,new THREE.MeshBasicMaterial({transparent:true,alphaTest:.5,map:canvasTexture(256,320,c=>drawMetroMark(c,128,136,212,'#e60012','shanghai'))}))
    for(const [x,y,yaw] of [[0,-.282,0],[.282,0,Math.PI/2],[0,.282,Math.PI],[-.282,0,-Math.PI/2]]) {
      const face=plate(g,ink,.51,.68,x,y,3.48,yaw);face.name='shanghai-guide-red-emblem'
    }
  }
  return placeLocal(g,mod)
}
