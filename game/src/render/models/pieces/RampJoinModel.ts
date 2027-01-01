// The stainless infill between neighbouring ramp balustrades (§5.1).
// Each seam belongs to one escalator, so a rebuild never draws it twice.
import * as THREE from 'three'
import { modelNeighbours, modelCellAt } from '../../modelNeighbours.ts'
import { exitLandingHeight } from './ExitLanding.ts'
import { STAIR_STRINGER_T } from './StairDetails.ts'
import { STAIR_BODY_DROP } from '../../../sim/rampSurface.ts'
import { RAMP_NEWEL_ARC_SEGMENTS, RAMP_NEWEL_RADIUS, rampSkirtCrown } from './RampBandSurfaces.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { moduleEnvelope, type ModuleBox } from '../../../sim/placement.ts'
import type { Module, Vec3i } from '../../../sim/types.ts'
import { escalatorBalustradeWidth, escalatorBodyWidth, escalatorInclineRun, escalatorRun } from '../../../sim/escalators.ts'
import { stairTreadWidth, stairFlightSlides, stairFlights, stairLaneMates, stairTreadTrim, stairWallSides } from '../../../sim/stairs.ts'
import { axisAddress } from '../../../sim/blockAxis.ts'
import { RAMP_JOIN_THICKNESS, RAMP_JOIN_DOME_RADIUS, RAMP_JOIN_DOME_SPACING, STAIR_RAIL_PROUD, ESCALATOR_SURFACE_CLEARANCE } from '../../../sim/constants.ts'

/**
 * The two belt pieces share a body, so the join scan is typed for both. A
 * 自动步道 has no seam to fill — its run is level and `run()` bails on a level
 * span — so `runs()` returns nothing for it and `addRampJoins` is a no-op. (A
 * future level bank would need `run()` to handle a flat seam; today the plain
 * walkway's glass meets without an infill.)
 */
type RampBand = Extract<Module, { type: 'escalator' | 'walkway' }>
interface Run {
  mod: Module
  lower: THREE.Vector3
  upper: THREE.Vector3
  axis: THREE.Vector3
  across: THREE.Vector3
  length: number
  planHalf: number
  railHalf: number
  trim: number
  railHeight: number
  normal: THREE.Vector3
  blocked: (side: number) => boolean
}

function run(ctx: ModuleContext, mod: Module, from: Vec3i, to: Vec3i, dx = 0, dy = 0): Run | null {
  const low = from.z <= to.z ? from : to
  const high = from.z <= to.z ? to : from
  const lower = new THREE.Vector3(low.x + 0.5 + dx, low.y + 0.5 + dy, low.z + 1 + exitLandingHeight(modelNeighbours(ctx, 'exit'), low))
  const upper = new THREE.Vector3(high.x + 0.5 + dx, high.y + 0.5 + dy, high.z + 1 + exitLandingHeight(modelNeighbours(ctx, 'exit'), high))
  const axis = upper.clone().sub(lower).setZ(0)
  const length = axis.length()
  if (length < 0.1 || high.z <= low.z || (axis.x !== 0 && axis.y !== 0)) return null
  axis.normalize()
  const across = new THREE.Vector3(-axis.y, axis.x, 0)
  const climb = upper.clone().sub(lower).normalize()
  const normal = new THREE.Vector3(-axis.x * climb.z, -axis.y * climb.z, Math.hypot(climb.x, climb.y))
  if (mod.type === 'escalator') return {
    mod, lower, upper, axis, across, length, normal,
    planHalf: (mod.cfg.width ?? 1) / 2,
    railHalf: escalatorBalustradeWidth(mod) / 2 + 0.03,
    trim: 0, railHeight: 1, blocked: () => false,
  }
  if (mod.type !== 'stair') return null
  const width = stairTreadWidth(mod)
  return {
    mod, lower, upper, axis, across, length, normal,
    planHalf: Math.max(0.5, width / 2 + STAIR_RAIL_PROUD),
    railHalf: width / 2 + 0.07,
    trim: stairTreadTrim(length), railHeight: 0.95, blocked: () => false,
  }
}

