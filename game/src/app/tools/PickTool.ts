import { exitSpan } from '../../sim/exits.ts'
import { effectiveModuleAlign, effectiveModuleSpanAlign, supportsModuleAlign, supportsModuleSpanAlign } from '../../sim/moduleAlign.ts'
import { gateDoorOf, gateModeOf } from '../../sim/gates.ts'
import { ticketMachinePaletteId } from '../../sim/ticketMachines.ts'
import { vendingPaletteId } from '../../sim/vendingMachines.ts'
import { counterPaletteId } from '../../sim/counters.ts'
import { doorHeightOf } from '../../sim/doors.ts'
import { mirrorSpan } from '../../sim/mirrors.ts'
import { benchSpec } from '../../sim/benches.ts'
import { electricalCabinetPaletteId } from '../../sim/electricalCabinets.ts'
import { acUnitPaletteId } from '../../sim/acUnits.ts'
import { trafficLightPaletteId } from '../../sim/trafficLights.ts'
import { isRoadAngled, roadFrame, roadLayout, roadsideOf, roadWidthsFor, roadWidthTickIndex } from '../../sim/roads.ts'
import { parkingGateWidth, parkingLotLinesEnabled, parkingLotPaletteId } from '../../sim/parkingLot.ts'
import { treePaletteId } from '../../sim/trees.ts'
import { lawnPaletteId, sidewalkPaletteId } from '../../sim/outdoorSurfaces.ts'
import { normalizeCalligraphyColour } from '../../sim/calligraphy.ts'
import { exitLightArrow, exitLightMountOf, exitLightMountPaletteId } from '../../sim/exitLights.ts'
import { msg } from '../../sim/i18n.ts'
import { escalatorLength, escalatorSpanOf, escalatorWidthOf } from '../../sim/escalators.ts'
import { walkwayLengthOf } from '../../sim/walkways.ts'
import { LIFT_INTERVALS, liftRises, liftSizeOf } from '../../sim/lifts.ts'
import { stairLengthOf } from '../../sim/stairs.ts'
// The 吸取 (picker) tool (工具栏, `P`): click anything built and take it into
// the brush — the generalised form of the old 材质 folder's 取色 (`I`), which
// only lifted a face finish. Clicking a placed piece of equipment / 装饰 arms
// the 设备/装饰 placement with that exact variant (and its rotation, escalator
// direction or 闸机 door), selects the clicked instance, and hands the left
// rail to the folder that owns it — via the normal `setTool('module')`, so the
// rail's auto-open effect (`LeftRail`) reveals the piece's own tile the same
// way as picking it by hand, and scrolls it into view (`armedRailTile`).
// Clicking a **指示牌** copies the piece's own printed boards into the current
// pair (`adoptSignBoards`), so the sign a click hangs is the sign that was
// picked. Clicking a bare block face instead lifts its finish into the 材质
// brush (`selectPaintFinish`, which switches to the paint tool in its `N`/`M`
// mode). A rail bed hands to the 轨道 tool, a walled room to the 分区 tool's room
// brush; a derived 站台门 is only selected, since no tool places one directly.
//
// **What a pick changed is remembered** (`beginPick`), so **Esc** puts the whole
// gesture back — tool, piece and settings alike (`cancelPick`, wired through the
// viewport's own Escape). A pick is not an edit: nothing in the document moves,
// and there is nothing for the undo stack to hold.
//
// A stair is picked as equipment (its variant), not as a finish: its treads
// belong to the piece, so there is no bare face to lift there. The old stair-
// finish eyedropper moved with it — painting a stair still works from 材质.

import { cellKey, faceFinish, facePresent, groundFaceFinish, groundFacePresent, SUSPENDED_CEILING } from '../../build/model.ts'
import { stationPlanIndex } from '../../sim/blockPlans.ts'
import { GROUND_Z } from '../../sim/ground.ts'
import { buildGroundFaceField } from '../../sim/groundFaces.ts'
import { railModuleAt } from '../../build/rail.ts'
import { bridgeStopperEnd, platformAlightSide, platformBoardSide, supportedTrackRunLength, trackBedStyle, trackCatenaryStyle } from '../../sim/track.ts'
import { glassSpec } from '../../sim/glassPanels.ts'
import { tunnelLining } from '../../sim/tunnel.ts'
import { finishLabel } from '../../sim/finishes.ts'
import { facesCellTop, moduleTarget } from './moduleTarget.ts'
import { pillarSectionOf, roofTileId } from '../../sim/structures.ts'
import { signBoardsOf, signMountSpec } from '../../sim/sign.ts'
import { tactileColourOf } from '../../sim/floorDecor.ts'
import type { FinishId, Module } from '../../sim/types.ts'
import { MODULE_OPTIONS, moduleLabel, useStore } from '../store.ts'
import { dominantFace } from './geometry/faces.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

