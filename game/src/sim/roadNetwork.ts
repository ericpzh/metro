// Derived lane topology for the street plane (§4.1). No document writes or passenger RNG.
import type { Module } from './types.ts'
import {
  isRoadAngled,
  roadClipConvexPolygon,
  roadClipSegmentToPolygon,
  roadCorners,
  roadFrame,
  roadHash,
  roadLayout,
  roadLocalCoords,
  roadPoint,
  roadPolygonsOverlap,
  roadRoundCoord,
  roadTrimBounds,
  type Road,
} from './roads.ts'
import { ROAD_SIGNAL_GREEN, ROAD_SIGNAL_AMBER, ROAD_SIGNAL_CLEAR, ROAD_NETWORK_CACHE_LIMIT } from './constants.ts'
import { roadDriverLaneOrder, roadLaneMovements, roadTurn, roadTurn2D, type RoadTurn } from './roadLaneMovements.ts'
import { getRoadDocument, roadBetween } from './roadDocument.ts'
import { registerDocumentCache } from './documentCaches.ts'

export type Point = [number, number]
export interface RoadJunction {
  x0: number; y0: number; x1: number; y1: number; z: number; id: string; uncontrolled?: boolean
  verticalGreen: number; horizontalGreen: number
  /** True for an uncontrolled angled bend where 2 roads meet at a shared node. */
  bend?: boolean
  /** Center node of an angled bend or merge. */
  center?: Point
  /** Cutback distance along each arm from `center` for an angled bend. */
  bendCut?: number
  /** Convex intersection polygon for controlled oblique / rotated crossings. */
  poly?: Point[]
  /** Primary heading unit vector (Phase A / verticalGreen) for controlled angled junctions. */
  primaryDir?: [number, number]
  /** Cosine threshold separating Phase A from Phase B around `primaryDir`. */
  phaseThreshold?: number
}
export interface RoadEdge {
  road: Road; lane: number; sign: number; axis: boolean; start: Point; end: Point
  length: number; next: number[]; junction: number; control?: Point
  /** Unit travel direction vector in world XY. */
  dir?: [number, number]
  /** Dedicated non-motorized shoulder lane vs motor carriageway lane. */
  laneKind?: 'motor' | 'bike'
  /** True on the curbside/outermost motor lane of a direction (or on a bike lane). */
  outerLane?: boolean
  /** True on the innermost fast lane of a 3+ lane-per-direction carriageway. */
  innerFastLane?: boolean
  /** Motor lanes travelling in this direction on `road` (1 for dedicated bike lanes). */
  lanesPerDir?: number
}

function motorLaneMeta(r: Road, lane: number, lanes: number, sign: number, rightSign: 1 | -1) {
  const lanesPerDir = r.cfg.direction === 'two-way' ? Math.max(1, Math.floor(lanes / 2)) : Math.max(1, lanes)
  const driverIdx = r.cfg.direction === 'two-way'
    ? (lane < lanesPerDir ? lanesPerDir - 1 - lane : lane - lanesPerDir)
    : (rightSign * sign > 0 ? lane : lanes - 1 - lane)
  return {
    lanesPerDir,
    outerLane: driverIdx === lanesPerDir - 1,
    innerFastLane: lanesPerDir >= 3 && driverIdx === 0,
  }
}
export interface RoadNetwork { roads: Road[]; junctions: RoadJunction[]; edges: RoadEdge[]; entries: number[] }
const cache = new WeakMap<readonly Module[], RoadNetwork>()
const recentNetworks = new Map<string,RoadNetwork>()
export function roadLaneSign(r: Road, lane: number): number {
  const frame = roadFrame(r)
  const { lanes } = roadLayout(r)
  // A half turn reverses a one-way road, but never changes which side of a
  // two-way road drives forward.
  if (r.cfg.direction === 'two-way') return (lane < lanes / 2 ? -1 : 1) * frame.rightSign
  return (r.rot ?? 0) >= 2 ? -1 : 1
}
export const VEHICLE_GREEN_FLASH_SECONDS = 3
export const PEDESTRIAN_GREEN_FLASH_SECONDS = 4
export const STANDALONE_SIGNAL_JUNCTION: RoadJunction = {
  x0: 0, y0: 0, x1: 0, y1: 0, z: 0, id: 'standalone',
  verticalGreen: ROAD_SIGNAL_GREEN, horizontalGreen: ROAD_SIGNAL_GREEN,
}

export type SignalLightColor = 'red' | 'amber' | 'green'
export interface RoadSignalDisplay {
  /** Active phase colour (`red`/`amber`/`green` for vehicles; `red`/`green` for pedestrians). */
  phase: SignalLightColor
  /** True while the active aspect lamp is lit; toggles at 1 Hz during Chinese 绿闪. */
  lit: boolean
  /** True during the final flashing-green warning seconds before phase changeover. */
  flashing: boolean
  /** Whole seconds left in the current phase (1..99), or null for steady uncontrolled phases. */
  countdown: number | null
}

export function roadSignal(j: RoadJunction, axis: boolean, time: number): 'red' | 'amber' | 'green' {
  if (j.uncontrolled) return 'green'
  const green = axis ? j.verticalGreen : j.horizontalGreen
  if (green === 0) return 'red'
  if (j.verticalGreen === 0 || j.horizontalGreen === 0) return 'green'
  const changeover = ROAD_SIGNAL_AMBER + ROAD_SIGNAL_CLEAR
  const verticalPhase = j.verticalGreen + changeover
  const cycle = verticalPhase + j.horizontalGreen + changeover
  const phase = ((time + roadHash(j.id) % verticalPhase) % cycle + cycle) % cycle
  const local = phase - (axis ? 0 : verticalPhase)
  if (local < 0) return 'red'
  if (local < green) return 'green'
  return local < green + ROAD_SIGNAL_AMBER ? 'amber' : 'red'
}

/**
 * Chinese GB 14886 / GA/T 508 signal aspect + countdown state for a junction approach
 * (`role = 'vehicle'`) or parallel crosswalk (`role = 'pedestrian'`). Vehicle phases count down
 * green (flashing green during the final 3 s), amber (3 s), and red (until next green);
 * pedestrian signals have no amber and flash green for the final 4 s before solid red clearance.
 */
