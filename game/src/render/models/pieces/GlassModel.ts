// Glass panel (玻璃板) & Curtain wall (玻璃幕墙) builder.
// One piece file per piece, like every other model here: see PieceBuilder.ts for the shared kit.

import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { omitModelDetail, setModelDetail, surfaceModelDetail } from '../../modelDetail.ts'
import { PieceBuilder } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { GLASS_FRAME, glassModuleSpec, glassStandsOnFloor } from '../../../sim/glassPanels.ts'
import { doorPanelHeight } from '../../../sim/doors.ts'
import { curtainCornerJoin, curtainDoorShare, doorCells, glassCells, outdoorSurfaceLift } from '../../../sim/placement.ts'
import { normRot, rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'

/** How far a wall-mounted 玻璃板 centre sits off the cell centre (`-y` backing wall at -0.5). */
const WALL_OFFSET = 0.5 - GLASS_FRAME.depth / 2

/**
 * Architectural cross-section offsets along the outward glazing normal `dir`
 * (`[-0.070, +0.070]`, total depth = `GLASS_FRAME.depth = 0.140 m`):
 *
 *   [-0.070, -0.002]  68 mm deep brushed silver structural steel box beam
 *   [-0.002, +0.044]  46 mm dark EPDM thermal-break core & glazing gaskets
 *   [+0.003, +0.011]   8 mm inner IGU glass pane
 *   [+0.011, +0.029]  18 mm clear air cavity + dark warm-edge spacer bar
 *   [+0.029, +0.037]   8 mm outer IGU glass pane
 *   [+0.044, +0.054]  10 mm exterior gunmetal pressure plate
 *   [+0.054, +0.070]  16 mm exterior proud anodized cover cap (mullions 2 mm prouder than transoms)
 */
const SECTION = {
  beamBack: -0.070,
  beamFront: -0.002,
  coreBack: -0.002,
  coreFront: 0.044,
  gasketInBack: -0.004,
  gasketInFront: 0.003,
  innerGlassBack: 0.003,
  innerGlassFront: 0.011,
  outerGlassBack: 0.029,
  outerGlassFront: 0.037,
  gasketOutBack: 0.037,
  gasketOutFront: 0.044,
  plateBack: 0.044,
  plateFront: 0.054,
  capBack: 0.054,
  capMullionFront: 0.070,
  capTransomFront: 0.068,
  coreWidth: 0.078,
  plateWidth: 0.084,
  mullionCapWidth: 0.070,
  transomCapWidth: 0.068,
  gasketLip: 0.014,
  spacerWidth: 0.016,
  glassBite: 0.012,
  weldBackingInset: 0.006,
} as const

interface Span { lo: number; hi: number }

/**
 * Split a steel beam span longer than `GLASS_FRAME.weldMaxSpan` into equal welded
 * sections separated by `GLASS_FRAME.weldGap` recessed joints.
 */
export function splitWeldedBeamSpans(lo: number, hi: number): { spans: Span[]; gaps: Span[] } {
  const length = hi - lo
  if (length <= 1e-4) return { spans: [], gaps: [] }
  const count = length > GLASS_FRAME.weldMaxSpan ? Math.ceil(length / GLASS_FRAME.weldMaxSpan) : 1
  if (count <= 1) return { spans: [{ lo, hi }], gaps: [] }
  const gap = GLASS_FRAME.weldGap
  const seg = (length - gap * (count - 1)) / count
  const spans: Span[] = []
  const gaps: Span[] = []
  let cursor = lo
  for (let i = 0; i < count; i++) {
    const end = i === count - 1 ? hi : cursor + seg
    spans.push({ lo: cursor, hi: end })
    if (i < count - 1) {
      gaps.push({ lo: end, hi: end + gap })
      cursor = end + gap
    }
  }
  return { spans, gaps }
}

/**
 * Box mesh with physical/metric UVs oriented along the beam's extrusion axis
 * (`grainAxis`: `'z'` for vertical mullions, `'x'` for horizontal transoms) so
 * repeating brushed textures never stretch at any panel width or height.
 */
function metricBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  grainAxis: 'x' | 'z',
  part: string,
): THREE.Mesh | null {
  if (sx <= 1e-5 || sy <= 1e-5 || sz <= 1e-5) return null
  const geo = new THREE.BoxGeometry(sx, sy, sz)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  const inv = 1 / GLASS_FRAME.uvScale
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) + sx * 0.5
    const py = pos.getY(i) + sy * 0.5
    const pz = pos.getZ(i) + sz * 0.5
    const nx = Math.abs(norm.getX(i))
    const ny = Math.abs(norm.getY(i))
    let u: number
    let v: number
    if (grainAxis === 'z') {
      if (nx > 0.5) { u = py * inv; v = pz * inv }
      else if (ny > 0.5) { u = px * inv; v = pz * inv }
      else { u = px * inv; v = py * inv }
    } else {
      if (ny > 0.5) { u = pz * inv; v = px * inv }
      else if (nx > 0.5) { u = py * inv; v = pz * inv }
      else { u = py * inv; v = px * inv }
    }
    uv.setXY(i, u, v)
  }
  uv.needsUpdate = true
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(cx, cy, cz)
  mesh.userData.glassPart = part
  parent.add(mesh)
  return mesh
}

