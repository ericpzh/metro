import { counterVariant } from './counters.ts'
import { edgeDecorCurtainOffset } from './placement.ts'
import { EDGE_KIND, cellKey, type StationGraph } from './station.ts'
import { rotateLocal } from './track.ts'
import type { Module, StationData } from './types.ts'
import { ZONE_INDEX } from './zones.ts'

export type StaffRole = 'security' | 'ticketing' | 'driver' | 'store' | 'office' | 'mechanic' | 'cleaner'
export type StaffTask = 'screeningDesk' | 'scanner' | 'detector' | 'ticketBooth' | 'helpDesk' |
  'checkout' | 'counter' | 'office' | 'cabinet' | 'inspection'
export interface StaffPoint { x: number; y: number; z: number; yaw: number; serviceWalk?: number; doorKey?: string }
export interface StaffPost extends StaffPoint {
  id: string
  role: StaffRole
  task?: StaffTask
  seated?: boolean
  patrol?: StaffPoint[]
}

const DESKS_PER_EMPLOYEE = 4
const BINS_PER_CLEANER = 20
const CARDINAL = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const

function localPoint(mod: Module, u: number, v: number, yaw: number, rot = mod.rot ?? 0): StaffPoint {
  const [dx, dy] = rotateLocal(rot, u, v)
  return { x: mod.x + .5 + dx, y: mod.y + .5 + dy, z: mod.z + 1, yaw: yaw + rot * Math.PI / 2 }
}

function pointAt(graph: StationGraph, node: number, yaw = 0): StaffPoint {
  return { x: graph.nodeX[node], y: graph.nodeY[node], z: graph.nodeZ[node], yaw }
}

function pointKey(point: StaffPoint): string {
  return cellKey(Math.floor(point.x), Math.floor(point.y), point.z - 1)
}

function byLocation(a: Module, b: Module): number {
  return a.z - b.z || a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : Number(a.id !== b.id))
}

/** Bins and office desks can change while the passenger walk graph stays valid. */
export function staffChangedOnCosmeticEdit(before: StationData, after: StationData): boolean {
  const equipment = (data: StationData) => data.modules.filter(m => m.type === 'bin' || m.type === 'desk')
  return JSON.stringify(equipment(before)) !== JSON.stringify(equipment(after))
}