const OPTION_IDS = new Set(MODULE_OPTIONS.map((m) => m.id))

/**
 * The palette option id a placed module was built from, or null when no tool
 * places the type directly (track, rooms, the derived platform edge). Variant
 * families spell the variant in the palette id (`bench-steel-1`, …) while the
 * module carries the bare type plus its `cfg`, so each family is mapped back
 * explicitly — and validated against `MODULE_OPTIONS`, so an old save's
 * variant can never arm the tool with a tile the rail does not draw.
 *
 * Every id in `MODULE_OPTIONS` must round-trip through here: picking a placed
 * piece arms the tile that placed it, including the default cabinet for legacy
 * saves without a style. `pick-tool.test.mjs` pins the sweep.
 */
export function paletteIdForModule(mod: Module): string | null {
  let id: string | null = null
  switch (mod.type) {
    case 'tactile':
    case 'floor-mark':
      id = `${mod.type}-${mod.cfg.variant}`
      break
    case 'light':
      id = `light-${mod.cfg.variant}`
      break
    case 'tunnel-fixture':
      id = `tunnel-${mod.cfg.variant}`
      break
    case 'pillar':
      id = `pillar-${mod.cfg.size}`
      break
    case 'roof':
      id = roofTileId(mod.cfg.variant)
      break
    case 'shelf':
      id = `shelf-${mod.cfg.variant ?? 'dark-tall'}`
      break
    case 'bench':
      id = `bench-${benchSpec(mod.cfg.variant, mod.cfg.auto).variant}`
      break
    case 'hanger':
      id = `hanger-${mod.cfg.mount}`
      break
    case 'road': id = 'road'; break
    case 'parking-lot':
      id = parkingLotPaletteId(mod.cfg.arrangement)
      break
    case 'parking-gate':
      id = 'parking-gate'
      break
    case 'parked-vehicle':
      id = 'parked-' + mod.cfg.variant
      break
    case 'busstop':
      id = `busstop-${mod.cfg.variant}`
      break
    case 'billboard':
      id = `billboard-${mod.cfg.variant ?? 'wide'}`
      break
    case 'glass':
      id = mod.cfg.curtainHeight !== undefined || (mod.cfg.variant ?? '').endsWith('x4') ? 'curtain-wall' : `glass-${mod.cfg.variant ?? '1x1'}`
      break
    case 'door':
      id = `door-${(mod.cfg.variant ?? 'steel-1').split('-')[0]}-1`
      break
    case 'calligraphy':
      id = `calligraphy-${mod.cfg.style ?? 'kai'}`
      break
    case 'linemap':
      id = mod.cfg.mount === 'stand' ? 'linemap-stand' : 'linemap-wall'
      break
    case 'monitor':
      id = mod.cfg.mount === 'wall' ? 'monitor-wall' : 'monitor-ceiling'
      break
    case 'sign':
      // The two mounts are two tiles, so a picked sign arms the one it was hung as —
      // the wall board and the overhead board are different pieces off the same
      // palette row (`sim/sign.ts`).
      id = `sign-${signMountSpec(mod.cfg.mount).mount}`
      break
    case 'stair':
      id = mod.cfg.block ? 'stair-block' : `stair-${mod.cfg.style ?? 'straight'}`
      break
    case 'exit':
      id = mod.cfg.style === 'virtual' ? 'exit-virtual'
        : mod.cfg.style === 'doorway' ? 'exit-doorway-1'
        : mod.cfg.covered === false ? 'exit-uncovered-2' : 'exit'
      break
    case 'cctv':
      id = mod.cfg.variant === 'post' ? 'cctv-post' : mod.cfg.variant === 'ptz' ? 'cctv-ptz' : mod.cfg.variant === 'dome' ? 'cctv-dome' : 'cctv'
      break
    case 'fence':
      id = mod.cfg.variant === 'sound-barrier' ? 'noise-barrier' : mod.cfg.variant === 'sound-barrier-half' ? 'noise-barrier-half' : mod.cfg.variant === 'bridge-railing' ? 'noise-barrier-railing' : mod.cfg.variant === 'gate' ? 'fence-gate' : mod.cfg.variant === 'steel-blue' ? 'fence-steel-blue' : mod.cfg.variant === 'road-hoop' || mod.cfg.variant === 'street-picket' ? `fence-${mod.cfg.variant}` : mod.cfg.variant === 'iron' ? 'fence-iron' : 'fence'
      break
    case 'gate':
      id = mod.cfg.variant === 'new' ? 'gate-new' : 'gate'
      break
    case 'extinguisher':
      id = mod.cfg.variant === 'compact' ? 'extinguisher-compact' : mod.cfg.variant === 'glass' ? 'extinguisher-glass' : 'extinguisher'
      break
    case 'exit-light':
      id = exitLightMountPaletteId(exitLightMountOf(mod.cfg))
      break
    case 'psd-end':
      id = mod.cfg.variant === 'cover' ? 'psd-end-cover' : 'psd-end'
      break
    case 'cubicle':
      id = mod.cfg.variant === 'toilet' ? 'cubicle-toilet' : 'cubicle'
      break
    case 'court':
      id = `court-${mod.cfg.variant}`
      break
    case 'building':
      id = `building-${mod.cfg.variant}`
      break
    case 'checkout':
      id = counterPaletteId(mod.cfg.variant)
      break
    case 'clock':
      id = mod.cfg?.variant === 'countdown' ? 'clock-countdown' : mod.cfg?.variant === 'digital' ? 'clock-digital' : 'clock'
      break
    case 'tree':
      id = treePaletteId(mod.cfg?.variant)
      break
    case 'sidewalk':
      id = sidewalkPaletteId(mod.cfg?.variant)
      break
    case 'lawn':
      id = lawnPaletteId(mod.cfg?.variant)
      break
    case 'desk':
      id = mod.cfg.variant === 'screening' ? 'desk-screening' : 'desk'
      break
    case 'tvm':
      id = ticketMachinePaletteId(mod.cfg.variant)
      break
    case 'vending':
      id = vendingPaletteId(mod.cfg.variant)
      break
    case 'guidepost':
    case 'xray-scanner':
    case 'metal-detector':
    case 'urinal':
    case 'sink':
    case 'mirror':
    case 'bin':
    case 'vent':
    case 'street-lamp':
    case 'rail-signal':
    case 'tv':
    case 'escalator':
    case 'walkway':
    case 'lift':
      id = mod.type
      break
    case 'ac-unit':
      id = acUnitPaletteId(mod.cfg?.variant)
      break
    case 'electrical-cabinet':
      id = electricalCabinetPaletteId(mod.cfg.variant)
      break
    case 'traffic-light':
      id = trafficLightPaletteId(mod.cfg?.variant)
      break
    default:
      id = null
      break
  }
  if (id !== null && !OPTION_IDS.has(id)) id = OPTION_IDS.has(mod.type) ? mod.type : null
  // A 2 m 座椅 has no tile of its own — width is the Tab cycle
  // (`cycleBenchWidth`) — but the `-2` id is still a placement the rail draws
  // (the 座椅 family anchor owns it, the 宽/窄 action tile names it, and
  // `createModule` builds it), so a pick arms it exactly rather than selecting
  // only.
  if (id === null && mod.type === 'bench' && benchSpec(mod.cfg.variant).w === 2) {
    id = `bench-${mod.cfg.variant}`
  }
  return id
}

