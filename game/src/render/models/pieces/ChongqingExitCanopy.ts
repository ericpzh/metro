import { roofSeams, dressKneeWall } from './ExitPortal.ts'
import { EXIT_EAVE, EXIT_KNEE } from './ExitLanding.ts'
import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { slab, ownedMaterial, type ModuleContext } from '../PieceBuilder.ts'
import { isLowDetail, tierPanelGeometry, tierRodGeometry, tierSegments } from '../tierGeometry.ts'
import { EXIT_H, EXIT_BACK, EXIT_REACH, EXIT_BACK_Y } from '../../../sim/exits.ts'

export function chongqingRoofHeight(y:number):number {
  const t=THREE.MathUtils.clamp((EXIT_BACK-y)/(EXIT_BACK+EXIT_REACH),0,1)
  return EXIT_H-.68*t*t
}
function section(x:number,width:number,points:readonly (readonly [number,number])[],flatSheet=false):THREE.BufferGeometry {
  const s=new THREE.Shape();points.forEach(([y,z],i)=>i?s.lineTo(y,z):s.moveTo(y,z));s.closePath()
  const geo=flatSheet?new THREE.ShapeGeometry(s):new THREE.ExtrudeGeometry(s,{depth:width,bevelEnabled:false,steps:1})
  geo.applyMatrix4(new THREE.Matrix4().set(0,0,1,flatSheet?x:x-width/2, 1,0,0,0, 0,1,0,0, 0,0,0,1));return geo
}

type Point=readonly [number,number]
/** Clip glazing to the actual inclined rear face of the front portal column. */
function behindJamb(points:readonly Point[]):Point[]{
  const result:Point[]=[],distance=([y,z]:Point)=>1.36+.70*z/(EXIT_H-.04)-y
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],da=distance(a),db=distance(b)
    if(da>=0)result.push(a)
    if((da>=0)!==(db>=0)){const t=da/(da-db);result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])}
  }
  return result
}

/** Silver rolled canopy, inclined portal legs, stone bases and glazed side bays (P6–8). */
export function buildChongqingCanopy(house:THREE.Group,ctx:ModuleContext,cx:number,width:number):void {
  const silver=ownedMaterial(ctx,createCommonStainless('satinSheet',{color:'#bbc3c5'}))
  const dark=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#354044',roughness:.65}))
  const stone=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#a5aaa6',roughness:.95}))
  const profile=(steps:number)=>[...Array.from({length:steps+1},(_,i)=>EXIT_BACK_Y+(EXIT_BACK-EXIT_BACK_Y)*i/steps),EXIT_EAVE]
  const lowHeight=(y:number)=>{const mid=(EXIT_BACK_Y+EXIT_BACK)/2,left=y<mid?EXIT_BACK_Y:mid,right=y<mid?mid:EXIT_BACK;return THREE.MathUtils.lerp(chongqingRoofHeight(left),chongqingRoofHeight(right),(y-left)/(right-left))}
  const skin=(x:number,w:number,steps:number)=>{
    const ys=profile(steps)
    const top=ys.map(y=>[y,chongqingRoofHeight(y)] as const)
    return section(x,w,[...top,...[...ys].reverse().map(y=>[y,chongqingRoofHeight(y)-.16] as const)])
  }
  const steps=tierSegments(64,28,2)
  const low=isLowDetail()
  roofSeams(house, ctx, cx, width-.60, chongqingRoofHeight)
  const roof=new THREE.Mesh(skin(cx,width-.608,steps),silver);roof.name='chongqing-silver-roof';house.add(roof)
  for(const sign of [-1,1]){
    const x=cx+sign*(width/2-.15)
    const edge=new THREE.Mesh(skin(x,.30,steps),silver);edge.name='chongqing-rolled-side-edge';house.add(edge)
    const jamb=new THREE.Mesh(section(x,.30,[[1.36,0],[1.66,0],[2.40,EXIT_H-.04],[2.06,EXIT_H-.04]]),silver)
    jamb.name='chongqing-inclined-front-jamb';house.add(jamb)
    // Glass and stone stop behind the inclined column's rear face.
    const back=(z:number)=>1.36+.70*z/(EXIT_H-.04)
    const plinth=new THREE.Mesh(section(x,.27,[[EXIT_BACK_Y,0],[back(0),0],[back(EXIT_KNEE),EXIT_KNEE],[EXIT_BACK_Y,EXIT_KNEE]]),stone)
    plinth.name='chongqing-stone-plinth';house.add(plinth)
    dressKneeWall(house, ctx, x, (EXIT_BACK_Y+1.36)/2, 1.36-EXIT_BACK_Y, .27, false)
    const glazing=(n:number)=>section(x,.025,behindJamb([...profile(n).map(y=>[y,chongqingRoofHeight(y)-.16] as const),[EXIT_BACK,EXIT_KNEE],[EXIT_BACK_Y,EXIT_KNEE]]),low)
    const glass=new THREE.Mesh(glazing(steps),ctx.mats.glass);glass.name='chongqing-side-glass';house.add(glass)
    for(let i=0;i<5;i++){
      const a=EXIT_BACK_Y+(1.40-EXIT_BACK_Y)*i/5
      const h=(low?lowHeight(a):chongqingRoofHeight(a))-.16-EXIT_KNEE
      // Roof and plinth cover these ends; retain a full-circumference prism at Low.
      const post=new THREE.Mesh(tierRodGeometry(.06,.06,h,'z'),dark)
      post.position.set(x,a,EXIT_KNEE+h/2);post.name='chongqing-glass-mullion';house.add(post)
    }
  }
  dressKneeWall(house, ctx, cx, EXIT_BACK_Y, width-.30, .27, true)
  const rearHeight=chongqingRoofHeight(EXIT_BACK_Y)-.16-EXIT_KNEE
  const rear=new THREE.Mesh(tierPanelGeometry(width-.30,.025,rearHeight,'y',undefined,1),ctx.mats.glass)
  rear.position.set(cx,EXIT_BACK_Y,EXIT_KNEE+rearHeight/2);rear.name='chongqing-rear-glass';house.add(rear)
  const base=new THREE.Mesh(tierPanelGeometry(width-.30,.27,EXIT_KNEE,'y'),stone)
  base.position.set(cx,EXIT_BACK_Y,EXIT_KNEE/2);base.name='chongqing-rear-plinth';house.add(base)
  if(!low) {
    for(const y of [1.5,-.5,-2.3]){
      slab(house,ctx.mats.glow,cx,y,chongqingRoofHeight(y)-.17,.40,.10,.015)
    }
  }
}