function runs(ctx: ModuleContext, mod: Module): Run[] {
  if (mod.type === 'escalator') {
    const f = escalatorRun(mod)
    const r = run(ctx, mod, f.from, f.to)
    return r ? [r] : []
  }
  if (mod.type !== 'stair' || mod.cfg.block) return []
  const slides = stairFlightSlides(mod)
  return stairFlights(mod).flatMap((f, i) => {
    const slide = slides[i] ?? { dx: 0, dy: 0 }
    const r = run(ctx, mod, f.from, f.to, slide.dx, slide.dy)
    if (!r) return []
    // Only scan the station's walls/lanes after finding an actual adjoining run.
    const blocked = (side: number): boolean => {
      const walls = stairWallSides(ctx.data.cells, f.from, f.to, stairTreadWidth(mod), slide)
      if (side > 0 ? walls.left : walls.right) return true
      return stairLaneMates(modelNeighbours(ctx, 'stair'), mod).some((mate) => mate.sameFlight && Math.sign(mate.step[0] * r.across.x + mate.step[1] * r.across.y) === side)
    }
    return [{ ...r, blocked }]
  })
}

/**
 * The widest empty span a seam may bridge, in blocks. Two parallel escalators
 * keep their shared steel infill when one empty block stands between them — the
 * cap widens across it — as well as when they are flush. Other pairs (a stair
 * beside a run) only meet when their footprints touch.
 */
const SPANNED_GAP = 1

/**
 * A widened cap carries **two** evenly spread columns of domes across its
 * 1.32 m width, at a quarter and three quarters. Each dome is twice the flush
 * cap's size; the flush 0.32 m cap keeps its single centreline row.
 */
const WIDE_DOME_COLUMNS = [0.25, 0.75] as const
const WIDE_DOME_SCALE = 2

/**
 * Whether another run stands in the widened span — laterally between `own` and
 * the run at `distance`, and along the cap's own `start`…`end` stretch. Without
 * this, the outer escalators of a flush bank would grow a second cap through the
 * piece between them; a run beyond one landing (same lane, clear of the cap) must
 * not suppress it.
 */
function spanBlocked(ctx: ModuleContext, own: Run, other: Run, side: number, start: number, end: number): boolean {
  const inner = own.lower.dot(own.across) + side * own.planHalf
  const outer = other.lower.dot(own.across) - side * other.planHalf
  const intersects = (box: ModuleBox): boolean => {
    const corners = [new THREE.Vector3(box.x0, box.y0, 0), new THREE.Vector3(box.x0, box.y1, 0), new THREE.Vector3(box.x1, box.y0, 0), new THREE.Vector3(box.x1, box.y1, 0)]
    const along = corners.map(p => p.dot(own.axis)), across = corners.map(p => p.dot(own.across))
    const lo = Math.max(start, Math.min(...along)), hi = Math.min(end, Math.max(...along))
    if (hi <= lo + 0.001 || Math.max(...across) <= Math.min(inner, outer) + 0.001 || Math.min(...across) >= Math.max(inner, outer) - 0.001) return false
    const height = (u: number): number => own.lower.z + (u - own.lower.dot(own.axis)) / own.length * (own.upper.z - own.lower.z)
    return box.z1 > height(lo) + 0.001 && box.z0 < height(hi) + own.railHeight - 0.001
  }
  for (const m of [...ctx.data!.modules, ...(ctx.previewCandidates ?? [])]) {
    if (m.id === own.mod.id || m.id === other.mod.id) continue
    const box = moduleEnvelope(m, ctx.data!.modules)
    if (box && intersects(box)) return true
  }
  const cells = ctx.data!.cells
  const solid = (x: number, y: number, z: number): boolean => modelCellAt(cells, x, y, z)?.fill === 'solid'
  return cells.some(c => {
    if (c.fill !== 'solid' || !intersects({ x0: c.x, x1: c.x + 1, y0: c.y, y1: c.y + 1, z0: c.z, z1: c.z + 1 })) return false
    // A single floor course over the open shaft is cleared with the adjacent
    // escalator openings. A wall or a stack in the gap remains an obstruction.
    const open = (x: number, y: number, z: number) => !solid(x, y, z)
    const shaft = [1, 2].every(n => open(c.x, c.y, c.z - n))
    return !shaft
  })
}

