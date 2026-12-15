import * as THREE from 'three'
import { plate, canvasTexture, ownedMaterial, placeLocal, type ModuleContext } from '../PieceBuilder.ts'
import { drawMetroMark } from '../../cityBranding.ts'
import { bindArtwork, bindArtworkTexture } from '../../artwork.ts'
import { isLowDetail, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { t, tForLanguage } from '../../../sim/i18n.ts'
import type { Module, StationData } from '../../../sim/types.ts'

type Guide = Extract<Module,{type:'guidepost'}>
type Labels = (data: StationData, mod: Guide) => {station:string;exit:string}

export function drawShenzhenGuideLabels(g: CanvasRenderingContext2D, station: string, exit: string, english: string): void {
  g.fillStyle='#eee8d4';g.textAlign='center';g.textBaseline='middle';g.font='96px Arial,sans-serif'
  g.fillText(exit,64,80,116)
  const chars=Array.from(station), step=Math.min(74,320/Math.max(1,chars.length))
  g.font=`${step*.85}px "Microsoft YaHei",sans-serif`
  chars.forEach((ch,i)=>g.fillText(ch,85,230+i*step,58))
  g.save();g.translate(29,350);g.rotate(Math.PI/2);g.font='22px Arial,sans-serif'
  g.fillText(english.trim()||t('printed_metro_station'),0,0,205);g.restore()
}

/** Luohu's green lollipop and matching Metro panel, shared by virtual exits. */
export function buildShenzhenGuidepost(ctx: ModuleContext, mod: Guide, labelsFor: Labels): THREE.Group {
  const root=new THREE.Group()
  root.userData.guideCityStyle='shenzhen'
  const grey=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#44504b',roughness:.75}))
  const green=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#007943',roughness:.45,side:THREE.DoubleSide}))
  const body=new THREE.Mesh(tierPanelGeometry(.23,.23,3.49,'y'),grey)
  body.position.z=1.745;body.name='shenzhen-guide-grey-column';root.add(body)
  const brand=new THREE.Mesh(tierPanelGeometry(.55,.25,.78,'y'),green)
  brand.position.z=2.99;brand.name='shenzhen-guide-brand-panel';root.add(brand)
  const discGeo=isLowDetail()
    ? new THREE.CircleGeometry(.305,12).rotateX(Math.PI/2)
    : new THREE.CylinderGeometry(.305,.305,.14,tierSegments(40,16,12))
  const disc=new THREE.Mesh(discGeo,green)
  disc.position.z=3.69;disc.name='shenzhen-guide-green-disc';root.add(disc)
  const labels=labelsFor(ctx.data,mod);root.userData.guideLabels=labels
  bindArtwork(root,data=>{root.userData.guideLabels=labelsFor(data,mod)})
  if(typeof document!=='undefined') {
    const logo=ownedMaterial(ctx,new THREE.MeshBasicMaterial({transparent:true,alphaTest:.5,map:canvasTexture(256,256,g=>drawMetroMark(g,128,128,218,'#f4f7f2','shenzhen'))}))
    for(const side of [-1,1]) {
      const face=plate(root,logo,.50,.50,0,side*.071,3.69,side<0?0:Math.PI)
      face.name='shenzhen-guide-crown-emblem'
    }
    const drawBrand=(g:CanvasRenderingContext2D)=>{
      g.strokeStyle='#f4f7f2';g.lineWidth=11
      g.beginPath();g.moveTo(61,55);g.lineTo(185,55);g.lineTo(153,27)
      g.moveTo(185,55);g.lineTo(153,83);g.stroke()
      g.fillStyle='#f4f7f2';g.textAlign='center';g.textBaseline='middle'
      g.font='bold 70px "Microsoft YaHei",sans-serif';g.fillText(tForLanguage('zh-CN','metro'),128,153,228)
      g.font='bold 38px Arial,sans-serif';g.fillText(t('printed_metro').toUpperCase(),128,222,228)
    }
    const brandInk=ownedMaterial(ctx,new THREE.MeshBasicMaterial({transparent:true,map:canvasTexture(256,272,drawBrand)}))
    const drawNames=(g:CanvasRenderingContext2D,data:StationData)=>{
      const labels=labelsFor(data,mod)
      drawShenzhenGuideLabels(g,labels.station,labels.exit,data.nameEn||'')
    }
    const nameMap=canvasTexture(128,640,g=>drawNames(g,ctx.data))
    const nameInk=ownedMaterial(ctx,new THREE.MeshBasicMaterial({transparent:true,map:nameMap}))
    bindArtworkTexture(root,nameMap,drawNames)
    // Front and side faces have their own upright lettering, like the reference column.
    for(const side of [-1,1]) {
      plate(root,brandInk,.51,.74,0,side*.126,2.99,side<0?0:Math.PI).name='shenzhen-guide-metro-panel'
    }
    for(const [x,y,yaw] of [[0,-.116,0],[.116,0,Math.PI/2],[0,.116,Math.PI],[-.116,0,-Math.PI/2]]) {
      plate(root,nameInk,.21,1.32,x,y,1.88,yaw).name='shenzhen-guide-exit-station'
    }
  }
  return placeLocal(root,mod)
}
