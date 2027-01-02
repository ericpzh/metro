// Ramps vs solid ground — GAME-SPEC §5.4 / §5.5.
//
// An escalator, stair or lift is placed as a `from`→`to` run, but the floor it
// climbs through has no opening in the cell data. Left alone, the ramp body
// draws straight through the slab ("escalators punching through solid ground").
//
// `carveRampOpenings` removes the solid cells a ramp passes through, so the run
// emerges from a real opening. It is deliberately conservative for stairs:
//   * only cells the ramp actually cuts *above its walking line* are removed;
//     the landing cells at both ends are kept, because the station graph needs
//     them as the ramp's edge nodes;
//   * a stair's treads stop half a landing cell short of each landing
//     (`stairTreadTrim`), so the run's own **body** — the slope it sweeps, which
//     `rampBodyBoxes` reports and equipment is tested against — leaves both landing
//     tiles as plain floor a 围栏 may stand on, and the slab a flight passes under
//     keeps its headroom;
//   * a vertical run (a lift shaft) is left alone — it spans the same column,
//     so there is nothing to carve cell-by-cell;
//   * an escalator cuts a taller corridor (ESCALATOR_HEADROOM) along its run,
//     so ceiling slabs and wall columns in the way are removed automatically.
//     Placement needs only the run's lower base to be solid floor — the upper
//     landing is carved on placement, not required;
//   * the corridor is as wide as the whole assembly — balustrades and handrails
//     included — so the rails never surface through the blocks left and right
//     of the opening (`rampCorridorHalf`). Every catalogue run fills whole plan
//     blocks (`rampLaneHalf`), so that corridor never reaches into the block beside
//     them;
//   * pure data, no DOM, no three.

import { isWallBlock, packKey, shapeOf, type Cell, type CellShape, type FinishId, type Module, type Vec3i, type WallSide } from './types.ts'
import { ESCALATOR_BAND, ESCALATOR_RAIL_PROUD, STAIR_RAIL_PROUD } from './constants.ts'
import { escalatorInclineRun, escalatorBandWidth, escalatorBodyWidth, escalatorCorridorHalf, escalatorRun, escalatorLandings } from './escalators.ts'
import { exitLandingHeight } from './exitLanding.ts'
import { ESCALATOR_LANDING_RECESS, RAMP_FOOT, STAIR_BODY_DROP, rampSurfaceRetainsVolume, type RampSurfacePatch } from './rampSurface.ts'
import { registerDocumentCache } from './documentCaches.ts'
export { RAMP_FOOT, STAIR_BODY_DROP } from './rampSurface.ts'
import { exitFloorAt } from './exits.ts'
import { virtualSolidAt } from './ground.ts'
import { liftFootprintCells, liftSizeOf } from './lifts.ts'
import { stairTreadWidth, stairRunBlocks, stairOnBlockGrid, stairFlightSlides, stairFlights, stairLandings, stairTreadTrim } from './stairs.ts'
import { axisDegrees, inverseOrientedModulePoint, orientedCellCenter, orientedModuleCell, orientedModulePoint } from './blockAxis.ts'
import { cellWorldCentroid, pointInPolygon, stationPlanIndex } from './blockPlans.ts'

/** Headroom above the walking line that must be clear, metres. */
const HEADROOM = 1.3
/**
 * Clearance an escalator cuts along its run, metres. Tall enough to clear a
 * person and the balustrade and to take out the storey's wall columns above the
 * walking line, so a run standing on its lower base alone can punch through a wall. It must not reach the slab of the storey *above* the one the run
 * lands on: a run stops on top of a floor, so everything higher than headroom
 * over the landing belongs to the room it lands in, not to the shaft. The old
 * 3.2 m over-carve reached the concourse roof above the platform runs and the
 * plaza above the exit runs, punching holes in slabs the run never meets.
 * Stairs keep the conservative HEADROOM.
 */
export const ESCALATOR_HEADROOM = 2.2

/**
 * Tag on the lowest solid block directly above a column a ramp carve opened: it
 * is the opening's ceiling, not a plate hanging in space. The level slicer
 * (`render/scene.ts`) cuts it with the rest of the ceiling instead of ghosting
 * it over the active storey.
 */
export { OPENING_CEILING } from './openingCeilings.ts'
import { OPENING_CEILING } from './openingCeilings.ts'
/** A cell must clear the line by this much before it counts as an obstruction. */
const EPS = 0.02
/**
 * How far a run's swept **body or handrail** must cross a block's near edge before
 * that block counts as reached, metres.
 *
 * A 双跑楼梯's run is built to fill whole blocks (`stairSwitchbackRunWidth`): its treads
 * and both of its balustrades end exactly on the cell edges of the blocks it stands in,
 * so its corridor half-width is exactly half a block per lane. A rail like that
 * *touches* the near face of every block beside it and enters none of them, and touching
 * is not being in: the wall a player pushes the piece flush against stays whole, with
 * nothing to make room for (`rampThinCells`). The tolerance is a micrometre of real
 * overlap — a hair of a body inside the neighbouring cell is still drawn as a half panel,
 * while float noise in a width the catalogue derived is not read as one.
 */
const REACH_EPS = 1e-6
/**
 * The handrail sweeps wider than the treads, so the opening has to clear the
 * whole assembly or the rails emerge through the floor blocks directly either
 * side of the run. An escalator's handrail stands `ESCALATOR_RAIL_PROUD` (0.15 m:
 * a 0.03 stand-off from the glass plus the 0.1 handrail section, a hair clear of
 * the skirt) proud of its step band, so the run sweeps
 * `ESCALATOR_BAND / 2 + 0.15` — 0.49 m, inside its own 1 m cell rather than into
 * the next one. `sim/exits.ts` opens its wellways with the same two numbers.
 */
const ESCALATOR_CORRIDOR_HALF = ESCALATOR_BAND / 2 + ESCALATOR_RAIL_PROUD

/**
 * Half-width a ramp sweeps, including its balustrade and handrail. Carving only
 * the tread width leaves the rails — which sit proud of the treads — poking
 * through the blocks to the left and right of the opening. Every catalogue piece
 * is built to fill whole blocks (`rampLaneHalf`), so its rail ends on a cell edge:
 * a block or a wall standing beside the run's own lanes is never reached, never
 * carved and never thinned.
 */
export function rampCorridorHalf(m: Module): number {
  if (m.type === 'stair') return stairTreadWidth(m) / 2 + STAIR_RAIL_PROUD
  if (m.type === 'escalator' || m.type === 'walkway') return escalatorCorridorHalf(m)
  return ESCALATOR_CORRIDOR_HALF
}

/**
 * Half-width of a ramp's physical body — the treads / step band, without the
 * handrail. A block whose cell the body only *partially* overlaps (a legacy 1.6 m
 * stair reaches 0.3 m into the columns either side) is kept and drawn as a half-metre
 * panel so the run still fits beside it (`rampThinCells`).
 */
export function rampBodyHalf(m: Module): number {
  if (m.type === 'stair') return stairTreadWidth(m) / 2
  if (m.type === 'escalator' || m.type === 'walkway') return escalatorBandWidth(m) / 2
  // The escalator's step band is the shared `ESCALATOR_BAND`, so its half is
  // 0.34 m — well inside one cell, so an adjacent cell is not carved.
  return ESCALATOR_BAND / 2
}

/**
 * Half-width, in **cells**, of the lane span a run fills: the blocks its treads
 * or step band really stand in, measured from the line its body is centred on
 * (a slid flight's `sx` / `sy` is that line, `stairFlightSlides`).
 *
 * A catalogue **stair** is built to fill whole blocks (`stairSwitchbackRunWidth`):
 * 窄 / 中 / 宽 fill 1 / 2 / 3 lanes, so a wide stair's opening and its cut are that
 * many cells across rather than only the one cell its walking line happens to
 * name. A **扶梯** fills one block, two for the wide piece, or three for the
 * 宽 one (`cfg.width`).
 *
 * A piece saved at an older, off-grid width keeps a **single-cell** core: its
 * treads overhang into the cells beside it, and those are kept whole and thinned
 * (`rampThinCells`) rather than cut across a whole cell the body only reaches
 * part way into. The cut has no lateral clip (`SlopeCut` is one plane per cell),
 * so widening its core would shave ground the run never touched.
 */
export function rampLaneHalf(m: Module): number {
  if (m.type === 'stair') {
    const width = stairTreadWidth(m)
    return stairOnBlockGrid(width) ? stairRunBlocks(width) / 2 : 0.5
  }
  if (m.type === 'escalator' || m.type === 'walkway') return (m.cfg.width ?? 1) / 2
  return 0.5
}

/* ------------------------------------------------------- ramp collision box */

/**
 * Half-width a one-lane run reserves, metres: its own cell. A one-lane run is
 * built to fit inside one tile — body and handrails both — so its envelope is
 * exactly that tile column, and two runs in adjacent cells simply *touch*. A
 * wider piece claims the span its body sweeps (`rampBodyHalf`): only a
 * legacy off-grid stair, whose body genuinely crosses into the next cell, claims
 * more room than the lanes it stands in.
 */
const RAMP_TILE_HALF = 0.5
/** Balustrade height above the walking line, metres. */
const RAMP_HEADROOM = 1.2
/** Vertical padding, so a run never reads as touching the storey above/below. */
const RAMP_CLEAR = 0.15

export interface RampBox {
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
  obb?: { cx: number; cy: number; hw: number; hd: number; ux: number; uy: number }
}

