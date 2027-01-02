import { STOREY_HEIGHT } from '../sim/constants.ts'
import { floorBand, floorHeightAt, type FloorDef } from '../sim/floors.ts'
import type { Cell, Module, StationData } from '../sim/types.ts'
import { isWallBlock, packKey, shapeOf } from '../sim/types.ts'
import { hangCeilingLocal, isCeilingHung, isWallMounted, moduleEnvelope, moduleFootprint } from '../sim/placement.ts'
import { lightCeilingZ } from '../sim/lights.ts'
import { ventCeilingZ } from '../sim/vents.ts'
import { GROUND_Z } from '../sim/ground.ts'
import { hasRoundTunnel, tunnelCells, TUNNEL_BOTTOM, TUNNEL_TOP } from '../sim/tunnel.ts'
import { isFullStoreyColumn } from '../sim/wallDef.ts'
import { axisStep, moduleAxisDegrees, orientedModuleCell, orientedModulePoint } from '../sim/blockAxis.ts'

/**
 * Resolved local ceiling heights for exploded presentation documents.
 * Exploded trays strip ceiling slabs and translate upper storeys apart, so
 * ceiling-hung builders read the mount computed from the unexploded source.
 */
const explodedCeilingMounts = new WeakMap<StationData, ReadonlyMap<string, number>>()

/** Return the source-resolved ceiling local height for an exploded module, if present. */
export function explodedCeilingLocal(data: StationData, moduleId: string): number | undefined {
  return explodedCeilingMounts.get(data)?.get(moduleId)
}

const hiddenTypes = new Set(['roof', 'road', 'sidewalk', 'lawn', 'tree', 'traffic-light', 'street-lamp'])
export function isExplodedStructure(module: Module): boolean {
  return structureTypes.has(module.type) || module.type === 'pillar'
}

const structureTypes = new Set(['exit', 'stair', 'escalator', 'walkway', 'lift', 'track', 'platform-edge', 'shop', 'retail', 'booth'])
const ceiling = (c: Cell): boolean => !!c.tags?.some(t => t === 'suspended-ceiling' || t === 'opening-ceiling')

/** Try cardinal and diagonal translations against tiles, including concave and oriented plans. */
function packFloors(plans: ReadonlyArray<ReadonlyArray<{x:number;y:number}>>, preferred: readonly [number,number], allowDiagonal = false):
  {direction: readonly [number,number]; shifts:number[]} {
  let best: {direction: readonly [number,number]; shifts:number[]; score:number} | undefined
  const concave = allowDiagonal || plans.some(plan => {
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for (const p of plan) {x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);y0=Math.min(y0,p.y);y1=Math.max(y1,p.y)}
    return plan.length > 0 && plan.length < (x1-x0+1)*(y1-y0+1)*0.7
  })
  // Rectangular platforms retain their familiar short-axis alignment. Under the
  // +x/-1.2y isometric eye, [-1, 1] stacks higher storeys upward away from the
  // camera, whereas [1, -1] moves them downward into lower trays.
  const candidates: ReadonlyArray<readonly [number,number]> = concave ?
    [preferred, [preferred[1],preferred[0]], [1,1], [-1,1]] : [preferred]
  for (const direction of candidates) {
    // Pair integer coordinates without allocating a string for every collision probe.
    // Station coordinates and their tray shifts are far inside the exact integer range.
    const key = (x:number,y:number):number | string => Number.isInteger(x) && Number.isInteger(y) &&
      Math.abs(x) < 1048576 && Math.abs(y) < 2147483648 ? x * 4294967296 + y : `${x},${y}`
    const [dx,dy] = direction, occupied = new Set<number | string>(), shifts:number[] = []
    let previous = 0, edge = -Infinity, x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for (const plan of plans) {
      let offset = previous
      if (occupied.size && plan.length) {
        let near = Infinity
        for (const p of plan) near = Math.min(near, dx*p.x+dy*p.y)
        const stop = Math.max(offset, Math.ceil((edge-near+1)/(dx*dx+dy*dy)))
        for (;offset<=stop;offset++) {
          if (!plan.some(p=>occupied.has(key(p.x+dx*offset,p.y+dy*offset)))) break
        }
      }
      shifts.push(offset)
      previous = offset
      for (const p of plan) {
        const x=p.x+dx*offset, y=p.y+dy*offset
        occupied.add(key(x,y))
        edge=Math.max(edge,dx*x+dy*y)
        // Screen-space extents for the viewer's +x/-1.2y isometric eye.
        const sx=1.2*x+y, sy=-x+1.2*y
        x0=Math.min(x0,sx);x1=Math.max(x1,sx)
        y0=Math.min(y0,sy);y1=Math.max(y1,sy)
      }
    }
    const score=(x1-x0+2.2)*(y1-y0+2.2)
    if (!best || score < best.score - 1e-6) best={direction,shifts,score}
  }
  return best!
}

