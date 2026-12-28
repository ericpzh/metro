import { roofSeams, dressKneeWall } from './ExitPortal.ts'
import { EXIT_EAVE, EXIT_KNEE } from './ExitLanding.ts'
import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { slab, plate, ownedMaterial, type ModuleContext } from '../PieceBuilder.ts'
import { currentModelDetail, isHighDetail, isLowDetail, tierBeamGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { EXIT_H, EXIT_REACH, EXIT_BACK_Y } from '../../../sim/exits.ts'

function inSidePlane(geometry:THREE.BufferGeometry,x:number,depth:number):THREE.BufferGeometry {
  return geometry.applyMatrix4(new THREE.Matrix4().set(0,0,1,x-depth/2,1,0,0,0,0,1,0,0,0,0,0,1))
}
/** Metal cut-out and inset glass share a diamond boundary, without coincident caps. */
export function beijingDiamondPanel(group:THREE.Group,metal:THREE.Material,glass:THREE.Material,x:number,lo:number,hi:number):void {
  const bottom=EXIT_KNEE,top=EXIT_H-.03,mid=(lo+hi)/2,cz=(bottom+top)/2
  const panel=new THREE.Shape();panel.moveTo(lo,bottom);panel.lineTo(hi,bottom);panel.lineTo(hi,top);panel.lineTo(lo,top);panel.closePath()
  const hole=new THREE.Path();hole.moveTo(mid,bottom+.18);hole.lineTo(lo+.10,cz);hole.lineTo(mid,top-.18);hole.lineTo(hi-.10,cz);hole.closePath();panel.holes.push(hole)
  const shellGeo=isLowDetail()
    ? inSidePlane(new THREE.ShapeGeometry(panel),x,0)
    : inSidePlane(new THREE.ExtrudeGeometry(panel,isHighDetail()
      ? {depth:.055,bevelEnabled:true,bevelSegments:1,steps:1,bevelThickness:.008,bevelSize:.012}
      : {depth:.055,bevelEnabled:false,steps:1}),x,.055)
  const shell=new THREE.Mesh(shellGeo,metal)
  shell.name='beijing-diamond-metal-panel';group.add(shell)
  const diamond=new THREE.Shape()
  diamond.moveTo(mid,bottom+.18);diamond.lineTo(hi-.10,cz);diamond.lineTo(mid,top-.18);diamond.lineTo(lo+.10,cz);diamond.closePath()
  const paneGeo=isHighDetail()
    ? inSidePlane(new THREE.ExtrudeGeometry(diamond,{depth:.018,bevelEnabled:false}),x,.018)
    : inSidePlane(new THREE.ShapeGeometry(diamond),x,0)
  const pane=new THREE.Mesh(paneGeo,glass)
  pane.name='beijing-diamond-glass';group.add(pane)
}

/** The rooftop faces share the station data and each lays out to its own dimensions. */
export function buildBeijingCanopy(g:THREE.Group,ctx:ModuleContext,cx:number,width:number,header:(width:number,height:number)=>THREE.MeshBasicMaterial):void {
  const metal=ownedMaterial(ctx,createCommonStainless('cabinDoubleSided',{color:'#929a9e'}))
  const detail=currentModelDetail()
  const half=width/2,y0=-EXIT_REACH,y1=EXIT_EAVE,side=half-.13
  const panelSlab=(mat:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,axis:'x'|'y'|'z'='y',sign?:-1|1)=>{
    const m=new THREE.Mesh(tierPanelGeometry(sx,sy,sz,axis,detail,sign),mat);m.position.set(x,y,z);g.add(m);return m
  }
  roofSeams(g, ctx, cx, width, () => EXIT_H+.26, y1, y0)
  const roofGeo=isLowDetail()?(()=>{
    const geo=new THREE.BoxGeometry(width,y1-y0,.28)
    // Underside (-z, indices 30..35) is covered by the white soffit below.
    geo.setIndex(Array.from(geo.index!.array.slice(0,30)))
    geo.clearGroups()
    return geo
  })():new RoundedBoxGeometry(width,y1-y0,.28,tierSegments(3,2,0),.035)
  const roof=new THREE.Mesh(roofGeo,metal)
  roof.position.set(cx,(y0+y1)/2,EXIT_H+.12);roof.name='beijing-stainless-canopy';g.add(roof)
  panelSlab(ctx.mats.white,cx,(y0+y1)/2,EXIT_H-.035,width-.14,y1-y0-.12,.025,'z',-1)
  const lo=EXIT_BACK_Y+.08,hi=1.73,span=(hi-lo)/4
  for(const sign of [-1,1]) {
    const x=cx+sign*side
    dressKneeWall(g, ctx, x, (lo+hi)/2, hi-lo, .24, false)
    slab(g,metal,x,(lo+hi)/2,EXIT_KNEE/2,.24,hi-lo,EXIT_KNEE).name='beijing-side-plinth'
    for(let i=0;i<4;i++)beijingDiamondPanel(g,metal,ctx.mats.glass,x,lo+i*span+.006,lo+(i+1)*span-.006)
    for(const y of [EXIT_BACK_Y,1.85]){
      const post=new THREE.Mesh(y>0?tierBeamGeometry(.22,.20,EXIT_H,'z',detail):tierPanelGeometry(.22,.20,EXIT_H,'y',detail),metal)
      post.position.set(x,y,EXIT_H/2)
      post.name=y>0?'beijing-front-column':'beijing-rear-column'
      g.add(post)
    }
  }
  slab(g,metal,cx,EXIT_BACK_Y,EXIT_KNEE/2,width-.38,.24,EXIT_KNEE).name='beijing-rear-plinth'
  const rear=new THREE.Group();rear.rotation.z=Math.PI/2;rear.position.set(cx,EXIT_BACK_Y,0);g.add(rear)
  beijingDiamondPanel(rear,metal,ctx.mats.glass,0,-half+.20,half-.20)
  // Signs are decorative above the roof; they do not enlarge the walk/collision footprint.
  const signZ=EXIT_H+.48,frontY=1.68
  if(!isLowDetail())for(const x of [cx-width*.28,cx+width*.28])panelSlab(metal,x,frontY,EXIT_H+.275,.065,.09,.25,'y',1)
  const top=panelSlab(ctx.mats.darkSteel,cx,frontY,signZ,width-.3,.10,.39,'y')
  top.name='beijing-rooftop-front-board'
  plate(g,header(width-.38,.35),width-.38,.35,cx,frontY+.056,signZ,Math.PI).name='beijing-rooftop-front-sign'
  const sx=cx-half+.12,sy=.27
  if(!isLowDetail())for(const y of [sy-.95,sy+.95])panelSlab(metal,sx,y,EXIT_H+.275,.09,.065,.25,'x',1)
  const sideBoard=panelSlab(ctx.mats.darkSteel,sx,sy,signZ,.10,2.70,.39,'x')
  sideBoard.name='beijing-rooftop-side-board'
  plate(g,header(2.62,.35),2.62,.35,sx-.056,sy,signZ,-Math.PI/2).name='beijing-rooftop-side-sign'
  if(!isLowDetail()) {
    for(const x of [cx-width*.24,cx+width*.24])for(const y of [1.6,-1,-3.8]){
      const lamp=slab(g,ctx.mats.glow,x,y,EXIT_H-.06,.22,.50,.025)
      lamp.name='beijing-soffit-light'
    }
  }
}
