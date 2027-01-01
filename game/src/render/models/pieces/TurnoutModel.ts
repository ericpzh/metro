import * as THREE from 'three'
import { turnoutAt, type TrackModule } from '../../../sim/track.ts'
import { RAIL_CENTRE_OFFSET as gauge, RAIL_HEAD_Z, TRACK_BED_DROP } from '../../../sim/constants.ts'
import { slab } from '../PieceBuilder.ts'
import { switchRails } from '../../../sim/railSwitch.ts'
import type { Module } from '../../../sim/types.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { buildTrackDetails } from './TrackDetails.ts'

/** Sweep the native rail profiles and their fasteners around the same centreline
 * the bed occupancy uses. Apply the tangent to rigid sleepers as a whole. */
export function buildTurnout(mod:TrackModule, mats:ModelMaterials, concrete:THREE.Material,
  scale:number, lift:number, bedTop:number, surfaces:THREE.Material[], modules:readonly Module[]=[]) {
  const group = new THREE.Group()
  const d = mod.d ?? 1, cy = (d-1)/2, steps = Math.ceil(mod.w*2)
  const branch=mod.diversion!
  const straight=switchRails(mod,modules)
  const sign=Math.sign(branch.across), span=Math.abs(branch.across)
  const toes=straight.map(rail=>rail.junctionSide===sign?0:branch.across)
  const gapAt=(shift:number)=>Math.min(...toes.map(y=>Math.abs(y-shift)))
  const pose = new THREE.Matrix4(), turn = new THREE.Matrix4()
  function warp(mesh:THREE.Mesh, hardware=false) {
    if (mesh instanceof THREE.InstancedMesh) {
      let count=0
      for (let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,pose)
        const x = pose.elements[12]
        const {shift,slope} = turnoutAt(mod,x)
        const gap=gapAt(shift)
        if(gap<(mesh.name==='concrete sleepers'?1.8:.32)) continue
        turn.makeRotationZ(Math.atan(slope))
        pose.elements[12] = 0
        pose.elements[13] = (pose.elements[13]-cy)*scale
        pose.elements[1]*=scale
        pose.elements[5]*=scale
        pose.premultiply(turn)
        pose.elements[12] += x
        pose.elements[13] += cy+shift
        mesh.setMatrixAt(count++,pose)
      }
      mesh.count=count
      mesh.instanceMatrix.needsUpdate = true
      return
    }
    const positions = mesh.geometry.getAttribute('position')
    for (let i=0;i<positions.count;i++) {
      const x = positions.getX(i), y = positions.getY(i)-cy
      const {shift,slope} = turnoutAt(mod,x)
      // Scale the profile and gauge only. Scaling the lateral displacement
      // would leave both rails hanging short of the stock rail at the frog.
      const factor=hardware?scale:1
      const gap=gapAt(shift)
      const taper=hardware ? Math.min(1,gap/.24) : 1
      const rail=Math.sign(y)*gauge
      const offset=(rail+(y-rail)*taper)/Math.hypot(1,slope)
      let v=shift+offset*factor
      if(hardware && gap<.24) {
        const hand=(Math.abs(shift)<span/2?sign:-sign)
        // A fine switch point seats against the inside of its stock rail.
        // On the diverging route draw the closed blade against the stock.
        if(Math.sign(y)===-hand) {
          const open=branch.crossed || toes.length===1 ? .033 : .12
          v+=hand*open*(1-taper)
        }
        positions.setZ(i,positions.getZ(i)-.004*(1-taper))
      }
      positions.setXY(i,x-offset*slope*factor,cy+v)
    }
    mesh.geometry.computeVertexNormals()
    mesh.geometry.computeBoundingSphere()
  }
  function bedSlab(width:number,lo:number,hi:number) {
    const geometry = new THREE.BoxGeometry(mod.w,width,hi-lo,steps)
    geometry.translate((mod.w-1)/2,cy,(lo+hi)/2)
    const count = geometry.getAttribute('position').count
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(new Float32Array(count*3).fill(1),3))
    const mesh = new THREE.Mesh(geometry,surfaces)
    mesh.name = 'turnout-bed'
    warp(mesh)
    group.add(mesh)
  }
  // Slight relief keeps the two concrete surfaces stable at a shared throat.
  bedSlab(d,-.998,bedTop-.002)
  bedSlab(d-.52,bedTop-.002,bedTop+.038)
  const hardware = new THREE.Group()
  buildTrackDetails(hardware,mats,concrete,mats.trackRailWeb,mod.w,d,mod.w*4)
  for (const child of hardware.children) if (child instanceof THREE.Mesh) warp(child,true)
  // Each turnout has a switch motor and stretcher at its toe, followed by
  // check and wing rails around the actual stock/closure rail crossing.
  for(const toe of toes) {
    const near=toe===0, hand=near?sign:-sign, dir=near?branch.end:-branch.end
    const row=cy+toe
    const xAt=(gap:number)=>{
      let lo=0,hi=mod.w
      for(let i=0;i<22;i++) {
        const mid=(lo+hi)/2
        const x=dir>0?mid-.5:mod.w-.5-mid
        if(Math.abs(turnoutAt(mod,x).shift-toe)<gap) lo=mid
        else hi=mid
      }
      return dir>0?hi-.5:mod.w-.5-hi
    }
    const machine=xAt(.11), frog=xAt(gauge*2*scale)
    const box=(name:string,mat:THREE.Material,x:number,y:number,z:number,w:number,d:number,h:number)=>{
      const m=slab(hardware,mat,x,cy+(y-cy)*scale,z-TRACK_BED_DROP,w,d*scale,h)
      m.name=name
      return m
    }
    const side=row+hand*1.27
    box('point machine',mats.darkSteel,machine,side,.574,.82,.32,.15)
    box('point machine lid',mats.steel,machine,side,.66,.74,.29,.03)
    box('switch indicator',mats.psu,machine+(branch.crossed ? .18 : -.18),side,.684,.2,.27,.02)
    for(const dx of [-.22,.22]) box('stretcher bar',mats.darkSteel,machine+dx,row+hand*.28,.536,.07,2.04,.055)
    const top=RAIL_HEAD_Z+TRACK_BED_DROP
    box('frog plate',mats.trackRailWeb,frog,row+hand*gauge,.535,1.64,.48,.04)
    const check=row-hand*(gauge-.13)
    box('check rail',mats.trackRailWeb,frog,check,top-.057,1.9,.056,.094)
    for(const end of [-1,1]) {
      box('check rail flare',mats.trackRailWeb,frog+end*1.13,check+hand*.044,top-.057,.38,.055,.094).rotation.z=end*hand*.24
      box('wing rail',mats.steel,frog+end*.55,row+hand*(gauge-.13),top-.055,.76,.05,.08)
    }
  }
  hardware.scale.z=scale
  hardware.position.z=lift
  group.add(hardware)
  group.position.set(mod.x+.5,mod.y+.5,mod.z)
  group.rotation.z = (mod.rot ?? 0)*Math.PI/2
  return group
}