/** Build fixed jobs from committed equipment. Passenger trips and RNG are independent. */
export function stationStaff(data: StationData, graph: StationGraph): StaffPost[] {
  const posts: StaffPost[] = []
  const modules = data.modules.filter(m => m.type === 'desk' || m.type === 'booth' || m.type === 'checkout' ||
    m.type === 'bin' || m.type === 'xray-scanner' || m.type === 'metal-detector' || m.type === 'electrical-cabinet')
    .sort(byLocation)
  const rooms = new Map<string, string>()
  const officeCells = new Map(data.cells.filter(c => c.fill === 'solid' && c.room === 'office')
    .map(c => [cellKey(c.x, c.y, c.z), c]))
  for (const [key, cell] of officeCells) {
    if (rooms.has(key)) continue
    const queue = [cell]
    rooms.set(key, key)
    for (const c of queue) for (const [dx, dy] of CARDINAL) {
      const next = cellKey(c.x + dx, c.y + dy, c.z), neighbour = officeCells.get(next)
      if (neighbour && !rooms.has(next)) {
        rooms.set(next, key)
        queue.push(neighbour)
      }
    }
  }
  for (const m of data.modules) if (m.type === 'shop' && m.cfg.kind === 'office') {
    for (let y = m.y; y < m.y + m.h; y++) for (let x = m.x; x < m.x + m.w; x++) {
      const key = cellKey(x, y, m.z)
      if (!rooms.has(key)) rooms.set(key, m.id)
    }
  }
  const desks = new Map<string, Extract<Module, { type: 'desk' }>[]>()
  const screening: Array<{ base: Module; scanner?: Module; detector?: true }> = []
  const occupied = new Set<string>()
  const bins: Extract<Module, { type: 'bin' }>[] = []
  const cabinets = new Map<number, StaffPost>()
  const add = (m: Module, role: StaffRole, task: StaffTask, point: StaffPoint, seated = false): void => {
    posts.push({ id: m.id, role, task, ...point, seated })
  }
  for (const m of modules) {
    if (m.type === 'desk' && m.cfg.variant === 'screening') {
      add(m, 'security', 'screeningDesk', localPoint(m, 1.34, -.267, Math.PI / 2), true)
      screening.push({ base: m })
    } else if (m.type === 'desk') {
      occupied.add(cellKey(m.x, m.y, m.z))
      const room = rooms.get(cellKey(m.x, m.y, m.z)) ?? `open:${m.z}`
      const group = desks.get(room) ?? []
      group.push(m)
      desks.set(room, group)
    } else if (m.type === 'booth') {
      const rot = m.cfg.front ?? 0
      const depth = rot % 2 ? m.w : m.h, width = rot % 2 ? m.h : m.w
      const counterDepth = Math.min(.55, width / 3, depth / 3)
      const [dx, dy] = rotateLocal(rot, 0, Math.min(depth - counterDepth - .18, counterDepth + .33) - depth / 2)
      add(m, 'ticketing', m.cfg.kind === 'info' ? 'helpDesk' : 'ticketBooth', {
        x: m.x + m.w / 2 + dx, y: m.y + m.h / 2 + dy, z: m.z + 1, yaw: (rot - 1) * Math.PI / 2,
      })
    } else if (m.type === 'checkout') {
      const variant = counterVariant(m.cfg.variant)
      // The register stays in the first bay as the counter is extended.
      add(m, 'store', variant === 'checkout' ? 'checkout' : 'counter',
        localPoint(m, variant.startsWith('cafe') ? -.12 : 0, .70, -Math.PI / 2))
    } else if (m.type === 'bin') {
      bins.push(m)
      occupied.add(cellKey(m.x, m.y, m.z))
    } else if (m.type === 'electrical-cabinet') {
      const point = localPoint(m, 1, -.88, Math.PI / 2)
      const node = graph.nodeIndex.get(pointKey(point))
      if (node !== undefined && graph.nodeZone[node] === ZONE_INDEX.restricted) {
        cabinets.set(node, { id: m.id, role: 'mechanic', task: 'cabinet', ...point })
      }
    }
  }
  for (const group of desks.values()) {
    // The middle desk of each group of four spreads staff along the room.
    for (let start = 0; start < group.length; start += DESKS_PER_EMPLOYEE) {
      const desk = group[start + Math.floor((Math.min(DESKS_PER_EMPLOYEE, group.length - start) - 1) / 2)]
      add(desk, 'office', 'office', localPoint(desk, 0, -.265, Math.PI / 2), true)
    }
  }
  for (const post of posts) occupied.add(pointKey(post))
  // A screening desk can service one scanner and one detector. Match scanners
  // first so a lane built without a desk still has a single crew member.
  for (const type of ['xray-scanner', 'metal-detector'] as const) {
    const isScanner = type === 'xray-scanner'
    for (const m of modules) {
      if (m.type !== type) continue
      let nearest: typeof screening[number] | undefined, nearestDistance = Infinity
      for (const lane of screening) {
        if (lane.base.z !== m.z || (isScanner ? lane.scanner : lane.detector)) continue
        const anchor = lane.scanner ?? lane.base
        const distance = Math.hypot(anchor.x - m.x, anchor.y - m.y)
        if (distance <= 3 && distance < nearestDistance) {
          nearest = lane
          nearestDistance = distance
        }
      }
      if (nearest) {
        if (isScanner) nearest.scanner = m
        else nearest.detector = true
        continue
      }
      // Prefer exposed conveyor ends. A worker beside the hood can still guide passengers.
      const candidates = (isScanner ? [2, 0, 1] : [0]).flatMap(bay => [1, -1].map(side => ({
        point: localPoint(m, isScanner ? bay : side, isScanner ? side * .84 : 0,
          isScanner ? -side * Math.PI / 2 : (side > 0 ? Math.PI : 0)),
        task: isScanner && bay !== 1 ? 'scanner' as const : 'detector' as const,
      })))
      const post = candidates.find(({ point }) => {
        const key = pointKey(point)
        return graph.nodeIndex.has(key) && !occupied.has(key)
      })
      if (!post) continue
      add(m, 'security', post.task, post.point)
      occupied.add(pointKey(post.point))
      screening.push(isScanner ? { base: m, scanner: m } : { base: m, detector: true })
    }
  }
  if (data.cells.some(c => c.zone === 'restricted')) addMechanics(graph, posts, occupied, cabinets)
  for (const post of posts) occupied.add(pointKey(post))
  if (bins.length) addCleaners(data, graph, bins, posts, occupied)
  return posts
}

function walkNeighbours(graph: StationGraph, node: number, accept: (next: number) => void): void {
  for (let edge = graph.adjStart[node]; edge < graph.adjStart[node + 1]; edge++) {
    const next = graph.adjTo[edge]
    if (graph.adjKind[edge] === EDGE_KIND.walk && graph.nodeZ[next] === graph.nodeZ[node]) accept(next)
  }
}

function staffPatrolNeighbours(graph: StationGraph, node: number, accept: (next: number) => void): void {
  walkNeighbours(graph, node, accept)
  for (const { to } of graph.staffDoorLinks.get(node) ?? []) accept(to)
}