/** Flat box mesh for architectural glass sheets (normalized [0..1] UVs per pane). */
function paneBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  part: 'glass-outer' | 'glass-inner',
): THREE.Mesh | null {
  if (sx <= 1e-5 || sy <= 1e-5 || sz <= 1e-5) return null
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat)
  mesh.position.set(cx, cy, cz)
  mesh.userData.glassPart = part
  parent.add(mesh)
  return mesh
}

/**
 * Attach a 4-triangle Low-LOD surface silhouette covering a full primary frame
 * member (`+y` and `-y` broad faces) in `mesh`'s own local coordinate space.
 * Paired with `omitModelDetail` on secondary detail parts, every panel keeps its
 * exact outer frame + glass silhouette within the <= 18 triangle Low LOD budget.
 */
function attachFrameSilhouetteLod(
  mesh: THREE.Mesh,
  fullCx: number,
  fullCy: number,
  fullCz: number,
  sx: number,
  sy: number,
  sz: number,
): void {
  const geo = new THREE.BoxGeometry(sx, sy, sz)
  geo.translate(fullCx - mesh.position.x, fullCy - mesh.position.y, fullCz - mesh.position.z)
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute
  const index = geo.index!
  const kept: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    if (Math.abs(norm.getY(index.getX(i))) > 0.9) {
      kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2))
    }
  }
  geo.setIndex(kept)
  geo.clearGroups()
  setModelDetail(mesh, geo)
}

/**
 * Glass panel (玻璃板) & Curtain wall (玻璃幕墙):
 *
 * Outer frame only — no intermediate mullions inside a single panel — built from
 * layered 3D structural box-section steel beams, recessed welding gaps on long
 * members, dark EPDM thermal breaks & glazing gaskets, double-pane insulated
 * glazing (two distinct panes + air cavity + warm-edge spacer), and proud
 * anodized charcoal-slate exterior cover caps.
 */