export function roadSignalDisplay(
  j: RoadJunction,
  axis: boolean,
  time: number,
  role: 'vehicle' | 'pedestrian' = 'vehicle',
  useHashOffset = true,
): RoadSignalDisplay {
  if (j.uncontrolled) {
    return { phase: role === 'pedestrian' ? 'red' : 'green', lit: true, flashing: false, countdown: null }
  }
  const green = axis ? j.verticalGreen : j.horizontalGreen
  if (green === 0) return { phase: 'red', lit: true, flashing: false, countdown: null }
  if (j.verticalGreen === 0 || j.horizontalGreen === 0) {
    return { phase: 'green', lit: true, flashing: false, countdown: null }
  }
  const changeover = ROAD_SIGNAL_AMBER + ROAD_SIGNAL_CLEAR
  const verticalPhase = j.verticalGreen + changeover
  const cycle = verticalPhase + j.horizontalGreen + changeover
  const offset = useHashOffset ? roadHash(j.id) % verticalPhase : 0
  const phase = ((time + offset) % cycle + cycle) % cycle
  const local = ((phase - (axis ? 0 : verticalPhase)) % cycle + cycle) % cycle
  if (local < green) {
    const remaining = green - local
    const countdown = Math.min(99, Math.max(1, Math.ceil(remaining)))
    const flashWindow = role === 'pedestrian'
      ? Math.min(PEDESTRIAN_GREEN_FLASH_SECONDS, Math.max(2, Math.floor(green / 2)))
      : Math.min(VEHICLE_GREEN_FLASH_SECONDS, Math.max(1, Math.floor(green / 2)))
    const flashing = remaining <= flashWindow
    const lit = !flashing || Math.floor(local * 2) % 2 === 0
    return { phase: 'green', lit, flashing, countdown }
  }
  if (role === 'vehicle' && local < green + ROAD_SIGNAL_AMBER) {
    const remaining = green + ROAD_SIGNAL_AMBER - local
    return { phase: 'amber', lit: true, flashing: false, countdown: Math.min(99, Math.max(1, Math.ceil(remaining))) }
  }
  const remaining = cycle - local
  return { phase: 'red', lit: true, flashing: false, countdown: Math.min(99, Math.max(1, Math.ceil(remaining))) }
}

/** Find the closest controlled road junction on the same elevation within `maxDistance` metres. */
export function nearestRoadJunction(
  network: RoadNetwork,
  x: number,
  y: number,
  z: number,
  maxDistance = 24,
): RoadJunction | null {
  let best: RoadJunction | null = null
  let bestDist = maxDistance
  for (const j of network.junctions) {
    if (j.uncontrolled || j.z !== z || j.verticalGreen <= 0 || j.horizontalGreen <= 0) continue
    const dx = x < j.x0 ? j.x0 - x : x > j.x1 ? x - j.x1 : 0
    const dy = y < j.y0 ? j.y0 - y : y > j.y1 ? y - j.y1 : 0
    const d = Math.hypot(dx, dy)
    if (d <= bestDist) {
      bestDist = d
      best = j
    }
  }
  return best
}
const near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < .01

function convexHull2D(points: readonly Point[]): Point[] {
  if (points.length <= 3) return points.map(p => [p[0], p[1]])
  const pts = points.map(p => [p[0], p[1]] as Point).sort((a, b) => a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1])
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Point[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 1e-7) lower.pop()
    lower.push(p)
  }
  const upper: Point[] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 1e-7) upper.pop()
    upper.push(p)
  }
  lower.pop(); upper.pop()
  return lower.concat(upper)
}

function polyBounds(poly: readonly Point[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [px, py] of poly) {
    if (px < x0) x0 = px; if (px > x1) x1 = px
    if (py < y0) y0 = py; if (py > y1) y1 = py
  }
  return { x0, y0, x1, y1 }
}

function boxPoly(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
}

/** True when 2D point `pt` lies inside (or within `pad` m of) a CCW convex polygon. */
function pointInConvexPoly(pt: readonly [number, number], poly: readonly Point[], pad = 0): boolean {
  if (poly.length < 3) return false
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const len = Math.hypot(ex, ey)
    if (len < 1e-9) continue
    const cross = ex * (pt[1] - a[1]) - ey * (pt[0] - a[0])
    if (cross < -pad * len) return false
  }
  return true
}

/** True when 2D segments `a0->a1` and `b0->b1` intersect or pass within `eps` metres. */
function segmentsIntersect2D(
  a0: readonly [number, number],
  a1: readonly [number, number],
  b0: readonly [number, number],
  b1: readonly [number, number],
  eps = 0.15,
): boolean {
  const dax = a1[0] - a0[0], day = a1[1] - a0[1]
  const dbx = b1[0] - b0[0], dby = b1[1] - b0[1]
  const det = dax * dby - day * dbx
  if (Math.abs(det) < 1e-7) return false
  const rx = b0[0] - a0[0], ry = b0[1] - a0[1]
  const t = (rx * dby - ry * dbx) / det
  const u = (rx * day - ry * dax) / det
  const lenA = Math.hypot(dax, day) || 1
  const lenB = Math.hypot(dbx, dby) || 1
  const tolA = eps / lenA
  const tolB = eps / lenB
  return t >= -tolA && t <= 1 + tolA && u >= -tolB && u <= 1 + tolB
}

/** Exact tangent-continuous quadratic Bézier control point from ray (p0, d0) to ray (p2, -d2). */
function rayRayControl(p0: Point, d0: readonly [number, number], p2: Point, d2: readonly [number, number]): Point | undefined {
  const det = d0[0] * d2[1] - d0[1] * d2[0]
  if (Math.abs(det) < 1e-3) return undefined
  const rx = p2[0] - p0[0], ry = p2[1] - p0[1]
  const chord = Math.hypot(rx, ry)
  if (chord < 1e-3) return undefined
  const t = (rx * d2[1] - ry * d2[0]) / det
  const s = (d0[0] * ry - d0[1] * rx) / det
  if (t > 1e-3 && s > 1e-3 && t <= chord * 2.5 && s <= chord * 2.5) {
    return [p0[0] + t * d0[0], p0[1] + t * d0[1]]
  }
  return undefined
}

function edgeDir(e: RoadEdge): [number, number] {
  if (e.dir) return e.dir
  return e.axis ? [0, e.sign] : [e.sign, 0]
}