/**
 * Arm the editor tool and all piece-specific settings from a picked placed module.
 * Shared by the web canvas `PickTool` and the Unity shell's `pick` adoption so picking
 * any placed piece (such as a 4 m pillar, turning stair, curtain wall, hanger, or bridge)
 * preserves its exact height, dimensions, variant, and rotation instead of falling back to
 * stale tool defaults. Returns true when a tool was armed (false for non-placeable pieces
 * like derived `platform-edge`).
 */
export function adoptPickedModule(mod: Module, options?: { select?: boolean; notify?: boolean }): boolean {
  const st = useStore.getState()
  const label = moduleLabel(mod)
  const shouldSelect = options?.select !== false
  const shouldNotify = options?.notify !== false
  // A derived screen door has no placement of its own: select it, stay.
  if (mod.type === 'platform-edge') {
    if (shouldSelect) st.select({ kind: 'module', key: mod.id, label })
    return false
  }
  // **Every branch below re-arms the rail**, so the state it stands on is noted
  // first: Esc puts the picked piece back and the player is where they were
  // (`cancelPick`). The screen door above changes nothing and so notes nothing.
  if (mod.type === 'track' && mod.cfg.bridge) {
    st.beginPick()
    st.setModuleType('bridge')
    st.setTrackBed(trackBedStyle(mod))
    st.setStructureOptions({
      bridgeLength: supportedTrackRunLength(typeof mod.w === 'number' && Number.isFinite(mod.w) ? mod.w : 16),
      bridgeRailing: mod.cfg.bridgeRailing ?? 'railing',
      bridgeCatenaryStyle: trackCatenaryStyle(mod),
      bridgeStopper: bridgeStopperEnd(mod) !== 0,
    })
    st.setTool('module')
    return true
  }
  if (mod.type === 'track') {
    st.beginPick()
    st.setTrackBed(trackBedStyle(mod))
    st.setRailCatenaryStyle(mod.cfg.catenaryStyle === 'gantry' ? 'gantry' : 'canopy')
    if (mod.cfg.tunnel) st.setTunnelLining(tunnelLining(mod))
    else {
      const rawDir = mod.cfg.dir ?? st.station.lines.find(line => line.id === mod.cfg.line)?.direction
      st.setRailDir(rawDir === 'down' || rawDir === 'terminal' ? rawDir : 'up')
      st.setRailAlightSide(platformAlightSide(mod))
      st.setRailBoardSide(platformBoardSide(mod))
    }
    st.setTool(mod.cfg.tunnel ? 'tunnel' : 'rail')
    if (shouldSelect) st.select({ kind: 'module', key: mod.id, label })
    if (shouldNotify) st.setNotice(msg('picked_value', label))
    return true
  }
  // A walled room belongs to the 分区 tool's room brush: arming that brush
  // reveals the 房间 folder, the room's own tile.
  if (mod.type === 'shop' || mod.type === 'booth' || mod.type === 'retail') {
    st.beginPick()
    const kind = mod.type === 'booth' ? (mod.cfg.kind ?? 'ticket') : (mod.cfg.kind ?? 'store')
    st.setZoneBrush(kind === 'toilet' || kind === 'office' || kind === 'ticket' || kind === 'info' ? kind : 'store')
    st.setTool('zone')
    if (shouldSelect) st.select({ kind: 'module', key: mod.id, label })
    if (shouldNotify) st.setNotice(msg('picked_value', label))
    return true
  }
  const optionId = paletteIdForModule(mod)
  if (optionId === null) {
    if (shouldSelect) st.select({ kind: 'module', key: mod.id, label })
    return false
  }
  st.beginPick()
  // Arm the placement with the picked piece's own settings, so the next
  // click lands the same variant stood the same way. A wide stair's lane
  // count is deliberately not copied: one lane carries no record of how
  // many it was laid with, so the width stays where the player left it.
  //
  // A 指示牌 is **its boards** (§5.8): the piece's tile alone would hang
  // whatever board was composed last, so the picked sign's own two printed
  // faces become the current pair — the ghost under the pointer and the sign
  // the next click hangs are the one the player pointed at.
  if (mod.type === 'sign') st.adoptSignBoards(signBoardsOf(mod.cfg, st.station))
  st.setModuleType(optionId)
  if (supportsModuleAlign(mod)) st.setModuleAlign(effectiveModuleAlign(mod))
  if (supportsModuleSpanAlign(mod)) st.setModuleSpanAlign(effectiveModuleSpanAlign(mod))
  if (mod.type === 'exit' && mod.cfg.style !== 'virtual') useStore.setState({ exitWidth: Math.max(3, exitSpan(mod).half * 2) })
  if (mod.type === 'calligraphy') useStore.setState({ calligraphyAxis: mod.cfg.axis === 'v' ? 'v' : 'h', calligraphyEnglish: !!mod.cfg.showEnglish, calligraphyColour: normalizeCalligraphyColour(mod.cfg.colour) })
  if (mod.type === 'road') {
    const roadDirection = mod.cfg.direction === 'one-way' ? 'one-way' : 'two-way'
    const carriage = roadLayout(mod).carriageWidth
    const roadWidth = roadWidthsFor(roadDirection)[roadWidthTickIndex(carriage, roadDirection)]
    useStore.setState({
      roadDirection,
      roadWidth,
      roadAutoFixtures: mod.cfg.autoFixtures !== false,
      roadRoadside: roadsideOf(mod.cfg.roadside),
    })
    if (isRoadAngled(mod)) {
      const deg = ((Math.round((roadFrame(mod).angle * 180) / Math.PI) % 90) + 90) % 90
      if (deg > 0) st.setBuildAxis(deg)
    }
  }
  if (mod.type === 'parking-lot') {
    useStore.setState({ parkingLines: parkingLotLinesEnabled(mod.cfg) })
  }
  if (mod.type === 'parking-gate') {
    useStore.setState({
      parkingGateWidth: parkingGateWidth(mod.w),
      parkingGateOpen: mod.cfg?.open === true,
    })
  }
  if (mod.type === 'checkout') st.setCounterLength(mod.w ?? 1)
  if (mod.type === 'hanger') useStore.setState({ hangerLength: mod.w === 5 || mod.w === 6 ? 6 : mod.w === 7 || mod.w === 8 ? 8 : 4 })
  if (mod.type === 'glass' && optionId === 'curtain-wall') {
    const fallbackWidth = glassSpec(mod.cfg.variant).w
    const rawWidth = typeof mod.w === 'number' && Number.isFinite(mod.w) ? mod.w : fallbackWidth
    const curtainWidth = Math.max(1, Math.min(4, Math.round(rawWidth))) as 1 | 2 | 3 | 4
    const rawHeight = mod.cfg.curtainHeight
    const curtainHeight: 2 | 3 | 4 = rawHeight === 2 || rawHeight === 3 || rawHeight === 4 ? rawHeight : 4
    useStore.setState({ curtainWidth, curtainHeight })
  }
  if (mod.type === 'mirror') useStore.setState({ mirrorWidth: mirrorSpan(mod.w), mirrorHeight: mirrorSpan(mod.cfg.height) })
  if (mod.type === 'psd-end' && mod.cfg.variant !== 'cover') useStore.setState({ psdEndHeight: mod.cfg.psd === 'full' ? 'full' : 'half' })
  if (mod.type === 'floor-mark' && mod.cfg.variant === 'direction' && mod.cfg.line) st.setRailLine(mod.cfg.line)
  if (mod.type === 'tactile') st.setTactileColour(tactileColourOf(mod.cfg.colour))
  if (mod.type === 'sidewalk' || mod.type === 'lawn') st.setSidewalkFlat(mod.cfg.flat === true)
  if (mod.type === 'guidepost') st.setGuideExitId(mod.cfg.exitId ?? null)
  if (mod.type === 'light') st.setLightPosition(mod.cfg.position ?? 0)
  if (mod.type === 'pillar') useStore.setState({ pillarLength: pillarSectionOf(mod.cfg.height) })
  if (mod.type === 'stair') {
    if (mod.cfg.block) st.setStairBlockHeight(mod.cfg.blockHeight ?? 1)
    else useStore.setState({ stairLift: mod.cfg.stairLift === 'left' || mod.cfg.stairLift === 'right' ? mod.cfg.stairLift : 'none' })
  }
  if (mod.type === 'door') {
    st.setDoorWidth((mod.cfg.variant ?? 'steel-1').endsWith('-2'))
    st.setDoorHeight(doorHeightOf(mod.cfg.height))
  }
  if (typeof mod.rot === 'number') {
    const cleanRot = ((Math.round(mod.rot) % 4) + 4) % 4
    st.setModuleRot(optionId === 'stair-block' ? (1 - cleanRot + 4) % 4 : cleanRot)
  }
  if (mod.type === 'escalator' || mod.type === 'walkway') {
    useStore.setState({ balustradeStyle: mod.cfg.style === 'steel' ? 'steel' : 'glass' })
  }
  if (mod.type === 'escalator') {
    st.setEscalatorDir(mod.cfg.dir === 'down' ? 'down' : 'up')
    st.setEscalatorWidth(escalatorWidthOf(mod))
    // The span comes with the piece: a picked 双层 run arms the 双层 family at
    // its own length, so the next click rebuilds the same two-floor run.
    const span = escalatorSpanOf(mod)
    st.setEscalatorSpan(span)
    if (span === 'triple') st.setTripleRampLength(escalatorLength(mod))
    else if (span === 'double') st.setDoubleRampLength(escalatorLength(mod))
    else st.setRampLength(escalatorLength(mod))
  }
  // A 自动步道 is picked at its own level length, and copies the shared
  // plan width and up/down direction the way the escalator does.
  if (mod.type === 'walkway') {
    st.setEscalatorDir(mod.cfg.dir === 'down' ? 'down' : 'up')
    st.setEscalatorWidth(escalatorWidthOf(mod))
    st.setWalkwayLength(walkwayLengthOf(mod))
  }
  // A 楼梯 is picked at its own length too, so the next click rebuilds the run
  // the player pointed at. Every shape but the 1 × 1 楼梯块 has one: a straight
  // run in one flight, a turning stair in two with its platform at half the
  // rise.
  if (mod.type === 'stair' && !mod.cfg.block) {
    const span = escalatorSpanOf(mod)
    st.setEscalatorSpan(span)
    if (span === 'triple') st.setTripleRampLength(stairLengthOf(mod))
    else if (span === 'double') st.setDoubleRampLength(stairLengthOf(mod))
    else st.setRampLength(stairLengthOf(mod))
  }
  if (mod.type === 'roof' && mod.cfg.variant) st.setRoofWidth(mod.d)
  if (mod.type === 'lift') {
    st.setLiftStyle(mod.cfg.style === 'steel' ? 'steel' : 'glass')
    st.setLiftSize(liftSizeOf(mod))
    // The floor interval comes with the shaft: a picked piece arms the interval
    // of its lowest segment, which is where a fresh stack starts.
    const first = liftRises(mod)[0]
    const interval = LIFT_INTERVALS.find((s) => s.interval === Math.round(first))?.interval
    if (interval) st.setLiftInterval(interval)
  }
  if (mod.type === 'gate') {
    st.setGateDoor(gateDoorOf(mod))
    st.setGateDir(gateModeOf(mod.cfg.dir))
  }
  if (mod.type === 'exit-light') {
    st.setExitLightArrow(exitLightArrow(mod.cfg))
  }
  st.setTool('module')
  if (shouldSelect) st.select({ kind: 'module', key: mod.id, label })
  if (shouldNotify) st.setNotice(msg('picked_value', label))
  return true
}

