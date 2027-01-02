import { isTwoWheelerVariant, parkedSpec } from './parkedVehicles.ts'
import { PARKING_LOT_HEIGHT, parkingGateHeight, parkingLotCells, parkingModuleWorldBounds, roadConnectsToParkingLot } from './parkingLot.ts'
import { roadFootprintCells, roadFrame, roadLayout, roadLocalCoords, roadPoint } from './roads.ts'
import { RECHARGE_KIOSK, WALL_RECHARGE } from './ticketMachines.ts'
import { roadSurfaceReason } from './roadPlacement.ts'
import { MAX_DRAG_CELLS, ROAD_LANE_WIDTH, STOREY_HEIGHT } from './constants.ts'
import { trafficLightSpec } from './trafficLights.ts'
import { msg } from './i18n.ts'
import {
  bracketFaceSupported, bracketFaceSupportedOnRect, bracketIntersectsCell, bracketPlan, snapBracketFace,
  snapBracketFaceOnRect, snapWallFace, snapWallFaceOnRect, wallFaceEnvelope, wallFacePlan, wallFaceSupported,
  type BracketFace, type WallFaceSpec,
} from './bracketFaces.ts'
import { firstAuthoredCell, hasAuthoredSolid, solidCellKeySet, solidCellsInBounds } from './solidCellIndex.ts'
import { noiseBarrierVariant, noiseBarrierHeight, noiseBarrierOffset } from './noiseBarriers.ts'
import { effectiveModuleAlign, effectiveModuleSpanAlign, moduleAlignWorldOffset, type ModuleAlign } from './moduleAlign.ts'
import { blockIndex, type BlockIndex } from './blockIndex.ts'
import { isFlatOutdoorSurface, isOutdoorSurface, outdoorSurfaceHeightOf, outdoorSurfaceIndex, sameOutdoorSurface, surfaceAxisKey, surfaceKey } from './outdoorSurfaces.ts'
import { registerDocumentCache } from './documentCaches.ts'
import { hasRoundTunnel, roundTunnelContains, roundTunnels, tunnelBounds, tunnelCellAt, tunnelCells, TUNNEL_FIXTURE_SIZE } from './tunnel.ts'
export { isOutdoorSurface } from './outdoorSurfaces.ts'
// Equipment footprints and collision, GAME-SPEC §5.
//
// Everything the builder drops is a module with a real plan footprint and a
// height. Two modules may not share space: a gate cannot be dropped inside a
// ticket machine, a second TVM cannot sit on the first, and an exit head-house
// keeps its whole enclosure clear. Ramps already had their own collision
// (`rampEnvelope` / `rampBlocked` in `openings.ts`, tuned for the vertical
// corridor); this module folds them into one envelope any equipment can be
// tested against, and adds the flat, floor-standing modules — with one exception:
// a **run** met by a flat piece is measured by the slope it actually draws
// (`rampBodyBoxes`), because a stair's treads stop at the edge of each landing tile
// and any floor a flight passes under keeps its headroom. Those blocks are floor, so
// a 围栏 may guard the head of a well or stand on the slab over a flight; two runs
// still meet on the full reservation, so runs can never be stacked.
//
// Pure data — no three, no DOM.

import { counterSpec, counterCells } from './counters.ts'
import { shelfSpec, shelfCells } from './shelves.ts'
import { vendingCells, vendingSpec } from './vendingMachines.ts'
import { treeSpec } from './trees.ts'
import { extinguisherCells, extinguisherSpec } from './extinguishers.ts'
import { hangerBoxes, hangerCells, hangerConflictBoxes, hangerPostCells, hangerRoofMissing, hangerSupports, HANGER_BAR_DEPTH, HANGER_BAR_TOP, HANGER_POST_BAR_TOP } from './hangers.ts'
import { fenceArms, fenceConnectionIndex, fenceSubVariant, fenceWorldCentre, type FenceNeighbours } from './fences.ts'
import { isPsdCornerPair, isPsdEndCover, isPsdEndCoverAt, isPsdEndCoverSupport, isPsdEndJoin, psdEndCoverRect, psdEndOffset, psdEndSpan, snapPsdEnd, snapPsdEndCover } from './psdEnds.ts'
import { floorDecorCells, floorDecorSpec, floorDecorBounds, isFloorSticker, snapBoardingMark, tactileWorldCentre } from './floorDecor.ts'
import { VENT_WIDTH, VENT_DEPTH, ventCeilingZ } from './vents.ts'
import { isWallLight, LIGHT_DEPTH, lightCeilingZ, lightOffset, lightSpec } from './lights.ts'
import { EXIT_LIGHT_FLOOR, EXIT_LIGHT_WALL, isWallExitLight } from './exitLights.ts'
import { COMPACT_AC_WALL, isWallAcUnit } from './acUnits.ts'
import { canopyBodyBoxes, canopyPostCells, CANOPY_ROOF_DROP, pillarSupportsBridge, pillarWidth, pillarOffset, ROOF_THICKNESS, TRUSS_ROOF_BASE, trussRoofTop, BRIDGE_DECK_DEPTH, bridgeBarrierTop } from './structures.ts'
import { EXIT_L, attachedExitLift, exitDoorCell, exitSpan, exitFloorAt, exitLiftBay, isExitHeadHouse } from './exits.ts'
import { calligraphyBottom, calligraphyCourses } from './calligraphy.ts'
import { GLASS_FRAME, glassModuleSpec, glassSpec, glassStandsOnFloor, glassWallCourses } from './glassPanels.ts'
import { mirrorCells, mirrorSpan, mirrorWallCourses } from './mirrors.ts'
import { doorHeightOf, doorPanelHeight, doorSpec } from './doors.ts'
import { GROUND_Z, groundHoleAt, groundHoleReader, virtualSolidAt } from './ground.ts'
import { lineMapSpec, LINE_MAP_FRAME_PAD, lineMapWallCourses } from './linemaps.ts'
import { liftFootprintCells, liftSizeOf } from './lifts.ts'
import { billboardSpec } from './billboards.ts'
import { escalatorBasesSolid, rampBodyBoxes, rampEnvelope, rampOpeningAt } from './openings.ts'
import { escalatorLandings } from './escalators.ts'
import { walkwayCoveredCells, walkwayLandings } from './walkways.ts'
import { PANEL_MIN_H, mountedSignBoards, signBoardsOf, signBoardsPanel, signMountOf, signMountSpec, signWallCourses } from './sign.ts'
import { BOOTH_SIGN_PANEL_Z, WALL_SIGN_STAND_OFF, boothHoldsSign, boothSignFits, boothSupportsSign, snapSignToBooth } from './boothSigns.ts'
import { PSD_FULL_HEIGHT, psdFullHeight, PSD_HALF_HEIGHT } from './constants.ts'
import { edgeCells, normRot, rotateLocal, trackCellAt, trackCells } from './track.ts'
import { axisDegrees, axisStep, moduleAxisDegrees, moduleRot, orientedCellCenter, orientedModuleAnchor, orientedModuleCell } from './blockAxis.ts'
import { pointInPolygon, stationPlanIndex } from './blockPlans.ts'
import { monitorCells } from './monitors.ts'
import { RAIL_SIGNAL_HEIGHT, RAIL_SIGNAL_SCALE, STREET_LAMP_HEIGHT } from './constants.ts'
import { tvBackToBack, tvFacing } from './tvs.ts'
import { OUTDOOR_SURFACE_HEIGHT } from './constants.ts'
import { centerWallOf, HALF_WALL, halfWallMask, halfWallSide, isWallBlock, packKey, shapeCutMask, shapeOf, triangleOf, wallCutMask, type Cell, type CellShape, type GlassVariant, type LineDef, type Module, type Vec3i, type WallSide } from './types.ts'

/** An axis-aligned world-space box, half-open: [x0,x1) × [y0,y1) × [z0,z1), with optional 2D OBB for rotated modules. */
export interface ModuleBox {
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
  obb?: { cx: number; cy: number; hw: number; hd: number; ux: number; uy: number }
}

/**
 * How far a 广告牌's housing stands off the wall it is bolted to, either side of the
 * wall's own face, metres. The drawn panel (`models/pieces/BillboardModel.ts`) hangs
 * from `−0.5` (the backing, on the wall's centre line) out to `−0.315` (the lit
 * face), so this is that housing with a little clearance. It makes the poster's
 * collision box a **slab on a wall** rather than a cell: the room in front of it,
 * three courses deep, is not the poster's to reserve.
 */
const PANEL_DEPTH = 0.25

/** Clearance round a 广告牌's poster for its frame and its 广告 bar, metres. */
const FRAME_PAD = 0.14

/** How tall a body of each flat module stands above its cell top, metres. */
const FLAT_HEIGHT: Record<'gate' | 'fence' | 'tvm' | 'bench' | 'cubicle' | 'sink' | 'bin' | 'clock' | 'cctv' | 'tv' | 'sign' | 'retail' | 'shop' | 'booth' | 'platform-edge' | 'track', number> = {
  gate: 1.3,
  fence: 1.0,
  tvm: 1.9,
  bench: 1.0,
  cubicle: 1.8,
  sink: 0.9,
  bin: 0.95,
  tv: 4.0,
  // A ceiling-hung 指示牌 / 电视 / 时钟 / 监控 spans the whole storey, from the floor
  // top to the ceiling one grid step up, so its envelope is the full column (and it
  // is found/blocked like any other equipment). The clock's dial and the camera's
  // head both sit inside that column — the piece is hung, so the air under it is
  // reserved rather than free floor.
  sign: 4.0,
  clock: 4.0,
  cctv: 4.0,
  retail: 3.6,
  shop: 3.6,
  booth: 2.4,
  'platform-edge': PSD_FULL_HEIGHT,
  track: 0.3,
}

/**
 * The axis-aligned world box covering a list of cells from `z0` to `z1`. A
 * quarter-turn keeps a track piece axis-aligned, so the bounding box of its
 * cells is exact rather than an over-estimate.
 */
function cellsAabb(cells: ReadonlyArray<[number, number, number]>, z0: number, z1: number): ModuleBox {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of cells) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + 1)
    y1 = Math.max(y1, y + 1)
  }
  return { x0, y0, z0, x1, y1, z1 }
}

/**
 * Every world cell a billboard's run covers: `w` cells along its local +x,
 * quarter-turned by `rot`. Mirrors `edgeCells` for a platform-edge.
 */
export function billboardCells(m: Extract<Module, { type: 'billboard' }>): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (let i = 0; i < m.w; i++) {
    const [dx, dy] = rotateLocal(m.rot, i, 0)
    out.push([m.x + dx, m.y + dy, m.z])
  }
  return out
}

/**
 * Every world cell a bench's run covers: `w` cells along its local +x,
 * quarter-turned by `rot`. Mirrors `billboardCells` for a platform-edge. A
 * legacy bench with no `w` is the single-cell 1 m piece.
 */
export function benchCells(m: Extract<Module, { type: 'bench' }>): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  const w = m.w ?? 1
  for (let i = 0; i < w; i++) {
    const [dx, dy] = rotateLocal(m.rot, i, 0)
    const [nx, ny] = axisStep(m.x, m.y, m.z, m.axis, dx, dy)
    out.push([nx, ny, m.z])
  }
  return out
}

/** The same walk for one of the newer runs: `w` cells along local +x. */
function runCells(m: { x: number; y: number; z: number; w: number; rot?: number; axis?: number }): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  const w = m.w > 0 ? m.w : 1
  for (let i = 0; i < w; i++) {
    const [dx, dy] = rotateLocal(m.rot, i, 0)
    const [nx, ny] = axisStep(m.x, m.y, m.z, m.axis, dx, dy)
    out.push([nx, ny, m.z])
  }
  return out
}

/** Every cell a 玻璃板's run covers (`w` cells along local +x). */
export function glassCells(m: Extract<Module, { type: 'glass' }>): Array<[number, number, number]> {
  return runCells({ x: m.x, y: m.y, z: m.z, w: m.w, rot: m.rot, axis: m.axis })
}

/** True when `m` is a floor-standing 玻璃幕墙 (as opposed to a wall-mounted 玻璃板). */
export function isFloorCurtain(m: Module | undefined | null): m is Extract<Module, { type: 'glass' }> {
  return !!m && m.type === 'glass' && glassStandsOnFloor(glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight))
}

/** True when a floor-standing 玻璃幕墙 may stack directly on top of `m` (another curtain wall or a standing door). */
export function isCurtainStackHost(m: Module | undefined | null): m is Extract<Module, { type: 'glass' | 'door' }> {
  return isFloorCurtain(m) || (!!m && m.type === 'door')
}

/** Elevation `z` at which a floor-standing 玻璃幕墙 rests directly on top of `host`. */
export function curtainStackHostTopZ(host: Extract<Module, { type: 'glass' | 'door' }>): number {
  return host.type === 'door'
    ? host.z + doorHeightOf(host.cfg?.height)
    : host.z + glassModuleSpec(host.cfg?.variant, host.cfg?.curtainHeight).h
}

/** Every cell along a curtain stack host's run (`w` cells along local +x). */
export function curtainStackHostCells(host: Extract<Module, { type: 'glass' | 'door' }>): Array<[number, number, number]> {
  return host.type === 'door' ? doorCells(host) : glassCells(host)
}

/**
 * The run cell of a curtain stack `host` (floor-standing curtain or door) closest to world `point`,
 * projected onto `host`'s own local run axis so ray hits on the exterior leading edge never
 * round off into the neighbouring tile.
 */
export function curtainStackCell(
  host: Extract<Module, { type: 'glass' | 'door' }>,
  point?: readonly [number, number, number?],
): [number, number] {
  const run = curtainStackHostCells(host)
  if (!point || run.length <= 1) return [run[0][0], run[0][1]]
  const [ox, oy] = host.railOffset ?? [0, 0]
  const [along] = rotateLocal(-moduleRot(host), point[0] - (host.x + 0.5 + ox), point[1] - (host.y + 0.5 + oy))
  const idx = Math.max(0, Math.min(run.length - 1, Math.round(along)))
  return [run[idx][0], run[idx][1]]
}

/**
 * Alignment a floor-standing 玻璃幕墙 needs at `targetRot` to sit on the exact same
 * physical tile line (edge / center / front) as a coplanar lower host at `(hostRot, hostAlign)`.
 */
export function curtainStackAlignForRot(
  hostRot: number,
  hostAlign: ModuleAlign,
  targetRot: number,
): ModuleAlign {
  if (normRot(targetRot) === normRot(hostRot)) return hostAlign
  if (hostAlign === 'center') return 'center'
  return hostAlign === 'front' ? 'edge' : 'front'
}

/**
 * True when `(rot, align)` sits on the exact same physical tile line as `(hostRot, hostAlign)` —
 * either same facing and same align, or rotated 180° with opposite edge align (or shared center).
 */
export function curtainStackLineMatches(
  hostRot: number,
  hostAlign: ModuleAlign,
  rot: number,
  align: ModuleAlign,
): boolean {
  const hRot = normRot(hostRot)
  const tRot = normRot(rot)
  if (hRot % 2 !== tRot % 2) return false
  return align === curtainStackAlignForRot(hRot, hostAlign, tRot)
}

/**
 * True when a floor-standing curtain cell `(bx, by)` at elevation `z` with facing `rot`
 * and tile alignment `align` rests directly on top of a coplanar lower floor-standing
 * curtain wall or standing door whose top meets `z`.
 */
export function curtainStackSupportedCell(
  modules: readonly Module[],
  bx: number,
  by: number,
  z: number,
  rot: number,
  excludeId?: string,
  align: ModuleAlign = 'edge',
  axis = 0,
): boolean {
  const wantRot = normRot(rot)
  for (const other of modules) {
    if (!isCurtainStackHost(other) || (excludeId !== undefined && other.id === excludeId)) continue
    if ((other.axis ?? 0) !== axis) continue
    if (!curtainStackLineMatches(other.rot ?? 0, effectiveModuleAlign(other), wantRot, align)) continue
    if (curtainStackHostTopZ(other) !== z) continue
    if (curtainStackHostCells(other).some(([cx, cy]) => cx === bx && cy === by)) return true
  }
  return false
}

/**
 * Snap a floor-standing 玻璃幕墙 onto the top of a lower curtain or door `host` (or any
 * coplanar lower curtain/door whose top matches `curtain.z`). Aligns elevation and physical
 * tile line with `host` (preserving a 180° flip of `curtain.rot` by mirroring `'edge' ↔ 'front'`
 * so rotating a stacked glass panel on a door or lower curtain works cleanly) and clamps
 * multi-cell widths inward into the contiguous supported row along the run axis.
 */
export function snapCurtainToStack(
  curtain: Extract<Module, { type: 'glass' }>,
  host: Extract<Module, { type: 'glass' | 'door' }>,
  nearCell: readonly [number, number],
  modules: readonly Module[],
  cells: readonly Cell[],
): Extract<Module, { type: 'glass' }> {
  if (!isFloorCurtain(curtain) || !isCurtainStackHost(host) || host.id === curtain.id) return curtain
  const hostW = host.w > 0
    ? host.w
    : host.type === 'door'
      ? doorSpec(host.cfg?.variant).w
      : glassModuleSpec(host.cfg?.variant, host.cfg?.curtainHeight).w
  const stackZ = curtainStackHostTopZ(host)
  const hostRot = normRot(host.rot)
  const hostAlign = effectiveModuleAlign(host)
  const curtainRot = normRot(curtain.rot)
  const flipped = curtainRot === (hostRot + 2) % 4
  const rot = flipped ? curtainRot : hostRot
  const snappedAlign = curtainStackAlignForRot(hostRot, hostAlign, rot)
  const baseCfg = { ...(curtain.cfg ?? {}) }
  if (snappedAlign === 'edge') {
    delete baseCfg.align
  } else {
    baseCfg.align = snappedAlign
  }
  const w = curtain.w > 0 ? curtain.w : glassModuleSpec(curtain.cfg?.variant, curtain.cfg?.curtainHeight).w
  const hostAxis = host.axis ?? 0
  const { railOffset: _oldOff, axis: _oldAxis, ...curtainRest } = curtain
  // Same-width curtain aimed directly at a lower host aligns column-for-column on its grid bay.
  if (w === hostW) {
    if (flipped && hostW > 1) {
      const [hux, huy] = rotateLocal(hostRot, 1, 0)
      const [nx, ny] = axisStep(host.x, host.y, stackZ, hostAxis, (hostW - 1) * hux, (hostW - 1) * huy)
      const anchor = hostAxis ? orientedModuleAnchor(nx, ny, hostAxis) : { x: nx, y: ny }
      return {
        ...curtainRest,
        ...anchor,
        z: stackZ,
        rot,
        cfg: baseCfg,
      }
    }
    const anchor = hostAxis ? orientedModuleAnchor(host.x, host.y, hostAxis) : { x: host.x, y: host.y }
    return { ...curtainRest, ...anchor, z: stackZ, rot, cfg: baseCfg }
  }
  const [ux, uy] = rotateLocal(rot, 1, 0)
  const isCellSupported = (cx: number, cy: number): boolean =>
    hasAuthoredSolid(cells, cx, cy, stackZ) ||
    exitFloorAt(modules, cx, cy, stackZ) ||
    (stackZ === GROUND_Z && virtualSolidAt(cells, modules, cx, cy, stackZ)) ||
    curtainStackSupportedCell(modules, cx, cy, stackZ, rot, curtain.id, snappedAlign, hostAxis)

  // Measure the contiguous supported span around `nearCell` along the run axis.
  let minOff = 0
  let maxOff = 0
  if (isCellSupported(nearCell[0], nearCell[1])) {
    while (minOff > -w) {
      const [cx, cy] = axisStep(nearCell[0], nearCell[1], stackZ, hostAxis, (minOff - 1) * ux, (minOff - 1) * uy)
      if (!isCellSupported(cx, cy)) break
      minOff--
    }
    while (maxOff < w) {
      const [cx, cy] = axisStep(nearCell[0], nearCell[1], stackZ, hostAxis, (maxOff + 1) * ux, (maxOff + 1) * uy)
      if (!isCellSupported(cx, cy)) break
      maxOff++
    }
  }
  let startOff = -Math.floor((w - 1) / 2)
  if (maxOff - minOff + 1 >= w) {
    startOff = Math.max(minOff, Math.min(maxOff - w + 1, startOff))
  }
  const [sx, sy] = axisStep(nearCell[0], nearCell[1], stackZ, hostAxis, startOff * ux, startOff * uy)
  const anchor = hostAxis ? orientedModuleAnchor(sx, sy, hostAxis) : { x: sx, y: sy }
  return {
    ...curtainRest,
    ...anchor,
    z: stackZ,
    rot,
    cfg: baseCfg,
  }
}

/**
 * Whether two floor-standing curtains occupy different sides of the same tile.
 * Opposite-facing panels share an axis but sit on opposite tile edges. A run can
 * meet another run in the middle of its length, so the shared cell need not be
 * an endpoint of either piece.
 */
export function curtainShareCrossTile(
  a: Extract<Module, { type: 'glass' }>,
  b: Extract<Module, { type: 'glass' }>,
): boolean {
  if (a.z !== b.z) return false
  if (!glassStandsOnFloor(glassModuleSpec(a.cfg?.variant, a.cfg?.curtainHeight))
    || !glassStandsOnFloor(glassModuleSpec(b.cfg?.variant, b.cfg?.curtainHeight))) return false
  if ((a.axis ?? 0) !== (b.axis ?? 0)) return true
  const aRot = normRot(a.rot)
  const bRot = normRot(b.rot)
  if (aRot === bRot) return false
  const bCells = glassCells(b)
  return glassCells(a).some(([x, y]) => bCells.some(([bx, by]) => x === bx && y === by))
}

/** The end posts of `a` that enter `b`'s frame envelope at a shared crossing. */
export function curtainCornerJoin(
  a: Extract<Module, { type: 'glass' }>,
  b: Extract<Module, { type: 'glass' }>,
): Array<'start' | 'end'> {
  if (!curtainShareCrossTile(a, b)) return []
  const postCenter = (m: Extract<Module, { type: 'glass' }>, end: 'start' | 'end'): [number, number] => {
    const w = m.w || glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight).w
    const endX = end === 'start' ? -(w / 2 - GLASS_FRAME.post / 2) : w / 2 - GLASS_FRAME.post / 2
    const rot = moduleRot(m)
    const [ox, oy] = rotateLocal(rot, (w - 1) / 2, GLASS_FRAME.depth / 2 - 0.5)
    const [ex, ey] = rotateLocal(rot, endX, 0)
    return [m.x + 0.5 + (m.railOffset?.[0] ?? 0) + ox + ex, m.y + 0.5 + (m.railOffset?.[1] ?? 0) + oy + ey]
  }
  if (b.axis) {
    const bw = b.w || glassModuleSpec(b.cfg?.variant, b.cfg?.curtainHeight).w
    const brot = moduleRot(b)
    const [box, boy] = rotateLocal(brot, (bw - 1) / 2, GLASS_FRAME.depth / 2 - 0.5)
    const bcx = b.x + 0.5 + (b.railOffset?.[0] ?? 0) + box
    const bcy = b.y + 0.5 + (b.railOffset?.[1] ?? 0) + boy
    return (['start', 'end'] as const).filter((end) => {
      const [px, py] = postCenter(a, end)
      const [lx, ly] = rotateLocal(-brot, px - bcx, py - bcy)
      return Math.abs(lx) <= bw / 2 + 1e-4 && Math.abs(ly) <= GLASS_FRAME.depth / 2 + 1e-4
    })
  }
  const other = moduleEnvelope(b)
  if (!other) return []
  return (['start', 'end'] as const).filter((end) => {
    const [x, y] = postCenter(a, end)
    return x >= other.x0 && x < other.x1 && y >= other.y0 && y < other.y1
  })
}

/** Every cell a 门's run covers: one for a 单开 door, two for a 双开. */
export function doorCells(m: Extract<Module, { type: 'door' }>): Array<[number, number, number]> {
  return runCells({ x: m.x, y: m.y, z: m.z, w: m.w, rot: m.rot, axis: m.axis })
}

/** Snap a door dropped on a curtain to its axis and edge, centring its run on the hovered panel cell. */
export function snapDoorToCurtain(
  door: Extract<Module, { type: 'door' }>,
  glass: Extract<Module, { type: 'glass' }>,
  cell: [number, number],
): Extract<Module, { type: 'door' }> {
  const gSpec = glassModuleSpec(glass.cfg?.variant, glass.cfg?.curtainHeight)
  if (glass.z !== door.z || !glassStandsOnFloor(gSpec) || doorHeightOf(door.cfg?.height) > gSpec.h) return door
  const run = glassCells(glass)
  const index = run.findIndex(([x, y]) => x === cell[0] && y === cell[1])
  if (index < 0 || door.w > run.length) return door
  const first = Math.max(0, Math.min(run.length - door.w, index - Math.floor((door.w - 1) / 2)))
  const [dx, dy] = rotateLocal(glass.rot, first, 0)
  const [nx, ny] = axisStep(glass.x, glass.y, glass.z, glass.axis, dx, dy)
  const anchor = glass.axis ? orientedModuleAnchor(nx, ny, glass.axis) : { x: nx, y: ny }
  const { railOffset: _dropOffset, axis: _dropAxis, ...rest } = door
  return { ...rest, ...anchor, rot: glass.rot }
}

/** A door fitted into a floor-standing glass curtain: same storey and plane, with the door wholly inside the glass run. */
export function curtainDoorShare(a: Module, b: Module): boolean {
  const glass = a.type === 'glass' ? a : b.type === 'glass' ? b : undefined
  const door = a.type === 'door' ? a : b.type === 'door' ? b : undefined
  if (!glass || !door || glass.z !== door.z || normRot(glass.rot) !== normRot(door.rot) || (glass.axis ?? 0) !== (door.axis ?? 0)) return false
  const gSpec = glassModuleSpec(glass.cfg?.variant, glass.cfg?.curtainHeight)
  if (!glassStandsOnFloor(gSpec) || doorHeightOf(door.cfg?.height) > gSpec.h) return false
  const wallCells = new Set(glassCells(glass).map(([x, y]) => `${x},${y}`))
  return doorCells(door).every(([x, y]) => wallCells.has(`${x},${y}`))
}

/**
 * Floor decor drawn offset against a wall edge (§5.7): the bin, the extinguisher
 * cabinet, the shelf, the sink, the TVM and the vending machine. Each is built
 * with its back on a tile edge (`placeLocalAtEdge` / `placeLocalWithEdgeInset`),
 * so it reads as furniture pushed against a wall.
 */
const EDGE_DECOR_TYPES: ReadonlySet<string> = new Set(['bin', 'extinguisher', 'shelf', 'sink', 'tvm', 'vending'])

/** True for floor decor whose model sits against its tile's wall edge. */
export function isEdgeDecor(m: { type: string; cfg?: object }): boolean {
  return EDGE_DECOR_TYPES.has(m.type) && !(m.type === 'tvm' && (m.cfg as { variant?: string } | undefined)?.variant === 'recharge-wall')
}

/**
 * Unit step from an edge-decor piece's wall edge toward its tile centre.
 * Most edge decor faces local −y (`wallSide`), whereas `sink` faces local +y
 * (back on local −y, the same edge a glass curtain occupies at equal `rot`).
 */
export function edgeDecorClearanceDir(decor: { type: string; rot?: number; axis?: number }): [number, number] {
  const [sx, sy] = rotateLocal(moduleRot(decor), 0, -1)
  const cleanX = Math.abs(sx) < 1e-12 ? 0 : sx
  const cleanY = Math.abs(sy) < 1e-12 ? 0 : sy
  return decor.type === 'sink' ? [cleanX === 0 ? 0 : -cleanX, cleanY === 0 ? 0 : -cleanY] : [cleanX, cleanY]
}

/**
 * How far an edge-decor piece shifts towards its tile centre when its back is
 * against a floor-standing 玻璃幕墙, metres. The curtain frame is 0.1 m deep on the
 * tile edge; the shift clears it with a little air, so the cabinet back never
 * intersects the glazing.
 */
export const EDGE_DECOR_CURTAIN_SHIFT = 0.15

/**
 * An edge-decor piece backed against a floor-standing 玻璃幕墙 in the same tile:
 * same storey, the decor footprint overlaps the curtain run, and the decor back
 * faces the curtain edge — `edgeDecorClearanceDir` opposite `wallSide(glass.rot)`,
 * so the two backs coincide on one tile edge. Either side of the pair may be the
 * candidate.
 */
export function edgeDecorCurtainShare(a: Module, b: Module): boolean {
  const glass = a.type === 'glass' ? a : b.type === 'glass' ? b : undefined
  const decor = a.type !== 'glass' && isEdgeDecor(a) ? a : b.type !== 'glass' && isEdgeDecor(b) ? b : undefined
  if (!glass || !decor || glass.z !== decor.z) return false
  if (!glassStandsOnFloor(glassModuleSpec(glass.cfg?.variant, glass.cfg?.curtainHeight))) return false
  const [gx, gy] = rotateLocal(moduleRot(glass), 0, -1)
  const [dx, dy] = edgeDecorClearanceDir(decor)
  if (Math.hypot(dx + gx, dy + gy) > 1e-3) return false
  const curtainCells = new Set(glassCells(glass).map(([x, y]) => `${x},${y}`))
  return moduleFootprint(decor).some(([x, y]) => curtainCells.has(`${x},${y}`))
}

/**
 * The plan shift an edge-decor piece takes towards its tile centre when backed
 * against a curtain in `modules` — `[0, 0]` when it stands alone. Read by the
 * piece models (`placeLocalAtEdge` / `placeLocalWithEdgeInset`), so what is drawn
 * is what the placement verdict allows.
 */
export function edgeDecorCurtainOffset(modules: readonly Module[], decor: Module): [number, number] {
  if (!isEdgeDecor(decor)) return [0, 0]
  if (effectiveModuleAlign(decor) !== 'edge') return [0, 0]
  for (const m of outdoorSurfaceIndex(modules).glass) {
    if (m.id === decor.id || m.type !== 'glass') continue
    if (edgeDecorCurtainShare(m, decor)) {
      const [sx, sy] = edgeDecorClearanceDir(decor)
      return [sx * EDGE_DECOR_CURTAIN_SHIFT, sy * EDGE_DECOR_CURTAIN_SHIFT]
    }
  }
  return [0, 0]
}

/** Every cell a 站名's run covers — its panel is its run, in whole cells. */
export function calligraphyCells(m: Extract<Module, { type: 'calligraphy' }>): Array<[number, number, number]> {
  return runCells({ x: m.x, y: m.y, z: m.z, w: m.w, rot: m.rot, axis: m.axis })
}

/** Every cell a 线网图 covers: two cells for the wall board, one for the totem. */
export function lineMapCells(m: Extract<Module, { type: 'linemap' }>): Array<[number, number, number]> {
  return runCells({ x: m.x, y: m.y, z: m.z, w: m.w, rot: m.rot, axis: m.axis })
}

