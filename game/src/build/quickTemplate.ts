import { bands, furnishings, minimumRun, tracksOnly, pose, roomCoordinates, roomFloor, type Prefab, type QuickDraft } from '../sim/quickBuild.ts'
import { axisDegrees, fitDeck } from '../sim/blockAxis.ts'
import { blockIndex } from '../sim/blockIndex.ts'
import { shareChamber, trackSockets, snappedRun, type TrackSocket } from './quickSnap.ts'
import { platformShell, enclosePlatform, extendPair } from './quickPlatform.ts'
import { syncBridgePillars } from './model/BridgePillars.ts'
import { rampOpeningsInWindow } from '../sim/openings.ts'
import { blockReason, boxesOverlap, equipmentReason, moduleEnvelope } from '../sim/placement.ts'
import { FLOOR_MIN_Z, FLOOR_MAX_Z } from '../sim/floors.ts'
import { angledCells, edgeCells, railAnchor, rotateLocal } from '../sim/track.ts'
import { tunnelCells } from '../sim/tunnel.ts'
import { joinBlockPlans } from '../sim/blockPlans.ts'
import { packKey, type Cell, type Module } from '../sim/types.ts'
import { derivePlatformEdges, makeTrack, trackPieceForLine } from './rail.ts'
import { createModule, type StationState } from './model.ts'

export const quickFinishes = { marble:'floor.marble#adacac', sand:'floor.sandstone', slate:'floor.slate' }

export function quickLine(station: StationState, id: string) {
  return station.lines.find(l => l.id === id) ?? station.lines[0]
}