function orientRampBox(m: Module, box: RampBox): RampBox {
  if (!m.axis && !m.railOffset) return box
  const lcx = (box.x0 + box.x1) * 0.5
  const lcy = (box.y0 + box.y1) * 0.5
  const hw = (box.x1 - box.x0) * 0.5
  const hd = (box.y1 - box.y0) * 0.5
  const [cx, cy] = orientedModulePoint(m, lcx, lcy)
  if (!m.axis) {
    return { x0: cx - hw, y0: cy - hd, z0: box.z0, x1: cx + hw, y1: cy + hd, z1: box.z1 }
  }
  const a = m.axis * Math.PI / 180
  const ux = Math.cos(a), uy = Math.sin(a)
  const rx = hw * Math.abs(ux) + hd * Math.abs(uy)
  const ry = hw * Math.abs(uy) + hd * Math.abs(ux)
  const angled = Math.abs(Math.sin(a * 2)) > 1e-4
  return {
    x0: cx - rx,
    y0: cy - ry,
    z0: box.z0,
    x1: cx + rx,
    y1: cy + ry,
    z1: box.z1,
    ...(angled ? { obb: { cx, cy, hw, hd, ux, uy } } : {}),
  }
}

/**
 * The world-space bounding box a ramp occupies: its footprint widened by the
 * half-width, dropping the truss depth below the lower landing and rising the
 * balustrade above the higher one. A turning stair's box spans every flight, so
 * it reserves the whole corner it turns through.
 */
export function rampEnvelope(m: Module): RampBox | null {
  const segs = rampSegments(m)
  if (!segs) return null
  if (!('from' in m) || !('to' in m)) return null
  // A run reserves its own cell; only a body wider than a cell claims more.
  const width = (m.type === 'escalator' || m.type === 'walkway') ? (m.cfg.width ?? 1) : 1
  const half = width > 1 ? width / 2 : Math.max(RAMP_TILE_HALF, rampBodyHalf(m))
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  let lo = Infinity
  let hi = -Infinity
  for (const s of segs) {
    const ax = s.from.x + 0.5 + (s.sx ?? 0)
    const ay = s.from.y + 0.5 + (s.sy ?? 0)
    const bx = s.to.x + 0.5 + (s.sx ?? 0)
    const by = s.to.y + 0.5 + (s.sy ?? 0)
    x0 = Math.min(x0, ax, bx)
    x1 = Math.max(x1, ax, bx)
    y0 = Math.min(y0, ay, by)
    y1 = Math.max(y1, ay, by)
    lo = Math.min(lo, s.from.z, s.to.z)
    hi = Math.max(hi, s.from.z, s.to.z)
  }
  const wide = (m.type === 'escalator' || m.type === 'walkway') && width > 1
  const hx = wide && m.from.x !== m.to.x ? RAMP_TILE_HALF : half
  const hy = wide && m.from.y !== m.to.y ? RAMP_TILE_HALF : half
  return orientRampBox(m, {
    x0: x0 - hx,
    x1: x1 + hx,
    y0: y0 - hy,
    y1: y1 + hy,
    z0: lo + 1 - RAMP_FOOT - RAMP_CLEAR,
    z1: hi + 1 + RAMP_HEADROOM + RAMP_CLEAR,
  })
}

function boxesOverlap(a: RampBox, b: RampBox): boolean {
  if (!(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0 && a.z0 < b.z1 && a.z1 > b.z0)) return false
  if (!a.obb && !b.obb) return true
  const oa = a.obb ?? { cx: (a.x0 + a.x1) * 0.5, cy: (a.y0 + a.y1) * 0.5, hw: (a.x1 - a.x0) * 0.5, hd: (a.y1 - a.y0) * 0.5, ux: 1, uy: 0 }
  const ob = b.obb ?? { cx: (b.x0 + b.x1) * 0.5, cy: (b.y0 + b.y1) * 0.5, hw: (b.x1 - b.x0) * 0.5, hd: (b.y1 - b.y0) * 0.5, ux: 1, uy: 0 }
  const dx = ob.cx - oa.cx, dy = ob.cy - oa.cy
  const axes: readonly [number, number][] = [
    [oa.ux, oa.uy],
    [-oa.uy, oa.ux],
    [ob.ux, ob.uy],
    [-ob.uy, ob.ux],
  ]
  for (const [ax, ay] of axes) {
    const dist = Math.abs(dx * ax + dy * ay)
    const ra = oa.hw * Math.abs(oa.ux * ax + oa.uy * ay) + oa.hd * Math.abs(-oa.uy * ax + oa.ux * ay)
    const rb = ob.hw * Math.abs(ob.ux * ax + ob.uy * ay) + ob.hd * Math.abs(-ob.uy * ax + ob.ux * ay)
    if (dist >= ra + rb - 1e-4) return false
  }
  return true
}

/* ------------------------------------------- the volume a run takes out */

/**
 * The volume a run removes from a block under it: the top of the block is the
 * run's own underside, a plane sloping along one horizontal axis. In **cell-local**
 * units — 0 is the block's floor, 1 its ceiling — so a mesher can put a profile
 * point's top at `lo + (hi − lo) · t` without knowing anything about the run.
 *
 * `lo`/`hi` are the plane at the cell's two edges and are **not** clamped to the cell: a
 * plane that leaves through its floor or ceiling on one side still slopes, and flattening
 * that end would tip the whole plane up and poke it through the run at the other. The
 * reader clamps each point it draws, which leaves the slope exactly where the run put it.
 * They are held off the **base plane** the run stands on (`base`) instead: a stair's soffit
 * hangs below the landing it leaves, and ground cut to it there would be a wedge dipping
 * under the floor the piece is founded on rather than that floor's own level continuation.
 */
export interface SlopeCut {
  /** Every intersecting underside piece, including crossing flights. */
  patches?: RampSurfacePatch[]
  /** The axis the plane slopes along. */
  axis: 'x' | 'y'
  /** Height of the cut at the cell's low edge along `axis`. */
  lo: number
  /** The same at its high edge. */
  hi: number
  /**
   * The lowest plane this cut may reach, in the **same cell-local units** as `lo`/`hi`:
   * the run's own **base plane**, the surface of the landing it climbs from (world
   * `from.z + 1`).
   *
   * A **stair** sets it on the flight that stands on its **outer lower landing** —
   * the floor the piece is founded on — and the reader clamps the cut up to it,
   * because below that plane there is no ground to take: the base landing is the
   * floor the piece stands on, and the ground under it is the floor the player walks
   * across. A stair's body is steeper than its run — the treads stop
   * `stairTreadTrim` short of each landing but still carry the whole rise — so near
   * the foot its soffit hangs *below* the plane the piece stands on.
   * Cut without this and the block under the base comes out a tilted wedge that dips under
   * the floor beside it (`the block below the base of stair is not flat`): the base block
   * is a floor block, not a batten, and it has to stay level with the floor it continues.
   *
   * An **interior** landing instead is the stair's own 0.5 m platform, not a placed
   * floor: there the ground follows the flight's soffit all the way down to the
   * platform's fascia, or it would leave a level shelf poking through the stair body
   * at the joint.
   *
   * A cut that reaches this plane over a whole cell leaves that block **whole** — trim to
   * the plane and a level top is exactly what the cell already is.
   */
  base?: number
  /**
   * Half-width of the run's **drawn** body across that axis where it is narrower than
   * the cell — an escalator's truss box (`ESCALATOR_BALUSTRADE / 2`). Absent where the
   * body fills the cell, which is what a stair's treads do: they run out to the cell
   * edge, so a block under them is shaved across its whole footprint.
   *
   * The filling under a run reads this to be drawn *as the body* it hangs from rather
   * than as a block of the cell's size (`chunkMesher`'s `fill` path), so an escalator's
   * skirt meets its truss flush instead of stepping out 9 cm either side.
   */
  half?: number
  /**
   * The run's **own painted surface** (`cfg.finish`, the 材质 brush on the piece), when it has
   * one. The canvas the cut leaves — a shaved block's cap or the derived filling above it — is
   * part of that piece's surface rather than the ground's, so it is drawn in this finish
   * (`chunkMesher`'s cap): a 楼梯 painted with the 材质 brush takes the ground under it with it.
   */
  finish?: FinishId
  /**
   * The run leaves the ground under it **as it is**: no filling is derived over it
   * (`rampFillKeys`). A **楼梯** asks for this. It shaves the blocks its flight really meets —
   * the floor it climbs from, the slabs it passes through — and where there is no block the
   * flight hangs over its own well, open, instead of standing on a mass the renderer made up:
   * the course a filling would fill is the run's own carved passage, which no block fits in
   * and no 材质 brush can paint.
   */
  noFill?: boolean
  /**
   * The run's **own piece** draws the body that would be filled here — an escalator's
   * undercroft (`EscalatorModel.undercroftSolid`), which is cut to this very cell and plane.
   * `rampFillKeys` skips it: two bodies in one place are two coplanar faces, one of them
   * meshed from the ground's kit and one from the model's, and the pair flickers against each
   * other wherever they meet. The piece's solid stands there instead.
   */
  ownBody?: boolean
}