function orientedRectBox(
  m: { x: number; y: number; rot?: number; axis?: number; railOffset?: [number, number] },
  w: number,
  d: number,
  z0: number,
  z1: number,
  localCx = (w - 1) / 2,
  localCy = (d - 1) / 2,
): ModuleBox {
  const rot = moduleRot(m)
  const [cx, cy] = rotateLocal(rot, localCx, localCy)
  const [ax, ay] = rotateLocal(rot, w / 2, 0)
  const [bx, by] = rotateLocal(rot, 0, d / 2)
  const rx = Math.abs(ax) + Math.abs(bx)
  const ry = Math.abs(ay) + Math.abs(by)
  const ox = m.x + 0.5 + (m.railOffset?.[0] ?? 0) + cx
  const oy = m.y + 0.5 + (m.railOffset?.[1] ?? 0) + cy
  const angle = rot * Math.PI / 2
  const angled = Math.abs(Math.sin(angle * 2)) > 1e-4
  return {
    x0: ox - rx,
    y0: oy - ry,
    z0,
    x1: ox + rx,
    y1: oy + ry,
    z1,
    ...(angled ? { obb: { cx: ox, cy: oy, hw: w / 2, hd: d / 2, ux: Math.cos(angle), uy: Math.sin(angle) } } : {}),
  }
}

function cellCollisionBox(c: Cell): ModuleBox {
  if (!c.plan) return { x0: c.x, y0: c.y, z0: c.z, x1: c.x + 1, y1: c.y + 1, z1: c.z + 1 }
  if (c.axis && !c.patches) {
    const cx = c.x + (c.plan[0] + c.plan[4]) * 0.5
    const cy = c.y + (c.plan[1] + c.plan[5]) * 0.5
    return orientedRectBox(
      { x: c.x, y: c.y, axis: c.axis, railOffset: [cx - (c.x + 0.5), cy - (c.y + 0.5)] },
      1,
      1,
      c.z,
      c.z + 1,
      0,
      0,
    )
  }
  const paths = c.patches ?? [c.plan]
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const path of paths) {
    for (let i = 0; i < path.length; i += 2) {
      const px = c.x + path[i]!, py = c.y + path[i + 1]!
      if (px < x0) x0 = px
      if (px > x1) x1 = px
      if (py < y0) y0 = py
      if (py > y1) y1 = py
    }
  }
  if (!Number.isFinite(x0)) return { x0: c.x, y0: c.y, z0: c.z, x1: c.x, y1: c.y, z1: c.z }
  return { x0, y0, z0: c.z, x1, y1, z1: c.z + 1 }
}

/**
 * The envelope of a **panel bolted to a wall**: the exact AABB of the run's own
 * cells, narrowed to the `PANEL_DEPTH` of the cell the panel hangs on — the wall's
 * own side of it (`wallSide`), so the box is the housing and not the room in front
 * of it. Three quarters of the cell therefore stay the room's, which is why a 座椅
 * stands under a 线网图 board and a 售票机 beneath an inscription hung above its head.
 * `zLo`/`zHi` are the band of wall the panel covers.
 *
 * The run's extent comes from the module's **own cells** (`glassCells` and its
 * siblings march the run the way the model draws it), because a quarter-turn sends a
 * run along −x or −y as readily as along +x or +y: reading `x + w` would put the
 * housing across the room on the rotations that run the other way.
 */
function wallPanelBox(m: Module, cells: ReadonlyArray<[number, number, number]>, zLo: number, zHi: number): ModuleBox {
  const box = cellsAabb(cells, zLo, zHi)
  const [wx, wy] = wallSide(m.rot)
  if (wx !== 0) {
    return wx > 0 ? { ...box, x1: box.x1, x0: box.x1 - PANEL_DEPTH } : { ...box, x0: box.x0, x1: box.x0 + PANEL_DEPTH }
  }
  return wy > 0 ? { ...box, y1: box.y1, y0: box.y1 - PANEL_DEPTH } : { ...box, y0: box.y0, y1: box.y0 + PANEL_DEPTH }
}

/**
 * Vertical drop, in metres, of each non-light/non-vent ceiling-hung prop below
 * its ceiling underside — matching the drawn models (`SignModel`, `ClockModel`,
 * `TvModel`, `CctvModel`, `MonitorModel`) with a small frame margin so overhead
 * signs and fittings reserve the air they actually occupy without colliding with
 * escalator/stair landings metres below them.
 */
export function ceilingHungDrop(m: { type: string }): number {
  switch (m.type) {
    case 'cctv': return 0.5
    case 'sign': return 0.9
    case 'clock': return 1.1
    case 'tv':
    case 'monitor': return 1.3
    default: return 1.3
  }
}

/**
 * The plan box a flat, floor-standing module occupies. Modules anchor at their
 * cell and rise from its top (`z + 1`), matching `render/models.ts`. The exit's
 * canopy is longer than its enclosure, but the collision box is the head-house
 * proper, so an exit does not swallow the plaza on every side.
 */
function flatEnvelope(m: Module, cells?: readonly Cell[], modules: readonly Module[] = []): ModuleBox | null {
  const z0 = m.z + 1
  // Every ceiling-hung piece (except steel `hanger` beams, whose own `hangerBoxes`
  // are their truth) resolves its ceiling through one canonical mount rule when a
  // grid is supplied: real grid support always beats a stale `ceilingAnchored` flag,
  // so rendering, collision and block occupancy never disagree.
  if (m.type !== 'hanger' && isCeilingHung(m)) {
    if (m.type === 'light') {
      const { width, depth } = lightSpec(m)
      const offset = lightOffset(m)
      const cx = m.x + 0.5 + offset.x
      const cy = m.y + 0.5 + offset.y
      const ceiling = cells
        ? resolveCeilingMount(m, cells, modules, lightCeilingZ(m) - z0).ceiling
        : lightCeilingZ(m)
      return { x0: cx - width / 2, y0: cy - depth / 2, z0: ceiling - LIGHT_DEPTH, x1: cx + width / 2, y1: cy + depth / 2, z1: ceiling }
    }
    if (m.type === 'vent') {
      const half = VENT_WIDTH / 2
      const ceiling = cells
        ? resolveCeilingMount(m, cells, modules, ventCeilingZ(m) - z0).ceiling
        : ventCeilingZ(m)
      return { x0: m.x + 0.5 - half, y0: m.y + 0.5 - half, z0: ceiling - VENT_DEPTH, x1: m.x + 0.5 + half, y1: m.y + 0.5 + half, z1: ceiling }
    }
    const drop = ceilingHungDrop(m)
    if (cells) {
      const nominalLocal = m.type === 'monitor' ? 3 : FLAT_HEIGHT[m.type as 'sign' | 'clock' | 'tv' | 'cctv']
      const ceiling = resolveCeilingMount(m, cells, modules, nominalLocal).ceiling
      return { x0: m.x, y0: m.y, x1: m.x + 1, y1: m.y + 1, z0: ceiling - drop, z1: ceiling }
    }
    if (m.ceilingAnchored) {
      return { x0: m.x, y0: m.y, x1: m.x + 1, y1: m.y + 1, z0: z0 - drop, z1: z0 }
    }
  }
  if (isWallMounted(m) && !(m.type === 'sign' && m.cfg.mount === 'bracket')) {
    const face = wallFaceOf(m)
    if (face) {
      const spec = wallFaceSpec(m)
      if (spec) return wallFaceEnvelope(m.x, m.y, face, spec.halfW, spec.depth, spec.z0, spec.z1)
    }
  }
  switch (m.type) {
    case 'tunnel-fixture': {
      const [w, d, h] = TUNNEL_FIXTURE_SIZE[m.cfg.variant] ?? TUNNEL_FIXTURE_SIZE['junction-box']
      const y = m.cfg.variant === 'floor-conduit' ? 0 : (d - 1) / 2
      const [ox, oy] = rotateLocal(m.rot, 0, y)
      const turned = normRot(m.rot) % 2 !== 0
      const hx = (turned ? d : w) / 2, hy = (turned ? w : d) / 2
      const x = m.x + 0.5 + ox, cy = m.y + 0.5 + oy
      return { x0: x - hx, y0: cy - hy, z0, x1: x + hx, y1: cy + hy, z1: z0 + h }
    }
    case 'sidewalk':
    case 'lawn':
      return m.axis || m.railOffset
        ? orientedRectBox(m, 1, 1, z0, z0 + outdoorSurfaceHeightOf(m))
        : { x0: m.x, x1: m.x + 1, y0: m.y, y1: m.y + 1, z0, z1: z0 + outdoorSurfaceHeightOf(m) }
    case 'tree': {
      const rx = m.railOffset?.[0] ?? 0, ry = m.railOffset?.[1] ?? 0
      return { x0: m.x + .3 + rx, x1: m.x + .7 + rx, y0: m.y + .3 + ry, y1: m.y + .7 + ry, z0, z1: z0 + treeSpec(m.cfg?.variant).height }
    }
    case 'hanger': {
      const boxes = hangerBoxes(m)
      return {
        x0: Math.min(...boxes.map((b) => b.x0)), x1: Math.max(...boxes.map((b) => b.x1)),
        y0: Math.min(...boxes.map((b) => b.y0)), y1: Math.max(...boxes.map((b) => b.y1)),
        z0: Math.min(...boxes.map((b) => b.z0)), z1: Math.max(...boxes.map((b) => b.z1)),
      }
    }
    case 'bench':
      return m.axis || m.railOffset
        ? orientedRectBox(m, m.w ?? 1, 1, z0, z0 + FLAT_HEIGHT.bench)
        : cellsAabb(benchCells(m), z0, z0 + FLAT_HEIGHT.bench)
    case 'door': {
      return m.axis || m.railOffset
        ? orientedRectBox(m, m.w ?? 1, 1, z0, z0 + doorPanelHeight(m.cfg?.height))
        : cellsAabb(doorCells(m), z0, z0 + doorPanelHeight(m.cfg?.height))
    }
    case 'guidepost': {
      const rx = m.railOffset?.[0] ?? 0, ry = m.railOffset?.[1] ?? 0
      return { x0: m.x + rx, y0: m.y + ry, z0, x1: m.x + 1 + rx, y1: m.y + 1 + ry, z1: z0 + 4 }
    }
    case 'parked-vehicle': {
      const top = z0 + (parkedSpec('parked-' + m.cfg.variant)?.height ?? 3.4)
      if (isTwoWheelerVariant(m.cfg.variant)) {
        // Tight physical collision envelope (1.90 × 0.78 m) centered inside the 2 × 1 grid cell
        // so bicycles and mopeds park closely side-by-side at 0.85 m pitch without car-sized clearance.
        return orientedRectBox(m, 1.9, 0.78, z0, top, (m.w - 1) / 2, (m.d - 1) / 2)
      }
      return m.axis || m.railOffset ? orientedRectBox(m, m.w, m.d, z0, top) : cellsAabb(trackCells(m), z0, top)
    }
    case 'parking-lot': {
      const top = z0 + PARKING_LOT_HEIGHT
      return m.axis || m.railOffset ? orientedRectBox(m, m.w, m.d, z0, top) : cellsAabb(trackCells(m), z0, top)
    }
    case 'parking-gate': {
      const top = z0 + parkingGateHeight(m.cfg?.open)
      return m.axis || m.railOffset ? orientedRectBox(m, m.w, m.d, z0, top) : cellsAabb(trackCells(m), z0, top)
    }
    case 'busstop':
      return m.axis || m.railOffset
        ? orientedRectBox(m, m.w ?? 1, m.d ?? 1, z0, z0 + 3)
        : cellsAabb(trackCells(m), z0, z0 + 3)
    case 'checkout':
      return m.axis || m.railOffset
        ? orientedRectBox(m, m.w ?? 1, 1, z0, z0 + counterSpec(m.cfg.variant).height)
        : cellsAabb(counterCells(m), z0, z0 + counterSpec(m.cfg.variant).height)
    case 'tvm': {
      if (m.cfg.variant !== 'recharge-wall') {
        const height = m.cfg.variant === 'recharge' ? RECHARGE_KIOSK.top : FLAT_HEIGHT.tvm
        return m.axis || m.railOffset
          ? orientedRectBox(m, 1, 1, z0, z0 + height)
          : cellsAabb([[m.x, m.y, m.z]], z0, z0 + height)
      }
      const [dx, dy] = wallSide(m.rot)
      const { width, depth, bottom, top } = WALL_RECHARGE
      const x = m.x + 0.5 + dx * (0.5 - depth / 2)
      const y = m.y + 0.5 + dy * (0.5 - depth / 2)
      const hx = (dx ? depth : width) / 2
      const hy = (dy ? depth : width) / 2
      return { x0: x - hx, y0: y - hy, z0: z0 + bottom, x1: x + hx, y1: y + hy, z1: z0 + top }
    }
    case 'vending':
      return m.axis || m.railOffset
        ? orientedRectBox(m, vendingSpec(m.cfg.variant).width, 1, z0, z0 + vendingSpec(m.cfg.variant).height)
        : cellsAabb(vendingCells(m).map(([x, y]) => [x, y, m.z]), z0, z0 + vendingSpec(m.cfg.variant).height)
    case 'gate':
    case 'cubicle':
    case 'sink':
    case 'bin':
    case 'clock':
    case 'cctv': {
      const h = m.type === 'cctv' && m.cfg.variant === 'post' ? 4 : FLAT_HEIGHT[m.type]
      return m.axis || m.railOffset
        ? orientedRectBox(m, 1, 1, z0, z0 + h)
        : { x0: m.x, y0: m.y, z0, x1: m.x + 1, y1: m.y + 1, z1: z0 + h }
    }
    case 'tv':
      return m.axis || m.railOffset
        ? orientedRectBox(m, 1, 1, z0, z0 + FLAT_HEIGHT[m.type])
        : { x0: m.x, y0: m.y, z0, x1: m.x + 1, y1: m.y + 1, z1: z0 + FLAT_HEIGHT[m.type] }
    case 'extinguisher':
      return m.axis || m.railOffset
        ? orientedRectBox(m, extinguisherSpec(m.cfg.variant).cells, 1, z0, z0 + extinguisherSpec(m.cfg.variant).height)
        : cellsAabb(extinguisherCells(m), z0, z0 + extinguisherSpec(m.cfg.variant).height)
    case 'shelf':
      return m.axis || m.railOffset
        ? orientedRectBox(m, shelfCells(m).length, 1, z0, z0 + shelfSpec(m.cfg.variant).height)
        : cellsAabb(shelfCells(m), z0, z0 + shelfSpec(m.cfg.variant).height)
    case 'ac-unit': {
      if (isWallAcUnit(m.cfg)) {
        const halfD = COMPACT_AC_WALL.depth / 2
        const [dx, dy] = rotateLocal(m.rot, 0, -0.5 + halfD)
        const [w, d] = rotateLocal(m.rot, COMPACT_AC_WALL.width / 2, halfD)
        const x = m.x + 0.5 + dx
        const y = m.y + 0.5 + dy
        return {
          x0: x - Math.abs(w), y0: y - Math.abs(d), z0: z0 + COMPACT_AC_WALL.bottom,
          x1: x + Math.abs(w), y1: y + Math.abs(d), z1: z0 + COMPACT_AC_WALL.top,
        }
      }
      return m.axis || m.railOffset
        ? orientedRectBox(m, floorDecorSpec(m).w, floorDecorSpec(m).d, z0, z0 + floorDecorSpec(m).h)
        : cellsAabb(floorDecorCells(m).map(([x, y]) => [x, y, m.z]), z0, z0 + floorDecorSpec(m).h)
    }
    case 'court':
    case 'building':
    case 'electrical-cabinet':
    case 'desk':
    case 'xray-scanner':
    case 'metal-detector':
    case 'tactile': {
      const spec = floorDecorSpec(m)
      return m.axis || m.railOffset
        ? orientedRectBox(m, spec.w, spec.d, z0, z0 + spec.h)
        : cellsAabb(floorDecorCells(m).map(([x, y]) => [x, y, m.z]), z0, z0 + spec.h)
    }
    case 'floor-mark':
      return floorDecorBounds(m)
    case 'vent': {
      const half = VENT_WIDTH / 2
      const ceiling = ventCeilingZ(m)
      return { x0: m.x + 0.5 - half, y0: m.y + 0.5 - half, z0: ceiling - VENT_DEPTH, x1: m.x + 0.5 + half, y1: m.y + 0.5 + half, z1: ceiling }
    }
    case 'light': {
      if (isWallLight(m.cfg)) {
        const spot = m.cfg.variant === 'spot'
        const [dx, dy] = rotateLocal(m.rot, 0, spot ? -.28 : -.43)
        const [w, d] = rotateLocal(m.rot, .16, spot ? .22 : .07)
        const x = m.x + .5 + dx, y = m.y + .5 + dy
        return { x0: x - Math.abs(w), y0: y - Math.abs(d), z0: z0 + (spot ? .24 : .37),
          x1: x + Math.abs(w), y1: y + Math.abs(d), z1: z0 + (spot ? .76 : .63) }
      }
      const { width, depth } = lightSpec(m)
      const offset = lightOffset(m)
      const cx = m.x + 0.5 + offset.x
      const cy = m.y + 0.5 + offset.y
      const ceiling = lightCeilingZ(m)
      return { x0: cx - width / 2, y0: cy - depth / 2, z0: ceiling - LIGHT_DEPTH, x1: cx + width / 2, y1: cy + depth / 2, z1: ceiling }
    }
    case 'exit-light': {
      if (isWallExitLight(m.cfg)) {
        const halfD = EXIT_LIGHT_WALL.depth / 2
        const [dx, dy] = rotateLocal(m.rot, 0, -0.5 + halfD)
        const [w, d] = rotateLocal(m.rot, EXIT_LIGHT_WALL.width / 2, halfD)
        const x = m.x + 0.5 + dx
        const y = m.y + 0.5 + dy
        const halfH = EXIT_LIGHT_WALL.height / 2
        return {
          x0: x - Math.abs(w), y0: y - Math.abs(d), z0: z0 + EXIT_LIGHT_WALL.centerZ - halfH,
          x1: x + Math.abs(w), y1: y + Math.abs(d), z1: z0 + EXIT_LIGHT_WALL.centerZ + halfH,
        }
      }
      const r = EXIT_LIGHT_FLOOR.radius
      return {
        x0: m.x + 0.5 - r, y0: m.y + 0.5 - r, z0,
        x1: m.x + 0.5 + r, y1: m.y + 0.5 + r, z1: z0 + EXIT_LIGHT_FLOOR.height,
      }
    }
    case 'sign': {
      // A **hanging** 指示牌 spans the whole storey column, like the 电视 and the
      // clock above. A **wall** board reserves only its printed sheet's 3 mm stand-off
      // on the wall and the band the panel crosses; the air below and in front stays
      // available, which is the whole difference between the two mounts.
      if (isCeilingHung(m)) return { x0: m.x, y0: m.y, z0, x1: m.x + 1, y1: m.y + 1, z1: z0 + FLAT_HEIGHT.sign }
      const spec = signMountSpec(m.cfg.mount)
      const half = PANEL_MIN_H / 2
      const panelZ = m.cfg.boothId ? BOOTH_SIGN_PANEL_Z : spec.panelZ
      const width = signBoardsPanel(mountedSignBoards('wall', signBoardsOf(m.cfg))).w
      if (m.cfg.mount === 'bracket') {
        const panel = signBoardsPanel(signBoardsOf(m.cfg))
        const face = m.cfg.bracketFace
        if (face) {
          const plan = bracketPlan(m.x, m.y, face, panel.w + 0.12)
          return { x0: Math.min(...plan.map(p => p[0])), x1: Math.max(...plan.map(p => p[0])),
            y0: Math.min(...plan.map(p => p[1])), y1: Math.max(...plan.map(p => p[1])),
            z0: z0 + panelZ + face.lift - half, z1: z0 + panelZ + face.lift + half }
        }
        const [sx, sy] = wallSide(m.rot)
        const x = m.x + 0.5 + (m.cfg.bracketOffset?.x ?? 0) + sx * 0.5
        const y = m.y + 0.5 + (m.cfg.bracketOffset?.y ?? 0) + sy * 0.5
        const endX = x - sx * (panel.w + 0.12), endY = y - sy * (panel.w + 0.12)
        return { x0: Math.min(x, endX) - Math.abs(sy) * 0.08, x1: Math.max(x, endX) + Math.abs(sy) * 0.08,
          y0: Math.min(y, endY) - Math.abs(sx) * 0.08, y1: Math.max(y, endY) + Math.abs(sx) * 0.08,
          z0: z0 + panelZ - half, z1: z0 + panelZ + half }
      }
      if (m.cfg.boothId) {
        const dx = m.cfg.boothOffset?.x ?? 0, dy = m.cfg.boothOffset?.y ?? 0
        const rot = normRot(m.rot)
        const cx = m.x + 0.5 + dx, cy = m.y + 0.5 + dy
        const [sx, sy] = wallSide(rot)
        const bx = cx + sx * 0.5, by = cy + sy * 0.5
        // Reserve only the tiny gap from the header to the printed sheet.
        return { x0: rot % 2 ? Math.min(bx, bx - sx * WALL_SIGN_STAND_OFF) : cx - width / 2,
          x1: rot % 2 ? Math.max(bx, bx - sx * WALL_SIGN_STAND_OFF) : cx + width / 2,
          y0: rot % 2 ? cy - width / 2 : Math.min(by, by - sy * WALL_SIGN_STAND_OFF),
          y1: rot % 2 ? cy + width / 2 : Math.max(by, by - sy * WALL_SIGN_STAND_OFF),
          z0: z0 + panelZ - half, z1: z0 + panelZ + half }
      }
      // A wall-mounted wayfinding sign is just its printed sheet, held 3 mm clear
      // of the backing to prevent z-fighting; reserve that thin plane, not a box.
      const rot = normRot(m.rot)
      const [sx, sy] = wallSide(rot)
      const [ax, ay] = moduleAlignWorldOffset(m)
      const cx = m.x + 0.5 + ax, cy = m.y + 0.5 + ay
      const wallX = cx + sx * 0.5, wallY = cy + sy * 0.5
      return {
        x0: rot % 2 ? Math.min(wallX, wallX - sx * WALL_SIGN_STAND_OFF) : cx - width / 2,
        x1: rot % 2 ? Math.max(wallX, wallX - sx * WALL_SIGN_STAND_OFF) : cx + width / 2,
        y0: rot % 2 ? cy - width / 2 : Math.min(wallY, wallY - sy * WALL_SIGN_STAND_OFF),
        y1: rot % 2 ? cy + width / 2 : Math.max(wallY, wallY - sy * WALL_SIGN_STAND_OFF),
        z0: z0 + panelZ - half, z1: z0 + panelZ + half,
      }
    }
    case 'urinal': {
      const [sx, sy] = wallSide(m.rot)
      const cx = m.x + 0.5, cy = m.y + 0.5
      return { x0: cx + (sx ? Math.min(sx * .04, sx * .5) : -.3), x1: cx + (sx ? Math.max(sx * .04, sx * .5) : .3),
        y0: cy + (sy ? Math.min(sy * .04, sy * .5) : -.3), y1: cy + (sy ? Math.max(sy * .04, sy * .5) : .3), z0: z0 + .27, z1: z0 + 1.72 }
    }
    case 'billboard': {
      // A 广告牌 is **bolted to a wall**, so what it reserves is the panel on that
      // wall: a thin housing a hand's width off the backing, spanning the run along
      // its local +x and only the band of wall the poster really covers. The
      // variants sit at `panelZ` 1.55–1.7 m with `panelH` 0.48–1.16 m, so the lowest
      // panel's skirt is more than two metres above the floor — the air under every
      // one of them is the room's, which is why a 座椅, a 售票机 or a 闸机 against the
      // same wall is not "in the way" of a poster five feet above it.
      const spec = billboardSpec(m.cfg?.variant)
      const pz = m.z + 1 + spec.panelZ
      const half = spec.panelH / 2 + (spec.totalHeight ? 0.12 : FRAME_PAD)
      return wallPanelBox(m, billboardCells(m), pz - half, pz + half)
    }
    case 'glass': {
      // A 玻璃板 reserves a **slab on an edge** rather than a cell: the run along
      // local +x and a thin strip on its local −y edge (`wallSide`). A short 玻璃板
      // is cladding bolted to the wall behind it, so that strip hugs the wall;
      // 玻璃幕墙 variants stand on the floor edge like a doorway, so the strip is
      // their leading edge with no wall behind them. Either way the strip is the
      // housing the model draws (`GlassModel`), and the air beside it is the
      // room's — which is why a 围栏 through the middle of the same tile co-exists
      // with a parallel panel (centre 0.45–0.55 vs edge 0–0.25) while a crossing
      // one still overlaps and is refused. Nothing is exempted by hand: the boxes
      // decide.
      const spec = glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight)
      return wallPanelBox(m, glassCells(m), z0, z0 + spec.h)
    }
    case 'mirror':
      return wallPanelBox(m, mirrorCells(m), z0, z0 + mirrorSpan(m.cfg?.height))
    case 'calligraphy': {
      // A 站名 hangs at eye height (横排) or climbs the wall from near the floor
      // (竖排), so its slab is the band between `bottom` and `bottom + panelH` — the
      // same shape as the 广告牌's, at the height the inscription is written.
      const bottom = calligraphyBottom(m.cfg?.axis)
      return wallPanelBox(m.cfg.pillarId ? { ...m, rot: ((m.rot ?? 0) + 2) % 4 } : m, calligraphyCells(m), z0 + bottom, z0 + bottom + m.panelH)
    }
    case 'monitor':
      return m.cfg.mount === 'wall'
        ? wallPanelBox(m, monitorCells(m), z0 + 0.5, z0 + 2.5)
        : { x0: m.x, y0: m.y, z0: z0 + 1.7, x1: m.x + 1, y1: m.y + 1, z1: z0 + 3 }
    case 'traffic-light': return { x0: m.x + .2, y0: m.y + .2, z0, x1: m.x + .8, y1: m.y + .8, z1: z0 + trafficLightSpec(m.cfg?.variant).height }
    case 'street-lamp': return { x0: m.x + .2, y0: m.y + .2, z0, x1: m.x + .8, y1: m.y + .8, z1: z0 + STREET_LAMP_HEIGHT }
    case 'rail-signal': {
      const half = 0.38 * RAIL_SIGNAL_SCALE
      return { x0: m.x + 0.5 - half, y0: m.y + 0.5 - half, z0, x1: m.x + 0.5 + half, y1: m.y + 0.5 + half, z1: z0 + RAIL_SIGNAL_HEIGHT }
    }
    case 'linemap': {
      const spec = lineMapSpec(m.cfg?.mount)
      // The totem is floor-standing, so it reserves its **whole run** from the floor up
      // to its own head — two cells of concourse, not one. The wall board is the panel's
      // band on the wall, with the frame's clearance the board's own housing has.
      if (spec.mount === 'stand') return cellsAabb(lineMapCells(m), z0, z0 + spec.height)
      const bottom = spec.panelZ - spec.panelH / 2
      return wallPanelBox(m, lineMapCells(m), z0 + bottom - LINE_MAP_FRAME_PAD, z0 + bottom + spec.panelH + LINE_MAP_FRAME_PAD)
    }
    case 'psd-end': {
      if (m.cfg.variant === 'cover') {
        const side = m.cfg.side === 'right' ? 1 : -1
        const [cx, cy] = rotateLocal(m.rot, m.cfg.offset?.[0] ?? 0, side * 0.34 + (m.cfg.offset?.[1] ?? 0))
        const [axX, axY] = rotateLocal(m.rot, 1, 0), [ayX, ayY] = rotateLocal(m.rot, 0, 1)
        const rx = Math.abs(axX) * (m.cfg.width ?? 1) * 0.5 + Math.abs(ayX) * (m.cfg.depth ?? 0.24) * 0.5
        const ry = Math.abs(axY) * (m.cfg.width ?? 1) * 0.5 + Math.abs(ayY) * (m.cfg.depth ?? 0.24) * 0.5
        return { x0: m.x + 0.5 + cx - rx, y0: m.y + 0.5 + cy - ry, z0: m.z,
          x1: m.x + 0.5 + cx + rx, y1: m.y + 0.5 + cy + ry, z1: m.z + 1 }
      }
      const h = m.cfg.psd === 'half' ? PSD_HALF_HEIGHT : psdFullHeight(m.storeyHeight)
      const [ox, oy] = psdEndOffset(m)
      const [a, b] = psdEndSpan(m)
      // The model trims the corner's length and clips its cap to the tile too.
      // Neighbouring blocks must see the same bounded footprint (§5.3).
      const corners = [[a + ox, Math.max(-0.5, -0.48 + oy)], [b + ox, Math.min(0.5, -0.20 + oy)]]
        .map(([x, y]) => rotateLocal(m.rot, x, y))
      return {
        x0: m.x + 0.5 + Math.min(...corners.map((p) => p[0])),
        x1: m.x + 0.5 + Math.max(...corners.map((p) => p[0])),
        y0: m.y + 0.5 + Math.min(...corners.map((p) => p[1])),
        y1: m.y + 0.5 + Math.max(...corners.map((p) => p[1])),
        z0, z1: z0 + h,
      }
    }
    case 'fence': {
      const variant = noiseBarrierVariant(m)
      const z1 = z0 + (variant ? noiseBarrierHeight(variant) : m.cfg.variant === 'steel-blue' ? 2 : FLAT_HEIGHT.fence)
      if (m.axis || m.railOffset) {
        if (variant) {
          const [dx, dy] = rotateLocal(moduleRot(m), 0, -0.34)
          return orientedRectBox({ ...m, railOffset: [(m.railOffset?.[0] ?? 0) + dx, (m.railOffset?.[1] ?? 0) + dy] }, 1, 0.12, z0, z1, 0, 0)
        }
        return orientedRectBox(m, 1, 0.1, z0, z1, 0, 0)
      }
      const rot = (((m.rot ?? 0) % 4) + 4) % 4
      if (variant) {
        const [dx, dy] = noiseBarrierOffset(rot)
        if (rot % 2 === 1) return { x0: m.x + 0.44 + dx, y0: m.y, z0, x1: m.x + 0.56 + dx, y1: m.y + 1, z1 }
        return { x0: m.x, y0: m.y + 0.44 + dy, z0, x1: m.x + 1, y1: m.y + 0.56 + dy, z1 }
      }
      if (rot % 2 === 1) return { x0: m.x + 0.45, y0: m.y, z0, x1: m.x + 0.55, y1: m.y + 1, z1 }
      return { x0: m.x, y0: m.y + 0.45, z0, x1: m.x + 1, y1: m.y + 0.55, z1 }
    }
    case 'pillar': {
      const w = pillarWidth(m)
      const offset = pillarOffset(m)
      const [ox, oy] = m.axis ? rotateLocal(m.axis / 90, offset.x, offset.y) : [offset.x, offset.y]
      const rx = m.railOffset?.[0] ?? 0, ry = m.railOffset?.[1] ?? 0
      const height = m.cfg.height - (m.cfg.bridgeId ? BRIDGE_DECK_DEPTH + 1 : 0)
      if (m.axis) {
        return orientedRectBox(
          { x: m.x, y: m.y, axis: m.axis, railOffset: [rx + ox, ry + oy] },
          w,
          w,
          z0,
          z0 + height,
          0,
          0,
        )
      }
      const half = w / 2
      return { x0: m.x + 0.5 + rx + ox - half, y0: m.y + 0.5 + ry + oy - half, x1: m.x + 0.5 + rx + ox + half, y1: m.y + 0.5 + ry + oy + half, z0, z1: z0 + height }
    }
    case 'roof': {
      const roofZ0 = !m.cfg.variant && m.cfg.plateSnap
        ? m.z + (m.cfg.plateSnap === 'lower' ? 0.125 : 0.875) - ROOF_THICKNESS / 2
        : m.cfg.variant === 'canopy' ? z0 : z0 + TRUSS_ROOF_BASE
      const roofZ1 = !m.cfg.variant && m.cfg.plateSnap
        ? m.z + (m.cfg.plateSnap === 'lower' ? 0.125 : 0.875) + ROOF_THICKNESS / 2
        : m.cfg.variant === 'canopy' ? z0 + trussRoofTop(m.d) - CANOPY_ROOF_DROP
        : z0 + (m.cfg.variant ? trussRoofTop(m.d) : TRUSS_ROOF_BASE + ROOF_THICKNESS)
      if (m.axis || m.railOffset) return orientedRectBox(m, m.w ?? 1, m.d ?? 1, roofZ0, roofZ1)
      return cellsAabb(trackCells(m), roofZ0, roofZ1)
    }
    case 'exit': {
      if (m.cfg.style === 'virtual') {
        // 虚拟 exit is a 1×1 导向柱 on the surface: same reservation as the pillar.
        return { x0: m.x, y0: m.y, z0, x1: m.x + 1, y1: m.y + 1, z1: z0 + 4 }
      }
      if (m.cfg.style === 'doorway') {
        const { centre, half } = exitSpan(m)
        const cells: Array<[number, number, number]> = []
        for (let x = Math.ceil(centre - half - 1e-6); x < Math.ceil(centre + half - 1e-6); x++) {
          const [dx, dy] = rotateLocal(m.rot, x, 0)
          cells.push([m.x + dx, m.y + dy, m.z])
        }
        // The header is attached to the exact 1 m block course it was dropped on.
        const panelBottom = m.cfg.mountZ ?? z0
        return wallPanelBox(m, cells, panelBottom + 0.04, panelBottom + 0.96)
      }
      const { centre, half: rx } = exitSpan(m)
      if (m.cfg.width !== undefined) {
        const [dx, dy] = rotateLocal(m.rot, centre, 0)
        const turning = normRot(m.rot) % 2 === 1
        const hx = turning ? EXIT_L / 2 : rx
        const hy = turning ? rx : EXIT_L / 2
        return { x0: m.x + 0.5 + dx - hx, y0: m.y + 0.5 + dy - hy, z0,
          x1: m.x + 0.5 + dx + hx, y1: m.y + 0.5 + dy + hy, z1: z0 + 3.4 }
      }
      const ry = EXIT_L / 2
      const cx = m.x + 0.5
      const cy = m.y + 0.5
      // Rotation snaps to quarter turns, so the largest axis extent bounds it.
      const half = Math.max(rx, ry)
      return { x0: cx - half, y0: cy - half, z0, x1: cx + half, y1: cy + half, z1: z0 + 3.4 }
    }
    case 'retail':
    case 'shop':
    case 'booth':
      return { x0: m.x, y0: m.y, z0, x1: m.x + m.w, y1: m.y + m.h, z1: z0 + FLAT_HEIGHT[m.type] }
    case 'platform-edge': {
      if (m.cfg.psd === 'none') return null
      // The screen sits on the track-facing strip of its single-cell-deep run.
      // A half-height (半高) screen reserves only its actual height, so something
      // may stand in the headroom the full screen would have filled.
      const h = m.cfg.psd === 'half' ? PSD_HALF_HEIGHT : psdFullHeight(m.storeyHeight)
      if (!Number.isInteger(moduleRot(m))) {
        return orientedRectBox(m, m.w, 1 - 0.32, z0, z0 + h, (m.w - 1) / 2, 0)
      }
      const box = cellsAabb(edgeCells(m), z0, z0 + h)
      return box.x1 - box.x0 <= 1.0001
        ? { ...box, x0: box.x0 + 0.16, x1: box.x1 - 0.16 }
        : { ...box, y0: box.y0 + 0.16, y1: box.y1 - 0.16 }
    }
    case 'track':
      if (hasRoundTunnel(m)) return tunnelBounds(m, [])
      // A dug track bed: the module owns the whole trench volume (bed slab +
      // rails) from the block top to the platform surface, so no equipment can
      // be dropped into it.
      return cellsAabb(trackCells(m), m.z - (m.cfg.bridge ? BRIDGE_DECK_DEPTH : 1), m.z + (m.cfg.bridge ? bridgeBarrierTop(m.cfg.bridgeRailing) : 1))
    default:
      return null
  }
}