/**
 * Arm the 方块 tool's 吊顶 mode from a picked suspended-ceiling cell and remember
 * the prior tool state for Esc (`cancelPick`). Shared by the web canvas `PickTool`
 * and the Unity shell's `pick` adoption.
 */
export function adoptPickedSuspendedCeiling(
  cell: readonly [number, number, number],
  options?: { select?: boolean; notify?: boolean },
): void {
  const st = useStore.getState()
  const shouldSelect = options?.select !== false
  const shouldNotify = options?.notify !== false
  st.beginPick()
  st.setTool('block')
  st.setSuspendedCeiling(true)
  if (shouldSelect) st.select({ kind: 'cell', key: cellKey(cell[0], cell[1], cell[2]), label: `(${cell.join(', ')})` })
  if (shouldNotify) st.setNotice(msg('picked_value', msg('suspended_ceiling')))
}

/**
 * Arm the 材质 brush with a picked block/wall face finish and remember the prior tool state
 * for Esc (`cancelPick`). Shared by the web canvas `PickTool` and the Unity shell's `pick`
 * adoption so both preserve `paintBaseMode` (`single` / `surface`), open the 材质 folder
 * with synced colour controls, and show the localized picked-finish notice.
 */
export function adoptPickedFace(
  cell: readonly [number, number, number],
  finish: FinishId,
  options?: { select?: boolean; notify?: boolean },
): void {
  const st = useStore.getState()
  const shouldSelect = options?.select !== false
  const shouldNotify = options?.notify !== false
  st.beginPick()
  st.selectPaintFinish(finish)
  if (shouldSelect) st.select({ kind: 'cell', key: cellKey(cell[0], cell[1], cell[2]), label: `(${cell.join(', ')})` })
  if (shouldNotify) st.setNotice(msg('picked_value', finishLabel(finish)))
}

