import type { GraphicsQuality } from '../../detailPolicy.ts'
import { exitFootprintCells } from '../../../sim/exits.ts'
import { moduleFootprint } from '../../../sim/placement.ts'
import { roadLayout, type Road } from '../../../sim/roads.ts'
import type { StationData } from '../../../sim/types.ts'

// Use only authored surface occupancy. Tunnels can extend hundreds of metres
// beyond an entrance, and the chunk window also includes unbuilt ground.
const MARGIN = 14
type Span = { lo: number; hi: number }
export type FrontageProp = {
  kind: 'ash' | 'oak' | 'camphor' | 'bench' | 'bush' | 'grass'
  x: number; y: number; z: number; scale: number; angle: number
  start: number; end: number; depth?: number
}
type Link = Span & { length: number; lanes: number }

export function stationFrontage(data: Pick<StationData, 'cells' | 'modules'>, quality: GraphicsQuality = 'high') {
  const rows = new Map<number,Span>(), cols = new Map<number,Span>()
  const roads: Road[] = []
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity
  function span(map: Map<number,Span>, key: number, lo: number, hi: number) {
    const old = map.get(key)
    if (!old) map.set(key,{lo,hi})
    else { old.lo = Math.min(lo,old.lo); old.hi = Math.max(hi,old.hi) }
  }
  function reserve(x: number, y: number, w=1, d=1) {
    const a = Math.floor(x), b = Math.ceil(x+w), c = Math.floor(y), e = Math.ceil(y+d)
    left = Math.min(left,a); right = Math.max(right,b)
    bottom = Math.min(bottom,c); top = Math.max(top,e)
    for (let j=c; j<e; j++) span(rows,j,a,b)
    for (let i=a; i<b; i++) span(cols,i,c,e)
  }
  for (const cell of data.cells) if (cell.z>=0) reserve(cell.x,cell.y)
  for (const m of data.modules) {
    const from = 'from' in m ? m.from : undefined
    const to = 'to' in m ? m.to : undefined
    if (Math.max(m.z,from?.z ?? m.z,to?.z ?? m.z)<0) continue
    if (m.type==='road') {
      reserve(m.x,m.y,m.w,m.d)
      if (m.z===0) roads.push(m)
    } else if (from && to) {
      reserve(Math.min(from.x,to.x)-1,Math.min(from.y,to.y)-1,Math.abs(to.x-from.x)+3,Math.abs(to.y-from.y)+3)
    } else {
      for (const [x,y] of m.type==='exit' ? exitFootprintCells(m) : moduleFootprint(m)) reserve(x,y)
    }
  }
  if (!Number.isFinite(left)) return null
  const parts: number[] = []
  const props: FrontageProp[] = []
  const links: {vertical:boolean; high:boolean; lo:number; hi:number; length:number}[] = []
  function side(vertical: boolean, high: boolean, edge: number, start: number, end: number) {
    const sign = high ? -1 : 1
    const spans = vertical ? cols : rows
    // Local U follows the curb, V runs from the generated road into the station.
    function rect(u:number,v:number,w:number,d:number,z:number,h:number,color:number,paint=0) {
      const base = edge + sign*(v+d/2)
      const x = vertical ? u+w/2 : base, y = vertical ? base : u+w/2
      const width = vertical ? w : d, depth = vertical ? d : w
      parts.push(Math.round(x*100),Math.round((y-depth/2)*100),z,Math.round(width*100),Math.round(depth*100),h,color,paint)
    }
    const open: Link[] = []
    for (const r of roads) {
      const {acrossX,width,length,lanes} = roadLayout(r)
      if (acrossX!==vertical) continue
      const lo = vertical ? r.x : r.y, hi = lo+width
      const cap = (vertical ? r.y : r.x)+(high ? length : 0)
      // Only a fully exposed end may continue. This rejects internal seams,
      // junctions and even a single player object or hole across the route.
      let clear = true
      for (let i=lo;i<hi;i++) if (spans.get(i)?.[high?'hi':'lo']!==cap) { clear=false; break }
      if (clear) open.push({lo,hi,length:Math.abs(edge-cap),lanes})
    }
    function garden(a:number,b:number) {
      if (b-a<.2) return
      rect(a,0,b-a,MARGIN,2,0,0x92938c,10)
      rect(a,0,b-a,.36,3,9,0xc4c4b9)
      const count = Math.max(1,Math.round((b-a)/19))
      const pitch = (b-a)/count
      for (let i=0;i<count;i++) {
        const u = a+i*pitch+1.65, w = pitch-3.3
        if (w<4) continue
        const variant = Math.abs(Math.floor(u*13+edge*17))%3
        const depth = variant===0 ? 4.5 : 7
        rect(u,3,w,depth,3,16,0xb5b6aa)
        rect(u+.2,3.2,w-.4,depth-.4,19,5,0x65804b,8)
        if (quality!=='low') {
          const x = u+w/2, y = edge+sign*(3+depth/2)
          props.push({kind:'grass',x:vertical?x:y,y:vertical?y:x,z:.24,scale:w-.4,depth:depth-.4,
            angle:vertical?0:Math.PI/2,start:0,end:0})
        }
        const shrubs = Math.max(1,Math.round((w-.8)/1.35)), spacing = (w-.8)/shrubs
        rect(u+.4,3.51,w-.8,.58,24,37,0x3d602b,9)
        for (let j=0;j<shrubs;j++) {
          const x = u+.4+(j+.5)*spacing, y = edge+sign*(3.8+.07*Math.sin(x))
          props.push({kind:'bush',x:vertical?x:y,y:vertical?y:x,z:.24,scale:.77+.08*Math.sin(x*5),
            angle:x*2.4,start:0,end:0})
        }
        for (let j=0;j<Math.floor(w/5);j++) {
          const x = u+2.6+j*5, y = 5.3+(variant===0 ? 0 : (i+j)%2*2)
          const h = 4.1+((i*3+j+variant)%5)*.54
          const species = (i+j+variant)%3
          const start = parts.length/8
          rect(x-.12,y-.12,.24,.24,24,Math.round(h*65),0x514638)
          if (quality==='low') {
            parts.push(Math.round((vertical?x:edge+sign*y)*100),Math.round((vertical?edge+sign*y:x)*100),
              Math.round(h*79),204,197,-202,0x54753e,4)
          } else for (let k=0;k<5;k+=quality==='balanced' ? 2 : 1) {
            const cx = x+Math.sin(k*2.4)*.88, cy = y+Math.cos(k*2.4)*.84
            const z = h*(.63+.08*k)
            parts.push(Math.round((vertical?cx:edge+sign*cy)*100),Math.round((vertical?edge+sign*cy:cx)*100),
              Math.round(z*100),136,131,-145,k%2 ? 0x456932 : 0x54753e,4)
          }
          props.push({
            kind: (['ash','oak','camphor'] as const)[species],
            x: vertical ? x : edge+sign*y, y: vertical ? edge+sign*y : x,
            z: .24, angle: (x+y)*2.4, scale: (h+.55)/[4.5,5.2,4.2][species],
            start, end: parts.length/8,
          })
        }
        if (w>8) {
          const x = u+2.5, y = edge+sign*(depth+3.6)
          const start = parts.length/8
          props.push({kind:'bench',x:vertical?x:y,y:vertical?y:x,z:.03,scale:1,
            angle: vertical ? 0 : Math.PI/2,start,end:start+2})
          rect(u+1.6,depth+3.4,1.8,.4,3,38,0x43474a)
          rect(u+1.55,depth+3.35,1.9,.5,41,9,0x9e7650)
        }
      }
    }
    let cursor = start
    for (const link of open.sort((a,b)=>a.lo-b.lo)) {
      const {lo,hi,length,lanes} = link
      if (lo<cursor) continue
      links.push({vertical,high,lo,hi,length})
      garden(cursor,lo)
      cursor = hi
      // Blend the worn station asphalt towards the lighter city road.
      for (let j=0;j<8;j++) {
        rect(lo,j*length/8,hi-lo,length/8,3,0,0x464c54-j*0x030304,6)
      }
      rect(lo,-1,hi-lo,1.04,8,0,0x464c54)
      for (let j=1;j<lanes;j++) for (let v=5;v<length;v+=6) {
        rect(lo+(hi-lo)*j/lanes-.07,v,.14,Math.min(3,length-v),5,0,0xe8e6d9)
      }
      for (let u=lo+.32;u<hi-.3;u+=.58) rect(u,1,.29,2.3,5,0,0xeceadf)
      rect(lo,4,hi-lo,.2,5,0,0xeceadf)
    }
    garden(cursor,end)
  }
  side(true,false,bottom-MARGIN,left-MARGIN,right+MARGIN)
  side(true,true,top+MARGIN,left-MARGIN,right+MARGIN)
  side(false,false,left-MARGIN,bottom,top)
  side(false,true,right+MARGIN,bottom,top)
  return {parts,props,links,bounds:{x0:left-MARGIN,x1:right+MARGIN-1,y0:bottom-MARGIN,y1:top+MARGIN-1}}
}
