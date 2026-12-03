import { counterVariant } from './counters.ts'
import { floorSpeed } from './finishes.ts'
import { virtualSolidAt } from './ground.ts'
import { edgeDecorCurtainOffset, equipmentIntersectsStaff, type ModuleBox } from './placement.ts'
import { EDGE_KIND, cellKey, type StationGraph } from './station.ts'
import { rotateLocal } from './track.ts'
import { shapeOf, shapeRectangles, type Module, type StationData } from './types.ts'
import { ZONE_INDEX } from './zones.ts'

export type StaffRole = 'security' | 'ticketing' | 'driver' | 'store' | 'office' | 'mechanic' | 'cleaner'
export type StaffTask = 'screeningDesk' | 'scanner' | 'detector' | 'ticketBooth' | 'helpDesk' |
  'checkout' | 'counter' | 'office' | 'cabinet' | 'inspection'
export const OFFICE_SHIFT_SECONDS = 30 * 60
export const MECHANIC_INSPECTION_SECONDS = 12
export interface StaffPoint { x: number; y: number; z: number; yaw: number; serviceWalk?: number; doorKey?: string; task?: StaffTask }
export interface StaffPost extends StaffPoint {
  id: string
  role: StaffRole
  seated?: boolean
  patrol?: StaffPoint[]
  staggerPatrol?: boolean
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

/** Cosmetic equipment can still occupy a work post or aisle. */
export function staffChangedOnCosmeticEdit(before: StationData, after: StationData): boolean {
  return JSON.stringify(before.modules) !== JSON.stringify(after.modules)
}

/** Build fixed jobs from committed equipment. Passenger trips and RNG are independent. */
export function stationStaff(data: StationData, graph: StationGraph): StaffPost[] {
  const posts: StaffPost[] = []
  const cells = new Map(data.cells.map(cell => [cellKey(cell.x, cell.y, cell.z), cell]))
  const hasClearance = (point: StaffPoint, own?: string, seated = false, end = point): boolean => {
    const radius = .21, height = seated ? 1.38 : 1.75
    const box: ModuleBox = { x0: Math.min(point.x, end.x) - radius, x1: Math.max(point.x, end.x) + radius,
      y0: Math.min(point.y, end.y) - radius, y1: Math.max(point.y, end.y) + radius,
      z0: point.z + .04, z1: point.z + height }
    for (let y = Math.floor(box.y0); y < box.y1; y++) for (let x = Math.floor(box.x0); x < box.x1; x++) {
      for (let z = Math.floor(box.z0); z < box.z1; z++) {
        const cell = cells.get(cellKey(x, y, z))
        if (cell?.fill === 'solid') {
          const shape = shapeOf(cell)
          if (!shape || shape.kind === 'triangle' || shapeRectangles(shape).some(part =>
            x + part.x0 < box.x1 && x + part.x1 > box.x0 && y + part.y0 < box.y1 && y + part.y1 > box.y0)) return false
        } else if (!cell && z === 0 && virtualSolidAt(data.cells, data.modules, x, y, z)) return false
      }
    }
    return !equipmentIntersectsStaff(data.modules, box, own)
  }
  const standsOnFloor = (point: StaffPoint): boolean => {
    const floor = cells.get(pointKey(point))
    return floor ? floor.fill === 'solid' && floorSpeed(floor) > 0 :
      virtualSolidAt(data.cells, data.modules, Math.floor(point.x), Math.floor(point.y), point.z - 1)
  }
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
  const add = (m: Module, role: StaffRole, task: StaffTask, point: StaffPoint, seated = false): StaffPost | undefined => {
    if (!standsOnFloor(point) || !hasClearance(point, m.id, seated)) return
    posts.push({ id: m.id, role, task, ...point, seated })
    return posts.at(-1)
  }
  for (const m of modules) {
    if (m.type === 'desk' && m.cfg.variant === 'screening') {
      if (add(m, 'security', 'screeningDesk', localPoint(m, 1.34, -.267, Math.PI / 2), true)) screening.push({ base: m })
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
      if (node !== undefined && graph.nodeZone[node] === ZONE_INDEX.restricted && hasClearance(point, m.id)) {
        cabinets.set(node, { id: m.id, role: 'mechanic', task: 'cabinet', ...point })
      }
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
        return graph.nodeIndex.has(key) && !occupied.has(key) && hasClearance(point, m.id)
      })
      if (!post) continue
      if (!add(m, 'security', post.task, post.point)) continue
      occupied.add(pointKey(post.point))
      screening.push(isScanner ? { base: m, scanner: m } : { base: m, detector: true })
    }
  }
  const aisleVerdicts = new Map<number, boolean>()
  const aisleClear = (node: number): boolean => {
    if (occupied.has(graph.nodeKey[node]) || graph.serverForNode.has(node) || graph.screeningDirections.has(node)) return false
    let clear = aisleVerdicts.get(node)
    if (clear === undefined) {
      const links = graph.staffDoorLinks.get(node)
      const door = links?.map(link => link.key).find(key => placedDoors.has(key))
      clear = hasClearance(pointAt(graph, node), door)
      aisleVerdicts.set(node, clear)
    }
    return clear
  }
  const placedDoors = new Set(data.modules.filter(mod => mod.type === 'door').map(mod => mod.id))
  for (const [room, group] of desks) {
    for (let start = 0; start < group.length; start += DESKS_PER_EMPLOYEE) {
      const assigned = group.slice(start, start + DESKS_PER_EMPLOYEE)
      const middle = Math.floor((assigned.length - 1) / 2)
      const available = [...assigned.slice(middle), ...assigned.slice(0, middle)].flatMap(desk => {
        const point = localPoint(desk, 0, -.265, Math.PI / 2)
        if (!standsOnFloor(point) || !hasClearance(point, desk.id, true)) return []
        const aisle = localPoint(desk, 0, -1, 0)
        const node = graph.nodeIndex.get(pointKey(aisle))
        const seat = graph.nodeIndex.get(pointKey(point))
        let reachable = false
        if (seat !== undefined) walkNeighbours(graph, seat, next => { if (next === node) reachable = true })
        return [{ desk, point: { ...point, task: 'office' as const }, node: node !== undefined && reachable && aisleClear(node) &&
          hasClearance(point, desk.id, false, aisle) ? node : undefined }]
      })
      const first = available[0]
      if (!first) continue
      const post = add(first.desk, 'office', 'office', first.point, true)!
      if (first.node === undefined || available.length < 2) continue
      const stops = available.flatMap(({ point, node }) => node === undefined ? [] : [{ point, node }])
      const access = new Set(stops.map(stop => stop.node))
      const patrol = workLoop(graph, stops, node => aisleClear(node) && (access.has(node) ||
        (room.startsWith('open:') ? graph.nodeZone[node] !== ZONE_INDEX.restricted : rooms.get(graph.nodeKey[node]) === room)), true)
      if (patrol) Object.assign(post, { patrol, staggerPatrol: true })
    }
  }
  if (data.cells.some(c => c.zone === 'restricted')) addMechanics(graph, posts, cabinets, aisleClear)
  for (const post of posts) occupied.add(pointKey(post))
  if (bins.length) addCleaners(data, graph, bins, posts, aisleClear, hasClearance)
  return posts
}