export class PickTool extends ToolController {
  readonly tool = 'pick' as const

  protected override pickModuleAt(info: PointerInfo): string | null {
    return info.hit?.exitLiftId ?? info.hit?.moduleId ?? super.pickModuleAt(info)
  }

  onDown(info: PointerInfo): void {
    const scene = this.ctx.scene()
    if (!scene) return
    // The picker never deletes: a right press is simply not a pick.
    if (info.button === 2) return
    const hit = info.hit
    if (!hit) return
    const st = useStore.getState()
    // The drawn mesh wins, exactly as in 选择: a large head-house is drawn far
    // past its collision box, and a rail's bed is dug, so the track module is
    // looked for at both the hit and the cell above.
    const rail = facesCellTop(hit)
      ? this.visibleModule(
          railModuleAt(st.station, hit.cell[0], hit.cell[1], hit.cell[2]) ??
          railModuleAt(st.station, hit.place[0], hit.place[1], hit.place[2]),
        )
      : undefined
    const pickedId = this.pickModuleAt(info)
    const picked = pickedId ? st.station.modules.find((m) => m.id === pickedId) : undefined
    const mod = picked ?? rail ?? this.visibleModule(hit.solid ? moduleTarget(st.station.modules, null, hit.cell, undefined, st.station.levelBase, st.station.storeyHeight, hit.normal) : undefined)
    if (mod) {
      adoptPickedModule(mod)
      return
    }
    // No piece under the pointer: a solid face lends its finish to the 材质
    // brush instead, exactly as the old 取色 did. The surface is resolved the way
    // the brush itself resolves it (`facePresent`): a **半墙**'s panel is half a
    // block thick, so the face looking across its own cell's clear half is a
    // surface *inside* the cell, and a **三角**'s slope is a face of the piece
    // drawn whether or not the cell it leans to is solid. Both are picked on that
    // surface — never on the whole block, and never on a face that is not drawn.
    if (hit.solid) {
      const [x, y, z] = hit.cell
      const solidCell = st.station.cells.find((c) => c.fill === 'solid' && c.x === x && c.y === y && c.z === z)
      if (solidCell?.tags?.includes(SUSPENDED_CEILING)) {
        adoptPickedSuspendedCeiling(hit.cell)
        return
      }
      const face = dominantFace(hit.normal)
      if (hit.groundFace) {
        if (!groundFacePresent(st.station, hit.groundFace)) return
        const finish = groundFaceFinish(st.station, hit.groundFace)
        adoptPickedFace(hit.cell, finish)
        return
      }
      const gfField = z === GROUND_Z && (face === 'top' || face === 'bottom')
        ? buildGroundFaceField(st.station.cells, st.station.modules, st.station.floors, st.station.levelBase, st.station.storeyHeight)
        : null
      if (!facePresent(this.ctx.solids(), this.ctx.thins(), x, y, z, face, undefined, this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField)) return
      const finish = faceFinish(st.station.cells, x, y, z, face)
      // A face is a pick like any other — it hands the tool and the brush over —
      // so it notes the state it stands on for Esc as well.
      adoptPickedFace(hit.cell, finish)
    }
  }

  onMove(info: PointerInfo): void {
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene) return
    if (!hit) {
      scene.setHoverHighlight?.(null)
      scene.setModulePreview(null)
      scene.setGhost?.([], 'remove')
      scene.setCursor(null)
      return
    }
    // Outline the actual equipment under the pointer so the pick target is clear.
    const pickedId = this.pickModuleAt(info)
    if (pickedId) {
      const picked = useStore.getState().station.modules.find((m) => m.id === pickedId)
      scene.setHoverHighlight?.(null)
      scene.setModulePreview(picked ?? null, false, 0x168cff)
      scene.setGhost?.([], 'remove')
      scene.setCursor(null)
      return
    }
    scene.setHoverHighlight?.(null)
    scene.setModulePreview(null)
    if (hit.solid) {
      // Highlight the hovered block/wall itself instead of projecting a flat horizontal
      // placement ring onto the adjacent air cell (`hit.place`).
      scene.setGhost?.([hit.cell], 'remove', 0x168cff)
      scene.setCursor(null)
    } else {
      scene.setGhost?.([], 'remove')
      scene.setCursor(hit.cell, true)
    }
  }

  // The pick commits on press; the release owns nothing.
  onUp(_info: PointerInfo): void {}
}