/** Build once at the origin. A drag only moves the preview group and checks its footprint. */
function buildTemplate(station: StationState, spec: Prefab, top: number, lineId: string, snap?:TrackSocket) {
  const line = quickLine(station, lineId)
  const bed = line ? trackPieceForLine(line) : { w:0, d:3 }
  const platform = spec.kind === 'platform'
  const only = tracksOnly(spec)
  const run = Math.max(spec.run, minimumRun(spec))
  const p: Prefab = only ? { ...spec,layout:'island',length:run,run,start:'none',end:spec.end==='none'?'parallel':spec.end,tracks:true }
    : platform ? { ...spec, length:bed.w, bend:0, run } : spec
  const rot = p.angle / 90
  const origin = -Math.floor(p.length / 2)
  const cells: Cell[] = [], modules: Module[] = [], details: Module[] = []
  const lines = station.lines
  const data = { ...station, cells, modules, lines }
  const used = new Set(station.modules.map(m => m.id))
  let n = 0
  function nextId() {
    let id: string
    do { id = 'quick-' + ++n } while (used.has(id) || used.has('edge-'+id+'-left') || used.has('edge-'+id+'-right'))
    return id
  }
  const floor = (x: number, y: number, z: number, along: number) => {
    cells.push({ x, y, z, fill:'solid', finish:{ top:quickFinishes[p.finish], ...(platform && p.layout==='stacked' && z===top ? {bottom:'ceil.baffle'} : {}) },
      zone:platform ? 'platform' : p.kind === 'hall' && along < 0 ? 'unpaid' : 'paid' })
  }
  let count = 0
  const section = only || (platform && !line) ? [] : bands(p, bed.d)
  for (const [i, b] of section.entries()) {
    const row = Math.ceil(b.y - b.width / 2)
    const z = top + b.z
    if (b.rail) {
      if (!p.tracks) continue
      const [x, y] = rotateLocal(rot, origin, row)
      const up = count++ % 2 === 0
      const track = makeTrack({ id:nextId(), lineId:line.id, dir:up ? 'up' : 'down', power:line.power,
        rot, x, y, z, w:p.length, d:bed.d, storeyHeight:p.height,
        ...(section[i-1]?.edges.length && section[i+1]?.edges.length
          ? { boardSide:up ? 'left' : 'right', alightSide:up ? 'right' : 'left' } : {}) })
      modules.push({...track,...railAnchor(x,y)})
      continue
    }
    const first = cells.length
    if (platform) {
      const [x,y] = rotateLocal(rot,origin,row)
      angledCells({ x,y,rot },p.length,b.width,(u,v)=>floor(u,v,z,0))
      if (p.angle%90) fitDeck(cells.slice(first), p.angle,p.length,b.width,
        (u,v)=>{
          const [i,j] = rotateLocal(-rot,u-.5,v-.5)
          return [i-origin+.5,j-row+.5]
        },
        (i,j)=>{
          const [dx,dy] = rotateLocal(rot,origin+i-.5,row+j-.5)
          return [dx+.5,dy+.5]
        })
      if (p.furnished && p.tracks) for (let col=origin; col<origin+p.length; col++) {
        for (const side of b.edges) {
          const [x, y] = rotateLocal(rot, col, row+(side < 0 ? 1 : b.width-2))
          details.push({ id:nextId(), type:'tactile', ...railAnchor(x,y), z, rot, cfg:{variant:'guide', colour:'yellow'} })
        }
      }
    } else {
      roomFloor(p, (x, y, along) => floor(x, y, z, along))
      const local = roomCoordinates(p)
      if (p.bend || p.angle%90) fitDeck(cells.slice(first),p.angle,p.length,p.width,(x,y)=>{
          const [i,j] = local(x,y)
          return [i+p.length/2,j+p.width/2]
        },
        (i,j)=>{
          const at = pose(p,i-p.length/2,j-p.width/2)
          return [at.x,at.y]
        },!!p.bend)
    }
    const types = { seat:'bench-steel-2', machine:'tvm', gate:'gate', column:'pillar', board:'linemap-stand' }
    for (const item of furnishings(p, b.width)) {
      const at = pose(p, item.x, item.y)
      const [u,v] = platform
        ? rotateLocal(rot, Math.floor(item.x), Math.floor(row+b.width/2+item.y))
        : [Math.floor(at.x), Math.floor(at.y)]
      const x = Math.round(u), y = Math.round(v)
      const degrees = Math.round(at.yaw*180/Math.PI)
      const facing = Math.floor(degrees/90) % 4
      const turn = item.type === 'gate' ? facing+3 : facing
      const m = createModule(types[item.type], x, y, z, nextId(), (turn+4)%4,
        undefined, 'up', 'lane', lines, undefined, { storeyHeight:p.height })
      if (m && (p.angle%90 || p.bend)) {
        m.axis = axisDegrees(degrees)
        m.railOffset = platform ? [u-x,v-y] : [at.x-x-.5,at.y-y-.5]
      }
      if (m?.type === 'pillar') m.cfg = {...m.cfg,size:'thick',height:p.height - 1}
      if (m) details.push(m)
    }
  }
  // Only the authored decks serve a train, even at the virtual street level.
  const decks = new Set(cells.map(c => [c.x,c.y,c.z].join()))
  for (const track of modules.slice()) {
    modules.push(...derivePlatformEdges(data, track).filter(e => decks.has(edgeCells(e)[0].join())))
  }
  // Work in the existing rail's exact frame. Quantize only the editor handle,
  // keeping the fractional rail offsets all the way through the portal.
  const centre=snap && snappedRun(snap,p)
  const pair=snap && centre && snap.pair.map(m=>({...m,x:m.x-centre.x,y:m.y-centre.y}))
  const shell = platformShell(cells,p,pair?.[0])
  if (snap && pair) {
    extendPair(pair,snap.end,p,modules,nextId,shell,snap.end===1?pair[0].w:-p.run,0,snap.spread,false,snap.caps.size>0,snap.below)
  } else if (only && line) {
    // Virtual leads establish the two centre lines without committing extra track.
    const row = -Math.floor((p.width+2*bed.d)/2)
    const spread = p.width+bed.d
    const pair = [row,row+spread].map((t,i)=>{
      const [x,y]=rotateLocal(rot,origin-1,t)
      return makeTrack({id:'lead'+i,lineId:line.id,dir:i?'down':'up',power:line.power,
        rot,x,y,z:top,w:1,d:bed.d,storeyHeight:p.height})
    })
    extendPair(pair,1,p,modules,nextId,shell,origin,row,spread)
  } else if (p.tracks) {
    const tracks = modules.filter(m=>m.type==='track')
    const rows = section.filter(b=>b.rail).map(b=>Math.ceil(b.y-b.width/2))
    for (let i=0;i+1<tracks.length;i+=2) {
      for (const end of [-1,1] as const) {
        extendPair(tracks.slice(i,i+2),end,p,modules,nextId,shell,
          end===-1 ? origin-p.run : origin+p.length,rows[i],rows[i+1]-rows[i],tracks[i].z<top)
      }
    }
  }
  // Validate furniture against a stable snapshot. Tactile rows have reserved lanes on every deck.
  for (const m of details) {
    if (m.type !== 'tactile' && !equipmentReason(cells, data.modules, m)) data.modules = [...data.modules, m]
  }
  data.modules = data.modules.concat(details.filter(m => m.type === 'tactile'))
  if (platform && !only && line) enclosePlatform(p,top,bed.d,shell,data.modules,nextId)
  data.modules = syncBridgePillars(data).modules
  const opening=snap && centre && shareChamber(station,snap,centre,cells)
  const openData = {...data,cells:cells.filter(c=>!c.tags?.includes('suspended-ceiling'))}
  const footprint: [number, number, number, number, number][] = cells.map(c => [c.x,c.y,c.z,0,c.zone?p.height:1])
  for (const m of data.modules) {
    if (m.type === 'track') {
      for (const [x,y,z] of tunnelCells(m)) footprint.push([x,y,z,1,p.height])
    } else if (m.type==='pillar' && m.cfg.bridgeId) {
      footprint.push([m.x,m.y,m.z+1,0,m.cfg.height-1])
    }
  }
  return { data, openData, footprint, spec:p, line, snap, opening }
}

