import { dressKneeWall } from './ExitPortal.ts'
import { EXIT_EAVE, EXIT_KNEE } from './ExitLanding.ts'
import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { slab, plate, canvasTexture, ownedMaterial, type ModuleContext } from '../PieceBuilder.ts'
import { drawMetroMark } from '../../cityBranding.ts'
import { isLowDetail, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { EXIT_H, EXIT_REACH, EXIT_BACK_Y } from '../../../sim/exits.ts'

/** Zhaojiabang: a shallow silver barrel vault carried by red V braces. */
export function buildShanghaiCanopy(g:THREE.Group,ctx:ModuleContext,cx:number,width:number):void {
  const metal=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#5c6268',roughness:.65}))
  const silver=ownedMaterial(ctx,createCommonStainless('satinSheet',{color:'#bfc5c6'}))
  const red=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#9d4d45',metalness:.22,roughness:.58}))
  const stone=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#92938b',roughness:1}))
  const low=isLowDetail()
  const panelSlab=(mat:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,sign?:-1|1)=>{
    const m=new THREE.Mesh(tierPanelGeometry(sx,sy,sz,'y',undefined,sign),mat);m.position.set(x,y,z);g.add(m);return m
  }
  const half=width/2,side=half-.13,y0=-EXIT_REACH,y1=EXIT_EAVE,depth=y1-y0
  const vaultSegs=tierSegments(16,8,4)
  const vaultZ=(t:number)=>EXIT_H-.03+.34*4*t*(1-t)
  const vault=(segments:number)=>{
    const section=new THREE.Shape()
    for(const edge of [0,.16]) {
      for(let i=0;i<=segments;i++) {
        const t=edge===0?i/segments:1-i/segments
        const x=width*(t-.5), z=vaultZ(t)+edge
        if(edge===0&&i===0) section.moveTo(x,z)
        else section.lineTo(x,z)
      }
    }
    section.closePath()
    return new THREE.ExtrudeGeometry(section,{depth,bevelEnabled:false})
  }
  const roof=new THREE.Mesh(vault(vaultSegs),silver)
  roof.rotation.x=Math.PI/2;roof.position.set(cx,y1,0);roof.name='shanghai-vaulted-canopy';g.add(roof)
  if (!low) {
    for (let i=1;i<6;i++) {
      const rib = new THREE.Mesh(vault(vaultSegs), metal)
      rib.scale.set(1,1,.036/depth)
      rib.rotation.x = Math.PI/2
      rib.position.set(cx,y0+depth*i/6,.022)
      rib.name = 'shanghai-vault-rib'
      g.add(rib)
    }
  }
  const sideRoofTop=vaultZ(.13/width)+.02
  const start=EXIT_BACK_Y+.06,end=1.74,span=(1.85-EXIT_BACK_Y)/4
  for(const sign of [-1,1]) {
    const x=cx+sign*side
    dressKneeWall(g, ctx, x, (start+end)/2, end-start, .22, false)
    const base=panelSlab(stone,x,(start+end)/2,EXIT_KNEE/2,.22,end-start,EXIT_KNEE);base.name='shanghai-stone-plinth'
    for(let i=0;i<4;i++){
      const y=EXIT_BACK_Y+i*span,lo=i===0?0:EXIT_KNEE
      if(i===0||!low) {
        const postTop=i===0?sideRoofTop:EXIT_H
        const post=i===0?panelSlab(metal,x,y,(lo+postTop)/2,.12,.1,postTop-lo):slab(g,metal,x,y,(lo+postTop)/2,.12,.1,postTop-lo)
        post.name='shanghai-mullion'
      }
      const a=y+.055,b=i===3?.745:y+span-.055
      if(low) {
        if(i===0) {
          // One clear panel behind the large V brace carries all four bays at Low.
          const lowGeo=new THREE.PlaneGeometry(.745-a,EXIT_H-.08-(EXIT_KNEE+.01))
          lowGeo.rotateX(Math.PI/2).rotateZ(Math.PI/2)
          const pane=new THREE.Mesh(lowGeo,ctx.mats.glass)
          pane.position.set(x,(a+.745)/2,((EXIT_KNEE+.01)+EXIT_H-.08)/2)
          pane.name='shanghai-side-glass';g.add(pane)
        }
      } else {
        const pane=slab(g,ctx.mats.glass,x,(a+b)/2,((EXIT_KNEE+.01)+EXIT_H-.08)/2,.035,b-a,EXIT_H-.08-(EXIT_KNEE+.01))
        pane.name='shanghai-side-glass'
      }
    }
    const pier=panelSlab(metal,x,(.75+end)/2,(EXIT_KNEE+EXIT_H)/2,.22,end-.75,EXIT_H-EXIT_KNEE)
    pier.name='shanghai-logo-pier'
    const jamb=panelSlab(metal,x,1.85,EXIT_H/2,.22,.22,EXIT_H);jamb.name='shanghai-front-jamb'
    const footY=-.62, footZ=(EXIT_KNEE+.01)
    for(const topY of [-1.95,.70]) {
      const rise=EXIT_H-footZ, run=topY-footY
      const brace=panelSlab(red,x+sign*.075,(footY+topY)/2,(footZ+EXIT_H)/2,.10,.14,Math.hypot(rise,run))
      brace.rotation.x=-Math.atan2(run,rise);brace.name='shanghai-red-v-strut'
    }
    if(typeof document!=='undefined') {
      const mat=ownedMaterial(ctx,new THREE.MeshBasicMaterial({transparent:true,alphaTest:.5,map:canvasTexture(256,256,c=>{c.fillStyle='#efeee3';c.beginPath();c.arc(128,128,126,0,Math.PI*2);c.fill();drawMetroMark(c,128,128,214,'#e60012','shanghai')})}))
      plate(g,mat,.45,.45,x+sign*.115,1.16,2.68,sign*Math.PI/2).name='shanghai-entrance-side-logo'
    }
  }
  const rearPlinth=panelSlab(stone,cx,EXIT_BACK_Y,EXIT_KNEE/2,width-.38,.22,EXIT_KNEE);rearPlinth.name='shanghai-rear-plinth'
  const rearHalf=half-.18
  const rearShape=new THREE.Shape()
  rearShape.moveTo(-rearHalf,EXIT_KNEE)
  rearShape.lineTo(rearHalf,EXIT_KNEE)
  for(let i=vaultSegs;i>=0;i--) {
    const t=i/vaultSegs
    const rx=THREE.MathUtils.clamp(width*(t-.5),-rearHalf,rearHalf)
    const rt=rx/width+.5
    rearShape.lineTo(rx,vaultZ(rt)+.02)
  }
  rearShape.closePath()
  const rearGeo=low
    ? new THREE.ShapeGeometry(rearShape)
    : new THREE.ExtrudeGeometry(rearShape,{depth:.035,bevelEnabled:false})
  rearGeo.rotateX(Math.PI/2)
  const rearGlass=new THREE.Mesh(rearGeo,ctx.mats.glass)
  rearGlass.position.set(cx,EXIT_BACK_Y+(low?0:.0175),0)
  rearGlass.name='shanghai-rear-glass';g.add(rearGlass)
  if(!low) {
    const lampSegs=tierSegments(24,6,3)
    for(const x of [cx-width*.24,cx+width*.24])for(const y of [1.7,-.6,-3]){
      const lamp=new THREE.Mesh(new THREE.CylinderGeometry(.065,.065,.02,lampSegs),ctx.mats.glow)
      lamp.rotation.x=Math.PI/2;lamp.position.set(x,y,EXIT_H+.21);lamp.name='shanghai-downlight';g.add(lamp)
    }
  }
}
