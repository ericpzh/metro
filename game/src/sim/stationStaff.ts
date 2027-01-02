import { boothWorkstations } from './booths.ts'
import { counterVariant } from './counters.ts'
import { floorSpeed } from './finishes.ts'
import { floorDecorCells } from './floorDecor.ts'
import { isCompactAcUnit } from './acUnits.ts'
import { virtualSolidAt } from './ground.ts'
import { edgeDecorCurtainOffset, equipmentIntersectsStaff, type ModuleBox } from './placement.ts'
import { EDGE_KIND, cellKey, walkNodeAtWorld, type StationGraph } from './station.ts'
import { rotateLocal, trackCells } from './track.ts'
import { moduleRot } from './blockAxis.ts'
import { circleIntersectsPolygon, planEntryAt, stationPlanIndex } from './blockPlans.ts'
import { moduleAlignWorldOffset } from './moduleAlign.ts'
import { hasRoundTunnel, tunnelCells } from './tunnel.ts'
import { modulesIdentical } from './cosmeticEdit.ts'
import { diffCellArrays, firstAuthoredCell } from './solidCellIndex.ts'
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
const MACHINES_PER_MECHANIC = 20
const MACHINE_LINK_STEPS = 16
const RAIL_EXCLUSION_MARGIN = 3
const CARDINAL = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const

function localPoint(mod: Module, u: number, v: number, yaw: number, rot = mod.rot ?? 0): StaffPoint {
  const fullRot = rot + (mod.axis ?? 0) / 90
  const [ox, oy] = mod.railOffset ?? [0, 0]
  const [ax, ay] = moduleAlignWorldOffset(mod)
  const [dx, dy] = rotateLocal(fullRot, u, v)
  return { x: mod.x + .5 + ox + ax + dx, y: mod.y + .5 + oy + ay + dy, z: mod.z + 1, yaw: yaw + fullRot * Math.PI / 2 }
}

function pointAt(graph: StationGraph, node: number, yaw = 0): StaffPoint {
  return { x: graph.nodeX[node], y: graph.nodeY[node], z: graph.nodeZ[node], yaw }
}

function pointKey(point: StaffPoint): string {
  return cellKey(Math.floor(point.x), Math.floor(point.y), point.z - 1)
}

function pointNode(graph: StationGraph, point: StaffPoint): number | undefined {
  return walkNodeAtWorld(graph, point.x, point.y, point.z - 1)
}

function byLocation(a: Module, b: Module): number {
  return a.z - b.z || a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : Number(a.id !== b.id))
}

/** Cosmetic equipment can still occupy a work post or aisle. */
export function staffChangedOnCosmeticEdit(before: StationData, after: StationData): boolean {
  return !modulesIdentical(before.modules, after.modules)
}

const STAFF_RELEVANT_TYPES: ReadonlySet<Module['type']> = new Set([
  'desk', 'booth', 'checkout', 'bin', 'xray-scanner', 'metal-detector',
  'electrical-cabinet', 'ac-unit', 'door', 'shop', 'track', 'gate',
  'escalator', 'stair', 'walkway', 'lift', 'exit', 'platform-edge',
])

/**
 * True when an edit could plausibly change any staff post or patrol route.
 * Skips the full `stationStaff` BFS rebuild when a small edit touches neither
 * staff-relevant modules/zones nor any coordinate within 3 m of existing staff
 * posts or patrol waypoints (mirroring Unity `StagedStaffSkip`).
 */
