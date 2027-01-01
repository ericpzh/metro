// Stair builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { DEFAULT_MATERIAL } from '../../../sim/finishes.ts'
import { exitLandingHeight } from './ExitLanding.ts'
import { StairBlockModel } from './StairBlockModel.ts'
import { STAIR_STRINGER_T, stairFlightUndersideDetails, stairFoldedLift, stairLandingJoints, stairLandingUndersideDetails, stairStepDetails, stairWallRail } from './StairDetails.ts'
import { applyMetricCladdingUVs } from './RampCladding.ts'
import { PieceBuilder, slab, finishSlab } from '../PieceBuilder.ts'
import type { ModelMaterials, ModuleContext } from '../PieceBuilder.ts'
import { STAIR_BODY_DROP } from '../../../sim/rampSurface.ts'
import { stairTreadWidth, stairFlightSlides, stairFlights, stairLandingJoins, stairLaneMates, stairLandingShape, stairLandingWalls, stairTreadTrim, stairWallSides } from '../../../sim/stairs.ts'
import type { StairFlightSlide, StairLandingEdge, StairLandingJoins, StairLandingSpan, StairLaneMate, StairLandingShape, StairLandingWalls, StairWallSides } from '../../../sim/stairs.ts'
import { orientedModuleCell } from '../../../sim/blockAxis.ts'
import type { Module, Vec3i } from '../../../sim/types.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierCylinderGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'

// Procedural module models — the art pass behind PLAN §3 item 6 ("modules are
// ad-hoc boxes") and the reference photos in `docs/`. Every module the builder
// can place is a small three.js group built from boxes and planes, sharing one
// set of materials so the whole catalogue reads as one kit of steel, enamel,
// glass and screens.
//
//   TVM        售票机     stainless body, green housing, an LCD and a 车票 sign
//   vending    自动售货机  white cabinet, glass drink display, face-pay strip
//   gate       闸机      navy head, screen / reader / QR, red leaf, lane arrow
//   escalator  扶梯      truss, steps, glass balustrade, black handrail
//   exit       出入口    红色钢架, glass walls, a canopy over an up/down pair
//   PSD        站台门    glass screen, white mullions, orange header, red band
//   train      车辆      A/B/C/L stock, window band, livery, doors, two cabs
//
// Coordinate convention matches the mesher: cell (x,y,z) occupies
// [x,x+1]×[y,y+1]×[z,z+1], +z up. A module at (x,y,z) stands on top of its
// block, so its local origin is the cell centre at height z+1. Escalators, PSDs
// and trains are built in world space because they span more than one cell.


/** Keep only the requested BoxGeometry face slice in Low detail (preserving UVs and vertex colors). */
function keepBoxFaces(mesh: THREE.Mesh, axis: 'x' | 'y' | 'z', sign?: -1 | 1): void {
  const index = mesh.geometry.index
  if (!index) return
  const offset = axis === 'x' ? 0 : axis === 'y' ? 12 : 24
  const start = sign === -1 ? offset + 6 : offset
  const count = sign === undefined ? 12 : 6
  mesh.geometry.setIndex(Array.from(index.array.slice(start, start + count)))
  mesh.geometry.clearGroups()
}

/** A flight whose treads are centred on its own walking line. */
const NO_STAIR_SLIDE: StairFlightSlide = { dx: 0, dy: 0 }

/**
 * A staircase (楼梯). One storey of *real* steps, walked both ways: level treads
 * with a riser under each leading edge, not a ramp with grooves. A straight
 * stair is a single flight; a turning style is two flights meeting at a half or
 * quarter landing, which the model draws as a platform in the same surface and
 * the same slab thickness as the treads (the caller keeps the sim nodes).
 *
 * The stair wears the floor it climbs from — the top finish of its lower
 * landing — so a granite hall gets a granite staircase, not a steel one.
 *
 * A narrow stair fits inside one tile, handrails included, so it keeps both
 * of its railings and may stand flush against an escalator or another stair:
 * each run's own balustrade is the barrier between them. New wide stairs span their
 * full width as one model. Legacy lanes of the *same* wide flight are the exception — they drop the rail along the seam and run their
 * treads together, so a 2- or 3-lane stair reads as one wide flight with rails
 * only at its outer edges (`stairLaneMates`). So is a side a **wall hugs from
 * bottom to top** (`stairWallSides`): wall brackets support a slimmer handrail
 * in place of the glass, floor posts and newels.
 */