/** The actual inclined black rail's endpoints, before its rounded returns. */
function rail(r: Run, side: number): [THREE.Vector3, THREE.Vector3] {
  const offset = r.across.clone().multiplyScalar(side * r.railHalf)
  if (r.mod.type === 'escalator') {
    offset.addScaledVector(r.normal, r.railHeight)
    return [r.lower.clone().add(offset), r.upper.clone().add(offset)]
  }
  offset.z = r.railHeight
  return [r.lower.clone().add(offset).addScaledVector(r.axis, r.trim), r.upper.clone().add(offset).addScaledVector(r.axis, -r.trim)]
}

function at(line: [THREE.Vector3, THREE.Vector3], axis: THREE.Vector3, u: number): THREE.Vector3 {
  const a = line[0].dot(axis)
  const b = line[1].dot(axis)
  return line[0].clone().lerp(line[1], (u - a) / (b - a))
}

type Row = [THREE.Vector3, THREE.Vector3]

function pairedReturn(r: Run, side: number, end: -1 | 1): THREE.Vector3[] {
  if (r.mod.type !== 'escalator') return []
  const liftDelta = (r.upper.z - r.lower.z) - Math.abs(r.mod.to.z - r.mod.from.z)
  const { inset } = escalatorInclineRun(r.mod, liftDelta * Math.sign(r.mod.to.z - r.mod.from.z))
  const lower = r.lower.clone().addScaledVector(r.axis, inset)
  const upper = r.upper.clone().addScaledVector(r.axis, -inset)
  const climb = upper.clone().sub(lower).normalize()
  const radial = climb.clone().cross(r.across)
  const pivot = (end < 0 ? lower : upper).clone()
    .addScaledVector(r.across, side * (r.railHalf + 0.041))
    .addScaledVector(radial, RAMP_NEWEL_RADIUS)
  const radius = RAMP_NEWEL_RADIUS - 0.022
  const floor = end < 0 ? lower.z : upper.z
  const points: THREE.Vector3[] = []
  for (let i = 0; i <= RAMP_NEWEL_ARC_SEGMENTS; i++) {
    const phi = Math.PI * i / RAMP_NEWEL_ARC_SEGMENTS
    const point = pivot.clone().addScaledVector(radial, radius * Math.cos(phi)).addScaledVector(climb, end * radius * Math.sin(phi))
    if (point.z < floor + ESCALATOR_SURFACE_CLEARANCE && points.length) {
      const previous = points.at(-1)!
      points.push(previous.clone().lerp(point, (previous.z - floor - ESCALATOR_SURFACE_CLEARANCE) / (previous.z - point.z)))
      return points
    }
    points.push(point)
  }
  points.push(points.at(-1)!.clone().setZ(floor + ESCALATOR_SURFACE_CLEARANCE))
  return points
}