/**
 * The ground a run's truss hangs into, where no block was laid: every cell
 * `rampSlopeCuts` names that is **void**, stands on a **solid** block, and whose run
 * leaves its ground alone (`SlopeCut.ownBody` / `noFill`) — the wedge between the top of the
 * ground below and the run's underside, by packed cell key.
 *
 * Nothing is added to the station. Where a run keeps this course the brush may not lay it
 * (its nominal top would sit above the walking line, where the crowd's own floor is
 * measured), so the gap under the run would stay open to the storey below. The renderer
 * draws it instead: the cut that would shave a block laid there shaves this filling the same
 * way, so the ground reads as rising to the run, and it appears and disappears with the
 * ground and the run on its own (`thinWallCells` is the same kind of derived surface).
 *
 * Two things derive nothing. A cell with **no ground directly under it is deliberately left
 * alone**: a run over void is a run over void, and inventing a column of solid under it would
 * be the renderer making up a building the player never laid. And a **楼梯** leaves its
 * ground alone everywhere (`SlopeCut.noFill`): it shaves the blocks its flight really meets —
 * the floor it climbs from, the slabs it passes through — and where there is no block it
 * hangs over its own well, open. The course a filling would stand in there is the run's own
 * **carved passage**, a mass no block would fit in and no 材质 brush can paint, so a stair's
 * under-side is exactly its ground: the block below the first step, shaved, and nothing else.
 *
 * `solid` holds packed cell keys, and a cell's own key minus one is the cell directly
 * under it (`packKey`'s z term is the last one it adds), so the block below is found
 * without unpacking a coordinate.
 */
export function rampFillKeys(solid: ReadonlySet<number>, slopes: ReadonlyMap<number, SlopeCut>): Set<number> {
  const out = new Set<number>()
  for (const [k, cut] of slopes) {
    // A run whose own piece draws this body gets no filling: the piece's solid is already there,
    // and a second one on the same plane is a face that flickers against it. A stair asks for
    // none at all — its flight hangs over its own well rather than on a mass the renderer made.
    if (cut.ownBody || cut.noFill) continue
    if (solid.has(k)) continue
    if (!solid.has(k - 1)) continue
    out.add(k)
  }
  return out
}

/**
 * Every block a run cuts through, by packed cell key: the volume a 楼梯 or 扶梯
 * takes out of the ground it climbs over.
 *
 * The cut is the run's **body** seen from underneath: the same tiles
 * `rampBodyBoxes` reserves for collision, with the truss depth (`RAMP_FOOT`) taken
 * off the local walking line, so the block under a run ends on the slope its truss
 * hangs from instead of bulging up through it as a full cube. Nothing is added to
 * the station — a cut is derived from the runs, so it follows a move or a delete
 * like every other derived surface (`thinWallCells`), and there is no filling-block
 * piece to keep in step with the run that made it.
 *
 * Three things keep it to the handful of blocks that really touch a run rather
 * than a trench along its whole length:
 *   * the cut follows the run's own **lane span** (`rampLaneHalf`) — the blocks
 *     its treads / step band fill, the same ones `carveRampOpenings` opens above
 *     the line. A 3-lane stair is cut across all three; a block beside the span is
 *     kept whole, and a legacy off-grid stair's overhanging body is kept and
 *     thinned (`rampThinCells`) instead of shaving a whole cell it only clips;
 *   * a **stair** is measured over the tiles its treads actually sweep, so its
 *     landing tiles are not cut — the treads stop at their edge;
 *   * stairs' landing columns and the escalator's lower landing stay level.
 *     The upper escalator landing retains its support cell but recesses the flat
 *     belt track to meet the model's comb plate.
 *
 * A cell the plane only clips a corner of is cut too, and one it passes clean
 * under is not reported at all — so a block deeper down, or one the slope has
 * already cleared, is left exactly as the player built it.
 */
export function rampSlopeCuts(modules: readonly Module[]): Map<number, SlopeCut> {
  const out = new Map<number, SlopeCut>()
  const exits = modules.filter(m => m.type === 'exit')
  const protect = new Set<string>()
  const protectPoint = (p: Vec3i): void => {
    protect.add(`${p.x},${p.y},${p.z}`)
  }
  for (const m of modules) {
    if (m.type !== 'stair' && m.type !== 'escalator') continue
    // Keep stairs' landing floors and the lower escalator floor level. The
    // escalator's upper terminal instead replaces the block cap with its deck;
    // the solid cell is retained for graph support while its top is recessed.
    if (m.type === 'stair') {
      for (const p of stairLandings(m)) {
        const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
        protectPoint({ x: ox, y: oy, z: oz })
      }
    } else {
      // The lower floor stays level. Cut the upper landing back under the step
      // track; its outer half is covered by the model's level landing deck.
      for (const p of escalatorLandings(m)) {
        if (p.z === Math.min(m.from.z, m.to.z)) {
          const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
          protectPoint({ x: ox, y: oy, z: oz })
        }
      }
    }
  }
  for (const m of modules) {
    if (m.type !== 'stair' && m.type !== 'escalator') continue
    const segs = m.type === 'escalator'
      ? [{ ...escalatorInclineRun(m, exitLandingHeight(exits, m.to) - exitLandingHeight(exits, m.from)), bodyHalf: rampBodyHalf(m), railHalf: rampCorridorHalf(m), coreHalf: rampLaneHalf(m) }]
      : rampSegments(m)
    if (!segs) continue
    // A stair's **outer lower landing** is the floor the piece stands on: the block
    // under it is a floor block and must stay level with the floor beside it
    // (`SlopeCut.base`). An **interior** landing is different — it is the stair's
    // own 0.5 m platform, not a placed floor — so the ground under the flights that
    // meet it follows their soffit, which dips below the platform at the joint.
    const outerLow = m.type === 'stair' && m.from.z !== m.to.z ? (m.from.z < m.to.z ? m.from : m.to) : undefined
    const standsOnOuterBase = segs.map((s) => !!outerLow && [s.from, s.to].some((p) => p.x === outerLow.x && p.y === outerLow.y && p.z === outerLow.z))
    for (const s of segs) {
      s.from = { ...s.from, z: s.from.z + exitLandingHeight(exits, m.type === 'escalator' ? m.from : s.from) }
      s.to = { ...s.to, z: s.to.z + exitLandingHeight(exits, m.type === 'escalator' ? m.to : s.to) }
    }
    if (m.type === 'escalator') {
      // The incline cut ends where the treads become level. Recess the belt
      // through the rest of the upper slab while keeping its walking node and shoulders.
      const { from, to } = escalatorRun(m)
      const high = from.z > to.z ? from : to
      const alongX = from.x !== to.x
      const across = (alongX ? high.y : high.x) + 0.5
      const half = escalatorBandWidth(m) / 2 + 0.005
      for (const p of escalatorLandings(m)) {
        if (p.z !== high.z) continue
        const seat = 1 + exitLandingHeight(exits, p) - ESCALATOR_LANDING_RECESS
        if (seat >= 1) continue
        const crossCell = alongX ? p.y : p.x
        const lo = Math.max(0, across - half - crossCell)
        const hi = Math.min(1, across + half - crossCell)
        if (lo >= hi) continue
        const patch: RampSurfacePatch = {
          axis: 'x', lo: seat, hi: seat,
          x0: alongX ? 0 : lo, x1: alongX ? 1 : hi,
          y0: alongX ? lo : 0, y1: alongX ? hi : 1,
        }
        const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
        const key = packKey(ox, oy, oz)
        const old = out.get(key)
        if (old) old.patches = [...(old.patches ?? []), patch]
        else out.set(key, { axis: 'x', lo: seat, hi: seat, noFill: true, patches: [patch] })
      }
    }
    const trimLandings = m.type === 'stair'
    // How deep the body under the line really hangs: an escalator's truss box, or a
    // stair's stringers and soffit. The ground is cut to *that*, or the filling stops
    // in mid-air below the steps it is supposed to carry.
    const foot = m.type === 'stair' ? STAIR_BODY_DROP : RAMP_FOOT
    for (const [flightIndex, s] of segs.entries()) {
      const tiles = flightTiles(s, trimLandings)
      if (!tiles) continue
      /**
       * The plane the ground under this flight may not be cut below — the **base plane**
       * of the flight, the surface of the landing it climbs from. A stair's body line is
       * steeper than its run (the treads are trimmed, the rise is not), so it leaves the
       * landing already below that surface and the first columns past the landing would
       * otherwise be shaved into a wedge that dips under the floor beside them. Trimming
       * the cut to the plane the piece stands on keeps the block under the base a floor
       * block: level, at the level of the landing it continues (`SlopeCut.base`).
       *
       * Only the flight standing on the stair's **outer lower landing** carries it. An
       * interior landing is the piece's own platform, not a floor: holding the ground at
       * its surface there leaves a level shelf poking through the sloped soffit at the
       * joint (the reported notch under a 中直跑楼梯's mid-storey landings), so those
       * flights' cuts follow their body all the way down to the platform's fascia.
       *
       * `FlightTile.a`/`b` are the line's own output at the tile's edges, so this needs
       * nothing applied to them: the lowest point of the treads' line *is* the surface the
       * piece stands on.
       */
      const base = trimLandings && standsOnOuterBase[flightIndex] ? Math.min(s.from.z, s.to.z) + 1 : undefined
      const trim = trimLandings ? stairTreadTrim(Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y)) : 0
      const half = m.type === 'stair' && !stairOnBlockGrid(stairTreadWidth(m)) ? rampBodyHalf(m) : s.coreHalf
      for (const t of tiles) {
        const axis: 'x' | 'y' = t.alongX ? 'x' : 'y'
        const minAlong = Math.min(s.from[axis], s.to[axis]) + 0.5 + trim
        const maxAlong = Math.max(s.from[axis], s.to[axis]) + 0.5 - trim
        const tileCoord = t.alongX ? t.x : t.y
        const along0 = Math.max(0, minAlong - tileCoord)
        const along1 = Math.min(1, maxAlong - tileCoord)
        if (along1 <= along0 + 1e-9) continue
        // Which way round `a`/`b` sit only decides which end of the block is the
        // high one; the block is cut by the plane either way.
        const ua = t.a - foot
        const ub = t.b - foot
        // Evaluate vertical bounds over the active portion `[along0, along1]` of the
        // tile so an inset escalator's extrapolated end does not emit phantom cuts
        // in cells above/below its actual incline span.
        const pa = ua + (ub - ua) * along0
        const pb = ua + (ub - ua) * along1
        // The cells the underside passes through: the deepest one it enters, up to
        // the highest one it has not left again. A block entirely under the plane
        // is never reached, and one entirely above it is not reported.
        const first = Math.floor(Math.min(pa, pb) + 1e-9)
        const last = Math.ceil(Math.max(pa, pb) - 1e-9) - 1
        const across = t.alongX ? t.y + 0.5 + t.sy : t.x + 0.5 + t.sx
        for (const [x, y] of cellsOnBand(t, half)) {
          const [ox, oy] = m.axis ? orientedModuleCell(m, x, y, 0) : [x, y]
          for (let z = first; z <= last; z++) {
            if (protect.has(`${ox},${oy},${z}`)) continue
            // The plane where it crosses this block, kept unclamped so its slope is the
            // run's: the reader flattens whatever falls outside the block it draws.
            const lo = ua - z
            const hi = ub - z
            const pLo = pa - z
            const pHi = pb - z
            // A plane entirely past the block's ceiling cuts nothing; one entirely
            // under its floor has already taken the whole block, which is the carve's
            // business (the run's own cell), not a shave.
            if (pLo >= 1 && pHi >= 1) continue
            if (pLo <= 0 && pHi <= 0) continue
            // A stair never takes ground below its own base plane (`SlopeCut.base`): an edge of the
            // plane **at or under** it is raised to it, and a cell the plane reaches nowhere above
            // it is left as the whole, level block it is — no shave below the floor the piece stands
            // on. The edge that merely *touches* the plane counts: the treads' own soffit starts
            // there, so the ground beside it is already under the body the flight hangs.
            const baseZ = base === undefined ? undefined : base - z
            const raised = (v: number): number | undefined =>
              baseZ !== undefined && v <= baseZ + 1e-9 ? baseZ : undefined
            const loRaised = raised(lo)
            const hiRaised = raised(hi)
            const local = loRaised ?? lo
            const localHi = hiRaised ?? hi
            const k = packKey(ox, oy, z)
            const prev = out.get(k)
            // Two runs over one block — an exit crossed by a stair — are settled by
            // whichever bites deeper, so the block clears both.
            // Keep every plane: the lower one may change within this block.
            const cut: SlopeCut = { axis, lo: local, hi: localHi }
            // The plane is named only where the clamp really holds it: a cut already clear of the
            // base plane is the run's own body, and saying otherwise would tell the reader — and
            // the tests — that a cell was raised when it was not.
            if (baseZ !== undefined && (loRaised !== undefined || hiRaised !== undefined)) cut.base = baseZ
            // An escalator's body is its truss box, narrower than the cell: the filling
            // under it is drawn as that box. A stair's treads run out to the cell edge, so
            // its cut stays cell-wide.
            if (m.type === 'escalator') {
              cut.half = escalatorBodyWidth(m) / 2
              // …and the 扶梯 draws that body itself now, so no filling is derived over it.
              cut.ownBody = true
            }
            if (m.type === 'stair') {
              // A stair leans on the ground it really has and on nothing else: the blocks its
              // flight meets are shaved, the carved passage under it stays open (its own well).
              cut.noFill = true
              // A painted **楼梯** (`cfg.finish`, the 材质 brush on the piece) paints the ground
              // it stands on: the canvas its cut leaves is part of that piece's surface, so it
              // wears the piece's own finish unless the block's own top face was painted.
              if (m.cfg.finish) cut.finish = m.cfg.finish
            }
            const patch: RampSurfacePatch = {
              axis, lo, hi, base: baseZ,
              x0: Math.max(0, (t.alongX ? minAlong : across - half) - x),
              x1: Math.min(1, (t.alongX ? maxAlong : across + half) - x),
              y0: Math.max(0, (t.alongX ? across - half : minAlong) - y),
              y1: Math.min(1, (t.alongX ? across + half : maxAlong) - y),
            }
            if (patch.x1 <= patch.x0 + 1e-9 || patch.y1 <= patch.y0 + 1e-9) continue
            const patches = [...(prev?.patches ?? []), patch]
            if (prev && Math.min(prev.lo, prev.hi) <= Math.min(cut.lo, cut.hi)) Object.assign(cut, prev)
            cut.patches = patches
            out.set(k, cut)
          }
        }
      }
    }
  }
  return out
}