function walkNeighbours(graph: StationGraph, node: number, accept: (next: number) => void): void {
  for (let edge = graph.adjStart[node]; edge < graph.adjStart[node + 1]; edge++) {
    const next = graph.adjTo[edge]
    if (graph.adjKind[edge] === EDGE_KIND.walk && graph.nodeZ[next] === graph.nodeZ[node]) accept(next)
  }
}

function staffPatrolNeighbours(graph: StationGraph, node: number, allow: (next: number) => boolean, accept: (next: number) => void): void {
  walkNeighbours(graph, node, next => {
    if (!allow(next)) return
    const x = Math.floor(graph.nodeX[node]), y = Math.floor(graph.nodeY[node]), z = graph.nodeZ[node] - 1
    const nx = Math.floor(graph.nodeX[next]), ny = Math.floor(graph.nodeY[next])
    if (x !== nx && y !== ny) {
      const sideX = graph.nodeIndex.get(cellKey(nx, y, z)), sideY = graph.nodeIndex.get(cellKey(x, ny, z))
      if (sideX === undefined || sideY === undefined || !allow(sideX) || !allow(sideY)) return
    }
    accept(next)
  })
  for (const { to } of graph.staffDoorLinks.get(node) ?? []) if (allow(to)) accept(to)
}

type WorkStop = { node: number; point: StaffPoint }

/** A shortest staff-only walk between each pair of reachable work stops, including the return leg. */
function workLoop(graph: StationGraph, stops: WorkStop[], allow: (node: number) => boolean,
  approach: boolean): StaffPoint[] | undefined {
  if (stops.length < 2) return
  const pathBetween = (from: number, to: number): number[] | undefined => {
    const parents = new Map([[from, from]]), queue = [from]
    for (const node of queue) {
      if (parents.has(to)) break
      staffPatrolNeighbours(graph, node, allow, next => {
        if (parents.has(next)) return
        parents.set(next, node)
        queue.push(next)
      })
    }
    if (!parents.has(to)) return
    const path = [to]
    while (path.at(-1) !== from) path.push(parents.get(path.at(-1)!)!)
    return path.reverse()
  }
  const patrol: StaffPoint[] = []
  const append = (from: WorkStop, path: number[]) => {
    const doorAt = (i: number) => graph.staffDoorLinks.get(path[i])?.find(link => link.to === path[i + 1])?.key
    patrol.push(approach ? from.point : { ...from.point, doorKey: doorAt(0) })
    for (let i = approach ? 0 : 1; i < path.length - (approach ? 0 : 1); i++) {
      const node = path[i]
      patrol.push({ ...pointAt(graph, node, NaN), doorKey: doorAt(i) })
    }
  }
  const first = stops[0]
  let current = first
  for (const stop of stops.slice(1)) {
    const path = pathBetween(current.node, stop.node)
    if (!path) continue
    append(current, path)
    current = stop
  }
  if (current === first) return
  append(current, pathBetween(current.node, first.node)!)
  return patrol
}