/** A low steel pan between the formed skirt and the stair stringer. */
function mixedSkirtBoard(own: Run, stair: Run, mod: Extract<Module, { type: 'escalator' }>, side: number, mat: THREE.Material): THREE.Mesh | null {
  const rise = own.upper.z - own.lower.z
  const liftDelta = rise - Math.abs(mod.to.z - mod.from.z)
  const { inset } = escalatorInclineRun(mod, liftDelta * Math.sign(mod.to.z - mod.from.z))
  const base = own.lower.clone().addScaledVector(own.axis, inset)
  const top = own.upper.clone().addScaledVector(own.axis, -inset)
  const length = base.distanceTo(top)
  const climb = top.sub(base).normalize()
  const normal = climb.clone().cross(own.across)
  const casing = escalatorBodyWidth(mod) / 2 + 0.03
  const stairEdge = stair.railHalf + 0.035
  const overlap = 0.008

  // The skirt's folded ends are also the end profile of the pan.
  const skirt = rampSkirtCrown(length).map(([x, z]) => base.clone()
    .addScaledVector(climb, x)
    .addScaledVector(normal, z - 0.015)
    .addScaledVector(own.across, side * (casing - overlap)))
  const stairRun = stair.length - 2 * stair.trim
  const stairRise = stair.upper.z - stair.lower.z
  const stairLength = Math.hypot(stairRun, stairRise)
  const stringerTop = STAIR_STRINGER_T * stairLength / stairRun - STAIR_BODY_DROP - 0.015
  const stairBottom = stair.lower.clone()
    .addScaledVector(own.axis, stair.trim)
    .addScaledVector(own.across, -side * (stairEdge - overlap))
    .add(new THREE.Vector3(0, 0, stringerTop))
  const stairTop = stairBottom.clone().addScaledVector(own.axis, stairRun).add(new THREE.Vector3(0, 0, stairRise))
  const start = Math.max(skirt[0].dot(own.axis), stairBottom.dot(own.axis) + 0.02)
  // The square-cut stringer's upper corner ends short of the upper landing.
  const end = Math.min(skirt.at(-1)!.dot(own.axis),
    stairTop.dot(own.axis) - STAIR_STRINGER_T * stairRise / stairLength - 0.02)
  if (end - start < 0.1) return null

  const sections = [start, ...skirt.slice(1, -1).map(p => p.dot(own.axis)).filter(u => u > start && u < end), end]
  const rows = sections.map((u): Row => {
    const i = skirt.findIndex((point, index) => index > 0 && point.dot(own.axis) >= u)
    const near = at([skirt[i - 1], skirt[i]], own.axis, u)
    const far = at([stairBottom, stairTop], own.axis, u)
    return side > 0 ? [near, far] : [far, near]
  })
  return board(rows, mat, true)
}

function board(rows: Row[], mat: THREE.Material, verticalThickness = false): THREE.Mesh {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const centres = rows.map(([a,b]) => a.clone().add(b).multiplyScalar(0.5))
  const profileNormals = rows.map(([a, b], i) => {
    const prev = centres[i].clone().sub(centres[Math.max(0, i - 1)]).normalize()
    const next = centres[Math.min(i + 1, rows.length - 1)].clone().sub(centres[i]).normalize()
    return prev.add(next).cross(b.clone().sub(a)).normalize()
  })
  const back = rows.map(([a,b], i): Row => {
    const normal = verticalThickness
      ? new THREE.Vector3(0, 0, -RAMP_JOIN_THICKNESS)
      : profileNormals[i].clone().multiplyScalar(-RAMP_JOIN_THICKNESS)
    return [a.clone().add(normal), b.clone().add(normal)]
  })
  const along = centres.at(-1)!.clone().sub(centres[0]).normalize()
  const across = rows[0][1].clone().sub(rows[0][0]).normalize()
  const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, shade?: THREE.Vector3[]): void => {
    const cross = b.clone().sub(a).cross(c.clone().sub(a))
    if (cross.lengthSq() < 1e-18) return
    const n = cross.normalize()
    for (const [i, point] of [a, b, c].entries()) {
      positions.push(...point.toArray())
      normals.push(...(shade?.[i] ?? n).toArray())
      uvs.push(point.dot(along), point.dot(across))
    }
  }
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void => {
    triangle(a,b,c); triangle(a,c,d)
  }
  for (let i = 0; i + 1 < rows.length; i++) {
    const [a,b] = rows[i], [c,d] = rows[i + 1]
    const [aa,bb] = back[i], [cc,dd] = back[i + 1]
    const lo = profileNormals[i], hi = profileNormals[i + 1]
    triangle(a, c, d, [lo, hi, hi])
    triangle(a, d, b, [lo, hi, lo])
    quad(aa,bb,dd,cc)
    quad(a,aa,cc,c)
    quad(b,d,dd,bb)
  }
  quad(rows[0][0],rows[0][1],back[0][1],back[0][0])
  const last = rows.length - 1
  quad(rows[last][0],back[last][0],back[last][1],rows[last][1])
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  const mesh = new THREE.Mesh(geometry, mat)
  mesh.name = 'ramp-join'
  return mesh
}