export function staffAffectedByEdit(
  before: StationData,
  after: StationData,
  existing: readonly StaffPost[] | undefined,
): boolean {
  if (!existing) return true
  if (before.levelBase !== after.levelBase || before.storeyHeight !== after.storeyHeight || before.floors !== after.floors) {
    return true
  }
  const nearStaffPoint = (x: number, y: number, z: number): boolean => {
    for (let i = 0; i < existing.length; i++) {
      const p = existing[i]
      if (Math.abs((p.z - 1) - z) <= 2 && Math.abs(p.x - (x + 0.5)) <= 3 && Math.abs(p.y - (y + 0.5)) <= 3) return true
      const patrol = p.patrol
      if (patrol) {
        for (let j = 0; j < patrol.length; j++) {
          const wp = patrol[j]
          if (Math.abs((wp.z - 1) - z) <= 2 && Math.abs(wp.x - (x + 0.5)) <= 3 && Math.abs(wp.y - (y + 0.5)) <= 3) return true
        }
      }
    }
    return false
  }
  if (before.modules !== after.modules) {
    const bm = before.modules, am = after.modules
    const common = Math.min(bm.length, am.length)
    let prefix = 0, suffix = 0
    while (prefix < common && bm[prefix] === am[prefix]) prefix++
    while (suffix < common - prefix && bm[bm.length - 1 - suffix] === am[am.length - 1 - suffix]) suffix++
    const bEnd = bm.length - suffix, aEnd = am.length - suffix
    if (bEnd - prefix + (aEnd - prefix) > 64) return true
    for (let i = prefix; i < bEnd; i++) {
      const m = bm[i]
      if (STAFF_RELEVANT_TYPES.has(m.type) || nearStaffPoint(m.x, m.y, m.z)) return true
    }
    for (let i = prefix; i < aEnd; i++) {
      const m = am[i]
      if (STAFF_RELEVANT_TYPES.has(m.type) || nearStaffPoint(m.x, m.y, m.z)) return true
    }
  }
  if (before.cells !== after.cells) {
    const diff = diffCellArrays(before.cells, after.cells)
    if (!diff) return true
    for (const c of diff.removed) {
      if (c.room === 'office' || c.zone === 'restricted' || c.finish?.top === 'floor.track' || nearStaffPoint(c.x, c.y, c.z)) return true
    }
    for (const c of diff.added) {
      if (c.room === 'office' || c.zone === 'restricted' || c.finish?.top === 'floor.track' || nearStaffPoint(c.x, c.y, c.z)) return true
    }
  }
  return false
}