function buildStair(ctx: ModuleContext, mod: Extract<Module, { type: 'stair' }>): THREE.Group {
  if (mod.cfg.block) return new StairBlockModel(ctx).build(mod)
  const g = new THREE.Group()
  const width = stairTreadWidth(mod)
  const finish = stairFinish(ctx, mod)
  const surface = ctx.finish(finish)
  const flights = stairFlights(mod)
  // Only the module's outer landings stand on a floor of their own; an interior
  // turn landing carries the rail around the corner, so a return there would drop
  // a newel in the middle of the platform.
  const outer = new Set([mod.from, mod.to].map((p) => `${p.x},${p.y},${p.z}`))
  const stairs = modelNeighbours(ctx, 'stair')
  const mates = stairLaneMates(stairs, mod)
  // A switchback's return run is slid flush against the first (`stairFlightSlides`):
  // the treads, the rails and the landing platform follow the band, while the
  // flight's own landings stay on the cells the graph walks.
  const slides = stairFlightSlides(mod)
  const liftSide = mod.cfg.stairLift === 'left' ? 1 : mod.cfg.stairLift === 'right' ? -1 : 0
  const bottomFlight = flights.reduce((low, flight) =>
    Math.min(flight.from.z, flight.to.z) < Math.min(low.from.z, low.to.z) ? flight : low, flights[0])
  for (const [i, f] of flights.entries()) {
    const from = { x: f.from.x, y: f.from.y, z: f.from.z }
    const to = { x: f.to.x, y: f.to.y, z: f.to.z }
    // Rendering, carving and collision share the same block-aligned band.
    const slide = slides[i] ?? NO_STAIR_SLIDE
    const walls = stairWallSides(ctx.data.cells, from, to, width, slide, mod)
    const renderOuter = new Set([from, to].filter((p) => outer.has(`${p.x},${p.y},${p.z}`)).map((p) => `${p.x},${p.y},${p.z + exitLandingHeight(modelNeighbours(ctx, 'exit'), p)}`))
    from.z += exitLandingHeight(modelNeighbours(ctx, 'exit'), f.from)
    to.z += exitLandingHeight(modelNeighbours(ctx, 'exit'), f.to)
    g.add(buildStairFlight(ctx.mats, surface, from, to, width, renderOuter, mates, walls, slide, f === bottomFlight ? liftSide : 0))
  }
  for (let i = 0; i + 1 < flights.length; i++) {
    g.add(buildStairLanding(
      ctx.mats,
      surface,
      flights[i],
      flights[i + 1],
      stairLandingShape(mod, i),
      stairLandingWalls(ctx.data.cells, mod, i),
      { width, incoming: slides[i], outgoing: slides[i + 1] },
      stairLandingJoins(stairs, mod, i),
    ))
  }
  return g
}

/** Tread slab thickness — the stair's walking surface matches a floor slab. */
const STAIR_TREAD_T = 0.09
/** Target riser height; the flight's rise is divided into whole steps. */
const STAIR_RISE = 1 / 6
/** Thickness of the soffit under the treads, metres: its underside is the body line. */
const STAIR_SOFFIT_T = 0.06
/** A turn landing's own platform depth, metres: a half-block slab, never a placed block. */
const STAIR_LANDING_T = 0.5

/**
 * The finish a stair wears: the one painted on the piece itself (`cfg.finish`,
 * 材质), or else the top finish of the cell at its lower landing, falling back to
 * concrete. So a stair in a tiled hall is tiled — unless the player has finished
 * the staircase by hand, in which case that is what its treads, their risers and
 * its half-landing are made of wherever it stands.
 */
function stairFinish(ctx: ModuleContext, mod: Extract<Module, { type: 'stair' }>) {
  if (mod.cfg.finish) return mod.cfg.finish
  const [fx, fy, fz] = orientedModuleCell(mod, mod.from.x, mod.from.y, mod.from.z)
  const at = ctx.data.cells.find((c) => c.x === fx && c.y === fy && c.z === fz)
  return at?.finish?.top ?? DEFAULT_MATERIAL
}

/**
 * One straight flight, in world space, with +x up the horizontal run and +z up.
 * `run` is the horizontal distance, `rise` the storey climb; the treads stay
 * level and the risers stand on each leading edge, so it reads as a staircase.
 * Both sides carry a stringer and a handrail, and each handrail levels off at
 * its landing and turns down into a newel post on the floor.
 *
 * `mates` are the lane flights standing flush beside this one
 * (`stairLaneMates`). Every one of them **joins the steps**: this lane's treads
 * and risers run out to the cell edge, so two lanes side by side never leave a
 * gap between them. Only a mate of the *same* flight — the same `cfg.flight`
 * token, i.e. another lane of one wide stair placed in a single action — also
 * loses this side's stringer, handrail and posts, so a 2- or 3-lane stair reads
 * as one wide flight railed at its outer edges, while two stairs dropped
 * separately keep the rail down the middle between their joined steps. `local +y`
 * is `(-uy, ux)` in world space, which is how a world step becomes a local side.
 *
 * `walls` are the sides a wall hugs from bottom to top (`stairWallSides`), which
 * keep their stringer and get wall-mounted rails in place of the balustrade.
 */