const NO_SURFACE_CELLS: readonly Cell[] = []

function solidPlanFloorAt(cells: readonly Cell[], wx: number, wy: number, z: number): boolean {
  for (const c of cells) {
    if (c.fill !== 'solid' || c.z !== z || !c.plan || c.plan.length < 8) continue
    const px = wx - c.x, py = wy - c.y
    const p = c.plan
    let inside = true
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3
      const ax = p[i * 2]!, ay = p[i * 2 + 1]!
      const bx = p[j * 2]!, by = p[j * 2 + 1]!
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < -1e-4) { inside = false; break }
    }
    if (inside) return true
  }
  return false
}

/** §4.1/§4.3: exits own their floor and wellways; a finish cannot cap that opening. */
export function outdoorSurfaceHidden(cells: readonly Cell[], modules: readonly Module[], m: Module): boolean {
  const occupied = blockIndex(cells, modules)
  if (occupied.opening(m.x, m.y, m.z)) return true
  if (occupied.solid.has(surfaceKey(m.x, m.y, m.z)) || occupied.ground(m.x, m.y, m.z)) return false
  if (m.axis || m.railOffset) {
    const cx = m.x + 0.5 + (m.railOffset?.[0] ?? 0)
    const cy = m.y + 0.5 + (m.railOffset?.[1] ?? 0)
    if (solidPlanFloorAt(cells, cx, cy, m.z)) return false
  }
  return true
}

const flatRoofFloorCache = new WeakMap<readonly Module[], Map<number, number>>()

/** Floor-support level `z` for equipment standing on top of a flat thin roof (`type === 'roof'`, no variant). */
export function flatRoofFloorZ(m: Extract<Module, { type: 'roof' }>): number {
  if (m.cfg.plateSnap === 'upper') return m.z
  if (m.cfg.plateSnap === 'lower') return m.z - 1
  return m.z + TRUSS_ROOF_BASE
}

function flatRoofFloorMap(modules: readonly Module[]): Map<number, number> {
  let map = flatRoofFloorCache.get(modules)
  if (!map) {
    map = new Map<number, number>()
    for (const m of modules) {
      if (m.type !== 'roof' || m.cfg.variant) continue
      const fz = flatRoofFloorZ(m)
      const lift = m.cfg.plateSnap === 'upper' ? 0 : ROOF_THICKNESS
      if ((m.w ?? 1) <= 1 && (m.d ?? 1) <= 1) {
        const k = packKey(m.x, m.y, fz)
        const prev = map.get(k)
        if (prev === undefined || lift > prev) map.set(k, lift)
      } else {
        for (const [x, y] of trackCells(m)) {
          const k = packKey(x, y, fz)
          const prev = map.get(k)
          if (prev === undefined || lift > prev) map.set(k, lift)
        }
      }
    }
    flatRoofFloorCache.set(modules, map)
  }
  return map
}

/** Vertical lift (0 for `upper`, `ROOF_THICKNESS` for `lower`/default) if a flat thin roof supports `(x, y, z)`, else `null`. */
export function flatRoofFloorLift(modules: readonly Module[], x: number, y: number, z: number): number | null {
  if (!modules.length) return null
  const lift = flatRoofFloorMap(modules).get(packKey(x, y, z))
  return lift === undefined ? null : lift
}

/** True when a flat thin roof provides floor support for a piece anchored at `(x, y, z)`. */
export function flatRoofFloorAt(modules: readonly Module[], x: number, y: number, z: number): boolean {
  return flatRoofFloorLift(modules, x, y, z) !== null
}

const parkingSurfaceCache = new WeakMap<readonly Module[], Map<number, Array<{ mod: Extract<Module, { type: 'parking-lot' }>; box: { x0: number; y0: number; x1: number; y1: number } }>>>()
function parkingLotsAt(modules: readonly Module[], z: number) {
  let byZ = parkingSurfaceCache.get(modules)
  if (!byZ) {
    byZ = new Map()
    for (const mod of modules) {
      if (mod.type !== 'parking-lot') continue
      let list = byZ.get(mod.z)
      if (!list) { list = []; byZ.set(mod.z, list) }
      list.push({ mod, box: parkingModuleWorldBounds(mod) })
    }
    parkingSurfaceCache.set(modules, byZ)
  }
  return byZ.get(z)
}

function vehicleOnRoadsideParking(road: Extract<Module, { type: 'road' }>, vehicle: Extract<Module, { type: 'parked-vehicle' }>): boolean {
  if (road.z !== vehicle.z || road.cfg.roadside !== 'parking') return false
  const layout = roadLayout(road)
  if (layout.shoulder <= 0) return false
  const vBox = flatEnvelope(vehicle)
  if (!vBox) return false
  const cx = (vBox.x0 + vBox.x1) * 0.5
  const cy = (vBox.y0 + vBox.y1) * 0.5
  const [across, along] = roadLocalCoords(roadFrame(road), cx, cy)
  return along >= 0 && along <= layout.length && (across < layout.carriageStart - 0.1 || across > layout.carriageEnd + 0.1)
}

/** §4.3/§5: floor equipment follows its raised finish or non-upper thin roof, including existing pieces. */
export function outdoorSurfaceLift(modules: readonly Module[], m: Module): number {
  if (m.type === 'exit' && isExitHeadHouse(m)) return 0
  if (!modules.length || isOutdoorSurface(m) || isWallMounted(m) || isCeilingHung(m)
    || ['road', 'parking-lot', 'roof', 'track', 'stair', 'escalator', 'walkway', 'lift'].includes(m.type)) return 0
  const box = flatEnvelope(m)
  if (!box || Math.abs(box.z0 - m.z - 1) > .01) return 0
  const { tiles, angledTilesByZ, roads } = outdoorSurfaceIndex(modules)
  if (tiles.size > 0) {
    for (let x = Math.floor(box.x0); x < Math.ceil(box.x1); x++) {
      for (let y = Math.floor(box.y0); y < Math.ceil(box.y1); y++) {
        const tile = tiles.get(surfaceKey(x, y, m.z))
        if (tile && !isFlatOutdoorSurface(tile) && !blockIndex(NO_SURFACE_CELLS, modules).opening(x, y, m.z)) return OUTDOOR_SURFACE_HEIGHT
      }
    }
  }
  const angledTiles = angledTilesByZ.get(m.z)
  if (angledTiles && angledTiles.length > 0) {
    const open = blockIndex(NO_SURFACE_CELLS, modules)
    for (let i = 0; i < angledTiles.length; i++) {
      const tile = angledTiles[i]!
      if (isFlatOutdoorSurface(tile)) continue
      const tBox = flatEnvelope(tile)
      if (!tBox) continue
      if (box.x0 < tBox.x1 && box.x1 > tBox.x0 && box.y0 < tBox.y1 && box.y1 > tBox.y0 &&
        boxesOverlap({ ...box, z0: tBox.z0, z1: tBox.z1 }, tBox) &&
        !open.opening(tile.x, tile.y, m.z)) {
        return OUTDOOR_SURFACE_HEIGHT
      }
    }
  }
  const lots = parkingLotsAt(modules, m.z)
  if (lots && lots.length > 0) {
    for (let i = 0; i < lots.length; i++) {
      const b = lots[i]!.box
      if (box.x0 < b.x1 - 1e-4 && box.x1 > b.x0 + 1e-4 && box.y0 < b.y1 - 1e-4 && box.y1 > b.y0 + 1e-4) {
        return PARKING_LOT_HEIGHT
      }
    }
  }
  if (m.type === 'parked-vehicle' && roads.length > 0) {
    for (let i = 0; i < roads.length; i++) {
      if (vehicleOnRoadsideParking(roads[i]!, m)) return 0.025
    }
  }
  const roofMap = flatRoofFloorMap(modules)
  if (roofMap.size > 0) {
    for (let x = Math.floor(box.x0); x < Math.ceil(box.x1); x++) {
      for (let y = Math.floor(box.y0); y < Math.ceil(box.y1); y++) {
        const lift = roofMap.get(packKey(x, y, m.z))
        if (lift !== undefined && lift > 0) return lift
      }
    }
  }
  return 0
}

/**
 * The world box a module occupies — its ramp corridor or its flat body. A lift
 * is neither: it is a 2 × 2 m shaft rising two storeys, so it gets its own box
 * (the ramp envelope's thin vertical column would not reserve the whole plan).
 */
export function moduleEnvelope(m: Module, modules: readonly Module[] = [], cells?: readonly Cell[]): ModuleBox | null {
  if (m.type === 'track' && hasRoundTunnel(m)) return tunnelBounds(m, modules)
  const box = rawModuleEnvelope(m, cells, modules)
  const lift = outdoorSurfaceLift(modules, m)
  if (!box || !lift) return box
  // Floor-standing curtain walls shrink their height by the raised-surface lift so
  // their top always ends at the exact integer metre `z + 1 + spec.h` and stacked
  // upper rows stay on integer-metre elevations with zero offset drift.
  if (isFloorCurtain(m)) return { ...box, z0: box.z0 + lift }
  return { ...box, z0: box.z0 + lift, z1: box.z1 + lift }
}

function rawModuleEnvelope(m: Module, cells?: readonly Cell[], modules: readonly Module[] = []): ModuleBox | null {
  if (m.type === 'road') {
    const f = roadFrame(m)
    if (f.aligned) return { x0: m.x, y0: m.y, z0: m.z + 1.01, x1: m.x + m.w, y1: m.y + m.d, z1: m.z + 1.07 }
    const [cx, cy] = roadPoint(m, f.width * 0.5, f.length * 0.5)
    const hw = f.length * 0.5, hd = f.width * 0.5
    const ex = Math.abs(f.alongX) * hw + Math.abs(f.acrossVecX) * hd
    const ey = Math.abs(f.alongY) * hw + Math.abs(f.acrossVecY) * hd
    return {
      x0: cx - ex, y0: cy - ey, z0: m.z + 1.01,
      x1: cx + ex, y1: cy + ey, z1: m.z + 1.07,
      obb: { cx, cy, hw, hd, ux: f.alongX, uy: f.alongY },
    }
  }
  if (m.type === 'stair' && m.cfg.block) return { x0: m.x, y0: m.y, z0: m.z + 1, x1: m.x + 1, y1: m.y + 1, z1: m.z + 1 + (m.cfg.blockHeight ?? 1) }
  if (m.type === 'lift') return liftEnvelope(m)
  return rampEnvelope(m) ?? flatEnvelope(m, cells, modules)
}

/** The shaft box of a lift — the whole 2 × 2 小 or 3 × 3 大 plan — from its lower landing surface to its top cap. */
function liftEnvelope(m: Extract<Module, { type: 'lift' }>): ModuleBox {
  const lo = Math.min(m.from.z, m.to.z)
  const hi = Math.max(m.from.z, m.to.z)
  const size = liftSizeOf(m)
  return { x0: m.x, y0: m.y, z0: lo + 1, x1: m.x + size, y1: m.y + size, z1: hi + 1 }
}

/**
 * True when a cell's exposed top face is a rail track bed (§4.3). The track bed
 * is what sits under the rails: agents cannot walk on it (speed 0) and, by the
 * same rule, equipment must not be laid over it.
 */
export function isTrackBed(cells: readonly Cell[], x: number, y: number, z: number): boolean {
  const c = firstAuthoredCell(cells, x, y, z)
  return c?.fill === 'solid' && c.finish?.top === 'floor.track'
}

/**
 * Every cell a track bed reserves: the bed course `z` and the recessed under-bed
 * course `z - 1` dug by `commitTrackRaw` for the sunken slab/rails or bridge deck.
 */
export function trackBedCells(m: Module): Array<[number, number, number]> {
  if (m.type !== 'track') return []
  const bed = trackCells(m)
  return [...bed, ...bed.map(([x, y, z]): [number, number, number] => [x, y, z - 1])]
}

/** The track module whose bed covers `(x, y, z)`, if any. */
export function trackAt(modules: readonly Module[], x: number, y: number, z: number): Module | undefined {
  let tracks = trackReaders.get(modules)
  if (!tracks) {
    tracks = modules.filter(m => m.type === 'track')
    trackReaders.set(modules, tracks)
  }
  return tracks.find(m => trackCellAt(m, x, y, z))
}
const trackReaders = new WeakMap<readonly Module[], Extract<Module, { type: 'track' }>[]>()

/**
 * Keys of every track-bed cell, from the finish OR a track module's bed. A
 * placed rail digs its cells (they are void, so there is no finish left to
 * read); the finish path keeps the hand-built demo working unchanged.
 */
export function trackBedKeys(cells: readonly Cell[], modules: readonly Module[]): Set<string> {
  const out = new Set<string>()
  for (const c of cells) if (c.fill === 'solid' && c.finish?.top === 'floor.track') out.add(`${c.x},${c.y},${c.z}`)
  for (const m of modules) for (const [x, y, z] of trackBedCells(m)) out.add(`${x},${y},${z}`)
  return out
}

/** True when a cell is a track bed (or its recessed `z - 1` trench) by either rule. */
export function isTrackCell(cells: readonly Cell[], modules: readonly Module[], x: number, y: number, z: number): boolean {
  return isTrackBed(cells, x, y, z) || Boolean(trackAt(modules, x, y, z) || trackAt(modules, x, y, z + 1))
}

/**
 * The floor cells a module stands on, at its own level — the **public** footprint.
 * A room covers its whole `w × h`; a 电梯 its 2 × 2 小 or 3 × 3 大 cells; a rail its bed, a
 * 站台门 its screened strip, a 座椅 and a 广告牌 the run of cells they span; a
 * **run** its two **landings**, which is the floor a 楼梯 or 扶梯 really stands on
 * (its corridor between them is `reservedOpening`'s business, and the ground under
 * its slope is floor a block belongs on). Everything else — a gate, a TVM, a hung
 * piece — is anchored by its single cell.
 *
 * `baseCells` below is the same list narrowed to each piece's anchor cell, for the
 * callers that ask about a module *as a candidate* (a rail's bed is one object, not
 * one cell per metre).
 */
export function moduleFootprint(m: Module): Array<[number, number]> {
  if (m.type === 'road') return roadFootprintCells(m)
  switch (m.type) {
    case 'extinguisher': return extinguisherCells(m).map(([x, y]) => [x, y])
    case 'hanger': return hangerCells(m)
    case 'court':
    case 'building':
    case 'ac-unit':
    case 'electrical-cabinet':
    case 'desk':
    case 'xray-scanner':
    case 'metal-detector':
    case 'tactile':
    case 'floor-mark':
      return floorDecorCells(m)
    case 'retail':
    case 'shop':
    case 'booth': {
      const out: Array<[number, number]> = []
      for (let dx = 0; dx < m.w; dx++) {
        for (let dy = 0; dy < m.h; dy++) {
          out.push(m.axis ? axisStep(m.x, m.y, m.z, m.axis, dx, dy) : [m.x + dx, m.y + dy])
        }
      }
      return out
    }
    case 'platform-edge':
      return edgeCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'billboard':
      return billboardCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'glass':
      return glassCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'mirror':
      return mirrorCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'door':
      return doorCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'calligraphy':
      return calligraphyCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'monitor':
      return monitorCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'linemap':
      return lineMapCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'shelf':
      return shelfCells(m).map(([x,y]) => [x,y])
    case 'vending':
      return vendingCells(m)
    case 'checkout':
      return counterCells(m).map(([x, y]) => [x, y])
    case 'bench':
      return benchCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'parked-vehicle':
    case 'parking-gate':
    case 'busstop':
    case 'roof':
    case 'track':
      return trackCells(m).map(([x, y]) => [x, y] as [number, number])
    case 'parking-lot':
      return parkingLotCells(m)
    case 'lift':
      return liftFootprintCells(m)
    case 'stair':
      if (m.cfg.block) return [[m.x, m.y]]
      return [m.from, m.to].map((p) => {
        const [ox, oy] = orientedModuleCell(m, p.x, p.y, p.z)
        return [ox, oy] as [number, number]
      })
    case 'escalator':
      return escalatorLandings(m).map((p) => {
        const [ox, oy] = orientedModuleCell(m, p.x, p.y, p.z)
        return [ox, oy] as [number, number]
      })
    case 'walkway':
      return walkwayLandings(m).map((p) => {
        const [ox, oy] = orientedModuleCell(m, p.x, p.y, p.z)
        return [ox, oy] as [number, number]
      })
    default:
      return [[m.x, m.y]]
  }
}

/**
 * The floor cells a module is **anchored** by, for the rules that ask about the
 * piece as a whole: a rail's dug bed is one object rather than one cell per metre,
 * and a run is the single cell it was dropped on (its landings are `moduleFootprint`
 * when a caller needs the floor it stands on).
 */
function baseCells(m: Module): Array<[number, number]> {
  switch (m.type) {
    case 'exit':
      // The wall support is one block; the exit's ground opening is derived separately.
      return [[m.x, m.y]]
    case 'retail':
    case 'shop':
    case 'booth':
    case 'platform-edge':
    case 'billboard':
    case 'glass':
    case 'mirror':
    case 'calligraphy':
    case 'linemap':
    case 'monitor':
    case 'parked-vehicle':
    case 'parking-lot':
    case 'parking-gate':
    case 'busstop':
    case 'shelf':
    case 'vending':
    case 'desk':
    case 'xray-scanner':
    case 'checkout':
    case 'bench':
    case 'extinguisher':
    case 'door':
    case 'track':
    case 'lift':
      return moduleFootprint(m)
    case 'hanger':
      return m.cfg.mount === 'post' ? hangerPostCells(m) : moduleFootprint(m)
    default:
      return [[m.x, m.y]]
  }
}

/**
 * True when a candidate would stand on a rail track bed. `placementBlocked`
 * only sees other modules; the block under a track bed is solid and looks like
 * floor, so this is the surface rule that sits beside it. The builder refuses
 * these placements even though nothing else occupies the space.
 *
 * A **hung** fitting under a 站台 or 轨道桥 is not standing on the bed: the
 * deck over its cell is its ceiling (`ceilingMountMissing`), so only the bed's
 * own level refuses it — never the trench check one above, which is exactly
 * the under-deck cell it hangs in.
 */
export function placementOnTrack(cells: readonly Cell[], candidate: Module, modules: readonly Module[] = []): boolean {
  const hung = isCeilingHung(candidate)
  for (const [x, y] of baseCells(candidate)) {
    if (isTrackBed(cells, x, y, candidate.z)) return true
    // A dug bed leaves no finish: the module covers the cell, and its own bed
    // base is the block just under it, so test the candidate's cell and the one
    // above (the trench).
    if (trackAt(modules, x, y, candidate.z)) return true
    if (!hung && trackAt(modules, x, y, candidate.z + 1)) return true
  }
  return false
}

/**
 * True when a solid block may not be built at `(x, y, z)` because it is a
 * reserved opening: the corridor a ramp carves (stair/escalator/lift) or the
 * floor an exit head-house lays over a hole. Equipment already refuses these
 * spaces through `placementBlocked` / `placementOnTrack`; the block brush needs
 * the same guard, or a hand-built cell seals a run the player can see through.
 */
export function reservedOpening(modules: readonly Module[], x: number, y: number, z: number, axis = 0): boolean {
  const normAxis = axis ? axisDegrees(axis) : 0
  if (normAxis) {
    const [wx, wy] = orientedCellCenter(x, y, normAxis)
    return rampOpeningAt(modules, x, y, z, normAxis) || exitFloorAt(modules, Math.floor(wx), Math.floor(wy), z)
  }
  return rampOpeningAt(modules, x, y, z) || exitFloorAt(modules, x, y, z)
}

/* ------------------------------------------------------- wall-mounted decor */

/**
 * Decoration types that must be fixed to a wall block behind them (§5.7): the
 * 广告牌, the 玻璃板, the 站名 and the wall-mounted 线网图. A 线网图's **stand** variant is
 * the one exception — it is a totem on the floor — so the test is the placed module's
 * own, not just its type (`isWallMounted`). A **指示牌** joins them from its own
 * `cfg.mount`, which is why it is not in this set either: a hanging sign wants the
 * ceiling, and only the wall board wants a wall.
 *
 * A **门 is not here**: it carries its own threshold, posts and head, so it stands on the
 * floor like a 货架 and asks the ground rules for a tile, not the wall's for backing.
 */
const WALL_MOUNTED: ReadonlySet<string> = new Set(['billboard', 'glass', 'mirror', 'calligraphy', 'linemap', 'urinal'])

/**
 * Decoration types that hang by rods from the ceiling slab above them (§5.7). A **sign**
 * is deliberately not in this set: its hanging mount and its wall mount are two pieces
 * behind one type, so `isCeilingHung` answers a sign (and the bare `sign-ceiling` id)
 * from `cfg.mount` before this lookup.
 */
const CEILING_MOUNTED: ReadonlySet<string> = new Set(['tv', 'clock', 'clock-digital', 'clock-countdown', 'cctv', 'cctv-ptz', 'cctv-dome', 'light', 'light-circular', 'light-rectangular', 'vent'])

/**
 * True when a piece is bolted flat to a wall. Every wall-mounted type is, except
 * the 线网图's free-standing totem: it stands on the floor on its own plinth, so it
 * answers to the ground rules like a 售票机 and never to the wall's
 * (`equipmentReason`). A 指示牌 answers from its own mount: the wall board is, the
 * hanging one is not. 地面 出入口 uses its doorway style as a wall-mounted exit panel.
 */
export function isWallMounted(m: Module): boolean {
  if (m.type === 'light') return isWallLight(m.cfg)
  if (m.type === 'exit-light') return isWallExitLight(m.cfg)
  if (m.type === 'ac-unit') return isWallAcUnit(m.cfg)
  if (m.type === 'tvm') return m.cfg.variant === 'recharge-wall'
  if (m.type === 'tunnel-fixture') return m.cfg.variant !== 'floor-conduit'
  if (m.type === 'monitor') return m.cfg.mount === 'wall'
  if (m.type === 'exit') return m.cfg.style === 'doorway'
  if (m.type === 'sign') return !signMountSpec(m.cfg.mount).hung
  if (!WALL_MOUNTED.has(m.type)) return false
  if (m.type === 'glass') return !glassStandsOnFloor(glassModuleSpec(m.cfg.variant, m.cfg.curtainHeight))
  return m.type === 'linemap' ? lineMapSpec(m.cfg.mount).mount === 'wall' : true
}

/**
 * The wall courses (local, 0 = the first metre above the floor) a wall-mounted
 * piece needs solid backing on, from the table that owns the piece's own height:
 * a 广告牌 and a 1 m 玻璃板 want the first course, a 2 m panel the first two, a
 * 站名 and a wall 线网图 the band their panel really crosses, and a wall 指示牌 the
 * band its own 0.7 m board is bolted at. 地面 出入口 needs only the first course.
 *
 * One list per type, because "how tall is this panel and where does it sit" is the
 * table's business and this is the rule that reads it — a piece whose courses and
 * whose drawn body disagreed would hang half a metre into thin air.
 */
export function wallMountCourses(m: Module): number[] {
  switch (m.type) {
    case 'tvm': return isWallMounted(m) ? [0, 1] : []
    case 'light': return isWallMounted(m) ? [0] : []
    case 'exit-light': return isWallMounted(m) ? [0] : []
    case 'ac-unit': return isWallMounted(m) ? [0] : []
    case 'tunnel-fixture': return isWallMounted(m) ? [0] : []
    case 'urinal': return [0, 1]
    case 'monitor': return m.cfg.mount === 'wall' ? [0, 1, 2] : []
    case 'billboard': {
      const spec = billboardSpec(m.cfg?.variant)
      if (!spec.totalHeight) return [0]
      return Array.from({ length: spec.totalHeight }, (_, i) => i)
    }
    case 'exit':
      // 地面 exits use the anchor block as their single wall attachment.
      return m.cfg.style === 'doorway' ? [0] : []
    case 'glass':
      return glassWallCourses(glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight))
    case 'mirror':
      return mirrorWallCourses(m.cfg?.height)
    case 'door':
      // A 门 stands on the floor, so it wants no wall behind it at all.
      return []
    case 'calligraphy':
      return calligraphyCourses(calligraphyBottom(m.cfg?.axis), m.panelH)
    case 'linemap':
      return lineMapWallCourses(lineMapSpec(m.cfg?.mount))
    case 'sign':
      return signWallCourses(m.cfg.mount)
    default:
      return []
  }
}

/**
 * True when a piece hangs from the slab overhead — a hanging 指示牌, a 电视, a 时钟 or a
 * 监控. Such a piece wants the **air** at the top of its column, not the cell, so it
 * shares a tile with whatever stands on the floor or is bolted to the wall
 * (`placementBlocked`), and a block laid in that cell is the slab it hangs from
 * rather than something in its way. A **wall** 指示牌 is its opposite number and is
 * not hung.
 *
 * The test reads a **palette id** as readily as a placed module, because the
 * placement tool is armed with the id before there is a module to ask: a 指示牌's two
 * mounts are two tiles (`sign-ceiling` / `sign-wall`) and neither carries a `cfg` yet,
 * so `sign-ceiling` answers for the hanging board and `sign-wall` — like the wall
 * board itself — answers no.
 */
export function isCeilingHung(m: { type: string; cfg?: object }): boolean {
  const { type } = m
  if (type === 'light') return !isWallLight(m.cfg)
  if (type === 'tv-double') return true
  if (type === 'cctv-post' || (type === 'cctv' && (m.cfg as { variant?: string } | undefined)?.variant === 'post')) return false
  if (type === 'monitor-ceiling' || type === 'monitor') return (m.cfg as { mount?: string } | undefined)?.mount !== 'wall'
  if (type === 'hanger-roof' || type.startsWith('hanger-roof-')) return true
  if (type === 'hanger') return (m.cfg as { mount?: string } | undefined)?.mount === 'roof'
  if (type === 'sign' || type === 'sign-ceiling') return signMountSpec(signMountOf(m.cfg)).hung
  return CEILING_MOUNTED.has(type)
}

/**
 * The cell step from a wall-mounted module to the wall it hangs on. The model
 * is built against its local −y face and `placeLocal` turns it by `rot`, so the
 * wall lies at (0,−1) rotated: rot 0 → −y, 1 → +x, 2 → +y, 3 → −x.
 */
export function wallSide(rot: number | undefined): [number, number] {
  const [dx, dy] = rotateLocal(rot, 0, -1)
  // Normalise −0 to 0 so callers (and their tests) see plain integers.
  return [dx === 0 ? 0 : dx, dy === 0 ? 0 : dy]
}

