import { roofSeams, dressKneeWall } from './ExitPortal.ts'
import { EXIT_EAVE, EXIT_KNEE } from './ExitLanding.ts'
import { buildNanjingRoofSign } from './NanjingRoofSign.ts'
import { drawNanjingLogo } from '../../nanjingBranding.ts'
import { bindArtworkTexture } from '../../artwork.ts'
import type { Module, StationData } from '../../../sim/types.ts'
import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { slab, ownedMaterial, canvasTexture, type ModuleContext } from '../PieceBuilder.ts'
import { isLowDetail, tierPanelGeometry, tierRodGeometry, tierSegments } from '../tierGeometry.ts'
import { EXIT_H, EXIT_BACK, EXIT_BACK_Y } from '../../../sim/exits.ts'

export function nanjingRoofHeight(y:number):number {
  return EXIT_H-.86*THREE.MathUtils.clamp((EXIT_BACK-y)/(EXIT_BACK-EXIT_BACK_Y),0,1)**2
}

function section(x:number,width:number,points:readonly (readonly [number,number])[],flatSheet=false):THREE.BufferGeometry {
  const s=new THREE.Shape();points.forEach(([y,z],i)=>i?s.lineTo(y,z):s.moveTo(y,z));s.closePath()
  const geo=flatSheet?new THREE.ShapeGeometry(s):new THREE.ExtrudeGeometry(s,{depth:width,bevelEnabled:false,steps:1})
  geo.applyMatrix4(new THREE.Matrix4().set(0,0,1,flatSheet?x:x-width/2, 1,0,0,0, 0,1,0,0, 0,0,0,1));return geo
}

type Point=readonly [number,number]
/** Clip glazing to the actual inclined rear face of the front portal column. */
function behindJamb(points:readonly Point[]):Point[]{
  const result:Point[]=[],distance=([y,z]:Point)=>0.55+.55*z/(EXIT_H-.04)-y
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],da=distance(a),db=distance(b)
    if(da>=0)result.push(a)
    if((da>=0)!==(db>=0)){const t=da/(da-db);result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])}
  }
  return result
}

export function drawNanjingPortalLabel(g:CanvasRenderingContext2D,station:string,stationEn:string,exitName:string):void {
  drawNanjingLogo(g,192,180,210);g.fillStyle='#14213f';g.textAlign='center';g.textBaseline='middle'
  g.font='42px "Microsoft YaHei",sans-serif';g.fillText(station,192,440,356)
  g.font='20px Arial,sans-serif';g.fillText((stationEn||'').toUpperCase(),192,492,356)
  const exit=exitName||'1'
  g.lineWidth=7;g.strokeStyle='#14213f';g.strokeRect(130,610,124,230);g.font='150px Arial,sans-serif';g.fillText(exit.replace(/(?:号口|出入口|出口|入口|口)$/u,''),192,735,115)
}