function buildGlass(ctx: ModuleContext, mod: Extract<Module, { type: 'glass' }>): THREE.Group {
  const spec = glassModuleSpec(mod.cfg?.variant, mod.cfg?.curtainHeight)
  const floorStanding = glassStandsOnFloor(spec)
  const g = new THREE.Group()
  const run = mod.w > 0 ? mod.w : spec.w
  const edgeIn = GLASS_FRAME.depth / 2 - 0.5
  const [dx, dy] = floorStanding
    ? rotateLocal(mod.rot, (run - 1) / 2, edgeIn)
    : rotateLocal(mod.rot, (run - 1) / 2, 0)
  g.position.set(mod.x + 0.5 + dx, mod.y + 0.5 + dy, mod.z + 1)
  g.rotation.z = (normRot(mod.rot) * Math.PI) / 2

  const w = run
  // When a floor-standing curtain sits on a raised sidewalk/lawn (`lift = 0.10 m`),
  // `models.ts` raises its root by `lift`; shrink the panel height by the same amount
  // so its top always terminates at the exact integer metre `mod.z + 1 + spec.h` and
  // stacked upper curtains stay flush on integer-metre elevations.
  const lift = floorStanding ? outdoorSurfaceLift(ctx.data.modules, mod) : 0
  const h = Math.max(GLASS_FRAME.rail * 2 + 0.04, spec.h - lift)
  const across = floorStanding ? 0 : -WALL_OFFSET
  // Exterior cap faces local -y for floor-standing curtains (leading tile edge)
  // and +y (into the room) for wall-mounted glass bolted against the -y wall.
  const dir = floorStanding ? -1 : 1
  const { depth, rail, post } = GLASS_FRAME

  const steelMat = ctx.mats.curtainSteel ?? ctx.mats.steel
  const capMat = ctx.mats.curtainCap ?? ctx.mats.darkSteel
  const gasketMat = ctx.mats.curtainGasket ?? ctx.mats.rubber
  const spacerMat = ctx.mats.curtainSpacer ?? ctx.mats.darkSteel
  const outerGlassMat = ctx.mats.curtainGlass ?? ctx.mats.glass
  const innerGlassMat = ctx.mats.curtainGlassInner ?? ctx.mats.glass

  const bandY = (t0: number, t1: number): [number, number] => [across + dir * ((t0 + t1) * 0.5), Math.abs(t1 - t0)]

  const joinedEnds = new Set<'start' | 'end'>()
  if (floorStanding && (ctx.preview || normRot(mod.rot) % 2 === 1)) {
    for (const other of modelNeighbours(ctx, 'glass')) {
      if (other.type !== 'glass' || other.id === mod.id) continue
      for (const end of curtainCornerJoin(mod, other)) joinedEnds.add(end)
    }
  }

  /**
   * One vertical structural mullion spanning `z0..z1` centred at `cx`:
   * rear brushed steel box beam (with recessed welding seams when > 1.35 m),
   * dark EPDM thermal break core, pressure plate, and proud anodized cover cap.
   */
  const addVerticalMullion = (cx: number, z0: number, z1: number, registerSilhouette: boolean): void => {
    const length = z1 - z0
    if (length <= 1e-4) return
    const cz = (z0 + z1) * 0.5
    const { spans, gaps } = splitWeldedBeamSpans(z0, z1)
    const [beamCy, beamSy] = bandY(SECTION.beamBack, SECTION.beamFront)
    const [coreCy, coreSy] = bandY(SECTION.coreBack, SECTION.coreFront)
    const [plateCy, plateSy] = bandY(SECTION.plateBack, SECTION.plateFront)
    const [capCy, capSy] = bandY(SECTION.capBack, SECTION.capMullionFront)

    let firstBeam: THREE.Mesh | null = null
    for (const span of spans) {
      const segH = span.hi - span.lo
      const segZ = (span.lo + span.hi) * 0.5
      const beam = metricBox(g, steelMat, cx, beamCy, segZ, post, beamSy, segH, 'z', 'beam')
      if (beam) {
        beam.userData.weldSegments = spans.length
        if (!firstBeam) firstBeam = beam
        else omitModelDetail(beam)
      }
      const plate = metricBox(g, capMat, cx, plateCy, segZ, SECTION.plateWidth, plateSy, segH, 'z', 'cap-plate')
      if (plate) omitModelDetail(plate)
      const cap = metricBox(g, capMat, cx, capCy, segZ, SECTION.mullionCapWidth, capSy, segH, 'z', 'cap')
      if (cap) {
        cap.userData.weldSegments = spans.length
        omitModelDetail(cap)
      }
    }
    // Recessed dark weld-seam backing behind each steel/cap gap so seams read as crisp joints.
    const inset = SECTION.weldBackingInset
    for (const gap of gaps) {
      const gapH = gap.hi - gap.lo + 0.004
      const gapZ = (gap.lo + gap.hi) * 0.5
      const [backCy, backSy] = bandY(SECTION.beamBack + inset, SECTION.capMullionFront - inset)
      const backing = metricBox(g, gasketMat, cx, backCy, gapZ, post - inset * 2, backSy, gapH, 'z', 'weld-backing')
      if (backing) omitModelDetail(backing)
    }
    // Continuous dark EPDM thermal break isolator between rear steel beam and front cover cap.
    const core = metricBox(g, gasketMat, cx, coreCy, cz, SECTION.coreWidth, coreSy, length, 'z', 'gasket-core')
    if (core) omitModelDetail(core)

    if (firstBeam) {
      if (registerSilhouette) attachFrameSilhouetteLod(firstBeam, cx, across, cz, post, depth, length)
      else omitModelDetail(firstBeam)
    }
  }

  /**
   * One horizontal structural transom spanning `x0..x1` centred at `cz`:
   * brushed steel box beam (with welding seams when > 1.35 m), EPDM thermal break,
   * pressure plate, and recessed-by-2mm anodized exterior cover cap.
   */
  const addHorizontalTransom = (x0: number, x1: number, cz: number, registerSilhouette: boolean): void => {
    const length = x1 - x0
    if (length <= 1e-4) return
    const cx = (x0 + x1) * 0.5
    const { spans, gaps } = splitWeldedBeamSpans(x0, x1)
    const [beamCy, beamSy] = bandY(SECTION.beamBack, SECTION.beamFront)
    const [coreCy, coreSy] = bandY(SECTION.coreBack, SECTION.coreFront)
    const [plateCy, plateSy] = bandY(SECTION.plateBack, SECTION.plateFront)
    const [capCy, capSy] = bandY(SECTION.capBack, SECTION.capTransomFront)

    let firstBeam: THREE.Mesh | null = null
    for (const span of spans) {
      const segW = span.hi - span.lo
      const segX = (span.lo + span.hi) * 0.5
      const beam = metricBox(g, steelMat, segX, beamCy, cz, segW, beamSy, rail, 'x', 'beam')
      if (beam) {
        beam.userData.weldSegments = spans.length
        if (!firstBeam) firstBeam = beam
        else omitModelDetail(beam)
      }
      const plate = metricBox(g, capMat, segX, plateCy, cz, segW, plateSy, SECTION.plateWidth, 'x', 'cap-plate')
      if (plate) omitModelDetail(plate)
      const cap = metricBox(g, capMat, segX, capCy, cz, segW, capSy, SECTION.transomCapWidth, 'x', 'cap')
      if (cap) {
        cap.userData.weldSegments = spans.length
        omitModelDetail(cap)
      }
    }
    const inset = SECTION.weldBackingInset
    for (const gap of gaps) {
      const gapW = gap.hi - gap.lo + 0.004
      const gapX = (gap.lo + gap.hi) * 0.5
      const [backCy, backSy] = bandY(SECTION.beamBack + inset, SECTION.capTransomFront - inset)
      const backing = metricBox(g, gasketMat, gapX, backCy, cz, gapW, backSy, rail - inset * 2, 'x', 'weld-backing')
      if (backing) omitModelDetail(backing)
    }
    const core = metricBox(g, gasketMat, cx, coreCy, cz, length, coreSy, SECTION.coreWidth, 'x', 'gasket-core')
    if (core) omitModelDetail(core)

    if (firstBeam) {
      if (registerSilhouette) attachFrameSilhouetteLod(firstBeam, cx, across, cz, length, depth, rail)
      else omitModelDetail(firstBeam)
    }
  }

  /**
   * Double-pane insulated glazing unit (IGU) filling clear daylight opening `[x0..x1] × [z0..z1]`:
   * outer glass pane, inner glass pane, 18 mm air cavity, 4-sided warm-edge spacer bar,
   * and interior + exterior EPDM rubber perimeter glazing gaskets.
   */
  const addGlazedOpening = (x0: number, x1: number, z0: number, z1: number, keepLowPane: boolean): void => {
    const openW = x1 - x0
    const openH = z1 - z0
    if (openW <= 0.02 || openH <= 0.02) return
    const cx = (x0 + x1) * 0.5
    const cz = (z0 + z1) * 0.5

    // Two distinct glass sheets biting slightly into the EPDM glazing rebate.
    const bite = Math.min(SECTION.glassBite, openW * 0.1, openH * 0.1)
    const glassW = openW + bite * 2
    const glassH = openH + bite * 2
    const [outCy, outSy] = bandY(SECTION.outerGlassBack, SECTION.outerGlassFront)
    const [inCy, inSy] = bandY(SECTION.innerGlassBack, SECTION.innerGlassFront)
    const outer = paneBox(g, outerGlassMat, cx, outCy, cz, glassW, outSy, glassH, 'glass-outer')
    if (outer) {
      outer.userData.glassPane = true
      if (keepLowPane) surfaceModelDetail(outer, 'y')
      else omitModelDetail(outer)
    }
    const inner = paneBox(g, innerGlassMat, cx, inCy, cz, glassW, inSy, glassH, 'glass-inner')
    if (inner) omitModelDetail(inner)

    // Warm-edge spacer bar inside the 18 mm air cavity around all 4 edges.
    const sw = Math.min(SECTION.spacerWidth, openW * 0.25, openH * 0.25)
    const [spCy, spSy] = bandY(SECTION.innerGlassFront, SECTION.outerGlassBack)
    const emitPerimeter = (mat: THREE.Material, py: number, psy: number, lip: number, part: string) => {
      const innerH = Math.max(0.005, openH - lip * 2)
      const parts = [
        metricBox(g, mat, cx, py, z0 + lip * 0.5, openW, psy, lip, 'x', part),
        metricBox(g, mat, cx, py, z1 - lip * 0.5, openW, psy, lip, 'x', part),
        metricBox(g, mat, x0 + lip * 0.5, py, cz, lip, psy, innerH, 'z', part),
        metricBox(g, mat, x1 - lip * 0.5, py, cz, lip, psy, innerH, 'z', part),
      ]
      for (const p of parts) if (p) omitModelDetail(p)
    }
    emitPerimeter(spacerMat, spCy, spSy, sw, 'spacer')

    // Interior and exterior EPDM rubber glazing gaskets framing the daylight opening.
    const lip = Math.min(SECTION.gasketLip, openW * 0.2, openH * 0.2)
    const [gInCy, gInSy] = bandY(SECTION.gasketInBack, SECTION.gasketInFront)
    const [gOutCy, gOutSy] = bandY(SECTION.gasketOutBack, SECTION.gasketOutFront)
    emitPerimeter(gasketMat, gInCy, gInSy, lip, 'gasket')
    emitPerimeter(gasketMat, gOutCy, gOutSy, lip, 'gasket')
  }

  // Horizontal transom limits: clear vertical mullions at unjoined ends, and butt flush
  // against the perpendicular curtain's depth (0.14 m) at corner-joined ends.
  const joinInset = depth
  const leftEndX = -w / 2 + (joinedEnds.has('start') ? joinInset : post)
  const rightEndX = w / 2 - (joinedEnds.has('end') ? joinInset : post)

  // A 门 fitted into a curtain replaces the lower doorway-sized section of
  // that panel. Keep the upper glazing continuous, and retain lower glazing only
  // in the run cells the door does not occupy.
  const fittedDoors = floorStanding
    ? modelNeighbours(ctx, 'door').filter((other): other is Extract<Module, { type: 'door' }> => other.type === 'door' && curtainDoorShare(mod, other))
    : []
  if (fittedDoors.length > 0) {
    const covered = new Set<number>()
    const runCells = glassCells(mod)
    for (const door of fittedDoors) {
      for (const [x, y] of doorCells(door)) {
        const i = runCells.findIndex(([gx, gy]) => gx === x && gy === y)
        if (i >= 0) covered.add(i)
      }
    }
    const cut = Math.min(h, Math.max(...fittedDoors.map((door) => doorPanelHeight(door.cfg?.height))))
    const centerX = (i: number): number => i - (w - 1) / 2
    const hasUpperBand = cut + rail * 2 < h - 1e-4

    // Outer vertical mullions run continuous full height wherever the end bay isn't occupied by a door.
    if (!joinedEnds.has('start')) {
      if (!covered.has(0)) addVerticalMullion(-(w / 2 - post / 2), 0, h, true)
      else if (hasUpperBand) addVerticalMullion(-(w / 2 - post / 2), cut, h, true)
    }
    if (!joinedEnds.has('end')) {
      if (!covered.has(w - 1)) addVerticalMullion(w / 2 - post / 2, 0, h, true)
      else if (hasUpperBand) addVerticalMullion(w / 2 - post / 2, cut, h, true)
    }

    // Upper transom above the door and full head rail when the curtain extends above the door.
    if (hasUpperBand) {
      addHorizontalTransom(leftEndX, rightEndX, cut + rail * 0.5, true)
      addHorizontalTransom(leftEndX, rightEndX, h - rail * 0.5, true)
      addGlazedOpening(leftEndX, rightEndX, cut + rail, h - rail, true)
    }

    // Lower panels for any uncovered bay beside the door.
    const sideTop = hasUpperBand ? cut : h
    let i = 0
    while (i < w) {
      if (covered.has(i)) { i++; continue }
      const first = i
      while (i + 1 < w && !covered.has(i + 1)) i++
      const last = i
      const sectionLo = first === 0 ? leftEndX : centerX(first) - 0.5
      const sectionHi = last === w - 1 ? rightEndX : centerX(last) + 0.5
      addHorizontalTransom(sectionLo, sectionHi, rail * 0.5, false)
      addHorizontalTransom(sectionLo, sectionHi, sideTop - rail * 0.5, false)
      addGlazedOpening(sectionLo, sectionHi, rail, sideTop - rail, false)
      i++
    }
    return g
  }

  // Standard outer-frame-only panel: two full-height continuous vertical mullions,
  // horizontal sill and head transoms spanning between them, and one double-layer IGU.
  if (!joinedEnds.has('start')) addVerticalMullion(-(w / 2 - post / 2), 0, h, true)
  if (!joinedEnds.has('end')) addVerticalMullion(w / 2 - post / 2, 0, h, true)
  addHorizontalTransom(leftEndX, rightEndX, rail * 0.5, true)
  addHorizontalTransom(leftEndX, rightEndX, h - rail * 0.5, true)
  addGlazedOpening(leftEndX, rightEndX, rail, h - rail, true)
  return g
}

export class GlassModel extends PieceBuilder {
  readonly kind = 'glass'
  build(mod: Extract<Module, { type: 'glass' }>): THREE.Group {
    return buildGlass(this.ctx, mod)
  }
}