/* ------------------------------------------------------- a run's own body */

/**
 * The boxes a **run's own body** fills, for collisions with flat equipment: one
 * per tile the run sweeps, each cut to the slope *at that tile* — the truss under
 * the local walking line up to the handrail over it (`flightBodyBoxes`).
 *
 * Two things follow, and both are what the builder asks for:
 *   * a **stair**'s treads stop half a landing cell short of each landing
 *     (`stairTreadTrim`), so its landing tiles hold no run at all — the block at
 *     the head (or the foot) of a well is floor a 围栏 may stand on;
 *   * a slab a run merely climbs **underneath** keeps its headroom, so the block
 *     over the lower half of a flight is floor too. A box spanning the whole run
 *     would cover both — the *reservation* (`rampEnvelope`) does, because a second
 *     run must never be dropped through the first, and two runs meet on it.
 *
 * An **escalator** keeps its landing tiles: its truss, step band and balustrades
 * are built from landing centre to landing centre (`render/models.ts`), so its
 * body covers every tile of its run, landings included. A lift is not here at all —
 * its space is the 2 × 2 小 or 3 × 3 大 shaft (`placement.ts`).
 *
 * Returns nothing for a piece that is neither, and for a flight it cannot measure —
 * the caller must then keep the envelope rather than read emptiness as clear space.
 */
export function rampBodyBoxes(m: Module): RampBox[] {
  if (m.type !== 'stair' && m.type !== 'escalator' && m.type !== 'walkway') return []
  const segs = rampSegments(m)
  if (!segs) return []
  // A legacy 1.6 m stair's body crosses into the cells either side of it; every
  // lane-sized piece (the builder's wide stair is lanes) stays inside its own tile.
  const extra = Math.max(0, rampBodyHalf(m) - RAMP_TILE_HALF)
  // A walkway is the escalator's band laid level: the same column of reserved space
  // (its body hangs to `RAMP_FOOT` under the walking line like the truss).
  const drop = m.type === 'stair' ? STAIR_BODY_DROP : RAMP_FOOT
  const out: RampBox[] = []
  for (const s of segs) {
    const boxes = flightBodyBoxes(s, m.type === 'stair', extra, drop)
    if (!boxes) return []
    for (const b of boxes) out.push(orientRampBox(m, b))
  }
  return out
}

/**
 * One tile a flight's body sweeps: the column the run's own walking line passes
 * through, and the line's height where it enters and leaves that column.
 *
 * This is the single sweep both the collision body (`flightBodyBoxes`) and the cut
 * a run makes in the block under it (`rampSlopeCuts`) are read off, so the space
 * equipment is kept out of and the volume removed from a block can never disagree
 * about where a run is.
 */
interface FlightTile {
  x: number
  y: number
  /** True when the run travels along x, so its line slopes along x. */
  alongX: boolean
  /** The walking line at the tile's low edge along the run's axis, metres. */
  a: number
  /** The same at its high edge — `x + 1` when `alongX`, else `y + 1`. */
  b: number
  /** How far the body is slid across from the flight's own walking line, cells. */
  sx: number
  sy: number
}

/**
 * The tiles one flight sweeps, in order. `trimLandings` is the difference between
 * the two kinds of run: a stair's treads stop half a landing cell short at each
 * end (`stairTreadTrim`), an escalator's truss runs landing centre to landing
 * centre and so covers them.
 */
function flightTiles(s: Ramp, trimLandings: boolean): FlightTile[] | null {
  const dx = s.to.x - s.from.x
  const dy = s.to.y - s.from.y
  // Every flight is axis-aligned (a stair turns by quarter turns, an escalator
  // runs along its placement rotation); anything else keeps its envelope.
  if (dx !== 0 && dy !== 0) return null
  const len = Math.hypot(dx, dy)
  // A run with no horizontal sweep has no tiles to sweep: it is a shaft, and
  // every tile question about it is meaningless rather than merely empty.
  if (len < 1e-6) return null
  // The treads cover the span [trim, len − trim] from the lower landing's centre;
  // a cell's own span is (i − 0.5, i + 0.5), so the indices it meets are these.
  // The epsilons keep a span that ends exactly on a cell edge off that cell.
  const trim = trimLandings ? stairTreadTrim(len) : 0
  const alongX = dx !== 0
  const axis = alongX ? 'x' : 'y'
  const start = s.from[axis] + 0.5
  const end = s.to[axis] + 0.5
  const forward = end > start ? 1 : -1
  const first = Math.floor(Math.min(start, end) + trim + 1e-9)
  const last = Math.ceil(Math.max(start, end) - trim - 1e-9) - 1
  const line = walkLine(s, trimLandings)
  const [sx, sy] = [s.sx ?? 0, s.sy ?? 0]
  const out: FlightTile[] = []
  for (let i = first; i <= last; i++) {
    out.push({
      x: alongX ? i : Math.floor(s.from.x),
      y: alongX ? Math.floor(s.from.y) : i,
      alongX,
      a: line((i - start) * forward),
      b: line((i + 1 - start) * forward),
      sx: sx + (alongX ? 0 : s.from.x - Math.floor(s.from.x)),
      sy: sy + (alongX ? s.from.y - Math.floor(s.from.y) : 0),
    })
  }
  return out
}

