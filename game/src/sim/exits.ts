// Street exit head-house (出入口) geometry — the numbers shared by the sim and
// the renderer, so the crowd and the drawing agree on where the opening is.
//
// The sim uses them to place the exit's street-opening node and to make the
// head-house solid: the crowd crosses at the opening and never through the glass
// sides or the back wall (§5.6). Pure data — no three, no DOM.

import type { ExitBays, LiftDoorSide, Module, Vec3i } from './types.ts'
import { ESCALATOR_CASING_PROUD, STAIR_RAIL_PROUD } from './constants.ts'
import { escalatorBodyWidth, escalatorRun } from './escalators.ts'
import { liftDoorSide, liftLevels, liftSizeOf, liftStops, type LiftModule } from './lifts.ts'
import { STAIR_RISE, STAIR_RUN, stairTreadWidth, stairRotFor, stairFlightSlides } from './stairs.ts'
import { registerDocumentCache } from './documentCaches.ts'

/**
 * Width of the reference 双向 head-house, metres: four blocks — two runs standing
 * side by side with one full block of floor each side (see `exitSpan`). `exitWidth`
 * scales it with the bay count, so this is the two-bay width and nothing else.
 */
export const EXIT_W = 4.0
/**
 * Half-width of the wellway one run opens in the head-house floor — its own
 * block. A run that is wider than a block (a 1.6 m public stair, a 2 × 2 lift)
 * opens wider, so its rails never surface through the floor beside it
 * (`exitRunHalf`).
 */
export const EXIT_BAY_HALF = 0.5
/**
 * Concrete rim left beside the shared wellway opening. The floor is cut nearly
 * the full inside width, so a wide head-house reads as one open escalator well
 * instead of a narrow slot; the rim still carries the side sill and railing.
 */
export const EXIT_WELLWAY_EDGE = 0.24
/**
 * Width of the central wellway. The standard two-escalator bank is six metres
 * across; a wider head-house keeps that middle opening and fills the extra
 * width with concrete beside it rather than opening the whole plan.
 */
export const EXIT_WELLWAY_WIDTH = 6
/** Length of the enclosed part: local y ∈ [−EXIT_L/2, +EXIT_L/2]. */
export const EXIT_L = 4.0
/** Canopy height above the walk, metres. */
export const EXIT_H = 3.2
/** Doorway feet are 0.4 m deep; keep their near face on the anchor block's edge. */
export const EXIT_DOORWAY_EDGE_IN = 0.4 / 2 - 0.5

export function exitDoorwayOffset(rot: number | undefined): [number, number] {
  return exitRotate(0, EXIT_DOORWAY_EDGE_IN, rot)
}
/** How far the canopy reaches over the escalator run (−y), metres. */
export const EXIT_REACH = 5.6
/** Canopy overhang past the street doorway (+y), metres. */
export const EXIT_BACK = 2.3
/**
 * The street opening, in cells north of the module cell. The head-house is drawn
 * with its doorway at local +2, i.e. world y = module.y + 2.5 — the centre of the
 * cell two north of the module. That cell is the exit's graph node, so the crowd
 * walks in and out through the opening instead of teleporting under the canopy.
 */
export const EXIT_DOOR_Y = 2
/**
 * Back wall, local y. Lands on a cell boundary (world y = module.y − 5) so the
 * sim can drop the crossing row cleanly instead of sitting on a node.
 */
export const EXIT_BACK_Y = -5.5
/** Glass side planes, half-width from the head-house centre — just inside the frame. */
export const EXIT_SIDE = EXIT_W / 2 - 0.06
/** Glass sides, local y extent: the run's end up to just short of the doorway. */
export const EXIT_GLASS_Y0 = -5.5
export const EXIT_GLASS_Y1 = 1.8

export type ExitModule = Extract<Module, { type: 'exit' }>

/** Exits sorted by display name, matching the 出入口 inspector and 导向柱 selector. */
export function sortedExits(modules: readonly Module[], language?: string): ExitModule[] {
  return modules
    .filter((m): m is ExitModule => m.type === 'exit')
    .sort((a, b) => String(a.cfg?.name ?? '').localeCompare(String(b.cfg?.name ?? ''), language, { sensitivity: 'base', numeric: true }))
}

/** True when the exit is a street head-house (not a 地面 panel, not a 虚拟 pillar). */
export function isExitHeadHouse(m: ExitModule): boolean {
  return m.cfg.style !== 'doorway' && m.cfg.style !== 'virtual'
}