/**
 * Add infill where two full runs share a seam, with real facing handrails:
 * flush footprints, or two escalators with one empty block between them, whose
 * cap widens across the gap. A run standing in that gap stops the span.
 */
function shiftToModFrame(mod: Module, neighbour: Module): Module {
  if (!mod.axis) return neighbour
  const [um, vm] = axisAddress(mod.axis, [mod.x, mod.y, 0], true)
  const [un, vn] = axisAddress(mod.axis, [neighbour.x, neighbour.y, 0], true)
  const dx = mod.x + (un - um) - neighbour.x
  const dy = mod.y + (vn - vm) - neighbour.y
  if (dx === 0 && dy === 0) return neighbour
  const shiftPt = (p: Vec3i): Vec3i => ({ x: p.x + dx, y: p.y + dy, z: p.z })
  const out = { ...neighbour, x: neighbour.x + dx, y: neighbour.y + dy } as Module
  if ('from' in neighbour && neighbour.from) (out as { from: Vec3i }).from = shiftPt(neighbour.from)
  if ('to' in neighbour && neighbour.to) (out as { to: Vec3i }).to = shiftPt(neighbour.to)
  if (neighbour.type === 'stair' && neighbour.cfg.flights) {
    ;(out as Extract<Module, { type: 'stair' }>).cfg = {
      ...neighbour.cfg,
      flights: neighbour.cfg.flights.map((f) => ({ from: shiftPt(f.from), to: shiftPt(f.to) })),
    }
  }
  return out
}