/** Align decor to a wall cell; a sub-metre sign has equal top/bottom margins. */
export function wallDecorAnchorZ(mod: Module, course: number): number {
  if ((mod.type === 'light' && isWallLight(mod.cfg)) || (mod.type === 'exit-light' && isWallExitLight(mod.cfg)) || (mod.type === 'ac-unit' && isWallAcUnit(mod.cfg))) return course - 1
  const box = moduleEnvelope(mod)
  if (!box) return course
  const height = box.z1 - box.z0
  const inset = (mod.type === 'sign' || mod.type === 'tunnel-fixture') && height < 1 ? (1 - height) / 2 : 0
  const anchor = mod.z + course + inset - box.z0
  // Station-name coordinates are integer metres, including in the move card.
  return mod.type === 'calligraphy' ? Math.round(anchor) || 0 : anchor
}

/** Resolve a legacy wall anchor from the backing column and exposed floor. */
export function wallMountStandCell(
  cells: readonly Cell[],
  cell: readonly [number, number, number],
  place: readonly [number, number, number],
  snapToSolidBlock = false,
  _levelBase = 0,
  followCourse = false,
  _storeyHeight = STOREY_HEIGHT,
  modules: readonly Module[] = [],
): [number, number, number] {
  const hit = cells.find((c) => c.x === cell[0] && c.y === cell[1] && c.z === cell[2])
  // 地面 exits attach to an ordinary block face too; they do not require the
  // block to carry one of the station-wall tags used by wall decorations.
  const onWall = hit !== undefined && hit.fill === 'solid' && (snapToSolidBlock || isWallBlock(hit))
  const side = place[0] !== cell[0] || place[1] !== cell[1]
  if (side) {
    // A **wall course** is a block with a block over it — the document's own cells,
    // which is what a wall column is; the street plane over a course below grade reads
    // as uncovered, and only decides between the aimed course and the actual floor.
    const coveredAbove = cells.some((c) => c.fill === 'solid' && c.x === cell[0] && c.y === cell[1] && c.z === cell[2] + 1)
    const columnBelow = followCourse && hit?.fill === 'solid'
      && cells.some((c) => c.fill === 'solid' && c.x === cell[0] && c.y === cell[1] && c.z === cell[2] - 1)
    // The top course of a wall is still an aimed course. Requiring a block
    // above it made a held pane jump back down to the actual floor at the top.
    if (followCourse && (onWall || coveredAbove || columnBelow)) return [place[0], place[1], cell[2] - 1]
    return [place[0], place[1], wallAnchorZ(cells, modules, cell, place)]
  }
  if (!onWall) return [cell[0], cell[1], cell[2]]
  return [cell[0], cell[1], exposedFloorZ(cells, modules, cell[0], cell[1], cell[2]) ?? wallBaseZ(cells, cell) ?? cell[2]]
}

/** Highest exposed support at/below the aim, including authored decks and street.
 * No editing-storey arithmetic: changing the view base cannot move a support. */
export function exposedFloorZ(cells: readonly Cell[], modules: readonly Module[], x: number, y: number, below: number): number | undefined {
  let best: number | undefined
  const accept = (z: number): void => {
    if (z <= below && (best === undefined || z > best)
      && !cells.some(c => c.fill === 'solid' && c.x === x && c.y === y && c.z === z + 1)) best = z
  }
  for (const c of cells) if (c.fill === 'solid' && c.x === x && c.y === y && !isWallBlock(c)) accept(c.z)
  for (const m of modules) {
    if ((m.type === 'track' && trackCellAt(m, x, y, m.z)) || (m.type === 'exit' && exitFloorAt([m], x, y, m.z))) accept(m.z)
  }
  if (virtualSolidAt(cells, modules, x, y, GROUND_Z)) accept(GROUND_Z)
  return best
}

/** With no adjacent floor, use the bottom of the actual contiguous wall. */
function wallBaseZ(cells: readonly Cell[], cell: readonly [number, number, number]): number | undefined {
  const column = new Map(cells.filter(c => c.fill === 'solid' && c.x === cell[0] && c.y === cell[1]).map(c => [c.z, c]))
  if (!column.has(cell[2])) return undefined
  let z = cell[2]
  while (column.has(z - 1)) z--
  return isWallBlock(column.get(z)!) || column.has(z + 1) ? z - 1 : z
}

function wallAnchorZ(cells: readonly Cell[], modules: readonly Module[], cell: readonly [number, number, number], place: readonly [number, number, number]): number {
  const z = Math.max(exposedFloorZ(cells, modules, place[0], place[1], cell[2]) ?? -Infinity, wallBaseZ(cells, cell) ?? -Infinity)
  return Number.isFinite(z) ? z : cell[2]
}

/**
 * True for a wall-mounted piece that is **cladding from its base**: its body starts at
 * the floor top of its own cell and rises its own height (`moduleEnvelope`'s `z0`),
 * which is the 玻璃板 — the one wall piece whose size is a *band* of wall. Such a piece
 * **hangs over the course the pointer is on** (`wallMountStandCell`'s `followCourse`),
 * so a 玻璃板 is a window you place where you aim it rather than floor cladding wherever
 * the pointer happens to be.
 *
 * The 广告牌, the 站名, the 线网图 and the wall 指示牌 are drawn at a `panelZ` of their own
 * instead, so following the pointer would float them a metre above it: those keep the
 * actual floor as their anchor, which is what puts a poster at eye height wherever on
 * the wall it is aimed. A **floor-standing** 玻璃幕墙 is not wall-mounted at all.
 *
 * Answers a **palette id** (`glass-2x2`) as readily as a placed module, because the tool
 * asks it before the module it is about to build exists.
 */
export function wallMountFollowsCourse(m: { type: string; cfg?: object }): boolean {
  if (m.type === 'mirror') return true
  const cfg = m.cfg as { variant?: GlassVariant; curtainHeight?: number } | undefined
  if (m.type === 'glass') return !glassStandsOnFloor(glassModuleSpec(cfg?.variant, cfg?.curtainHeight as 2 | 3 | 4 | undefined))
  if (!m.type.startsWith('glass-')) return false
  return !glassStandsOnFloor(glassSpec(m.type.slice('glass-'.length) as GlassVariant))
}

/** A unit cell step as the side it names (`+y` is `n`, `+x` is `e`). */
function stepSide(dx: number, dy: number): WallSide {
  if (dx > 0) return 'e'
  if (dx < 0) return 'w'
  return dy > 0 ? 'n' : 's'
}

/** Resolve a ceiling support to its exposed floor using actual cells, decks and street. A floor top or empty work plane keeps its exact height. With no floor beneath a slab, retain the aimed free cell instead of inventing a storey. */
export function ceilingMountStandCell(
  cell: readonly [number, number, number],
  place: readonly [number, number, number],
  _levelBase = 0,
  cells?: readonly Cell[],
  _storeyHeight = STOREY_HEIGHT,
  modules: readonly Module[] = [],
): [number, number, number] {
  const dz = place[2] - cell[2]
  if (dz === -1) {
    return [cell[0], cell[1], exposedFloorZ(cells ?? [], modules, cell[0], cell[1], cell[2] - 1) ?? place[2]]
  }
  if (dz === 1) return [cell[0], cell[1], cell[2]]
  if (place[0] === cell[0] && place[1] === cell[1]) return [...cell]
  return [place[0], place[1], wallAnchorZ(cells ?? [], modules, cell, place)]
}

/**
 * A non-tunnel rail bed (站台 or 轨道桥) whose open deck envelope exempts ceiling
 * fittings from track-box collisions when hanging over or under it.
 */
export function isCeilingTrack(m: Module): boolean {
  return m.type === 'track' && !(m.cfg as { tunnel?: boolean }).tunnel
}

/**
 * The concrete underside a track presents to a room below it (`m.z - 1`).
 * Every track (platform, bridge, rectangular tunnel, and round tunnel casing)
 * digs its `z - 1` trench and supplies its own solid underside at `m.z - 1`.
 */
export function trackCeilingUnderside(m: Module): number | null {
  if (m.type !== 'track') return null
  return m.z - BRIDGE_DECK_DEPTH
}

function trackUndersideCovers(track: Extract<Module, { type: 'track' }>, x: number, y: number): boolean {
  return hasRoundTunnel(track) ? tunnelCellAt(track, x, y) : trackCellAt(track, x, y, track.z)
}

/** True when any track bed/casing in `tracks` covers `(x, y)` with its underside at `z`. */
function trackCeilingAt(tracks: readonly Extract<Module, { type: 'track' }>[] | undefined, x: number, y: number, z: number): boolean {
  if (!tracks) return false
  for (const m of tracks) {
    if (m.z - BRIDGE_DECK_DEPTH !== z) continue
    if (trackUndersideCovers(m, x, y)) return true
  }
  return false
}

/** The underside elevation of a flat thin roof (`roof` with no truss/canopy variant). */
export function flatRoofUnderside(m: Module): number | null {
  if (m.type !== 'roof' || m.cfg.variant) return null
  if (m.cfg.plateSnap === 'lower') return m.z
  if (m.cfg.plateSnap === 'upper') return m.z + 0.75
  return m.z + 1 + TRUSS_ROOF_BASE
}

/** True when a flat thin roof covers plan cell `(x, y)`. */
function flatRoofCovers(roof: RoofMod, x: number, y: number): boolean {
  const [lx, ly] = rotateLocal(-moduleRot(roof), x - roof.x - (roof.railOffset?.[0] ?? 0), y - roof.y - (roof.railOffset?.[1] ?? 0))
  return lx >= -0.5 - 1e-6 && lx < roof.w - 0.5 + 1e-6 && ly >= -0.5 - 1e-6 && ly < roof.d - 0.5 + 1e-6
}

/** True when any flat thin roof in `roofs` covers `(x, y)`. */
function flatRoofCeilingAt(roofs: readonly RoofMod[] | undefined, x: number, y: number): boolean {
  if (!roofs) return false
  for (const m of roofs) {
    if (flatRoofCovers(m, x, y)) return true
  }
  return false
}

/** Aim one cell below the nearest actual exposed underside in the face-adjacent column. With no ceiling, retain the real floor or pointer height; support validation refuses unsupported pieces. */
export function hungCeilingAim(
  cell: readonly [number, number, number],
  place: readonly [number, number, number],
  levelBase = 0,
  cells: readonly Cell[] = [],
  modules: readonly Module[] = [],
  storeyHeight = STOREY_HEIGHT,
): [number, number, number] {
  const side = place[0] !== cell[0] || place[1] !== cell[1]
  const x = side ? place[0] : cell[0]
  const y = side ? place[1] : cell[1]
  // Only a **slab's own underside** aimed at can be the ceiling itself; every other hit looks above
  // the block the pointer is on, so a wall's course and a floor slab are never mistaken for one.
  const from = !side && place[2] < cell[2] ? cell[2] : cell[2] + 1
  const top = topBlockZ(cells, x, y, from, modules)
  if (top === null) return ceilingMountStandCell(cell, place, levelBase, cells, storeyHeight, modules)
  return [x, y, Math.ceil(top) - 1]
}

/**
 * The **ceiling** of the space a pointer is in: the lowest solid cell of a column at or above
 * `from` whose own cell below it is open air — the first **underside** overhead. A wall's own
 * courses are skipped, each sitting on another course, so aiming anywhere on a wall that reaches
 * the slab still finds the slab; a column with nothing overhead reads `null`.
 *
 * A track bed / tunnel casing counts as a top block too: every track excavates its bed course
 * (`z` and `z - 1`), so no solid cell marks the deck, and a bridge hangs over void. The deck's
 * underside (`track.z - 1`) is the ceiling there, with the same open-air-below rule as a slab.
 */
export function topBlockZ(cells: readonly Cell[], x: number, y: number, from: number, modules: readonly Module[] = []): number | null {
  const index = ceilingCellIndex(cells)
  const supports = ceilingModuleSupports(modules)
  let top: number | null = null
  const col = index.undersides.get(`${x},${y}`)
  if (col) {
    for (const z of col) {
      if (z >= from && (top === null || z < top)) top = z
    }
  }
  for (const m of supports.tracks) {
    const underside = m.z - BRIDGE_DECK_DEPTH
    if (underside < from || (top !== null && underside >= top)) continue
    if (!trackUndersideCovers(m, x, y)) continue
    if (index.solid.has(surfaceKey(x, y, underside - 1))) continue
    top = underside
  }
  for (const { roof, underside } of supports.flatRoofs) {
    if (underside < from || (top !== null && underside >= top)) continue
    if (!flatRoofCovers(roof, x, y)) continue
    if (index.solid.has(surfaceKey(x, y, Math.ceil(underside) - 1))) continue
    top = underside
  }
  if (GROUND_Z >= from && (top === null || GROUND_Z < top) && !index.solid.has(surfaceKey(x, y, GROUND_Z - 1))) {
    const isGround = Number.isInteger(x) && Number.isInteger(y)
      ? blockIndex(cells, modules).ground(x, y, GROUND_Z)
      : virtualSolidAt(cells, modules, x, y, GROUND_Z)
    if (isGround) top = GROUND_Z
  }
  return top
}

/**
 * The underside elevation of a solid cell, virtual street, track underside, or flat
 * thin roof sitting directly over the piece's own cell (`m.z`). Returns `null` when
 * none covers `(m.x, m.y)` directly overhead.
 */
function directOverheadCeiling(cells: readonly Cell[], m: { x: number; y: number; z: number }, modules: readonly Module[] = []): number | null {
  const index = ceilingCellIndex(cells)
  if (index.solid.has(surfaceKey(m.x, m.y, m.z))) return null
  if (m.z === GROUND_Z) {
    const isGround = Number.isInteger(m.x) && Number.isInteger(m.y)
      ? blockIndex(cells, modules).ground(m.x, m.y, m.z)
      : virtualSolidAt(cells, modules, m.x, m.y, m.z)
    if (isGround) return null
  }
  const supports = ceilingModuleSupports(modules)
  const upperRoof = m.z + 0.75
  if (flatRoofCeilingAt(supports.flatRoofsByUnderside.get(upperRoof), m.x, m.y)) {
    return upperRoof
  }
  const over = m.z + 1
  if (index.solid.has(surfaceKey(m.x, m.y, over))) return over
  if (over === GROUND_Z) {
    const isGround = Number.isInteger(m.x) && Number.isInteger(m.y)
      ? blockIndex(cells, modules).ground(m.x, m.y, over)
      : virtualSolidAt(cells, modules, m.x, m.y, over)
    if (isGround) return over
  }
  if (trackCeilingAt(supports.tracksByUnderside.get(over), m.x, m.y, over)) return over
  if (flatRoofCeilingAt(supports.flatRoofsByUnderside.get(over), m.x, m.y)) {
    return over
  }
  return null
}

/**
 * True when a solid cell, virtual street, track underside, or flat thin roof sits
 * **directly over** the piece's own cell (`m.z`). Such a piece hangs directly from that plane.
 */
export function topBlockOver(cells: readonly Cell[], m: { x: number; y: number; z: number }, modules: readonly Module[] = []): boolean {
  return directOverheadCeiling(cells, m, modules) !== null
}

export type CeilingSupportKind = 'top-block' | 'hanger-roof' | 'hanger-post' | 'ceiling' | 'authored-anchor' | 'fallback'

export interface CeilingMount {
  /** World document Z of the surface the piece hangs from. */
  ceiling: number
  /** Local height above `m.z + 1` (excluding `models.ts`'s roof-hanger lift). */
  local: number
  /** Which rule supplied the mount. */
  support: CeilingSupportKind
}

/**
 * The single canonical ceiling-mount resolver shared by rendering, collision,
 * block occupancy and edit reconciliation.
 *
 * Ceiling-mount resolution precedence:
 * 1. `topBlockOver` — solid cell, unexcavated street, or track/tunnel underside at `m.z + 1`;
 * 2. authored `hanger` beam supporting `m`;
 * 3. `ceilingAnchored` — keep an explicitly anchored fixture at `m.z + 1` so deleting a
 *    suspended ceiling (or slab) above it never pulls it upwards to a higher slab;
 * 4. `ceilingMountHeight` — nearest exposed underside strictly above `m.z + 1` (for unanchored fixtures);
 * 5. nominal storey fallback.
 */
export function resolveCeilingMount(
  m: Module,
  cells: readonly Cell[] | undefined,
  modules: readonly Module[] = [],
  fallbackLocal?: number,
): CeilingMount {
  const defaultLocal = fallbackLocal ?? ((m as { storeyHeight?: number }).storeyHeight ?? STOREY_HEIGHT) - 1
  if (cells) {
    const direct = directOverheadCeiling(cells, m, modules)
    if (direct !== null) return { ceiling: direct, local: direct - (m.z + 1), support: 'top-block' }
    if (isCeilingHung(m)) {
      if (m.type !== 'hanger') {
        const { hangers } = ceilingModuleSupports(modules)
        let anyHanger = false
        let roofHanger = false
        for (const h of hangers) {
          if (!hangerSupports(h, m)) continue
          anyHanger = true
          if (h.cfg.mount === 'roof') { roofHanger = true; break }
        }
        if (anyHanger) {
          return roofHanger
            ? { ceiling: m.z + 1 + HANGER_BAR_TOP - HANGER_BAR_DEPTH, local: HANGER_POST_BAR_TOP - HANGER_BAR_DEPTH, support: 'hanger-roof' }
            : { ceiling: m.z + 1 + HANGER_POST_BAR_TOP - HANGER_BAR_DEPTH, local: HANGER_POST_BAR_TOP - HANGER_BAR_DEPTH, support: 'hanger-post' }
        }
      }
      if (m.ceilingAnchored) return { ceiling: m.z + 1, local: 0, support: 'authored-anchor' }
      const mount = ceilingMountHeight(cells, m, modules)
      if (mount !== null) return { ceiling: m.z + 1 + mount, local: mount, support: 'ceiling' }
    }
  }
  if (m.ceilingAnchored) return { ceiling: m.z + 1, local: 0, support: 'authored-anchor' }
  return { ceiling: m.z + 1 + defaultLocal, local: defaultLocal, support: 'fallback' }
}

/**
 * The local height — above the cell's own floor top — of the surface a **hung** piece hangs from.
 */
export function hangCeilingLocal(m: Module, cells: readonly Cell[], modules: readonly Module[] = [], fallback?: number): number {
  return resolveCeilingMount(m, cells, modules, fallback).local
}

/**
 * Reconcile a ceiling-hung module's saved `z` and `ceilingAnchored` against real
 * grid support so saves never accumulate stale flags or floor-level anchors.
 */
export function reconcileCeilingModule(m: Module, cells: readonly Cell[], modules: readonly Module[]): Module {
  if (m.type === 'hanger' || !isCeilingHung(m)) return m
  const mount = resolveCeilingMount(m, cells, modules)
  if (mount.support === 'top-block') {
    return m.ceilingAnchored ? m : { ...m, ceilingAnchored: true }
  }
  if (mount.support === 'ceiling') {
    const nextZ = Math.ceil(mount.ceiling) - 1
    if (m.z === nextZ && m.ceilingAnchored) return m
    return { ...m, z: nextZ, ceilingAnchored: true }
  }
  if (mount.support === 'hanger-roof' || mount.support === 'hanger-post') {
    if (!m.ceilingAnchored) return m
    const { ceilingAnchored: _drop, ...rest } = m
    return rest as Module
  }
  return m
}

/**
 * Reconcile ceiling-hung modules against the current grid. When `columns` is
 * supplied (`${x},${y}`), only modules in those columns are checked, and if none
 * sit there the cell index is never touched. Returns the original array reference
 * when nothing changed.
 */
export function reconcileCeilingModules(
  cells: readonly Cell[],
  modules: readonly Module[],
  columns?: ReadonlySet<string>,
): Module[] {
  if (columns && columns.size === 0) return modules as Module[]
  let out: Module[] | null = null
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i]
    if (m.type === 'hanger' || !isCeilingHung(m)) continue
    if (columns && !columns.has(`${m.x},${m.y}`)) continue
    const next = reconcileCeilingModule(m, cells, modules)
    if (next !== m) {
      if (!out) out = modules.slice()
      out[i] = next
    }
  }
  return out ?? (modules as Module[])
}

/**
 * Collect `(x, y)` columns whose ceiling support changed between two immutable
 * snapshots (solid/void cell edits, track edits, or hanger edits) and reconcile
 * any ceiling-hung modules in those columns. Returns `nextModules` unchanged when
 * nothing moved or flipped.
 */
export function reconcileCeilingAfterEdit(
  prevCells: readonly Cell[],
  nextCells: readonly Cell[],
  prevModules: readonly Module[],
  nextModules: readonly Module[],
): Module[] {
  const columns = new Set<string>()
  if (prevCells !== nextCells) {
    const common = Math.min(prevCells.length, nextCells.length)
    let prefix = 0
    let suffix = 0
    while (prefix < common && prevCells[prefix] === nextCells[prefix]) prefix++
    while (suffix < common - prefix && prevCells[prevCells.length - 1 - suffix] === nextCells[nextCells.length - 1 - suffix]) suffix++
    for (let i = prefix; i < prevCells.length - suffix; i++) columns.add(`${prevCells[i].x},${prevCells[i].y}`)
    for (let i = prefix; i < nextCells.length - suffix; i++) columns.add(`${nextCells[i].x},${nextCells[i].y}`)
  }
  if (prevModules !== nextModules) {
    const addSupportColumns = (m: Module): void => {
      if (m.type === 'track') {
        for (const [x, y] of tunnelCells(m)) columns.add(`${x},${y}`)
      } else if (m.type === 'hanger') {
        for (const [x, y] of hangerCells(m)) columns.add(`${x},${y}`)
      } else if (m.type === 'roof' && !m.cfg.variant) {
        for (const [x, y] of trackCells(m)) columns.add(`${x},${y}`)
      }
    }
    const isSupport = (m: Module): boolean =>
      m.type === 'track' || m.type === 'hanger' || (m.type === 'roof' && !m.cfg.variant)
    const prevById = new Map<string, Module>()
    for (const m of prevModules) if (isSupport(m)) prevById.set(m.id, m)
    const seen = new Set<string>()
    for (const m of nextModules) {
      if (!isSupport(m)) continue
      seen.add(m.id)
      const old = prevById.get(m.id)
      if (!old) { addSupportColumns(m); continue }
      if (old !== m) { addSupportColumns(old); addSupportColumns(m) }
    }
    for (const [id, old] of prevById) if (!seen.has(id)) addSupportColumns(old)
  }
  if (columns.size === 0) return nextModules as Module[]
  let prevById: Map<string, Module> | null = null
  let out: Module[] | null = null
  for (let i = 0; i < nextModules.length; i++) {
    const m = nextModules[i]
    if (m.type === 'hanger' || !isCeilingHung(m)) continue
    if (!columns.has(`${m.x},${m.y}`)) continue
    let next: Module
    if (!m.ceilingAnchored && !topBlockOver(nextCells, m, nextModules)) {
      if (!prevById) {
        prevById = new Map<string, Module>()
        for (const pm of prevModules) {
          if (pm.type !== 'hanger' && isCeilingHung(pm)) prevById.set(pm.id, pm)
        }
      }
      const prevMod = prevById.get(m.id)
      const hadOverhead = prevMod !== undefined
        && prevMod.x === m.x && prevMod.y === m.y && prevMod.z === m.z
        && topBlockOver(prevCells, prevMod, prevModules)
      if (hadOverhead) {
        const { hangers } = ceilingModuleSupports(nextModules)
        const onHanger = hangers.some((h) => hangerSupports(h, m))
        next = onHanger ? reconcileCeilingModule(m, nextCells, nextModules) : { ...m, ceilingAnchored: true }
      } else {
        next = reconcileCeilingModule(m, nextCells, nextModules)
      }
    } else {
      next = reconcileCeilingModule(m, nextCells, nextModules)
    }
    if (next !== m) {
      if (!out) out = nextModules.slice()
      out[i] = next
    }
  }
  return out ?? (nextModules as Module[])
}

/** Snap a vertical inscription to one cardinal side of a thick pillar. */
export function calligraphyOnPillar(mod: Module, host: Module | undefined, point?: readonly [number, number, number?]): Module | null {
  if (mod.type !== 'calligraphy' || mod.cfg.axis !== 'v' || host?.type !== 'pillar' || host.cfg.size !== 'thick' || !point) return null
  const rawDx = point[0] - (host.x + 0.5 + (host.railOffset?.[0] ?? 0))
  const rawDy = point[1] - (host.y + 0.5 + (host.railOffset?.[1] ?? 0))
  const [dx, dy] = host.axis ? rotateLocal(-host.axis / 90, rawDx, rawDy) : [rawDx, rawDy]
  const rot = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 0 : 2)
  // The pointed metre course fixes the inscription's height, just like wall decor.
  const z = point[2] === undefined ? host.z : Math.floor(point[2]) - 1
  return {
    ...mod,
    x: host.x,
    y: host.y,
    z,
    rot,
    ...(host.axis ? { axis: host.axis } : {}),
    ...(host.railOffset ? { railOffset: host.railOffset } : {}),
    cfg: { ...mod.cfg, pillarId: host.id },
  }
}

function pillarSupportsCalligraphy(pillar: Module, ink: Module): boolean {
  return pillar.type === 'pillar' && pillar.cfg.size === 'thick' && ink.type === 'calligraphy' && ink.cfg.axis === 'v'
    && ink.cfg.pillarId === pillar.id && ink.x === pillar.x && ink.y === pillar.y
    && ink.z + calligraphyBottom('v') >= pillar.z + 0.1 - 1e-8
    && ink.z + calligraphyBottom('v') + ink.panelH <= pillar.z + pillar.cfg.height - 0.1 + 1e-8
}

/** Resolve the bracket centre from the visible face and the pointer height. */
export function aimBracketSign(
  mod: Extract<Module, { type: 'sign' }>,
  cell: readonly number[], place: readonly number[], point: readonly [number, number, number?] | undefined,
  host?: Module, backing?: Cell, modules: readonly Module[] = [],
): typeof mod | null {
  const height = point?.[2]
  if (height === undefined) return null
  const rot = [0, 1, 2, 3].find(r => {
    const [dx, dy] = wallSide(r)
    return cell[0] === place[0]! + dx && cell[1] === place[1]! + dy
  })
  const { pillarId: _host, bracketOffset: _offset, bracketFace: _face, ...cfg } = mod.cfg
  if (!host && backing?.fill === 'solid' && (shapeOf(backing) !== null || backing.plan !== undefined)) {
    const face = snapBracketFace(backing, [point![0], point![1], height], place[0]! - cell[0]!, place[1]! - cell[1]!)
    return face ? { ...mod, x: backing.x, y: backing.y, z: backing.z - 1, rot: normRot(Math.round(face.turn)), cfg: { ...cfg, bracketFace: face } } : null
  }
  const cover = isPsdEndCover(host)
    ? host
    : !host ? modules.find(m => isPsdEndCoverAt(m, cell[0]!, cell[1]!, cell[2]!)) : undefined
  if (cover) {
    const face = snapBracketFaceOnRect(cover.x, cover.y, psdEndCoverRect(cover), [point![0], point![1], height], place[0]! - cell[0]!, place[1]! - cell[1]!)
    return face ? { ...mod, x: cover.x, y: cover.y, z: cover.z - 1, rot: normRot(Math.round(face.turn)), cfg: { ...cfg, bracketFace: face } } : null
  }
  if (host?.type === 'pillar' && host.axis) {
    const offset = pillarOffset(host)
    const cx = host.x + 0.5 + (host.railOffset?.[0] ?? 0) + offset.x
    const cy = host.y + 0.5 + (host.railOffset?.[1] ?? 0) + offset.y
    const [ldx, ldy] = rotateLocal(-host.axis / 90, point![0] - cx, point![1] - cy)
    const localRot = Math.abs(ldx) > Math.abs(ldy) ? (ldx > 0 ? 3 : 1) : (ldy > 0 ? 0 : 2)
    const turn = localRot + host.axis / 90
    const [sx, sy] = rotateLocal(turn, 0, -1)
    const radius = pillarWidth(host) / 2 - (host.cfg.size === 'thick' ? 0.012 : 0)
    const z = Math.floor(height) - 1
    const face: BracketFace = {
      x: (cx - host.x) - sx * radius,
      y: (cy - host.y) - sy * radius,
      turn,
      lift: 0,
    }
    return { ...mod, x: host.x, y: host.y, z, rot: normRot(Math.round(turn)), cfg: { ...cfg, pillarId: host.id, bracketFace: face } }
  }
  if (rot === undefined) return null
  const z = (host?.type === 'pillar' ? Math.floor(height) : cell[2]!) - 1
  if (host?.type === 'pillar') {
    const offset = pillarOffset(host)
    const [sx, sy] = wallSide(rot)
    const radius = pillarWidth(host) / 2 - (host.cfg.size === 'thick' ? 0.012 : 0)
    return { ...mod, x: host.x, y: host.y, z, rot, cfg: { ...cfg, pillarId: host.id,
      bracketOffset: { x: offset.x - sx * (0.5 + radius), y: offset.y - sy * (0.5 + radius) } } }
  }
  return { ...mod, x: place[0]!, y: place[1]!, z, rot, cfg }
}

function pillarSupportsBracket(pillar: Module, sign: Module): boolean {
  if (pillar.type !== 'pillar' || sign.type !== 'sign' || sign.cfg.mount !== 'bracket' ||
    sign.cfg.pillarId !== pillar.id || sign.x !== pillar.x || sign.y !== pillar.y) return false
  const box = moduleEnvelope(sign)
  const top = pillar.z + 1 + pillar.cfg.height - (pillar.cfg.bridgeId ? BRIDGE_DECK_DEPTH + 1 : 0)
  return !!box && box.z0 >= pillar.z + 1 && box.z1 <= top
}

/**
 * True when a wall-mounted decoration has no wall behind it. Every cell of the run
 * needs its own backing — three cells wide needs three — and so does **every
 * course the panel crosses** (`wallMountCourses`): a poster wants the first metre
 * of its wall, a 2 m 玻璃板 the first two, and a 竖排 inscription the band its column
 * climbs, so a wall that stops after one metre carries the poster and refuses the
 * glass. Auto walls and the 墙 tool both lay four courses from the floor's top,
 * which is why a plainly built wall backs every one of them.
 *
 * A **半墙** is only a wall on the half of its cell it keeps: its face on the far
 * side is half a block away, so a panel bolted there would hang in mid-air. The
 * backing therefore has to keep the half that faces the panel — which is a
 * function of the panel's own `rot`, like everything else about the mount, so
 * `autofaceWallMount` can simply turn the piece to a side that really backs it.
 */
export function wallFaceOf(m: Module): BracketFace | undefined {
  const cfg = m.cfg as { wallFace?: BracketFace; bracketFace?: BracketFace; mount?: string } | undefined
  if (!cfg) return undefined
  if (m.type === 'sign' && cfg.mount === 'bracket') return cfg.bracketFace ?? cfg.wallFace
  return cfg.wallFace
}

/**
 * Wall-mounted fixtures compact enough (≤ 0.5 m wide) to mount on narrow 0.5 m faces
 * (thin wall corners and the side/end faces of thin walls) as well as thick pillars.
 */
export function allowsNarrowWallFace(m: Module): boolean {
  if (m.type === 'light') return isWallLight(m.cfg)
  if (m.type === 'exit-light') return isWallExitLight(m.cfg)
  if (m.type === 'ac-unit') return isWallAcUnit(m.cfg)
  if (m.type === 'tunnel-fixture') return m.cfg.variant === 'junction-box'
  if (m.type === 'sign') return m.cfg.mount === 'bracket'
  return false
}