/** The default bay count of an exit: the reference 双向 head-house. */
export const DEFAULT_EXIT_BAYS: ExitBays = 2

export function normalizeExitBays(value: number | undefined): ExitBays {
  return value === 1 || value === 3 || value === 4 || value === 5 || value === 6 ? value : DEFAULT_EXIT_BAYS
}

export function exitBays(m: ExitModule): ExitBays {
  return normalizeExitBays(m.cfg.bays)
}

/**
 * The local x columns an exit's runs stand in: **side by side**, one run per bay
 * — one run per bay at offsets 0…bays−1. The player drops a stair
 * or escalator on each; the head-house is built around the group, with one full
 * block of floor at each end (`exitSpan`), so one to six bays span 3–8 blocks.
 */
export function exitBayOffsets(bays: ExitBays): number[] {
  const out: number[] = []
  for (let i = 0; i < bays; i++) out.push(i)
  return out
}

/**
 * Width of the run group a head-house is built for, metres: one block per bay
 * plus a full block of floor each side — 3–8 blocks for one to six bays.
 */
export function exitWidth(bays: ExitBays): number {
  return bays + 2
}

/** The glass/railing side plane's half-width from the head-house centre, metres. */
export function exitSide(bays: ExitBays): number {
  return exitWidth(bays) / 2 - 0.06
}

/** The local x the runs of a flush bay group are centred on. */
export function exitCentre(bays: ExitBays): number {
  return (bays - 1) / 2
}

/**
 * The half-width of wellway one run needs in the head-house floor: its own
 * block, or its swept width if the run is wider than a block (a 1.6 m stair, a
 * 2 × 2 or 3 × 3 lift). A narrow stair and an escalator both reach under 0.5 m, so
 * the floor keeps a full block beside them.
 */
export function exitRunHalf(run: Module): number {
  const swept =
    run.type === 'escalator'
      ? escalatorBodyWidth(run) / 2 + ESCALATOR_CASING_PROUD
      : run.type === 'stair'
        ? stairTreadWidth(run) / 2 + STAIR_RAIL_PROUD
        : run.type === 'lift'
          ? liftSizeOf(run) / 2
          : 0
  return Math.max(EXIT_BAY_HALF, swept)
}

/** The plan a head-house covers: the local x of its centre, and its half-width. */
export interface ExitSpan {
  /** Local x the head-house is built around, metres. */
  centre: number
  /** Half-width of its floor plate, metres. */
  half: number
}

/** The upper run band's centre under the exit, including shifts from its first lane. */
function runTop(run: Module): Vec3i | null {
  if (run.type !== 'escalator' && run.type !== 'stair' && run.type !== 'lift') return null
  if (run.type === 'escalator') {
    const centred = escalatorRun(run)
    return centred.from.z >= centred.to.z ? centred.from : centred.to
  }
  if (run.type === 'stair') {
    const top = run.from.z >= run.to.z ? run.from : run.to
    const slides = stairFlightSlides(run)
    const slide = slides[run.from.z >= run.to.z ? 0 : slides.length - 1]
    return { x: top.x + (slide?.dx ?? 0), y: top.y + (slide?.dy ?? 0), z: top.z }
  }
  return run.from.z >= run.to.z ? run.from : run.to
}

/**
 * The plan a head-house is drawn over and lays floor on: the flush bay group
 * with one full block of floor at each end.
 */
export const EXIT_WIDTHS = [3, 4, 5, 6, 7, 8] as const

export function isWidthAdjustableExit(id: string): boolean {
  return id === 'exit' || id === 'exit-uncovered-2' || id === 'exit-doorway-1'
}

export function exitSpan(m: ExitModule): ExitSpan {
  const bays = exitBays(m)
  const width = m.cfg.width
  if (typeof width === 'number' && Number.isInteger(width) && width >= 1 && width <= 8) {
    return { centre: width < 3 ? (width - 1) / 2 : exitCentre(bays), half: width / 2 }
  }
  return { centre: exitCentre(bays), half: exitWidth(bays) / 2 }
}

/**
 * Local y the length extension pivots around: the street doorway. Widths at or
 * below the reference 4 m house keep the authored length; wider houses stretch
 * the canopy, glazing and back wall toward the mouth while the door, the run
 * landings and the wellway stay where they were placed.
 */