function buildStairFlight(
  mats: ModelMaterials,
  surface: THREE.Material,
  from: Vec3i,
  to: Vec3i,
  width: number,
  outer: ReadonlySet<string> = new Set(),
  mates: readonly StairLaneMate[] = [],
  walls: StairWallSides = { left: false, right: false },
  slide: StairFlightSlide = NO_STAIR_SLIDE,
  liftSide = 0,
): THREE.Group {
  const lower = from.z <= to.z ? from : to
  const upper = from.z <= to.z ? to : from
  const dx = upper.x - lower.x
  const dy = upper.y - lower.y
  const run = Math.hypot(dx, dy)
  const rise = upper.z - lower.z
  const g = new THREE.Group()
  // The band stands `slide` cells across from the flight's own walking line: a
  // switchback's return run is drawn flush against the first, its rails meeting
  // back to back on the seam.
  g.position.set(lower.x + 0.5 + slide.dx, lower.y + 0.5 + slide.dy, lower.z + 1)
  g.rotation.z = Math.atan2(dy, dx) // +x now points up the run

  const half = width / 2
  // `joinSides` reach the cell edge so the steps meet; `openSides` go further and
  // give up their rail, because they are the same staircase as the lane there.
  // `wallSides` use brackets instead of floor-mounted posts.
  const joinSides = new Set<number>()
  const openSides = new Set<number>()
  const wallSides = new Set<number>()
  if (run > 1e-6) {
    const ux = dx / run
    const uy = dy / run
    for (const mate of mates) {
      const s = Math.sign(mate.step[0] * -uy + mate.step[1] * ux)
      if (s === 0) continue
      joinSides.add(s)
      if (mate.sameFlight) openSides.add(s)
    }
    // Local +y is the run's left (`-stairRight`), which is the side `walls.left`
    // names; the sides are otherwise the same numbers the mates above are.
    if (walls.left) wallSides.add(1)
    if (walls.right) wallSides.add(-1)
  }
  const yLo = joinSides.has(-1) ? -0.5 : -half
  const yHi = joinSides.has(1) ? 0.5 : half
  const yMid = (yLo + yHi) / 2
  const yWide = yHi - yLo
  // Trim half a landing cell at each end, so the treads start at the edge of the
  // floor the flight leaves and stop at the edge of the floor it reaches —
  // otherwise the top tread is coplanar with the landing slab and z-fights it.
  // Shared with `rampBodyBoxes`, which reserves exactly the tiles this sweeps, so
  // a landing tile really is free floor in the collision model too.
  const inner = stairTreadTrim(run)
  const stairRun = run - inner * 2
  if (stairRun < 0.2 || rise < 1e-3) {
    // Degenerate flight: a level platform, so the piece is never invisible.
    finishSlab(g, surface, Math.max(run, 0.5) / 2, yMid, -STAIR_TREAD_T / 2, Math.max(run, 0.5), yWide, STAIR_TREAD_T)
    return g
  }

  const steps = Math.max(2, Math.round(rise / STAIR_RISE))
  const stepRise = rise / steps
  const going = stairRun / steps
  for (let i = 0; i < steps; i++) {
    // Tread: level, its top on the step line.
    const tread = finishSlab(g, surface, inner + i * going + going / 2, yMid, (i + 1) * stepRise - STAIR_TREAD_T / 2, going + 0.002, yWide, STAIR_TREAD_T)
    tread.name = 'stair-tread'
    if (isLowDetail()) keepBoxFaces(tread, 'z', 1)
    // Riser under the leading edge, from the tread below up to this one.
    const riser = finishSlab(g, surface, inner + i * going, yMid, i * stepRise + stepRise / 2, 0.05, yWide, stepRise)
    riser.name = 'stair-riser'
    // Retain a vertical face; omit the five hidden sides of each thin slab.
    if (isLowDetail()) keepBoxFaces(riser, 'x', -1)
  }
  stairStepDetails(g, mats, inner, going, stepRise, steps, yLo, yHi)
  if (liftSide && !openSides.has(liftSide)) {
    stairFoldedLift(g, mats, inner, liftSide * (half - 0.045), liftSide)
  }

  // Side stringers, a soffit and a handrail run the incline. `theta` tilts a
  // beam about the width axis so its length follows the slope. Both the stringer
  // and the soffit hang to `STAIR_BODY_DROP` below the walking line — the same
  // plane the ground under the run is cut to (`rampSlopeCuts`), so the ground
  // rises to the underside of the steps instead of stopping short of them.
  //
  // Both beams are **rotated** boxes, so their end faces are square to the slope and their
  // upper corner swings `T·tan θ` past the end of their length. Both are trimmed by exactly
  // that, so the upper corner of each end lands on the treads' own edge — the lower corner
  // stays inside the treads, below the landing's floor — and no part of the flight enters the
  // landing's block: a landing column is deliberately never cut (`rampSlopeCuts` keeps it
  // level: it is the floor the crowd stands on at the foot of the run), so a beam that
  // reached into it was swallowed by the floor it stands on. An overhang *past* the treads
  // (`+0.12`/`+0.06` here once) is the same mistake the other way round: the stringer's low
  // corner ended up 0.37 m inside a block the cut never touches.
  const midX = inner + stairRun / 2
  const theta = Math.atan2(rise, stairRun)
  const slopeLen = Math.hypot(stairRun, rise)
  const underside = rise / 2 - STAIR_BODY_DROP
  /** The length that puts a beam's square-cut lower corner on the treads' edge. */
  const beamLen = (thickness: number): number => slopeLen - thickness * Math.tan(theta)
  // Both ends of every flight meet a vertical landing or floor-slab plane at
  // `x = inner` and `x = inner + stairRun`. Extend the square-cut beam corners
  // to those vertical planes, preserving the sloping top and underside.
  const fitLandingEnds = (mesh: THREE.Mesh): void => {
    const positions = mesh.geometry.getAttribute('position')
    const point = new THREE.Vector3()
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i)
      const side = point.x < 0 ? -1 : 1
      point.applyAxisAngle(new THREE.Vector3(0, 1, 0), -theta)
      const x = side * stairRun / 2
      point.z += (x - point.x) * Math.tan(theta)
      point.x = x
      point.applyAxisAngle(new THREE.Vector3(0, 1, 0), theta)
      positions.setXYZ(i, point.x, point.y, point.z)
    }
    mesh.geometry.computeVertexNormals()
    mesh.geometry.computeBoundingBox()
    mesh.geometry.computeBoundingSphere()
  }
  for (const s of [1, -1]) {
    if (openSides.has(s)) continue
    // The stringer runs the incline on every side the flight keeps, a walled one
    // included: the treads stop at their own edge, so the stringer is what meets
    // the wall.
    // Its outer face meets the rail's outer face, including when a wall replaces
    // the rail: no strip of exposed ground between the stair and its block edge.
    const beam = slab(g, mats.rampCladding, midX, s * (half + 0.05), underside + STAIR_STRINGER_T / (2 * Math.cos(theta)), beamLen(STAIR_STRINGER_T), 0.11, STAIR_STRINGER_T)
    beam.rotation.y = -theta
    beam.name = 'stair-stringer'
    fitLandingEnds(beam)
    applyMetricCladdingUVs(beam.geometry)
    if (isLowDetail()) keepBoxFaces(beam, 'y')
    if (wallSides.has(s)) {
      const acrossX = dx === 0
      const centre = acrossX ? g.position.x : g.position.y
      const outward = s * (acrossX ? -Math.sign(dy) : Math.sign(dx))
      const wall = outward > 0 ? Math.floor(centre + half - 0.5) + 1 : Math.ceil(centre - half - 0.5)
      stairWallRail(g, mats, [inner, 0, 0], 0, stairRun, rise, s * Math.abs(wall - centre), s)
      continue
    }
    // The rail keeps the full incline: it is in the air, so its square ends pass over the
    // landings harmlessly, and the end posts below it stay under the rail. It is a round
    // stainless tube like the station's steel railings, not a black rubber strip.
    const rail = stairRailTube(g, mats.steel, midX, s * (half + 0.07), rise / 2 + 0.95, slopeLen, false)
    rail.rotation.y = -theta
    if (atLeastBalanced()) {
      for (let i = 0; i <= 2; i++) {
        const u = inner + (i / 2) * stairRun
        slab(g, mats.steel, u, s * (half + 0.07), ((u - inner) / stairRun) * rise + 0.47, 0.05, 0.05, 0.94)
      }
    }
    // Vertical panel ends meet the uprights; the top and bottom follow the
    // incline, keeping glass above the treads and below the handrail (§5.1).
    for (let i = 0; i < 2; i++) {
      const x0 = inner + i * stairRun / 2 + 0.03
      const x1 = inner + (i + 1) * stairRun / 2 - 0.03
      const z0 = (x0 - inner) / stairRun * rise
      const z1 = (x1 - inner) / stairRun * rise
      stairGlass(g, mats.glass, s * (half + 0.07), [
        [x0, z0 + 0.09], [x1, z1 + 0.09],
        [x1, z1 + STAIR_RAIL_H - 0.06], [x0, z0 + STAIR_RAIL_H - 0.06],
      ])
    }
  }
  // The soffit runs under the whole joined width, overhanging only on a free
  // side — and never past a cell edge, where the neighbouring lane's own soffit
  // carries on. Its own underside is the body line the ground is cut to.
  const sLo = yLo - (joinSides.has(-1) ? 0 : 0.03)
  const sHi = yHi + (joinSides.has(1) ? 0 : 0.03)
  const soffit = slab(g, mats.rampCladding, midX, (sLo + sHi) / 2, underside + STAIR_SOFFIT_T / (2 * Math.cos(theta)), beamLen(STAIR_SOFFIT_T), sHi - sLo, STAIR_SOFFIT_T)
  soffit.rotation.y = -theta
  soffit.name = 'stair-soffit'
  fitLandingEnds(soffit)
  applyMetricCladdingUVs(soffit.geometry)
  if (isLowDetail()) keepBoxFaces(soffit, 'z', -1)
  // Close the vertical cavity between the soffit and the first riser (bottom) /
  // top tread (top) so neither end of a flight is see-through when viewed from
  // behind or below. Inset 1 mm from the flight end planes to avoid coplanar
  // z-fighting with the stringers, soffit, landing fascia, or adjoining floor blocks.
  const capDepth = Math.min(0.05, going * 0.5)
  const capBottomZ0 = -STAIR_BODY_DROP + 0.002
  const capBottomZ1 = 0.001
  if (capBottomZ1 - capBottomZ0 > 1e-4) {
    const bottomCap = slab(
      g,
      mats.rampCladding,
      inner + 0.001 + capDepth / 2,
      (sLo + sHi) / 2,
      (capBottomZ0 + capBottomZ1) / 2,
      capDepth,
      sHi - sLo,
      capBottomZ1 - capBottomZ0,
    )
    bottomCap.name = 'stair-end-cap'
    applyMetricCladdingUVs(bottomCap.geometry)
    if (isLowDetail()) keepBoxFaces(bottomCap, 'x', -1)
  }
  const capTopZ0 = rise - STAIR_BODY_DROP + 0.002
  const capTopZ1 = rise - STAIR_TREAD_T + 0.002
  if (capTopZ1 - capTopZ0 > 1e-4) {
    const topCap = slab(
      g,
      mats.rampCladding,
      inner + stairRun - 0.001 - capDepth / 2,
      (sLo + sHi) / 2,
      (capTopZ0 + capTopZ1) / 2,
      capDepth,
      sHi - sLo,
      capTopZ1 - capTopZ0,
    )
    topCap.name = 'stair-end-cap'
    applyMetricCladdingUVs(topCap.geometry)
    if (isLowDetail()) keepBoxFaces(topCap, 'x', 1)
  }
  stairFlightUndersideDetails(
    g, mats, midX, sLo, sHi, underside, STAIR_SOFFIT_T, theta,
    beamLen(STAIR_SOFFIT_T),
  )
  // The outer handrails level off at each landing and turn down into a newel
  // post on the floor, so a stair rail wraps round and reaches the ground instead
  // of stopping dead above the last tread. Wall-mounted rails use brackets.
  // In Low detail the continuous incline rail and infill carry the silhouette.
  if (atLeastBalanced()) {
    const arcSteps = isHighDetail() ? 8 : 4
    for (const s of [1, -1]) {
      if (openSides.has(s) || wallSides.has(s)) continue
      const y = s * (half + 0.07)
      for (const o of [-1, 1]) {
        const end = o < 0 ? lower : upper
        if (!outer.has(`${end.x},${end.y},${end.z}`)) continue
        const xEnd = o < 0 ? inner : inner + stairRun
        const floor = o < 0 ? 0 : rise // the landing this end stands on
        const zEnd = floor + STAIR_RAIL_H
        // The horizontal over-run (overlapping the inclined rail's tip, so the
        // mitre between the two leaves no gap), the quarter turn, and the post it
        // turns into.
        stairRailTube(g, mats.steel, xEnd + o * (STAIR_LEAD / 2 - 0.02), y, zEnd, STAIR_LEAD, false)
        const turn = new THREE.Mesh(stairReturnGeo(), mats.steel)
        turn.position.set(xEnd + o * STAIR_LEAD, y, zEnd - STAIR_RETURN_R)
        if (o < 0) turn.rotation.z = Math.PI // bulge outward at both ends
        g.add(turn)
        const post = zEnd - STAIR_RETURN_R - floor
        slab(g, mats.steel, xEnd + o * (STAIR_LEAD + STAIR_RETURN_R), y, floor + post / 2, 0.07, 0.07, post)
        const panelEnd = STAIR_LEAD + STAIR_RETURN_R - 0.04
        const points: Array<[number, number]> = [
          [xEnd + o * 0.03, floor + 0.09], [xEnd + o * panelEnd, floor + 0.09],
        ]
        // Follow the curved return right up to the newel, with a small clearance
        // beneath the steel rail instead of leaving its landing extension open.
        for (let i = arcSteps; i >= 0; i--) {
          const u = STAIR_LEAD + (panelEnd - STAIR_LEAD) * i / arcSteps
          const h = STAIR_RAIL_H - STAIR_RETURN_R
            + Math.sqrt(STAIR_RETURN_R ** 2 - (u - STAIR_LEAD) ** 2) - 0.06
          points.push([xEnd + o * u, floor + h])
        }
        points.push([xEnd + o * 0.03, floor + STAIR_RAIL_H - 0.06])
        stairGlass(g, mats.glass, y, points)
      }
    }
  }
  return g
}