export function stripWallFace<T extends Module>(m: T): T {
  const cfg = m.cfg as Record<string, unknown> | undefined
  if (!cfg) return m
  const dropPillar = m.type !== 'calligraphy' && !(m.type === 'sign' && cfg.mount === 'bracket') && 'pillarId' in cfg && cfg.pillarId !== undefined
  const dropFace = 'wallFace' in cfg && cfg.wallFace !== undefined
  if (!dropFace && !dropPillar) return m
  const next = { ...cfg }
  if (dropFace) delete next.wallFace
  if (dropPillar) delete next.pillarId
  return { ...m, cfg: next } as T
}

export function wallFaceSpec(m: Module): WallFaceSpec | null {
  if (!isWallMounted(m)) return null
  const z0 = m.z + 1
  const narrowAllowed = allowsNarrowWallFace(m)
  switch (m.type) {
    case 'light': {
      const spot = m.cfg.variant === 'spot'
      return { halfW: 0.16, depth: spot ? 0.44 : 0.28, z0: z0 + 0.24, z1: z0 + 0.76, narrowAllowed }
    }
    case 'exit-light': {
      const halfH = EXIT_LIGHT_WALL.height / 2
      return {
        halfW: EXIT_LIGHT_WALL.width / 2,
        depth: EXIT_LIGHT_WALL.depth + 0.02,
        z0: z0 + EXIT_LIGHT_WALL.centerZ - halfH,
        z1: z0 + EXIT_LIGHT_WALL.centerZ + halfH,
        narrowAllowed,
      }
    }
    case 'ac-unit':
      return {
        halfW: COMPACT_AC_WALL.width / 2,
        depth: COMPACT_AC_WALL.depth,
        z0: z0 + COMPACT_AC_WALL.bottom,
        z1: z0 + COMPACT_AC_WALL.top,
        narrowAllowed,
      }
    case 'tunnel-fixture': {
      const [w, d, h] = TUNNEL_FIXTURE_SIZE[m.cfg.variant] ?? TUNNEL_FIXTURE_SIZE['junction-box']
      return { halfW: w / 2, depth: d, z0, z1: z0 + h, narrowAllowed }
    }
    case 'urinal':
      return { halfW: 0.3, depth: 0.46, z0: z0 + 0.27, z1: z0 + 1.72, narrowAllowed }
    case 'tvm':
      return { halfW: WALL_RECHARGE.width / 2, depth: WALL_RECHARGE.depth, z0: z0 + WALL_RECHARGE.bottom, z1: z0 + WALL_RECHARGE.top, narrowAllowed }
    case 'monitor': {
      const w = m.w > 0 ? m.w : 3
      return { halfW: w / 2, depth: PANEL_DEPTH, z0: z0 + 0.5, z1: z0 + 2.5, widthCells: w, narrowAllowed }
    }
    case 'billboard': {
      const spec = billboardSpec(m.cfg?.variant)
      const pz = z0 + spec.panelZ
      const half = spec.panelH / 2 + (spec.totalHeight ? 0.12 : FRAME_PAD)
      return { halfW: m.w / 2, depth: PANEL_DEPTH, z0: pz - half, z1: pz + half, widthCells: m.w, narrowAllowed }
    }
    case 'glass': {
      const spec = glassModuleSpec(m.cfg?.variant, m.cfg?.curtainHeight)
      return { halfW: m.w / 2, depth: PANEL_DEPTH, z0, z1: z0 + spec.h, widthCells: m.w, narrowAllowed }
    }
    case 'mirror': {
      const w = mirrorSpan(m.w)
      return { halfW: w / 2, depth: PANEL_DEPTH, z0, z1: z0 + mirrorSpan(m.cfg?.height), widthCells: w, narrowAllowed }
    }
    case 'calligraphy': {
      const bottom = calligraphyBottom(m.cfg?.axis)
      return { halfW: m.w / 2, depth: PANEL_DEPTH, z0: z0 + bottom, z1: z0 + bottom + m.panelH, widthCells: m.w, narrowAllowed }
    }
    case 'linemap': {
      const spec = lineMapSpec(m.cfg?.mount)
      const bottom = spec.panelZ - spec.panelH / 2
      return { halfW: m.w / 2, depth: PANEL_DEPTH, z0: z0 + bottom - LINE_MAP_FRAME_PAD, z1: z0 + bottom + spec.panelH + LINE_MAP_FRAME_PAD, widthCells: m.w, narrowAllowed }
    }
    case 'sign': {
      const spec = signMountSpec(m.cfg.mount)
      const half = PANEL_MIN_H / 2
      const width = signBoardsPanel(mountedSignBoards('wall', signBoardsOf(m.cfg))).w
      const widthCells = effectiveModuleSpanAlign(m) === 'seam' ? 2 : undefined
      return { halfW: width / 2, depth: WALL_SIGN_STAND_OFF, z0: z0 + spec.panelZ - half, z1: z0 + spec.panelZ + half, widthCells, narrowAllowed }
    }
    case 'exit': {
      if (m.cfg.style !== 'doorway') return null
      const { half } = exitSpan(m)
      const panelBottom = m.cfg.mountZ ?? z0
      return { halfW: half, depth: PANEL_DEPTH, z0: panelBottom + 0.04, z1: panelBottom + 0.96, widthCells: Math.round(half * 2), narrowAllowed }
    }
    default:
      return null
  }
}

function pillarSupportsWallFixture(pillar: Module, fixture: Module): boolean {
  if (pillar.type !== 'pillar' || pillar.cfg.size !== 'thick' || !allowsNarrowWallFace(fixture)) return false
  if (fixture.type === 'sign' && fixture.cfg.mount === 'bracket') return false
  const cfg = fixture.cfg as { pillarId?: string; wallFace?: BracketFace } | undefined
  if (!cfg?.pillarId || cfg.pillarId !== pillar.id || !cfg.wallFace) return false
  if (fixture.x !== pillar.x || fixture.y !== pillar.y) return false
  const box = moduleEnvelope(fixture)
  const top = pillar.z + 1 + pillar.cfg.height - (pillar.cfg.bridgeId ? BRIDGE_DECK_DEPTH + 1 : 0)
  return !!box && box.z0 >= pillar.z + 1 - 1e-8 && box.z1 <= top + 1e-8
}

/** Snap any non-bracket wall-mounted piece onto an exposed face of a shaped block, a thick pillar, or a PSD cover panel. */
export function aimWallMountedFace(
  cells: readonly Cell[],
  mod: Module,
  cell: readonly number[],
  place: readonly number[],
  point: readonly [number, number, number?] | undefined,
  backing?: Cell,
  host?: Module,
  modules: readonly Module[] = [],
): Module | null {
  if (!isWallMounted(mod)) return null
  if (mod.type === 'sign' && (mod.cfg.mount === 'bracket' || mod.cfg.boothId)) return null
  if (mod.type === 'calligraphy' && mod.cfg.pillarId) return null
  const height = point?.[2]
  if (height === undefined) return null
  const bare = stripWallFace(mod)
  if (host?.type === 'pillar' && host.cfg.size === 'thick' && allowsNarrowWallFace(bare)) {
    const offset = pillarOffset(host)
    const cx = host.x + 0.5 + (host.railOffset?.[0] ?? 0) + offset.x
    const cy = host.y + 0.5 + (host.railOffset?.[1] ?? 0) + offset.y
    const rawDx = point![0] - cx
    const rawDy = point![1] - cy
    const [dx, dy] = host.axis ? rotateLocal(-host.axis / 90, rawDx, rawDy) : [rawDx, rawDy]
    const rot = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 0 : 2)
    const turn = rot + (host.axis ?? 0) / 90
    const [sx, sy] = rotateLocal(turn, 0, -1)
    const radius = pillarWidth(host) / 2 - 0.012
    const course = Math.floor(height)
    const z = bare.type === 'light' ? course - 1 : wallDecorAnchorZ(bare, course)
    const face: BracketFace = {
      x: (cx - host.x) - sx * radius,
      y: (cy - host.y) - sy * radius,
      turn,
      lift: 0,
    }
    return {
      ...bare,
      x: host.x,
      y: host.y,
      z,
      rot: normRot(Math.round(turn)),
      cfg: { ...bare.cfg, pillarId: host.id, wallFace: face },
    } as Module
  }
  const spec = wallFaceSpec(bare)
  if (!spec) return null
  const cover = isPsdEndCover(host)
    ? host
    : (backing?.fill !== 'solid' || (shapeOf(backing) === null && !backing.plan))
      ? modules.find(m => isPsdEndCoverAt(m, cell[0]!, cell[1]!, cell[2]!))
      : undefined
  if (cover) {
    const face = snapWallFaceOnRect(cells, modules, cover.x, cover.y, cover.z, psdEndCoverRect(cover), [point![0], point![1], height], place[0]! - cell[0]!, place[1]! - cell[1]!, spec)
    if (!face) return null
    return {
      ...bare,
      x: cover.x,
      y: cover.y,
      rot: normRot(Math.round(face.turn)),
      cfg: { ...bare.cfg, wallFace: face },
    } as Module
  }
  if (backing?.fill !== 'solid' || (shapeOf(backing) === null && !backing.plan)) return null
  const face = snapWallFace(cells, backing, [point![0], point![1], height], place[0]! - cell[0]!, place[1]! - cell[1]!, spec, modules)
  if (!face) return null
  return {
    ...bare,
    x: backing.x,
    y: backing.y,
    rot: normRot(Math.round(face.turn)),
    cfg: { ...bare.cfg, wallFace: face },
  } as Module
}

export function wallMountMissing(cells: readonly Cell[], candidate: Module, modules: readonly Module[] = []): boolean {
  if (!isWallMounted(candidate)) return false
  if (candidate.type === 'calligraphy' && candidate.cfg.pillarId) return !modules.some(m => pillarSupportsCalligraphy(m, candidate))
  if (candidate.type === 'sign' && candidate.cfg.mount === 'bracket' && candidate.cfg.bracketFace) {
    if (candidate.cfg.pillarId) return !modules.some(m => pillarSupportsBracket(m, candidate))
    const backing = firstAuthoredCell(cells, candidate.x, candidate.y, candidate.z + 1)
    if (backing?.fill === 'solid' && bracketFaceSupported(backing, candidate.cfg.bracketFace)) return false
    return !modules.some(m => isPsdEndCoverAt(m, candidate.x, candidate.y, candidate.z + 1) && bracketFaceSupportedOnRect(psdEndCoverRect(m), candidate.cfg.bracketFace!))
  }
  const face = wallFaceOf(candidate)
  if (face && !(candidate.type === 'sign' && candidate.cfg.mount === 'bracket')) {
    const pillarId = (candidate.cfg as { pillarId?: string } | undefined)?.pillarId
    if (pillarId) return !modules.some(m => pillarSupportsWallFixture(m, candidate))
    const spec = wallFaceSpec(candidate)
    return !spec || !wallFaceSupported(cells, candidate.x, candidate.y, face, spec, modules)
  }
  if (candidate.type === 'sign' && candidate.cfg.mount === 'bracket' && candidate.cfg.pillarId) {
    return !modules.some(m => pillarSupportsBracket(m, candidate))
  }
  if (candidate.type === 'sign' && candidate.cfg.boothId) {
    return !modules.some((m) => boothSupportsSign(m, candidate))
  }
  const [dx, dy] = wallSide(candidate.rot)
  // The half of the backing cell the panel's own back plane touches.
  const needed = stepSide(-dx, -dy)
  const bounds = moduleEnvelope(candidate)
  const courses = bounds && !Number.isInteger(candidate.z)
    ? Array.from({ length: Math.ceil(bounds.z1 - 1e-8) - Math.floor(bounds.z0 + 1e-8) }, (_, i) => Math.floor(bounds.z0 + 1e-8) + i - candidate.z - 1)
    : wallMountCourses(candidate)
  for (const course of courses) {
    const nz = candidate.type === 'exit' && candidate.cfg.style === 'doorway'
      ? candidate.cfg.mountZ ?? candidate.z + 1 + course
      : Math.round(candidate.z + 1 + course)
    for (const [bx, by] of baseCells(candidate)) {
      const back = cells.find((c) => c.fill === 'solid' && c.x === bx + dx && c.y === by + dy && c.z === nz)
      // The 地面 exit is a shallow sign on the face of any solid 1 m block.
      // Its support is only the existence of that block, not wall tags or half-wall facing.
      if (candidate.type === 'exit' && candidate.cfg.style === 'doorway') {
        if (back === undefined) return true
        continue
      }
      // A wall course at street level may be backed by the virtual street
      // itself — the slab edge the panel bolts to — unless it is a dug hole.
      if (back === undefined && (nz !== GROUND_Z || groundHoleAt(cells, modules, bx + dx, by + dy))) return true
      if (back === undefined) continue
      // A cut cell backs the panel only where it keeps the half the panel's back
      // plane touches. A 半墙 facing away is not a backing; a full cell, or two
      // corners filling that half, is. A lone 薄墙角 stays permissive, as it always
      // was — it is a solid wall course, just not a whole cell wide.
      const cut = wallCutMask(back)
      if (cut !== 0) {
        const neededHalf = halfWallMask(needed)
        if ((cut & neededHalf) !== neededHalf && back.tags?.some(t => t.startsWith(`${HALF_WALL}:`))) return true
        continue
      }
      if (centerWallOf(back) !== null) return true
      const side = halfWallSide(back)
      if (side !== null && side !== needed) return true
    }
  }
  return false
}

/**
 * The same module turned to face a wall it can actually hang on — the piece's
 * orientation is an **output** of the wall, never an input the player must get
 * right first (the mirror of the 墙 tool's snap in `build/model.ts`).
 *
 * `wallMountMissing` already reduces "which way does it hang?" to `rot` alone, so
 * the orientation is not a free choice: a panel bolted flat to a wall faces that
 * wall and nothing else. Which wall, then, when the tile has two of them?
 *
 * **The camera answers** (`facing`, the piece-to-eye step `moduleAt` also takes, so
 * the look direction is its opposite): the wall the player can see is the wall they
 * mean. A piece that already carries a turn fitting a wall does not get to hide the
 * other one — the pointer cannot tell them apart (hovering a wall face puts the hit
 * anywhere along it, and the neighbour beside the piece won every time), so the view
 * decides and the orbit is the way to choose. The carried turn still settles a view
 * that cannot tell two walls apart (a corner met square on), the pointer's own hit
 * point (`near`) settles that, and the rotation order settles the last tie — so the
 * aim is a ranking, stable rather than flickering between two walls, and a caller
 * with no camera at all (a head-less tool, a test) keeps the old behaviour.
 *
 * The one mount the view may not re-aim is one the player bolted to a **named piece
 * of the document**: a board on a booth header, and a 地面出入口 whose own
 * `cfg.mountZ` names the course its block face is on. Those are the caller's to keep
 * (see `EquipmentTool.wallMountPlacement`), because the camera can see the block but
 * cannot know which one the pointer clicked.
 *
 * Returns the module unchanged when it is not wall-mounted, or when no direction
 * has backing at all — that case is a genuine refusal, and
 * `wallMountMissing` reports it rather than being papered over here.
 */
export function autofaceWallMount(cells: readonly Cell[], candidate: Module, near?: readonly [number, number], modules: readonly Module[] = [], facing?: readonly [number, number]): Module {
  if (!isWallMounted(candidate)) return candidate
  if (wallFaceOf(candidate)) return candidate
  if (candidate.type === 'sign' && (candidate.cfg.boothId || candidate.cfg.mount === 'bracket')) return candidate

  const [bx, by] = baseCells(candidate)[0] ?? [candidate.x, candidate.y]
  // The camera's own look direction, in world space: `facing` is the step from the
  // piece to the eye, so the view looks the other way (see `render/pickFacing.ts`).
  const lookX = facing ? -facing[0] : 0
  const lookY = facing ? -facing[1] : 0
  // `wallSide` is the wall step for a given rot, so inverting it is the whole
  // search: rot 0 → −y, 1 → +x, 2 → +y, 3 → −x.
  const options: Array<{ rot: number; d: number; aim: number; held: number }> = []
  for (let rot = 0; rot < 4; rot++) {
    // A direction only counts as a wall when **every** cell of the run and every
    // course the panel crosses is really backed — the refusal's own verdict, so a
    // 半墙 facing the other way is not a wall here either and the turn this picks
    // is a turn that hangs.
    if (wallMountMissing(cells, { ...candidate, rot }, modules)) continue
    const [dx, dy] = wallSide(rot)
    const d = near === undefined ? 0 : Math.abs(bx + dx - near[0]) + Math.abs(by + dy - near[1])
    // How squarely the camera looks at that wall: the wall behind the piece — the
    // one whose face the player is looking at — is the one the view points *into*.
    options.push({
      rot,
      d,
      aim: dx * lookX + dy * lookY,
      held: rot === (candidate.rot ?? 0) ? 1 : 0,
    })
  }
  if (options.length === 0) return candidate

  options.sort((a, b) => b.aim - a.aim || b.held - a.held || a.d - b.d || a.rot - b.rot)
  return { ...candidate, rot: options[0].rot }
}

/* ------------------------------------------------------ ceiling-hung decor */

/**
 * True when a **hanging** decoration (a 指示牌 on its ceiling mount, a 电视, a 时钟 or a
 * 监控) has no ceiling above it. The ceiling is the nearest common slab over its
 * footprint, wherever that slab sits: the suspension rods bolt to it. A piece with
 * nothing overhead has nowhere to hang, so the
 * builder refuses it. A **wall** 指示牌 is bolted instead of hung and asks for backing
 * (`wallMountMissing`), and wall-mounted and floor-standing modules are never refused
 * here either.
 *
 * Every cell of the piece needs a slab at the same height, asked through `baseCells`
 * so a future multi-cell hung fitting is covered rather than only its anchor.
 */
export function ceilingMountMissing(cells: readonly Cell[], candidate: Module, modules: readonly Module[] = []): boolean {
  if (candidate.type === 'hanger') return hangerRoofMissing(cells, modules, candidate)
  if (!isCeilingHung(candidate)) return false
  // A piece hung under a **top block** (`hungCeilingAim`) hangs from that block, one cell over it,
  // so the storey-slab rule below does not apply to it. A 站台 or 轨道桥 deck over
  // the cell counts as that block.
  if (topBlockOver(cells, candidate, modules)) return false
  if (modules.some((m) => hangerSupports(m, candidate))) return false
  return ceilingMountHeight(cells, candidate, modules) === null
}

/**
 * Local height from a module's floor top to the underside of its actual ceiling.
 * Read the nearest common slab over the whole footprint instead of assuming a
 * fixed five-metre room; the model uses this to extend its suspension up to that slab.
 * A 站台 or 轨道桥 bed counts as a slab: a platform digs its course, so the
 * cells alone show a hole where the deck hangs, and a bridge hangs over void.
 * The deck's underside is the ceiling there — the bed level for a platform, one
 * below it for a bridge's 1 m deck.
 */
const ceilingCells = new WeakMap<readonly Cell[], { solid: Set<string>; undersides: Map<string, number[]> }>()
type TrackMod = Extract<Module, { type: 'track' }>
type HangerMod = Extract<Module, { type: 'hanger' }>
type RoofMod = Extract<Module, { type: 'roof' }>
const ceilingModules = new WeakMap<readonly Module[], {
  hangers: HangerMod[]
  tracks: TrackMod[]
  tracksByUnderside: Map<number, TrackMod[]>
  flatRoofs: Array<{ roof: RoofMod; underside: number }>
  flatRoofsByUnderside: Map<number, RoofMod[]>
}>()

function ceilingModuleSupports(modules: readonly Module[]) {
  let supports = ceilingModules.get(modules)
  if (supports) return supports
  const hangers: HangerMod[] = []
  const tracks: TrackMod[] = []
  const tracksByUnderside = new Map<number, TrackMod[]>()
  const flatRoofs: Array<{ roof: RoofMod; underside: number }> = []
  const flatRoofsByUnderside = new Map<number, RoofMod[]>()
  for (const m of modules) {
    if (m.type === 'hanger') hangers.push(m)
    else if (m.type === 'track') {
      tracks.push(m)
      const u = m.z - BRIDGE_DECK_DEPTH
      let list = tracksByUnderside.get(u)
      if (!list) tracksByUnderside.set(u, list = [])
      list.push(m)
    } else if (m.type === 'roof' && !m.cfg.variant) {
      const u = flatRoofUnderside(m)!
      flatRoofs.push({ roof: m, underside: u })
      let list = flatRoofsByUnderside.get(u)
      if (!list) flatRoofsByUnderside.set(u, list = [])
      list.push(m)
    }
  }
  supports = { hangers, tracks, tracksByUnderside, flatRoofs, flatRoofsByUnderside }
  ceilingModules.set(modules, supports)
  return supports
}

/** Immutable document arrays share support discovery across all hanging fixtures.
 * Keep the full occupied set: a lower course can hide the underside above it. */
function ceilingCellIndex(cells: readonly Cell[]) {
  let index = ceilingCells.get(cells)
  if (index) return index
  const solid = new Set<string>()
  const undersides = new Map<string, number[]>()
  for (const c of cells) if (c.fill === 'solid') solid.add(surfaceKey(c.x, c.y, c.z))
  for (const c of cells) {
    if (c.fill !== 'solid' || solid.has(surfaceKey(c.x, c.y, c.z - 1))) continue
    const key = `${c.x},${c.y}`
    let column = undersides.get(key)
    if (!column) undersides.set(key, column = [])
    column.push(c.z)
  }
  index = { solid, undersides }
  ceilingCells.set(cells, index)
  return index
}

export function ceilingMountHeight(cells: readonly Cell[], candidate: Module, modules: readonly Module[] = []): number | null {
  if (!isCeilingHung(candidate)) return null
  const supports = ceilingModuleSupports(modules)
  if (supports.hangers.some((m) => hangerSupports(m, candidate))) return 3
  const index = ceilingCellIndex(cells)
  const ground = (x: number, y: number, z: number): boolean => z === GROUND_Z &&
    (Number.isInteger(x) && Number.isInteger(y) ? blockIndex(cells, modules).ground(x, y, z) : virtualSolidAt(cells, modules, x, y, z))
  const footprint = baseCells(candidate)
  const [firstX, firstY] = footprint[0] ?? [candidate.x, candidate.y]
  const candidates = new Set((index.undersides.get(`${firstX},${firstY}`) ?? []).filter(z => z > candidate.z + 1))
  // A rail bed or tunnel casing is horizontal cladding, never a wall course:
  // any underside with headroom counts, even at wall height.
  for (const m of supports.tracks) {
    const underside = m.z - BRIDGE_DECK_DEPTH
    if (underside < candidate.z + 2) continue
    if (!trackUndersideCovers(m, firstX, firstY)) continue
    candidates.add(underside)
  }
  for (const { roof, underside } of supports.flatRoofs) {
    if (underside <= candidate.z + 1) continue
    if (!flatRoofCovers(roof, firstX, firstY)) continue
    if (index.solid.has(surfaceKey(firstX, firstY, Math.ceil(underside) - 1))) continue
    candidates.add(underside)
  }
  // The real street underside is valid at any room height unless excavated.
  if (GROUND_Z > candidate.z + 1 && ground(firstX, firstY, GROUND_Z)) candidates.add(GROUND_Z)
  const ceilingZ = [...candidates].sort((a, b) => a - b).find((z) =>
    footprint.every(([x, y]) =>
      index.solid.has(surfaceKey(x, y, z)) ||
      ground(x, y, z) ||
      trackCeilingAt(supports.tracksByUnderside.get(z), x, y, z) ||
      (!index.solid.has(surfaceKey(x, y, Math.ceil(z) - 1)) && flatRoofCeilingAt(supports.flatRoofsByUnderside.get(z), x, y)),
    ),
  )
  return ceilingZ === undefined ? null : ceilingZ - candidate.z - 1
}

/** Strict overlap, so modules in adjacent cells (a gate line) do not collide. */
export function boxesOverlap(a: ModuleBox, b: ModuleBox, epsilon = 0): boolean {
  if (!(a.x0 < b.x1 - epsilon && a.x1 > b.x0 + epsilon &&
        a.y0 < b.y1 - epsilon && a.y1 > b.y0 + epsilon &&
        a.z0 < b.z1 - epsilon && a.z1 > b.z0 + epsilon)) return false
  if (!a.obb && !b.obb) return true
  const oa = a.obb ?? { cx: (a.x0 + a.x1) * 0.5, cy: (a.y0 + a.y1) * 0.5, hw: (a.x1 - a.x0) * 0.5, hd: (a.y1 - a.y0) * 0.5, ux: 1, uy: 0 }
  const ob = b.obb ?? { cx: (b.x0 + b.x1) * 0.5, cy: (b.y0 + b.y1) * 0.5, hw: (b.x1 - b.x0) * 0.5, hd: (b.y1 - b.y0) * 0.5, ux: 1, uy: 0 }
  const dx = ob.cx - oa.cx, dy = ob.cy - oa.cy
  const tol = Math.max(1e-4, epsilon)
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
    if (dist >= ra + rb - tol) return false
  }
  return true
}

/**
 * Which of a fence cell's four same-level sides hold something its panel meets —
 * the placement-side mirror of the renderer's neighbour read (`FenceModel`): an
 * adjacent 围栏, a 闸机 on its machine side (`gateSolidFaces`), or a stair /
 * escalator landing whose handrail the run butts into (`railLandingAt`). Glass
 * never counts: it stands on the tile edge, not in the run.
 */
function fenceNeighbourFlags(modules: readonly Module[], fence: Module, excludeId?: string, proposed?: Module): FenceNeighbours {
  const index = fenceConnectionIndex(modules)
  const variant = fenceSubVariant(fence as Extract<Module, { type: 'fence' }>)
  const joined = (x: number, y: number): boolean => index.connects(x, y, fence.z, fence.x - x, fence.y - y, excludeId, 0, variant)
    || (proposed?.type === 'fence' && !noiseBarrierVariant(proposed) && fenceSubVariant(proposed) === variant && proposed.x === x && proposed.y === y && proposed.z === fence.z)
  return { e: joined(fence.x + 1, fence.y), w: joined(fence.x - 1, fence.y), n: joined(fence.x, fence.y + 1), s: joined(fence.x, fence.y - 1) }
}

/**
 * The thin boxes a fence really draws in its cell, one per arm `fenceArms`
 * describes — the same arms the renderer builds, at the same half-thickness the
 * envelope reserves (0.45–0.55). A lone or straight run is exactly its envelope;
 * an L / T / + junction is only the halves it reaches, so a 玻璃板 on a side no
 * arm touches is parallel clearance, not a crossing.
 */
function fenceArmBoxes(fence: Module, nb: FenceNeighbours): ModuleBox[] {
  const arms = fenceArms(fence.rot, nb)
  const cx = fence.x + 0.5
  const cy = fence.y + 0.5
  const z0 = fence.z + 1
  const z1 = z0 + FLAT_HEIGHT.fence
  const t = 0.05
  const out: ModuleBox[] = []
  if (arms.x1 > arms.x0) out.push({ x0: cx + arms.x0, x1: cx + arms.x1, y0: cy - t, y1: cy + t, z0, z1 })
  if (arms.y1 > arms.y0) out.push({ x0: cx - t, x1: cx + t, y0: cy + arms.y0, y1: cy + arms.y1, z0, z1 })
  return out
}

/** True for a 围栏↔玻璃板 pair, in either order. */
function isFenceGlassPair(a: Module, b: Module): boolean {
  return (a.type === 'fence' && !noiseBarrierVariant(a) && b.type === 'glass')
    || (a.type === 'glass' && b.type === 'fence' && !noiseBarrierVariant(b))
}

/**
 * True when a fence and a glass panel in one verdict share space — asked of the
 * arms the fence draws rather than of its full-cell envelope, so a panel on the
 * edge of a turning cell co-exists with the run unless an arm really pierces it.
 * `sources` is the neighbour list the fence reads: placed modules for a placed
 * fence, placed-minus-origin for a lifted or fresh candidate.
 */
function fenceGlassBlocked(sources: readonly Module[], fence: Module, glass: Module, excludeId?: string, proposed?: Module): boolean {
  const g = moduleEnvelope(glass)
  if (!g) return false
  // Every possible arm stays inside its fence tile, even when a neighbour
  // turns it away from the nominal envelope's axis (§5.2). Reject distant
  // glass before asking for joints; a curtain hover must not resolve every
  // fence's neighbours across the whole station.
  if (!boxesOverlap(g, { x0: fence.x, x1: fence.x + 1, y0: fence.y, y1: fence.y + 1,
    z0: fence.z + 1, z1: fence.z + 1 + FLAT_HEIGHT.fence })) return false
  const nb = fenceNeighbourFlags(sources, fence, excludeId, proposed)
  return fenceArmBoxes(fence, nb).some((a) => boxesOverlap(a, g))
}

/** A floor-standing 玻璃幕墙 shares its tile with a 围栏; their frames meet at the crossing. */
function fenceCurtainShareTile(fence: Module, glass: Module): boolean {
  if (fence.type !== 'fence' || glass.type !== 'glass' || fence.z !== glass.z) return false
  if (!glassStandsOnFloor(glassModuleSpec(glass.cfg?.variant, glass.cfg?.curtainHeight))) return false
  return glassCells(glass).some(([x, y]) => fence.x === x && fence.y === y)
}

/**
 * Every cell a module **stands in**: its own base cells (a room's whole plan, a
 * rail's bed, a bench's run) plus its anchor — the single cell every other piece
 * is dropped on. A **run** is the exception, and deliberately so: only its two
 * landings are floor it stands on, and those are exactly the cells `reservedOpening`
 * already protects, so a run is named by its anchor alone. Asking `baseCells` about
 * a 楼梯 or 扶梯 would walk the whole flight and answer with the run's own corridor.
 */
function occupyingCells(m: Module): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [[m.x, m.y, m.z]]
  for (const [x, y] of baseCells(m)) if (x !== m.x || y !== m.y) out.push([x, y, m.z])
  return out
}

/**
 * The two pieces whose cells a block rule leaves to the rule that owns them.
 *
 * A rail **digs** its bed, so its cells are void rather than blocks and
 * `isTrackCell` refuses them either way — but its envelope is a car-width bed of
 * three cells, and reading that as "occupied" would make the 方块 drag refuse the
 * platform strip beside the rails, which is exactly where the floor has to be laid.
 * A **站台门** is derived from that rail and stands on the same strip, and the wall
 * ring already knows not to rise through it (`platformDoorKeys`).
 *
 * A **run** is here for the same reason one storey up: its two landings are floor
 * the crowd stands on and the ground under its slope is the filling §5.1 says the
 * block brush is *for*, while the corridor between them is `reservedOpening`'s
 * answer — asked of the carve, which is the rule that really draws the opening.
 */
const RUN_OR_RAIL: ReadonlySet<string> = new Set(['stair', 'escalator', 'lift', 'platform-edge', 'track'])