export const EXIT_LENGTH_PIVOT = EXIT_DOOR_Y

/**
 * Extra head-house length per metre of width above the 4 m reference. 0.5 adds
 * one metre of length for every two metres of width (2:1); use 1/3 for 3:1.
 */
export const EXIT_LENGTH_GROWTH = 0.5

/** The authored reach + back span the growth rate is measured against. */
const EXIT_REFERENCE_LENGTH = EXIT_BACK + EXIT_REACH

export interface ExitLengthMetrics {
  /** 1 for the 3 m and 4 m houses, growing with width above 4 m. */
  scale: number
  /** Local y of the canopy's street edge. */
  back: number
  /** Local y of the back wall. */
  backY: number
  /** Glass side's mouth-most and street-most y. */
  glassY0: number
  glassY1: number
  /** Local y of the canopy reach over the run (negative). */
  reach: number
}

/**
 * The longitudinal plan of a head-house. The narrow 3 m and 4 m houses keep the
 * authored length; wider ones add `EXIT_LENGTH_GROWTH` metres of length for each
 * metre of width, rather than scaling both axes together (which quickly made the
 * widest houses almost twice as deep as they needed to be).
 */
export function exitLengthMetrics(m: ExitModule, width = exitSpan(m).half * 2): ExitLengthMetrics {
  const extraWidth = Math.max(0, width - EXIT_W)
  const scale = 1 + (extraWidth * EXIT_LENGTH_GROWTH) / EXIT_REFERENCE_LENGTH
  const map = (y: number): number => EXIT_LENGTH_PIVOT + scale * (y - EXIT_LENGTH_PIVOT)
  return {
    scale,
    back: map(EXIT_BACK),
    backY: map(EXIT_BACK_Y),
    glassY0: map(EXIT_GLASS_Y0),
    glassY1: map(EXIT_GLASS_Y1),
    reach: map(-EXIT_REACH),
  }
}

export function acceptsLiftBay(exit: ExitModule): boolean {
  return exit.z === 0 && isExitHeadHouse(exit) && exit.cfg.headHouse !== false
}

export interface ExitLiftBay {
  /** -1 and 1 are the long sides. 0 is the back. */
  side: -1 | 0 | 1
  back: number
  front: number
  size: number
  x: number
}

/** The lift's actual contact span in the hall's local plan. */
export function exitLiftBay(exit: ExitModule, lift: LiftModule): ExitLiftBay | null {
  if (!acceptsLiftBay(exit) || (lift.cfg.exitId && lift.cfg.exitId !== exit.id)) return null
  const size = liftSizeOf(lift)
  const offset = (size - 1) / 2
  const [x, y] = exitLocal(lift.x + offset - exit.x, lift.y + offset - exit.y, exit.rot)
  const back = y - size / 2
  const front = y + size / 2
  const { centre, half } = exitSpan(exit)
  const { backY } = exitLengthMetrics(exit)
  const rearEdge = Math.floor(backY + 0.5) - 0.5
  if (lift.cfg.exitId && front === rearEdge && Math.abs(x - centre) + size / 2 <= half) {
    return { side: 0, back, front, size, x }
  }
  if (back < backY || front > EXIT_DOOR_Y + 0.5) return null
  // Prior saves used an unlinked 2×2 steel shaft in just the front two rows.
  if (!lift.cfg.exitId && (exit.cfg.covered === false || lift.cfg.style !== 'steel' || size !== 2 ||
    front !== EXIT_DOOR_Y + 0.5 || quarter((lift.rot ?? 0) - (exit.rot ?? 0)) !== 2)) return null
  if (x === centre - half - size / 2) return { side: -1, back, front, size, x }
  if (x === centre + half + size / 2) return { side: 1, back, front, size, x }
  return null
}

function sharedLiftTurn(side: ExitLiftBay['side']): number {
  return side === -1 ? 3 : side === 1 ? 1 : 0
}

/** Door faces in the head-house frame, measured from local +y. */
export function exitLiftDoorTurns(exit: ExitModule, lift: LiftModule, bay: ExitLiftBay, doors = liftDoorSide(lift.cfg, 0)): number[] {
  const front = quarter((lift.rot ?? 0) - (exit.rot ?? 0) + 2)
  const turns = []
  if (doors === 'front' || doors === 'both') turns.push(front)
  if (doors === 'back' || doors === 'both') turns.push(quarter(front + 2))
  return turns.filter(turn => turn !== sharedLiftTurn(bay.side))
}