/** Handrail height above the walking line — matches the escalator's rail height. */
const STAIR_RAIL_H = 0.95
/** Radius of a stair's round stainless handrail tube, metres (0.07 m across). */
const STAIR_RAIL_R = 0.035

/**
 * A straight round stainless handrail tube centred on `(x, y, z)`, `length` long
 * along local x (or along y when `alongY`). Matches `fenceTube`'s stainless rail so a
 * stair and the fences that meet it read as one steel railing family. The 16-sided
 * section keeps its extremes on the axes, so the tube fills exactly the 0.07 m square
 * the old rail occupied and still sits flush with the block edge.
 */
function stairRailTube(g: THREE.Group, material: THREE.Material, x: number, y: number, z: number, length: number, alongY: boolean, radius = STAIR_RAIL_R): THREE.Mesh {
  const geo = tierCylinderGeometry(radius, radius, length, 24, 8, 3, true)
  if (!alongY) geo.rotateZ(Math.PI / 2)
  const tube = new THREE.Mesh(geo, material)
  tube.position.set(x, y, z)
  tube.castShadow = true
  tube.receiveShadow = true
  g.add(tube)
  return tube
}
/** How far a stair handrail runs level over its landing, metres. */
const STAIR_LEAD = 0.34
/** Radius of the turn that carries it down into the newel, metres. */
const STAIR_RETURN_R = 0.25

