import { psdFullHeight } from '../sim/constants.ts'
import { snapPsdEnd, snapPsdEndCover } from '../sim/psdEnds.ts'
import { fitDeck } from '../sim/blockAxis.ts'
import { bands, tracksOnly, type Prefab } from '../sim/quickBuild.ts'
import { angledCells, edgeCells, railAnchor, railPoint, rotateLocal, type TrackModule } from '../sim/track.ts'
import { packKey, type Cell, type Module } from '../sim/types.ts'
import { makeBridge, makeTunnel } from './rail.ts'

type NextId = ()=>string
const posters = ['landscape-31-jpg','landscape-1-webp','landscape-3-jfif','landscape-32-jpg','landscape-6-webp']
const rowOf = (b:{y:number;width:number})=>Math.ceil(b.y-b.width/2)

/** The deck, portals and shell share one local frame even on a diagonal.
 * Build independent normal wall courses so Hide Walls and material tools work. */
export function platformShell(cells:Cell[],p:Prefab,anchor?:TrackModule) {
  const taken=new Set(cells.map(c=>packKey(c.x,c.y,c.z)))
  const rot=p.angle/90
  const [ox,oy]=anchor?railPoint(anchor):[0,0]
  return (s:number,t:number,z:number,w:number,d:number,h:number,kind:'wall'|'roof'|'base',owner?:string,portal?:string)=>{
    if(w<=0 || d<=0 || h<=0) return
    const [x,y]=rotateLocal(rot,s,t)
    const strip:Cell[]=[]
    angledCells({x:x+ox,y:y+oy,rot},w,d,(x,y)=>strip.push({x,y,z,fill:'solid'}))
    // Mesh metre-thick end walls along their long side. A one-cell-wide
    // diagonal can skip whole rows if sliced across its thickness instead.
    const endWall=w===1 && d>1
    if (p.angle%90) fitDeck(strip,p.angle,endWall?d:w,endWall?w:d,(x,y)=>{
      const [i,j]=rotateLocal(-rot,x-ox-.5,y-oy-.5)
      return endWall ? [j-t+.5,s-i+.5] : [i-s+.5,j-t+.5]
    },(i,j)=>{
      const [x,y]=endWall ? rotateLocal(rot,s+.5-j,t+i-.5) : rotateLocal(rot,s+i-.5,t+j-.5)
      return [x+ox+.5,y+oy+.5]
    })
    const tags=kind==='roof'?['suspended-ceiling']:kind==='wall'?['wall']:[]
    if(owner) tags.push('tunnel-shell','tunnel-shell:'+owner)
    if(portal) tags.push('quick-portal:'+portal)
    const wall=owner?'wall.plaster':'wall.enamel#e1e4e5'
    const finish:Cell['finish']=kind==='wall'?{n:wall,s:wall,e:wall,w:wall}
      :kind==='roof'?{bottom:owner?'ceil.metal':'ceil.baffle'}:{top:'floor.concrete'}
    for(let k=0;k<h;k++) for(const tile of strip) {
      const key=packKey(tile.x,tile.y,z+k)
      if(taken.has(key)) continue
      taken.add(key)
      cells.push({...tile,z:z+k,tags,finish})
    }
  }
}

type Shell = ReturnType<typeof platformShell>
export function enclosePlatform(p:Prefab,top:number,depth:number,shell:Shell,modules:Module[],next:NextId) {
  const origin=-Math.floor(p.length/2)
  const section=bands(p,depth)
  const rot=p.angle/90
  const at=(s:number,t:number,z:number,quarter=0)=>{
    const [x,y]=rotateLocal(rot,s,t)
    return {id:next(),...railAnchor(x,y),z,rot:(Math.floor(rot)+quarter)%4,axis:p.angle%90}
  }
  for(const dz of new Set(section.map(b=>b.z))) {
    const rows=section.filter(b=>b.z===dz)
    const lo=rowOf(rows[0]), hi=rowOf(rows[rows.length-1])+rows[rows.length-1].width
    const z=top+dz
    // Side and end walls reach the recessed bed, one course below the deck.
    for(const t of [lo-1,hi]) shell(origin-1,t,z-1,p.length+2,1,p.height+1,'wall')
    for(const dir of [-1,1]) {
      const s=dir<0?origin-1:origin+p.length
      const open=p.tracks && (dir<0?p.start:p.end)!=='none'
      const beds=modules.filter(m=>m.type==='track' && !m.cfg.tunnel && !m.cfg.bridge && m.z===z)
      let lane=0
      for(const row of rows) {
        if(open && row.rail) continue
        shell(s,rowOf(row),z-1,1,row.width,p.height+1,'wall',undefined,row.rail?beds[lane++]?.id:undefined)
      }
    }
    // The upper deck and its recessed track beds form the lower storey's lid.
    if (!dz) shell(origin-1,lo-1,z+p.height,p.length+2,hi-lo+2,1,'roof')
    if (!p.furnished) continue
    // Demo placement rhythm: repeating lightboxes on both outer walls,
    // luminaires in two rows, clocks and paired information screens overhead.
    for(const side of [-1,1]) {
      const t=side<0?lo:hi-1
      for(let i=5,n=0;i<p.length-4;i+=7,n++) {
        modules.push({...at(origin+i,t,z,side<0?0:2),type:'billboard',w:2,
          cfg:{variant:'large',poster:posters[(n+(side>0?2:0))%posters.length]}})
      }
    }
    for(const b of rows) {
      if(b.rail) continue
      const y=rowOf(b), mid=y+Math.floor(b.width/2), high=z+p.height-1
      const ceiling=(s:number,t:number,q:number)=>({...at(s,t,high,q),ceilingAnchored:true})
      for(let i=4,n=0;i<p.length-3;i+=9,n++) {
        for(const t of [y+1,y+b.width-2]) modules.push({...ceiling(origin+i,t,1),type:'light',cfg:{variant:'rectangular',position:0}})
        if (n%3===0) modules.push({...ceiling(origin+i+1,mid,1),type:'clock',cfg:{}})
        if (n%3===1) for(const q of [1,3]) modules.push({...ceiling(origin+i+1,y+1,q),type:'tv',cfg:{poster:posters[n%posters.length]}})
        if (n%3===2) modules.push({...ceiling(origin+i,mid,3),type:'cctv',cfg:{variant:'dome'}})
      }
      for(const i of [6,p.length-7]) {
        modules.push({...at(origin+i,mid-1,z),type:'extinguisher',cfg:{}})
        modules.push({...at(origin+i,mid+1,z),type:'bin',cfg:{}})
      }
    }
  }
  addScreenEnds(modules,next,p.height)
}