export function exitLiftDoorSideAllowed(exit: ExitModule, lift: LiftModule, doors: LiftDoorSide): boolean {
  const bay = exitLiftBay(exit, lift)
  return !bay || doors === 'none' || exitLiftDoorTurns(exit, lift, bay, doors).length === (doors === 'both' ? 2 : 1)
}

/** The anchor is the minimum world x and y at every rotation. A direct hit
 * chooses the nearer side of the hall, and pavement aims use the outside strip. */
export function snapLiftToExitBay(lift: LiftModule, modules: readonly Module[], targetId?: string, point?: readonly [number, number]): LiftModule {
  if (lift.z !== 0 && !targetId) return lift
  const size = liftSizeOf(lift)
  for (const exit of modules) {
    if (exit.type !== 'exit' || !acceptsLiftBay(exit)) continue
    if (targetId && exit.id !== targetId) continue
    const direct = exit.id === targetId
    const [lx, ly] = direct && point
      ? exitLocal(point[0] - exit.x - 0.5, point[1] - exit.y - 0.5, exit.rot)
      : exitLocal(lift.x - exit.x, lift.y - exit.y, exit.rot)
    const { centre, half } = exitSpan(exit)
    const { backY } = exitLengthMetrics(exit)
    const minimumRow = Math.ceil(backY)
    const rearRow = Math.floor(backY + 0.5)
    const firstColumn = Math.ceil(centre - half)
    const upperSide = firstColumn + 2 * half
    const lowerSide = firstColumn - size
    const leftDistance = Math.abs(lx - (firstColumn - 0.5))
    const rightDistance = Math.abs(lx - (upperSide - 0.5))
    const rear = size <= 2 * half && (direct ? Math.abs(ly - backY) < Math.min(leftDistance, rightDistance)
      : ly >= rearRow - size && ly < rearRow && lx >= firstColumn && lx < upperSide)
    let side: ExitLiftBay['side'] = 0
    if (!rear) {
      if (!direct && (ly < minimumRow || ly > EXIT_DOOR_Y)) continue
      if (direct) side = leftDistance < rightDistance ? -1 : 1
      else if (lx >= lowerSide && lx < firstColumn) side = -1
      else if (lx >= upperSide && lx < upperSide + size) side = 1
      else continue
    }
    const column = rear ? Math.max(firstColumn, Math.min(upperSide - size, Math.floor(lx + 0.5))) : side < 0 ? lowerSide : upperSide
    const row = rear ? rearRow - size : Math.max(minimumRow, Math.min(EXIT_DOOR_Y + 1 - size, Math.floor(ly + 0.5)))
    const [ax, ay] = exitRotate(column, row, exit.rot)
    const [bx, by] = exitRotate(column + size - 1, row + size - 1, exit.rot)
    const x = exit.x + Math.min(ax, bx)
    const y = exit.y + Math.min(ay, by)
    const armed = quarter(lift.rot)
    const intoHall = quarter((exit.rot ?? 0) + sharedLiftTurn(side) + 2)
    const rot = armed === intoHall ? quarter(armed + 1) : armed
    return { ...lift, x, y, z: exit.z, rot,
      from: { x, y, z: exit.z }, to: { x, y, z: exit.z + lift.to.z - lift.from.z },
      cfg: { ...lift.cfg, exitId: exit.id } }
  }
  return lift
}

export function exitLiftBayHeight(lift: LiftModule): number {
  const levels = liftLevels(lift)
  if (!levels.includes(0)) return 0
  if (!lift.cfg.exitId && (!(levels[0] < 0 && levels.at(-1) === 0) || liftDoorSide(lift.cfg, 0) !== 'front')) return 0
  return liftStops(lift).find(z => z > 0) ?? 0
}

export function isExitLiftBay(lift: LiftModule): boolean {
  return exitLiftBayHeight(lift) > 0
}

/** Prefer a saved attachment. Old ambiguous placements resolve in document order. */
export function attachedExitLift(exit: ExitModule, modules: readonly Module[], omitId?: string): LiftModule | undefined {
  let legacy: LiftModule | undefined
  for (const lift of modules) {
    if (lift.type !== 'lift' || lift.id === omitId || !exitLiftBay(exit, lift)) continue
    if (lift.cfg.exitId === exit.id) return lift
    if (!legacy && isExitLiftBay(lift)) legacy = lift
  }
  return legacy
}

