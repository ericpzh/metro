import { heading, minimumRun, tracksOnly, type Prefab } from '../sim/quickBuild.ts'
import { angledCells, bridgeStopperEnd, railLocal, railPoint, rotateLocal, trackCellAt, type TrackModule } from '../sim/track.ts'
import { packKey, type Cell } from '../sim/types.ts'
import type { StationState } from './model.ts'

export type TrackSocket = {
  id:string; pair:[TrackModule,TrackModule]; end:1|-1; x:number; y:number
  spread:number; height:number; caps:Set<Cell>; above:boolean; below:boolean; adjacent:number[]
}

const cache = new WeakMap<StationState,Map<string,TrackSocket[]>>()

/** Pair coextensive beds in lateral order, so split islands keep their own two lanes.
 * A socket belongs to one line and level. It disappears as soon as either lane is used. */
export function trackSockets(station:StationState,z:number,lineId:string):TrackSocket[] {
  const line=station.lines.find(l=>l.id===lineId) ?? station.lines[0]
  if(!line) return []
  let byLine=cache.get(station)
  if(!byLine) cache.set(station,byLine=new Map())
  const key=z+':'+line.id
  const held=byLine.get(key)
  if(held) return held
  const sockets:TrackSocket[]=[]
  byLine.set(key,sockets)
  const tracks=station.modules.filter((m):m is TrackModule=>m.type==='track' && m.z===z)
  const available=tracks.filter(m=>m.cfg.line===line.id && !m.diversion)
  if(available.length<2) return sockets
  const cells=new Map(station.cells.map(c=>[packKey(c.x,c.y,c.z),c]))
  const used=new Set<TrackModule>()
  for(const base of available) {
    if(used.has(base)) continue
    const d=base.d??1
    const group=available.flatMap(track=>{
      if(used.has(track) || track.w!==base.w || (track.rot??0)!==(base.rot??0) || (track.d??1)!==d ||
        !!track.cfg.tunnel!==!!base.cfg.tunnel || !!track.cfg.bridge!==!!base.cfg.bridge) return []
      const [along,across]=railLocal(base,...railPoint(track))
      if(Math.abs(along)>1e-6 || Math.abs(across-Math.round(across))>1e-6) return []
      used.add(track)
      return [{track,row:Math.round(across)}]
    }).sort((a,b)=>a.row-b.row)
    for(let i=0;i+1<group.length;i++) {
      const a=group[i].track,b=group[i+1].track
      const spread=group[i+1].row-group[i].row
      if(spread<d || spread-d>64) continue
      i++
      for(const end of [1,-1] as const) {
        const col=end>0?a.w:-1
        const [x,y]=railPoint(a,col-end*.5,(spread+d-1)/2)
        const caps=new Set<Cell>()
        let busy=false,height=5
        for(const src of [a,b]) {
          if(bridgeStopperEnd(src)===end) busy=true
          const [u,v]=railPoint(src,col)
          angledCells({x:u,y:v,rot:src.rot},1,d,(tx,ty)=>{
            if(tracks.some(other=>other!==src && trackCellAt(other,tx,ty,z))) busy=true
            // Only remove the generated end plug, never a user-built obstruction.
            // Older Quick Build saves predate the portal tag. Require their intact
            // enamel wall course and baffle ceiling at a generated platform bed.
            const at=(k:number)=>cells.get(packKey(tx,ty,k))
            const legacy=src.id.startsWith('quick-') && !src.cfg.tunnel && !src.cfg.bridge &&
              at(z-1)?.tags?.includes('wall') && Array.from({length:7},(_,i)=>at(z+5+i))
                .some(c=>c?.tags?.includes('suspended-ceiling') && c.finish?.bottom==='ceil.baffle')
            for(let k=z-1;k<z+11;k++) {
              const c=at(k)
              if(!c?.tags?.includes('wall')) break
              if(!c.tags.includes('quick-portal:'+src.id) && !(legacy && c.tags.length===1 &&
                Object.values(c.finish??{}).includes('wall.enamel#e1e4e5'))) break
              caps.add(c)
              height=Math.max(height,k+1-z)
            }
          })
        }
        if(busy) continue
        const stacked=station.modules.find(m=>m.type==='track' && m.z!==z && m.cfg.line===line.id &&
          m.w===a.w && m.rot===a.rot && m.x===a.x && m.y===a.y && Math.abs(m.z-z)<=11)
        const above=!!stacked && stacked.z>z
        const below=!!stacked && stacked.z<z
        // Each stacked chamber meets the recessed foundation of the one above.
        if(above) height=Math.max(3,stacked.z-z-2)
        const adjacent=group.flatMap(({row,track})=>{
          const t=row-group[i-1].row
          return track!==a && track!==b && (t===-d || t===spread+d) ? [Math.sign(t)] : []
        })
        sockets.push({id:JSON.stringify([a.id,b.id,end]),pair:[a,b],end,x,y,spread,height,caps,above,below,adjacent})
      }
    }
  }
  return sockets
}

