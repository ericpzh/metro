// Escalator (扶梯) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { PieceBuilder, slab } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { exitLandingHeight } from './ExitLanding.ts'
import { addRampJoins } from './RampJoinModel.ts'
import { balustradeGeometry, groovedPlate, handrailGeometry, newelShoeGeometry, skirtDetailsGeometry, skirtGeometry, trussUndersideSeamsGeometry, undercroftSeamsGeometry } from './RampBandSurfaces.ts'
import { applyMetricCladdingUVs } from './RampCladding.ts'
import { addEscalatorIndicators } from './EscalatorIndicatorModel.ts'
import { ESCALATOR_SPEED, ESCALATOR_STEP_PITCH, ESCALATOR_FLAT_LENGTH, ESCALATOR_SURFACE_CLEARANCE, ESCALATOR_BASE_BURY } from '../../../sim/constants.ts'
import { escalatorBalustradeWidth, escalatorBodyWidth, escalatorBandWidth, escalatorInclineRun, escalatorStepHeight, isWideEscalatorShell } from '../../../sim/escalators.ts'
import { RAMP_FOOT, ESCALATOR_TRUSS_DEPTH, escalatorTrussOffset } from '../../../sim/rampSurface.ts'
import type { Module } from '../../../sim/types.ts'
import { atLeastBalanced, isHighDetail, isLowDetail } from '../tierGeometry.ts'

/* --------------------------------------------------- ramp-adjacent blocks */

// A block a ramp kept is drawn by the chunk mesher, half a block thick, on the
// side away from the run (`thinWallCells` in `sim/openings.ts` → the `thin` map
// `scene.ts` hands `meshChunk`). It used to be drawn here as a single-material
// slab over a hidden voxel; routing it through the mesher is what made a stair's
// own half wall a real surface — its faces keep their own finishes, so the 材质
// brush paints it, and the drawn panel itself is what the pointer picks.

/* ----------------------------------------------------------------- the body */

/**
 * The truss box: a rotated box whose normal offset is calculated from the vertical
 * underside depth in sim/rampSurface.ts. It is the piece's own shell — the solid under it is cut to the ground's
 * surface instead (`undercroftSolid`), which lands inside this box.
 */


/**
 * The **course** the ground under a run always stops short of, in metres. The 方块 brush may not
 * lay that last course — its top face would sit above the walking line, where the crowd's own
 * floor is measured — which is the whole reason a filling exists (`rampFillKeys`,
 * `sim/openings.ts`). It is what the solid under a truss is measured against: the body covers the
 * cells the ground's own filling covered along that course, and no further.
 */
const UNDERCROFT_COURSE = 1

/**
 * The solid under the truss — the escalator's **own** body, over the course the ground leaves.
 *
 * The piece is otherwise a shell, and the wedge under a run used to be drawn as a derived
 * surface that belongs to the **ground**: a cell the renderer filled only where a run hangs
 * directly over a block, which is one course deep and truss-width. The escalator carries that
 * body itself instead, drawn for every escalator rather than depending on the ground beneath it.
 *
 * Its lid follows the plane the ground under a run is **shaved to** (`RAMP_FOOT` below the walking
 * line, `rampSlopeCuts` in `sim/openings.ts`), inset by `ESCALATOR_SURFACE_CLEARANCE`. Its flanks
 * have the same inset from the truss and its base sits `ESCALATOR_BASE_BURY` below the floor.
 * These hidden joins avoid coplanar floor, terrain-cap and casing faces without exposing a gap:
 * the lid meets the shared underside plane with a small hidden inset.
 * The lid follows that plane **to the body's very
 * end** rather than flattening off at the course line, so the end face meets the truss's own
 * underside instead of stopping a hand's width short of it and leaving a slit to see through.
 * The body reaches as far as the ground's filling did and no further: the cells the shaved plane
 * crosses inside one course, past which the run keeps the open underside it has always had.
 *
 * It is built in **world axes** — X up the run, Y up, Z across it — because its floor is
 * world-horizontal while its lid follows the incline; the caller places it at the lower landing
 * through the inverse of the run's own rotation, the idiom the step band already uses. `climb`
 * is the unit run from the lower landing to the upper one. Returns null for a run with no room
 * under it (a level one, or one whose lid is already on the floor).
 */