/**
 * The cells one flight tile's own **band** covers, as `[x, y]` — the blocks its
 * treads / step band fill across the run.
 *
 * `half` is the run's lane half (`rampLaneHalf`). A one-lane run takes the single
 * column its line passes through, a two-lane run the pair, and a 3-lane stair all
 * three. That is what makes a wide stair's ground fit its underside: cutting only
 * the column the tile is named for left the two outer lanes as full-height blocks
 * stepping along the run, up through the treads they stood beside.
 *
 * A flight **slid across its run** (`sx` / `sy`, `stairFlightSlides`) is the reason
 * this is not just `[t.x, t.y]`: a block-grid switchback's runs stand half a block
 * off their landing cells, so each flight's band is centred on the blocks it fills,
 * and a line on an edge belongs to the cells it borders — the same rule the carve
 * applies (`within`'s lane test, whose `gap === 0` case is exactly "the line merely
 * divides this cell").
 *
 * This is the same test the carve makes, read off the tile instead of a cell list: a
 * cell counts when its centre is no further than `half` from the band's centreline.
 */
function cellsOnBand(t: FlightTile, half: number): Array<[number, number]> {
  const across = t.alongX ? t.y + 0.5 + t.sy : t.x + 0.5 + t.sx
  const out: Array<[number, number]> = []
  for (let i = Math.floor(across - half - 0.5); i <= Math.ceil(across + half - 0.5); i++) {
    if (Math.abs(i + 0.5 - across) >= half + 0.5 - 1e-9) continue
    out.push(t.alongX ? [t.x, i] : [i, t.y])
  }
  return out
}

/**
 * The walking line of one flight, `u` cells along the run from the lower landing's
 * centre, as an **absolute** height (the landing surfaces are `from.z + 1` / `to.z + 1`).
 *
 * A **stair** is the exception, and the reason this is not one line: its treads stop
 * `stairTreadTrim` short of each landing centre but still carry the whole rise, so the
 * body under them — stringers and soffit, which the model hangs from that same line —
 * is *steeper* than the landing-to-landing line. Cutting the ground to the shallow line
 * leaves a wedge of daylight under a flight's upper steps and buries the plane in its
 * lower ones; the closer the trim is to a third of the run (a 3-cell turn flight is
 * trimmed by a sixth of it each end), the worse it gets. An escalator's truss really does
 * run landing centre to landing centre, so it keeps the line.
 *
 * It is also what the flight's **base plane** is read off (`rampSlopeCuts`): the line at
 * the lower end of the treads is where the piece stands, and the ground under a stair is
 * never cut below it.
 */
function walkLine(s: Ramp, trimLandings: boolean): (u: number) => number {
  const len = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y)
  const az = s.from.z + 1
  const bz = s.to.z + 1
  const trim = trimLandings ? stairTreadTrim(len) : 0
  const span = len - trim * 2
  return (u: number): number => (trimLandings ? az + (bz - az) * ((u - trim) / span) : az + (bz - az) * (u / len))
}

/**
 * One flight's body boxes, one per swept tile. The tile is widened across the run
 * only for a body wider than a cell, and slid bodily when the body stands off its
 * own walking line.
 *
 * `drop` is how deep the body really hangs under its line, and it is the **drawn**
 * number, not one shared depth: an escalator's truss by `RAMP_FOOT`, a stair's
 * stringers and soffit by `STAIR_BODY_DROP` (`rampSlopeCuts` cuts the ground to the
 * same one). Reserving a stair at the truss's depth kept a bench or a 围栏 out of a
 * 0.29 m band the stair's own model leaves clear.
 */
function flightBodyBoxes(s: Ramp, trimLandings: boolean, extra: number, drop: number): RampBox[] | null {
  const tiles = flightTiles(s, trimLandings)
  if (!tiles) return null
  return tiles.map((t) => {
    const lo = Math.min(t.a, t.b)
    const hi = Math.max(t.a, t.b)
    return {
      x0: t.x - (t.alongX ? 0 : extra) + (t.alongX ? 0 : t.sx),
      y0: t.y - (t.alongX ? extra : 0) + (t.alongX ? t.sy : 0),
      x1: t.x + 1 + (t.alongX ? 0 : extra) + (t.alongX ? 0 : t.sx),
      y1: t.y + 1 + (t.alongX ? extra : 0) + (t.alongX ? t.sy : 0),
      z0: lo - drop - RAMP_CLEAR,
      z1: hi + RAMP_HEADROOM + RAMP_CLEAR,
    }
  })
}

/**
 * True when a candidate ramp would share space with an existing one — the rule
 * that stops a second escalator being dropped immediately below a first. Two
 * runs in adjacent cells are not a clash: each reserves its own tile, so their
 * boxes touch rather than overlap, and a bank of escalators and stairs stands
 * flush with every run keeping its own balustrade. That balustrade is also the
 * barrier the crowd walks around (`rampWalls` in `sim/station.ts`).
 */
export function rampBlocked(modules: readonly Module[], candidate: Module): boolean {
  const cands =
    candidate.type === 'stair' && !candidate.cfg.block ? rampBodyBoxes(candidate) : rampEnvelope(candidate) ? [rampEnvelope(candidate)!] : []
  if (cands.length === 0) return false
  for (const m of modules) {
    if (m === candidate || (candidate.id && m.id === candidate.id)) continue
    // A stair reserves only its slope, never the vertical column beneath it.
    const boxes =
      m.type === 'stair' && !m.cfg.block ? rampBodyBoxes(m) : rampEnvelope(m) ? [rampEnvelope(m)!] : []
    if (boxes.some((e) => cands.some((c) => boxesOverlap(c, e)))) return true
  }
  return false
}

interface Ramp {
  /** Cells retaining real ground below this run after exact underside clipping. */
  groundCells?: ReadonlySet<number>
  from: Vec3i
  to: Vec3i
  /** Vertical clearance above the walking line this run carves, metres. */
  headroom?: number
  /** Half-width of the physical body (treads / step band), metres. */
  bodyHalf: number
  /** Half-width the handrail sweeps, metres. */
  railHalf: number
  /**
   * Half-width, in **cells**, of the lane span the run fills (`rampLaneHalf`): the
   * blocks the carve opens and the cut shaves. Half a cell for a one-lane run;
   * 1.5 for a 3-lane stair.
   */
  coreHalf: number
  /**
   * How far the run's **body** is slid across from its own centreline, in world
   * cells (`stairFlightSlides`). A switchback's return run slides until its
   * balustrade meets the first run's, so its treads, its rails and the corridor it
   * carves all stand off the cell its landings sit on.
   */
  sx?: number
  sy?: number
  /**
   * Plan footprint width (2 or 3 cells) for a vertical elevator shaft. When set,
   * the shaft displaces blocks strictly inside its interior `z ∈ (lo, hi)` across
   * `[from.x, from.x + liftSize) × [from.y, from.y + liftSize)`.
   */
  liftSize?: number
  /** Orientation metadata when the owning ramp/lift stands on a custom `axis` grid. */
  axis?: number
  anchorX?: number
  anchorY?: number
  offsetX?: number
  offsetY?: number
}

function cellLocalCentre(c: Cell, r: Ramp): [number, number] {
  const [wx, wy] = c.plan ? cellWorldCentroid(c) : c.axis ? orientedCellCenter(c.x, c.y, c.axis) : [c.x + 0.5, c.y + 0.5]
  if (!r.axis) return [wx, wy]
  return inverseOrientedModulePoint(
    { x: r.anchorX!, y: r.anchorY!, axis: r.axis, railOffset: [r.offsetX ?? 0, r.offsetY ?? 0] },
    wx,
    wy,
  )
}

/**
 * Only the lower base of an escalator run needs solid floor — or an exit's floor:
 * any cell an exit covers counts, even a hole a ramp carved there. The upper
 * landing and everything between the ends are carved as needed on placement.
 */
export function escalatorBasesSolid(cells: readonly Cell[], modules: readonly Module[], m: Module): boolean {
  if (m.type !== 'escalator') return true
  const planIdx = stationPlanIndex(cells)
  const has = (p: Vec3i): boolean => {
    const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
    if (m.axis || planIdx) {
      const [wx, wy] = m.axis
        ? orientedCellCenter(ox, oy, m.axis)
        : [ox + 0.5 + (m.railOffset?.[0] ?? 0), oy + 0.5 + (m.railOffset?.[1] ?? 0)]
      if (planIdx) {
        const list = planIdx.buckets.get(packKey(Math.floor(wx), Math.floor(wy), oz))
        if (list) {
          for (const e of list) {
            for (const poly of e.polys) if (pointInPolygon(wx, wy, poly, 1e-4)) return true
          }
        }
      }
      const fx = Math.floor(wx), fy = Math.floor(wy)
      if (!planIdx?.planByKey.has(packKey(fx, fy, oz)) &&
        (cells.some((c) => c.fill === 'solid' && c.x === fx && c.y === fy && c.z === oz) ||
          exitFloorAt(modules, fx, fy, oz) ||
          virtualSolidAt(cells, modules, fx, fy, oz))) return true
    }
    return cells.some((c) => c.fill === 'solid' && c.x === ox && c.y === oy && c.z === oz) ||
      exitFloorAt(modules, ox, oy, oz) ||
      virtualSolidAt(cells, modules, ox, oy, oz)
  }
  const baseZ = Math.min(m.from.z, m.to.z)
  return escalatorLandings(m).filter((p) => p.z === baseZ).every(has)
}