/** Build fixed jobs from committed equipment. Passenger trips and RNG are independent. */
export function stationStaff(data: StationData, graph: StationGraph): StaffPost[] {
  const posts: StaffPost[] = []
  const planIdx = stationPlanIndex(data.cells)
  const hasClearance = (point: StaffPoint, own?: string, seated = false, end = point, allowAutoChair = false): boolean => {
    const radius = .21, height = seated ? 1.38 : 1.75
    const box: ModuleBox = { x0: Math.min(point.x, end.x) - radius, x1: Math.max(point.x, end.x) + radius,
      y0: Math.min(point.y, end.y) - radius, y1: Math.max(point.y, end.y) + radius,
      z0: point.z + .04, z1: point.z + height }
    for (let y = Math.floor(box.y0); y < box.y1; y++) for (let x = Math.floor(box.x0); x < box.x1; x++) {
      for (let z = Math.floor(box.z0); z < box.z1; z++) {
        const cell = firstAuthoredCell(data.cells, x, y, z)
        if (cell?.fill === 'solid') {
          if (cell.plan) continue
          const shape = shapeOf(cell)
          if (!shape || shape.kind === 'triangle' || shapeRectangles(shape).some(part =>
            x + part.x0 < box.x1 && x + part.x1 > box.x0 && y + part.y0 < box.y1 && y + part.y1 > box.y0)) return false
        } else if (!cell && z === 0 && virtualSolidAt(data.cells, data.modules, x, y, z)) return false
      }
    }
    if (planIdx) {
      const mx = (point.x + end.x) * 0.5, my = (point.y + end.y) * 0.5
      const pbx0 = Math.floor(box.x0 - 0.05), pbx1 = Math.floor(box.x1 + 0.05)
      const pby0 = Math.floor(box.y0 - 0.05), pby1 = Math.floor(box.y1 + 0.05)
      for (let z = Math.floor(box.z0); z < box.z1; z++) {
        if (!planIdx.hasPlansOnLevel(z)) continue
        let anyBucket = false
        for (let bx = pbx0; bx <= pbx1 && !anyBucket; bx++) {
          for (let by = pby0; by <= pby1; by++) {
            if (planIdx.hasPlanNear(bx, by, z)) { anyBucket = true; break }
          }
        }
        if (!anyBucket) continue
        for (const entry of planIdx.entriesInBox(box.x0, box.y0, box.x1, box.y1, z)) {
          const shape = shapeOf(entry.cell)
          if (shape?.kind === 'triangle' && shape.triangle !== 'plan') continue
          for (const poly of entry.polys) {
            if (circleIntersectsPolygon(point.x, point.y, radius, poly) ||
              circleIntersectsPolygon(end.x, end.y, radius, poly) ||
              (end !== point && circleIntersectsPolygon(mx, my, radius, poly))) return false
          }
        }
      }
    }
    return !equipmentIntersectsStaff(data.modules, box, own, allowAutoChair)
  }
  const standsOnFloor = (point: StaffPoint): boolean => {
    if (planIdx) {
      const hit = planEntryAt(planIdx, point.x, point.y, point.z - 1, 1e-4)
      if (hit) return hit.cell.fill === 'solid' && floorSpeed(hit.cell) > 0
    }
    const floor = firstAuthoredCell(data.cells, Math.floor(point.x), Math.floor(point.y), point.z - 1)
    if (floor && !floor.plan) return floor.fill === 'solid' && floorSpeed(floor) > 0
    return virtualSolidAt(data.cells, data.modules, Math.floor(point.x), Math.floor(point.y), point.z - 1)
  }
  const modules = data.modules.filter(m => m.type === 'desk' || m.type === 'booth' || m.type === 'checkout' ||
    m.type === 'bin' || m.type === 'xray-scanner' || m.type === 'metal-detector' ||
    m.type === 'electrical-cabinet' || m.type === 'ac-unit')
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
  const machines = new Map<number, StaffPost>()
  const railExclusion = buildRailExclusion(data)
  const nearRail = (x: number, y: number, z: number): boolean => {
    for (const box of railExclusion) {
      if (Math.abs(box.z - z) <= 2 && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) return true
    }
    return false
  }
  const nearRailNode = (node: number): boolean =>
    nearRail(Math.floor(graph.nodeX[node]), Math.floor(graph.nodeY[node]), graph.nodeZ[node] - 1)
  const add = (m: Module, role: StaffRole, task: StaffTask, point: StaffPoint, seated = false, allowAutoChair = false): StaffPost | undefined => {
    if (!standsOnFloor(point) || !hasClearance(point, m.id, seated, point, allowAutoChair)) return
    posts.push({ id: m.id, role, task, ...point, seated })
    return posts.at(-1)
  }
  for (const m of modules) {
    if (m.type === 'desk' && m.cfg.variant === 'screening') {
      if (add(m, 'security', 'screeningDesk', localPoint(m, 1.34, -.10, Math.PI / 2), true)) screening.push({ base: m })
    } else if (m.type === 'desk') {
      occupied.add(cellKey(m.x, m.y, m.z))
      const room = rooms.get(cellKey(m.x, m.y, m.z)) ?? `open:${m.z}`
      const group = desks.get(room) ?? []
      group.push(m)
      desks.set(room, group)
    } else if (m.type === 'booth') {
      const rot = m.cfg.front ?? 0
      const depth = rot % 2 ? m.w : m.h, width = rot % 2 ? m.h : m.w
      const info = m.cfg.kind === 'info'
      const counterDepth = Math.min(.55, width / 3, depth / 3)
      const staffedBay = width >= 3 && depth >= 3
      const frontDesk = staffedBay ? boothWorkstations(info, width, depth).find(d => d.turn === 0) : undefined
      const localX = frontDesk ? frontDesk.x : 0
      const localY = frontDesk
        ? counterDepth + .43 - depth / 2
        : Math.min(depth - counterDepth - .18, counterDepth + .33) - depth / 2
      const [dx, dy] = rotateLocal(rot, localX, localY)
      add(m, 'ticketing', info ? 'helpDesk' : 'ticketBooth', {
        x: m.x + m.w / 2 + dx, y: m.y + m.h / 2 + dy, z: m.z + 1, yaw: (rot - 1) * Math.PI / 2,
      }, true, Boolean(frontDesk))
    } else if (m.type === 'checkout') {
      const variant = counterVariant(m.cfg.variant)
      // The register stays in the first bay as the counter is extended.
      add(m, 'store', variant === 'checkout' ? 'checkout' : 'counter',
        localPoint(m, variant.startsWith('cafe') ? -.12 : 0, .70, -Math.PI / 2))
    } else if (m.type === 'bin') {
      bins.push(m)
      occupied.add(cellKey(m.x, m.y, m.z))
    } else if (m.type === 'electrical-cabinet' || (m.type === 'ac-unit' && !isCompactAcUnit(m.cfg))) {
      const point = localPoint(m, 1, -.88, Math.PI / 2)
      const node = pointNode(graph, point)
      if (node !== undefined && !nearRailNode(node) &&
        !floorDecorCells(m).some(([cx, cy]) => nearRail(cx, cy, m.z)) &&
        hasClearance(point, m.id)) {
        machines.set(node, { id: m.id, role: 'mechanic', task: 'cabinet', ...point })
      }
    }
  }
  for (const post of posts) {
    const n = pointNode(graph, post)
    occupied.add(n !== undefined ? graph.nodeKey[n] : pointKey(post))
  }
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
        const n = pointNode(graph, point)
        return n !== undefined && !occupied.has(graph.nodeKey[n]) && hasClearance(point, m.id)
      })
      if (!post) continue
      if (!add(m, 'security', post.task, post.point)) continue
      const n = pointNode(graph, post.point)
      occupied.add(n !== undefined ? graph.nodeKey[n] : pointKey(post.point))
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
        const point = localPoint(desk, 0, -.10, Math.PI / 2)
        if (!standsOnFloor(point) || !hasClearance(point, desk.id, true)) return []
        const aisle = localPoint(desk, 0, -1, 0)
        const node = pointNode(graph, aisle)
        const seat = pointNode(graph, point)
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
  if (machines.size) addMechanics(graph, posts, machines, aisleClear, nearRailNode)
  for (const post of posts) {
    const n = pointNode(graph, post)
    occupied.add(n !== undefined ? graph.nodeKey[n] : pointKey(post))
  }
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
    if (!graph.planNodeIndex) {
      const x = Math.floor(graph.nodeX[node]), y = Math.floor(graph.nodeY[node]), z = graph.nodeZ[node] - 1
      const nx = Math.floor(graph.nodeX[next]), ny = Math.floor(graph.nodeY[next])
      if (x !== nx && y !== ny) {
        const sideX = graph.nodeIndex.get(cellKey(nx, y, z)), sideY = graph.nodeIndex.get(cellKey(x, ny, z))
        if (sideX === undefined || sideY === undefined || !allow(sideX) || !allow(sideY)) return
      }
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

interface RailExclusionBox { x0: number; x1: number; y0: number; y1: number; z: number }

function buildRailExclusion(data: StationData): RailExclusionBox[] {
  const boxes: RailExclusionBox[] = []
  for (const m of data.modules) {
    if (m.type !== 'track') continue
    const cells = hasRoundTunnel(m) ? tunnelCells(m) : trackCells(m)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of cells) {
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    if (x0 <= x1) {
      boxes.push({
        x0: x0 - RAIL_EXCLUSION_MARGIN, x1: x1 + RAIL_EXCLUSION_MARGIN,
        y0: y0 - RAIL_EXCLUSION_MARGIN, y1: y1 + RAIL_EXCLUSION_MARGIN,
        z: m.z,
      })
    }
  }
  for (const c of data.cells) {
    if (c.fill === 'solid' && c.finish?.top === 'floor.track') {
      boxes.push({
        x0: c.x - RAIL_EXCLUSION_MARGIN, x1: c.x + RAIL_EXCLUSION_MARGIN,
        y0: c.y - RAIL_EXCLUSION_MARGIN, y1: c.y + RAIL_EXCLUSION_MARGIN,
        z: c.z,
      })
    }
  }
  return boxes
}

function stationZoneAccessible(graph: StationGraph): Uint8Array {
  let hasExplicitStationZone = false
  for (let n = 0; n < graph.nodeCount; n++) {
    const z = graph.nodeZone[n]
    if (z === ZONE_INDEX.unpaid || z === ZONE_INDEX.paid || z === ZONE_INDEX.platform) {
      hasExplicitStationZone = true
      break
    }
  }
  const isStationZone = (z: number) => hasExplicitStationZone
    ? (z === ZONE_INDEX.unpaid || z === ZONE_INDEX.paid || z === ZONE_INDEX.platform)
    : z === ZONE_INDEX.none
  // Build reverse CSR edges so one-way escalators/gates do not hide physically connected rooms.
  const revCount = new Int32Array(graph.nodeCount)
  for (let u = 0; u < graph.nodeCount; u++) {
    for (let e = graph.adjStart[u]; e < graph.adjStart[u + 1]; e++) revCount[graph.adjTo[e]]++
  }
  const revStart = new Int32Array(graph.nodeCount + 1)
  for (let n = 0; n < graph.nodeCount; n++) revStart[n + 1] = revStart[n] + revCount[n]
  const revTo = new Int32Array(revStart[graph.nodeCount])
  const revCursor = revStart.slice()
  for (let u = 0; u < graph.nodeCount; u++) {
    for (let e = graph.adjStart[u]; e < graph.adjStart[u + 1]; e++) revTo[revCursor[graph.adjTo[e]]++] = u
  }
  const reachable = new Uint8Array(graph.nodeCount)
  const queue: number[] = []
  for (let n = 0; n < graph.nodeCount; n++) {
    if (isStationZone(graph.nodeZone[n])) {
      reachable[n] = 1
      queue.push(n)
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i]
    for (let e = graph.adjStart[n]; e < graph.adjStart[n + 1]; e++) {
      const to = graph.adjTo[e]
      if (!reachable[to]) { reachable[to] = 1; queue.push(to) }
    }
    for (let e = revStart[n]; e < revStart[n + 1]; e++) {
      const to = revTo[e]
      if (!reachable[to]) { reachable[to] = 1; queue.push(to) }
    }
    for (const { to } of graph.staffDoorLinks.get(n) ?? []) {
      if (!reachable[to]) { reachable[to] = 1; queue.push(to) }
    }
  }
  return reachable
}

function addMechanics(
  graph: StationGraph,
  posts: StaffPost[],
  machines: Map<number, StaffPost>,
  clear: (node: number) => boolean,
  nearRailNode: (node: number) => boolean,
): void {
  const accessible = stationZoneAccessible(graph)
  const mechanicAisle = (node: number) => clear(node) && !nearRailNode(node)
  const restrictedAisle = (node: number) => graph.nodeZone[node] === ZONE_INDEX.restricted && mechanicAisle(node)
  const eligible = new Map<number, StaffPost>()
  for (const [node, post] of machines) {
    if (accessible[node] && mechanicAisle(node)) eligible.set(node, post)
  }
  if (!eligible.size) return
  const claimed = new Set<number>()
  for (const seed of eligible.keys()) {
    if (claimed.has(seed)) continue
    claimed.add(seed)
    const cluster = [seed]
    const bestDist = new Map<number, number>([[seed, 0]])
    const queue = [seed]
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]
      const dist = bestDist.get(cur)!
      if (dist >= MACHINE_LINK_STEPS) continue
      staffPatrolNeighbours(graph, cur, mechanicAisle, next => {
        let nextDist = dist + 1
        if (eligible.has(next) && !claimed.has(next) && cluster.length < MACHINES_PER_MECHANIC) {
          claimed.add(next)
          cluster.push(next)
          nextDist = 0
        }
        const prev = bestDist.get(next)
        if (prev === undefined || nextDist < prev) {
          bestDist.set(next, nextDist)
          queue.push(next)
        }
      })
    }
    const stops: WorkStop[] = cluster.map(node => ({ node, point: eligible.get(node)! }))
    if (stops.length === 1 && graph.nodeZone[seed] === ZONE_INDEX.restricted) {
      const visited = new Set([seed])
      const room = [seed]
      for (const cur of room) staffPatrolNeighbours(graph, cur, restrictedAisle, next => {
        if (!visited.has(next)) { visited.add(next); room.push(next) }
      })
      let farthest = -1, inspection: number | undefined
      for (const candidate of room) {
        if (candidate === seed) continue
        const distance = Math.hypot(graph.nodeX[candidate] - graph.nodeX[seed], graph.nodeY[candidate] - graph.nodeY[seed])
        if (distance > farthest) { farthest = distance; inspection = candidate }
      }
      if (inspection !== undefined) stops.push({ node: inspection, point: { ...pointAt(graph, inspection), task: 'inspection' } })
    }
    const allRestricted = stops.every(stop => graph.nodeZone[stop.node] === ZONE_INDEX.restricted)
    const patrol = (allRestricted ? workLoop(graph, stops, restrictedAisle, false) : undefined)
      ?? workLoop(graph, stops, mechanicAisle, false)
    const first = eligible.get(stops[0].node)!
    posts.push({ ...first, role: 'mechanic', patrol, staggerPatrol: true })
  }
}