/** A disposable presentation document. Never install this in the editor or worker. */
export function explodedView(data: StationData): { data: StationData; frontWalls: Cell[]; levels: number[]; offsets: ReadonlyMap<number, number>; direction: readonly [number, number] } {
  const base = data.levelBase ?? 0
  const floorDefs = data.floors
  const band = (z: number): number => floorBand(z, floorDefs, base, STOREY_HEIGHT)
  const bandH = (z: number): number => floorHeightAt(z, floorDefs, base, STOREY_HEIGHT)
  const solidKeys = new Set(data.cells.filter(c => c.fill === 'solid').map(c => packKey(c.x,c.y,c.z)))
  // A 2 x 2 core of three consecutive plain courses distinguishes solid infill
  // from separate floor/ceiling plates and thin walls (including untagged ones).
  // A storey through concrete must not be hollowed by the room cutaway.
  const plainCourses = new Map<number, Set<number>>()
  const plainAxis = new Map<number, number>()
  const columns: Cell[] = []
  for (const c of data.cells) if (c.fill === 'solid' && c.z < GROUND_Z && !ceiling(c) && !isWallBlock(c) && !shapeOf(c)) {
    const z = band(c.z), key = packKey(c.x,c.y,z)
    let set = plainCourses.get(key)
    if (!set) { set = new Set<number>(); plainCourses.set(key, set); columns.push(c) }
    set.add(c.z - z)
    if (c.axis && !plainAxis.has(key)) plainAxis.set(key, c.axis)
  }
  const hasThreeShared = (sets: ReadonlyArray<Set<number> | undefined>): boolean => {
    const first = sets[0]
    if (!first || first.size < 3) return false
    for (const d of first) {
      let ok = true
      for (let k = 0; k < 3 && ok; k++) {
        for (let s = 0; s < sets.length; s++) {
          if (!sets[s]?.has(d + k)) { ok = false; break }
        }
      }
      if (ok) return true
    }
    return false
  }
  const infillColumns = new Set<number>()
  const infillQueue: Array<{x:number;y:number;z:number}> = []
  const retainInfill = (x:number,y:number,z:number): void => {
    const key = packKey(x,y,z)
    if (infillColumns.has(key)) return
    infillColumns.add(key)
    infillQueue.push({x,y,z})
  }
  const step4 = (x: number, y: number, z: number, axis: number | undefined): Array<[number, number]> =>
    axis
      ? [
          axisStep(x, y, z, axis, 1, 0),
          axisStep(x, y, z, axis, -1, 0),
          axisStep(x, y, z, axis, 0, 1),
          axisStep(x, y, z, axis, 0, -1),
        ]
      : [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]
  for (const c of columns) {
    const z = band(c.z), axis = plainAxis.get(packKey(c.x, c.y, z)) ?? 0
    const [x10, y10] = axis ? axisStep(c.x, c.y, z, axis, 1, 0) : [c.x + 1, c.y]
    const [x01, y01] = axis ? axisStep(c.x, c.y, z, axis, 0, 1) : [c.x, c.y + 1]
    const [x11, y11] = axis ? axisStep(c.x, c.y, z, axis, 1, 1) : [c.x + 1, c.y + 1]
    const coords: Array<[number, number]> = [[c.x, c.y], [x10, y10], [x01, y01], [x11, y11]]
    if (hasThreeShared(coords.map(([cx, cy]) => plainCourses.get(packKey(cx, cy, z))))) {
      for (const [cx, cy] of coords) retainInfill(cx, cy, z)
    }
  }
  // Keep thin remnants between cores around shaft notches. Requiring two
  // retained neighbours prevents a thin wall branching off a mass (or a roof
  // ring attached at its corner) from inheriting the infill exemption.
  for (let i=0;i<infillQueue.length;i++) {
    const c = infillQueue[i]
    const cAxis = plainAxis.get(packKey(c.x, c.y, c.z)) ?? 0
    for (const [x,y] of step4(c.x, c.y, c.z, cAxis)) {
      const key = packKey(x,y,c.z)
      if (infillColumns.has(key)) continue
      const own = plainCourses.get(key)
      if (!own || own.size < 3) continue
      let neighbours = 0
      for (const [nx,ny] of step4(x, y, c.z, plainAxis.get(key) ?? cAxis)) {
        const neighbour = packKey(nx,ny,c.z)
        if (infillColumns.has(neighbour) && hasThreeShared([own, plainCourses.get(neighbour)])) neighbours++
      }
      if (neighbours >= 2) retainInfill(x,y,c.z)
    }
  }
  const infill = (c: Cell): boolean => c.z < GROUND_Z && infillColumns.has(packKey(c.x,c.y,band(c.z))) && !ceiling(c) && !shapeOf(c)
  // Authored station rooms can share the street's height. Their semantic floor
  // labels distinguish usable interiors from outdoor paving and bridge piers.
  const groundRooms = new Set(data.cells.filter(c => c.fill === 'solid' && c.z === GROUND_Z && !ceiling(c) &&
    (c.room || ['paid','unpaid','platform','restricted'].includes(c.zone ?? '') || c.tags?.includes('auto-floor')))
    .map(c => packKey(c.x,c.y,c.z)))
  const floorUse = new Set(data.modules.filter(m => ['booth','shop','retail','platform-edge','track'].includes(m.type)).map(m => m.z))
  const tunnelCaps = new Set(data.modules.filter(m => m.type === 'track' && m.cfg.tunnel).map(m => m.z + STOREY_HEIGHT))
  const landings = new Set<number>()
  for (const m of data.modules) if (m.type === 'stair' || m.type === 'escalator' || m.type === 'walkway' || m.type === 'lift') {
    for (const end of [m.from,m.to]) {
      const [ex, ey, ez] = orientedModuleCell(m, end.x, end.y, end.z)
      for (let x=-2;x<=2;x++) for(let y=-2;y<=2;y++) landings.add(packKey(ex+x,ey+y,ez))
    }
  }
  const capRooms = new Map<number, Set<number>>()
  const enclosedCapFloors = new Set<number>()
  for (const z of tunnelCaps) if (z < GROUND_Z && !floorUse.has(z)) capRooms.set(z,new Set())
  // A tunnel roof can share its elevation with an unlabelled transfer room.
  // Clear headroom beneath the next ceiling is physical evidence of that room;
  // the mere presence of a wall on the roof is not.
  const clearCapFloors = new Map<number, number>(), roomSeeds: Cell[] = []
  for (const c of data.cells) if (capRooms.has(c.z) && c.fill === 'solid' && !ceiling(c) && !isWallBlock(c) &&
    ![1,2,3].some(dz => solidKeys.has(packKey(c.x,c.y,c.z + dz)))) {
    clearCapFloors.set(packKey(c.x,c.y,c.z), c.axis ?? 0)
    if (solidKeys.has(packKey(c.x,c.y,c.z + bandH(c.z) - 1))) roomSeeds.push(c)
  }
  // Follow the room's clear floor through ceiling openings. Walls and solid
  // tunnel shells stop the search; an isolated roof ring never seeds it.
  for (let i=0;i<roomSeeds.length;i++) {
    const c=roomSeeds[i], key=packKey(c.x,c.y,c.z)
    const axis = clearCapFloors.get(key)
    if (axis === undefined) continue
    clearCapFloors.delete(key)
    enclosedCapFloors.add(key)
    for (const [x,y] of step4(c.x, c.y, c.z, axis)) {
      if (clearCapFloors.has(packKey(x,y,c.z))) roomSeeds.push({...c,x,y,axis:clearCapFloors.get(packKey(x,y,c.z))})
    }
  }
  for (const c of data.cells) {
    const room = capRooms.get(c.z)
    if (!room || c.fill !== 'solid' || ceiling(c) || !(c.room || c.tags?.includes('auto-floor') ||
      ['paid','unpaid','platform','restricted'].includes(c.zone ?? '') || landings.has(packKey(c.x,c.y,c.z)) ||
      enclosedCapFloors.has(packKey(c.x,c.y,c.z)))) continue
    // Keep a one-cell enclosure around actual mezzanine floors/landings, not
    // the roof ring and its walls merely because another course sits above it.
    for (let x=-1;x<=1;x++) for(let y=-1;y<=1;y++) room.add(packKey(c.x+x,c.y+y,c.z))
  }
  const withinCapRoom = (x:number,y:number,z:number): boolean => {
    const cap = band(z), room = capRooms.get(cap)
    return !room || room.has(packKey(x,y,cap))
  }
  const labelledFloor = (c: Cell): boolean => !!(c.room || ['paid','unpaid','platform','restricted'].includes(c.zone ?? '') || c.tags?.includes('auto-floor'))
  let solids = data.cells.filter(c => c.fill === 'solid' && !ceiling(c) && (infill(c) || (
    (withinCapRoom(c.x,c.y,c.z) || (c.z === GROUND_Z && groundRooms.has(packKey(c.x,c.y,c.z)))) &&
    // The street, including authored street plates, is hidden. A raised deck
    // at 1 m remains a station floor, not ground-level context.
    !(c.z === GROUND_Z && !groundRooms.has(packKey(c.x,c.y,c.z)) && !solidKeys.has(packKey(c.x,c.y,c.z+1))) &&
    // Legacy tunnel caps share their plane with small intermediate landings.
    // Retain actual floor use/landings, rather than presenting the whole cap.
    !(c.z < GROUND_Z && tunnelCaps.has(c.z) && !floorUse.has(c.z) &&
      !solidKeys.has(packKey(c.x,c.y,c.z+1)) && !c.tags?.includes('auto-floor') &&
      !['paid','unpaid','platform'].includes(c.zone ?? '') && !landings.has(packKey(c.x,c.y,c.z)) &&
      !enclosedCapFloors.has(packKey(c.x,c.y,c.z))) &&
    // Earth-topped caps are terrain/room ceilings, not another usable floor.
    !(c.finish?.top === 'floor.soil' && !solidKeys.has(packKey(c.x,c.y,c.z+1))) &&
    // Legacy stations also have ordinary, untagged ceiling courses immediately
    // below the next floor. Keep the vertical enclosure, remove the horizontal cap.
    // An authored floor label wins: on a custom ladder a usable deck (e.g. 天河 /
    // 坦尾's 0 m ground rooms) can share the elevation of the course below the
    // next floor, and dropping it would erase the room.
    !(c.z === band(c.z) + bandH(c.z) - 1 && !isWallBlock(c) && !labelledFloor(c)))))
  const roomPlans = new Map<number, Set<number>>()
  // Authored floor labels distinguish rooms from bridge foundations and rooftop
  // machinery, even when connected by a beam. A pier must not borrow a platform's
  // floor from the story above it. Unlabelled legacy documents
  // keep their existing presentation rather than losing unfurnished floors.
  const classifyAboveGround = solids.some(c => c.z > GROUND_Z && labelledFloor(c))
  if (classifyAboveGround) {
    for (const c of solids) if(c.z >= GROUND_Z && labelledFloor(c)) {
      const z=band(c.z), plan=roomPlans.get(z)??new Set<number>()
      for(let x=-1;x<=1;x++) for(let y=-1;y<=1;y++) plan.add(packKey(c.x+x,c.y+y,z))
      roomPlans.set(z,plan)
    }
    solids = solids.filter(c => c.z < GROUND_Z || roomPlans.get(band(c.z))?.has(packKey(c.x,c.y,band(c.z))))
  }
  const atRoom = (x:number,y:number,z:number): boolean => !classifyAboveGround || z < GROUND_Z || !!roomPlans.get(band(z))?.has(packKey(x,y,band(z)))
  const connectsRoom = (m: Module): boolean => {
    if (m.type === 'stair' || m.type === 'escalator' || m.type === 'walkway' || m.type === 'lift') {
      return [m.from,m.to].some(p => {
        const [px, py, pz] = orientedModuleCell(m, p.x, p.y, p.z)
        return atRoom(px, py, pz)
      })
    }
    return moduleFootprint(m).some(([x,y]) => atRoom(x,y,m.z))
  }
  const retainedRamps = data.modules.filter(m => ['stair','escalator','walkway'].includes(m.type) && connectsRoom(m))
  const modules = data.modules.filter(m => !hiddenTypes.has(m.type) &&
    (m.type === 'track' || m.type === 'platform-edge' || connectsRoom(m) ||
      (m.type === 'exit' && retainedRamps.some(r => 'from' in r && [r.from,r.to].some(p => {
        if (p.z !== m.z) return false
        const [rx, ry] = orientedModulePoint(r, p.x + 0.5, p.y + 0.5)
        const [ex, ey] = orientedModulePoint(m, m.x + 0.5, m.y + 0.5)
        return Math.abs(rx - ex) <= 3 && Math.abs(ry - ey) <= 3
      })))) &&
    (structureTypes.has(m.type) || moduleFootprint(m).some(([x,y]) => withinCapRoom(x,y,m.z))) &&
    (structureTypes.has(m.type) || m.z !== GROUND_Z ||
      moduleFootprint(m).some(([x,y]) => groundRooms.has(packKey(x,y,GROUND_Z)))))
  const modulePoints = new Map<number, Array<{ x: number; y: number }>>()
  const structuralModules = modules.filter(isExplodedStructure)
  const moduleLevel = (m: Module): number =>
    (m.type === 'stair' || m.type === 'escalator' || m.type === 'walkway')
      ? band(Math.min(m.from.z, m.to.z) + 1)
      : band(m.z)
  for (const m of structuralModules) {
    const z = moduleLevel(m)
    const points = modulePoints.get(z) ?? []
    for (const [x, y] of moduleFootprint(m)) points.push({ x, y })
    if (m.type === 'track' && hasRoundTunnel(m)) {
      for (const [x, y] of tunnelCells(m)) points.push({ x, y })
    }
    modulePoints.set(z, points)
  }
  const byLevel = new Map<number, Cell[]>()
  for (const cell of solids) {
    const z = band(cell.z)
    const list = byLevel.get(z) ?? []
    list.push(cell)
    byLevel.set(z, list)
  }
  // A top slab without walls or equipment is the cap of the room below.
  const top = Math.max(...byLevel.keys())
  if (byLevel.size > 1 && !structuralModules.some(m => moduleLevel(m) === top) &&
    byLevel.get(top)?.every(c => c.z === top && c.tags?.some(t => t.startsWith('tunnel-shell:')))) byLevel.delete(top)
  for (const m of structuralModules) if (!byLevel.has(moduleLevel(m))) byLevel.set(moduleLevel(m), [])
  const levels = [...byLevel.keys()].sort((a, b) => a - b)
  const floorsByLevel = new Map<number, Cell[]>()
  for (const z of levels) {
    const own = byLevel.get(z)!
    const surfaces = new Map<number, Cell[]>()
    for (const cell of own) {
      if (infill(cell) || isWallBlock(cell) || cell.finish?.top?.startsWith('ceil.') ||
        solidKeys.has(packKey(cell.x,cell.y,cell.z+1))) continue
      const row = surfaces.get(cell.z) ?? []
      row.push(cell)
      surfaces.set(cell.z,row)
    }
    let floorCells: Cell[] = []
    for (const row of surfaces.values()) if(row.length > floorCells.length) floorCells = row
    const roomFloors = (surfaces.get(GROUND_Z) ?? []).filter(c => groundRooms.has(packKey(c.x,c.y,c.z)))
    floorsByLevel.set(z, floorCells.length ? [...new Set([...floorCells,...roomFloors])] : own.filter(c => c.z === z))
  }
  const offsets = new Map<number, number>()
  // Compare diagonals with the short axis so L-shaped trays can nest in their
  // empty corners. All candidates keep every floor tile free of overlap.
  const solidFloors = [...floorsByLevel.values()].flat()
  const allPoints = solidFloors.length ? solidFloors : solids.length ? solids : [...modulePoints.values()].flat()
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const point of allPoints) {
    x0 = Math.min(x0, point.x); x1 = Math.max(x1, point.x)
    y0 = Math.min(y0, point.y); y1 = Math.max(y1, point.y)
  }
  const hasOriented = solids.some(c => !!c.axis || !!c.plan) || structuralModules.some(m => moduleAxisDegrees(m) !== 0)
  const footprints = levels.map(z => {
    const own = byLevel.get(z)!
    const mods = modulePoints.get(z) ?? []
    const dedup = new Map<string, { x: number; y: number }>()
    const add = (x: number, y: number): void => {
      const rx = Math.round(x), ry = Math.round(y)
      const k = `${rx},${ry}`
      if (!dedup.has(k)) dedup.set(k, { x: rx, y: ry })
    }
    // Reserve every retained cell (walls, infill, sub-floors, and rotated plan
    // coverage) plus structural module footprints (tracks, tunnels, exits) so
    // trays never collide across levels or axes.
    for (const c of own) {
      const polys = c.patches ?? (c.plan ? [c.plan] : null)
      if (polys) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
        for (const poly of polys) {
          for (let i = 0; i + 1 < poly.length; i += 2) {
            const wx = c.x + poly[i], wy = c.y + poly[i + 1]
            if (wx < minX) minX = wx
            if (wx > maxX) maxX = wx
            if (wy < minY) minY = wy
            if (wy > maxY) maxY = wy
          }
        }
        if (minX <= maxX && minY <= maxY) {
          const x0 = Math.floor(minX + 1e-4), x1 = Math.floor(maxX - 1e-4)
          const y0 = Math.floor(minY + 1e-4), y1 = Math.floor(maxY - 1e-4)
          for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) add(gx, gy)
          continue
        }
      }
      add(c.x, c.y)
    }
    for (const p of mods) add(p.x, p.y)
    return [...dedup.values()]
  })
  const packed = packFloors(footprints, x1-x0 >= y1-y0 ? [0,1] : [1,0], hasOriented)
  const direction = packed.direction
  const [dx, dy] = direction
  const cells: Cell[] = []
  const frontWalls: Cell[] = []
  for (const z of levels) {
    const own = byLevel.get(z)!
    const floorCells = floorsByLevel.get(z)!
    const floor = new Set(floorCells.map(c => `${c.x},${c.y}`))
    const floorKeys = new Set(floorCells.map(c => packKey(c.x,c.y,c.z)))
    const frontX = new Map<number, number>(), frontY = new Map<number, number>()
    let openMaxX = -Infinity, openMinY = Infinity
    for (const cell of floorCells) {
      // Find the room's open floor, excluding the whole thickness of wall bases.
      if (isWallBlock(cell) || solidKeys.has(packKey(cell.x,cell.y,cell.z+1))) continue
      frontX.set(cell.y, Math.max(frontX.get(cell.y) ?? -Infinity, cell.x))
      frontY.set(cell.x, Math.min(frontY.get(cell.x) ?? Infinity, cell.y))
      openMaxX = Math.max(openMaxX, cell.x)
      openMinY = Math.min(openMinY, cell.y)
    }
    const offset = packed.shifts[offsets.size]
    offsets.set(z, offset)
    for (const cell of own) {
      // The default isometric eye is +x/-y. Classify those two perimeter sides,
      // so the wall control retains internal partitions and the far enclosure.
      // A cap-band wall foundation is also overhead relative to the room below.
      // Opening only its upper courses leaves a floating concrete perimeter strip.
      const wallCourse = cell.z > z || (capRooms.has(z) && solidKeys.has(packKey(cell.x,cell.y,cell.z+1))) ||
        isFullStoreyColumn(solidKeys, cell.x, cell.y, band(cell.z), bandH(cell.z))
      // The shared wall definition (`sim/wallDef.ts`): a bored tunnel's shell blocks are
      // walls wherever they stand, not only on the viewer-facing side.
      const tunnelShell = !!cell.tags?.some(t => t.startsWith('tunnel-shell:'))
      const [ex1, ey1] = cell.axis ? axisStep(cell.x, cell.y, cell.z, cell.axis, 1, 0) : [cell.x + 1, cell.y]
      const [ex2, ey2] = cell.axis ? axisStep(cell.x, cell.y, cell.z, cell.axis, 0, -1) : [cell.x, cell.y - 1]
      const frontWall = tunnelShell && !infill(cell) && !floorKeys.has(packKey(cell.x,cell.y,cell.z)) || wallCourse && !infill(cell) && !floorKeys.has(packKey(cell.x,cell.y,cell.z)) && (
        (frontX.has(cell.y) && cell.x > frontX.get(cell.y)!) ||
        (frontY.has(cell.x) && cell.y < frontY.get(cell.x)!) ||
        (frontX.size > 0 && !frontX.has(cell.y) && !frontY.has(cell.x) &&
          (cell.x > openMaxX || cell.y < openMinY)) ||
        (floor.has(`${cell.x},${cell.y}`) &&
          (!floor.has(`${ex1},${ey1}`) || !floor.has(`${ex2},${ey2}`)))
      )
      const translated = { ...cell, x: cell.x + dx * offset, y: cell.y + dy * offset }
      if (frontWall) frontWalls.push(translated)
      cells.push(translated)
    }
  }
  // Round tunnel bores are module geometry (casing + lining meshes tagged `wall`),
  // so their cells join the wall set directly, tray-shifted like everything else.
  for (const m of modules) if (m.type === 'track' && hasRoundTunnel(m) && offsets.has(band(m.z))) {
    const offset = offsets.get(band(m.z))!
    for (const [x, y] of tunnelCells(m)) for (let z = m.z + TUNNEL_BOTTOM; z <= m.z + TUNNEL_TOP; z++) {
      frontWalls.push({ x: x + dx * offset, y: y + dy * offset, z, fill: 'solid' } as Cell)
    }
  }
  const pieces = modules.flatMap((m): Module[] => {
    if (m.type !== 'lift') return [m]
    const lo = Math.min(m.from.z, m.to.z), hi = Math.max(m.from.z, m.to.z)
    return levels.filter(z => z < hi && z + bandH(z) > lo).map(z => {
      const from = Math.max(z, lo), to = Math.min(z + bandH(z), hi)
      return { ...m, id: `${m.id}:exploded:${z}`, z: from,
        from: { ...m.from, z: from }, to: { ...m.to, z: to },
        cfg: { ...m.cfg, rises: undefined } }
    })
  })
  const ceilingMounts = new Map<string, number>()
  const moved = pieces.map((m): Module => {
    if (m.type !== 'hanger' && isCeilingHung(m)) {
      const fallback = m.type === 'light'
        ? lightCeilingZ(m) - m.z - 1
        : m.type === 'vent'
          ? ventCeilingZ(m) - m.z - 1
          : undefined
      ceilingMounts.set(m.id, hangCeilingLocal(m, data.cells, data.modules, fallback))
    }
    // Wall artwork is owned by the storey containing its visible panel, which
    // can differ from the saved mounting anchor. Match ModuleSystem's slicing.
    const box = isWallMounted(m) && ['sign', 'billboard', 'calligraphy', 'linemap', 'glass', 'mirror', 'monitor'].includes(m.type) ? moduleEnvelope(m) : null
    const owner = box ? band((box.z0 + box.z1) / 2) : band(m.z)
    const offset = offsets.get(owner) ?? 0
    const result = { ...m, x: m.x + dx * offset, y: m.y + dy * offset }
    // Endpoints are world coordinates; both ends move together so ramps retain
    // their authored rise, length and rotation instead of stretching between trays.
    if ('from' in result && 'to' in result) {
      result.from = { ...result.from, x: result.from.x + dx * offset, y: result.from.y + dy * offset }
      result.to = { ...result.to, x: result.to.x + dx * offset, y: result.to.y + dy * offset }
    }
    if (result.type === 'stair' && result.cfg.flights) {
      result.cfg = { ...result.cfg, flights: result.cfg.flights.map(flight => ({
        ...flight,
        from: { ...flight.from, x: flight.from.x + dx * offset, y: flight.from.y + dy * offset },
        to: { ...flight.to, x: flight.to.x + dx * offset, y: flight.to.y + dy * offset },
      })) }
    }
    return result
  })
  const presentation: StationData = { ...data, cells, modules: moved, groundFaces: undefined }
  if (ceilingMounts.size) explodedCeilingMounts.set(presentation, ceilingMounts)
  return { frontWalls, data: presentation, levels, offsets, direction }
}