interface UndercroftSpec {
  foot: number
  end: number
  top: number
  slope: number
  insetWidth: number
}

function undercroftSpec(climb: THREE.Vector3, len: number, width: number): UndercroftSpec | null {
  const cosT = Math.hypot(climb.x, climb.y)
  const sinT = climb.z
  if (sinT < 0.05 || cosT < 0.05) return null
  const slope = sinT / cosT
  const flat = len * cosT // the run's horizontal length
  const rise = len * sinT - RAMP_FOOT // the lid's height at the upper landing, inside the truss box
  const foot = RAMP_FOOT / slope // where the lid meets the floor: nothing below it to fill
  const courseEnd = (RAMP_FOOT + UNDERCROFT_COURSE) / slope
  const end = Math.min(flat, rise <= UNDERCROFT_COURSE ? flat : 0.5 + Math.ceil(courseEnd - 0.5))
  const top = end * slope - RAMP_FOOT
  if (top < 0.05 || end < foot + 0.05) return null
  return { foot, end, top, slope, insetWidth: width - 2 * ESCALATOR_SURFACE_CLEARANCE }
}

function undercroftSolid(spec: UndercroftSpec, mat: THREE.Material): THREE.Mesh {
  const { foot, end, top, insetWidth } = spec
  const section = new THREE.Shape()
  // Keep a closed body, but bury its base and inset its lid/flanks: sharing
  // the floor cap or the truss side plane causes depth-buffer flicker (§5.1).
  section.moveTo(foot, -ESCALATOR_BASE_BURY)
  section.lineTo(end, -ESCALATOR_BASE_BURY)
  section.lineTo(end, top + ESCALATOR_SURFACE_CLEARANCE)
  section.lineTo(foot, ESCALATOR_SURFACE_CLEARANCE)
  section.closePath()
  const geo = new THREE.ExtrudeGeometry(section, { depth: insetWidth, bevelEnabled: false })
  geo.translate(0, 0, -insetWidth / 2) // centred on the run's own line
  applyMetricCladdingUVs(geo)

  const solid = new THREE.Mesh(geo, mat)
  solid.name = 'undercroft'
  return solid
}

/* -------------------------------------------------------------- escalator */

/**
 * One escalator's rolling step band. The treads are world-horizontal (a real
 * escalator keeps its steps level as the chain climbs), so a run reads as a
 * staircase instead of a smooth ramp; `rollEscalator` then slides them up the
 * incline and wraps them at the comb plates, so the band really turns over.
 */
export interface EscalatorRoll {
  /** Instanced meshes sharing one matrix per step (tread + yellow nosing). */
  parts: THREE.InstancedMesh[]
  /** The step count (one instance each). */
  count: number
  /** Unit vector up the incline, from the lower landing to the upper one. */
  climb: THREE.Vector3
  /** Complete exposed chain path including flat landing sections, metres. */
  runLen: number
  /** Step pitch along the incline, metres. */
  pitch: number
  /** +1 when the band carries a→b (which ascends), −1 when it descends. */
  dir: number
  /** Distance the band has rolled, wrapped into [0, runLen). */
  phase: number
  /** Tread yaw within the world-aligned band. */
  yaw: number
  /** Separate risers shrink to zero as adjacent treads reach the flat landings. */
  risers: THREE.InstancedMesh
  /** Length of the incline before the flat terminal tracks are added. */
  inclineLen: number
  /** Flat terminal length expressed in the chain's incline-distance parameter. */
  flat: number
  /** Horizontal tread depth and maximum riser height. */
  stepRun: number
  stepRise: number
}

/** Wrap `v` into [0, m). */
function wrapMod(v: number, m: number): number {
  return ((v % m) + m) % m
}

const appliedPartPhase = new WeakMap<THREE.InstancedMesh, number>()

function isObjectTreeVisible(obj: THREE.Object3D): boolean {
  for (let cur: THREE.Object3D | null = obj; cur; cur = cur.parent) {
    if (!cur.visible) return false
  }
  return true
}

function isPartDrawable(mesh: THREE.InstancedMesh): boolean {
  if (!isObjectTreeVisible(mesh) || !mesh.layers.isEnabled(0)) return false
  const g = mesh.geometry
  return (g.index ? g.index.count : g.getAttribute('position')?.count ?? 0) > 0
}