/**
 * The cells a **block** may not be built in, at `z` exactly: every cell a placed
 * module stands in, and the first storey of the column a flat piece fills above it
 * — a 闸机, a 售票机, a 座椅, a 货架, a 广告牌 on its wall, a 房间's whole plan, and a
 * hung 指示牌's own ceiling column.
 *
 * `reservedOpening` covers the ramp carve (from the walking line **up**) and the
 * floor a head-house lays, but nothing covered the rest: `placementBlocked` only
 * ever compares two *modules*, so the block brush had no way to see the equipment
 * already standing in the cell it was about to pour a block into. This is that
 * rule — a block and a piece never share a cell.
 *
 * A **run**, a rail and the screen doors beside it are left to `RUN_OR_RAIL`'s own
 * rules; everything else claims its cell and the column above it.
 */
/**
 * The envelope a block collision reads. Every non-hanger ceiling-hung family
 * takes the grid so its real underside decides which cells its body occupies.
 * Every other family keeps the cheap document-free box — `moduleEnvelope(m, modules)`
 * would make `outdoorSurfaceLift` scan the whole module list for every bench.
 */
function blockEnvelope(m: Module, modules: readonly Module[], cells?: readonly Cell[]): ModuleBox | null {
  return m.type !== 'hanger' && isCeilingHung(m) ? moduleEnvelope(m, modules, cells) : moduleEnvelope(m)
}

const blockedLevelCache = new WeakMap<readonly Module[], { cells: readonly Cell[] | undefined; levels: Map<number, Set<string>> }>()

export function moduleBlockedCells(modules: readonly Module[], z: number, cells?: readonly Cell[]): Set<string> {
  let entry = blockedLevelCache.get(modules)
  // The cell array is part of the answer for ceiling-hung pieces (their real underside),
  // so a different grid must not reuse the previous level set.
  if (!entry || entry.cells !== cells) {
    entry = { cells, levels: new Map() }
    blockedLevelCache.set(modules, entry)
  }
  const held = entry.levels.get(z)
  // Shared immutable snapshot data: callers must not mutate these sets.
  if (held) return held
  const out = new Set<string>()
  for (const m of modules) {
    if (RUN_OR_RAIL.has(m.type) && !(m.type === 'stair' && m.cfg.block)) continue
    if (m.type === 'hanger' || (m.type === 'roof' && m.cfg.variant === 'canopy')) {
      for (const box of m.type === 'hanger' ? hangerConflictBoxes(m) : canopyBodyBoxes(m)) {
        if (box.z1 <= z || box.z0 >= z + 1) continue
        for (let x = Math.floor(box.x0); x < Math.ceil(box.x1); x++) {
          for (let y = Math.floor(box.y0); y < Math.ceil(box.y1); y++) out.add(`${x},${y},${z}`)
        }
      }
      continue
    }
    const hung = isCeilingHung(m)
    const e = hung ? moduleEnvelope(m, modules, cells) : moduleEnvelope(m)
    // Ceiling-hung, wall-mounted, and roof pieces (or any piece whose body sits
    // above its anchor storey) reserve only the cells their resolved body occupies:
    // adding raw `occupyingCells(m)` at anchor `m.z` creates a phantom blocked cell
    // with no visible blocker.
    const bodyOnly = hung || m.type === 'roof' || isWallMounted(m) || (e !== null && e.z0 > m.z + 1.25)
    if (!bodyOnly) {
      for (const [x, y, mz] of occupyingCells(m)) if (mz === z) out.add(`${x},${y},${z}`)
    }
    if (e && e.z1 > z && e.z0 < z + 1) {
      for (let x = Math.floor(e.x0); x < Math.ceil(e.x1); x++) {
        for (let y = Math.floor(e.y0); y < Math.ceil(e.y1); y++) out.add(`${x},${y},${z}`)
      }
    }
  }
  entry.levels.set(z, out)
  return out
}

/**
 * `moduleBlockedCells` for a whole drag, cached per level. A wall ring asks about
 * one level at a time (`plannedAutoWalls`, `syncAutoWalls`), a floor patch and its
 * live ghost ask about one, and a block rectangle may span several — so the set is
 * built once per level asked about rather than once per cell. The returned map is
 * the caller's own scratch space; the sets in it are not to be mutated.
 */
export function blockedCellsByLevel(modules: readonly Module[], cells?: readonly Cell[]): (z: number) => Set<string> {
  const byLevel = new Map<number, Set<string>>()
  return (z: number): Set<string> => {
    let s = byLevel.get(z)
    if (s === undefined) {
      s = moduleBlockedCells(modules, z, cells)
      byLevel.set(z, s)
    }
    return s
  }
}

/** Why a cell refuses a block. */
export type BlockRefusal = 'opening' | 'equipment' | 'track'

/** A block candidate's verdict: whether it may be laid, and what refuses it. */
export interface BlockCheck {
  cell: [number, number, number]
  ok: boolean
  reason: BlockRefusal | ''
  /** The placed pieces that fired the refusal — for a preview's red boxes. */
  blockers: Module[]
}

/**
 * May a **block** be laid at `(x, y, z)`, and what refuses it? The same three rules
 * the release applies, in the order it applies them:
 *
 *   1. `opening`   — a reserved opening: the corridor a 楼梯 / 扶梯 / 电梯 carves from
 *      its underside up, except cells retaining a calculated wedge, or the floor an 出入口 head-house lays. A block there
 *      would seal a run the player can see through.
 *   2. `equipment` — a piece already stands in the cell (`moduleBlockedCells`): the
 *      column a 闸机 / 售票机 / 座椅 fills, a 房间's plan, a hung 指示牌's own column.
 *      A block and a piece never share a cell.
 *   3. `track`     — a rail's dug bed or the `floor.track` finish: covered ground,
 *      built on by neither.
 *
 * `blockers` is the equipment that fired rule 2, found by the piece's **own**
 * footprint rather than by its reservation, so a stair over the cell is in the way
 * and the ground under its slope is not.
 */
function orientedCellBox(x: number, y: number, z: number, axis: number): ModuleBox {
  const normAxis = axis ? axisDegrees(axis) : 0
  if (!normAxis) return { x0: x, y0: y, z0: z, x1: x + 1, y1: y + 1, z1: z + 1 }
  const [cx, cy] = orientedCellCenter(x, y, normAxis)
  return orientedRectBox(
    { x, y, axis: normAxis, railOffset: [cx - (x + 0.5), cy - (y + 0.5)] },
    1,
    1,
    z,
    z + 1,
    0,
    0,
  )
}

export function blockReason(
  cells: readonly Cell[],
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  level?: ((z: number) => Set<string>) | BlockIndex,
  axis = 0,
): BlockCheck {
  const normAxis = axis ? axisDegrees(axis) : 0
  const key = `${x},${y},${z}`
  const cacheKey = normAxis ? `${key}@${normAxis}` : key
  const index = level && 'opening' in level ? level : undefined
  const held = index?.checks.get(cacheKey)
  if (held) return held
  const cell: [number, number, number] = [x, y, z]
  let check: BlockCheck
  if (index ? index.opening(x, y, z, normAxis) : reservedOpening(modules, x, y, z, normAxis)) {
    check = { cell, ok: false, reason: 'opening', blockers: [] }
  } else if (normAxis) {
    const blockers = equipmentBlockingOrientedCell(modules, x, y, z, normAxis, cells)
    if (blockers.length > 0) {
      check = { cell, ok: false, reason: 'equipment', blockers }
    } else {
      const [wx, wy] = orientedCellCenter(x, y, normAxis)
      const fx = Math.floor(wx), fy = Math.floor(wy)
      const fKey = `${fx},${fy},${z}`
      if ((index ? index.track.has(fKey) : isTrackCell(cells, modules, fx, fy, z)) ||
        roundTunnels(modules).some(track => roundTunnelContains(track, fx, fy, z))) {
        check = { cell, ok: false, reason: 'track', blockers: [] }
      } else {
        check = { cell, ok: true, reason: '', blockers: [] }
      }
    }
  } else if ((level ?? blockedCellsByLevel(modules, cells))(z).has(key)) {
    check = { cell, ok: false, reason: 'equipment', blockers: equipmentBlockingCell(modules, x, y, z, cells) }
  } else if ((index ? index.track.has(key) : isTrackCell(cells, modules, x, y, z)) ||
    roundTunnels(modules).some(track => roundTunnelContains(track, x, y, z))) {
    check = { cell, ok: false, reason: 'track', blockers: [] }
  } else {
    check = { cell, ok: true, reason: '', blockers: [] }
  }
  if (index) {
    // The immutable snapshot keeps exact witnesses, including refused cells,
    // across growing/shrinking drags. Bound retained verdicts on a long-lived save.
    if (index.checks.size >= 2 * MAX_DRAG_CELLS) index.checks.delete(index.checks.keys().next().value!)
    index.checks.set(cacheKey, check)
  }
  return check
}

/* --------------------------------------------------------- cut-piece courses */

/** One solid cell record per coordinate, for the cut merge's own lookup. */
const solidRecordCache = new WeakMap<readonly Cell[], Map<string, Cell[]>>()

function solidRecordMap(cells: readonly Cell[]): Map<string, Cell[]> {
  let map = solidRecordCache.get(cells)
  if (!map) {
    map = new Map()
    for (const c of cells) {
      if (c.fill !== 'solid') continue
      const key = `${c.x},${c.y},${c.z}`
      const list = map.get(key)
      if (list) list.push(c)
      else map.set(key, [c])
    }
    solidRecordCache.set(cells, map)
  }
  return map
}

/** What laying one cut course will do to its cell: build, merge, or refuse. */
export interface CutCourseCheck {
  cell: [number, number, number]
  /**
   * `skip` is a cell already filled by something that is not a cut piece — a full
   * wall, an auto-wall ring course, a 三角 or a duplicate record. It is neither a
   * candidate nor a refusal, exactly as a solid cell is for the block tool.
   */
  verdict: 'add' | 'merge' | 'skip' | 'refuse'
  /** The block refusal, or `occupied` when a cut cell's quarters are in the way. */
  reason: BlockRefusal | 'occupied' | ''
  blockers: Module[]
}

/**
 * May this **半墙** or **薄墙角** course be laid at `(x, y, z)`?
 *
 * A cut is still an ordinary solid cell, so it answers `blockReason` first: a
 * reserved opening, a piece of equipment or a rail bed refuses it like any block.
 * An **empty** cell is an ordinary add. A solid cell that already holds one cut
 * record may instead **merge** whenever the new piece adds at least one free
 * quarter (`(mask & ~existingMask) !== 0`): that lets a corner join a half wall,
 * two perpendicular half walls meet as a 3-quarter L-corner, a half wall complete
 * a corner or L-corner, or opposite halves fill the cell. A piece whose quarters
 * are all already occupied is an `occupied` refusal; a wedge, a full block or a
 * duplicated record is `skip` — already there, with nothing to add and nothing to
 * complain about.
 *
 * The preview (`checkCutCells`) and the release (`addWalls`) both read this, so the
 * cell the ghost draws the piece into is the cell the release tags.
 */
export function cutCourseReason(
  cells: readonly Cell[],
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  shape: CellShape,
  level?: ((z: number) => Set<string>) | BlockIndex,
  axis = 0,
): CutCourseCheck {
  const cell: [number, number, number] = [x, y, z]
  const base = blockReason(cells, modules, x, y, z, level, axis)
  if (!base.ok) return { cell, verdict: 'refuse', reason: base.reason, blockers: base.blockers }
  const key = `${x},${y},${z}`
  const index = level && 'opening' in level ? level : undefined
  const solid = index ? index.solid.has(key) : cells.some(c => c.fill === 'solid' && c.x === x && c.y === y && c.z === z)
  if (!solid) return { cell, verdict: 'add', reason: '', blockers: [] }
  const records = solidRecordMap(cells).get(key) ?? []
  const existing = records.length === 1 ? records[0] : undefined
  const existingMask = existing === undefined ? 0 : wallCutMask(existing)
  const mask = shapeCutMask(shape)
  if (existing === undefined || existingMask === 0 || triangleOf(existing) !== null || mask === 0) {
    return { cell, verdict: 'skip', reason: '', blockers: [] }
  }
  if ((mask & ~existingMask) !== 0) return { cell, verdict: 'merge', reason: '', blockers: [] }
  return { cell, verdict: 'refuse', reason: 'occupied', blockers: [] }
}

/**
 * Every piece standing in cell `(x, y, z)` — the pieces a refused block check names.
 * Asked through the modules rather than through the occupancy set, because the set
 * answers with a cell key and a preview needs the object: the collision highlight
 * boxes a module group by id, and a notice names the piece.
 */
interface BlockBody { module: Module; boxes: ModuleBox[]; bounds: ModuleBox; order: number }
const BLOCK_BODY_BUCKET = 16
const blockBodyCache = new WeakMap<readonly Module[], { cells: readonly Cell[] | undefined; bodies: BlockBody[]; levels: Map<number, { buckets: Map<string, BlockBody[]>; broad: BlockBody[] }> }>()

/** Exact block blockers, prepared once per immutable module snapshot (§5/§9.5). */
function blockBodyLevel(modules: readonly Module[], z: number, cells?: readonly Cell[]) {
  let index = blockBodyCache.get(modules)
  if (index && index.cells !== cells) index = undefined
  if (!index) {
    const bodies: BlockBody[] = []
    for (const module of modules) {
      let boxes: ModuleBox[]
      if (module.type === 'hanger') boxes = hangerConflictBoxes(module)
      else if (module.type === 'roof' && module.cfg.variant === 'canopy') boxes = canopyBodyBoxes(module)
      else if (module.type === 'stair' && !module.cfg.block) boxes = rampBodyBoxes(module)
      else {
        const envelope = blockEnvelope(module, modules, cells)
        boxes = envelope ? [envelope] : []
      }
      const bounds = collisionBounds(boxes)
      if (bounds) bodies.push({ module, boxes, bounds, order: bodies.length })
    }
    index = { cells, bodies, levels: new Map() }
    blockBodyCache.set(modules, index)
  }
  let level = index.levels.get(z)
  if (!level) {
    level = { buckets: new Map(), broad: [] }
    for (const body of index.bodies) {
      const box = body.bounds
      if (box.z1 <= z || box.z0 >= z + 1) continue
      const x0 = Math.floor(box.x0 / BLOCK_BODY_BUCKET), x1 = Math.ceil(box.x1 / BLOCK_BODY_BUCKET) - 1
      const y0 = Math.floor(box.y0 / BLOCK_BODY_BUCKET), y1 = Math.ceil(box.y1 / BLOCK_BODY_BUCKET) - 1
      // Imported large envelopes cannot allocate an unbounded empty grid.
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4096) { level.broad.push(body); continue }
      for (let by = y0; by <= y1; by++) for (let bx = x0; bx <= x1; bx++) {
        const key = `${bx},${by}`
        let bucket = level.buckets.get(key)
        if (!bucket) level.buckets.set(key, bucket = [])
        bucket.push(body)
      }
    }
    index.levels.set(z, level)
  }
  return level
}

function blockBodiesAt(modules: readonly Module[], x: number, y: number, z: number, cells?: readonly Cell[]): BlockBody[] {
  const level = blockBodyLevel(modules, z, cells)
  const bucket = level.buckets.get(`${Math.floor(x / BLOCK_BODY_BUCKET)},${Math.floor(y / BLOCK_BODY_BUCKET)}`) ?? []
  if (!level.broad.length) return bucket
  // Preserve document order even for broad imported bodies.
  return [...bucket, ...level.broad].sort((a, b) => a.order - b.order)
}

function equipmentBlockingOrientedCell(
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  axis: number,
  cells?: readonly Cell[],
): Module[] {
  const box = orientedCellBox(x, y, z, axis)
  const level = blockBodyLevel(modules, z, cells)
  const bx0 = Math.floor(box.x0 / BLOCK_BODY_BUCKET), bx1 = Math.ceil(box.x1 / BLOCK_BODY_BUCKET) - 1
  const by0 = Math.floor(box.y0 / BLOCK_BODY_BUCKET), by1 = Math.ceil(box.y1 / BLOCK_BODY_BUCKET) - 1
  const seen = new Set<number>()
  const hits: BlockBody[] = []
  const test = (body: BlockBody) => {
    if (seen.has(body.order)) return
    seen.add(body.order)
    const m = body.module
    if (RUN_OR_RAIL.has(m.type) && !(m.type === 'stair' && m.cfg.block)) return
    if (boxesOverlap(body.bounds, box) && body.boxes.some(part => boxesOverlap(part, box))) hits.push(body)
  }
  for (let by = by0; by <= by1; by++) {
    for (let bx = bx0; bx <= bx1; bx++) {
      const bucket = level.buckets.get(`${bx},${by}`)
      if (bucket) for (const body of bucket) test(body)
    }
  }
  for (const body of level.broad) test(body)
  if (hits.length > 1) hits.sort((a, b) => a.order - b.order)
  return hits.map(h => h.module)
}

export function equipmentBlockingCell(modules: readonly Module[], x: number, y: number, z: number, cells?: readonly Cell[]): Module[] {
  if (!moduleBlockedCells(modules, z, cells).has(`${x},${y},${z}`)) return []
  const box: ModuleBox = { x0: x, y0: y, z0: z, x1: x + 1, y1: y + 1, z1: z + 1 }
  const out: Module[] = []
  for (const body of blockBodiesAt(modules, x, y, z, cells)) {
    if (boxesOverlap(body.bounds, box) && body.boxes.some(part => boxesOverlap(part, box))) out.push(body.module)
  }
  return out
}

const staffBodyCache = new WeakMap<readonly Module[], { bodies: BlockBody[]; levels: Map<number, { buckets: Map<number, BlockBody[]>; broad: BlockBody[] }> }>()

function staffBodiesAt(modules: readonly Module[], x: number, y: number, z: number): BlockBody[] {
  let index = staffBodyCache.get(modules)
  if (!index) {
    const bodies: BlockBody[] = []
    for (const module of modules) {
      if (module.type === 'sidewalk' || module.type === 'lawn' || module.type === 'shop' || module.type === 'retail' ||
        isFloorSticker(module) || isCeilingHung(module)) continue
      let boxes: ModuleBox[]
      if (module.type === 'hanger') boxes = hangerConflictBoxes(module)
      else if (module.type === 'roof' && module.cfg.variant === 'canopy') boxes = canopyBodyBoxes(module)
      else if (module.type === 'stair' && !module.cfg.block) boxes = rampBodyBoxes(module)
      else {
        const envelope = blockEnvelope(module, modules)
        boxes = envelope ? [envelope] : []
      }
      const bounds = collisionBounds(boxes)
      if (bounds) bodies.push({ module, boxes, bounds, order: bodies.length })
    }
    index = { bodies, levels: new Map() }
    staffBodyCache.set(modules, index)
  }
  let level = index.levels.get(z)
  if (!level) {
    level = { buckets: new Map(), broad: [] }
    for (const body of index.bodies) {
      const box = body.bounds
      if (box.z1 <= z || box.z0 >= z + 1) continue
      const x0 = Math.floor(box.x0 / BLOCK_BODY_BUCKET), x1 = Math.ceil(box.x1 / BLOCK_BODY_BUCKET) - 1
      const y0 = Math.floor(box.y0 / BLOCK_BODY_BUCKET), y1 = Math.ceil(box.y1 / BLOCK_BODY_BUCKET) - 1
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4096) { level.broad.push(body); continue }
      for (let by = y0; by <= y1; by++) for (let bx = x0; bx <= x1; bx++) {
        const key = packKey(bx, by, 0)
        let bucket = level.buckets.get(key)
        if (!bucket) level.buckets.set(key, bucket = [])
        bucket.push(body)
      }
    }
    index.levels.set(z, level)
  }
  const bucket = level.buckets.get(packKey(Math.floor(x / BLOCK_BODY_BUCKET), Math.floor(y / BLOCK_BODY_BUCKET), 0)) ?? []
  if (!level.broad.length) return bucket
  return [...bucket, ...level.broad]
}

/** Test a person's occupied volume against nearby equipment bodies. Rooms own their perimeter in the walk graph. */
export function equipmentIntersectsStaff(modules: readonly Module[], box: ModuleBox, own?: string, allowAutoChair = false): boolean {
  const z0 = Math.floor(box.z0), z1 = box.z1
  const y0 = Math.floor(box.y0), y1 = box.y1
  const x0 = Math.floor(box.x0), x1 = box.x1
  for (let z = z0; z < z1; z++) {
    const bx0 = Math.floor(x0 / BLOCK_BODY_BUCKET), bx1 = Math.floor((Math.ceil(x1) - 1) / BLOCK_BODY_BUCKET)
    const by0 = Math.floor(y0 / BLOCK_BODY_BUCKET), by1 = Math.floor((Math.ceil(y1) - 1) / BLOCK_BODY_BUCKET)
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) {
      const list = staffBodiesAt(modules, bx * BLOCK_BODY_BUCKET, by * BLOCK_BODY_BUCKET, z)
      for (let i = 0; i < list.length; i++) {
        const body = list[i]
        const module = body.module
        if (module.id === own) continue
        if (allowAutoChair && module.type === 'bench' && module.cfg.auto) continue
        if (!boxesOverlap(body.bounds, box)) continue
        for (let j = 0; j < body.boxes.length; j++) {
          if (boxesOverlap(body.boxes[j], box)) return true
        }
      }
    }
  }
  return false
}

/**
 * True when a candidate module would share space with one already placed — the
 * rule the builder enforces before it commits a placement. A module never
 * conflicts with itself (matched by id), so re-checking is safe.
 *
 * An exit is a special case: stairs and escalators may pass through it, so an
 * exit ↔ stair/escalator overlap never blocks placement. Everything else must
 * keep out of each other's boxes — which is enough for a bank of runs, because a
 * run is built to fit inside one tile: two runs in adjacent cells reserve
 * adjacent (touching, not overlapping) boxes, so escalators and stairs stand
 * flush without a special case, and a wall, fence or gate may be built right up
 * against a run the same way (a fence drawn up to a landing still butts onto its
 * handrail in the renderer, which reads the neighbours rather than this rule). A
 * 1.6 m stair is the exception that proves it: its body crosses into the next
 * cell, so it still collides with whatever is there.
 *
 * A **run** (a stair or an escalator) is measured against flat equipment by the
 * body it draws (`collisionBoxes` → `rampBodyBoxes`), not by its reservation: the
 * body is the slope the run sweeps, tile by tile, so a stair's landing tiles — the
 * treads stop at their edge — and any slab a flight climbs *underneath* are floor a
 * 围栏, a gate or a bench may stand on. Stairs and escalators use that same slope
 * even against another run, so an escalator does not reserve the vertical column
 * above its lower section. Their actual body volumes still collide where they overlap.
 *
 * A shelf or desk is the other exception: room furniture, so it may stand
 * inside a walled room or booth (either side of the pair may be the
 * candidate).
 *
 * The one cell-sharing exemption that is **not** a pair of different kinds is the
 * back-to-back 电视 (`sim/tvs.ts`): two screens facing opposite ways on one tile
 * are one object — a single housing with a lit face each side — so they share the
 * cell deliberately. Only that arrangement is exempt; two 电视 a quarter-turn
 * apart would cross inside the block, and two facing the same way would duplicate a
 * panel, so both still collide.
 *
 * A **ceiling-hung** piece — a hanging 指示牌, a 电视, a 时钟, a 监控 — is the other one,
 * and for a different reason: it hangs from the slab overhead, so the air under it
 * belongs to the room, not to the fitting. A chair on the floor, a poster on the back
 * wall and a clock on the ceiling are three pieces in three different places, and they
 * share a tile in a real station. A hung piece therefore ignores every flat piece
 * (floor-standing, wall-mounted, a room, a rail) and every such piece ignores it;
 * it still collides with another hung piece, because those really do want the same
 * air, and with a **run** — a 楼梯 / 扶梯 / 电梯 shaft passes through the storey the
 * piece hangs in and its headroom is not negotiable. A **wall** 指示牌 is not hung and
 * takes no part in this: it is a panel on a wall, and the boxes say so.
 *
 * A **wall-mounted** 广告牌 is the same idea one step lower: `flatEnvelope` gives it
 * the band of wall it really covers rather than the cell it hangs over, so a 座椅 on
 * the floor under it, or a 时钟 over it, is not in its way — while a 售票机 tall enough
 * to reach the panel still is. The **wall** 指示牌 is measured exactly the same way.
 * Nothing is exempted by hand: the boxes decide.
 */
export function placementBlocked(modules: readonly Module[], candidate: Module, cells?: readonly Cell[]): boolean {
  return placementColliders(modules, candidate, cells).length > 0
}

/**
 * Every placed module the candidate would share space with — the offending
 * pieces a blocked preview collides with. Same rule as `placementBlocked`,
 * but returns the modules instead of a boolean so the builder can highlight
 * them alongside the red ghost (§9.5).
 */
interface PlacedCollision { module: Module; boxes: ModuleBox[]; bounds: ModuleBox | null; order: number }

function collisionBounds(boxes: ModuleBox[]): ModuleBox | null {
  if (!boxes.length) return null
  if (boxes.length === 1) return boxes[0]
  const bounds: ModuleBox = {
    x0: boxes[0].x0, y0: boxes[0].y0, z0: boxes[0].z0,
    x1: boxes[0].x1, y1: boxes[0].y1, z1: boxes[0].z1,
  }
  for (let i = 1; i < boxes.length; i++) {
    const box = boxes[i]
    bounds.x0 = Math.min(bounds.x0, box.x0); bounds.x1 = Math.max(bounds.x1, box.x1)
    bounds.y0 = Math.min(bounds.y0, box.y0); bounds.y1 = Math.max(bounds.y1, box.y1)
    bounds.z0 = Math.min(bounds.z0, box.z0); bounds.z1 = Math.max(bounds.z1, box.z1)
  }
  return bounds
}

/** Fence joints can leave the nominal rotated strip, but never their tile. */
function collisionSearchBounds(module: Module, bounds: ModuleBox): ModuleBox {
  if (module.type !== 'fence') return bounds
  return { x0: Math.min(bounds.x0, module.x), x1: Math.max(bounds.x1, module.x + 1),
    y0: Math.min(bounds.y0, module.y), y1: Math.max(bounds.y1, module.y + 1),
    z0: Math.min(bounds.z0, module.z + 1), z1: Math.max(bounds.z1, module.z + 1 + FLAT_HEIGHT.fence) }
}

interface CollisionIndex {
  cells: readonly Cell[] | undefined
  entries: PlacedCollision[]
  buckets: Map<string, PlacedCollision[]>
  broad: PlacedCollision[]
  order: Map<Module, number>
}
const collisionSpatialCache = new WeakMap<readonly Module[], CollisionIndex>()
const pavingCollisionCache = new WeakMap<readonly Module[], CollisionIndex>()

/** All equipment previews and release checks share this immutable broad phase.
 * Huge imported pieces use a bounded overflow list instead of huge bucket grids. */
function collisionCandidates(modules: readonly Module[], bounds: ModuleBox, includePaving = false, cells?: readonly Cell[]): PlacedCollision[] {
  const cache = includePaving ? pavingCollisionCache : collisionSpatialCache
  let index = cache.get(modules)
  if (index && index.cells !== cells) index = undefined
  if (!index) {
    index = { cells, entries: [], buckets: new Map(), broad: [], order: new Map() }
    for (let order = 0; order < modules.length; order++) {
      const module = modules[order]
      // Ordinary equipment already ignores paving in the narrow phase.
      // Roads and paving tools still get the complete collision index.
      if (!includePaving && isOutdoorSurface(module)) continue
      const envelope = moduleEnvelope(module, modules, cells)
      const boxes = envelope ? collisionBoxes(module, envelope) : []
      const entry = { module, boxes, bounds: collisionBounds(boxes), order }
      index.entries.push(entry)
      index.order.set(module, order)
      if (!entry.bounds) continue
      const box = collisionSearchBounds(entry.module, entry.bounds)
      const x0 = Math.floor(box.x0 / BLOCK_BODY_BUCKET), x1 = Math.ceil(box.x1 / BLOCK_BODY_BUCKET) - 1
      const y0 = Math.floor(box.y0 / BLOCK_BODY_BUCKET), y1 = Math.ceil(box.y1 / BLOCK_BODY_BUCKET) - 1
      const count = (x1 - x0 + 1) * (y1 - y0 + 1)
      if (!Number.isFinite(count) || count > BLOCK_BODY_BUCKET ** 2) { index.broad.push(entry); continue }
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = `${x},${y}`, bucket = index.buckets.get(key) ?? []
        bucket.push(entry); index.buckets.set(key, bucket)
      }
    }
    cache.set(modules, index)
  }
  const { entries } = index
  const x0 = Math.floor(bounds.x0 / BLOCK_BODY_BUCKET), x1 = Math.ceil(bounds.x1 / BLOCK_BODY_BUCKET) - 1
  const y0 = Math.floor(bounds.y0 / BLOCK_BODY_BUCKET), y1 = Math.ceil(bounds.y1 / BLOCK_BODY_BUCKET) - 1
  const count = (x1 - x0 + 1) * (y1 - y0 + 1)
  if (!Number.isFinite(count) || count > Math.max(entries.length, 1)) return entries
  const local = new Set(index.broad)
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    for (const entry of index.buckets.get(`${x},${y}`) ?? []) local.add(entry)
  }
  return [...local].sort((a, b) => a.order - b.order)
}

/** Two wiring fixtures of the same kind (`cable-rack` or `floor-conduit`) may meet at a 90° corner. */
function isPerpendicularTunnelWiringPair(a: Module, b: Module): boolean {
  if (a.type !== 'tunnel-fixture' || b.type !== 'tunnel-fixture') return false
  const v = a.cfg.variant
  if ((v !== 'cable-rack' && v !== 'floor-conduit') || b.cfg.variant !== v) return false
  const turnA = wallFaceOf(a)?.turn ?? normRot(a.rot)
  const turnB = wallFaceOf(b)?.turn ?? normRot(b.rot)
  return Math.abs(Math.cos((turnA - turnB) * Math.PI / 2)) < 1e-3
}