type Template = ReturnType<typeof buildTemplate>
type Placement = Template & { blocked: boolean; x:number; y:number }
const cache = new WeakMap<Prefab, {
  station: StationState; z: number; lineId: string; template: Template
  last?: {x:number; y:number; placement:Placement}
}>()
const occupied = new WeakMap<StationState, ReturnType<typeof occupancy>>()
function occupancy(station: StationState) {
  const solids = new Map(station.cells.map(c => [packKey(c.x,c.y,c.z),c]))
  const boxes = station.modules.flatMap(m => {
    const b = moduleEnvelope(m, station.modules, station.cells)
    if (!b) return []
    if ((!Number.isInteger(m.rot ?? 0) || (m.type==='track' && m.diversion)) && (m.type === 'track' || m.type === 'platform-edge')) {
      const cells = m.type === 'track' ? tunnelCells(m) : edgeCells(m)
      return cells.map(([x,y])=>({x0:x,x1:x+1,y0:y,y1:y+1,z0:b.z0,z1:b.z1,module:m as Module}))
    }
    return [{ ...b, module:m }]
  })
  const index = blockIndex(station.cells, station.modules)
  return (x: number, y: number, z: number, template: Template) => {
    const height = template.spec.height
    const bottom = template.spec.kind === 'platform' && !tracksOnly(template.spec) && template.spec.layout === 'stacked' ? z-height : z
    if (bottom < FLOOR_MIN_Z || z > FLOOR_MAX_Z) return true
    const radius = template.spec.run + Math.ceil((template.spec.length + Math.max(2*template.spec.width+16,32))/2)
    const nearby = boxes.filter(b => b.x1>x-radius && b.y1>y-radius && b.x0<x+radius && b.y0<y+radius &&
      b.z1 > Math.min(0,bottom-2) && b.z0 <= z+height &&
      !(template.spec.kind !== 'platform' && b.module.type === 'escalator' &&
        Math.max(b.module.from.z,b.module.to.z) === z))
    for (const [i,j,k,below,hgt] of template.footprint) {
      const u = i+x, v = j+y
      if (k<FLOOR_MIN_Z || k>FLOOR_MAX_Z || Math.abs(u) > 4095 || Math.abs(v) > 4095) return true
      if (solids.size) for (let h=k-below; h<k+hgt; h++) {
        const existing = solids.get(packKey(u,v,h))
        if (existing && !template.opening?.has(existing) && !(template.spec.kind==='passage' && h===k && existing.fill==='solid' && !existing.tags?.length)) return true
      }
      if (station.modules.length && !blockReason(station.cells,station.modules,u,v,k,index).ok) return true
      if (nearby.some(b => b.x1>u && b.x0<u+1 && b.y1>v && b.y0<v+1 && b.z1>k-below && b.z0<k+hgt)) return true
    }
    return false
  }
}