/** Advance a step band by `simDt` simulated seconds and repose drawable stale parts. */
export function rollEscalator(roll: EscalatorRoll, simDt: number): void {
  if (simDt !== 0) {
    roll.phase = wrapMod(roll.phase + roll.dir * ESCALATOR_SPEED * simDt, roll.runLen)
  }
  const phase = roll.phase
  const drawParts: THREE.InstancedMesh[] = []
  for (const part of roll.parts) {
    if (isPartDrawable(part) && appliedPartPhase.get(part) !== phase) drawParts.push(part)
  }
  const drawRisers = isPartDrawable(roll.risers) && appliedPartPhase.get(roll.risers) !== phase
  if (drawParts.length === 0 && !drawRisers) return
  const cos = Math.cos(roll.yaw)
  const sin = Math.sin(roll.yaw)
  const horizontalPerM = Math.hypot(roll.climb.x, roll.climb.y)
  const cx = roll.climb.x, cy = roll.climb.y, cz = roll.climb.z
  const minAlong = -roll.flat + roll.pitch / 2
  const maxAlong = roll.inclineLen + roll.flat - roll.pitch / 2
  const invStepRise = 1 / roll.stepRise
  const riserArr = drawRisers ? (roll.risers.instanceMatrix.array as Float32Array) : null
  for (let i = 0; i < roll.count; i++) {
    const u = wrapMod(i * roll.pitch + roll.phase, roll.runLen)
    const along = u - roll.flat
    const height = escalatorStepHeight(along, roll.inclineLen, cz, horizontalPerM)
    const px = cx * along, py = cy * along, pz = height + 0.015
    // The chain returns beneath the fixed combs. Wrap only while covered, so
    // no full-height step pops from the upper landing back onto the lower one.
    const covered = along < minAlong || along > maxAlong
    const off = i * 16
    for (let k = 0; k < drawParts.length; k++) {
      const arr = drawParts[k].instanceMatrix.array as Float32Array
      if (covered) {
        arr[off] = 0; arr[off + 1] = 0; arr[off + 2] = 0; arr[off + 3] = 0
        arr[off + 4] = 0; arr[off + 5] = 0; arr[off + 6] = 0; arr[off + 7] = 0
        arr[off + 8] = 0; arr[off + 9] = 0; arr[off + 10] = 0; arr[off + 11] = 0
      } else {
        arr[off] = cos; arr[off + 1] = sin; arr[off + 2] = 0; arr[off + 3] = 0
        arr[off + 4] = -sin; arr[off + 5] = cos; arr[off + 6] = 0; arr[off + 7] = 0
        arr[off + 8] = 0; arr[off + 9] = 0; arr[off + 10] = 1; arr[off + 11] = 0
      }
      arr[off + 12] = px; arr[off + 13] = py; arr[off + 14] = pz; arr[off + 15] = 1
    }
    if (riserArr) {
      const nextHeight = escalatorStepHeight(along + roll.pitch, roll.inclineLen, cz, horizontalPerM)
      const riserHeight = nextHeight - height
      if (covered || riserHeight < 1e-6) {
        riserArr[off] = 0; riserArr[off + 1] = 0; riserArr[off + 2] = 0; riserArr[off + 3] = 0
        riserArr[off + 4] = 0; riserArr[off + 5] = 0; riserArr[off + 6] = 0; riserArr[off + 7] = 0
        riserArr[off + 8] = 0; riserArr[off + 9] = 0; riserArr[off + 10] = 0; riserArr[off + 11] = 0
      } else {
        riserArr[off] = cos; riserArr[off + 1] = sin; riserArr[off + 2] = 0; riserArr[off + 3] = 0
        riserArr[off + 4] = -sin; riserArr[off + 5] = cos; riserArr[off + 6] = 0; riserArr[off + 7] = 0
        riserArr[off + 8] = 0; riserArr[off + 9] = 0; riserArr[off + 10] = riserHeight * invStepRise; riserArr[off + 11] = 0
      }
      riserArr[off + 12] = px; riserArr[off + 13] = py; riserArr[off + 14] = pz; riserArr[off + 15] = 1
    }
  }
  for (let k = 0; k < drawParts.length; k++) {
    drawParts[k].instanceMatrix.needsUpdate = true
    appliedPartPhase.set(drawParts[k], phase)
  }
  if (drawRisers) {
    roll.risers.instanceMatrix.needsUpdate = true
    appliedPartPhase.set(roll.risers, phase)
  }
}

