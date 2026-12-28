import { roofSeams, dressKneeWall } from './ExitPortal.ts'
import { EXIT_EAVE, EXIT_KNEE } from './ExitLanding.ts'
import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { slab, ownedMaterial, type ModuleContext } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierBeamGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { EXIT_H, EXIT_BACK_Y } from '../../../sim/exits.ts'

/** P3–5/P7: flat silver fascia, charcoal portal and three completely glazed sides. */
export function buildWuhanCanopy(g:THREE.Group,ctx:ModuleContext,cx:number,width:number):void {
  const silver=ownedMaterial(ctx,createCommonStainless('satinSheet',{color:'#b8bdbd'}))
  const dark=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#41494b',metalness:.35,roughness:.6}))
  const stone=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#b0b1a7',roughness:.95}))
  const low=isLowDetail()
  const high=isHighDetail()
  const front=1.88,rear=EXIT_BACK_Y,depth=EXIT_EAVE-rear,side=width/2-.14,soffit=EXIT_H-.08
  const rounded=(name:string,x:number,y:number,z:number,w:number,d:number,h:number,material:THREE.Material,beamZ=false)=>{
    const geo=low
      ? (beamZ?tierBeamGeometry(w,d,h,'z'):new THREE.BoxGeometry(w,d,h))
      : new RoundedBoxGeometry(w,d,h,tierSegments(3,2,0),.012)
    const m=new THREE.Mesh(geo,material);m.position.set(x,y,z);m.name=name;g.add(m);return m
  }
  roofSeams(g, ctx, cx, width, () => EXIT_H+.28)
  rounded('wuhan-flat-silver-roof',cx,(rear+EXIT_EAVE)/2,EXIT_H+.10,width,depth,.36,silver)
  // Two folded fascia edges with a recessed dark reveal, segmented as the supplied roof.
  if(!low){
    for(const z of [EXIT_H+.27,EXIT_H-.015])for(const y of [rear-.015,EXIT_EAVE+.015]){
      slab(g,silver,cx,y,z,width,.06,.065)
    }
  }
  for(const s of [-1,1]){
    const x=cx+s*side,len=front-rear
    dressKneeWall(g, ctx, x, (rear+front)/2, len-.24, .28, false)
    const base=slab(g,stone,x,(rear+front)/2,EXIT_KNEE/2,.28,len-.24,EXIT_KNEE);base.name='wuhan-side-stone-base'
    const pane=new THREE.Mesh(tierPanelGeometry(.025,len,soffit-EXIT_KNEE,'x'),ctx.mats.glass)
    pane.position.set(x,(rear+front)/2,(soffit+EXIT_KNEE)/2);pane.name='wuhan-side-glass';g.add(pane)
    for(const y of [rear,front]){
      rounded('wuhan-portal-column',x,y,soffit/2,.28,.24,soffit,dark,true)
      if(!low) slab(g,stone,x,y,EXIT_KNEE/2,.31,.27,EXIT_KNEE)
    }
    if(!low){
      for(let i=1;i<6;i++){
        const y=rear+len*i/6
        const post=slab(g,dark,x,y,(soffit+EXIT_KNEE)/2,.055,.055,soffit-EXIT_KNEE);post.name='wuhan-side-mullion'
      }
      for(const z of [EXIT_KNEE+.04,1.48,2.39]){
        const bar=slab(g,dark,x,(rear+front)/2,z,.06,len,.055);bar.name='wuhan-glass-crossbar'
      }
    }
  }
  const glassW=width-.28
  const back=new THREE.Mesh(tierPanelGeometry(glassW,.025,soffit-EXIT_KNEE,'y'),ctx.mats.glass)
  back.position.set(cx,rear,(soffit+EXIT_KNEE)/2);back.name='wuhan-rear-glass';g.add(back)
  const base=slab(g,stone,cx,rear,EXIT_KNEE/2,width-.56,.28,EXIT_KNEE);base.name='wuhan-rear-stone-base'
  if(!low){
    for(const z of [EXIT_KNEE+.04,1.48,2.39])slab(g,dark,cx,rear,z,glassW,.06,.055)
    for(let i=1;i<4;i++)slab(g,dark,cx-glassW/2+glassW*i/4,rear,(soffit+EXIT_KNEE)/2,.055,.055,soffit-EXIT_KNEE)
  }
  // The rolled shutter is retracted: a real perforated strip below the plate.
  const w=width-.56,h=.20
  let shutterGeo:THREE.BufferGeometry
  if(low){
    shutterGeo=new THREE.PlaneGeometry(w,h)
  } else {
    const shape=new THREE.Shape()
    shape.moveTo(-w/2,-h/2);shape.lineTo(w/2,-h/2);shape.lineTo(w/2,h/2);shape.lineTo(-w/2,h/2);shape.closePath()
    const baseN=Math.max(8,Math.floor(w/.15))
    const n=high?baseN:Math.max(4,Math.floor(baseN/2))
    const rows=high?3:2
    const pitch=w/n
    for(let row=0;row<rows;row++)for(let i=0;i<n;i++){
      const x=-w/2+(i+.2)*pitch,z=(high?-.078:-.048)+row*(high?.058:.074),hole=new THREE.Path()
      hole.moveTo(x,z);hole.lineTo(x,z+.023);hole.lineTo(x+pitch*.60,z+.023);hole.lineTo(x+pitch*.60,z);hole.closePath();shape.holes.push(hole)
    }
    shutterGeo=new THREE.ExtrudeGeometry(shape,{depth:.025,bevelEnabled:false})
  }
  const shutter=new THREE.Mesh(shutterGeo,silver)
  shutter.rotation.x=Math.PI/2;shutter.position.set(cx,front+.135,EXIT_H-.94);shutter.name='wuhan-perforated-shutter';g.add(shutter)
  if(high) for(let i=1;i<Math.ceil(width/.65);i++)slab(g,dark,cx-width/2+i*width/Math.ceil(width/.65),EXIT_EAVE+.046,EXIT_H+.10,.009,.005,.30)
  if(!low) {
    for(const y of [-4.6,-2.6,-.6,1.2]){
      const lamp=slab(g,ctx.mats.glow,cx,y,soffit-.015,.13,.55,.025);lamp.name='wuhan-soffit-light'
    }
  }
}