/** A thin glass infill in the flight's x-z plane, centred under its rail. */
function stairGlass(g: THREE.Group, material: THREE.Material, y: number, points: Array<[number, number]>): void {
  if (isLowDetail()) {
    const corners = points.length > 4 ? [points[0], points[1], points[2], points[points.length - 1]] : points
    const geo = new THREE.ShapeGeometry(new THREE.Shape(corners.map(([x, z]) => new THREE.Vector2(x, z))))
    geo.rotateX(Math.PI / 2)
    const pane = new THREE.Mesh(geo, material)
    pane.position.y = y
    g.add(pane)
    return
  }
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)))
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false, steps: 1 })
  geo.rotateX(Math.PI / 2)
  const pane = new THREE.Mesh(geo, material)
  pane.position.y = y + 0.0125
  g.add(pane)
}

/**
 * The quarter-turn a stair handrail makes into its newel post: an arc in the
 * x-z plane from the +x side (tangent vertical, where the post is) up to the top
 * (tangent horizontal, where the level over-run is). Built fresh per use — the
 * caller disposes a module's geometry with its group, so it must not be shared.
 */
function stairReturnGeo(): THREE.TorusGeometry {
  const geo = new THREE.TorusGeometry(STAIR_RETURN_R, 0.035, tierSegments(16, 5, 3), tierSegments(20, 6, 1), Math.PI / 2)
  geo.rotateX(Math.PI / 2) // into the x-z plane: +x → +z
  return geo
}