export function exitForAttachedLift(lift: LiftModule, modules: readonly Module[]): ExitModule | undefined {
  return modules.find((m): m is ExitModule => m.type === 'exit' && !!exitLiftBay(m, lift) &&
    attachedExitLift(m, modules)?.id === lift.id)
}

/** A thin barrier plane of a head-house, in world space (see `station.ts`). */
export interface ExitWall {
  axis: 'x' | 'y'
  at: number
  min: number
  max: number
}

/** A quarter-turn `rot` normalised to 0..3. */
function quarter(rot: number | undefined): number {
  return (((rot ?? 0) % 4) + 4) % 4
}

/**
 * Rotate a point in the exit's local plan (x across the bays, y along the run,
 * mouth at −y, street doorway at +y) into world offsets, by the placement
 * rotation. Matches the renderer's `group.rotation.z = rot·π/2`, so the drawing
 * and the sim geometry never drift apart.
 */
function exitRotate(lx: number, ly: number, rot: number | undefined): [number, number] {
  switch (quarter(rot)) {
    case 1:
      return [-ly, lx]
    case 2:
      return [-lx, -ly]
    case 3:
      return [ly, -lx]
    default:
      return [lx, ly]
  }
}

/** A world plan offset in the exit's own frame — the inverse of `exitRotate`. */
function exitLocal(wx: number, wy: number, rot: number | undefined): [number, number] {
  switch (quarter(rot)) {
    case 1:
      return [wy, -wx]
    case 2:
      return [-wx, -wy]
    case 3:
      return [-wy, wx]
    default:
      return [wx, wy]
  }
}

/**
 * The plan bounds an exit head-house lays floor over: the runs' group with one
 * full block of floor at each end (`exitSpan`), from the back wall to the canopy
 * overhang past the street doorway (see `buildExit` in `render/models.ts`). The
 * rectangle is turned by the placement rotation, so a rotated head-house covers
 * the ground it actually draws on. World-space, half-open: [x0,x1) × [y0,y1).
 */
export function exitFloorBounds(m: ExitModule): { x0: number; y0: number; x1: number; y1: number } {
  if (m.cfg.style === 'virtual') return { x0: m.x, y0: m.y, x1: m.x + 1, y1: m.y + 1 }
  const cx = m.x + 0.5
  const cy = m.y + 0.5
  const rot = quarter(m.rot)
  const { centre, half } = exitSpan(m)
  const { back, backY } = exitLengthMetrics(m)
  const lo = centre - half
  const hi = centre + half
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [lx, ly] of [
    [lo, m.cfg.style === 'doorway' ? -0.5 : backY],
    [hi, m.cfg.style === 'doorway' ? -0.5 : backY],
    [lo, m.cfg.style === 'doorway' ? 0.5 : back],
    [hi, m.cfg.style === 'doorway' ? 0.5 : back],
  ] as Array<[number, number]>) {
    const [wx, wy] = exitRotate(lx, ly, rot)
    x0 = Math.min(x0, cx + wx)
    x1 = Math.max(x1, cx + wx)
    y0 = Math.min(y0, cy + wy)
    y1 = Math.max(y1, cy + wy)
  }
  return { x0, y0, x1, y1 }
}

/**
 * The exit's street-opening cell — the graph node the crowd walks in and out
 * through. Local +y is the doorway, so the rotation carries it round with the
 * drawn head-house. It sits on the head-house's own centre line, on the middle
 * cell of an even-width plan.
 */
export function exitDoorCell(m: ExitModule): [number, number, number] {
  const { centre } = exitSpan(m)
  const [dx, dy] = exitRotate(Math.round(centre), m.cfg.style === 'doorway' || m.cfg.style === 'virtual' ? 0 : EXIT_DOOR_Y, m.rot)
  return [m.x + dx, m.y + dy, m.z]
}

/**
 * The world cell a run column lands on at the exit row (local x = `column`,
 * local y = 0), turned by the placement rotation. The renderer uses it to tell
 * which columns a run actually descends through, so the floor pad opens only
 * there.
 */
export function exitBayCell(m: ExitModule, column: number): [number, number, number] {
  const [dx, dy] = exitRotate(column, 0, m.rot)
  return [m.x + dx, m.y + dy, m.z]
}