/** Target spacing along an escalator or walkway run between direction arrows (metres). */
export const RAMP_DIRECTION_ARROW_SPACING = 7.5

/**
 * Number of evenly spaced travel-direction arrows to display along a run of
 * length `len` metres. Standard single-storey escalators (`≤ 11.25 m`) get one
 * centred arrow; longer multi-storey escalators and moving walkways get
 * multiple arrows spaced roughly every `7.5 m` (2 for 12–18 m, 3 for 20–26 m,
 * 4 for 28–32 m / 30 m walkway, 8 for 60 m, 12 for 90 m).
 */
export function rampBandDirectionArrowCount(len: number): number {
  if (!(len > 1e-4)) return 0
  return Math.max(1, Math.floor(len / RAMP_DIRECTION_ARROW_SPACING + 0.5))
}

/**
 * Bright 3D travel-direction arrow(s) floating over an escalator or moving
 * walkway run (`local +x`, `from → to`). Matches the elevator and
 * metal-detector preview arrow style: compact, gap-free shaft + 4-sided
 * pyramid head(s) evenly spaced along the run at 0.5 m above the 1.0 m
 * handrail (`arrowZ = 1.5 m`).
 */
export function buildRampBandDirectionArrow(len: number, mat: THREE.Material): THREE.Group | null {
  const count = rampBandDirectionArrowCount(len)
  if (count <= 0) return null
  const arrowZ = 1.5
  const headRadius = 0.28
  const headLen = 0.54
  const shaftLen = Math.min(0.86, Math.max(0.25, len * 0.45))
  const totalLen = shaftLen + headLen
  const step = len / count

  const arrow = new THREE.Group()
  arrow.name = 'preview-direction-arrow'
  for (let i = 0; i < count; i++) {
    const center = (i + 0.5) * step
    const start = center - totalLen * 0.5
    const shaftEnd = start + shaftLen
    const shaftCenter = (start + shaftEnd) * 0.5
    const headCenter = shaftEnd + headLen * 0.5

    const shaft = slab(arrow, mat, shaftCenter, 0, arrowZ, shaftLen, 0.22, 0.10)
    shaft.name = 'preview-direction-arrow'
    const head = new THREE.Mesh(new THREE.ConeGeometry(headRadius, headLen, 4), mat)
    head.name = 'preview-direction-arrow'
    head.rotation.z = -Math.PI / 2 // cone points +y by default; aim it +x
    head.position.set(headCenter, 0, arrowZ)
    arrow.add(head)
  }
  return arrow
}

/**
 * The shared body builder of the two **belt** pieces: the 扶梯 and the level
 * 自动步道 (`sim/walkways.ts`). The walkway is this same builder with the ramp's
 * climb collapsed to zero — so it lays a level band on the floor, draws no truss
 * under it (`undercroftSolid` returns nothing for a level run) and rolls in the
 * direction its `from`/`to` point. `mod.cfg.width` is the shared 窄/宽, so a wide
 * walkway is the wide escalator's band with no steps to climb.
 */