/**
 * The straight segments a ramp sweeps: an escalator or lift has one, a stair
 * has one per flight (its turn is a landing the flights meet at). A stair flight
 * also carries the slide of its body from its own walking line, so a switchback's
 * flush return run is carved and reserved where its treads really stand.
 */
function rampSegments(m: Module): Ramp[] | null {
  const type = m.type
  if (type !== 'escalator' && type !== 'walkway' && type !== 'lift' && type !== 'stair') return null
  if (type === 'stair' && m.cfg.block) return null
  const bodyHalf = rampBodyHalf(m)
  const railHalf = rampCorridorHalf(m)
  const coreHalf = rampLaneHalf(m)
  const orient = m.axis
    ? { axis: m.axis, anchorX: m.x, anchorY: m.y, offsetX: m.railOffset?.[0] ?? 0, offsetY: m.railOffset?.[1] ?? 0 }
    : {}
  if (m.type === 'escalator' || m.type === 'walkway') return [{ ...escalatorRun(m), bodyHalf, railHalf, coreHalf, ...orient }]
  if (m.type === 'lift') {
    const lo = Math.min(m.from.z, m.to.z)
    const hi = Math.max(m.from.z, m.to.z)
    return [{
      from: { x: m.x, y: m.y, z: lo },
      to: { x: m.x, y: m.y, z: hi },
      bodyHalf, railHalf, coreHalf,
      liftSize: liftSizeOf(m),
      ...orient,
    }]
  }
  if (m.type === 'stair') return stairSegments(m).map((s) => ({ ...s, ...orient }))
  return null
}

/** A stair's flights as ramp segments, each with its own body slide. */
function stairSegments(m: Extract<Module, { type: 'stair' }>): Ramp[] {
  if (m.cfg.block) return []
  const bodyHalf = rampBodyHalf(m)
  const railHalf = rampCorridorHalf(m)
  const coreHalf = rampLaneHalf(m)
  const slides = stairFlightSlides(m)
  return stairFlights(m).map((f, i) => ({ from: f.from, to: f.to, bodyHalf, railHalf, coreHalf, sx: slides[i].dx, sy: slides[i].dy }))
}

/**
 * Every corridor the placed ramps carve, with the per-type headroom `intrudes`
 * reads: an escalator cuts the taller wall/ceiling corridor, a stair or lift the
 * conservative one. The carve and the block-brush reservation share this single
 * list, so a hand-built block is refused in exactly the cells the carve opens.
 *
 * A **自动步道 is deliberately absent**: a level run climbs through nothing, so it
 * must not carve the floor it lies on. Its side balustrades are still barriers
 * (`rampWalls` in `sim/station.ts`), and its body still reserves its own column
 * for equipment (`rampBodyBoxes`) — but the slab under it stays whole.
 */
const rampListCache = new WeakMap<readonly Module[], Ramp[]>()
const slopeCutCache = new WeakMap<readonly Module[], Map<number, SlopeCut>>()
const ownCutCache = new WeakMap<Module, { landingHeights: string; keys: number[] }>()

/** The carve and scene share the station's exact combined underside patches. */
export function stationRampSlopeCuts(modules: readonly Module[]): Map<number, SlopeCut> {
  let cuts = slopeCutCache.get(modules)
  if (!cuts) {
    cuts = rampSlopeCuts(modules)
    slopeCutCache.set(modules, cuts)
  }
  return cuts
}
interface RampInputs { next:WeakMap<Module,RampInputs>; ramps?:Ramp[] }
const rampInputs:RampInputs={next:new WeakMap()}
function rampList(modules: readonly Module[]): Ramp[] {
  const held = rampListCache.get(modules)
  if (held) return held
  // Only these immutable records affect cuts and landing lifts. A furniture
  // or flat-belt move must not reconstruct every structural ramp in the city.
  const structural=modules.filter(m=>m.type==='stair'||m.type==='escalator'||m.type==='lift'||m.type==='exit')
  let inputs=rampInputs
  for(const mod of structural){
    let next=inputs.next.get(mod)
    if(!next)inputs.next.set(mod,next={next:new WeakMap()})
    inputs=next
  }
  if(inputs.ramps){rampListCache.set(modules,inputs.ramps);return inputs.ramps}
  const ramps: Ramp[] = []
  const cuts = stationRampSlopeCuts(modules)
  const retained = new Set([...cuts].filter(([, cut]) => rampSurfaceRetainsVolume(cut.patches ?? [])).map(([key]) => key))
  const exits = structural.filter(m => m.type === 'exit')
  for (const m of structural) {
    if (m.type !== 'stair' && m.type !== 'escalator' && m.type !== 'lift') continue
    const segs = rampSegments(m)
    if (!segs) continue
    // A cut belonging to a different run cannot excuse blocking this run's corridor.
    let ownCuts: readonly number[] = []
    if (m.type !== 'lift') {
      // An unchanged run's own cut depends on other pieces only through
      // its visual exit-landing heights. Combined cuts still use every run.
      const points = m.type === 'escalator' ? [m.from, m.to] : segs.flatMap(s => [s.from, s.to])
      const landingHeights = points.map(p => exitLandingHeight(exits, p)).join(',')
      let cached = ownCutCache.get(m)
      if (cached?.landingHeights !== landingHeights) {
        cached = { landingHeights, keys: [...rampSlopeCuts([m, ...exits]).keys()] }
        ownCutCache.set(m, cached)
      }
      ownCuts = cached.keys
    }
    const groundCells = new Set(ownCuts.filter(key => retained.has(key)))
    for (const s of segs) ramps.push({ ...s, groundCells, ...(m.type === 'escalator' ? { headroom: ESCALATOR_HEADROOM } : {}) })
  }
  rampListCache.set(modules, ramps)
  inputs.ramps=ramps
  return ramps
}

/**
 * True when a solid cell lies within `half` of a ramp's centreline and above its
 * walking line by no more than the headroom — i.e. the run has to pass through
 * it. The lateral test uses the cell's *near edge* (half a cell closer than its
 * centre), so a block only counts when the swept half-width crosses into it.
 * `headroom` is the clearance above the line; escalators use
 * ESCALATOR_HEADROOM so wall columns along the way are cleared, stairs keep the
 * conservative HEADROOM. A vertical run (lift) has no sweep.
 *
 * `half` decides what "reaches" means:
 *
 *   * a run's **lane half** (`Ramp.coreHalf`, `rampLaneHalf`) asks for the blocks the
 *     run's own treads / step band fill. A line that runs exactly along a cell edge
 *     belongs to the cells it borders: a switchback's runs are slid half a block off
 *     their landing cells (`stairFlightSlides`), so each flight stands its body on a
 *     block boundary and the opening is the pair of blocks that line divides. A
 *     3-lane stair fills three lanes, so all three are its opening.
 *   * a **swept width** (a body, or a handrail) is a volume, and it reaches a block
 *     only when it crosses that block's near edge — merely touching the face of it
 *     is not being inside it (`REACH_EPS`).
 */
function within(c: Cell, r: Ramp, half: number): boolean {
  const ax = r.from.x + 0.5
  const ay = r.from.y + 0.5
  const az = r.from.z + 1
  const dx = r.to.x + 0.5 - ax
  const dy = r.to.y + 0.5 - ay
  const len2 = dx * dx + dy * dy
  if (len2 < 1e-6) return false
  // The body's own line: the centreline slid across by the run's `sx`/`sy`, which
  // is where a switchback's flush return run really sweeps.
  const [lx, ly] = cellLocalCentre(c, r)
  const px = lx - (r.sx ?? 0)
  const py = ly - (r.sy ?? 0)
  const t = ((px - ax) * dx + (py - ay) * dy) / len2
  if (t < 0 || t > 1) return false
  const lateral = Math.abs((px - ax) * dy - (py - ay) * dx) / Math.sqrt(len2)
  // How far the run's line is clear of the cell's near edge. A core keeps the cells
  // its lane span fills, including one its line merely divides (`gap === 0`); a swept
  // width has to cross the edge, so a run built to the block grid — whose rail ends
  // exactly on it — reaches nothing beside its own lanes and leaves the wall whole.
  const gap = Math.max(0, lateral - 0.5)
  if (gap >= half - REACH_EPS) return false
  const h = az + (r.to.z + 1 - az) * t
  const headroom = r.headroom ?? HEADROOM
  // Above the line (so the ramp surfaces through it) but within headroom, and
  // strictly inside the cell rather than exactly at its top (the landing).
  return c.z + 1 > h + EPS && c.z < h + headroom
}

/** The lane corridor minus cells whose exact underside cut retains ground.
 * A walking-line cell may still hold a wedge; it is buildable and must survive
 * carving. A cell with no surviving volume remains an opening. The per-run
 * ownership check prevents another run's cut from excusing this corridor.
 */
function intrudes(c: Cell, r: Ramp): boolean {
  if (r.liftSize) {
    const lo = Math.min(r.from.z, r.to.z)
    const hi = Math.max(r.from.z, r.to.z)
    if (c.z <= lo || c.z >= hi) return false
    if (!r.axis && !c.plan) {
      return c.x >= r.from.x && c.x < r.from.x + r.liftSize &&
        c.y >= r.from.y && c.y < r.from.y + r.liftSize
    }
    const [lx, ly] = cellLocalCentre(c, r)
    return lx > r.from.x + 1e-4 && lx < r.from.x + r.liftSize - 1e-4 &&
      ly > r.from.y + 1e-4 && ly < r.from.y + r.liftSize - 1e-4
  }
  return !r.groundCells?.has(packKey(c.x, c.y, c.z)) && within(c, r, r.coreHalf)
}