export function addRampJoins(ctx: ModuleContext, mod: RampBand, group: THREE.Group): void {
  if (!ctx.data) return
  const own = runs(ctx, mod)[0]
  if (!own) return
  group.updateMatrixWorld(true)
  const inverse = group.matrixWorld.clone().invert()
  for (const neighbour of modelNeighbours(ctx, 'stair', 'escalator', 'walkway')) {
    if (neighbour.id === mod.id) continue
    if ((neighbour.axis ?? 0) !== (mod.axis ?? 0)) continue
    if (neighbour.type === 'escalator' && !ctx.preview && mod.id > neighbour.id) continue
    const aligned = shiftToModFrame(mod, neighbour)
    for (const other of runs(ctx, aligned)) {
      if (own.axis.dot(other.axis) < 0.999 || Math.abs(own.lower.z - other.lower.z) > 0.001 || Math.abs(own.upper.z - other.upper.z) > 0.001) continue
      const mixed = neighbour.type === 'stair'
      const delta = other.lower.clone().sub(own.lower)
      const lowerOffset = delta.dot(own.axis)
      const upperOffset = lowerOffset + other.length - own.length
      // Catalogue stairs can be one cell shorter than the escalator on the same rise.
      const tolerance = mixed ? 1.001 : 0.001
      if (Math.abs(lowerOffset) > tolerance || Math.abs(upperOffset) > tolerance) continue
      const distance = delta.dot(own.across)
      const separation = Math.abs(distance)
      const spacing = separation - own.planHalf - other.planHalf
      // Only escalator-to-escalator seams may bridge an empty block; every other
      // pair, and any wider void, needs the two footprints to touch.
      const span = mod.type === 'escalator' && neighbour.type === 'escalator' ? SPANNED_GAP : 0
      if (spacing < -0.001 || spacing > span + 0.001) continue
      const side = Math.sign(distance)
      if (other.blocked(-side)) continue
      if (mixed && mod.type === 'escalator') {
        const mesh = mixedSkirtBoard(own, other, mod, side, ctx.mats.rampSteel)
        if (!mesh) continue
        mesh.geometry.applyMatrix4(inverse)
        mesh.userData.neighbourId = neighbour.id
        group.add(mesh)
        // Older saves use steel at a shared stair unless the balustrade has an explicit finish.
        if (!mod.cfg.style) {
          for (const child of group.children) {
            if (!(child instanceof THREE.Mesh) || child.name !== 'escalator-balustrade' || child.material !== ctx.mats.glass) continue
            const position = child.getWorldPosition(new THREE.Vector3())
            if (Math.sign(position.sub(own.lower).dot(own.across)) === side) child.material = ctx.mats.rampSteel
          }
        }
        continue
      }
      const first = rail(own, side)
      const second = rail(other, -side)
      const start = Math.max(first[0].dot(own.axis), second[0].dot(own.axis))
      const end = Math.min(first[1].dot(own.axis), second[1].dot(own.axis))
      if (end - start < 0.1) continue
      const gap = separation - own.railHalf - other.railHalf
      if (gap <= 0.03) continue
      // A widened cap spans the empty block: never reach across a run standing in it.
      if (spacing > 0.001 && spanBlocked(ctx, own, other, side, start, end)) continue
      const row = (a: THREE.Vector3, b: THREE.Vector3): Row => side > 0 ? [a,b] : [b,a]
      const lowA = pairedReturn(own, side, -1), lowB = pairedReturn(other, -side, -1)
      const highA = pairedReturn(own, side, 1), highB = pairedReturn(other, -side, 1)
      // Different inclines have different handrail tangents and cannot share a fitted cap.
      if (lowA.length !== lowB.length || highA.length !== highB.length ||
          lowA.length === 0 || highA.length === 0 ||
          Math.abs(lowA[0].dot(own.axis) - lowB[0].dot(own.axis)) > 0.001) continue
      const firstRow = row(lowA[0], lowB[0])
      const lastRow = row(highA[0], highB[0])
      const rows: Row[] = []
      for (let i = lowA.length - 1; i >= 0; i--) rows.push(row(lowA[i], lowB[i]))
      for (let i = 0; i < highA.length; i++) rows.push(row(highA[i], highB[i]))
      const mesh = board(rows, ctx.mats.rampSteel)
      mesh.geometry.applyMatrix4(inverse)
      mesh.userData.neighbourId = neighbour.id
      group.add(mesh)
      const centreStart = firstRow[0].clone().add(firstRow[1]).multiplyScalar(0.5)
      const centreEnd = lastRow[0].clone().add(lastRow[1]).multiplyScalar(0.5)
      const count = Math.max(1, Math.floor(centreStart.distanceTo(centreEnd) / RAMP_JOIN_DOME_SPACING))
      const twoColumn = spacing > 0.001
      const columns: readonly number[] = twoColumn ? WIDE_DOME_COLUMNS : [0.5]
      const radius = RAMP_JOIN_DOME_RADIUS * (twoColumn ? WIDE_DOME_SCALE : 1)
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count
        // Seat each hemisphere on the actual triangle under its station.
        const [a,b] = firstRow, [c,d] = lastRow
        const normal = t >= 0.5 ? c.clone().sub(a).cross(d.clone().sub(a)).normalize() : d.clone().sub(a).cross(b.clone().sub(a)).normalize()
        for (const across of columns) {
          const centre = twoColumn
            ? a.clone().lerp(c, t).lerp(b.clone().lerp(d, t), across)
            : t >= 0.5
              ? a.clone().multiplyScalar(1-t).addScaledVector(c, t-0.5).addScaledVector(d, 0.5)
              : a.clone().multiplyScalar(0.5).addScaledVector(d,t).addScaledVector(b,0.5-t)
          const geometry = new THREE.SphereGeometry(radius, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)
          geometry.rotateX(Math.PI / 2) // three's hemisphere is +y; the panel uses +z
          const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1), normal)
          geometry.applyMatrix4(new THREE.Matrix4().compose(centre,rotation,new THREE.Vector3(1,1,1)))
          geometry.applyMatrix4(inverse)
          const dome = new THREE.Mesh(geometry, ctx.mats.rampSteel)
          dome.name = 'ramp-join-dome'
          dome.userData.neighbourId = neighbour.id
          group.add(dome)
        }
      }
    }
  }
}