/** P5–7: silver sloping roof, broad white inclined portals and three sealed glass sides. */
export function buildNanjingCanopy(house:THREE.Group,ctx:ModuleContext,cx:number,width:number,mod:Extract<Module,{type:'exit'}>):void {
  const silver=ownedMaterial(ctx,createCommonStainless('satinSheet',{color:'#b8bfc0'}))
  const white=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#e4e6e1',metalness:.3,roughness:.52}))
  const dark=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#354044',roughness:.65}))
  const stone=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#a5aaa6',roughness:.95}))
  const profile=(steps:number)=>[...Array.from({length:steps+1},(_,i)=>EXIT_BACK_Y+(EXIT_BACK-EXIT_BACK_Y)*i/steps),EXIT_EAVE]
  const lowHeight=(y:number)=>{const mid=(EXIT_BACK_Y+EXIT_BACK)/2,left=y<mid?EXIT_BACK_Y:mid,right=y<mid?mid:EXIT_BACK;return THREE.MathUtils.lerp(nanjingRoofHeight(left),nanjingRoofHeight(right),(y-left)/(right-left))}
  const skin=(x:number,w:number,steps:number)=>{
    const ys=profile(steps)
    const top=ys.map(y=>[y,nanjingRoofHeight(y)] as const)
    return section(x,w,[...top,...[...ys].reverse().map(y=>[y,nanjingRoofHeight(y)-.16] as const)])
  }
  const steps=tierSegments(64,28,2)
  const low=isLowDetail()
  roofSeams(house, ctx, cx, width-.60, nanjingRoofHeight)
  const roof=new THREE.Mesh(skin(cx,width-.60,steps),silver);roof.name='nanjing-sloped-silver-roof';house.add(roof)
  for(const sign of [-1,1]){
    const x=cx+sign*(width/2-.20)
    const edge=new THREE.Mesh(skin(x,.30,steps),silver);edge.name='nanjing-folded-side-edge';house.add(edge)
    const jamb=new THREE.Mesh(section(x,.40,[[.55,0],[1.75,0],[2.30,EXIT_H-.04],[1.10,EXIT_H-.04]]),white)
    jamb.name='nanjing-inclined-front-jamb';house.add(jamb)
    if(typeof document!=='undefined'){
      const paint=(g:CanvasRenderingContext2D,data:StationData)=>{
        const next=data.modules.find(m=>m.id===mod.id),exit=(next?.type==='exit'?next.cfg.name:mod.cfg.name)||'1'
        drawNanjingPortalLabel(g,data.name,data.nameEn||'',exit)
      }
      const map=canvasTexture(384,960,g=>paint(g,ctx.data)),ink=ownedMaterial(ctx,new THREE.MeshBasicMaterial({transparent:true,map}))
      const z0=.35,z1=2.65,back=(z:number)=>.55+.55*z/(EXIT_H-.04),front=(z:number)=>back(z)+1.2,xx=x+sign*.202
      const p=[xx,back(z0)+.12,z0,xx,front(z0)-.12,z0,xx,front(z1)-.12,z1,xx,back(z1)+.12,z1]
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(sign>0?[0,0,1,0,1,1,0,1]:[1,0,0,0,0,1,1,1],2));geo.setIndex(sign>0?[0,1,2,0,2,3]:[0,2,1,0,3,2]);geo.computeVertexNormals()
      const face=new THREE.Mesh(geo,ink);face.name='nanjing-portal-live-label';house.add(face);bindArtworkTexture(house,map,paint)
    }

    // Glass and stone stop behind the inclined column's rear face.
    const back=(z:number)=>0.55+.55*z/(EXIT_H-.04)
    const plinth=new THREE.Mesh(section(x,.27,[[EXIT_BACK_Y,0],[back(0),0],[back(EXIT_KNEE),EXIT_KNEE],[EXIT_BACK_Y,EXIT_KNEE]]),stone)
    plinth.name='nanjing-stone-plinth';house.add(plinth)
    dressKneeWall(house, ctx, x, (EXIT_BACK_Y+0.55)/2, 0.55-EXIT_BACK_Y, .27, false)
    const glazing=(n:number)=>section(x,.025,behindJamb([...profile(n).map(y=>[y,nanjingRoofHeight(y)-.16] as const),[EXIT_BACK,EXIT_KNEE],[EXIT_BACK_Y,EXIT_KNEE]]),low)
    const glass=new THREE.Mesh(glazing(steps),ctx.mats.glass);glass.name='nanjing-side-glass';house.add(glass)
    for(let i=0;i<5;i++){
      if(i===2&&low) continue
      const a=EXIT_BACK_Y+(1.40-EXIT_BACK_Y)*i/5
      const h=(low?lowHeight(a):nanjingRoofHeight(a))-.16-EXIT_KNEE
      // Roof and plinth cover these ends; retain a full-circumference prism at Low.
      const post=new THREE.Mesh(tierRodGeometry(.06,.06,h,'z'),dark)
      post.position.set(x,a,EXIT_KNEE+h/2);post.name='nanjing-glass-mullion';house.add(post)
    }
  }
  const crest = new THREE.Group()
  crest.position.set(cx-width/2+.2,1.15,nanjingRoofHeight(1.15))
  crest.scale.setScalar(.48)
  buildNanjingRoofSign(crest,ctx,0,0,0)
  house.add(crest)
  dressKneeWall(house, ctx, cx, EXIT_BACK_Y, width-.30, .27, true)
  const rearHeight=nanjingRoofHeight(EXIT_BACK_Y)-.16-EXIT_KNEE
  const rear=new THREE.Mesh(tierPanelGeometry(width-.30,.025,rearHeight,'y',undefined,1),ctx.mats.glass)
  rear.position.set(cx,EXIT_BACK_Y,EXIT_KNEE+rearHeight/2);rear.name='nanjing-rear-glass';house.add(rear)
  const base=new THREE.Mesh(tierPanelGeometry(width-.30,.27,EXIT_KNEE,'y'),stone)
  base.position.set(cx,EXIT_BACK_Y,EXIT_KNEE/2);base.name='nanjing-rear-plinth';house.add(base)
  if(!low) {
    for(const y of [1.5,-.5,-2.3]){
      slab(house,ctx.mats.glow,cx,y,nanjingRoofHeight(y)-.17,.40,.10,.015)
    }
  }
}