/** A deck at an existing escalator's upper landing must leave its shaft and approach clear. */
function atLandings(template: Template, station: StationState, x: number, y: number, z: number): Template {
  if (template.spec.kind === 'platform') return template
  const ramps = station.modules.filter(m => m.type === 'escalator' && Math.max(m.from.z,m.to.z) === z)
  if (!ramps.length) return template
  const { data, spec } = template
  const r = Math.ceil((spec.length + spec.width)/2)
  const holes = rampOpeningsInWindow(ramps,z,{x0:x-r, x1:x+r, y0:y-r, y1:y+r})
  const cells = data.cells.filter(c => !holes.has([c.x+x,c.y+y].join()))
  const reserved = ramps.map(m => moduleEnvelope(m,station.modules,station.cells))
  const modules = data.modules.filter(m => {
    const b = moduleEnvelope(m,data.modules,data.cells)
    if (!b) return true
    const box = { ...b, x0:b.x0+x, x1:b.x1+x, y0:b.y0+y, y1:b.y1+y }
    return !reserved.some(area => area && boxesOverlap(area,box))
  })
  if (cells.length === data.cells.length && modules.length === data.modules.length) return template
  return { ...template, data:{...data,cells,modules},
    footprint:template.footprint.filter(([i,j]) => !holes.has([i+x,j+y].join())) }
}

/** Passage ends can join an unobstructed floor at any angle. Only the
 * uncovered portion is new. The original cells keep their material and zone. */
function joinPassage(template:Template,station:StationState,x:number,y:number,z:number):Template {
  if (template.spec.kind!=='passage' || !station.cells.length) return template
  const r=Math.ceil((template.spec.length+template.spec.width)/2)+3
  const previous=station.cells.filter(c=>c.z===z && Math.abs(c.x-x)<r && Math.abs(c.y-y)<r)
    .map(c=>({...c,x:c.x-x,y:c.y-y}))
  if(!previous.length) return template
  const occupied=new Set(previous.map(c=>packKey(c.x,c.y,c.z)))
  const tiles=new Map(template.data.cells.map(c=>[packKey(c.x,c.y,c.z),c]))
  const cells=template.data.cells.filter(c=>!occupied.has(packKey(c.x,c.y,c.z))).map(c=>({...c}))
  joinBlockPlans(previous,cells,template.data.cells.map(c=>[c.x,c.y,c.z]),template.spec.angle,tiles)
  return {...template,data:{...template.data,cells:cells.filter(c=>c.patches?.length!==0)}}
}

export function quickPlacement(station: StationState, draft: QuickDraft, z: number, lineId: string) {
  const snap = draft.snap && tracksOnly(draft.spec)
    ? trackSockets(station,z,lineId).find(s=>s.id===draft.snap) : undefined
  const { spec,x,y } = snap ? snappedRun(snap,draft.spec) : draft
  let entry = cache.get(draft.spec)
  if (!entry || entry.station !== station || entry.z !== z || entry.lineId !== lineId || entry.template.snap!==snap) {
    entry = { station, z, lineId, template:buildTemplate(station,spec,z,lineId,snap) }
    cache.set(draft.spec,entry)
  }
  // The palette, handles and renderer consume the same immutable candidate per move.
  if (entry.last && entry.last.x===x && entry.last.y===y) return entry.last.placement
  let blocked = occupied.get(station)
  if (!blocked) occupied.set(station, blocked = occupancy(station))
  const template = atLandings(entry.template,station,x,y,z)
  const conflict = blocked(x,y,z,template)
  const result = conflict ? template : joinPassage(template,station,x,y,z)
  const placement = { ...result, x,y, blocked:conflict || (!result.data.cells.length && !result.data.modules.length) }
  entry.last = {x,y,placement}
  return placement
}

export function placeQuick(station: StationState, draft: QuickDraft, z: number, lineId: string): StationState {
  const { data, blocked, x,y,opening } = quickPlacement(station,draft,z,lineId)
  if (blocked) return station
  function shift<T extends { x:number; y:number }>(p: T): T {
    return { ...p, x:p.x+x, y:p.y+y }
  }
  const modules = data.modules.map(shift)
  const cells=opening?.size ? station.cells.filter(c=>!opening.has(c)) : station.cells
  return { ...station, lines:data.lines, cells:cells.concat(data.cells.map(shift)), modules:station.modules.concat(modules) }
}