export function placementColliders(modules: readonly Module[], candidate: Module, cells?: readonly Cell[]): Module[] {
  const out: Module[] = []
  const c = moduleEnvelope(candidate, modules, cells)
  if (!c) return out
  const candidateBoxes = collisionBoxes(candidate, c)
  const bounds = collisionBounds(candidateBoxes)
  if (!bounds) return out
  if (candidate.type === 'lift' && candidate.cfg.exitId) {
    const exit = modules.find(m => m.id === candidate.cfg.exitId)
    if (exit?.type === 'exit' && exitLiftBay(exit, candidate)) {
      const other = attachedExitLift(exit, modules, candidate.id)
      if (other) out.push(other)
    }
  }
  const blocksParkingLot = (x: Module): boolean =>
    x.type === 'parking-lot' || x.type === 'road' || isOutdoorSurface(x) || x.type === 'track'
    || (x.type === 'exit' && isExitHeadHouse(x)) || x.type === 'stair' || x.type === 'escalator'
    || x.type === 'walkway' || x.type === 'lift' || x.type === 'platform-edge'
  const includePaving = isOutdoorSurface(candidate) || candidate.type === 'road' || candidate.type === 'parking-lot'
  for (const { module: m, boxes, bounds: placedBounds } of collisionCandidates(modules, collisionSearchBounds(candidate, bounds), includePaving, cells)) {
    if ((isOutdoorSurface(m) && !isOutdoorSurface(candidate) && candidate.type !== 'road' && candidate.type !== 'parking-lot')
      || (isOutdoorSurface(candidate) && !isOutdoorSurface(m) && m.type !== 'road' && m.type !== 'parking-lot')) continue
    if ((m.type === 'parking-lot' && !blocksParkingLot(candidate))
      || (candidate.type === 'parking-lot' && !blocksParkingLot(m))) continue
    if ((m.type === 'parking-lot' && candidate.type === 'road' && roadConnectsToParkingLot(candidate, m))
      || (candidate.type === 'parking-lot' && m.type === 'road' && roadConnectsToParkingLot(m, candidate))) continue
    if ((m.type === 'road' && candidate.type === 'parked-vehicle' && vehicleOnRoadsideParking(m, candidate))
      || (candidate.type === 'road' && m.type === 'parked-vehicle' && vehicleOnRoadsideParking(candidate, m))) continue
    if ((candidate.type === 'street-lamp' && m.type === 'fence')
      || (candidate.type === 'fence' && m.type === 'street-lamp')) continue
    // Portable dividers can stand on the painted court, while its net/posts remain solid.
    if (m.type === 'court' && candidate.type === 'court' &&
      (m.cfg.variant === 'divider') !== (candidate.cfg.variant === 'divider')) {
      const field = m.cfg.variant === 'divider' ? candidate : m
      const divider = m.cfg.variant === 'divider' ? m : candidate
      const fieldBox = moduleEnvelope(field, modules, cells)!
      const cx = (fieldBox.x0 + fieldBox.x1) / 2, cy = (fieldBox.y0 + fieldBox.y1) / 2
      const acrossX = (field.rot ?? 0) % 2 === 1
      const net = { ...fieldBox, x0: acrossX ? fieldBox.x0 : cx - 0.2,
        x1: acrossX ? fieldBox.x1 : cx + 0.2, y0: acrossX ? cy - 0.2 : fieldBox.y0,
        y1: acrossX ? cy + 0.2 : fieldBox.y1 }
      if (!boxesOverlap(net, moduleEnvelope(divider, modules, cells)!)) continue
    }
    if (m.type === 'road' && candidate.type === 'road') continue
    if (m === candidate || (candidate.id && m.id === candidate.id) || m === out[0]) continue
    if (!isFenceGlassPair(m, candidate) && (!placedBounds || !boxesOverlap(bounds, placedBounds))) continue
    if (pillarSupportsBracket(m, candidate) || pillarSupportsBracket(candidate, m)) continue
    if (pillarSupportsWallFixture(m, candidate) || pillarSupportsWallFixture(candidate, m)) continue
    if (pillarSupportsCalligraphy(m, candidate) || pillarSupportsCalligraphy(candidate, m)) continue
    if (m.type === 'calligraphy' && candidate.type === 'calligraphy' && m.cfg.pillarId && m.cfg.pillarId === candidate.cfg.pillarId && m.rot !== candidate.rot) continue
    if (boothSupportsSign(m, candidate) || boothSupportsSign(candidate, m)) continue
    if (hangerSupports(m, candidate) || hangerSupports(candidate, m)) continue
    // The thin support is intentionally allowed to pass through a trussed roof.
    // Its narrow shaft can share the roof volume without changing either piece.
    if ((m.type === 'pillar' && m.cfg.size === 'slim' && candidate.type === 'roof' && candidate.cfg.variant)
      || (candidate.type === 'pillar' && candidate.cfg.size === 'slim' && m.type === 'roof' && m.cfg.variant)) continue
    if (pillarSupportsBridge(m, candidate) || pillarSupportsBridge(candidate, m)) continue
    if (isExitRampPair(m, candidate)) continue
    // The legacy head-house envelope is centred on the anchor. The bay
    // predicate checks that the actual shaft meets the true plan edge.
    if ((m.type === 'exit' && candidate.type === 'lift' && exitLiftBay(m, candidate)) ||
      (candidate.type === 'exit' && m.type === 'lift' && exitLiftBay(candidate, m))) continue
    if (isFurnitureRoomPair(m, candidate)) continue
    // Floor vinyl can run along a screen-door strip; the glass stands above it (§9.5).
    if ((isFloorSticker(m) && candidate.type === 'platform-edge') || (isFloorSticker(candidate) && m.type === 'platform-edge')) continue
    // The gate leaf clears the pavement (§5.2): tactile tiles and floor vinyl
    // fit underneath in either placement order, while other equipment still collides.
    if ((isFloorSticker(m) && candidate.type === 'fence' && candidate.cfg.variant === 'gate')
      || (isFloorSticker(candidate) && m.type === 'fence' && m.cfg.variant === 'gate')) continue
    // Covers can meet or overlap at screen-door corners, even when their
    // separately fitted spans cross. Neither cover obstructs the other.
    if (m.type === 'psd-end' && m.cfg.variant === 'cover' &&
      candidate.type === 'psd-end' && candidate.cfg.variant === 'cover') continue
    if (isPsdCornerPair(m, candidate) || isPsdEndJoin(m, candidate) || isPsdEndCoverSupport(m, candidate)) continue
    if (isPerpendicularTunnelWiringPair(m, candidate)) continue
    if (isTvPair(m, candidate)) continue
    if (isHangingShare(m, candidate)) continue
    // A hung fitting hangs *from* a 站台 or 轨道桥 deck: the deck over its cell
    // is its ceiling, not something in its way. The nominal flush band of a
    // light/vent still overlaps the deck volume, so the pair is let through
    // here — standing on the bed itself stays refused via `placementOnTrack`.
    if ((isCeilingHung(m) && isCeilingTrack(candidate)) || (isCeilingHung(candidate) && isCeilingTrack(m))) continue
    if (curtainDoorShare(m, candidate)) continue
    if (edgeDecorCurtainShare(m, candidate)) continue
    if (m.type === 'glass' && candidate.type === 'glass' && curtainShareCrossTile(m, candidate)) continue
    // Auto-connected parts (tactile, fence, gate, noise barrier) meeting across a
    // construction-axis transition are allowed to overlap slightly at the seam as long
    // as their centres are distinct, so they connect cleanly as one continuous run.
    if (m.z === candidate.z && moduleAxisDegrees(m) !== moduleAxisDegrees(candidate)) {
      if (m.type === 'tactile' && candidate.type === 'tactile') {
        const [ax, ay] = tactileWorldCentre(m), [bx, by] = tactileWorldCentre(candidate)
        if (Math.hypot(ax - bx, ay - by) >= 0.25) continue
      } else if (m.type === 'fence' && candidate.type === 'fence' &&
        Boolean(noiseBarrierVariant(m)) === Boolean(noiseBarrierVariant(candidate)) &&
        (Boolean(noiseBarrierVariant(m)) || fenceSubVariant(m) === fenceSubVariant(candidate))) {
        const [ax, ay] = fenceWorldCentre(m), [bx, by] = fenceWorldCentre(candidate)
        if (Math.hypot(ax - bx, ay - by) >= 0.45) continue
      } else if ((m.type === 'fence' && !noiseBarrierVariant(m) && candidate.type === 'gate')
        || (candidate.type === 'fence' && !noiseBarrierVariant(candidate) && m.type === 'gate')) {
        const [ax, ay] = fenceWorldCentre(m), [bx, by] = fenceWorldCentre(candidate)
        if (Math.hypot(ax - bx, ay - by) >= 0.55) continue
      }
    }
    // A station-side 广告牌 can sit on the wall behind the platform screen doors.
    // Their coarse envelopes overlap in height, but the poster is mounted at the
    // back wall while the doors occupy the track edge; they are separated across
    // the platform and must coexist.
    if ((m.type === 'billboard' && candidate.type === 'platform-edge')
      || (candidate.type === 'billboard' && m.type === 'platform-edge')) continue
    // A 围栏 meets a 玻璃板 arm to edge-strip, not envelope to strip: a panel on
    // the edge of a turning cell shares the tile unless an arm pierces it.
    if (isFenceGlassPair(m, candidate)) {
      const fence = m.type === 'fence' ? m : candidate
      const glass = m.type === 'fence' ? candidate : m
      // On a shared curtain tile the crossing is the intended frame connection.
      if (fenceCurtainShareTile(fence, glass)) continue
      if (fenceGlassBlocked(modules, fence, glass, fence === candidate ? fence.id : undefined)) out.push(m)
      continue
    }
    let hit = false
    for (const a of candidateBoxes) {
      if (hit) break
      for (const b of boxes) {
        // Ramp heights are calculated from slopes and can differ by a few ulps
        // from a fixture's dimension at exact contact. Contact is not overlap.
        const rampPair = isRampRun(m) || isRampRun(candidate)
        const coverWallPair = (isPsdEndCover(m) && isWallMounted(candidate)) || (isPsdEndCover(candidate) && isWallMounted(m))
        const epsilon = coverWallPair ? 1e-7 : rampPair ? 1e-9 : 0
        if (boxesOverlap(a, b, epsilon)) {
          hit = true
          break
        }
      }
    }
    if (hit) out.push(m)
  }
  // A fresh fence can turn a placed one toward placed glass: the run it joins
  // grows a new arm, and that arm may pierce a panel the old run cleared. Read
  // the neighbours as they will be after the commit (the lifted origin excluded,
  // the candidate included) so both build orders answer alike.
  if (candidate.type === 'fence' && !noiseBarrierVariant(candidate)) {
    const connections = fenceConnectionIndex(modules), neighbours = new Set<Module>()
    const candidateVariant = fenceSubVariant(candidate)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const fence of connections.fencesAt(candidate.x + dx, candidate.y + dy, candidate.z)) {
        if (!noiseBarrierVariant(fence) && fenceSubVariant(fence) === candidateVariant) neighbours.add(fence)
      }
    }
    const order = collisionSpatialCache.get(modules)!.order
    for (const fence of [...neighbours].sort((a, b) => order.get(a)! - order.get(b)!)) {
      if (fence.id === candidate.id || out.includes(fence)) continue
      const box = moduleEnvelope(fence, modules)
      if (!box) continue
      const glasses = collisionCandidates(modules, collisionSearchBounds(fence, box))
        .filter(entry => entry.module.type === 'glass' && entry.module.id !== candidate.id)
      if (glasses.some(({ module }) => fenceGlassBlocked(modules, fence, module, candidate.id, candidate))) out.push(fence)
    }
  }
  return out
}

/**
 * A **ceiling-hung** piece and any flat one share a tile: the hung piece is up
 * under the slab and the flat piece is on the floor or against the wall, so one
 * column of air holds both and neither is in the other's way. Either side of the
 * pair may be the candidate, so the test asks about both.
 *
 * The exemption stops at a **run**: a stair's treads, an escalator's step band or
 * a lift's shaft passes through that same storey, and a 指示牌 hung into its
 * headroom is a sign nobody can walk under. Hanging the two 电视 back to back is
 * still its own arrangement (`isTvPair`), and two hung pieces still want the same
 * air, so neither pair is let through here.
 */
function isHangingShare(a: Module, b: Module): boolean {
  if (a.type === 'hanger' || b.type === 'hanger') return false
  const hung = isCeilingHung(a) ? a : isCeilingHung(b) ? b : null
  if (hung === null) return false
  if (a.type === 'light' || b.type === 'light' || a.type === 'vent' || b.type === 'vent') return false
  const other = hung === a ? b : a
  return !isCeilingHung(other) && !isRunPiece(other)
}

/**
 * The volume one side of a pair is tested with. Normally the module's own
 * envelope; but a run facing a **flat** piece is reduced to the body it draws
 * (`rampBodyBoxes`), because a run only fills the slope it sweeps: a stair's
 * landing tiles hold no tread at all — the flight stops at their edge — and a slab
 * a flight climbs *underneath* keeps its headroom. A fence that guards the head of
 * a well, or stands on the floor over the low half of the flight, is exactly that.
 *
 * The pairing stays symmetric: whichever piece was placed first, the question is
 * the same one. A stair or escalator uses its slope even against another run, so
 * the space beneath an elevated section stays free. A run the box list cannot
 * measure falls back to its envelope, so a degenerate piece is never read as clear
 * space.
 */
function collisionBoxes(m: Module, envelope: ModuleBox): ModuleBox[] {
  if ((!Number.isInteger(m.rot ?? 0) || (m.type==='track' && m.diversion)) && (m.type === 'track' || m.type === 'platform-edge')) {
    const cells = m.type === 'track' ? trackCells(m) : edgeCells(m)
    return cells.map(([x,y]) => ({x0:x,y0:y,x1:x+1,y1:y+1,z0:envelope.z0,z1:envelope.z1}))
  }
  if (m.type === 'roof' && m.cfg.variant === 'canopy') return canopyBodyBoxes(m)
  if (m.type === 'hanger') {
    const boxes = hangerConflictBoxes(m)
    const lift = envelope.z0 - Math.min(...boxes.map(b => b.z0))
    return lift ? boxes.map(b => ({ ...b, z0: b.z0 + lift, z1: b.z1 + lift })) : boxes
  }
  if (!isRampRun(m)) return [envelope]
  // Stairs and escalators occupy their per-tile body slope, even against another
  // run. This leaves the space below an elevated section free while preserving
  // collisions where the actual bodies or landings overlap.
  const body = rampBodyBoxes(m)
  return body.length > 0 ? body : [envelope]
}

/** A run whose body is the slope it sweeps: a stair, an escalator or a level 自动步道. */
function isRampRun(m: Module): boolean {
  return (m.type === 'stair' && !m.cfg.block) || m.type === 'escalator' || m.type === 'walkway'
}

/** A piece whose own space is a run: a stair, an escalator, a 自动步道 or a lift shaft. */
function isRunPiece(m: Module): boolean {
  return m.type === 'stair' || m.type === 'escalator' || m.type === 'walkway' || m.type === 'lift'
}

/**
 * An exit head-house may be crossed by a stair or escalator run: that pair is
 * allowed to share space. Anything else — exit vs exit, ramp vs ramp, ramp vs
 * flat equipment — still collides.
 */
function isExitRampPair(a: Module, b: Module): boolean {
  const isExit = (m: Module): boolean => m.type === 'exit'
  const isRamp = (m: Module): boolean => (m.type === 'stair' && !m.cfg.block) || m.type === 'escalator'
  return (isExit(a) && isRamp(b)) || (isExit(b) && isRamp(a))
}

/**
 * A shelf, desk, cubicle, sink, bench, bin or 灭火器箱 standing inside a walled
 * room or booth: that pair never collides, so room furniture can be arranged
 * (and re-arranged) after the room is drawn. The bin and the extinguisher are
 * room furniture in the ordinary sense — a shop or an office holds both — and
 * without this a room's envelope would refuse them its whole floor.
 */
function isFurnitureRoomPair(a: Module, b: Module): boolean {
  const isFurniture = (m: Module): boolean =>
    m.type === 'shelf' ||
    m.type === 'desk' ||
    m.type === 'checkout' ||
    m.type === 'cubicle' ||
    m.type === 'sink' ||
    m.type === 'bench' ||
    m.type === 'bin' ||
    m.type === 'extinguisher' || m.type === 'ac-unit' || m.type === 'electrical-cabinet' ||
    m.type === 'xray-scanner' || m.type === 'metal-detector' || isFloorSticker(m)
  const isRoom = (m: Module): boolean => m.type === 'shop' || m.type === 'booth' || m.type === 'retail'
  return (isFurniture(a) && isRoom(b)) || (isRoom(a) && isFurniture(b))
}

/**
 * Two 电视 set back to back on one tile, facing opposite ways: one housing with a
 * lit face each side, so the pair never collides however their envelopes overlap.
 * Everything else about a 电视 is unchanged — it still hangs from the ceiling over
 * its own cell (`ceilingMountMissing`) and still blocks a gate, a 指示牌 or a third
 * 电视 that is not its opposite number.
 */
function isTvPair(a: Module, b: Module): boolean {
  return a.type === 'tv' && b.type === 'tv' && tvBackToBack(a, b)
}

/** Find a module in the air cell or attached to this exact floor anchor. Same-floor elevated models remain addressable without extending the query to a nominal storey boundary. */
export function moduleAt(
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  facing?: readonly [number, number],
  _levelBase = 0,
  _storeyHeight = STOREY_HEIGHT,
  eligible?: (module: Module) => boolean,
): Module | undefined {
  // Exact air-cell overlap; same-anchor models may extend above this cell.
  const cell: ModuleBox = { x0: x, y0: y, z0: z + 1, x1: x + 1, y1: y + 1, z1: z + 2 }
  const hits = (skipRooms: boolean): Module | undefined => {
    for (const m of modules) {
      if (eligible && !eligible(m)) continue
      if (skipRooms && (m.type === 'shop' || m.type === 'booth' || m.type === 'retail')) continue
      if (skipRooms && m.type === 'hanger') continue
      const e = moduleEnvelope(m)
      if (e && boxesOverlap(e, m.z === z ? { ...cell, z1: Math.max(cell.z1, e.z1) } : cell)) return m
    }
    return undefined
  }
  const found = hits(true) ?? hits(false)
  if (!found || found.type !== 'tv' || !facing) return found
  // The other screen on the same cell, when they are a pair: whoever looks back
  // along the caller's line of sight owns the face under the pointer.
  const mate = modules.find(
    (m): m is Extract<Module, { type: 'tv' }> =>
      m.type === 'tv' && m.id !== found.id && m.x === found.x && m.y === found.y && m.z === found.z && tvBackToBack(found, m),
  )
  if (!mate) return found
  const mine = tvFacing(found.rot)
  const theirs = tvFacing(mate.rot)
  const towards = (f: readonly [number, number]): number => f[0] * facing[0] + f[1] * facing[1]
  return towards(theirs) > towards(mine) ? mate : found
}

/** Resolve the pillar at this horizontal anchor only when its physical shaft overlaps the pointed air cell. */
export function pillarAt(
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  _levelBase = 0,
  _storeyHeight = STOREY_HEIGHT,
): Extract<Module, { type: 'pillar' }> | undefined {
  const cell: ModuleBox = { x0: x, y0: y, z0: z + 1, x1: x + 1, y1: y + 1, z1: z + 2 }
  return modules.find(
    (m): m is Extract<Module, { type: 'pillar' }> => {
      if (m.type !== 'pillar' || m.x !== x || m.y !== y) return false
      const e = moduleEnvelope(m)
      return !!e && boxesOverlap(e, cell)
    },
  )
}

/** Resolve a lift footprint when its shaft span covers the pointed floor/air level. */
export function liftAt(
  modules: readonly Module[],
  x: number,
  y: number,
  z: number,
  _levelBase = 0,
  _storeyHeight = STOREY_HEIGHT,
): Extract<Module, { type: 'lift' }> | undefined {
  return modules.find(
    (m): m is Extract<Module, { type: 'lift' }> => {
      if (m.type !== 'lift') return false
      // The anchor cell owns the whole assembly: the pointer may be on any of
      // its 2 × 2 or 3 × 3 columns and on any storey the shaft reaches (including
      // the top cap level `hi` so hovering the cap extends the shaft upward).
      const size = liftSizeOf(m)
      if (x < m.x || x >= m.x + size || y < m.y || y >= m.y + size) return false
      const lo = Math.min(m.from.z, m.to.z)
      const hi = Math.max(m.from.z, m.to.z)
      return z >= lo && z <= hi
    },
  )
}

/* -------------------------------------------------------- moving a piece */

/**
 * The equipment and decoration pieces the 移动 tool may lift, plus the 出入口
 * head-house and the two **runs** — a 楼梯 and a 扶梯.
 *
 * An exit has a live footprint derived from its position, so moving one carries its
 * floor pad with it without leaving carved cells behind. A run is the piece whose own
 * **cells** are the document's: a turning stair lays its half-landing floor when it is
 * placed and takes it back out when it goes (`addEquipment` / `removeModule`), and both
 * kinds carve the opening they climb through. A 移动 of one is therefore a **teardown and
 * a rebuild** (`moveRebuilds`, driven by `moveEquipment` in `build/model/Equipment.ts`) —
 * the very pair of calls a player would make by hand — and its `from`/`to` are world cells
 * of their own, so `movedModule` re-lays those too. Without both, a run would arrive
 * drawn, carved and walked at the cell it came from.
 *
 * The other structural pieces are refused, by the same rule that keeps the delete tool
 * from sweeping one (§9.5): a room owns the walls around it, a 轨道 / 站台门 is sized and
 * derived from its line, a bridge-owned pier (`cfg.bridgeId`) is spaced by its bridge,
 * and a 电梯's landings are stacked an interval at a time (`liftExtendedUp`/`Down`
 * never ask for floor), so no single verdict can say where a moved shaft lands. Those
 * are torn down and built again by hand.
 *
 * A free-standing 支柱 is the exception: it owns no document cells, carves nothing
 * and derives nothing, so a 移动 is a plain translation (`movedModule`'s default
 * branch) re-checked by `moveDropReason` at the drop.
 */
const MOVABLE_TYPES: ReadonlySet<string> = new Set([
  'tunnel-fixture',
  'tree',
  'monitor', 'traffic-light', 'street-lamp', 'rail-signal',
  'hanger',
  'court', 'building', 'ac-unit', 'electrical-cabinet', 'xray-scanner', 'metal-detector', 'tactile', 'floor-mark',
  'gate',
  'psd-end',
  'fence',
  'tvm',
  'vending',
  'bench',
  'shelf',
  'desk',
  'checkout',
  'cubicle',
  'sink',
  'urinal',
  'mirror',
  'guidepost',
  'parked-vehicle', 'parking-lot', 'parking-gate', 'busstop',
  'bin',
  'extinguisher',
  'exit-light',
  'vent',
  'light',
  'clock',
  'cctv',
  'billboard',
  'glass',
  'door',
  'calligraphy',
  'linemap',
  'tv',
  'sign',
  'exit',
  // A free-standing 支柱: no own cells, no carve, no derived geometry — a plain
  // translation. A bridge-owned pier (`cfg.bridgeId`) stays put: it is spaced by
  // its bridge (`syncBridgePillars`), so moving it would orphan the bay or fork
  // the pier id.
  'pillar',
  // The two runs: a 楼梯 (the 1 × 1 楼梯块 included) and a 扶梯. Both are re-laid through
  // their own tear-down — a turning stair's half-landing floor is the stair's own cell,
  // and both carve the slab they climb through.
  'stair',
  'escalator',
  // A 自动步道 is a level run: it owns no floor of its own (the floor under it is
  // there for its whole length) and carves nothing, so it rebuilds on a move for
  // one reason — the run's `from`/`to` are world cells and have to be re-laid.
  'walkway',
])

/** True when 移动 may lift this placed piece (the tile and 信息 card ask). */
export function isMovableModule(m: Module): boolean {
  if (!MOVABLE_TYPES.has(m.type)) return false
  // A bridge-owned pier is spaced by its bridge, not placed by hand.
  if (m.type === 'pillar' && m.cfg.bridgeId) return false
  return true
}

/**
 * True when a 移动 of this piece is a **teardown and a rebuild** rather than a
 * translation: a 楼梯 (bar the 1 × 1 楼梯块, which owns no cell of the document's and
 * carves nothing), a 扶梯, or a 自动步道.
 *
 * The three are re-laid where they land rather than translated, because a stair or
 * escalator opens the slab it climbs through, so the piece has to be out of `modules`
 * while it is in the air and in them again before the carve runs at its new cell. (A
 * walkway carves nothing, but its `from`/`to` still have to move with it.) A legacy
 * save's turning stair may also still own the half-landing block the old builder laid;
 * `removeModule` takes that back out as the piece leaves. That is exactly the pair a
 * player would drive by hand (`moveEquipment`), and it is one commit: one `Ctrl+Z` puts
 * the run back, a legacy landing block and all. The opening a run **carved** where it
 * stood is left behind, exactly as it is when a run is deleted; a 方块 may be laid in it
 * again (it is no longer a reserved opening).
 */
export function moveRebuilds(m: Module): boolean {
  return (m.type === 'stair' && m.cfg.block !== true) || m.type === 'escalator' || m.type === 'walkway'
}

/**
 * The same piece moved to `at` and turned to `rot`. Nothing else is touched: the
 * id and the whole `cfg` — a 闸机's lane, a 指示牌's printed boards, a 广告牌's
 * poster, a 楼梯's size and painted surface — travel with it, so what comes up is what
 * goes down.
 *
 * A **run** is the piece whose own geometry is world cells: a 楼梯's `from`/`to` (and
 * every flight of a turn) and a 扶梯's two landings are absolute, so they are re-laid
 * here — turned about the piece's **anchor** (the cell it was dropped on, which is its
 * lower landing) and shifted with it. Rewriting `x`/`y`/`z` alone would leave the run
 * drawn, carved and walked at the cell it came from.
 *
 * The quarter turn is stepped in the piece's own convention, because the two kinds do not
 * share one: a 楼梯 and a 扶梯 climb along `stairFacing`, whose next turn is
 * `(x, y) → (y, −x)`, while a 楼梯块 is laid on `rotateLocal`, whose is
 * `(x, y) → (−y, x)`. Turning the run it *has* — rather than rebuilding one from its
 * settings — keeps a piece that was never on the grid (an older, off-grid 双跑楼梯) exactly
 * as wide and as slid as it was placed.
 */
export function movedModule(m: Module, at: Vec3i, rot: number, buildAxis?: number): Module {
  const canOrient = m.type !== 'road' && m.type !== 'track' && m.type !== 'platform-edge' &&
    m.type !== 'shop' && m.type !== 'retail' &&
    !(m.type === 'exit' && isExitHeadHouse(m)) && !isWallMounted(m)
  const targetAxis = m.axis ? m.axis : (canOrient && buildAxis ? buildAxis : 0)
  const withAnchor = <T extends Module>(next: T): T => {
    if (!targetAxis) return next
    const anchor = orientedModuleAnchor(at.x, at.y, targetAxis)
    const { railOffset: _oldOff, axis: _oldAxis, ...rest } = next
    return { ...rest, ...anchor } as T
  }
  if (m.type === 'exit' && m.cfg.style === 'doorway' && m.cfg.mountZ !== undefined) {
    return {
      ...m,
      x: at.x,
      y: at.y,
      z: at.z,
      rot,
      cfg: { ...m.cfg, mountZ: at.z + (m.cfg.mountZ - m.z) },
    }
  }
  if (m.type === 'stair' || m.type === 'escalator' || m.type === 'walkway') {
    const steps = (((normRot(rot) - normRot(m.rot)) % 4) + 4) % 4
    const blocky = m.type === 'stair' ? m.cfg.block === true : false
    const shift = (p: Vec3i): Vec3i => {
      let dx = p.x - m.x
      let dy = p.y - m.y
      for (let i = 0; i < steps; i++) {
        const nx = blocky ? -dy : dy
        const ny = blocky ? dx : -dx
        dx = nx
        dy = ny
      }
      return { x: at.x + dx, y: at.y + dy, z: at.z + (p.z - m.z) }
    }
    if (m.type === 'escalator' || m.type === 'walkway') {
      return withAnchor({ ...m, x: at.x, y: at.y, z: at.z, rot, from: shift(m.from), to: shift(m.to) })
    }
    return withAnchor({
      ...m,
      x: at.x,
      y: at.y,
      z: at.z,
      rot,
      from: shift(m.from),
      to: shift(m.to),
      cfg: m.cfg.flights
        ? { ...m.cfg, flights: m.cfg.flights.map((f) => ({ from: shift(f.from), to: shift(f.to) })) }
        : m.cfg,
    })
  }
  return withAnchor({ ...m, x: at.x, y: at.y, z: at.z, rot })
}

/** True when every cell of a module's footprint is solid floor or an exit's floor. */
export function moduleFloorOk(cells: readonly Cell[], modules: readonly Module[], candidate: Module): boolean {
  // A staircase is founded at its foot. Its upper landing and intermediate
  // turn platform are part of the stair it places, so requiring pre-existing
  // floor at those cells incorrectly rejects turns whose foot is supported.
  const footprint = candidate.type === 'roof' && candidate.cfg.variant === 'canopy' ? canopyPostCells(candidate) : candidate.type === 'hanger'
    ? hangerPostCells(candidate)
    : candidate.type === 'stair' && !candidate.cfg.block
      ? [[candidate.x, candidate.y] as [number, number]]
      // A 自动步道 lies on the ground for its whole length: the belt covers every
      // cell between its landings, so all of them need floor, not just the two ends.
      : candidate.type === 'walkway'
        ? [...walkwayLandings(candidate), ...walkwayCoveredCells(candidate)].map((p) => {
          const [ox, oy] = orientedModuleCell(candidate, p.x, p.y, p.z)
          return [ox, oy] as [number, number]
        })
        : moduleFootprint(candidate)
  const floorCurtain = isFloorCurtain(candidate)
  const planIdx = stationPlanIndex(cells)
  const worldFloorAt = (wx: number, wy: number): boolean => {
    if (planIdx) {
      const list = planIdx.buckets.get(packKey(Math.floor(wx), Math.floor(wy), candidate.z))
      if (list) {
        for (const e of list) {
          for (const poly of e.polys) if (pointInPolygon(wx, wy, poly, 1e-4)) return true
        }
      }
    }
    const fx = Math.floor(wx), fy = Math.floor(wy)
    if (planIdx?.planByKey.has(packKey(fx, fy, candidate.z))) return false
    return hasAuthoredSolid(cells, fx, fy, candidate.z) ||
      exitFloorAt(modules, fx, fy, candidate.z) ||
      flatRoofFloorAt(modules, fx, fy, candidate.z) ||
      (candidate.z === GROUND_Z && (candidate.type === 'pillar'
        ? !groundHoleReader(cells, modules)(fx, fy)
        : virtualSolidAt(cells, modules, fx, fy, candidate.z)))
  }
  const floorAt = (bx: number, by: number): boolean => {
    if (planIdx || candidate.axis) {
      const [wx, wy] = candidate.axis
        ? orientedCellCenter(bx, by, candidate.axis)
        : [bx + 0.5 + (candidate.railOffset?.[0] ?? 0), by + 0.5 + (candidate.railOffset?.[1] ?? 0)]
      if (worldFloorAt(wx, wy)) return true
    }
    return hasAuthoredSolid(cells, bx, by, candidate.z) ||
      exitFloorAt(modules, bx, by, candidate.z) ||
      flatRoofFloorAt(modules, bx, by, candidate.z) ||
      (candidate.z === GROUND_Z && (candidate.type === 'pillar'
        ? !groundHoleReader(cells, modules)(bx, by)
        : virtualSolidAt(cells, modules, bx, by, candidate.z))) ||
      (floorCurtain && curtainStackSupportedCell(modules, bx, by, candidate.z, candidate.rot ?? 0, candidate.id, effectiveModuleAlign(candidate), candidate.axis ?? 0))
  }
  if (candidate.type === 'exit' && isExitHeadHouse(candidate)) {
    const [streetX, streetY] = exitDoorCell(candidate)
    return floorAt(candidate.x, candidate.y) || floorAt(streetX, streetY)
  }
  return footprint.every(([x, y]) => floorAt(x, y))
}

/** Why a module may not be placed, or `''` when it may. */
export type EquipmentRefusal =
  | 'road-width' | 'road-ground' | 'opening'
  | ''
  | 'exit-on-slab'
  | 'exit-below-ground'
  | 'bridge-below-ground'
  | 'outdoor-below-ground'
  | 'floor'
  | 'track'
  | 'occupied'
  | 'wall'
  | 'booth-width'
  | 'ceiling'
  | 'escalator-bases'
  | 'lift-footprint'