export function getRoadNetwork(modules: readonly Module[]): RoadNetwork {
  const old = cache.get(modules)
  if (old) return old
  const roads = modules.filter((m): m is Road => m.type === 'road').sort((a,b) => a.id.localeCompare(b.id))
  const signature=JSON.stringify(roads.map(r=>[r.id,r.x,r.y,r.z,r.rot??0,r.w,r.d,r.cfg.direction,r.cfg.from,r.cfg.to,r.cfg.width,r.cfg.angle,r.cfg.roadside]))
  const recent=recentNetworks.get(signature)
  if(recent) { recentNetworks.delete(signature);recentNetworks.set(signature,recent);cache.set(modules,recent);return recent }
  const hasAngled = roads.some(isRoadAngled)

  if (!hasAngled) {
    // Exact legacy fast path for pure 0°/90° road networks.
    for(let a=0;a<roads.length;a++) for(let b=a+1;b<roads.length;b++) {
      const r=roads[a],s=roads[b],lr=roadLayout(r),ls=roadLayout(s),axis=lr.acrossX
      if(r.z!==s.z || r.cfg.direction!==s.cfg.direction || lr.roadside!==ls.roadside) continue
      const rotationMod=r.cfg.direction==='two-way'?2:4
      if((r.rot??0)%rotationMod!==(s.rot??0)%rotationMod) continue
      if(axis?r.x!==s.x||r.w!==s.w||r.y>s.y+s.d||s.y>r.y+r.d:r.y!==s.y||r.d!==s.d||r.x>s.x+s.w||s.x>r.x+r.w) continue
      roads[a]={...r,x:Math.min(r.x,s.x),y:Math.min(r.y,s.y),w:Math.max(r.x+r.w,s.x+s.w)-Math.min(r.x,s.x),d:Math.max(r.y+r.d,s.y+s.d)-Math.min(r.y,s.y)}
      roads.splice(b,1);a=-1;break
    }
    const junctions: RoadJunction[] = [], edges: RoadEdge[] = []
    const roadDoc=getRoadDocument(modules)
    for(const node of roadDoc.nodes.values()) {
      const connected=node.segments.map(id=>roadDoc.byId.get(id)!.road)
      if(connected.length<2)continue
      const layouts=connected.map(roadLayout)
      if(!layouts.every(l=>l.acrossX===layouts[0].acrossX)||layouts.every(l=>l.width===layouts[0].width))continue
      const half=Math.max(...layouts.map(l=>l.width))/2
      junctions.push({x0:node.x-half,y0:node.y-half,x1:node.x+half,y1:node.y+half,z:node.z,id:`road-merge:${node.id}`,uncontrolled:true,verticalGreen:0,horizontalGreen:0})
    }
    for (let a = 0; a < roads.length; a++) for (let b = a + 1; b < roads.length; b++) {
      const r = roads[a], s = roads[b]
      if (r.z !== s.z || roadLayout(r).acrossX === roadLayout(s).acrossX) continue
      const x0 = Math.max(r.x,s.x), y0 = Math.max(r.y,s.y), x1 = Math.min(r.x+r.w,s.x+s.w), y1 = Math.min(r.y+r.d,s.y+s.d)
      if (x1 > x0 && y1 > y0) {
        const vertical=roadLayout(r).acrossX?r:s,horizontal=vertical===r?s:r
        const j={x0:vertical.x,y0:horizontal.y,x1:vertical.x+vertical.w,y1:horizontal.y+horizontal.d,z:r.z,id:'',verticalGreen:0,horizontalGreen:0}
        j.id=`${j.z}:${j.x0}:${j.y0}:${j.x1}:${j.y1}`;junctions.push(j)
      }
    }
    for (let a=0;a<junctions.length;a++) for(let b=a+1;b<junctions.length;b++) {
      const j=junctions[a],k=junctions[b]
      if(j.z===k.z && j.x0<=k.x1 && j.x1>=k.x0 && j.y0<=k.y1 && j.y1>=k.y0) {
        j.x0=Math.min(j.x0,k.x0);j.y0=Math.min(j.y0,k.y0);j.x1=Math.max(j.x1,k.x1);j.y1=Math.max(j.y1,k.y1)
        j.uncontrolled=!!j.uncontrolled&&!!k.uncontrolled
        j.id=`${j.z}:${j.x0}:${j.y0}:${j.x1}:${j.y1}`;junctions.splice(b,1);a=-1;break
      }
    }
    const incoming: number[][] = junctions.map(()=>[]), outgoing: number[][] = junctions.map(()=>[])
    for(const r of roads) {
      const frame = roadFrame(r)
      const {acrossX:axis,width,length,lanes,laneWidth,roadside,shoulder,carriageStart}=roadLayout(r)
      const emitLane = (
        lane: number,
        across: number,
        sign: number,
        laneKind: 'motor' | 'bike',
        outerLane: boolean,
        innerFastLane: boolean,
        lanesPerDir: number,
      ) => {
        const origin=axis?r.y:r.x
        const cuts=junctions.flatMap((j,index)=> {
          const cross=(axis?r.x:r.y)+across
          if(j.z!==r.z || cross<=(axis?j.x0:j.y0) || cross>=(axis?j.x1:j.y1)) return []
          const lo=Math.max(0,(axis?j.y0:j.x0)-origin),hi=Math.min(length,(axis?j.y1:j.x1)-origin)
          return hi>lo?[{lo,hi,index}]:[]
        }).sort((a,b)=>a.lo-b.lo)
        let from=0, prev=-1
        const segment=(to:number,next:number)=> {
          if(to-from<.01) return
          const start=roadPoint(r,across,sign>0?from:to),end=roadPoint(r,across,sign>0?to:from)
          const id=edges.length
          edges.push({road:r,lane,sign,axis,start,end,length:to-from,next:[],junction:-1,laneKind,outerLane,innerFastLane,lanesPerDir})
          if(prev>=0) (sign>0?outgoing:incoming)[prev].push(id)
          if(next>=0) (sign>0?incoming:outgoing)[next].push(id)
        }
        for(const c of cuts) { segment(c.lo,c.index);from=c.hi;prev=c.index }
        segment(length,-1)
      }
      for(let lane=0;lane<lanes;lane++) {
        const across=carriageStart+(lane+.5)*laneWidth, sign=roadLaneSign(r,lane)
        const meta = motorLaneMeta(r, lane, lanes, sign, frame.rightSign)
        emitLane(lane, across, sign, 'motor', meta.outerLane, meta.innerFastLane, meta.lanesPerDir)
      }
      if (roadside === 'bike-lane' && shoulder > 0 && lanes > 0) {
        const sign0 = roadLaneSign(r, 0)
        const sign1 = r.cfg.direction === 'two-way' ? roadLaneSign(r, lanes - 1) : sign0
        emitLane(-1, shoulder * 0.5, sign0, 'bike', true, false, 1)
        emitLane(lanes, width - shoulder * 0.5, sign1, 'bike', true, false, 1)
      }
    }
    const straights=edges.length
    const starts=new Map<string,number[]>()
    const key=(p:Point,z:number)=>`${z}:${p[0]}:${p[1]}`
    for(let i=0;i<straights;i++) { const e=edges[i],k=key(e.start,e.road.z);starts.set(k,[...(starts.get(k)??[]),i]) }
    for(let i=0;i<straights;i++) {
      const e=edges[i]
      e.next=(starts.get(key(e.end,e.road.z))??[]).filter(n=>n!==i && edges[n].axis===e.axis && edges[n].sign===e.sign && (edges[n].laneKind??'motor')===(e.laneKind??'motor'))
    }
    junctions.forEach((junction,j)=> {
      const motorIn = incoming[j].filter(n => (edges[n].laneKind ?? 'motor') === 'motor')
      const motorOut = outgoing[j].filter(n => (edges[n].laneKind ?? 'motor') === 'motor')
      for(const i of motorIn) {
        const a=edges[i],destinations=new Map<RoadTurn,number[]>()
        const laneOrder=roadDriverLaneOrder(a.axis,a.sign)
        const approach=motorIn.filter(n=>edges[n].road.id===a.road.id && edges[n].axis===a.axis && edges[n].sign===a.sign)
          .sort((l,r)=>(edges[l].lane-edges[r].lane)*laneOrder)
        for(const o of motorOut) {
          const b=edges[o]
          const turn=roadTurn(a.axis,a.sign,b.axis,b.sign)
          if(!turn) continue
          const list=destinations.get(turn)??[];list.push(o);destinations.set(turn,list)
        }
        const index=approach.indexOf(i)
        const permitted=roadLaneMovements(index,approach.length,[...destinations.keys()])
        if (!junction.uncontrolled && permitted.length > 0) {
          const green = ROAD_SIGNAL_GREEN + (roadLayout(a.road).lanes - 2) * 4
          const key = a.axis ? 'verticalGreen' : 'horizontalGreen'
          junction[key] = Math.max(junction[key], green)
        }
        for(const turn of permitted) {
          const list=destinations.get(turn)!
          list.sort((l,r)=>(edges[l].lane-edges[r].lane)*roadDriverLaneOrder(edges[l].axis,edges[l].sign))
          const target=turn==='left'?0:turn==='right'?list.length-1:Math.min(list.length-1,Math.floor((index+.5)*list.length/approach.length))
          const o=list[target]
          const b=edges[o],control:Point|undefined=a.axis===b.axis?undefined:a.axis?[a.end[0],b.start[1]]:[b.start[0],a.end[1]]
          if(near(a.end,b.start)) { a.next.push(o);continue }
          const connector:RoadEdge={road:a.road,lane:a.lane,sign:a.sign,axis:a.axis,start:a.end,end:b.start,control,length:0,next:[o],junction:j,laneKind:'motor',outerLane:a.outerLane,innerFastLane:a.innerFastLane,lanesPerDir:a.lanesPerDir}
          let prev=connector.start
          for(let s=1;s<=16;s++) { const p=roadEdgePoint(connector,s/16);connector.length+=Math.hypot(p[0]-prev[0],p[1]-prev[1]);prev=p }
          a.next.push(edges.length);edges.push(connector)
        }
      }
      // Dedicated bike-lane connectors: connect bike -> bike across junctions (straight/right preferred).
      const bikeIn = incoming[j].filter(n => edges[n].laneKind === 'bike')
      const bikeOut = outgoing[j].filter(n => edges[n].laneKind === 'bike')
      for (const i of bikeIn) {
        const a = edges[i]
        const destinations = new Map<RoadTurn, number[]>()
        for (const o of bikeOut) {
          const b = edges[o]
          const turn = roadTurn(a.axis, a.sign, b.axis, b.sign)
          if (!turn) continue
          const list = destinations.get(turn) ?? []; list.push(o); destinations.set(turn, list)
        }
        const preferred: RoadTurn[] = []
        if (destinations.has('straight')) preferred.push('straight')
        if (destinations.has('right')) preferred.push('right')
        if (!preferred.length && destinations.has('left')) preferred.push('left')
        for (const turn of preferred) {
          const list = destinations.get(turn)!
          list.sort((l, r) => Math.hypot(a.end[0] - edges[l].start[0], a.end[1] - edges[l].start[1]) - Math.hypot(a.end[0] - edges[r].start[0], a.end[1] - edges[r].start[1]))
          const o = list[0]!
          const b = edges[o]
          const control: Point | undefined = a.axis === b.axis ? undefined : a.axis ? [a.end[0], b.start[1]] : [b.start[0], a.end[1]]
          if (near(a.end, b.start)) { a.next.push(o); continue }
          const connector: RoadEdge = {
            road: a.road, lane: a.lane, sign: a.sign, axis: a.axis, start: a.end, end: b.start, control,
            length: 0, next: [o], junction: j, laneKind: 'bike', outerLane: true, innerFastLane: false, lanesPerDir: 1,
          }
          let prev = connector.start
          for (let s = 1; s <= 16; s++) { const p = roadEdgePoint(connector, s / 16); connector.length += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p }
          a.next.push(edges.length); edges.push(connector)
        }
      }
    })
    const reached=new Set(edges.flatMap(e=>e.next))
    const departures=new Set(outgoing.flat())
    const network={roads,junctions,edges,entries:edges.flatMap((e,i)=>e.junction<0&&!reached.has(i)&&!departures.has(i)?[i]:[])}
    cache.set(modules,network);recentNetworks.set(signature,network)
    if(recentNetworks.size>ROAD_NETWORK_CACHE_LIMIT) recentNetworks.delete(recentNetworks.keys().next().value!)
    return network
  }

  // Generalized multi-angle road network path (supports arbitrary angles, bends & oblique T/X).
  const roadDoc = getRoadDocument(modules)

  // 1. Coalesce same-width, same-direction, same-roadside, same-heading collinear segments.
  for (let a = 0; a < roads.length; a++) {
    for (let b = a + 1; b < roads.length; b++) {
      const r = roads[a]!, s = roads[b]!
      if (r.z !== s.z || r.cfg.direction !== s.cfg.direction) continue
      const lr = roadLayout(r), ls = roadLayout(s)
      if (lr.roadside !== ls.roadside || Math.abs(lr.width - ls.width) > 1e-3) continue
      const fr = roadFrame(r), fs = roadFrame(s)
      if (fr.aligned && fs.aligned) {
        if (fr.acrossX !== fs.acrossX) continue
        const rotationMod = r.cfg.direction === 'two-way' ? 2 : 4
        if ((r.rot ?? 0) % rotationMod !== (s.rot ?? 0) % rotationMod) continue
        if (fr.acrossX ? r.x !== s.x || r.w !== s.w || r.y > s.y + s.d || s.y > r.y + r.d
          : r.y !== s.y || r.d !== s.d || r.x > s.x + s.w || s.x > r.x + r.w) continue
        const nx = Math.min(r.x, s.x), ny = Math.min(r.y, s.y)
        const nw = Math.max(r.x + r.w, s.x + s.w) - nx, nd = Math.max(r.y + r.d, s.y + s.d) - ny
        const inset = Math.min(lr.width / 2, (fr.acrossX ? nd : nw) / 2)
        const nFrom: Point = fr.acrossX ? [nx + lr.width / 2, ny + inset] : [nx + inset, ny + lr.width / 2]
        const nTo: Point = fr.acrossX ? [nx + lr.width / 2, ny + nd - inset] : [nx + nw - inset, ny + lr.width / 2]
        roads[a] = { ...r, x: nx, y: ny, w: nw, d: nd, cfg: { ...r.cfg, from: nFrom, to: nTo } }
        roads.splice(b, 1); a = -1; break
      }
      if (fr.aligned !== fs.aligned) continue
      const cross = Math.abs(fr.alongX * fs.alongY - fr.alongY * fs.alongX)
      if (cross > 1e-3) continue
      const [uMid] = roadLocalCoords(fr, fs.from[0], fs.from[1])
      if (Math.abs(uMid - fr.width * 0.5) > 0.05) continue
      const dot = fr.alongX * fs.alongX + fr.alongY * fs.alongY
      if (r.cfg.direction === 'one-way') {
        const sR = (r.rot ?? 0) >= 2 ? -1 : 1
        const sS = (s.rot ?? 0) >= 2 ? -1 : 1
        if (dot * sR * sS < 0) continue
      }
      const pS0 = roadLocalCoords(fr, fs.from[0], fs.from[1])[1]
      const pS1 = roadLocalCoords(fr, fs.to[0], fs.to[1])[1]
      const rLo = Math.min(fr.fromAlong, fr.toAlong), rHi = Math.max(fr.fromAlong, fr.toAlong)
      const sLo = Math.min(pS0, pS1), sHi = Math.max(pS0, pS1)
      if (sLo > rHi + 0.05 || rLo > sHi + 0.05) continue
      const mLo = Math.min(rLo, sLo), mHi = Math.max(rHi, sHi)
      const newFrom = roadPoint(r, fr.width * 0.5, mLo)
      const newTo = roadPoint(r, fr.width * 0.5, mHi)
      roads[a] = roadBetween(newFrom, newTo, r.z, lr.carriageWidth, r.cfg.direction, (r.rot ?? 0) >= 2, r.id, r.cfg.autoFixtures !== false, lr.roadside)
      roads.splice(b, 1); a = -1; break
    }
  }

  const junctions: RoadJunction[] = [], edges: RoadEdge[] = []
  const bendCenters: Array<{ x: number; y: number; z: number; armIds: Set<string> }> = []

  const trims = roads.map(r => roadTrimBounds(r, roads))

  // 2. Shared-node bends (2 non-collinear arms meeting at one node) & width merges.
  for (const node of roadDoc.nodes.values()) {
    const connected = node.segments.map(id => roadDoc.byId.get(id)!.road)
    if (connected.length < 2) continue
    // If a 3rd road passes through this node on the same elevation, it's a controlled T/X.
    if (connected.length > 2) continue
    const r0 = connected[0]!, r1 = connected[1]!
    const f0 = roadFrame(r0), f1 = roadFrame(r1)
    const outDir = (f: ReturnType<typeof roadFrame>): [number, number] => {
      const atFrom = Math.hypot(f.from[0] - node.x, f.from[1] - node.y) <= Math.hypot(f.to[0] - node.x, f.to[1] - node.y)
      const dx = (atFrom ? f.to[0] - f.from[0] : f.from[0] - f.to[0])
      const dy = (atFrom ? f.to[1] - f.from[1] : f.from[1] - f.to[1])
      const len = Math.hypot(dx, dy) || 1
      return [dx / len, dy / len]
    }
    const d0 = outDir(f0), d1 = outDir(f1)
    const dot = d0[0] * d1[0] + d0[1] * d1[1]
    if (dot < -0.998) {
      // Collinear join: uncontrolled width merge only if widths differ.
      if (Math.abs(f0.width - f1.width) <= 0.05) continue
      const half = Math.max(f0.width, f1.width) / 2
      const mergeSpan = Math.min(half, 3.5)
      junctions.push({
        x0: node.x - mergeSpan, y0: node.y - mergeSpan, x1: node.x + mergeSpan, y1: node.y + mergeSpan,
        z: node.z, id: `road-merge:${node.id}`, uncontrolled: true,
        center: [node.x, node.y], verticalGreen: 0, horizontalGreen: 0,
      })
      continue
    }
    // Check if another unrelated coalesced road's TRIMMED body also covers this node (would make it a 3+ way crossing).
    const otherHit = roads.some((other, oi) => {
      if (other.z !== node.z) return false
      const fo = roadFrame(other)
      const nearEnd = Math.hypot(fo.from[0] - node.x, fo.from[1] - node.y) < 0.1 || Math.hypot(fo.to[0] - node.x, fo.to[1] - node.y) < 0.1
      if (nearEnd) return false
      const oTrim = trims[oi]!
      const [u, v] = roadLocalCoords(fo, node.x, node.y)
      return u >= -0.05 && u <= fo.width + 0.05 && v >= oTrim.lo - 0.05 && v <= oTrim.hi + 0.05
    })
    if (otherHit) continue
    if (f0.aligned && f1.aligned) continue // preserve pure 0°+90° corner junction behavior
    const deflect = Math.acos(Math.max(-1, Math.min(1, -dot)))
    const maxHalf = Math.max(f0.width, f1.width) / 2
    const segLen0 = Math.hypot(f0.to[0] - f0.from[0], f0.to[1] - f0.from[1])
    const segLen1 = Math.hypot(f1.to[0] - f1.from[0], f1.to[1] - f1.from[1])
    const minLen = Math.max(1, Math.min(segLen0, segLen1))
    const bendCut = Math.min(Math.max(maxHalf * Math.tan(Math.min(deflect, Math.PI * 0.75) / 2) + 0.35, 0.75), Math.max(0.5, minLen * 0.45))
    const pad = maxHalf
    junctions.push({
      x0: node.x - pad, y0: node.y - pad, x1: node.x + pad, y1: node.y + pad,
      z: node.z, id: `road-bend:${node.id}`, uncontrolled: true, bend: true,
      center: [node.x, node.y], bendCut, verticalGreen: 0, horizontalGreen: 0,
    })
    // Track coalesced road IDs participating in this bend so Step 3 doesn't turn it into a signalized crossing.
    const armIds = new Set<string>()
    for (const c of roads) {
      if (c.z !== node.z) continue
      const fc = roadFrame(c)
      if (Math.hypot(fc.from[0] - node.x, fc.from[1] - node.y) < 0.1 || Math.hypot(fc.to[0] - node.x, fc.to[1] - node.y) < 0.1) {
        armIds.add(c.id)
      }
    }
    bendCenters.push({ x: node.x, y: node.y, z: node.z, armIds })
  }

  // 3. Controlled crossings & T-junctions between non-collinear coalesced roads.
  for (let a = 0; a < roads.length; a++) {
    for (let b = a + 1; b < roads.length; b++) {
      const r = roads[a]!, s = roads[b]!
      if (r.z !== s.z) continue
      const fr = roadFrame(r), fs = roadFrame(s)
      const crossSin = Math.abs(fr.alongX * fs.alongY - fr.alongY * fs.alongX)
      if (crossSin <= 0.03) continue
      // Skip pairs that only meet at an uncontrolled 2-arm bend.
      const isBendPair = bendCenters.some(bc => bc.z === r.z && bc.armIds.has(r.id) && bc.armIds.has(s.id) && bc.armIds.size === 2)
      if (isBendPair) continue
      if (fr.aligned && fs.aligned) {
        const x0 = Math.max(r.x, s.x), y0 = Math.max(r.y, s.y)
        const x1 = Math.min(r.x + r.w, s.x + s.w), y1 = Math.min(r.y + r.d, s.y + s.d)
        if (x1 > x0 && y1 > y0) {
          const vertical = fr.acrossX ? r : s, horizontal = vertical === r ? s : r
          const bx0 = vertical.x, by0 = horizontal.y, bx1 = vertical.x + vertical.w, by1 = horizontal.y + horizontal.d
          junctions.push({
            x0: bx0, y0: by0, x1: bx1, y1: by1, z: r.z,
            id: `${r.z}:${bx0}:${by0}:${bx1}:${by1}`,
            poly: boxPoly(bx0, by0, bx1, by1),
            primaryDir: [0, 1],
            verticalGreen: 0, horizontalGreen: 0,
          })
        }
        continue
      }
      const trimR = trims[a]!, trimS = trims[b]!
      const insideTrimmed = (pt: readonly [number, number], otherF: ReturnType<typeof roadFrame>, otherTrim: { lo: number; hi: number }) => {
        const [u, v] = roadLocalCoords(otherF, pt[0], pt[1])
        return u >= -0.15 && u <= otherF.width + 0.15 && v >= otherTrim.lo - 0.15 && v <= otherTrim.hi + 0.15
      }
      // Require actual trimmed-centerline crossing OR a trimmed endpoint landing inside the
      // other road's trimmed carriageway so non-adjacent wide arms across a short bend never
      // synthesize a phantom controlled intersection.
      const rStart = roadPoint(r, fr.width * 0.5, trimR.lo)
      const rEnd = roadPoint(r, fr.width * 0.5, trimR.hi)
      const sStart = roadPoint(s, fs.width * 0.5, trimS.lo)
      const sEnd = roadPoint(s, fs.width * 0.5, trimS.hi)
      const rFromInS = insideTrimmed(fr.from, fs, trimS)
      const rToInS = insideTrimmed(fr.to, fs, trimS)
      const sFromInR = insideTrimmed(fs.from, fr, trimR)
      const sToInR = insideTrimmed(fs.to, fr, trimR)
      const centerlinesCross = segmentsIntersect2D(rStart, rEnd, sStart, sEnd, 0.15)
      if (!centerlinesCross && !rFromInS && !rToInS && !sFromInR && !sToInR) continue

      // Check if r & s share a single node and depart in nearly opposite directions (continuation
      // arms at a curved 3-way T-junction, e.g. 0° + 25°): never extend continuation arms
      // through each other or their acute-angle intersection strip explodes down wide roads.
      const isContinuationAt = (pt: readonly [number, number]): boolean => {
        const rAtFrom = Math.hypot(fr.from[0] - pt[0], fr.from[1] - pt[1]) < 0.1
        const rAtTo = Math.hypot(fr.to[0] - pt[0], fr.to[1] - pt[1]) < 0.1
        const sAtFrom = Math.hypot(fs.from[0] - pt[0], fs.from[1] - pt[1]) < 0.1
        const sAtTo = Math.hypot(fs.to[0] - pt[0], fs.to[1] - pt[1]) < 0.1
        if (!(rAtFrom || rAtTo) || !(sAtFrom || sAtTo)) return false
        const rdx = rAtFrom ? fr.to[0] - fr.from[0] : fr.from[0] - fr.to[0]
        const rdy = rAtFrom ? fr.to[1] - fr.from[1] : fr.from[1] - fr.to[1]
        const sdx = sAtFrom ? fs.to[0] - fs.from[0] : fs.from[0] - fs.to[0]
        const sdy = sAtFrom ? fs.to[1] - fs.from[1] : fs.from[1] - fs.to[1]
        const rl = Math.hypot(rdx, rdy) || 1, sl = Math.hypot(sdx, sdy) || 1
        return (rdx * sdx + rdy * sdy) / (rl * sl) < -0.5
      }

      // Expand transverse T-stem end across receiving road's half-width without exploding on acute angles.
      const extendEnd = (
        self: Road,
        selfF: ReturnType<typeof roadFrame>,
        selfTrim: { lo: number; hi: number },
        fromInside: boolean,
        toInside: boolean,
        otherF: ReturnType<typeof roadFrame>,
      ) => {
        let lo = selfTrim.lo, hi = selfTrim.hi
        const fromIsLo = selfF.fromAlong <= selfF.toAlong
        const ext = Math.min(otherF.width * 0.5 / Math.max(crossSin, 0.45), otherF.width * 0.75 + 1.0)
        if (fromInside && !isContinuationAt(selfF.from)) {
          if (fromIsLo) lo = Math.min(lo, selfTrim.lo - ext)
          else hi = Math.max(hi, selfTrim.hi + ext)
        }
        if (toInside && !isContinuationAt(selfF.to)) {
          if (fromIsLo) hi = Math.max(hi, selfTrim.hi + ext)
          else lo = Math.min(lo, selfTrim.lo - ext)
        }
        return roadCorners(self, lo, hi)
      }
      const polyR = extendEnd(r, fr, trimR, rFromInS, rToInS, fs)
      const polyS = extendEnd(s, fs, trimS, sFromInR, sToInR, fr)
      const inter = roadClipConvexPolygon(polyR, polyS)
      if (inter.length < 3) continue
      const bb = polyBounds(inter)
      const id = `${r.z}:${roadRoundCoord(bb.x0)}:${roadRoundCoord(bb.y0)}:${roadRoundCoord(bb.x1)}:${roadRoundCoord(bb.y1)}`
      junctions.push({
        x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1, z: r.z, id,
        poly: inter,
        primaryDir: [fr.alongX, fr.alongY],
        verticalGreen: 0, horizontalGreen: 0,
      })
    }
  }

  // 4. Merge overlapping junctions on the same elevation.
  for (let a = 0; a < junctions.length; a++) {
    for (let b = a + 1; b < junctions.length; b++) {
      const j = junctions[a]!, k = junctions[b]!
      if (j.z !== k.z) continue
      const jUnctrlNode = !!(j.bend || j.id.startsWith('road-merge:'))
      const kUnctrlNode = !!(k.bend || k.id.startsWith('road-merge:'))
      const pJ = j.poly ?? boxPoly(j.x0, j.y0, j.x1, j.y1)
      const pK = k.poly ?? boxPoly(k.x0, k.y0, k.x1, k.y1)
      // Never swallow a separate uncontrolled bend or width-merge via its padded AABB;
      // only merge when the bend/merge centre actually lies inside the other junction.
      if (jUnctrlNode && kUnctrlNode) {
        if (!j.center || !k.center || Math.hypot(j.center[0] - k.center[0], j.center[1] - k.center[1]) > 0.5) continue
      } else if (jUnctrlNode && j.center) {
        if (!pointInConvexPoly(j.center, pK, 0.5)) continue
      } else if (kUnctrlNode && k.center) {
        if (!pointInConvexPoly(k.center, pJ, 0.5)) continue
      } else {
        const overlap = j.x0 <= k.x1 && j.x1 >= k.x0 && j.y0 <= k.y1 && j.y1 >= k.y0 &&
          (j.poly || k.poly ? roadClipConvexPolygon(pJ, pK).length >= 3 : true)
        if (!overlap) continue
      }
      const mergedPoly = convexHull2D([...pJ, ...pK])
      const bb = polyBounds(mergedPoly)
      j.x0 = bb.x0; j.y0 = bb.y0; j.x1 = bb.x1; j.y1 = bb.y1
      j.poly = mergedPoly
      j.uncontrolled = !!j.uncontrolled && !!k.uncontrolled
      j.bend = !!j.bend && !!k.bend
      if (!j.primaryDir && k.primaryDir) j.primaryDir = k.primaryDir
      j.id = `${j.z}:${roadRoundCoord(j.x0)}:${roadRoundCoord(j.y0)}:${roadRoundCoord(j.x1)}:${roadRoundCoord(j.y1)}`
      junctions.splice(b, 1); a = -1; break
    }
  }

  // 4b. Compute phase separation threshold per controlled angled junction:
  // if any crossing arm lies >= 60° from primaryDir (e.g. 0° + 25° + 90° curved T or 25° × 115° X),
  // group arms within 45° of primaryDir into Phase A (0.707); for pure acute crossings (e.g. 0° × 25°),
  // keep a tight threshold (0.96) so the two crossing streets receive opposing phases.
  for (const j of junctions) {
    if (j.uncontrolled || !j.primaryDir) continue
    let minAbsDot = 1
    const jPoly = j.poly ?? boxPoly(j.x0, j.y0, j.x1, j.y1)
    for (const r of roads) {
      if (r.z !== j.z) continue
      const fr = roadFrame(r)
      const [p0x, p0y] = roadPoint(r, fr.width * 0.5, 0)
      const [p1x, p1y] = roadPoint(r, fr.width * 0.5, fr.length)
      if (!roadClipSegmentToPolygon(p0x, p0y, p1x, p1y, jPoly)) continue
      const absDot = Math.abs(fr.alongX * j.primaryDir[0] + fr.alongY * j.primaryDir[1])
      if (absDot < minAbsDot) minAbsDot = absDot
    }
    j.phaseThreshold = minAbsDot <= 0.5 ? 0.707 : 0.96
  }

  // 5. Cut each road's lanes against intersecting junctions.
  const incoming: number[][] = junctions.map(() => [])
  const outgoing: number[][] = junctions.map(() => [])
  for (const r of roads) {
    const fr = roadFrame(r)
    const { lanes, laneWidth, width, roadside, shoulder, carriageStart } = roadLayout(r)
    const trim = roadTrimBounds(r, roads)
    const laneMin = trim.lo
    const laneMax = trim.hi
    const emitAngledLane = (
      lane: number,
      across: number,
      sign: number,
      laneKind: 'motor' | 'bike',
      outerLane: boolean,
      innerFastLane: boolean,
      lanesPerDir: number,
    ) => {
      const dir: [number, number] = [fr.alongX * sign, fr.alongY * sign]
      const cuts: Array<{ lo: number; hi: number; index: number }> = []
      const rayStart = roadPoint(r, across, 0)
      const rayEnd = roadPoint(r, across, fr.length)
      for (let index = 0; index < junctions.length; index++) {
        const j = junctions[index]!
        if (j.z !== r.z) continue
        if (j.bend && j.center) {
          const atFrom = Math.hypot(fr.from[0] - j.center[0], fr.from[1] - j.center[1]) < 0.15
          const atTo = Math.hypot(fr.to[0] - j.center[0], fr.to[1] - j.center[1]) < 0.15
          if (!atFrom && !atTo) continue
          const nodeAlong = roadLocalCoords(fr, j.center[0], j.center[1])[1]
          const cut = j.bendCut ?? (fr.width * 0.5)
          const lo = Math.max(laneMin, nodeAlong - cut)
          const hi = Math.min(laneMax, nodeAlong + cut)
          if (hi > lo + 1e-4) cuts.push({ lo, hi, index })
          continue
        }
        const poly = j.poly ?? boxPoly(j.x0, j.y0, j.x1, j.y1)
        const clipped = roadClipSegmentToPolygon(rayStart[0], rayStart[1], rayEnd[0], rayEnd[1], poly)
        if (!clipped) continue
        const lo = Math.max(laneMin, clipped[0] * fr.length)
        const hi = Math.min(laneMax, clipped[1] * fr.length)
        if (hi > lo + 1e-4) cuts.push({ lo, hi, index })
      }
      cuts.sort((a, b) => a.lo - b.lo)
      let from = laneMin, prev = -1
      const segment = (to: number, next: number) => {
        if (to - from < 0.01) return
        const start = roadPoint(r, across, sign > 0 ? from : to)
        const end = roadPoint(r, across, sign > 0 ? to : from)
        const targetJ = next >= 0 && sign > 0 ? next : prev >= 0 && sign < 0 ? prev : -1
        const phaseJ = targetJ >= 0 ? targetJ : (prev >= 0 ? prev : next)
        let phaseAxis = fr.acrossX
        if (phaseJ >= 0) {
          const tj = junctions[phaseJ]!
          if (!tj.uncontrolled && tj.primaryDir) {
            const dotP = Math.abs(dir[0] * tj.primaryDir[0] + dir[1] * tj.primaryDir[1])
            phaseAxis = dotP >= (tj.phaseThreshold ?? 0.96)
          }
        }
        const id = edges.length
        edges.push({ road: r, lane, sign, axis: phaseAxis, start, end, length: to - from, next: [], junction: -1, dir, laneKind, outerLane, innerFastLane, lanesPerDir })
        if (prev >= 0) (sign > 0 ? outgoing : incoming)[prev]!.push(id)
        if (next >= 0) (sign > 0 ? incoming : outgoing)[next]!.push(id)
      }
      for (const c of cuts) {
        if (c.lo > from) segment(c.lo, c.index)
        from = Math.max(from, c.hi)
        prev = c.index
      }
      segment(laneMax, -1)
    }
    for (let lane = 0; lane < lanes; lane++) {
      const across = carriageStart + (lane + 0.5) * laneWidth
      const sign = roadLaneSign(r, lane)
      const meta = motorLaneMeta(r, lane, lanes, sign, fr.rightSign)
      emitAngledLane(lane, across, sign, 'motor', meta.outerLane, meta.innerFastLane, meta.lanesPerDir)
    }
    if (roadside === 'bike-lane' && shoulder > 0 && lanes > 0) {
      const sign0 = roadLaneSign(r, 0)
      const sign1 = r.cfg.direction === 'two-way' ? roadLaneSign(r, lanes - 1) : sign0
      emitAngledLane(-1, shoulder * 0.5, sign0, 'bike', true, false, 1)
      emitAngledLane(lanes, width - shoulder * 0.5, sign1, 'bike', true, false, 1)
    }
  }

  // 6. Direct collinear joins where two straight segments touch end-to-end.
  const straights = edges.length
  for (let i = 0; i < straights; i++) {
    const e = edges[i]!
    const dE = edgeDir(e)
    for (let n = 0; n < straights; n++) {
      if (n === i) continue
      const o = edges[n]!
      if (o.road.z !== e.road.z) continue
      if ((o.laneKind ?? 'motor') !== (e.laneKind ?? 'motor')) continue
      if (Math.hypot(e.end[0] - o.start[0], e.end[1] - o.start[1]) > 0.02) continue
      const dO = edgeDir(o)
      if (dE[0] * dO[0] + dE[1] * dO[1] > 0.999) e.next.push(n)
    }
  }

  // 7. Connect incoming → outgoing lanes across each junction with smooth Bézier arcs.
  junctions.forEach((junction, j) => {
    const motorIn = incoming[j]!.filter(n => (edges[n]!.laneKind ?? 'motor') === 'motor')
    const motorOut = outgoing[j]!.filter(n => (edges[n]!.laneKind ?? 'motor') === 'motor')
    for (const i of motorIn) {
      const a = edges[i]!
      const dA = edgeDir(a)
      const fA = roadFrame(a.road)
      const laneOrderA = fA.rightSign * a.sign
      const approach = motorIn
        .filter(n => edges[n]!.road.id === a.road.id && edges[n]!.sign === a.sign)
        .sort((l, r) => (edges[l]!.lane - edges[r]!.lane) * laneOrderA)
      const destinations = new Map<RoadTurn, number[]>()
      for (const o of motorOut) {
        const b = edges[o]!
        if (junction.bend && b.road.id === a.road.id) continue
        const dB = edgeDir(b)
        const turn: RoadTurn | null = junction.bend
          ? 'straight'
          : roadTurn2D(dA[0], dA[1], dB[0], dB[1])
        if (!turn) continue
        const list = destinations.get(turn) ?? []
        list.push(o)
        destinations.set(turn, list)
      }
      const index = approach.indexOf(i)
      const permitted = roadLaneMovements(index, approach.length, [...destinations.keys()])
      if (!junction.uncontrolled && permitted.length > 0) {
        const green = ROAD_SIGNAL_GREEN + (roadLayout(a.road).lanes - 2) * 4
        const key = a.axis ? 'verticalGreen' : 'horizontalGreen'
        junction[key] = Math.max(junction[key], green)
      }
      for (const turn of permitted) {
        const list = destinations.get(turn)!
        list.sort((l, r) => {
          const el = edges[l]!, er = edges[r]!
          return (el.lane - er.lane) * (roadFrame(el.road).rightSign * el.sign)
        })
        const target = turn === 'left' ? 0
          : turn === 'right' ? list.length - 1
          : Math.min(list.length - 1, Math.floor((index + 0.5) * list.length / approach.length))
        const o = list[target]!
        const b = edges[o]!
        if (near(a.end, b.start)) { a.next.push(o); continue }
        const dB = edgeDir(b)
        const control = rayRayControl(a.end, dA, b.start, dB)
        const connector: RoadEdge = {
          road: a.road, lane: a.lane, sign: a.sign, axis: a.axis,
          start: a.end, end: b.start, control, length: 0, next: [o], junction: j, dir: dA,
          laneKind: 'motor', outerLane: a.outerLane, innerFastLane: a.innerFastLane, lanesPerDir: a.lanesPerDir,
        }
        let prev = connector.start
        for (let s = 1; s <= 16; s++) {
          const p = roadEdgePoint(connector, s / 16)
          connector.length += Math.hypot(p[0] - prev[0], p[1] - prev[1])
          prev = p
        }
        a.next.push(edges.length)
        edges.push(connector)
      }
    }
    // Dedicated bike-lane connectors across angled bends & junctions.
    const bikeIn = incoming[j]!.filter(n => edges[n]!.laneKind === 'bike')
    const bikeOut = outgoing[j]!.filter(n => edges[n]!.laneKind === 'bike')
    for (const i of bikeIn) {
      const a = edges[i]!
      const dA = edgeDir(a)
      const destinations = new Map<RoadTurn, number[]>()
      for (const o of bikeOut) {
        const b = edges[o]!
        if (junction.bend && b.road.id === a.road.id) continue
        const dB = edgeDir(b)
        const turn: RoadTurn | null = junction.bend ? 'straight' : roadTurn2D(dA[0], dA[1], dB[0], dB[1])
        if (!turn) continue
        const list = destinations.get(turn) ?? []
        list.push(o)
        destinations.set(turn, list)
      }
      const preferred: RoadTurn[] = []
      if (destinations.has('straight')) preferred.push('straight')
      if (destinations.has('right')) preferred.push('right')
      if (!preferred.length && destinations.has('left')) preferred.push('left')
      for (const turn of preferred) {
        const list = destinations.get(turn)!
        list.sort((l, r) =>
          Math.hypot(a.end[0] - edges[l]!.start[0], a.end[1] - edges[l]!.start[1]) -
          Math.hypot(a.end[0] - edges[r]!.start[0], a.end[1] - edges[r]!.start[1]),
        )
        const o = list[0]!
        const b = edges[o]!
        if (near(a.end, b.start)) { a.next.push(o); continue }
        const dB = edgeDir(b)
        const control = rayRayControl(a.end, dA, b.start, dB)
        const connector: RoadEdge = {
          road: a.road, lane: a.lane, sign: a.sign, axis: a.axis,
          start: a.end, end: b.start, control, length: 0, next: [o], junction: j, dir: dA,
          laneKind: 'bike', outerLane: true, innerFastLane: false, lanesPerDir: 1,
        }
        let prev = connector.start
        for (let s = 1; s <= 16; s++) {
          const p = roadEdgePoint(connector, s / 16)
          connector.length += Math.hypot(p[0] - prev[0], p[1] - prev[1])
          prev = p
        }
        a.next.push(edges.length)
        edges.push(connector)
      }
    }
  })

  const reached = new Set(edges.flatMap(e => e.next))
  const departures = new Set(outgoing.flat())
  const network: RoadNetwork = {
    roads, junctions, edges,
    entries: edges.flatMap((e, i) => e.junction < 0 && !reached.has(i) && !departures.has(i) ? [i] : []),
  }
  cache.set(modules, network); recentNetworks.set(signature, network)
  if (recentNetworks.size > ROAD_NETWORK_CACHE_LIMIT) recentNetworks.delete(recentNetworks.keys().next().value!)
  return network
}
export interface RoadJunctionSide {
  junction: number
  road: string
  axis: boolean
  out: number
  boundary: number
  /** Local along-road coordinate of the junction boundary (for arbitrary-angle roads). */
  boundaryLocal?: number
}
/** One side of a junction per street, whether traffic arrives along it or only leaves
 * by it: an intersection crosses every street it meets, one-way or two-way. Stop lines
 * and signal poles stay on arrivals, because those really do face one direction of
 * travel, and a lane merge is not an intersection at all (§4.1/§9.5). */