/** Use native fixed returns and full-height, support-linked cover courses. */
function addScreenEnds(modules:Module[],next:NextId,height:number) {
  for(const edge of modules.filter(m=>m.type==='platform-edge')) {
    const psd=edge.cfg.psd
    if(!psd || psd==='none') continue
    const side=edge.cfg.side==='left'?1:-1
    const deck=edgeCells(edge)
    const place=(i:number,j:number)=>{
      const [u,v]=railPoint(edge,i,j)
      if (j) return railAnchor(u,v)
      // Use the screen's walkable tile as the parent address, while keeping
      // its exact glass centreline even when the nearest tile is in the bed.
      const [x,y]=deck[i]
      return {x,y,...(x===u && y===v ? {} : {railOffset:[u-x,v-y] as [number,number]})}
    }
    const cover=(support:Module,i:number,j:number,rot:number)=>{
      if(psd!=='full') return
      let parent=support
      for(let dz=1+psdFullHeight();dz<height;dz++) {
        const lid:Module={id:next(),type:'psd-end',...place(i,j),z:edge.z+dz,rot,
          cfg:{psd,variant:'cover',support:parent.id,side:edge.cfg.side}}
        // The continuous header follows the edge. At corners use the manual
        // tool's housing trim on both axes, then repeat that outline upwards.
        parent=parent.type==='psd-end' ? snapPsdEndCover(lid,[edge],[],parent.id,parent) ?? lid : lid
        modules.push(parent)
      }
    }
    for(let i=0;i<edge.w;i++) cover(edge,i,0,edge.rot??0)
    for(const end of [-1,1]) {
      const i=end===1?edge.w-1:0
      const rot=((edge.rot??0)+end+4)%4
      const run:Module[]=[edge]
      for(let j=0;j<2;j++) {
        const panel=snapPsdEnd({id:next(),type:'psd-end',...place(i,j*side),z:edge.z,rot,cfg:{psd}},run)
        modules.push(panel)
        run.push(panel)
        cover(panel,i,j*side,rot)
      }
    }
  }
}

export function extendPair(pair:TrackModule[],end:1|-1,p:Prefab,modules:Module[],next:NextId,shell:Shell,
  s:number,row:number,spread:number,lower=false,portal=!tracksOnly(p),aboveLowerDeck=false) {
  const style=end===-1 && !tracksOnly(p)?p.start:p.end
  if(style==='none') return
  const z=pair[0].z
  const junction=style!=='parallel'
  const d=pair[0].d??3
  const split=p.layout==='split'
  const chamber=z<0 && (junction || spread<5 || split || (portal && tracksOnly(p)))
  const make=(src:TrackModule,length:number)=>z>0
    ? makeBridge(src,end,length,next(),junction?'none':'railing')
    : makeTunnel(src,end,length,next(),undefined,z<0&&!chamber?'round':chamber?'blocks':'none')
  const first=modules.length
  for(const lane of [0,1]) {
    const across=lane===0?spread:-spread
    const main=!junction || style==='cross' || (style==='mergeTop'?lane===1:lane===0)
    if(main) {
      const straight=make(pair[lane],p.run)
      if(junction) straight.junctionSide=across>0?1:-1
      modules.push(straight)
    }
    if(!main || style==='cross') {
      const curve=make(pair[lane],Math.round(p.run*.86))
      curve.diversion={end,across,...(portal?{lead:1}:{})}
      modules.push(curve)
    }
  }
  // Crossovers share a single clear bore. Two individual linings would cut
  // through the diagonal routes at each turnout.
  if(chamber) {
    const owner=modules[first].id
    // Split islands have adjacent inner beds and share the two outer walls.
    const left=!split || row+spread<0, right=!split || row+spread>=0
    const firstRow=row-Number(left), width=spread+d+Number(left)+Number(right)
    // The station owns the first metre of roof and wall at each portal.
    // Partition before rasterizing so the two meshes have an exact shared edge.
    const inset=portal?1:0
    const from=s+(end===1?inset:0), length=p.run-inset
    if(left) shell(from,row-1,z-1,length,1,p.height+1,'wall',owner)
    if(right) shell(from,row+spread+d,z-1,length,1,p.height+1,'wall',owner)
    // At the lower level the upper recessed bed's foundation is the lid.
    // A second roof at z+height would bury the upper running rails.
    if(!lower) shell(from,firstRow,z+p.height,length,width,1,'roof',owner)
    else if(z+p.height>=0) shell(from,firstRow,z+p.height-2,length,width,1,'roof',owner)
    // The lower storey's end wall already supports the upper portal.
    shell(aboveLowerDeck?from:s,firstRow,z-2,aboveLowerDeck?length:p.run,width,1,'base',owner)
  }
}