export function isSnapRamp(run: Module | undefined): run is Extract<Module, { type: 'stair' | 'escalator' }> {
  return !!run && (run.type === 'escalator' || (run.type === 'stair' && !run.cfg.block &&
    (!run.cfg.style || run.cfg.style === 'straight' || run.cfg.style === 'centerForward'))) && run.from.z !== run.to.z
}

/**
 * Reposition a head-house around a stair/escalator the player picked. Its bay
 * lands on the ramp's upper endpoint, and the mouth faces back down the run.
 * This lets the player place an exit from the equipment itself rather than
 * finding the exact floor cell under its landing.
 */
export function snapExitToRamp(exit: ExitModule, ramp: Module, modules: readonly Module[] = []): ExitModule | null {
  if (!isExitHeadHouse(exit) || !isSnapRamp(ramp)) return null

  const upper = ramp.from.z >= ramp.to.z ? ramp.from : ramp.to
  const lower = ramp.from.z < ramp.to.z ? ramp.from : ramp.to

  // Ramp catalogue turns are clockwise; exit model turns are counterclockwise.
  const rot = (4 - stairRotFor(Math.sign(upper.x - lower.x), Math.sign(upper.y - lower.y))) % 4
  // The saved endpoint is the first lane. Centre all occupied lanes in the bay
  // group, including the lateral slide used by the actual stair/escalator model.
  const top = runTop(ramp)!
  const width = 1 + 2 * Math.hypot(top.x - upper.x, top.y - upper.y)
  const bay = Math.max(0, Math.floor((exitBays(exit) - width) / 2))
  const rotated = { ...exit, rot }
  // The stored endpoint may be the rightmost lane in a reversed stair.
  const [topOffset] = exitLocal(top.x - upper.x, top.y - upper.y, rot)
  const [bayX, bayY] = exitBayCell(rotated, bay - Math.min(0, 2 * topOffset))
  const centred = { ...rotated, x: exit.x + upper.x - bayX, y: exit.y + upper.y - bayY, z: upper.z }
  const openings = modules.flatMap((candidate) => {
    if (candidate.id === ramp.id || !isSnapRamp(candidate)) return []
    const candidateTop = runTop(candidate)
    if (!candidateTop || candidateTop.z !== top.z) return []
    const bottom = candidate.from.z < candidate.to.z ? candidate.from : candidate.to
    const upper = candidate.from.z > candidate.to.z ? candidate.from : candidate.to
    const [cross, direction] = exitLocal(upper.x - bottom.x, upper.y - bottom.y, rot)
    const [column, row] = exitLocal(candidateTop.x - centred.x, candidateTop.y - centred.y, rot)
    return cross === 0 && direction > 0 && Math.abs(row) <= 2 + 1e-6 ? [{ column, row, half: exitRunHalf(candidate) }] : []
  })
  if (openings.length === 0) return centred

  const [pickedColumn] = exitLocal(top.x - centred.x, top.y - centred.y, rot)
  const pickedHalf = exitRunHalf(ramp)
  const { centre, half } = exitSpan(exit)
  const usableHalf = half - EXIT_WELLWAY_EDGE
  const fits = (column: number, half: number, shift: number): boolean =>
    Math.abs(column - shift - centre) + half <= usableHalf + 1e-6
  let bestShift = 0
  let bestRow = 0
  let bestCount = 0
  let bestOffset = Infinity
  for (let shift = Math.ceil(pickedColumn - centre - usableHalf); shift <= Math.floor(pickedColumn - centre + usableHalf); shift++) {
    if (!fits(pickedColumn, pickedHalf, shift)) continue
    let count = 0
    let firstRow = 0
    let lastRow = 0
    let lo = pickedColumn - pickedHalf
    let hi = pickedColumn + pickedHalf
    for (const { column, row, half } of openings) {
      if (!fits(column, half, shift)) continue
      count++
      firstRow = Math.min(firstRow, row)
      lastRow = Math.max(lastRow, row)
      lo = Math.min(lo, column - half)
      hi = Math.max(hi, column + half)
    }
    const offset = Math.abs((lo + hi) / 2 - (shift + centre))
    if (count > bestCount || (count > 0 && count === bestCount && offset < bestOffset - 1e-6)) {
      bestCount = count
      bestOffset = offset
      bestShift = shift
      bestRow = Math.max(firstRow, lastRow - 1)
    }
  }
  const [dx, dy] = exitRotate(bestShift, bestRow, rot)
  return { ...centred, x: centred.x + dx, y: centred.y + dy }
}

