import * as THREE from 'three'
import { plate, ownedMaterial, canvasTexture, placeLocal, type ModuleContext } from '../PieceBuilder.ts'
import { drawMetroMark } from '../../cityBranding.ts'
import { tierBeamGeometry, tierBoxGeometry } from '../tierGeometry.ts'
import { bindArtwork, bindArtworkTexture } from '../../artwork.ts'
import { t, tForLanguage } from '../../../sim/i18n.ts'
import type { Module, StationData } from '../../../sim/types.ts'
type Guide=Extract<Module,{type:'guidepost'}>
type Labels=(data:StationData,mod:Guide)=>{station:string;exit:string}

export function drawBeijingGuideLabels(c:CanvasRenderingContext2D,station:string,exit:string,english:string,lines:readonly {id:string;colour:string}[]):void {
  c.fillStyle='#eeeede';c.textAlign='center';c.textBaseline='middle'
  const title=(station.startsWith(tForLanguage('zh-CN','metro'))?'':tForLanguage('zh-CN','metro'))+station+(station.endsWith('站')?'':'站')
  const chars=Array.from(title),step=Math.min(46,305/Math.max(1,chars.length))
  c.font=`${step*.85}px "Microsoft YaHei",sans-serif`;chars.forEach((ch,i)=>c.fillText(ch,90,26+i*step,65))
  c.save();c.translate(29,170);c.rotate(Math.PI/2);c.font='22px Arial,sans-serif';c.fillText(english.trim()||t('printed_metro_station'),0,0,285);c.restore()
  c.font='58px Arial,sans-serif';c.fillText(exit,64,365,112)
  lines.slice(0,2).forEach((line,i)=>{const y=422+i*65;c.fillStyle=line.colour;c.fillRect(4,y,120,59);c.fillStyle='#ffffff';c.font='43px Arial,sans-serif';c.fillText(line.id,34,y+29,54);c.font='15px "Microsoft YaHei",sans-serif';c.fillText(t('printed_line_suffix'),91,y+18,55);c.font='11px Arial,sans-serif';c.fillText(t('printed_line_value',line.id),88,y+40,55)})
  // Small route/information panel below the line badges, printed on the same retained face.
  c.fillStyle='#e3e7e5';c.fillRect(12,560,104,65);c.fillStyle='#143a5c';c.fillRect(12,560,104,10)
  c.strokeStyle='#619882';c.lineWidth=3;c.beginPath();c.moveTo(25,610);c.lineTo(45,590);c.lineTo(75,598);c.lineTo(102,580);c.stroke()
  c.fillStyle='#ffffff';for(const [x,y] of [[25,610],[45,590],[75,598],[102,580]]){c.beginPath();c.arc(x,y,3,0,Math.PI*2);c.fill()}
}

/** Zhuxinzhuang's straight blue pylon with a rectangular DC crown. */
export function buildBeijingGuidepost(ctx:ModuleContext,mod:Guide,labelsFor:Labels):THREE.Group {
  const g=new THREE.Group();g.userData.guideCityStyle='beijing'
  const blue=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#143a5c',roughness:.55,metalness:.2}))
  const base=ownedMaterial(ctx,new THREE.MeshStandardMaterial({color:'#172b3b',roughness:.8}))
  const body=new THREE.Mesh(tierBeamGeometry(.40,.40,3.38,'z'),blue);body.position.z=1.69;body.name='beijing-guide-blue-column';g.add(body)
  const foot=new THREE.Mesh(tierBeamGeometry(.41,.41,.60,'z'),base);foot.position.z=.30;foot.name='beijing-guide-base';g.add(foot)
  const crown=new THREE.Mesh(tierBeamGeometry(.40,.40,.44,'z'),blue);crown.position.z=3.60;crown.name='beijing-guide-square-crown';g.add(crown)
  const seam=new THREE.Mesh(tierBoxGeometry(.41,.41,.022),base);seam.position.z=3.37;seam.name='beijing-guide-crown-seam';g.add(seam)
  const labels=labelsFor(ctx.data,mod);g.userData.guideLabels=labels
  bindArtwork(g,data=>{g.userData.guideLabels=labelsFor(data,mod)})
  if(typeof document!=='undefined') {
    const emblem=ownedMaterial(ctx,new THREE.MeshBasicMaterial({transparent:true,alphaTest:.5,map:canvasTexture(256,256,c=>drawMetroMark(c,128,128,224,'#f5f2df','beijing'))}))
    const paint=(c:CanvasRenderingContext2D,data:StationData)=>{
      const labels=labelsFor(data,mod)
      drawBeijingGuideLabels(c,labels.station,labels.exit,data.nameEn||'',data.lines)
    }
    const map=canvasTexture(128,640,c=>paint(c,ctx.data)),ink=ownedMaterial(ctx,new THREE.MeshBasicMaterial({map,transparent:true}))
    bindArtworkTexture(g,map,paint)
    for(const [x,y,yaw] of [[0,-.202,0],[.202,0,Math.PI/2],[0,.202,Math.PI],[-.202,0,-Math.PI/2]]) {
      plate(g,emblem,.34,.34,x,y,3.61,yaw).name='beijing-guide-station-emblem'
      plate(g,ink,.35,2.60,x,y,1.98,yaw).name='beijing-guide-live-labels'
    }
  }
  return placeLocal(g,mod)
}