export function snappedRun(socket:TrackSocket,spec:Prefab) {
  const {pair:[a],end,spread,height}=socket
  const d=a.d??1
  const p={...spec,width:spread-d,height,angle:heading((a.rot??0)*90)}
  const run=Math.max(p.run,minimumRun(p))
  const [x,y]=railPoint(a,(end>0?a.w-.5:-.5)+end*run/2,(spread+d-1)/2)
  return {x:Math.round(x),y:Math.round(y),spec:p}
}

/** A selected rail can be on a ghosted floor or another line. Prefer its
 * free end even if the player has panned away from the station. */
export function selectedSocket(station:StationState,id:string,x:number,y:number) {
  const m=station.modules.find(t=>t.id===id)
  if(m?.type!=='track') return
  const ends=trackSockets(station,m.z,m.cfg.line).filter(s=>s.pair.includes(m))
  return ends.sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0]
}

/** Catch the centre, either mouth, and the leading/trailing rail ends of
 * the moving preview. A wide island's two mouths can be 60 m apart. */
export function nearestSocket(station:StationState,z:number,line:string,spec:Prefab,x:number,y:number,opening=false) {
  if(!tracksOnly(spec)) return
  let best:TrackSocket|undefined
  let distance=Infinity
  for(const socket of trackSockets(station,z,line)) {
    const centre=snappedRun(socket,spec)
    const dx=x-socket.x,dy=y-socket.y
    const [a]=socket.pair
    const [along,across]=rotateLocal(-(a.rot??0),dx,dy)
    const half=socket.spread/2
    const portal=Math.hypot(along,Math.min(Math.abs(across),Math.abs(Math.abs(across)-half)))
    let score=Math.min(portal,Math.hypot(x-centre.x,y-centre.y))
    const run=Math.max(spec.run,minimumRun(spec))
    const offset=(spec.width+(a.d??1))/2
    for(const end of [-1,1]) {
      const [u,v]=rotateLocal(spec.angle/90,end*run/2,0)
      // Only consider an approaching end outside the station.
      if(along*socket.end<0) continue
      const [i,j]=rotateLocal(-(a.rot??0),dx+u,dy+v)
      score=Math.min(score,3+Math.hypot(i,j))
      for(const side of [-1,1]) {
        const [r,t]=rotateLocal(spec.angle/90-(a.rot??0),0,side*offset)
        score=Math.min(score,3+Math.hypot(i+r,Math.abs(j+t)-half))
      }
    }
    if(score>=(opening ? a.w/2+15 : 7) || score>=distance) continue
    best=socket
    distance=score
  }
  return best
}

/** Two stacked chambers share a slab. Two adjacent split-island chambers
 * share the open space between their inner beds over their common run. */
export function shareChamber(station:StationState,socket:TrackSocket,centre:{x:number;y:number},cells:Cell[]) {
  const {pair:[a],height,spread,above,below,adjacent}=socket
  const removed=new Set(socket.caps)
  if(!above && !below && !adjacent.length) return removed
  const existing=new Map<number,Cell>()
  const owners=new Set(station.modules.flatMap(m=>m.type==='track' && m.cfg.tunnel &&
    m.cfg.line===a.cfg.line && m.rot===a.rot ? ['tunnel-shell:'+m.id] : []))
  for(const c of station.cells) if(c.tags?.some(t=>owners.has(t))) existing.set(packKey(c.x,c.y,c.z),c)
  const base=new Set(cells.filter(c=>c.z===a.z-2).map(c=>packKey(c.x+centre.x,c.y+centre.y,c.z)))
  for(const c of existing.values()) {
    if(!adjacent.length || !c.tags?.includes('wall') || c.z<a.z-1 || c.z>=a.z+height ||
       !base.has(packKey(c.x,c.y,a.z-2))) continue
    const [,j]=railLocal(a,c.x,c.y)
    if((adjacent.includes(-1) && Math.abs(j)<.50000001) ||
       (adjacent.includes(1) && Math.abs(j-spread-(a.d??1)+1)<.50000001)) removed.add(c)
  }
  let n=0
  for(const c of cells) {
    const x=c.x+centre.x,y=c.y+centre.y
    const other=existing.get(packKey(x,y,c.z))
    if(other && !other.tags?.includes('wall') && !c.tags?.includes('wall')) {
      if((below && c.z===a.z-2) || (above && c.z===a.z+height) || adjacent.length) continue
    }
    if(adjacent.length && c.tags?.includes('wall')) {
      const [,j]=railLocal(a,x,y)
      if(adjacent.includes(j<0?-1:1) && existing.has(packKey(x,y,a.z-2))) continue
    }
    cells[n++]=c
  }
  cells.length=n
  return removed
}