function addMechanics(graph: StationGraph, posts: StaffPost[], occupied: Set<string>, cabinets: Map<number, StaffPost>): void {
  const visited = new Uint8Array(graph.nodeCount)
  for (let node = 0; node < graph.nodeCount; node++) {
    if (visited[node] || graph.nodeZone[node] !== ZONE_INDEX.restricted) continue
    const queue = [node]
    visited[node] = 1
    for (const next of queue) walkNeighbours(graph, next, neighbour => {
      if (!visited[neighbour] && graph.nodeZone[neighbour] === ZONE_INDEX.restricted) {
        visited[neighbour] = 1
        queue.push(neighbour)
      }
    })
    const available = queue.filter(node => !occupied.has(graph.nodeKey[node]))
    if (!available.length) continue
    const cabinetNode = available.find(node => cabinets.has(node))
    const position = pointAt(graph, available[Math.floor(available.length / 2)])
    posts.push(cabinetNode === undefined
      ? { id: `mechanic:${graph.nodeKey[node]}`, role: 'mechanic', task: 'inspection', ...position }
      : cabinets.get(cabinetNode)!)
  }
}

function addCleaners(
  data: StationData, graph: StationGraph, bins: Extract<Module, { type: 'bin' }>[], posts: StaffPost[], occupied: Set<string>,
): void {
  const stops = new Map<number, StaffPoint>()
  for (const bin of bins) {
    const rot = bin.rot ?? 0
    const binNode = graph.nodeIndex.get(cellKey(bin.x, bin.y, bin.z))
    const centre = localPoint(bin, 0, .5 - .436 / 2, 0)
    const [sx, sy] = edgeDecorCurtainOffset(data.modules, bin)
    centre.x += sx
    centre.y += sy
    for (const [dx, dy] of CARDINAL) {
      const point = localPoint(bin, dx, dy, 0, rot), key = pointKey(point)
      const node = graph.nodeIndex.get(key)
      if (node === undefined || occupied.has(key) || stops.has(node) || graph.serverForNode.has(node) ||
          graph.screeningDirections.has(node) || graph.nodeZone[node] === ZONE_INDEX.restricted) continue
      if (graph.staffDoorLinks.get(node)?.some(link => link.to === binNode)) continue
      point.yaw = Math.atan2(centre.y - point.y, centre.x - point.x)
      // Measure to the rim along the approach line, including the inset from the tile edge.
      const distance = Math.hypot(centre.x - point.x, centre.y - point.y)
      const [u, v] = rotateLocal(-rot, centre.x - point.x, centre.y - point.y)
      const rim = distance * Math.min(.44 / Math.abs(u), .21 / Math.abs(v))
      point.serviceWalk = Math.max(0, distance - rim - .51)
      stops.set(node, point)
      break
    }
  }
  // Find each reachable group once. Use its shared walking tree to join bin
  // stops without crossing walls, fare gates, equipment or another floor.
  const parents = new Int32Array(graph.nodeCount).fill(-1)
  const depths = new Int32Array(graph.nodeCount)
  const components: number[][] = []
  for (const node of stops.keys()) {
    if (parents[node] !== -1) continue
    const queue = [node], targets: number[] = []
    parents[node] = node
    for (const next of queue) {
      if (stops.has(next)) targets.push(next)
      staffPatrolNeighbours(graph, next, neighbour => {
        if (parents[neighbour] !== -1 || occupied.has(graph.nodeKey[neighbour]) ||
            graph.serverForNode.has(neighbour) || graph.screeningDirections.has(neighbour) ||
            graph.nodeZone[neighbour] === ZONE_INDEX.restricted) return
        parents[neighbour] = next
        depths[neighbour] = depths[next] + 1
        queue.push(neighbour)
      })
    }
    components.push(targets)
  }
  components.sort((a, b) => b.length - a.length)
  let remaining = Math.ceil(bins.length / BINS_PER_CLEANER)
  for (const targets of components) {
    for (let i = 0; i < targets.length && remaining > 0; i += BINS_PER_CLEANER, remaining--) {
      const group = targets.slice(i, i + BINS_PER_CLEANER)
      const first = group[0], patrol: StaffPoint[] = []
      for (let j = 0; j < group.length; j++) {
        const from = group[j], to = group[(j + 1) % group.length]
        patrol.push(stops.get(from)!)
        if (from === to) continue
        let a = from, b = to
        const tail: number[] = []
        while (a !== b) {
          if (depths[a] >= depths[b]) {
            a = parents[a]
            if (a !== to) patrol.push(pointAt(graph, a, NaN))
          } else {
            b = parents[b]
            if (b !== from) tail.push(b)
          }
        }
        if (tail.at(-1) === a) tail.pop()
        for (let k = tail.length - 1; k >= 0; k--) patrol.push(pointAt(graph, tail[k], NaN))
      }
      const route = patrol.map((point, i) => {
        const from = graph.nodeIndex.get(pointKey(point))!
        const to = graph.nodeIndex.get(pointKey(patrol[(i + 1) % patrol.length]))!
        const doorKey = graph.staffDoorLinks.get(from)?.find(link => link.to === to)?.key
        return doorKey === undefined ? point : { ...point, doorKey }
      })
      posts.push({ id: `cleaner:${graph.nodeKey[first]}`, role: 'cleaner', ...stops.get(first)!, patrol: route })
    }
  }
}