function addMechanics(graph: StationGraph, posts: StaffPost[], cabinets: Map<number, StaffPost>, clear: (node: number) => boolean): void {
  const visited = new Uint8Array(graph.nodeCount)
  const restrictedAisle = (node: number) => graph.nodeZone[node] === ZONE_INDEX.restricted && clear(node)
  for (let node = 0; node < graph.nodeCount; node++) {
    if (visited[node] || !restrictedAisle(node)) continue
    const queue = [node]
    visited[node] = 1
    for (const next of queue) staffPatrolNeighbours(graph, next, restrictedAisle, neighbour => {
      if (!visited[neighbour]) {
        visited[neighbour] = 1
        queue.push(neighbour)
      }
    })
    const stops: WorkStop[] = queue.flatMap(node => {
      const cabinet = cabinets.get(node)
      return cabinet ? [{ node, point: cabinet }] : []
    })
    if (!stops.length) stops.push({ node, point: { ...pointAt(graph, node), task: 'inspection' } })
    let farthest = -1, inspection: number | undefined
    const home = stops[0].node
    for (const candidate of queue) {
      if (cabinets.has(candidate) || candidate === home) continue
      const distance = Math.hypot(graph.nodeX[candidate] - graph.nodeX[home], graph.nodeY[candidate] - graph.nodeY[home])
      if (distance > farthest) { farthest = distance; inspection = candidate }
    }
    if (inspection !== undefined) stops.push({ node: inspection, point: { ...pointAt(graph, inspection), task: 'inspection' } })
    const patrol = workLoop(graph, stops, restrictedAisle, false)
    const { point } = stops[0]
    posts.push({ ...point, id: cabinets.get(stops[0].node)?.id ?? `mechanic:${graph.nodeKey[node]}`,
      role: 'mechanic', patrol, staggerPatrol: true })
  }
}

function addCleaners(
  data: StationData, graph: StationGraph, bins: Extract<Module, { type: 'bin' }>[], posts: StaffPost[], aisleClear: (node: number) => boolean,
  hasClearance: (point: StaffPoint, own?: string, seated?: boolean, end?: StaffPoint) => boolean,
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
      const point = localPoint(bin, dx, dy, 0, rot)
      const node = graph.nodeIndex.get(pointKey(point))
      if (node === undefined || !aisleClear(node) || stops.has(node) || graph.nodeZone[node] === ZONE_INDEX.restricted) continue
      if (graph.staffDoorLinks.get(node)?.some(link => link.to === binNode)) continue
      point.yaw = Math.atan2(centre.y - point.y, centre.x - point.x)
      // Measure to the rim along the approach line, including the inset from the tile edge.
      const distance = Math.hypot(centre.x - point.x, centre.y - point.y)
      const [u, v] = rotateLocal(-rot, centre.x - point.x, centre.y - point.y)
      const rim = distance * Math.min(.44 / Math.abs(u), .21 / Math.abs(v))
      point.serviceWalk = Math.max(0, distance - rim - .51)
      const end = { ...point, x: point.x + Math.cos(point.yaw) * point.serviceWalk, y: point.y + Math.sin(point.yaw) * point.serviceWalk }
      if (!hasClearance(point, bin.id, false, end)) continue
      stops.set(node, point)
      break
    }
  }
  // Find each reachable group once. Use its shared walking tree to join bin
  // stops without crossing walls, fare gates, equipment or another floor.
  const parents = new Int32Array(graph.nodeCount).fill(-1)
  const depths = new Int32Array(graph.nodeCount)
  const components: number[][] = []
  const canPatrol = (node: number) => aisleClear(node) && graph.nodeZone[node] !== ZONE_INDEX.restricted
  for (const node of stops.keys()) {
    if (parents[node] !== -1) continue
    const queue = [node], targets: number[] = []
    parents[node] = node
    for (const next of queue) {
      if (stops.has(next)) targets.push(next)
      staffPatrolNeighbours(graph, next, canPatrol, neighbour => {
        if (parents[neighbour] !== -1) return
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
      posts.push({ id: `cleaner:${graph.nodeKey[first]}`, role: 'cleaner', ...stops.get(first)!, patrol: route, staggerPatrol: remaining > 1 || posts.some(post => post.role === 'cleaner') })
    }
  }
}