export function roadJunctionSides(network: RoadNetwork): RoadJunctionSide[] {
  const sides: RoadJunctionSide[] = [], seen = new Set<string>()
  const add = (junction: number, edge: RoadEdge, arriving: boolean) => {
    const out = arriving ? -edge.sign : edge.sign
    const f = roadFrame(edge.road)
    const pt = arriving ? edge.end : edge.start
    const localAlong = roadLocalCoords(f, pt[0], pt[1])[1]
    const key = `${junction}:${edge.road.id}:${out}`
    const existing = sides.find(s => `${s.junction}:${s.road}:${s.out}` === key)
    if (existing) {
      if (arriving) existing.axis = edge.axis
      // On oblique/angled intersections, push the crosswalk boundary cleanly outside the outermost lane.
      if ((!f.aligned || network.junctions[junction]?.poly) && existing.boundaryLocal !== undefined) {
        const farther = out > 0 ? Math.max(existing.boundaryLocal, localAlong) : Math.min(existing.boundaryLocal, localAlong)
        existing.boundaryLocal = farther
      }
      return
    }
    seen.add(key)
    sides.push({
      junction,
      road: edge.road.id,
      axis: edge.axis,
      out,
      boundary: arriving ? (f.acrossX ? edge.end[1] : edge.end[0]) : (f.acrossX ? edge.start[1] : edge.start[0]),
      boundaryLocal: localAlong,
    })
  }
  for (const edge of network.edges) {
    if (edge.laneKind === 'bike') continue
    if (edge.junction >= 0) {
      if (edge.next.length) add(edge.junction, network.edges[edge.next[0]], false)
      continue
    }
    for (const next of edge.next) {
      const connector = network.edges[next]
      if (connector.junction >= 0) add(connector.junction, edge, true)
    }
  }
  return sides
}

/** Read the actual connectors, so painted permissions cannot disagree with cars. */
export function roadEdgeMovements(network: RoadNetwork, edge: RoadEdge): RoadTurn[] {
  const result=new Set<RoadTurn>()
  const dIn = edgeDir(edge)
  for(const n of edge.next) {
    const connector=network.edges[n]
    const exit=connector.junction>=0?network.edges[connector.next[0]]:connector
    const dOut = edgeDir(exit)
    const turn = (edge.dir || exit.dir)
      ? roadTurn2D(dIn[0], dIn[1], dOut[0], dOut[1])
      : roadTurn(edge.axis, edge.sign, exit.axis, exit.sign)
    if(turn) result.add(turn)
  }
  return [...result]
}
export function roadEdgePoint(e:RoadEdge,t:number):Point {
  const u=1-t,c=e.control
  return c?[u*u*e.start[0]+2*u*t*c[0]+t*t*e.end[0],u*u*e.start[1]+2*u*t*c[1]+t*t*e.end[1]]:[e.start[0]+(e.end[0]-e.start[0])*t,e.start[1]+(e.end[1]-e.start[1])*t]
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) cache.delete(modules)
})