function addCleaners(
  data: StationData, graph: StationGraph, bins: Extract<Module, { type: 'bin' }>[], posts: StaffPost[], aisleClear: (node: number) => boolean,
  hasClearance: (point: StaffPoint, own?: string, seated?: boolean, end?: StaffPoint) => boolean,
): void {
  const stops = new Map<number, StaffPoint>()
  for (const bin of bins) {
    const rot = bin.rot ?? 0
    const fullRot = moduleRot(bin)
    const binNode = graph.nodeIndex.get(cellKey(bin.x, bin.y, bin.z))
    const centre = localPoint(bin, 0, .5 - .436 / 2, 0)
    const [sx, sy] = edgeDecorCurtainOffset(data.modules, bin)
    centre.x += sx
    centre.y += sy
    for (const [dx, dy] of CARDINAL) {
      const point = localPoint(bin, dx, dy, 0, rot)
      const node = pointNode(graph, point)
      if (node === undefined || !aisleClear(node) || stops.has(node) || graph.nodeZone[node] === ZONE_INDEX.restricted) continue
      if (graph.staffDoorLinks.get(node)?.some(link => link.to === binNode)) continue
      point.yaw = Math.atan2(centre.y - point.y, centre.x - point.x)
      // Measure to the rim along the approach line, including the inset from the tile edge.
      const distance = Math.hypot(centre.x - point.x, centre.y - point.y)
      const [u, v] = rotateLocal(-fullRot, centre.x - point.x, centre.y - point.y)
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
        const from = pointNode(graph, point)!
        const to = pointNode(graph, patrol[(i + 1) % patrol.length])!
        const doorKey = graph.staffDoorLinks.get(from)?.find(link => link.to === to)?.key
        return doorKey === undefined ? point : { ...point, doorKey }
      })
      posts.push({ id: `cleaner:${graph.nodeKey[first]}`, role: 'cleaner', ...stops.get(first)!, patrol: route, staggerPatrol: remaining > 1 || posts.some(post => post.role === 'cleaner') })
    }
  }
}