export function buildRampBand(ctx: ModuleContext, mod: Extract<Module, { type: 'escalator' | 'walkway' }>): THREE.Group {
  const mats = ctx.mats
  const run = escalatorInclineRun(mod, exitLandingHeight(modelNeighbours(ctx, 'exit'), mod.to) - exitLandingHeight(modelNeighbours(ctx, 'exit'), mod.from))
  const flatLength = ESCALATOR_FLAT_LENGTH + run.inset
  const a = new THREE.Vector3(run.from.x + 0.5, run.from.y + 0.5, run.from.z + 1 + exitLandingHeight(modelNeighbours(ctx, 'exit'), mod.from))
  const b = new THREE.Vector3(run.to.x + 0.5, run.to.y + 0.5, run.to.z + 1 + exitLandingHeight(modelNeighbours(ctx, 'exit'), mod.to))
  const len = a.distanceTo(b)
  const t = b.clone().sub(a).normalize()
  const up = new THREE.Vector3(0, 0, 1)
  const side = new THREE.Vector3().crossVectors(up, t).normalize()
  const n = new THREE.Vector3().crossVectors(t, side).normalize()
  const g = new THREE.Group()
  g.position.copy(a)
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, side, n))

  const W = escalatorBodyWidth(mod)
  const railW = escalatorBalustradeWidth(mod)
  // One continuous band with rails on its outer edges (§5.1). Narrow occupies
  // one block; wide adds a block to the band, truss and plates together, so no
  // centre balustrade divides it into two escalators. Both fit their own cells.
  const trussCentre = -escalatorTrussOffset(Math.hypot(t.x, t.y))
  const truss = slab(g, mats.rampCladding, len / 2, 0, trussCentre, len, W, ESCALATOR_TRUSS_DEPTH)
  truss.name = 'truss'
  applyMetricCladdingUVs(truss.geometry)
  if (isHighDetail()) {
    const trussSeams = trussUndersideSeamsGeometry(len, W, trussCentre, ESCALATOR_TRUSS_DEPTH)
    if (trussSeams) {
      const mesh = new THREE.Mesh(trussSeams, mats.darkSteel)
      mesh.name = 'truss-soffit-seams'
      g.add(mesh)
    }
  }
  const stepW = escalatorBandWidth(mod)
  const wideShell = isWideEscalatorShell(mod)
  const skirtW = (W - stepW) / 2 + 0.03
  const baseSkirtShape = wideShell && atLeastBalanced() ? null : skirtGeometry(len, skirtW)
  for (const s of [-1, 1]) {
    const y = s * (stepW / 2 + skirtW / 2)
    const railY = s * (railW / 2 + 0.03)
    const skirtShape = baseSkirtShape ?? skirtGeometry(len, skirtW, railY - y)
    const skirt = new THREE.Mesh(skirtShape, mats.rampSteel)
    skirt.name = 'side-skirt'
    skirt.position.y = y
    g.add(skirt)
    if (isHighDetail()) {
      const details = new THREE.Mesh(
        skirtDetailsGeometry(len, skirtW, trussCentre, s, mod.cfg.style === 'steel', railY - y),
        mats.darkSteel,
      )
      details.name = 'side-skirt-trim'
      details.position.y = y
      g.add(details)
    }
  }

  // The step band lives in a child that cancels the truss's rotation, so a box
  // left unrotated about z keeps its top face level and the run reads as steps.
  const ascends = b.z >= a.z
  const lower = ascends ? a : b
  const climb = t.clone().multiplyScalar(ascends ? 1 : -1) // unit, lower → upper
  const runPerM = Math.hypot(climb.x, climb.y) // horizontal advance per metre climbed
  const band = new THREE.Group()
  band.quaternion.copy(g.quaternion).invert()
  band.position.copy(lower).sub(a).applyQuaternion(band.quaternion)
  g.add(band)

  const yaw = Math.atan2(climb.y, climb.x)
  const flat = flatLength / runPerM
  const chainLen = len + 2 * flat
  const nSteps = Math.max(4, Math.round(chainLen / ESCALATOR_STEP_PITCH))
  const pitch = chainLen / nSteps // same horizontal pitch through incline and flats
  const stepRise = Math.max(0.05, climb.z * pitch) // vertical rise per step
  const stepRun = Math.max(0.05, runPerM * pitch) // horizontal advance per step
  // Separate treads and risers: the latter collapse as the chain levels out at
  // each landing, while the horizontal treads continue beneath the comb teeth.
  const tread = isHighDetail()
    ? groovedPlate(stepRun * 1.02, stepW, 0.06, 0.008)
    : isLowDetail()
      ? new THREE.PlaneGeometry(stepRun * 1.02, stepW)
      : new THREE.BoxGeometry(stepRun * 1.02, stepW, 0.06).translate(0, 0, -0.03)
  const steps = new THREE.InstancedMesh(tread, mats.rampTread, nSteps)
  steps.frustumCulled = false // the band is reposed every frame
  band.add(steps)
  const rollParts: THREE.InstancedMesh[] = [steps]
  if (atLeastBalanced()) {
    const nosing = new THREE.BoxGeometry(0.016, stepW, 0.003).translate(-stepRun / 2 + 0.009, 0, 0.001)
    const noseMesh = new THREE.InstancedMesh(nosing, mats.orange, nSteps)
    noseMesh.frustumCulled = false
    band.add(noseMesh)
    rollParts.push(noseMesh)
  }
  const riserGeo = isHighDetail()
    ? groovedPlate(stepRise, stepW, 0.05, 0.006).rotateY(-Math.PI / 2).translate(stepRun / 2 - 0.025, 0, stepRise / 2)
    : isLowDetail()
      ? new THREE.BufferGeometry()
      : new THREE.BoxGeometry(0.05, stepW, stepRise).translate(stepRun / 2, 0, stepRise / 2)
  const risers = new THREE.InstancedMesh(riserGeo, mats.rampTread, nSteps)
  risers.frustumCulled = false
  if (atLeastBalanced()) band.add(risers)

  const panelGeometry = balustradeGeometry(len, !isLowDetail())
  const railGeometry = handrailGeometry(len, !isLowDetail())
  const guideGeometry = isHighDetail() ? handrailGeometry(len, true, true) : null
  for (const s of [-1, 1]) {
    const y = s * (railW / 2 + 0.03)
    const panel = new THREE.Mesh(panelGeometry, mod.cfg.style === 'steel' ? mats.rampSteel : mats.glass)
    panel.position.y = y
    panel.name = 'escalator-balustrade'
    if (ctx.preview && mod.cfg.style !== 'steel') panel.userData.previewOpacity = 0.27
    g.add(panel)
    const rail = new THREE.Mesh(railGeometry, mats.rampRubber)
    rail.position.y = y
    rail.name = 'escalator-handrail'
    g.add(rail)
    if (guideGeometry) {
      const guide = new THREE.Mesh(guideGeometry, mats.rampSteel)
      guide.position.y = y
      guide.name = 'escalator-handrail-guide'
      g.add(guide)
    }
    const shoeWidth = wideShell ? skirtW - 0.020 : 0.13
    const shoeY = wideShell ? s * (stepW / 2 + 0.015 + shoeWidth / 2) : y
    for (const end of [-1, 1] as const) {
      const shoe = new THREE.Mesh(newelShoeGeometry(len, end, shoeWidth), mats.rampSteel)
      shoe.name = 'newel-shoe'
      shoe.position.y = shoeY
      g.add(shoe)
    }
  }
  const hdir = new THREE.Vector3(climb.x, climb.y, 0).normalize()
  // The solid under the truss. `g` carries the run's own incline, so the wedge — built in
  // world axes, its floor level and its lid on the incline — goes in through the inverse of
  // that rotation, exactly as the step band does.
  const ucSpec = undercroftSpec(climb, len, W)
  if (ucSpec) {
    const solid = undercroftSolid(ucSpec, mats.rampCladding)
    const inv = g.quaternion.clone().invert()
    const across = new THREE.Vector3().crossVectors(hdir, up).normalize() // (hdir, up, across) is right-handed
    const ucQuat = inv.clone()
      .multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(hdir, up, across)))
    const ucPos = lower.clone().sub(a).applyQuaternion(inv)
    solid.quaternion.copy(ucQuat)
    solid.position.copy(ucPos)
    g.add(solid)
    g.userData.undercroft = solid
    if (isHighDetail()) {
      const ucSeams = undercroftSeamsGeometry(
        ucSpec.foot, ucSpec.end, ucSpec.top, ucSpec.slope, RAMP_FOOT, ucSpec.insetWidth,
      )
      if (ucSeams) {
        const mesh = new THREE.Mesh(ucSeams, mats.darkSteel)
        mesh.name = 'undercroft-seams'
        mesh.quaternion.copy(ucQuat)
        mesh.position.copy(ucPos)
        g.add(mesh)
      }
    }
  }
  const plateLen = 0.3
  for (const dir of [-1, 1]) {
    const end = dir < 0 ? new THREE.Vector3() : climb.clone().multiplyScalar(len)
    // The short comb follows the moving belt. The stationary landing has
    // finer transverse grooves and an unbroken warning strip at the joint.
    const combLen = 0.065, edgeLen = 0.012
    const apronLen = plateLen - combLen - edgeLen
    const landingStart = flatLength - plateLen
    const plate = (mesh: THREE.Mesh, distance: number, angle: number, name: string): void => {
      mesh.position.copy(end).addScaledVector(hdir, dir * distance)
      mesh.position.z += 0.026
      mesh.rotation.z = yaw + angle
      mesh.name = name
      band.add(mesh)
    }
    const combGeo = isHighDetail()
      ? groovedPlate(combLen, stepW, 0.034, 0.003)
      : isLowDetail()
        ? new THREE.PlaneGeometry(combLen, stepW)
        : new THREE.BoxGeometry(combLen, stepW, 0.034).translate(0, 0, -0.017)
    const comb = new THREE.Mesh(combGeo, mats.rampSteel)
    plate(comb, landingStart + combLen / 2, 0, 'comb-plate')
    const apronGeo = isHighDetail()
      ? groovedPlate(stepW, apronLen, 0.034, 0.004, 0.012)
      : isLowDetail()
        ? new THREE.PlaneGeometry(stepW, apronLen)
        : new THREE.BoxGeometry(stepW, apronLen, 0.034).translate(0, 0, -0.017)
    const apron = new THREE.Mesh(apronGeo, mats.rampSteel)
    plate(apron, flatLength - apronLen / 2, Math.PI / 2, 'landing-grip-plate')
    const markGeo = isLowDetail()
      ? new THREE.PlaneGeometry(edgeLen, stepW)
      : new THREE.BoxGeometry(edgeLen, stepW, 0.007).translate(0, 0, -0.003)
    const mark = new THREE.Mesh(markGeo, mats.orange)
    plate(mark, landingStart + combLen + edgeLen / 2, 0, 'comb-marking')
    // Cover the outer half of each landing block cut beneath the flat track.
    const halfW = (mod.cfg.width ?? 1) / 2
    const inner = flatLength - plateLen
    // A U-shaped deck leaves the moving flat treads exposed right up to the
    // comb teeth. Its shoulders replace the cut block beside the step band.
    const deckShape = new THREE.Shape()
    deckShape.moveTo(0, -halfW)
    deckShape.lineTo(flatLength, -halfW)
    deckShape.lineTo(flatLength, halfW)
    deckShape.lineTo(0, halfW)
    deckShape.lineTo(0, stepW / 2)
    deckShape.lineTo(inner, stepW / 2)
    deckShape.lineTo(inner, -stepW / 2)
    deckShape.lineTo(0, -stepW / 2)
    deckShape.closePath()
    const deckGeo = isLowDetail()
      ? new THREE.ShapeGeometry(deckShape)
      : new THREE.ExtrudeGeometry(deckShape, { depth: 0.09, bevelEnabled: false }).translate(0, 0, -0.09)
    const deck = new THREE.Mesh(deckGeo, mats.rampSteel)
    deck.position.copy(end)
    deck.position.z += ESCALATOR_SURFACE_CLEARANCE // lower apron overlays real floor
    deck.rotation.z = yaw + (dir < 0 ? Math.PI : 0)
    band.add(deck)
    deck.name = 'landing-deck'
  }
  const roll: EscalatorRoll = {
    parts: rollParts,
    count: nSteps,
    climb,
    runLen: chainLen,
    pitch,
    dir: ascends ? 1 : -1,
    phase: 0,
    yaw,
    risers,
    inclineLen: len,
    flat,
    stepRun,
    stepRise,
  }
  rollEscalator(roll, 0) // seat the band before its first animated frame
  g.userData.escalator = roll

  // Placement ghost only: a bright arrow over the run showing travel direction.
  // Local +x already runs `from → to` (the travel direction), so the arrow always
  // points that way — up an up escalator, down a down one.
  if (ctx.preview) {
    const arrow = buildRampBandDirectionArrow(len, mats.ledGreen)
    if (arrow) {
      arrow.traverse(part => {
        if ((part as THREE.Mesh).isMesh) {
          part.userData.previewOpacity = 0.90
          part.userData.previewTint = 0x48e08a
          part.userData.previewBlockedTint = 0xff4b42
        }
      })
      g.add(arrow)
    }
  }
  addRampJoins(ctx, mod, g)
  if (atLeastBalanced()) addEscalatorIndicators(ctx, g, len, railW)
  return g
}

export class EscalatorModel extends PieceBuilder {
  readonly kind = 'escalator'
  build(mod: Extract<Module, { type: 'escalator' }>): THREE.Group {
    return buildRampBand(this.ctx, mod)
  }
}