/**
 * A partial overlap: the ramp's body (or, for a wall, its handrail) reaches **into**
 * this cell — crosses its near edge, rather than merely touching the face of it
 * (`REACH_EPS`). The block is kept and drawn half a metre thick instead of fully
 * carved, so a wide stair's side columns stay as floor and a railing fits
 * against a wall.
 */
function overlaps(c: Cell, r: Ramp, wall: boolean): boolean {
  return within(c, r, wall ? r.railHalf : r.bodyHalf)
}

const RAMP_BUCKET_SIZE = 16
const rampBuckets = new WeakMap<readonly Ramp[], Map<string, Ramp[]> | null>()

/** Broad phase for authored-cell scans. Preserve run order within each bucket
 * because the first overlapping run decides which side a thin cell keeps. */
function nearbyRamps(ramps: readonly Ramp[]): (x: number, y: number) => readonly Ramp[] {
  let buckets = rampBuckets.get(ramps)
  if (buckets === undefined) {
    buckets = new Map()
    for (const r of ramps) {
      let lx0: number, lx1: number, ly0: number, ly1: number
      if (r.liftSize) {
        lx0 = r.from.x; lx1 = r.from.x + r.liftSize
        ly0 = r.from.y; ly1 = r.from.y + r.liftSize
      } else {
        const reach = Math.max(r.coreHalf, r.railHalf, r.bodyHalf) + 0.5
        lx0 = Math.min(r.from.x, r.to.x) + (r.sx ?? 0) - reach
        lx1 = Math.max(r.from.x, r.to.x) + 1 + (r.sx ?? 0) + reach
        ly0 = Math.min(r.from.y, r.to.y) + (r.sy ?? 0) - reach
        ly1 = Math.max(r.from.y, r.to.y) + 1 + (r.sy ?? 0) + reach
      }
      let wx0 = lx0, wx1 = lx1, wy0 = ly0, wy1 = ly1
      if (r.axis) {
        const frame = { x: r.anchorX!, y: r.anchorY!, axis: r.axis, railOffset: [r.offsetX ?? 0, r.offsetY ?? 0] as [number, number] }
        wx0 = Infinity; wx1 = -Infinity; wy0 = Infinity; wy1 = -Infinity
        for (const [cx, cy] of [[lx0, ly0], [lx1, ly0], [lx1, ly1], [lx0, ly1]]) {
          const [px, py] = orientedModulePoint(frame, cx, cy)
          if (px < wx0) wx0 = px; if (px > wx1) wx1 = px
          if (py < wy0) wy0 = py; if (py > wy1) wy1 = py
        }
      }
      const x0 = Math.floor(wx0 / RAMP_BUCKET_SIZE)
      const x1 = Math.floor(wx1 / RAMP_BUCKET_SIZE)
      const y0 = Math.floor(wy0 / RAMP_BUCKET_SIZE)
      const y1 = Math.floor(wy1 / RAMP_BUCKET_SIZE)
      if (![x0, x1, y0, y1].every(Number.isSafeInteger) || (x1 - x0 + 1) * (y1 - y0 + 1) > 1024) {
        buckets = null
        break
      }
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = `${x},${y}`
        const bucket = buckets.get(key)
        if (bucket) bucket.push(r)
        else buckets.set(key, [r])
      }
    }
    rampBuckets.set(ramps, buckets)
  }
  const empty: readonly Ramp[] = []
  return buckets
    ? (x, y) => buckets.get(`${Math.floor(x / RAMP_BUCKET_SIZE)},${Math.floor(y / RAMP_BUCKET_SIZE)}`) ?? empty
    : () => ramps
}

/**
 * True when a hand-built solid block at `(x, y, z)` would sit inside a ramp's
 * opening — the corridor `carveRampOpenings` clears for a stair, escalator or
 * lift. The block brush asks this before it lays a cell, so a player cannot cover
 * up an auto-generated hole and seal a run in. A protected landing never answers
 * true: it sits exactly on the walking line, not above it.
 *
 * The same precalculated underside patches used by the renderer determine
 * whether a cell retains ground. Even a cell crossing the walking line can
 * retain a wedge: both the brush and the carve preserve that volume.
 */
export function rampOpeningAt(modules: readonly Module[], x: number, y: number, z: number, axis = 0): boolean {
  if (modules.length === 0) return false
  const normAxis = axis ? axisDegrees(axis) : 0
  const cell: Cell = normAxis ? { x, y, z, fill: 'solid', axis: normAxis } : { x, y, z, fill: 'solid' }
  const [bx, by] = normAxis ? orientedCellCenter(x, y, normAxis) : [x, y]
  for (const r of nearbyRamps(rampList(modules))(bx, by)) {
    if (intrudes(cell, r)) return true
  }
  return false
}

/**
 * Every `(x, y)` at level `z` a ramp corridor opens, enumerated by run instead
 * of by window cell (§4.1, the street's derived holes).
 *
 * `withGround` used to ask `rampOpeningAt` per street cell, rebuilding the run
 * list and walking every run for every cell — O(window × runs), ~115 ms of a
 * ~140 ms `withGround` on the 动物园 demo, paid on every commit. A run only
 * reaches the cells around its own segment, so each run scans its bounding box
 * (±2 cells covers the lane span `within` tests, including a switchback's slide
 * and a 3-lane stair's outer lanes) and the same `intrudes` predicate decides.
 * Same answer, O(runs × run length + window).
 */
export function rampOpeningsInWindow(
  modules: readonly Module[],
  z: number,
  w: { x0: number; x1: number; y0: number; y1: number },
): Set<string> {
  const out = new Set<string>()
  const ramps = rampList(modules)
  if (ramps.length === 0) return out
  const probe: Cell = { x: 0, y: 0, z, fill: 'solid' }
  for (const r of ramps) {
    if (r.liftSize) {
      const lo = Math.min(r.from.z, r.to.z)
      const hi = Math.max(r.from.z, r.to.z)
      if (z <= lo || z >= hi) continue
      if (!r.axis) {
        const x0 = Math.max(w.x0, r.from.x)
        const x1 = Math.min(w.x1, r.from.x + r.liftSize - 1)
        const y0 = Math.max(w.y0, r.from.y)
        const y1 = Math.min(w.y1, r.from.y + r.liftSize - 1)
        for (let x = x0; x <= x1; x++) {
          for (let y = y0; y <= y1; y++) out.add(`${x},${y}`)
        }
        continue
      }
    }
    let lx0 = r.liftSize ? r.from.x : Math.floor(Math.min(r.from.x, r.to.x)) - 2
    let lx1 = r.liftSize ? r.from.x + r.liftSize : Math.ceil(Math.max(r.from.x, r.to.x)) + 2
    let ly0 = r.liftSize ? r.from.y : Math.floor(Math.min(r.from.y, r.to.y)) - 2
    let ly1 = r.liftSize ? r.from.y + r.liftSize : Math.ceil(Math.max(r.from.y, r.to.y)) + 2
    if (r.axis) {
      const frame = { x: r.anchorX!, y: r.anchorY!, axis: r.axis, railOffset: [r.offsetX ?? 0, r.offsetY ?? 0] as [number, number] }
      let wx0 = Infinity, wx1 = -Infinity, wy0 = Infinity, wy1 = -Infinity
      for (const [cx, cy] of [[lx0, ly0], [lx1, ly0], [lx1, ly1], [lx0, ly1]]) {
        const [px, py] = orientedModulePoint(frame, cx, cy)
        if (px < wx0) wx0 = px; if (px > wx1) wx1 = px
        if (py < wy0) wy0 = py; if (py > wy1) wy1 = py
      }
      lx0 = Math.floor(wx0) - 1; lx1 = Math.ceil(wx1) + 1
      ly0 = Math.floor(wy0) - 1; ly1 = Math.ceil(wy1) + 1
    }
    const x0 = Math.max(w.x0, lx0)
    const x1 = Math.min(w.x1, lx1)
    const y0 = Math.max(w.y0, ly0)
    const y1 = Math.min(w.y1, ly1)
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        probe.x = x
        probe.y = y
        if (intrudes(probe, r)) out.add(`${x},${y}`)
      }
    }
  }
  return out
}

/**
 * Remove every solid cell that a ramp passes through, in place. Returns how many
 * were removed. Safe to call more than once (idempotent once carved).
 * When `targetModules` is supplied, only those ramps carve cells (while landings
 * across all `modules` remain protected), keeping single-ramp edits local.
 */
