import { railLocal, railPoint, turnoutAt, type TrackModule } from './track.ts'
import type { Module } from './types.ts'

/** Find the stock rails under the two toes, including pre-switch saves.
 * Nearby crossings on another level, line or parallel pair are unrelated. */
export function switchRails(branch:TrackModule,modules:readonly Module[]) {
  const d=branch.diversion
  if(!d) return []
  const toe=railPoint(branch,d.end===1?-.5:branch.w-.5)
  return modules.filter((m):m is TrackModule=>{
    if(m.type!=='track' || !m.junctionSide || m.cfg.line!==branch.cfg.line ||
       m.z!==branch.z || m.rot!==branch.rot || m.w<branch.w) return false
    const [i,j]=railLocal(m,...toe)
    if(Math.abs(i-(d.end===1?-.5:m.w-.5))>1e-5) return false
    return m.junctionSide===Math.sign(d.across) ? Math.abs(j)<1e-5 : Math.abs(j+d.across)<1e-5
  })
}

export function crossoverBranches(track:TrackModule,modules:readonly Module[]) {
  const rail=track.diversion ? switchRails(track,modules)[0] : track
  if(!rail?.junctionSide) return []
  const branches=modules.filter((m):m is TrackModule=>m.type==='track' && !!m.diversion && switchRails(m,[rail]).length===1)
  return branches.length===2 && branches[0].diversion!.across===-branches[1].diversion!.across &&
    branches.every(b=>switchRails(b,modules).length===2) ? branches : []
}

export function setCrossover(modules:Module[],track:TrackModule,crossed:boolean) {
  const branches=crossoverBranches(track,modules)
  if(!branches.length) return modules
  return modules.map(m=>m.type==='track' && m.diversion && branches.includes(m)
    ? {...m,diversion:{...m.diversion,crossed}} : m)
}

type Bend={start:number; w:number; diversion:NonNullable<TrackModule['diversion']>; lengths:number[]}
export type RailPath={bends:Bend[]; back:number; fwd:number}

/** Trace from a berth through any thrown scissors and fixed merges. Each bend
 * carries a distance table so a car travels in metres along the rail. */
export function railPath(track:TrackModule,modules:readonly Module[]):RailPath|undefined {
  const rails=modules.filter((m):m is TrackModule=>m.type==='track' && m.cfg.line===track.cfg.line && m.z===track.z && m.rot===track.rot)
  if(!rails.some(m=>m.diversion)) return
  const bends:Bend[]=[]
  function trace(end:1|-1) {
    let dist=track.w/2
    let [x,y]=railPoint(track,end===1?track.w-.5:-.5)
    for(let n=0;n<rails.length;n++) {
      const options=rails.filter(m=>{
        if(m===track || m.diversion && m.diversion.end!==end) return false
        const [i,j]=railLocal(m,x,y)
        return Math.abs(i-(end===1?-.5:m.w-.5))<1e-5 && Math.abs(j)<1e-5
      })
      const straight=options.find(m=>!m.diversion)
      const branch=options.find(m=>m.diversion && (!straight || m.diversion.crossed))
      const destination=branch && switchRails(branch,rails).find(m=>m.junctionSide===-Math.sign(branch.diversion!.across))
      const next=destination ?? straight
      if(!next) break
      if(branch?.diversion && destination) {
        const lengths=[0]
        let last=0
        for(let i=1;i<=branch.w*4;i++) {
          const x=end===1?i/4-.5:branch.w-.5-i/4
          const {shift}=turnoutAt(branch,x)
          lengths.push(lengths[i-1]+Math.hypot(.25,shift-last))
          last=shift
        }
        bends.push({start:dist,w:branch.w,diversion:branch.diversion,lengths})
        dist+=lengths[lengths.length-1]-branch.w
      }
      dist+=next.w
      ;[x,y]=railPoint(next,end===1?next.w-.5:-.5)
    }
    return dist
  }
  const back=trace(-1), fwd=trace(1)
  return bends.length?{bends,back,fwd}:undefined
}

export function railPose(path:RailPath,distance:number) {
  const end=distance<0?-1:1
  let x=distance,y=0,slope=0
  for(const b of path.bends) {
    const s=Math.abs(distance)-b.start
    if(b.diversion.end!==end || s<=0) continue
    const l=b.lengths
    if(s>=l[l.length-1]) {
      x-=end*(l[l.length-1]-b.w)
      y+=b.diversion.across
      continue
    }
    let lo=0,hi=l.length-1
    while(hi-lo>1) {
      const mid=(lo+hi)>>1
      if(l[mid]<s) lo=mid
      else hi=mid
    }
    const t=(lo+(s-l[lo])/(l[hi]-l[lo]))/4
    const pose=turnoutAt(b,end===1?t-.5:b.w-.5-t)
    x+=end*(t-s)
    y+=pose.shift
    slope=pose.slope
  }
  return {x,y,yaw:Math.atan(slope)}
}

/** A rigid car sits on the chord between its two bogies. */
export function carPose(path:RailPath,dist:number,span:number) {
  const a=railPose(path,dist-span*.34),b=railPose(path,dist+span*.34)
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,yaw:Math.atan2(b.y-a.y,b.x-a.x)}
}