/**
 * A stair's turn landing: a platform spanning the two flight ends — one block deep along
 * the way the agent crosses it for a 180's half-landing, and the `lanes × lanes` square
 * the two legs meet on for a 90° turn — so the perpendicular width never pinches at the
 * corner. It is **the stair's own equipment**, not a floor block: the platform is a
 * 0.5 m slab (the tread surface over a shallow frame) that hangs at half the stair's
 * rise, and the graph walks it as the stair's virtual landing. Built from the same
 * surface as the treads.
 * A balustrade runs the edges a flight does not attach to, wrapping the outside of the
 * turn and carrying the flight handrails around it. A wall gets a bracketed
 * rail on its stair-facing side.
 */
function buildStairLanding(
  mats: ModelMaterials,
  surface: THREE.Material,
  fin: { from: Vec3i; to: Vec3i },
  fout: { from: Vec3i; to: Vec3i },
  shape: StairLandingShape,
  walls: StairLandingWalls,
  forward?: { width: number; incoming: StairFlightSlide; outgoing: StairFlightSlide },
  joins?: StairLandingJoins,
): THREE.Group {
  const g = new THREE.Group()
  g.name = 'stair-landing'
  const a = fin.to
  const { x0, y0, x1, y1 } = shape
  const cx0 = Math.floor(x0 + 1e-6)
  const cx1 = Math.ceil(x1 - 1e-6)
  const cy0 = Math.floor(y0 + 1e-6)
  const cy1 = Math.ceil(y1 - 1e-6)
  const top = a.z + 1

  const joinSpans = (edge: StairLandingEdge): readonly StairLandingSpan[] => joins?.[edge] ?? []
  const hasFullJoin = (edge: StairLandingEdge): boolean => {
    const lo = edge === 's' || edge === 'n' ? cx0 : cy0
    const hi = edge === 's' || edge === 'n' ? cx1 : cy1
    return joinSpans(edge).some((s) => s.lo <= lo + 1e-6 && s.hi >= hi - 1e-6)
  }
  const hasJoinAt = (edge: StairLandingEdge, u: number): boolean =>
    joinSpans(edge).some((s) => s.lo - 1e-6 <= u && u <= s.hi + 1e-6)

  // Expand the slab out to the grid seam on fully joined edges so adjacent
  // multi-run stair landings meet without a gap, and bridge partial overlaps
  // only along their shared spans.
  const sx0 = hasFullJoin('w') && x0 > cx0 ? cx0 : x0
  const sx1 = hasFullJoin('e') && x1 < cx1 ? cx1 : x1
  const sy0 = hasFullJoin('s') && y0 > cy0 ? cy0 : y0
  const sy1 = hasFullJoin('n') && y1 < cy1 ? cy1 : y1
  const addSlab = (ax0: number, ay0: number, ax1: number, ay1: number): void => {
    const w = ax1 - ax0
    const d = ay1 - ay0
    if (w <= 1e-4 || d <= 1e-4) return
    const mx = (ax0 + ax1) / 2
    const my = (ay0 + ay1) / 2
    // The platform's own 0.5 m depth: a tread-thick walking surface over a shallow
    // frame, so the landing is part of the piece rather than a placed block.
    const surfaceTop = finishSlab(g, surface, mx, my, top - STAIR_TREAD_T / 2, w, d, STAIR_TREAD_T)
    surfaceTop.name = 'stair-landing-surface'
    if (isLowDetail()) keepBoxFaces(surfaceTop, 'z', 1)
    stairLandingJoints(g, mats, ax0, ay0, ax1, ay1, top)
    const frame = slab(g, mats.rampCladding, mx, my, top - STAIR_TREAD_T - (STAIR_LANDING_T - STAIR_TREAD_T) / 2, w, d, STAIR_LANDING_T - STAIR_TREAD_T)
    frame.name = 'stair-landing-frame'
    applyMetricCladdingUVs(frame.geometry)
    stairLandingUndersideDetails(g, mats, ax0, ay0, ax1, ay1, top - STAIR_LANDING_T)
  }
  addSlab(sx0, sy0, sx1, sy1)
  if (joins) {
    if (!hasFullJoin('w') && sx0 > cx0 + 1e-4) {
      for (const s of joins.w) addSlab(cx0, Math.max(sy0, s.lo), sx0, Math.min(sy1, s.hi))
    }
    if (!hasFullJoin('e') && sx1 < cx1 - 1e-4) {
      for (const s of joins.e) addSlab(sx1, Math.max(sy0, s.lo), cx1, Math.min(sy1, s.hi))
    }
    if (!hasFullJoin('s') && sy0 > cy0 + 1e-4) {
      for (const s of joins.s) {
        const px0 = s.lo <= cx0 + 1e-6 && hasJoinAt('w', cy0) ? cx0 : Math.max(sx0, s.lo)
        const px1 = s.hi >= cx1 - 1e-6 && hasJoinAt('e', cy0) ? cx1 : Math.min(sx1, s.hi)
        addSlab(px0, cy0, px1, sy0)
      }
    }
    if (!hasFullJoin('n') && sy1 < cy1 - 1e-4) {
      for (const s of joins.n) {
        const px0 = s.lo <= cx0 + 1e-6 && hasJoinAt('w', cy1) ? cx0 : Math.max(sx0, s.lo)
        const px1 = s.hi >= cx1 - 1e-6 && hasJoinAt('e', cy1) ? cx1 : Math.min(sx1, s.hi)
        addSlab(px0, sy1, px1, cy1)
      }
    }
  }

  // Which perimeter edges a flight attaches to: the side the flight body sits
  // on, snapped to the dominant axis. The others get a balustrade — unless a wall
  // hugs them, because then the balustrade would be the barrier drawn twice.
  const attached = new Set<string>()
  const attachEdge = (from: Vec3i, to: Vec3i): void => {
    const dx = to.x - from.x
    const dy = to.y - from.y
    attached.add(Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 'n' : 's')
  }
  attachEdge(fin.to, fin.from) // the incoming flight, behind the landing
  attachEdge(fout.from, fout.to) // the outgoing flight, beyond the landing

  const RAIL = 0.95
  // Each platform axis may end at a tread edge or a whole landing-cell edge.
  // Resolve its rail line from the adjoining flight rather than a fixed inset.
  const railLine = (axis: 'x' | 'y', edge: number): number => {
    const candidates: number[] = []
    for (const [f, slide] of [[fin, forward?.incoming], [fout, forward?.outgoing]] as const) {
      if (!forward || f.from[axis] !== f.to[axis]) continue
      const centre = f.from[axis] + 0.5 + (axis === 'x' ? slide?.dx ?? 0 : slide?.dy ?? 0)
      candidates.push(centre - forward.width / 2 - 0.07, centre + forward.width / 2 + 0.07)
    }
    const closest = candidates.sort((a, b) => Math.abs(a - edge) - Math.abs(b - edge))[0]
    return closest !== undefined && Math.abs(closest - edge) < 0.22 ? closest : edge
  }
  const rx0 = railLine('x', x0), rx1 = railLine('x', x1)
  const ry0 = railLine('y', y0), ry1 = railLine('y', y1)
  const rail = (edge: StairLandingEdge, start: number, end: number, flushLo = false, flushHi = false): void => {
    const length = end - start
    if (length <= 0.01) return
    const mid = (start + end) / 2
    const postLo = start + (flushLo ? 0.025 : 0.07)
    const postHi = end - (flushHi ? 0.025 : 0.07)
    const glassLo = start + (flushLo ? 0.05 : 0.1)
    const glassHi = end - (flushHi ? 0.05 : 0.1)
    const glassLen = Math.max(0.01, glassHi - glassLo)
    const glassMid = (glassLo + glassHi) / 2
    if (edge === 's' || edge === 'n') {
      const y = edge === 's' ? ry0 : ry1
      stairRailTube(g, mats.steel, mid, y, top + RAIL, length, false, 0.03)
      const pane = new THREE.Mesh(tierPanelGeometry(glassLen, 0.025, RAIL - 0.16, 'y'), mats.glass)
      pane.position.set(glassMid, y, top + RAIL / 2)
      g.add(pane)
      if (atLeastBalanced()) for (const px of [postLo, postHi]) slab(g, mats.steel, px, y, top + RAIL / 2, 0.05, 0.05, RAIL)
    } else {
      const x = edge === 'w' ? rx0 : rx1
      stairRailTube(g, mats.steel, x, mid, top + RAIL, length, true, 0.03)
      const pane = new THREE.Mesh(tierPanelGeometry(0.025, glassLen, RAIL - 0.16, 'x'), mats.glass)
      pane.position.set(x, glassMid, top + RAIL / 2)
      g.add(pane)
      if (atLeastBalanced()) for (const py of [postLo, postHi]) slab(g, mats.steel, x, py, top + RAIL / 2, 0.05, 0.05, RAIL)
    }
  }
  interface RailSegment { lo: number; hi: number; flushLo: boolean; flushHi: boolean }
  const subtractJoins = (segments: RailSegment[], cuts: readonly StairLandingSpan[]): RailSegment[] => {
    let cur = segments
    for (const cut of cuts) {
      const next: RailSegment[] = []
      for (const seg of cur) {
        if (cut.hi <= seg.lo + 1e-4 || cut.lo >= seg.hi - 1e-4) {
          next.push(seg)
          continue
        }
        if (cut.lo - seg.lo > 0.1) next.push({ lo: seg.lo, hi: cut.lo, flushLo: seg.flushLo, flushHi: true })
        if (seg.hi - cut.hi > 0.1) next.push({ lo: cut.hi, hi: seg.hi, flushLo: true, flushHi: seg.flushHi })
      }
      cur = next
    }
    return cur
  }
  const edges: Array<keyof StairLandingWalls> = ['s', 'n', 'w', 'e']
  const forwardOffset = (fin.to.x - fin.from.x) * (fout.to.x - fout.from.x)
    + (fin.to.y - fin.from.y) * (fout.to.y - fout.from.y) > 0
  for (const edge of edges) {
    const horizontal = edge === 's' || edge === 'n'
    const seamCoord = edge === 's' ? cy0 : edge === 'n' ? cy1 : edge === 'w' ? cx0 : cx1
    const flushLo = horizontal ? hasJoinAt('w', seamCoord) : hasJoinAt('s', seamCoord)
    const flushHi = horizontal ? hasJoinAt('e', seamCoord) : hasJoinAt('n', seamCoord)
    const extStart = horizontal ? (flushLo ? cx0 : rx0) : (flushLo ? cy0 : ry0)
    const extEnd = horizontal ? (flushHi ? cx1 : rx1) : (flushHi ? cy1 : ry1)
    const baseSegments: RailSegment[] = []
    if (!attached.has(edge)) {
      baseSegments.push({ lo: extStart, hi: extEnd, flushLo, flushHi })
    } else if (forward && forwardOffset) {
      // Forward offset flights attach to opposite halves; rail the exposed remainder.
      const incomingEdge = Math.abs(fin.from.x - a.x) >= Math.abs(fin.from.y - a.y)
        ? (fin.from.x > a.x ? 'e' : 'w') : (fin.from.y > a.y ? 'n' : 's')
      const end = edge === incomingEdge ? fin.to : fout.from
      const slide = edge === incomingEdge ? forward.incoming : forward.outgoing
      const centre = horizontal ? end.x + 0.5 + slide.dx : end.y + 0.5 + slide.dy
      const lo = horizontal ? x0 : y0
      const hi = horizontal ? x1 : y1
      const openLo = centre - forward.width / 2
      const openHi = centre + forward.width / 2
      if (openLo - lo > 0.1) baseSegments.push({ lo: extStart, hi: openLo - 0.07, flushLo, flushHi: false })
      if (hi - openHi > 0.1) baseSegments.push({ lo: openHi + 0.07, hi: extEnd, flushLo: false, flushHi })
    }
    for (const seg of subtractJoins(baseSegments, joinSpans(edge))) {
      if (walls[edge]) {
        const wall = edge === 's' ? cy0 : edge === 'n' ? cy1 : edge === 'w' ? cx0 : cx1
        const origin: [number, number, number] = horizontal ? [seg.lo, wall, top] : [wall, seg.lo, top]
        const side = edge === 'n' || edge === 'w' ? 1 : -1
        if (seg.hi - seg.lo > 0.15) stairWallRail(g, mats, origin, horizontal ? 0 : Math.PI / 2, seg.hi - seg.lo, 0, 0, side)
      } else {
        rail(edge, seg.lo, seg.hi, seg.flushLo, seg.flushHi)
      }
    }
  }
  return g
}

export class StairModel extends PieceBuilder {
  readonly kind = 'stair'
  build(mod: Extract<Module, { type: 'stair' }>): THREE.Group {
    return buildStair(this.ctx, mod)
  }
}