/** Reuse one output buffer per stream; never modify worker-owned coordinates. */
export function explodedPoses(source: Float32Array, stride: number, offsets: ReadonlyMap<number, number>,
  base: number, floorLift: number, target: Float32Array = new Float32Array(source.length), roundFloor = false, direction: readonly [number, number] = [1, 1], floors?: readonly FloorDef[]): Float32Array {
  if (target.length !== source.length) target = new Float32Array(source.length)
  target.set(source)
  for (let i = 0; i + stride <= source.length; i += stride) {
    const floor = source[i + 2] - floorLift
    const offset = offsets.get(floorBand(roundFloor ? Math.round(floor) : floor, floors, base, STOREY_HEIGHT)) ?? 0
    target[i] += direction[0] * offset
    target[i + 1] += direction[1] * offset
  }
  return target
}

/** Presentation-only flag above the two native landing-door side bits. */
export const EXPLODED_LIFT_ABSENT = 4

export function explodedLiftPoses(source: Float32Array, offsets: ReadonlyMap<number, number>, direction: readonly [number, number] = [1, 1], floors?: readonly FloorDef[]): Float32Array {
  const rows: number[] = []
  for (let i = 0; i + 7 <= source.length; i += 7) {
    const lo = source[i + 2], hi = source[i + 3], cabin = source[i + 4]
    for (const [z, offset] of offsets) {
      const from = Math.max(lo, z), to = Math.min(hi, z + floorHeightAt(z, floors, 0, STOREY_HEIGHT))
      if (from >= to) continue
      const present = cabin >= from + 1 && (cabin < to + 1 || (to === hi && cabin <= to + 1))
      rows.push(source[i] + direction[0] * offset, source[i + 1] + direction[1] * offset, from, to, cabin,
        present ? source[i + 5] : 0, source[i + 6] | (present ? 0 : EXPLODED_LIFT_ABSENT))
    }
  }
  return new Float32Array(rows)
}