/** One run's wellway in the head-house floor: the column it lands in, and its half-width. */
export interface ExitRunOpening {
  column: number
  /** Local row of the run's upper landing; usually 0, but saved exits can be offset. */
  row: number
  half: number
}

/** Outer limits of the shared opening under a bank of ramps. */
export function exitWellwaySpan(runs: readonly ExitRunOpening[]): { lo: number; hi: number } | null {
  if (runs.length === 0) return null
  return {
    lo: Math.min(...runs.map(run => run.column - run.half)),
    hi: Math.max(...runs.map(run => run.column + run.half)),
  }
}

/** The street-side edge of the run wellway, advanced through offset top landings. */
export function exitLandingBack(runs: readonly ExitRunOpening[], upperLimit: number): number {
  return Math.min(upperLimit, Math.max(0.5, ...runs.map((run) => run.row + 0.5)))
}

/**
 * The runs whose upper landing sits under this exit — the wellways its floor pad
 * must open for. Derived from the runs actually placed.
 */
export function exitRunOpenings(modules: readonly Module[], m: ExitModule): ExitRunOpening[] {
  const out: ExitRunOpening[] = []
  const seen = new Set<string>()
  for (const run of modules) {
    const top = runTop(run)
    if (!top || top.z !== m.z) continue
    if (!exitCoversCell(m, top.x, top.y, top.z)) continue
    const [lx, ly] = exitLocal(top.x - m.x, top.y - m.y, m.rot)
    const key = `${lx},${ly}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ column: lx, row: ly, half: exitRunHalf(run) })
  }
  return out.sort((a, b) => a.column - b.column || a.row - b.row)
}

/**
 * A ramp dropped into an exit head-house: its upper landing snapped to one of
 * the head-house's run columns and descending one storey toward the mouth, so its
 * lower landing sits on the concourse below. The pointer then controls the run's
 * position on the *street* floor, not the base it stands on — the special
 * placement the head-house's known holes allow. Null when `(x, y, z)` is not
 * under an exit.
 *
 * The runs are **side by side**: the column is the one under the pointer clamped
 * to the bay group (0 … bays − 1), and the along-run row is fixed — the run lands
 * on the exit's own row, so it descends through the wellway its floor pad opens.
 */
export interface ExitRunSnap {
  /** The head-house the pointer is inside. */
  exit: ExitModule
  /** Local x of the column the run lands in — the bay it occupies. */
  bay: number
  /** The run's upper landing: the bay cell at the exit's level. */
  top: Vec3i
  /** The run's lower landing, its chosen rise below and toward the mouth. */
  base: Vec3i
  /** Placement rotation for a straight run climbing base → top. */
  rot: number
}

export function exitRunSnap(modules: readonly Module[], x: number, y: number, z: number, run = STAIR_RUN, rise = STAIR_RISE, lanes = 1): ExitRunSnap | null {
  const exit = modules.find((m): m is ExitModule => m.type === 'exit' && isExitHeadHouse(m) && exitCoversCell(m, x, y, z))
  if (!exit) return null
  const [lx] = exitLocal(x - exit.x, y - exit.y, exit.rot)
  const bays = exitBays(exit)
  const bay = Math.max(0, Math.min(Math.max(0, bays - lanes), lx))
  const [tx, ty, tz] = exitBayCell(exit, bay)
  // The run climbs from the mouth (local −y) up to the bay, so its base lies a
  // full run back along the head-house's own +y, its chosen rise down.
  const [fx, fy] = exitRotate(0, 1, exit.rot)
  return {
    exit,
    bay,
    top: { x: tx, y: ty, z: tz },
    base: { x: tx - fx * run, y: ty - fy * run, z: tz - rise },
    rot: stairRotFor(fx, fy),
  }
}

/**
 * The head-house's solid planes — the two glass sides and the back wall — turned
 * by the placement rotation. Each is a thin axis-aligned plane, which is all a
 * quarter-turn of the local planes ever produces. The sides stand at the plan's
 * edges (`exitSpan`), so they always clear the runs the house holds.
 */
export function exitWallPlanes(m: ExitModule): ExitWall[] {
  if (m.cfg.style === 'doorway' || m.cfg.style === 'virtual') return []
  const cx = m.x + 0.5
  const cy = m.y + 0.5
  const rot = quarter(m.rot)
  const { centre, half } = exitSpan(m)
  const { backY, glassY0, glassY1 } = exitLengthMetrics(m)
  const side = half - 0.06
  const walls: ExitWall[] = []
  const seg = (lx0: number, ly0: number, lx1: number, ly1: number): void => {
    const [ax, ay] = exitRotate(lx0, ly0, rot)
    const [bx, by] = exitRotate(lx1, ly1, rot)
    if (Math.abs(ax - bx) < 1e-9) {
      walls.push({ axis: 'x', at: cx + ax, min: cy + Math.min(ay, by), max: cy + Math.max(ay, by) })
    } else {
      walls.push({ axis: 'y', at: cy + ay, min: cx + Math.min(ax, bx), max: cx + Math.max(ax, bx) })
    }
  }
  for (const s of [-1, 1]) seg(centre + s * side, glassY0, centre + s * side, glassY1)
  seg(centre - side, backY, centre + side, backY)
  return walls
}

/** True when cell `(x, y, z)` lies under an exit's floor, on the exit's level. */
export function exitCoversCell(m: ExitModule, x: number, y: number, z: number): boolean {
  if (z !== m.z) return false
  const b = exitFloorBounds(m)
  return x + 1 > b.x0 && x < b.x1 && y + 1 > b.y0 && y < b.y1
}

/** Every floor cell an exit covers on its own level, holes included. */
export function exitFootprintCells(m: ExitModule): Array<[number, number, number]> {
  const b = exitFloorBounds(m)
  const out: Array<[number, number, number]> = []
  for (let x = Math.floor(b.x0); x < b.x1; x++) {
    for (let y = Math.floor(b.y0); y < b.y1; y++) {
      out.push([x, y, m.z])
    }
  }
  return out
}

/**
 * The cells a head-house leaves **open** at grade: the wellway between the
 * concrete side fills, from one metre behind the runs to one metre short of the
 * street. The rest of the plan is a solid plinth sitting on the street, so the
 * block under it stays instead of being cut away with the opening. A cell whose
 * centre lies on the opening's edge stays ground, keeping the pavement under the
 * concrete rim rather than leaving a floating slab.
 */
export function exitOpeningCells(m: ExitModule, modules: readonly Module[]): Array<[number, number, number]> {
  if (!isExitHeadHouse(m)) return []
  const runs = exitRunOpenings(modules.filter(run => run.type === 'stair' || run.type === 'escalator'), m)
  const wellway = exitWellwaySpan(runs)
  if (!wellway) return []
  const { lo, hi } = wellway
  const length = exitLengthMetrics(m)
  const streetCellEdge = Math.ceil(EXIT_BACK + 0.5) - 0.5
  const yHi = EXIT_LENGTH_PIVOT + (streetCellEdge - EXIT_LENGTH_PIVOT) * length.scale
  const corridorBack = length.backY + 1
  const openingFront = yHi - 1
  const rot = quarter(m.rot)
  const b = exitFloorBounds(m)
  const out: Array<[number, number, number]> = []
  for (let x = Math.floor(b.x0); x < b.x1; x++) {
    for (let y = Math.floor(b.y0); y < b.y1; y++) {
      const [lx, ly] = exitLocal(x - m.x, y - m.y, rot)
      if (lx > lo && lx < hi && ly > corridorBack && ly < openingFront) out.push([x, y, m.z])
    }
  }
  return out
}

/**
 * True when cell `(x, y, z)` counts as floor because an exit covers it — even
 * when a ramp carved a hole there. Placement treats exit-covered cells as
 * solid floor, so stairs and escalators can land through an exit.
 */
const exitFloorReaders = new WeakMap<readonly Module[], Module[]>()
export function exitFloorAt(modules: readonly Module[], x: number, y: number, z: number): boolean {
  let exits=exitFloorReaders.get(modules)
  if(!exits){exits=modules.filter(m=>m.type==='exit'&&isExitHeadHouse(m));exitFloorReaders.set(modules,exits)}
  for (const m of exits) if (exitCoversCell(m as Extract<Module,{type:'exit'}>,x,y,z)) return true
  return false
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) exitFloorReaders.delete(modules)
})