export function carveRampOpenings(
  cells: Cell[],
  modules: readonly Module[],
  targetModules: readonly Module[] = modules,
): number {
  const ramps = rampList(targetModules)
  if (ramps.length === 0) return 0
  // Landing cells are the ramp's graph nodes; never carve them, even when two
  // runs share a column (an up and a down escalator side by side), and never
  // carve a stair's half/quarter landing between two flights.
  const protect = new Set<string>()
  const protectPoint = (p: Vec3i): void => {
    protect.add(`${p.x},${p.y},${p.z}`)
  }
  for (const m of modules) {
    if (m.type === 'stair') {
      // A stair's half/quarter landings are its interior graph nodes — never carve them.
      for (const p of stairLandings(m)) {
        const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
        protectPoint({ x: ox, y: oy, z: oz })
      }
    } else if (m.type === 'escalator') {
      // An escalator cuts the full wall/ceiling corridor along its run; only
      // its two landing cells are kept as graph nodes.
      for (const p of escalatorLandings(m)) {
        const [ox, oy, oz] = orientedModuleCell(m, p.x, p.y, p.z)
        protectPoint({ x: ox, y: oy, z: oz })
      }
    } else if (m.type === 'lift') {
      // A lift stands on its base floor at `lo`; every intermediate floor and
      // block strictly inside `(lo, hi)` is displaced like an escalator run.
      const lo = Math.min(m.from.z, m.to.z)
      for (const [lx, ly] of liftFootprintCells(m)) protectPoint({ x: lx, y: ly, z: lo })
    }
  }
  const at = nearbyRamps(ramps)
  const kill = new Set<number>()
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    if (c.fill !== 'solid') continue
    const [cx, cy] = c.plan ? cellWorldCentroid(c) : [c.x + 0.5, c.y + 0.5]
    const nearby = at(Math.floor(cx), Math.floor(cy))
    if (!nearby.length || protect.has(`${c.x},${c.y},${c.z}`)) continue
    // A wall beside a stair/escalator is never carved (the handrail thins it via
    // `rampThinCells`), whereas a block or wall standing strictly inside a lift
    // shaft volume is displaced whole.
    const wall = isWallBlock(c)
    for (const r of nearby) {
      if (wall && !r.liftSize) continue
      if (intrudes(c, r)) {
        kill.add(i)
        break
      }
    }
  }
  if (kill.size === 0) return 0
  // Remember how high the carve opened each column, before compaction.
  const opened = new Map<string, number>()
  for (const i of kill) {
    const c = cells[i]
    const col = `${c.x},${c.y}`
    const prev = opened.get(col)
    if (prev === undefined || c.z > prev) opened.set(col, c.z)
  }
  let w = 0
  for (let i = 0; i < cells.length; i++) {
    if (kill.has(i)) continue
    cells[w++] = cells[i]
  }
  cells.length = w
  // Tag the lowest solid block left directly above each opening. Removing the
  // support leaves it looking like a plate hanging in space, but it is really
  // the ceiling over the shaft and must be cut with the storey it covers.
  const ceiling = new Map<string, number>()
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    const openedZ = opened.get(`${c.x},${c.y}`)
    if (openedZ === undefined || c.z <= openedZ) continue
    const prev = ceiling.get(`${c.x},${c.y}`)
    if (prev === undefined || c.z < cells[prev].z) ceiling.set(`${c.x},${c.y}`, i)
  }
  for (const i of ceiling.values()) {
    const c = cells[i]
    if (c.tags?.includes(OPENING_CEILING)) continue
    cells[i] = { ...c, tags: [...(c.tags ?? []), OPENING_CEILING] }
  }
  return kill.size
}

/**
 * One solid block a ramp has kept and must draw half a block thick, and the half
 * of its cell the panel keeps.
 */
export interface RampThin {
  x: number
  y: number
  z: number
  /**
   * The side the keep-half is on: `e` when the ramp is on the −x side, `w` when it
   * is on +x, and the same for y. The half a metre nearest the ramp is left clear
   * for the body and its handrail. The same vocabulary a player's **半墙** stores
   * (`sim/types.ts` `WallSide`), because the mesher draws both the same way.
   */
  side: WallSide
}

/** A unit cell step as the side it names, for `RampThin.side`. */
function stepSide(sx: number, sy: number): WallSide {
  if (sx > 0) return 'e'
  if (sx < 0) return 'w'
  return sy > 0 ? 'n' : 's'
}

/** The outward side of a cell from a ramp segment, snapped to the dominant axis. */
function outwardSide(c: Cell, r: Ramp): WallSide | null {
  const ax = r.from.x + 0.5
  const ay = r.from.y + 0.5
  const dx = r.to.x + 0.5 - ax
  const dy = r.to.y + 0.5 - ay
  const len2 = dx * dx + dy * dy
  if (len2 < 1e-6) return null
  const [px, py] = cellLocalCentre(c, r)
  const t = ((px - ax) * dx + (py - ay) * dy) / len2
  const cx = ax + t * dx
  const cy = ay + t * dy
  let nx = -dy
  let ny = dx
  const nl = Math.hypot(nx, ny)
  if (nl < 1e-6) return null
  nx /= nl
  ny /= nl
  const d = (px - cx) * nx + (py - cy) * ny
  if (Math.abs(d) < 1e-3) return null
  const s = d > 0 ? 1 : -1
  if (Math.abs(nx) >= Math.abs(ny)) return stepSide(nx * s > 0 ? 1 : -1, 0)
  return stepSide(0, ny * s > 0 ? 1 : -1)
}

/**
 * Every solid block a ramp has kept, with the side the half-block panel goes on.
 * The mesher draws the cell half a block thick on that side (`thinWallCells`
 * hands it over with the player's own 半墙 cells), so the run's body and handrail
 * sit in the clear half while the block the player built stays solid. A wall is
 * thinned when the handrail reaches into it; a floor is thinned only when the body
 * genuinely reaches past the lanes it fills into the cell beside them — an old
 * off-grid 1.6 m stair does, while a narrow escalator's 0.9 m band, a wider
 * escalator's whole-block span, and a catalogue wide
 * stair (whose treads and rails end exactly on the block edges, `rampLaneHalf`) do
 * not, so their side floor stays a full block. Both draw identically
 * now, so the derivation reports the side and nothing else. Derived from
 * cells+modules, so it follows an edit without the document storing anything
 * extra. A **半墙** is the one block it leaves alone: that cell is already drawn
 * half a block thick, on the side the player chose.
 *
 * **A turning stair reaches nothing beside its legs**, and that is by construction rather
 * than by luck: a switchback's run and each leg of a 90° turn are laid at the width of the
 * blocks they fill (`stairSwitchbackRunWidth`, 0.79 / 1.79 / 2.79 m), so their treads and
 * both balustrades end exactly on the cell edges and the wall a player pushes the piece
 * flush against is kept **whole** — the wall the piece hugs is the barrier there,
 * and the model drops the handrail on that side (`stairWallSides`). Only a piece
 * genuinely wider than its own blocks — an old off-grid 1.6 m stair, or a turning piece
 * saved at an older palette width — has a body that crosses into the column beside it.
 */
export function rampThinCells(cells: readonly Cell[], modules: readonly Module[]): RampThin[] {
  const ramps = rampList(modules)
  if (ramps.length === 0) return []
  const at = nearbyRamps(ramps)
  const out: RampThin[] = []
  for (const cell of cells) {
    if (cell.fill !== 'solid') continue
    // A piece the player already cut is left alone: a 半墙 is a half-metre panel
    // standing where they put it, and a 三角 is the 45° wedge they chose, so a ramp
    // never re-derives either one's shape — that would move a block they built. (The
    // carve still keeps the cell — see `carveRampOpenings` — so a cut block beside a
    // run is never opened up.)
    if (shapeOf(cell) !== null) continue
    const wall = isWallBlock(cell)
    const [cx, cy] = cell.plan ? cellWorldCentroid(cell) : [cell.x + 0.5, cell.y + 0.5]
    for (const r of at(Math.floor(cx), Math.floor(cy))) {
      // A retained core is a slope-cut block, not a side panel. The carve used
      // to remove these cells before thinning ever saw them.
      if (!wall && r.groundCells?.has(packKey(cell.x, cell.y, cell.z)) && within(cell, r, r.coreHalf)) continue
      if (!overlaps(cell, r, wall)) continue
      // A non-wall block only needs thinning when the body crosses into it; if
      // the body stays within its own cell, a full block is the correct floor.
      if (!wall && r.bodyHalf <= 0.5 + 1e-9) continue
      const side = outwardSide(cell, r)
      if (side) out.push({ x: cell.x, y: cell.y, z: cell.z, side })
      break
    }
  }
  return out
}

/**
 * Every cell the renderer must draw as **less than a whole block**, and the shape
 * it draws: a 半墙 the player laid (the `half-wall:<side>` tag it stores), a **三角**
 * wedge (`tri-upper:<side>` / `tri-lower:<side>`), plus every block a ramp kept
 * (`rampThinCells`, which skips the tagged ones). One list, so the mesher that draws
 * them, the build ghost that previews them and the 材质 brush that paints their faces
 * cannot disagree about which cells are cut — the defect that left a stair's own half
 * wall unpaintable was the brush not knowing about the derived ones.
 */
type ThinCell = { x: number; y: number; z: number; shape: CellShape }
const thinCellCache = new WeakMap<readonly Cell[], WeakMap<readonly Module[], readonly ThinCell[]>>()
export function thinWallCells(cells: readonly Cell[], modules: readonly Module[]): readonly ThinCell[] {
  let byModules=thinCellCache.get(cells)
  const cached=byModules?.get(modules)
  if(cached)return cached
  const out: Array<{ x: number; y: number; z: number; shape: CellShape }> = []
  for (const cell of cells) {
    const shape = shapeOf(cell)
    if (shape !== null) out.push({ x: cell.x, y: cell.y, z: cell.z, shape })
  }
  for (const t of rampThinCells(cells, modules)) out.push({ x: t.x, y: t.y, z: t.z, shape: { kind: 'half', side: t.side } })
  if(!byModules)thinCellCache.set(cells,byModules=new WeakMap())
  byModules.set(modules,out)
  return out
}

registerDocumentCache((cells, modules, liveCells, liveModules) => {
  if (modules !== liveModules) {
    rampListCache.delete(modules)
    slopeCutCache.delete(modules)
  }
  if (cells !== liveCells) thinCellCache.delete(cells)
  else if (modules !== liveModules) thinCellCache.get(cells)?.delete(modules)
})