/**
 * May `candidate` stand where it is? The **one** rule set for a module: the
 * equipment hover, the release, a fence run's own cells and a lifted piece's drop
 * all ask this, so a ghost can never promise a piece the release refuses.
 *
 * Every rule here was already enforced by the builder, gathered rather than
 * changed: the ground under each full floor-standing footprint (ramps check their
 * own footing), the storey an 出入口
 * belongs to (`layer`: true only while placing, so a 移动 of an existing one is not
 * refused for where it already is), the rails, the space another piece holds, a
 * 广告牌's wall, a hung piece's slab, a 扶梯's two landings and a 电梯's 2 × 2
 * footprint. The ground is the **floor-standing** pieces' rule: a hung piece is
 * anchored to the floor cell it hangs over (`ceilingMountStandCell`) but does not
 * stand on it, so the slab overhead is its whole structural requirement.
 *
 * `candidate` carries the resolution the tool already did to it — a 广告牌 turned to
 * face its wall (`autofaceWallMount`), a run snapped into an exit bay — because
 * those produce the piece, not the verdict.
 */
const FLOOR_EQUIPMENT_BLOCK_CHECK = new Set([
  'gate', 'tvm', 'vending', 'bench', 'cubicle', 'sink', 'urinal',
  'bin', 'extinguisher', 'guidepost', 'parked-vehicle', 'busstop', 'clock', 'cctv',
  'tv', 'sign', 'linemap', 'door', 'glass', 'tunnel-fixture', 'exit-light',
])

const moduleByIdCache = new WeakMap<readonly Module[], Map<string, Module>>()

function moduleById(modules: readonly Module[]): Map<string, Module> {
  let map = moduleByIdCache.get(modules)
  if (!map) {
    map = new Map()
    for (let i = 0; i < modules.length; i++) map.set(modules[i].id, modules[i])
    moduleByIdCache.set(modules, map)
  }
  return map
}

function hasPsdEndCoverSupport(candidate: Module, modules: readonly Module[]): boolean {
  if (candidate.type !== 'psd-end' || candidate.cfg.variant !== 'cover' || !candidate.cfg.support) return false
  const support = moduleById(modules).get(candidate.cfg.support)
  return !!support && isPsdEndCoverSupport(candidate, support)
}

export function equipmentReason(cells: readonly Cell[], modules: readonly Module[], candidate: Module, layer = false): EquipmentRefusal {
  const isPsdCover = candidate.type === 'psd-end' && candidate.cfg.variant === 'cover'
  const coverSupported = isPsdCover ? hasPsdEndCoverSupport(candidate, modules) : false
  if (isPsdCover) {
    if (!coverSupported) return 'floor'
    const box = moduleEnvelope(candidate, modules, cells)
    if (box) {
      const plan: Array<[number, number]> = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]]
      for (const c of solidCellsInBounds(cells, box)) {
        if (bracketIntersectsCell(plan, box.z0, box.z1, c)) return 'occupied'
      }
      if (box.z0 < GROUND_Z + 1 - 1e-8 && box.z1 > GROUND_Z + 1e-8) {
        const minX = Math.floor(box.x0 + 1e-8), maxX = Math.ceil(box.x1 - 1e-8) - 1
        const minY = Math.floor(box.y0 + 1e-8), maxY = Math.ceil(box.y1 - 1e-8) - 1
        for (let gx = minX; gx <= maxX; gx++) {
          for (let gy = minY; gy <= maxY; gy++) {
            if (!cells.some(c => c.x === gx && c.y === gy && c.z === GROUND_Z) && !groundHoleAt(cells, modules, gx, gy)) {
              return 'occupied'
            }
          }
        }
      }
    }
  }
  if (isOutdoorSurface(candidate)) {
    if (candidate.z < 0) return 'outdoor-below-ground'
    const { x, y, z } = candidate, occupied = blockIndex(cells, modules)
    if (occupied.opening(x, y, z)) return 'opening'
    const box = moduleEnvelope(candidate)!
    const hasAxis = Boolean(candidate.axis || candidate.railOffset)
    if (hasAxis) {
      for (const c of solidCellsInBounds(cells, { ...box, z0: z + 1, z1: z + 1.2 })) {
        if (c.z === z + 1 && boxesOverlap({ ...box, z0: z + 1, z1: z + 1.1 }, cellCollisionBox(c))) return 'occupied'
      }
      const cx = x + 0.5 + (candidate.railOffset?.[0] ?? 0)
      const cy = y + 0.5 + (candidate.railOffset?.[1] ?? 0)
      const hasFloor = occupied.solid.has(surfaceKey(x, y, z))
        || solidPlanFloorAt(cells, cx, cy, z)
        || occupied.ground(x, y, z)
        || exitFloorAt(modules, x, y, z)
        || flatRoofFloorLift(modules, x, y, z) === 0
      if (!hasFloor) return 'floor'
    } else {
      if (occupied.solid.has(surfaceKey(x, y, z + 1))) return 'occupied'
      if (!occupied.solid.has(surfaceKey(x, y, z)) && !occupied.ground(x, y, z) && !exitFloorAt(modules, x, y, z) && flatRoofFloorLift(modules, x, y, z) !== 0) return 'floor'
    }
    if (occupied.track.has(surfaceKey(x, y, z))) return 'track'
    const index = outdoorSurfaceIndex(modules)
    // §4.3/§9.5: a tile carries **one** finish, and laying the other kind on it is a
    // **replacement**, not a collision — the release deletes the finish under the
    // candidate before it lays this one (`editOutdoorSurfaces`), so the ghost and the
    // release agree that the tile changes hands. Laying the *same* kind back is that
    // drag's "already here" no-op rather than a replacement, and stays a collision.
    const candAxis = candidate.axis ? ((Math.round(candidate.axis) % 90) + 90) % 90 : 0
    const existing = index.tilesByAxis.get(surfaceAxisKey(x, y, z, candAxis))
    if (existing && existing.id !== candidate.id && sameOutdoorSurface(existing, candidate)) return 'occupied'
    if (index.roads.some(road => boxesOverlap(box, moduleEnvelope(road)!))) return 'occupied'
    return ''
  }
  if (candidate.type === 'tree' && candidate.z < 0) return 'outdoor-below-ground'
  if (isOutdoorSurface(candidate) || candidate.type === 'tree') {
    const box = moduleEnvelope(candidate, modules, cells)!
    if (cells.some(c => c.fill === 'solid' && boxesOverlap(box, cellCollisionBox(c)))) return 'occupied'
  }
  if (candidate.type === 'road') {
    const width = roadLayout(candidate).width
    if (width < (candidate.cfg.direction === 'two-way' ? ROAD_LANE_WIDTH * 2 : ROAD_LANE_WIDTH)) return 'road-width'
    const surface = roadSurfaceReason(cells, modules, candidate)
    if (surface) return surface
    return placementColliders(modules, candidate, cells).length ? 'occupied' : ''
  }

  if (candidate.type === 'hanger') {
    if (hangerRoofMissing(cells, modules, candidate)) return 'ceiling'
    if (!moduleFloorOk(cells, modules, candidate)) return 'floor'
    const boxes = hangerConflictBoxes(candidate)
    if (cells.some((c) => c.fill === 'solid' && boxes.some((box) => boxesOverlap(box, cellCollisionBox(c))))) return 'occupied'
    if (placementOnTrack(cells, candidate, modules)) return 'track'
    return placementColliders(modules, candidate, cells).length > 0 ? 'occupied' : ''
  }
  if (candidate.type === 'traffic-light' || candidate.type === 'street-lamp' || candidate.type === 'rail-signal' || candidate.type === 'parking-lot' || candidate.type === 'parking-gate' || candidate.type === 'shelf' || candidate.type === 'checkout' || candidate.type === 'desk' || candidate.type === 'court' || candidate.type === 'building' || (candidate.type === 'ac-unit' && !isWallMounted(candidate)) || candidate.type === 'electrical-cabinet' || candidate.type === 'xray-scanner' || candidate.type === 'metal-detector' || isFloorSticker(candidate)) {
    const box = moduleEnvelope(candidate, modules, cells)!
    if (cells.some((c) => c.fill === 'solid' && boxesOverlap(box, cellCollisionBox(c)))) return 'occupied'
  }
  if (((candidate.type === 'cctv' && candidate.cfg.variant === 'post') || candidate.type === 'traffic-light' || candidate.type === 'street-lamp' || candidate.type === 'guidepost' || candidate.type === 'busstop' || candidate.type === 'building') && candidate.z < 0) return 'outdoor-below-ground'
  if (candidate.type === 'exit' && (candidate.cfg as { style?: string }).style === 'virtual' && candidate.z < 0) return 'outdoor-below-ground'
  if (candidate.type === 'track' && candidate.cfg.bridge && candidate.z < GROUND_Z) return 'bridge-below-ground'
  if (candidate.type === 'stair' && candidate.cfg.block && cells.some((c) => c.fill === 'solid' && c.x === candidate.x && c.y === candidate.y && c.z === candidate.z + 1)) return 'occupied'
  if (candidate.type === 'roof' && candidate.cfg.variant && candidate.z < 0) return 'exit-on-slab'
  if (candidate.type === 'roof') {
    if (candidate.cfg.variant === 'canopy' && !moduleFloorOk(cells, modules, candidate)) return 'floor'
    if (placementColliders(modules, candidate, cells).length > 0) return 'occupied'
    const box = moduleEnvelope(candidate, modules, cells)!
    const boxes = collisionBoxes(candidate, box)
    for (const c of solidCellsInBounds(cells, box)) {
      if (c.fill === 'solid' && boxes.some(b => boxesOverlap(b, cellCollisionBox(c)))) return 'occupied'
    }
    return ''
  }
  if (candidate.type === 'pillar') {
    const box = moduleEnvelope(candidate, modules, cells)!
    for (const c of solidCellsInBounds(cells, box)) {
      if (boxesOverlap(box, cellCollisionBox(c))) return 'occupied'
    }
  }
  if (layer && candidate.type === 'exit') {
    if (candidate.cfg.style === 'doorway') {
      if (candidate.z < 0) return 'exit-below-ground'
    } else if (candidate.cfg.style === 'virtual') {
      // 虚拟 is a surface pillar like a 导向柱: any floor at 0 m or above.
      if (candidate.z < 0) return 'outdoor-below-ground'
    } else if (candidate.z < 0 || candidate.z > 3) return 'exit-on-slab'
  }
  // A wall-mounted 装饰 — a 广告牌, a 玻璃板, a 站名 or the wall 线网图 — bolts to a
  // wall and may hang over the track where there is no floor in front of it, so it
  // is resolved from its backing and never from the ground. A **线网图's totem** is
  // not: it stands on the floor like a 售票机, so it falls through to the rules below.
  if (isWallMounted(candidate)) {
    if (candidate.type === 'sign' && candidate.cfg.mount === 'bracket') {
      const box = moduleEnvelope(candidate)
      const face = candidate.cfg.bracketFace
      const plan = face ? bracketPlan(candidate.x, candidate.y, face, signBoardsPanel(signBoardsOf(candidate.cfg)).w + 0.12) : null
      if (box) for (const c of solidCellsInBounds(cells, box)) {
        if (plan ? bracketIntersectsCell(plan, box.z0, box.z1, c) :
          boxesOverlap(box, { x0: c.x, y0: c.y, z0: c.z, x1: c.x + 1, y1: c.y + 1, z1: c.z + 1 })) return 'occupied'
      }
    } else {
      const face = wallFaceOf(candidate)
      if (face) {
        const spec = wallFaceSpec(candidate)
        const box = moduleEnvelope(candidate)
        const plan = spec ? wallFacePlan(candidate.x, candidate.y, face, spec.halfW, spec.depth) : null
        if (box && plan) for (const c of solidCellsInBounds(cells, box)) {
          if (bracketIntersectsCell(plan, box.z0, box.z1, c)) return 'occupied'
        }
      }
    }
    if (wallMountMissing(cells, candidate, modules)) {
      // A board bolted to the right booth face, at the right height, that this booth
      // cannot hold is a **width** problem. Saying "no solid wall behind it" would
      // send the player looking for a wall behind a header that already backs it.
      const booth = candidate.type === 'sign' && candidate.cfg.boothId
        ? modules.find((m) => m.type === 'booth' && m.id === candidate.cfg.boothId)
        : undefined
      if (booth && boothHoldsSign(booth, candidate) && !boothSignFits(booth, candidate)) return 'booth-width'
      return 'wall'
    }
    return placementColliders(modules, candidate, cells).length > 0 ? 'occupied' : ''
  }
  // Free-standing equipment occupies space above its supporting floor. Check
  // that space against blocks as well as other modules, for both new pieces
  // and moved ones. Wall and ceiling mounts have their own support rules.
  if (!isCeilingHung(candidate) && FLOOR_EQUIPMENT_BLOCK_CHECK.has(candidate.type)) {
    const box = moduleEnvelope(candidate, modules, cells)
    if (box) for (const c of solidCellsInBounds(cells, box)) {
      if (boxesOverlap(box, cellCollisionBox(c))) return 'occupied'
    }
  }
  // Ceiling-hung fixtures (lights, vents, hanging signs, clocks, TVs, CCTVs,
  // ceiling monitors) hang below an exposed underside and must never embed into
  // a solid block such as a suspended ceiling.
  if (isCeilingHung(candidate)) {
    const box = moduleEnvelope(candidate, modules, cells)
    if (box) for (const c of solidCellsInBounds(cells, box)) {
      if (boxesOverlap(box, cellCollisionBox(c))) return 'occupied'
    }
  }
  // A **hung** 装饰 — a 指示牌, 电视, 时钟 or 监控 — is the wall panel's twin one step
  // higher: its rods bolt to the slab overhead, so the floor cell it is anchored to
  // (`ceilingMountStandCell`, the storey the save reads) is the room's, not its own,
  // and the ground rule would refuse it over a well or over the rails where a slab
  // really does hang it — with a notice about floor under a piece three metres up.
  // It is still refused standing on a track bed, in another piece's space and
  // under open sky — but a 站台 or 轨道桥 deck over its cell is its ceiling, not
  // the bed it stands on (`placementOnTrack` lets a hung fitting hang under one).
  if (!coverSupported &&
    !isCeilingHung(candidate) && candidate.type !== 'escalator' && !moduleFloorOk(cells, modules, candidate)) {
    return candidate.type === 'lift' ? 'lift-footprint' : 'floor'
  }
  if (placementOnTrack(cells, candidate, modules)) return 'track'
  if (placementColliders(modules, candidate, cells).length > 0) return 'occupied'
  if (wallMountMissing(cells, candidate, modules)) return 'wall'
  if (ceilingMountMissing(cells, candidate, modules)) return 'ceiling'
  // A 扶梯 punches through whatever is in its way; only its lower base needs support.
  // (A 电梯's bay is already answered above: `moduleFloorOk` is its whole footprint,
  // so a lift short of floor reports 'lift-footprint', never the generic 'floor'.)
  if (candidate.type === 'escalator' && !escalatorBasesSolid(cells, modules, candidate)) return 'escalator-bases'
  return ''
}

/** A module refusal, in the words the notice bar uses.
 *
 * `blockers` names the pieces standing in the way (`placementColliders` /
 * `equipmentBlockingCell`): when a placement is refused for `occupied` the
 * notice says which conflict it is — `被闸机阻挡` — instead of only saying
 * the cell is held. The base sentence is kept verbatim so the reason stays
 * searchable, and an empty list leaves it unchanged. */
export function equipmentRefusalNotice(reason: EquipmentRefusal, blockers: readonly Module[] = []): string {
  const base = (() => {
    switch (reason) {
      case 'opening': return msg('keep_openings_clear_do_not_cover_stairs_escalators_or_entrances_')
      case 'road-width': return msg('road_width_refusal')
      case 'road-ground': return msg('road_ground_refusal')
      case 'exit-on-slab':
        return msg('entrances_must_be_placed_at_ground_level')
      case 'exit-below-ground':
        return msg('ground_entrances_must_be_at_0_m_or_above')
      case 'bridge-below-ground':
        return msg('open_track_minimum_height')
      case 'outdoor-below-ground':
        return msg('wayfinding_posts_and_bus_stops_need_a_floor_at_0_m_or_above')
      case 'floor':
        return msg('equipment_needs_a_solid_floor_here')
      case 'track':
        return msg('cannot_place_equipment_on_track')
      case 'occupied':
        return msg('equipment_already_occupies_this_location')
      case 'wall':
        return msg('wall_decorations_need_a_solid_wall_behind_them')
      case 'booth-width':
        return msg('the_board_is_wider_than_the_booth_header_remove_some_content_or_build_a')
      case 'ceiling':
        return msg('hung_signs_tvs_clocks_and_cameras_need_a_slab_4_m_above_wall_sig')
      case 'escalator-bases':
        return msg('the_escalator_bottom_needs_a_solid_floor')
      case 'lift-footprint':
        return msg('a_lift_needs_a_floor_under_its_whole_footprint')
      default:
        return ''
    }
  })()
  if (base === '' || blockers.length === 0) return base
  // Only the collision names a piece; every other rule already names its own
  // cause (no floor, no wall, no ceiling, the rails).
  if (reason !== 'occupied') return base
  return msg('value_blocked_by_value', base, blockerLabels(blockers))
}

/**
 * Friendly name for a placed piece, for a refusal notice. Pure data, kept in
 * `sim/` so the verdict layer can name the conflict without importing the app's
 * catalogue (`build/` may not import `app/`, and `sim/` imports nothing at all).
 * Mirrors `app/store/catalog.ts`'s `MODULE_LABELS`.
 */
export function moduleTypeLabel(m: Module): string {
  if (m.type === 'psd-end' && m.cfg.variant === 'cover') return msg('screen_door_cover')
  if (m.type === 'court') return msg(m.cfg.variant === 'divider' ? 'court_divider' : m.cfg.variant === 'badminton' ? 'badminton_court' : 'pickleball_court')
  if (m.type === 'building') return msg(`building_${m.cfg.variant}`)
  if (m.type === 'fence') return m.cfg.variant === 'sound-barrier' ? msg('full_height_noise_barrier') : m.cfg.variant === 'sound-barrier-half' ? msg('half_height_noise_barrier') : m.cfg.variant === 'bridge-railing' ? msg('railing') : m.cfg.variant === 'gate' ? msg('door') : m.cfg.variant === 'steel-blue' ? msg('blue_steel_fence') : m.cfg.variant === 'road-hoop' ? msg('road_hoop_fence') : m.cfg.variant === 'street-picket' ? msg('street_picket_fence') : m.cfg.variant === 'iron' ? msg('iron_fence') : msg('glass_fence')
  if (m.type === 'shop') {
    const kind = (m.cfg as { kind?: string } | undefined)?.kind
    if (kind === 'toilet') return msg('restroom')
    if (kind === 'office') return msg('office')
    return msg('store')
  }
  if (m.type === 'booth' && (m.cfg as { kind?: string } | undefined)?.kind === 'info') return msg('information_desk')
  if (m.type === 'desk' && m.cfg.variant === 'screening') return msg('desk_screening')
  if (m.type === 'cctv') {
    if (m.cfg.variant === 'post') return msg('post_camera')
    const variant = (m.cfg as { variant?: string } | undefined)?.variant
    if (variant === 'ball') return msg('ptz_camera')
    if (variant === 'dome') return msg('dome_camera')
    return msg('cctv')
  }
  return MODULE_TYPE_LABELS[m.type] ?? m.type
}

/** Friendly name per module type, for refusal notices (§9.5). */
const MODULE_TYPE_LABELS: Record<string, string> = {
  hanger: msg('hanger'),
  pillar: msg('support_pillar'),
  sidewalk: msg('sidewalk'), lawn: msg('lawn'), tree: msg('tree'),
  roof: msg('station_roof'),
  gate: msg('fare_gate'),
  'psd-end': msg('screen_end_door'),
  fence: msg('glass_fence'),
  tvm: msg('ticket_machine'),
  vending: msg('vending_machine'),
  bench: msg('bench'),
  shelf: msg('shelf'),
  desk: msg('desk'),
  'xray-scanner': msg('xray_scanner'),
  'metal-detector': msg('metal_detector'),
  checkout: msg('checkout'),
  cubicle: msg('toilet_cubicle'),
  sink: msg('sink'),
  urinal: msg('urinal'),
  mirror: msg('mirror'),
  guidepost: msg('wayfinding_post'),
  road: msg('road'),
  'parked-vehicle': msg('parked_vehicle'),
  'parking-lot': msg('parking_lot'),
  'parking-gate': msg('parking_gate'),
  busstop: msg('bus_stop'),
  bin: msg('bin'),
  extinguisher: msg('extinguisher'),
  'exit-light': msg('exit_light'),
  'ac-unit': msg('air_conditioner'),
  'tunnel-fixture': msg('tunnel'),
  'electrical-cabinet': msg('equipment_cabinet'),
  tactile: msg('tactile_paving'),
  'floor-mark': msg('floor_markings'),
  vent: msg('vent'),
  light: msg('light'),
  clock: msg('clock'),
  cctv: msg('cctv'),
  billboard: msg('billboard'),
  glass: msg('glass_panel'),
  door: msg('door'),
  calligraphy: msg('station_name'),
  linemap: msg('network_map'),
  tv: msg('tv'),
  monitor: msg('monitor'),
  'traffic-light': msg('traffic_light'),
  'street-lamp': msg('street_lamp'),
  'rail-signal': msg('rail_signal'),
  sign: msg('sign'),
  exit: msg('entrances'),
  escalator: msg('escalator'),
  walkway: msg('walkway'),
  stair: msg('stairs'),
  lift: msg('lift'),
  retail: msg('shop'),
  shop: msg('store'),
  booth: msg('ticket_booth'),
  'platform-edge': msg('platform_doors'),
  track: msg('track'),
}

/**
 * Which pieces a refusal names: unique labels in document order, at most three,
 * then `等N件`. Capped so a drag across a gate line does not print the whole row.
 */
export function blockerLabels(blockers: readonly Module[]): string {
  const seen: string[] = []
  for (const b of blockers) {
    const label = moduleTypeLabel(b)
    if (!seen.includes(label)) seen.push(label)
    if (seen.length >= 3 && blockers.length > 3) break
  }
  const shown = blockers.length > 3 ? seen.slice(0, 3) : [...new Set(blockers.map(moduleTypeLabel))].slice(0, 3)
  if (blockers.length > 3) return msg('value_and_value_items', shown.join('、'), blockers.length)
  return shown.join('、')
}

/**
 * Why a lifted piece may not be dropped as `candidate`, or `''` when it may.
 *
 * The question itself is the one rule set above, so a lifted piece and a fresh
 * placement can never be judged differently — this function only turns that verdict
 * into the sentence the 信息 card shows. It is asked of a piece that already exists,
 * so the copy still standing at the piece's origin never counts as the obstacle
 * (`placementBlocked` matches a candidate to itself by id), and the **layer** is not
 * re-checked: a 移动 may not be refused for where the piece already is.
 */
const moveVerdicts = new WeakMap<readonly Cell[], WeakMap<readonly Module[], { key: string; reason: ReturnType<typeof equipmentReason> }>>()
export function moveDropReason(cells: readonly Cell[], modules: readonly Module[], candidate: Module): string {
  // Preview and release ask about the same immutable document and exact piece.
  // Keep one verdict per document pair; a changed aim, module setting, cell or
  // module array must validate again. Cache the code so notices follow language.
  let documents=moveVerdicts.get(cells)
  if(!documents)moveVerdicts.set(cells,documents=new WeakMap())
  const key=JSON.stringify(candidate),cached=documents.get(modules)
  const reason=cached?.key===key?cached.reason:equipmentReason(cells, modules, candidate)
  if(cached?.key!==key)documents.set(modules,{key,reason})
  if (reason === '') return ''
  return equipmentRefusalNotice(reason, placementColliders(modules, candidate, cells))
}

/**
 * The piece a lifted module becomes at `at` with rotation `rot`, and why that
 * drop is refused (`''` when it is legal). One function answers for the
 * translucent ghost under the pointer, the `信息` card's 确认 and the commit
 * itself, so what the player sees in the air is exactly what lands.
 *
 * The rotation is the carried one; a wall-mounted piece is turned to face its
 * wall first (`autofaceWallMount`), because which way a panel bolted to a wall
 * faces is the wall's answer, never the player's problem: the wall the **camera**
 * is looking at wins, the carried turn settles a view that cannot tell two of them
 * apart.
 */
export function moveCandidate(
  cells: readonly Cell[],
  modules: readonly Module[],
  mod: Module,
  at: Vec3i,
  rot: number,
  near?: readonly [number, number],
  facing?: readonly [number, number],
  lines: readonly LineDef[] = [],
  buildAxis?: number,
): { module: Module; reason: string } {
  let moved = stripWallFace(movedModule(mod, at, rot, buildAxis))
  if (moved.type !== 'hanger' && isCeilingHung(moved)) {
    const { ceilingAnchored: _drop, ...bare } = moved
    moved = reconcileCeilingModule(bare as Module, cells, modules)
  }
  if (moved.type === 'sign' && moved.cfg.mount === 'wall') {
    moved = snapSignToBooth(modules, moved, near ?? [at.x + 0.5, at.y + 0.5], at.z)
  }
  moved = autofaceWallMount(cells, moved, near, modules, facing)
  if (moved.type === 'floor-mark' && lines.length > 0) {
    // A carried sticker's `cfg.offset` belongs to the doorway it came from. Snap the
    // bare piece the same way a fresh placement does, so it lands on the opening
    // under the pointer (or, with no doorway in reach, exactly on the aimed cell)
    // instead of keeping a metre of travel from its old spot.
    const { offset: _offset, edgeId: _edgeId, ...cfg } = moved.cfg
    moved = snapBoardingMark({ ...moved, cfg }, modules, lines)
  }
  if (moved.type === 'psd-end') moved = moved.cfg.variant === 'cover'
    ? snapPsdEndCover(moved, modules) ?? moved
    : snapPsdEnd(moved, modules)
  if (isFloorCurtain(moved) && !moduleFloorOk(cells, modules, moved)) {
    // When moving a floor-standing curtain wall onto the top of another curtain wall or door,
    // snap its facing edge and run alignment to the supporting lower host.
    const host = modules.find((m) => isCurtainStackHost(m) && m.id !== moved.id
      && curtainStackHostTopZ(m) === at.z
      && curtainStackHostCells(m).some(([cx, cy]) => cx === at.x && cy === at.y))
    if (host && isCurtainStackHost(host)) {
      moved = snapCurtainToStack(moved, host, [at.x, at.y], modules, cells)
    }
  }
  return { module: moved, reason: moveDropReason(cells, modules, moved) }
}

/**
 * Fast batch validation for homogeneous 1×1 thin roof drags (`type === 'roof'`, no variant,
 * `w === 1`, `d === 1`, shared `z` and `plateSnap`). Queries `collisionCandidates` once for the
 * whole drag rectangle and checks solid cells in O(1) via `solidCellKeySet`, falling back to
 * `placementColliders` only on cells that overlap a Z-matching placed module.
 */
export function checkThinRoofBatch(
  cells: readonly Cell[],
  modules: readonly Module[],
  candidates: ReadonlyArray<{ id: string; module: Module; layer?: boolean }>,
): Array<{ id: string; module: Module; reason: EquipmentRefusal; blockers: Module[] }> | null {
  if (candidates.length <= 1) return null
  const first = candidates[0].module
  if (first.type !== 'roof' || first.cfg.variant || (first.w ?? 1) !== 1 || (first.d ?? 1) !== 1) return null
  const z = first.z
  const snap = first.cfg.plateSnap
  let minX = first.x, maxX = first.x, minY = first.y, maxY = first.y
  for (let i = 1; i < candidates.length; i++) {
    const m = candidates[i].module
    if (m.type !== 'roof' || m.cfg.variant || (m.w ?? 1) !== 1 || (m.d ?? 1) !== 1
      || m.z !== z || m.cfg.plateSnap !== snap) return null
    if (m.x < minX) minX = m.x
    if (m.x > maxX) maxX = m.x
    if (m.y < minY) minY = m.y
    if (m.y > maxY) maxY = m.y
  }
  const firstBox = moduleEnvelope(first, modules, cells)
  if (!firstBox) return null
  const boxZ0 = firstBox.z0
  const boxZ1 = firstBox.z1
  const cellZ0 = Math.floor(boxZ0)
  const cellZ1 = Math.ceil(boxZ1) - 1
  const dragBounds: ModuleBox = { x0: minX, y0: minY, z0: boxZ0, x1: maxX + 1, y1: maxY + 1, z1: boxZ1 }
  const nearby = collisionCandidates(modules, dragBounds, false, cells)
  const colliderCells = new Set<number>()
  for (const entry of nearby) {
    const b = entry.bounds
    if (!b || b.z0 >= boxZ1 || b.z1 <= boxZ0 || b.x0 >= maxX + 1 || b.x1 <= minX || b.y0 >= maxY + 1 || b.y1 <= minY) continue
    const cx0 = Math.max(minX, Math.floor(b.x0))
    const cx1 = Math.min(maxX, Math.ceil(b.x1) - 1)
    const cy0 = Math.max(minY, Math.floor(b.y0))
    const cy1 = Math.min(maxY, Math.ceil(b.y1) - 1)
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) colliderCells.add(packKey(cx, cy, 0))
    }
  }
  const solids = solidCellKeySet(cells)
  const out: Array<{ id: string; module: Module; reason: EquipmentRefusal; blockers: Module[] }> = new Array(candidates.length)
  for (let i = 0; i < candidates.length; i++) {
    const { id, module } = candidates[i]
    let blockers: Module[] = []
    if (colliderCells.has(packKey(module.x, module.y, 0))) {
      blockers = placementColliders(modules, module, cells)
    }
    if (blockers.length > 0) {
      out[i] = { id, module, reason: 'occupied', blockers }
      continue
    }
    let hitSolid = false
    for (let cz = cellZ0; cz <= cellZ1; cz++) {
      if (solids.has(packKey(module.x, module.y, cz))) { hitSolid = true; break }
    }
    out[i] = { id, module, reason: hitSolid ? 'occupied' : '', blockers }
  }
  return out
}

// A retired undo frame keeps its immutable records, never its station-sized
// collision, ceiling and verdict indexes. Arrays shared with the live document
// stay cached because settings-only edits and cell edits reuse one of them.
registerDocumentCache((cells, modules, liveCells, liveModules) => {
  if (modules !== liveModules) {
    blockedLevelCache.delete(modules)
    blockBodyCache.delete(modules)
    staffBodyCache.delete(modules)
    collisionSpatialCache.delete(modules)
    pavingCollisionCache.delete(modules)
    ceilingModules.delete(modules)
    flatRoofFloorCache.delete(modules)
    trackReaders.delete(modules)
    moduleByIdCache.delete(modules)
    parkingSurfaceCache.delete(modules)
  }
  if (cells !== liveCells) {
    ceilingCells.delete(cells)
    moveVerdicts.delete(cells)
  } else if (modules !== liveModules) moveVerdicts.get(cells)?.delete(modules)
})
