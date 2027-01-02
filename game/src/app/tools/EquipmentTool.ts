import { moduleAim } from './moduleAim.ts'
import { effectiveModuleAlign, resolveToolModuleAlign, resolveToolModuleSpanAlign } from '../../sim/moduleAlign.ts'
import { DeleteTool } from './DeleteTool.ts'
import { RoadTool } from './RoadTool.ts'
import { getLanguage, msg } from '../../sim/i18n.ts'
// The 设备 (equipment) tool: press to place the chosen module — fence runs drag
// out like walls, lifts extend in-column, stairs place as complete flights, billboards
// autoface their wall. Moved verbatim from app/Viewport.tsx (GAME-SPEC §5–§6).

import {
  addEquipment,
  cellKey,
  createModule,
  extendLift,
  facilityAt,
  fenceRotForLine,
  nextExitName,
  nextModuleId,
  randomAdSlug,
  removeModule,
} from '../../build/model.ts'
import { railModuleAtPlatform, makeBridge, freeTunnelEnd, trackBlockNotice, trackBlockReason, trackColliders, commitTrack } from '../../build/rail.ts'
import { bridgePillarCandidates } from '../../build/model/BridgePillars.ts'
import { edgeCells, normRot, rotateLocal } from '../../sim/track.ts'
import { axisAddress, moduleAxisDegrees, axisTile, orientedModuleAnchor } from '../../sim/blockAxis.ts'
import { isPsdEndCoverAt, snapPsdEnd, snapPsdEndCover } from '../../sim/psdEnds.ts'
import { extendedPillar } from '../../sim/structures.ts'
import { escalatorLengthSpec, escalatorModule } from '../../sim/escalators.ts'
import { walkwayModule } from '../../sim/walkways.ts'
import { RAMP_LENGTH_DEFAULT, stairLengthSpec, type RampLength, type RampLengthSpec } from '../../sim/rampLengths.ts'
import { STAIR_WIDTH_NARROW } from '../../sim/stairs.ts'
import { acceptsLiftBay, exitFloorAt, exitForAttachedLift, exitLiftBayHeight, exitRunSnap, isExitHeadHouse, isSnapRamp, snapExitToRamp, snapLiftToExitBay, sortedExits } from '../../sim/exits.ts'
import { isOutdoorSurfacePalette } from '../../sim/outdoorSurfaces.ts'
import { isForestBrushPalette } from '../../sim/forestBrush.ts'
import { isParkingLotType } from '../../sim/parkingLot.ts'
import { glassModuleSpec, glassStandsOnFloor } from '../../sim/glassPanels.ts'
import { liftExtendedDown, liftExtendedUp, liftModule, type LiftModule } from '../../sim/lifts.ts'
import {
  autofaceWallMount,
  calligraphyOnPillar,
  aimBracketSign,
  aimWallMountedFace,
  blockerLabels,
  curtainStackHostCells,
  curtainStackHostTopZ,
  equipmentReason,
  equipmentRefusalNotice,
  isCeilingHung,
  isCurtainStackHost,
  isFloorCurtain,
  isWallMounted,
  wallDecorAnchorZ,
  liftAt,
  moduleFloorOk,
  pillarAt,
  placementColliders,
  glassCells,
  snapCurtainToStack,
  moduleFootprint,
  snapDoorToCurtain,
  reconcileCeilingModule,
  wallFaceOf,
  wallSide,
  type EquipmentRefusal,
} from '../../sim/placement.ts'
import { firstAuthoredCell } from '../../sim/solidCellIndex.ts'
import { checkModulePlacements } from '../../build/validation.ts'
import type { Module } from '../../sim/types.ts'
import { isCounterType } from '../store/catalog.ts'
import { isDecorType, isDualSurfaceType, isFenceType, isStairType, isWallMountedType, signModuleWithPreview, supportsLinePlacement, useStore } from '../store.ts'
import { straightLineCells } from './geometry/cells.ts'
import { hasDefinedAxisDirection, lineAnchorCount, lineAnchors, lineAxis, lineAxisAlignedRotation, lineRunRotation, lineSpan, lineStep, type LineCell } from './geometry/linePlacement.ts'
import { isLineDeletable } from '../../sim/lineDeletion.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { TactileTool } from './TactileTool.ts'
import { TileEquipmentTool } from './TileEquipmentTool.ts'
import { ForestTool } from './ForestTool.ts'
import { ParkingLotTool } from './ParkingLotTool.ts'
import { snapBoardingMark, snapFloorMarkRun } from '../../sim/floorDecor.ts'
import { ToolController } from './ToolController.ts'
import type { AreaDrag, HoverTile, PointerInfo } from './ToolContext.ts'
import { deletionTarget } from './deletionTarget.ts'
import { canPlaceWithoutFloorHit } from './placementInput.ts'
import { snapSignToBooth } from '../../sim/boothSigns.ts'
import { tvBackToBack } from '../../sim/tvs.ts'
import { boothSignAim, boothSignHitOf } from './boothSignHit.ts'

/** Rotation whose local back points from the stand cell to the hit block. */
function wallRotationForSide(dx: number, dy: number): number | null {
  if (dx === 0 && dy === -1) return 0
  if (dx === 1 && dy === 0) return 1
  if (dx === 0 && dy === 1) return 2
  if (dx === -1 && dy === 0) return 3
  return null
}

function isHeadHouseExitType(type: string): boolean {
  return type === 'exit' || type.startsWith('exit-covered-') || type.startsWith('exit-uncovered-')
}

/** The immutable station document the shared placement verdict reads. */
type StationDoc = ReturnType<typeof useStore.getState>['station']

export class EquipmentTool extends ToolController {
  readonly tool = 'module' as const

  /**
   * The booth this event's pointer picked, for the 墙面指示牌 snap. Resolved once per
   * event beside the hit (`boothSignAim`), so the ghost and the click snap to the
   * booth the player can see even when the ray's own surface point falls just past
   * its footprint — and aiming at a board already bolted to a booth keeps meaning
   * that booth. Null for every other piece.
   */
  private signBoothId: string | null = null

  onDown(info: PointerInfo): void {
    if (useStore.getState().moduleType === 'road' || this.ctx.drag.current?.road) { new RoadTool(this.ctx).onDown(info); return }
    if (useStore.getState().moduleType.startsWith('tactile-')) { new TactileTool(this.ctx).onDown(info); return }
    if (isForestBrushPalette(useStore.getState().moduleType) || this.ctx.drag.current?.forest) { new ForestTool(this.ctx).onDown(info); return }
    if (isParkingLotType(useStore.getState().moduleType) || this.ctx.drag.current?.parkingLot) { new ParkingLotTool(this.ctx).onDown(info); return }
    if ((useStore.getState().moduleType.startsWith('roof') || useStore.getState().moduleType === 'stair-block' || isOutdoorSurfacePalette(useStore.getState().moduleType))) { new TileEquipmentTool(this.ctx).onDown(info); return }
    const scene = this.ctx.scene()
    if (!scene) return
    const signAim = useStore.getState().moduleType === 'sign-wall'
      ? boothSignAim(scene, useStore.getState().station.modules, info.clientX, info.clientY)
      : undefined
    this.signBoothId = signAim?.booth.id ?? null
    const hit = useStore.getState().moduleType === 'bridge'
      ? this.bridgePointerHit(info)
      : signAim
      ? boothSignHitOf(signAim)
      : info.hit
    const st = useStore.getState()
    // Resolve the drawn target once for this press. A direct PSD pick applies a
    // cover to its whole run; a floor hit stays a one-tile placement.
    const pickedCoverId = info.button !== 2 && st.moduleType === 'psd-end-cover'
      ? this.ctx.pickModule(info.clientX, info.clientY, true)
      : null
    const pickedCoverTarget = pickedCoverId
      ? st.station.modules.find((m) => m.id === pickedCoverId)
      : undefined
    if ((pickedCoverTarget?.type === 'platform-edge' || pickedCoverTarget?.type === 'psd-end') && !hit) {
      const [x, y, z] = pickedCoverTarget.type === 'platform-edge'
        ? edgeCells(pickedCoverTarget)[0] ?? [pickedCoverTarget.x, pickedCoverTarget.y, pickedCoverTarget.z]
        : [pickedCoverTarget.x, pickedCoverTarget.y, pickedCoverTarget.z]
      this.placeModule([x, y, z], [x, y, z], false, st.moduleType, undefined, undefined, pickedCoverTarget)
      return
    }
    const pickedRamp = isHeadHouseExitType(st.moduleType) ? this.pickSnapRamp(info) : undefined
    if (info.button !== 2 && !hit && pickedRamp) {
      const upper = pickedRamp.from.z >= pickedRamp.to.z ? pickedRamp.from : pickedRamp.to
      this.placeModule([upper.x, upper.y, upper.z], [upper.x, upper.y, upper.z], false, st.moduleType, undefined, pickedRamp)
      return
    }
    if (!hit) {
      if (info.button === 2) {
        const pickedId = this.pickModuleAt(info)
        const picked = st.station.modules.find(m => m.id === pickedId)
        if (picked?.type === 'shelf' || picked?.type === 'checkout') this.removePlacedModule(picked)
      }
      return
    }
    if (st.moduleType === 'bridge') {
      const src = railModuleAtPlatform(st.station, ...hit.cell) ?? railModuleAtPlatform(st.station, ...hit.place)
      if (!src) { st.setNotice(msg('select_existing_track_first_the_bridge_connects_to_its_end')); return }
      if (info.button === 2) { st.removeRail(src.id); return }
      const bridge = makeBridge(src, freeTunnelEnd(st.station, src, hit.cell), st.bridgeLength, nextModuleId(st.station.modules, 'track'), st.bridgeRailing, st.bridgeCatenaryStyle, st.bridgeStopper, st.trackBed)
      const next = commitTrack(st.station, bridge)
      if (next === st.station) {
        const block = trackBlockReason(st.station, bridge)
        const colliders = trackColliders(st.station, bridge)
        st.setNotice(
          block
            ? trackBlockNotice(st.station, bridge, block)
            : colliders.length > 0
              ? msg('cannot_place_bridge_blocked_by_value', blockerLabels(colliders))
              : msg('cannot_place_bridge_check_its_height_and_obstacles_along_the_rou'),
        )
        return
      }
      st.commit(next)
      return
    }
    if (st.moduleType.startsWith('pillar')) {
      const old = pillarAt(st.station.modules, ...hit.cell, st.station.levelBase, st.station.storeyHeight)
      if (old && info.button !== 2) {
        const grown = extendedPillar(old, st.pillarLength)
        const others = st.station.modules.filter((m) => m.id !== old.id)
        const colliders = placementColliders(others, grown, st.station.cells)
        const refusal = equipmentReason(st.station.cells, others, grown, true)
        if (refusal) {
          st.setNotice(equipmentRefusalNotice(refusal, colliders))
          scene.setCollisionHighlight(colliders.length > 0 ? colliders.map((m) => m.id) : null)
          return
        }
        st.commit({ ...st.station, modules: st.station.modules.map((m) => m.id === old.id ? grown : m) })
        return
      }
    }
    // A fence (围栏) drags out a run like the 墙 tool: press to anchor, drag
    // for a straight 90° line whose panels follow the drag direction, release
    // to lay one panel per cell. A quick tap stays a single panel with the R
    // rotation. Right-drag lifts the run back out, one panel at a time.
    if (isFenceType(st.moduleType) || st.moduleType === 'court-divider') {
      const mode: 'add' | 'remove' = info.button === 2 ? 'remove' : 'add'
      // A fence stands on floor like any equipment: pressing void is a `floor`
      // refusal, not a silent no-op.
      if (mode === 'add' && !hit.solid) {
        st.setNotice(equipmentRefusalNotice('floor'))
        return
      }
      info.preventDefault()
      const pointed = mode === 'remove'
        ? this.visibleModule(deletionTarget(st.station.modules, this.pickModuleAt(info), hit.cell, this.facing(), st.station.levelBase, st.station.storeyHeight, hit.solid ? hit.normal : undefined))
        : undefined
      const anchor: [number, number, number] = mode === 'remove' && pointed && this.runModuleAt(pointed, pointed.x, pointed.y, pointed.z)
        ? [pointed.x, pointed.y, pointed.z]
        : (mode === 'add' && st.buildAxis && hit.point ? axisTile(st.buildAxis, hit.point[0], hit.point[1], hit.cell[2]) : hit.cell)
      this.ctx.drag.current = {
        active: true,
        button: info.button,
        mode,
        anchor,
        z: anchor[2],
        shift: false,
        fence: true,
        eraseAxis: pointed ? moduleAxisDegrees(pointed) : st.buildAxis,
        sx: info.clientX,
        sy: info.clientY,
        downTime: performance.now(),
      }
      if (mode === 'add') {
        const { mods, blockedCells, colliderIds } = this.fenceRunPreview([anchor], st.moduleRot)
        scene.setGhost([], 'add', undefined, undefined, blockedCells, st.buildAxis)
        scene.setModulePreview(null)
        scene.setFencePreview(mods)
        scene.setCollisionHighlight(colliderIds.length ? colliderIds : null)
        scene.setCursor(anchor, blockedCells.length === 0)
      } else {
        const mods = st.station.modules.filter((m) => this.runModuleAt(m, ...anchor) && moduleAxisDegrees(m) === this.ctx.drag.current?.eraseAxis && this.visibleModule(m) !== undefined)
        scene.setFencePreview(null)
        scene.setCollisionHighlight(null)
        scene.setModulePreview(mods.length ? mods : null, true)
        scene.setGhost([], 'remove')
        scene.setCursor(null)
      }
      return
    }
    // 电梯 / 扶梯 / 自动步道: right-click/drag reuses DeleteTool's same-family
    // sweep (and single-click outer lift extension trim), so a bank can be
    // swept down in one commit without switching to B.
    if (info.button === 2 && (st.moduleType === 'lift' || st.moduleType === 'escalator' || st.moduleType === 'walkway')) {
      if (new DeleteTool(this.ctx).beginModuleSweep(info)) return
      this.bulldoze(hit.cell, hit.place, this.facing(), hit.solid ? hit.normal : undefined)
      return
    }
    // 电梯 is special: clicking any cell of an existing shaft extends it, even
    // where that level has no floor (a shaft may run past a floorless storey).
    // A fresh lift still needs solid floor under its 2 × 2 footprint, which
    // `placeLift` checks.
    if (st.moduleType === 'lift') {
      this.placeLift(hit)
      return
    }
    // Every loose 装饰 / 设备 piece lays a line: press, drag along one axis and
    // release to place the row at the rail's 间隔. Right-drag lifts the same row
    // back out (a quick right click still removes just the pointed piece).
    if ((supportsLinePlacement(st.moduleType) || st.moduleType === 'sign-bracket' || st.moduleType === 'psd-end-cover') && info.button === 2) {
      this.beginLineRemove(info, hit)
      return
    }
    if (info.button === 2) {
      // Use the drawn module under the pointer first. Wall/ceiling fixtures and
      // tall equipment often sit above a void, wall, or rail cell, where the
      // grid cell alone can identify the wrong object (or none at all).
      if (isDecorType(st.moduleType)) {
        const roadFixture = this.pickRoadFixtureAt(info)
        if (roadFixture && (this.ctx.scene()?.isModuleVisible?.(roadFixture.roadId) ?? true)) {
          this.removeRoadFixtureHit(roadFixture)
          return
        }
        const pointed = deletionTarget(st.station.modules, this.pickModuleAt(info), hit.cell, this.facing(), st.station.levelBase, st.station.storeyHeight, hit.solid ? hit.normal : undefined)
        if (pointed?.type === 'parked-vehicle' && new DeleteTool(this.ctx).beginModuleSweep(info, pointed)) return
        if (pointed && pointed.type !== 'shop' && pointed.type !== 'booth' && pointed.type !== 'retail') {
          this.removePlacedModule(pointed)
          return
        }
        const room = facilityAt(st.station, hit.cell[0], hit.cell[1], hit.cell[2])
        st.setNotice(room ? msg('remove_shelves_one_at_a_time_point_at_a_shelf_and_right_click') : msg('no_decoration_to_remove_here'))
        return
      }
      const roadFixture = this.pickRoadFixtureAt(info)
      if (roadFixture && (this.ctx.scene()?.isModuleVisible?.(roadFixture.roadId) ?? true)) {
        this.removeRoadFixtureHit(roadFixture)
        return
      }
      const pointed = deletionTarget(st.station.modules, this.pickModuleAt(info), hit.cell, this.facing(), st.station.levelBase, st.station.storeyHeight, hit.solid ? hit.normal : undefined)
      if (pointed?.type === 'parked-vehicle' && new DeleteTool(this.ctx).beginModuleSweep(info, pointed)) return
      if (pointed) {
        this.removePlacedModule(pointed)
        return
      }
      this.bulldoze(hit.cell, hit.place, this.facing(), hit.solid ? hit.normal : undefined)
      return
    }
    // An exit can be placed by picking the stair/escalator it should enclose;
    // the ramp's upper landing supplies the bay position and orientation.
    const targetRamp = pickedRamp
    if (targetRamp) {
      this.placeModule(hit.cell, hit.place, hit.solid, st.moduleType, [hit.point[0], hit.point[1], hit.point[2]], targetRamp)
      return
    }
    // Wall/ceiling mounts are placed from their backing surface, so the pointer
    // may be in open air even though the hover has resolved a valid wall or slab.
    // Let their placement checks decide; floor-standing equipment still needs
    // an actual solid floor hit — and a press on void says so instead of
    // dropping the click in silence.
    const directCoverPick = pickedCoverTarget?.type === 'platform-edge' || pickedCoverTarget?.type === 'psd-end'
    if (!hit.solid && !directCoverPick && !canPlaceWithoutFloorHit(st.moduleType)) {
      st.setNotice(equipmentRefusalNotice('floor'))
      return
    }
    // A loose 装饰 / 设备 piece is deferred to release so a drag can lay its line:
    // the click is still one piece, and the whole row is one commit (one undo).
    if (supportsLinePlacement(st.moduleType)) {
      this.beginLineAdd(info, hit)
      return
    }
    this.placeModule(hit.cell, hit.place, hit.solid, st.moduleType, [hit.point[0], hit.point[1], hit.point[2]], undefined, pickedCoverTarget ?? st.station.modules.find(m => m.id === hit.moduleId))
  }

  onMove(info: PointerInfo): void {
    if (this.ctx.drag.current?.modules !== undefined) { new DeleteTool(this.ctx).onMove(info); return }
    if (useStore.getState().moduleType === 'road' || this.ctx.drag.current?.road) { new RoadTool(this.ctx).onMove(info); return }
    if (useStore.getState().moduleType.startsWith('tactile-') || this.ctx.drag.current?.tactile) { new TactileTool(this.ctx).onMove(info); return }
    if (isForestBrushPalette(useStore.getState().moduleType) || this.ctx.drag.current?.forest) { new ForestTool(this.ctx).onMove(info); return }
    if (isParkingLotType(useStore.getState().moduleType) || this.ctx.drag.current?.parkingLot) { new ParkingLotTool(this.ctx).onMove(info); return }
    if ((useStore.getState().moduleType.startsWith('roof') || useStore.getState().moduleType === 'stair-block' || isOutdoorSurfacePalette(useStore.getState().moduleType)) || this.ctx.drag.current?.roof) { new TileEquipmentTool(this.ctx).onMove(info); return }
    const scene = this.ctx.scene()
    if (!scene) return
    const signAim = useStore.getState().moduleType === 'sign-wall'
      ? boothSignAim(scene, useStore.getState().station.modules, info.clientX, info.clientY)
      : undefined
    this.signBoothId = signAim?.booth.id ?? null
    const hit = useStore.getState().moduleType === 'bridge'
      ? this.bridgePointerHit(info)
      : signAim
      ? boothSignHitOf(signAim)
      : info.hit
    const activeDrag = this.ctx.drag.current
    if (activeDrag?.decorLine) { this.moveLine(info, activeDrag, hit); return }
    const st = useStore.getState()
    const pickedCoverId = st.moduleType === 'psd-end-cover'
      ? this.ctx.pickModule(info.clientX, info.clientY, true)
      : null
    if (!hit) {
      const coverTarget = pickedCoverId ? st.station.modules.find((m) => m.id === pickedCoverId) : undefined
      if (coverTarget?.type === 'platform-edge' || coverTarget?.type === 'psd-end') {
        this.ctx.hover.current = {
          cell: [coverTarget.x, coverTarget.y, coverTarget.z],
          place: [coverTarget.x, coverTarget.y, coverTarget.z],
          solid: false,
          moduleId: coverTarget.id,
        }
        this.refreshHover()
        return
      }
      const targetRamp = isHeadHouseExitType(st.moduleType) ? this.pickSnapRamp(info) : undefined
      if (targetRamp) {
        const upper = targetRamp.from.z >= targetRamp.to.z ? targetRamp.from : targetRamp.to
        this.ctx.hover.current = {
          cell: [upper.x, upper.y, upper.z],
          place: [upper.x, upper.y, upper.z],
          solid: false,
          moduleId: targetRamp.id,
        }
        this.refreshHover()
      } else {
        this.ctx.hover.current = null
        scene.setModulePreview(null)
        scene.setCursor(null)
        scene.setCollisionHighlight(null)
      }
      return
    }
    // An in-progress fence drag previews the straight run the release would
    // lay — one panel per cell, snapped to the dominant axis like the wall —
    // as real translucent fence models, with the existing runs rebuilt so an
    // end you drag up to loses its cap live.
    const d = this.ctx.drag.current
    if (d?.active && d.fence) {
      const axis = d.mode === 'add' ? st.buildAxis : d.eraseAxis ?? 0
      const target: [number, number, number] = axis && hit.point
        ? axisTile(axis, hit.point[0], hit.point[1], d.z)
        : [hit.cell[0], hit.cell[1], d.z]
      // Only a deliberate press becomes an add run; right-drag erase starts on move
      // (matching DeleteTool's sweep and TactileTool's erase).
      const dragging = (d.mode === 'remove' || performance.now() - d.downTime >= LONG_PRESS_MS) && isMoved(d, info)
      const cursor = dragging ? target : d.anchor
      if (d.mode === 'add') {
        const step = this.fenceLineStep(st.moduleType)
        const aLocal = axis ? axisAddress(axis, d.anchor, true) : d.anchor
        const bLocal = axis ? axisAddress(axis, target, true) : target
        const anchors = dragging ? lineAnchors(aLocal, bLocal, step).map(c => axis ? axisAddress(axis, c) : c) : [d.anchor]
        const count = anchors.length
        const over = this.multiPlace.check(count)
        scene.setCursor(cursor, !over)
        const lineKey = [...d.anchor, ...target, d.z, st.moduleType, st.moduleRot, st.lineSpacing, axis, st.stationEpoch].join(':')
        if (over) {
          // Count first, then build the red run on the shared 50 ms cadence.
          // The accepted fence preview is cleared immediately so the
          // player never reads a shorter run as the one about to be laid.
          this.multiPlace.deferRefusal(scene, lineKey, () => {
            if (this.ctx.drag.current !== d) return
            const sceneNow = this.ctx.scene()
            if (!sceneNow) return
            this.multiPlace.refuse(sceneNow, anchors, cursor)
          })
          return
        }
        this.multiPlace.setNotice(false)
        if (count > 1) {
          this.multiPlace.deferPreview(scene, lineKey, () => {
            if (this.ctx.drag.current !== d) return
            const rot = this.fenceRunRotation(anchors)
            const { mods, blockedCells, colliderIds } = this.fenceRunPreview(anchors, rot)
            const sceneNow = this.ctx.scene()
            sceneNow?.setGhost([], 'add', undefined, undefined, blockedCells, axis)
            sceneNow?.setFencePreview(mods)
            sceneNow?.setCollisionHighlight(colliderIds.length ? colliderIds : null)
            sceneNow?.setCursor(anchors[anchors.length - 1] ?? cursor, blockedCells.length === 0)
          })
          return
        }
        this.cancelPreview()
        const rot = this.fenceRunRotation(anchors)
        const { mods, blockedCells, colliderIds } = this.fenceRunPreview(anchors, rot)
        scene.setGhost([], 'add', undefined, undefined, blockedCells, axis)
        scene.setModulePreview(null)
        scene.setFencePreview(mods)
        scene.setCollisionHighlight(colliderIds.length ? colliderIds : null)
        scene.setCursor(d.anchor, blockedCells.length === 0)
      } else {
        // Preview exactly the fence panels the release would lift, matching DeleteTool (B).
        const line = dragging ? straightLineCells(d.anchor, target, d.z, axis) : [d.anchor]
        const seen = new Set<string>()
        const mods: Module[] = []
        for (const [x, y, z] of line) {
          const mod = st.station.modules.find((m) => moduleAxisDegrees(m) === axis && this.runModuleAt(m, x, y, z) && this.visibleModule(m) !== undefined)
          if (!mod || seen.has(mod.id)) continue
          seen.add(mod.id)
          mods.push(mod)
        }
        scene.setFencePreview(null)
        scene.setCollisionHighlight(null)
        scene.setModulePreview(mods.length ? mods : null, true)
        scene.setGhost([], 'remove')
        scene.setCursor(null)
      }
      return
    }
    // Equipment stands on the floor block under the pointer, so the highlight
    // snaps to that tile instead of floating a metre above it, and a
    // translucent copy of the module shows exactly what the click will place.
    // Bare void and a clash with existing equipment both flag red.
    scene.setFencePreview(null)
    this.ctx.hover.current = {
      cell: hit.cell,
      place: hit.place,
      solid: hit.solid,
      moduleId: st.moduleType === 'psd-end-cover'
        ? pickedCoverId
        : isHeadHouseExitType(st.moduleType) ? this.pickSnapRamp(info)?.id ?? null : hit.moduleId ?? null,
      point: [hit.point[0], hit.point[1], hit.point[2]],
      exitLiftId: hit.exitLiftId,
    }
    this.refreshHover()
  }

  onUp(info: PointerInfo): void {
    this.cancelPreview()
    if (this.ctx.drag.current?.modules !== undefined) { new DeleteTool(this.ctx).onUp(info); return }
    if (useStore.getState().moduleType === 'road' || this.ctx.drag.current?.road) { new RoadTool(this.ctx).onUp(info); return }
    if (this.ctx.drag.current?.tactile) { new TactileTool(this.ctx).onUp(info); return }
    if (this.ctx.drag.current?.forest) { new ForestTool(this.ctx).onUp(info); return }
    if (this.ctx.drag.current?.parkingLot) { new ParkingLotTool(this.ctx).onUp(info); return }
    if (this.ctx.drag.current?.roof) { new TileEquipmentTool(this.ctx).onUp(info); return }
    if (this.ctx.drag.current?.decorLine) { this.finishLine(info); return }
    // The viewport routes only 围栏 runs here; any other drag release belongs
    // to its own tool. A fence run lays (or lifts) one panel per cell.
    const d = this.ctx.drag.current
    this.ctx.drag.current = null
    const scene = this.ctx.scene()
    if (!scene || !d?.active) return
    scene.setGhost([], 'add')
    scene.setModulePreview(null)
    scene.setFencePreview(null)
    scene.setCollisionHighlight(null)
    const hit = info.hit
    const rect = (d.mode === 'remove' || performance.now() - d.downTime >= LONG_PRESS_MS) && isMoved(d, info)
    const st = useStore.getState()
    // A 围栏 drag lays one panel per cell (or one every 间隔 + 1 cells) along a
    // straight axis-aligned run; a quick press is one panel with the R rotation.
    // The run's panels follow the drag direction, and the right drag lifts the
    // same run back out — every cell it crosses, whatever spacing it was laid at.
    const axis = d.mode === 'add' ? st.buildAxis : d.eraseAxis ?? 0
    const lineTarget: [number, number, number] = hit
      ? (axis && hit.point ? axisTile(axis, hit.point[0], hit.point[1], d.z) : [hit.cell[0], hit.cell[1], d.z])
      : d.anchor
    const step = this.fenceLineStep(st.moduleType)
    const aLocal = axis ? axisAddress(axis, d.anchor, true) : d.anchor
    const bLocal = axis ? axisAddress(axis, lineTarget, true) : lineTarget
    const anchors = rect ? lineAnchors(aLocal, bLocal, step).map(c => axis ? axisAddress(axis, c) : c) : [d.anchor]
    // Count the run before allocating its cells. An over-budget fence is
    // refused whole: no panel on the line is laid and nothing is clipped.
    if (d.mode === 'add' && anchors.length > this.multiPlace.limit) {
      this.multiPlace.setNotice(true)
      return
    }
    if (d.mode === 'add') this.multiPlace.setNotice(false)
    const line = rect ? straightLineCells(d.anchor, lineTarget, d.z, axis) : [d.anchor]
    if (d.mode === 'add') {
      // The panel follows the run's own span. Using the run cells (not the
      // press cell against the sorted end) keeps a run laid toward −x/−y from
      // turning crosswise; a single cell keeps the R rotation.
      const rot = this.fenceRunRotation(anchors)
      let next = st.station
      let placed = 0
      let blocked = 0
      // Why the first refused cell was refused, so the notice names it instead of
      // leaving the player to guess which rule fired (a void cell, a rail bed, or
      // the piece already holding the space — a staircase's treads included).
      let why = ''
      const seen = new Set<string>()
      for (const [x, y, z] of anchors) {
        const k = cellKey(x, y, z)
        if (seen.has(k)) continue
        seen.add(k)
        const raw = createModule(st.moduleType, x, y, z, nextModuleId(next.modules, 'fence'), rot, undefined, 'up', 'lane', [], undefined, { moduleAlign: resolveToolModuleAlign(st.moduleType, st.moduleAlign) })
        if (!raw) continue
        const mod = axis ? { ...raw, ...orientedModuleAnchor(x, y, axis) } : raw
        // A fence stands on floor like any equipment, and is refused by the one
        // verdict every other piece answers to (`equipmentReason`), which already
        // says "no floor here" as `floor`.
        const refusal = equipmentReason(next.cells, next.modules, mod)
        if (refusal !== '') {
          blocked++
          why ||= equipmentRefusalNotice(refusal, placementColliders(next.modules, mod, next.cells))
          continue
        }
        next = addEquipment(next, mod)
        placed++
      }
      if (placed > 0) st.commit(next)
      if (blocked > 0) {
        st.setNotice(
          placed > 0
            ? msg('placed_value_fence_sections_value_cells_blockedvalue', placed, blocked, why ? `（${why}）` : '')
            : msg('cannot_place_a_fence_here_value', why || msg('choose_another_location')),
        )
      }
    } else {
      const seen = new Set<string>()
      let next = st.station
      let removed = 0
      for (const [x, y, z] of line) {
        const mod = next.modules.find((m) => moduleAxisDegrees(m) === axis && this.runModuleAt(m, x, y, z) && this.visibleModule(m) !== undefined)
        if (!mod || seen.has(mod.id)) continue
        seen.add(mod.id)
        next = removeModule(next, mod.id)
        removed++
      }
      if (removed > 0) {
        st.commit(next)
        st.select(null)
        st.setNotice(msg('removed_value_fence_sections', removed))
      } else {
        st.setNotice(msg('no_fence_to_remove_here'))
      }
    }
  }

  // ---------------------------------------------------------------- line runs

  /**
   * Start the deferred line gesture for a loose 装饰 / 设备 piece. The click no
   * longer commits on the press: a release without a drag still places exactly
   * one piece, while a press-and-drag lays the row at the armed 间隔 — and
   * because the whole row is built on release, it is one commit and one undo.
   *
   * A **touch tap** never receives a release in this viewport, so touch keeps
   * the old press-to-place behaviour (one piece) instead of waiting for an up
   * that will not arrive.
   */
  private beginLineAdd(info: PointerInfo, hit: NonNullable<PointerInfo['hit']>): void {
    const st = useStore.getState()
    if (info.pointerType === 'touch') {
      this.placeModule(hit.cell, hit.place, hit.solid, st.moduleType, [hit.point[0], hit.point[1], hit.point[2]], undefined, st.station.modules.find((mod) => mod.id === hit.moduleId))
      return
    }
    let anchor = moduleAim(st.station, st.moduleType, {
      cell: hit.cell,
      place: hit.place,
      solid: hit.solid,
      point: [hit.point[0], hit.point[1], hit.point[2]],
    }, { calligraphyAxis: st.calligraphyAxis })
    const wallFace = hit.cell[0] !== hit.place[0] || hit.cell[1] !== hit.place[1]
    const lineWall = (isWallMountedType(st.moduleType) || (isDualSurfaceType(st.moduleType) && hit.solid)) && wallFace
      ? this.lineWallAim(st.moduleType, anchor, st.moduleRot, hit.cell[2], hit.cell, hit.place, hit.point)
      : undefined
    if (st.buildAxis && !lineWall && !isWallMountedType(st.moduleType) && hit.point) {
      anchor = axisTile(st.buildAxis, hit.point[0], hit.point[1], anchor[2])
    }
    const directHost = hit.moduleId ? st.station.modules.find((m) => m.id === hit.moduleId) : undefined
    let lineStackRot: number | undefined
    let lineStackAlign: AreaDrag['lineStackAlign']
    if (st.moduleType === 'curtain-wall' && isCurtainStackHost(directHost)) {
      const probe = this.buildPlacementModule(st.moduleType, anchor, 'line-stack-probe', undefined, directHost)
      if (probe && isFloorCurtain(probe)) {
        lineStackRot = normRot(probe.rot)
        lineStackAlign = effectiveModuleAlign(probe)
        const pw = probe.w > 0 ? probe.w : st.curtainWidth
        const [ox, oy] = rotateLocal(probe.rot, Math.floor((pw - 1) / 2), 0)
        anchor = [probe.x + ox, probe.y + oy, probe.z]
      }
    }
    info.preventDefault()
    this.ctx.drag.current = {
      active: true,
      button: info.button,
      mode: 'add',
      anchor,
      z: anchor[2],
      shift: false,
      decorLine: true,
      lineType: st.moduleType,
      lineDrag: false,
      lineWall,
      lineStackRot,
      lineStackAlign,
      lineLastModuleRot: st.moduleRot,
      linePress: [hit.cell[0], hit.cell[1], hit.cell[2]],
      lineTarget: anchor,
      lineHit: hit.place && hit.point ? {
        cell: [hit.cell[0], hit.cell[1], hit.cell[2]],
        place: [hit.place[0], hit.place[1], hit.place[2]],
        solid: hit.solid,
        ...(hit.normal ? { normal: [hit.normal[0], hit.normal[1], hit.normal[2]] as [number, number, number] } : {}),
        point: [hit.point[0], hit.point[1], hit.point[2]],
        ...(hit.moduleId ? { moduleId: hit.moduleId } : {}),
      } : undefined,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    // Until the press becomes a drag, the piece keeps the hover ghost the player
    // was already reading — the same aim, snap and course the click will use.
    this.ctx.hover.current = {
      cell: hit.cell,
      place: hit.place,
      solid: hit.solid,
      moduleId: hit.moduleId ?? null,
      point: [hit.point[0], hit.point[1], hit.point[2]],
    }
    this.refreshHover()
  }

  /**
   * Start a right-drag line delete. A quick right click removes the pointed
   * piece (as it always has); a drag lifts every loose 装饰 / 设备 piece whose
   * footprint crosses the line, whatever 间隔 it was laid at, in one commit.
   *
   * Pieces that own their own teardown (a room, a rail, a structure) keep their
   * single delete: the row never silently folds a 商店's walls or a 楼梯's
   * carved opening into a sweep.
   */
  /**
   * Start a straight-line delete for loose equipment/decor (`isLineDeletable`),
   * shared by both right-drag delete in `EquipmentTool` and the `DeleteTool (B)`
   * so both execute the exact same preview, target resolution, and commit.
   */
  beginDeleteLine(info: PointerInfo, hit: NonNullable<PointerInfo['hit']>, pointed: Module): void {
    this.startLineRemove(info, hit, pointed)
  }

  private beginLineRemove(info: PointerInfo, hit: NonNullable<PointerInfo['hit']>): void {
    const st = useStore.getState()
    const scene = this.ctx.scene()
    if (!scene) return
    const pointed = this.visibleModule(deletionTarget(st.station.modules, this.pickModuleAt(info), hit.cell, this.facing(), st.station.levelBase, st.station.storeyHeight, hit.solid ? hit.normal : undefined))
    if (pointed && (pointed.type === 'shop' || pointed.type === 'booth' || pointed.type === 'retail')) {
      // A room is not a loose piece: the decor tool has always said to remove
      // its shelves one at a time, while the equipment tool removed the room
      // itself. Keep each tool's single-click answer here.
      if (isDecorType(st.moduleType)) {
        st.setNotice(msg('remove_shelves_one_at_a_time_point_at_a_shelf_and_right_click'))
        return
      }
      this.removePlacedModule(pointed)
      return
    }
    if (pointed && !isLineDeletable(pointed)) {
      if (pointed.type === 'parked-vehicle') {
        if (new DeleteTool(this.ctx).beginModuleSweep(info, pointed)) return
      }
      if (pointed.type === 'road') {
        const roadFixture = this.pickRoadFixtureAt(info)
        if (roadFixture && (scene.isModuleVisible?.(roadFixture.roadId) ?? true)) {
          this.removeRoadFixtureHit(roadFixture)
          return
        }
      }
      this.removePlacedModule(pointed)
      return
    }
    if (!pointed && st.moduleType.startsWith('parked-')) {
      if (new DeleteTool(this.ctx).beginModuleSweep(info, undefined, 'parked-vehicle')) return
    }
    this.startLineRemove(info, hit, pointed)
  }

  private startLineRemove(info: PointerInfo, hit: NonNullable<PointerInfo['hit']>, pointed: Module | undefined): void {
    const st = useStore.getState()
    const scene = this.ctx.scene()
    if (!scene) return
    const anchor: LineCell = pointed
      ? (moduleFootprint(pointed).some(([mx, my]) => mx === hit.cell[0] && my === hit.cell[1])
        ? [hit.cell[0], hit.cell[1], pointed.z]
        : [pointed.x, pointed.y, pointed.z])
      : [hit.cell[0], hit.cell[1], hit.cell[2]]
    info.preventDefault()
    this.ctx.drag.current = {
      active: true,
      button: info.button,
      mode: 'remove',
      anchor,
      z: anchor[2],
      shift: false,
      decorLine: true,
      linePress: [hit.cell[0], hit.cell[1], hit.cell[2]],
      lineTarget: anchor,
      lineRemoveId: pointed?.id,
      eraseAxis: pointed ? moduleAxisDegrees(pointed) : st.buildAxis,
      lineHit: hit.place && hit.point ? {
        cell: [hit.cell[0], hit.cell[1], hit.cell[2]],
        place: [hit.place[0], hit.place[1], hit.place[2]],
        solid: hit.solid,
        ...(hit.normal ? { normal: [hit.normal[0], hit.normal[1], hit.normal[2]] as [number, number, number] } : {}),
        point: [hit.point[0], hit.point[1], hit.point[2]],
        ...(hit.moduleId ? { moduleId: hit.moduleId } : {}),
      } : undefined,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    this.drawLineRemove(anchor, false)
  }

  /** The pointer cell translated into the run's own anchor row. */
  private lineTargetFrom(drag: AreaDrag, cell: readonly [number, number, number]): LineCell {
    const press = drag.linePress ?? drag.anchor
    return [cell[0] + drag.anchor[0] - press[0], cell[1] + drag.anchor[1] - press[1], drag.anchor[2]]
  }

  /** A press has become a deliberate drag; remove drags start immediately on move. */
  private lineDragging(info: PointerInfo): boolean {
    const drag = this.ctx.drag.current
    return !!drag && (drag.mode === 'remove' || performance.now() - drag.downTime >= LONG_PRESS_MS) && isMoved(drag, info)
  }

  /**
   * The wall face a row mounts on, captured at the press: the panel's own turn
   * from the first candidate and the course the pointer aimed at. A wall row
   * keeps both, so a dragged poster line does not climb or flip at every tile.
   */
  private aimsWallSurface(type: string, cell: readonly number[], place: readonly number[], solid: boolean): boolean {
    return isWallMountedType(type) || (isDualSurfaceType(type) && solid && (cell[0] !== place[0] || cell[1] !== place[1]))
  }

  private lineWallAim(
    type: string,
    anchor: LineCell,
    baseRot: number,
    course: number,
    hitCell?: readonly number[],
    hitPlace?: readonly number[],
    hitPoint?: readonly [number, number, number?],
  ): AreaDrag['lineWall'] {
    const wallCell: LineCell = hitCell ? [hitCell[0], hitCell[1], course] : [anchor[0], anchor[1], course]
    const standCell: LineCell = hitPlace ? [hitPlace[0], hitPlace[1], course] : [anchor[0], anchor[1], course]
    const near: [number, number, number] = hitPoint && hitPoint[2] !== undefined
      ? [hitPoint[0], hitPoint[1], hitPoint[2]]
      : [standCell[0] + 0.5, standCell[1] + 0.5, course + 0.5]
    const probe = hitCell
      ? [this.wallMountPlacement(wallCell, standCell, 'line-wall-probe', near, undefined, type, baseRot)].filter((m): m is Module => !!m)
      : this.buildLineModules(type, anchor, 'line-wall-probe', baseRot)
    const rot = probe[0]?.rot ?? baseRot
    const [nx, ny]: [number, number] = hitCell && hitPlace && (hitCell[0] !== hitPlace[0] || hitCell[1] !== hitPlace[1])
      ? [hitCell[0] - hitPlace[0], hitCell[1] - hitPlace[1]]
      : wallSide(rot)
    const localPoint: [number, number, number] | undefined = hitCell && hitPoint && hitPoint[2] !== undefined
      ? [hitPoint[0] - hitCell[0], hitPoint[1] - hitCell[1], hitPoint[2] - hitCell[2]]
      : undefined
    return { rot, course, normal: [nx, ny], ...(localPoint ? { localPoint } : {}) }
  }

  /**
   * One anchor's modules through the same path its single click takes: wall
   * pieces autoface their backing, hung pieces find their slab, and a floor
   * piece asks `moduleAim` for its cell. `rot` overrides R only for the run's
   * long-axis alignment; a wall mount still answers for itself.
   */
  private buildLineModules(type: string, cell: LineCell, id: string, rot?: number, wall?: AreaDrag['lineWall']): Module[] {
    const st = useStore.getState()
    // A 屏蔽端门's single click snaps to a screen corner, which is the right
    // answer for one piece but would fold every cell of a row onto the same
    // corner. The row lays plain metre-grid end panels; a click still uses the
    // snapped `placeModule` path.
    if (type === 'psd-end') {
      const mod = createModule(type, cell[0], cell[1], cell[2], id, rot)
      if (mod?.type !== 'psd-end') return []
      mod.cfg.psd = st.psdEndHeight
      return [mod]
    }
    if (isWallMountedType(type) || (isDualSurfaceType(type) && !!wall)) {
      if (wall) {
        // The line anchor is the stand cell; the wall is one step out along the
        // captured face, and the pointed course is what keeps the row at height.
        const wallCell: LineCell = [cell[0] + wall.normal[0], cell[1] + wall.normal[1], wall.course]
        const standCell: LineCell = [cell[0], cell[1], wall.course]
        const near: [number, number, number] = wall.localPoint
          ? [wallCell[0] + wall.localPoint[0], wallCell[1] + wall.localPoint[1], wallCell[2] + wall.localPoint[2]]
          : [cell[0] + 0.5, cell[1] + 0.5, wall.course + 0.5]
        const mod = this.wallMountPlacement(wallCell, standCell, id, near, undefined, type, wall.rot)
        return mod ? [mod] : []
      }
      const mod = this.wallMountPlacement(cell, [cell[0], cell[1], cell[2] + 1], id, undefined, undefined, type, rot)
      return mod ? [mod] : []
    }
    if (isCeilingHung({ type })) {
      return this.ceilingPlacement(cell, [cell[0], cell[1], cell[2] + 1], id, type, rot)
    }
    const at = moduleAim(st.station, type, { cell, place: [cell[0], cell[1], cell[2] + 1], solid: true })
    return this.buildPlacementModules(type, at, id, undefined, rot)
  }

  /**
   * Detect live R rotation changes during an active directional line drag and step
   * cleanly from the currently displayed effective rotation (so the first R press
   * always turns 90° instead of repeating an auto-aligned axis).
   */
  private syncLineManualRotation(drag: AreaDrag, moduleRot: number): void {
    if (!drag.decorLine || drag.mode === 'remove') return
    const type = drag.lineType ?? ''
    if (drag.lineLastModuleRot === undefined) {
      drag.lineLastModuleRot = moduleRot
      return
    }
    if (moduleRot === drag.lineLastModuleRot) return
    if (drag.lineDrag && !drag.lineWall && drag.lineStackRot === undefined && hasDefinedAxisDirection(type)) {
      const delta = (((moduleRot - drag.lineLastModuleRot) % 4) + 4) % 4
      const from = drag.lineManualRot ?? drag.lineLastEffectiveRot ?? drag.lineLastModuleRot
      drag.lineManualRot = (from + delta) % 4
      drag.lineLastEffectiveRot = drag.lineManualRot
    }
    drag.lineLastModuleRot = moduleRot
  }

  /**
   * The run's own rotation and pitch. Objects with defined local ±y axis directions
   * align that axis with the drag unless the player pressed R during the drag
   * (`manualRot`), which overrides auto-alignment and rotates freely by 90°.
   * Non-square footprint pieces (benches, courts) keep turning their long axis
   * along the drag; the pitch is always the resolved footprint plus the 间隔.
   */
  private lineRunSpec(type: string, anchor: LineCell, target: LineCell, wall?: AreaDrag['lineWall'], stackRot?: number, manualRot?: number): { rot: number; step: number } {
    const st = useStore.getState()
    const buildAxis = !wall && !isWallMountedType(type) ? st.buildAxis : 0
    const aLocal = buildAxis ? axisAddress(buildAxis, anchor, true) : anchor
    const bLocal = buildAxis ? axisAddress(buildAxis, target, true) : target
    const axis = lineAxis(aLocal, bLocal)
    const baseRot = wall?.rot ?? stackRot ?? st.moduleRot
    const base = this.buildLineModules(type, anchor, 'line-probe', baseRot, wall)
    const rotated = isWallMountedType(type) || (isDualSurfaceType(type) && !!wall) || stackRot !== undefined
      ? baseRot
      : manualRot !== undefined
        ? normRot(manualRot)
        : hasDefinedAxisDirection(type)
          ? lineAxisAlignedRotation(baseRot, axis, type)
          : lineRunRotation(baseRot, axis, lineSpan(base, 0), lineSpan(base, 1))
    const first = rotated === baseRot ? base : this.buildLineModules(type, anchor, 'line-probe-aligned', rotated, wall)
    return { rot: rotated, step: lineStep(first, axis, st.lineSpacing) }
  }

  private orientedLineAnchors(anchor: LineCell, target: LineCell, step: number, type: string, wall?: AreaDrag['lineWall']): LineCell[] {
    const axis = !wall && !isWallMountedType(type) ? useStore.getState().buildAxis : 0
    if (!axis) return lineAnchors(anchor, target, step)
    return lineAnchors(axisAddress(axis, anchor, true), axisAddress(axis, target, true), step).map(c => axisAddress(axis, c))
  }

  private orientedLineCount(anchor: LineCell, target: LineCell, step: number, type: string, wall?: AreaDrag['lineWall']): number {
    const axis = !wall && !isWallMountedType(type) ? useStore.getState().buildAxis : 0
    if (!axis) return lineAnchorCount(anchor, target, step)
    return lineAnchorCount(axisAddress(axis, anchor, true), axisAddress(axis, target, true), step)
  }

  /** Build one module list per anchor, with ids unique for the preview and for posters. */
  private lineCandidates(
    anchors: readonly LineCell[],
    type: string,
    rot: number,
    prefix: string,
    wall?: AreaDrag['lineWall'],
    stackAlign?: AreaDrag['lineStackAlign'],
  ): Module[] {
    const out: Module[] = []
    anchors.forEach((cell, index) => {
      const built = this.buildLineModules(type, cell, `${prefix}-${index}`, rot, wall)
      built.forEach((mod, slot) => {
        if (stackAlign && mod.type === 'glass' && isFloorCurtain(mod)) {
          const cfg = { ...(mod.cfg ?? {}) }
          if (stackAlign === 'edge') delete cfg.align
          else cfg.align = stackAlign
          out.push({ ...mod, id: `${prefix}-${index}-${slot}`, cfg })
        } else {
          out.push({ ...mod, id: `${prefix}-${index}-${slot}` })
        }
      })
    })
    return out
  }

  /**
   * The candidates that may land, in drag order. Each is asked of the same
   * shared verdict the release uses. Candidates are also refused when they
   * overlap a **previously accepted** one: an autofaced row can turn at a wall
   * corner, so a pitch that is right for the first piece is not proof for the
   * rest.
   */
  private lineAccepted(mods: readonly Module[], station: StationDoc): {
    accepted: Module[]
    blockedCells: LineCell[]
    reason: EquipmentRefusal | ''
    colliderIds: string[]
  } {
    const check = checkModulePlacements(station, mods.map((module) => ({ id: module.id, module, layer: true })))
    const used = new Map<string, Module[]>()
    const blocked = new Set<string>()
    const accepted: Module[] = []
    let reason: EquipmentRefusal | '' = ''
    const block = (module: Module): void => {
      for (const [x, y] of moduleFootprint(module)) blocked.add(`${x},${y},${module.z}`)
    }
    const canShare = (key: string, module: Module): boolean => {
      const occupants = used.get(key)
      if (!occupants || occupants.length === 0) return true
      return module.type === 'tv' &&
        occupants.length === 1 &&
        occupants[0]!.type === 'tv' &&
        tvBackToBack(occupants[0]!, module)
    }
    for (const module of mods) {
      const refused = check.refused.get(module.id)
      if (refused !== undefined) {
        reason ||= refused as EquipmentRefusal
        block(module)
        continue
      }
      const cells = moduleFootprint(module).map(([x, y]) => `${x},${y},${module.z}`)
      if (cells.some((key) => !canShare(key, module))) {
        block(module)
        continue
      }
      for (const key of cells) {
        const list = used.get(key)
        if (list) list.push(module)
        else used.set(key, [module])
      }
      accepted.push(module)
    }
    return {
      accepted,
      blockedCells: [...blocked].map((key) => {
        const [x, y, z] = key.split(',').map(Number)
        return [x, y, z] as LineCell
      }),
      reason,
      colliderIds: [...check.colliderIds],
    }
  }

  private floorMarkRunCandidates(type: string, anchor: LineCell, target: LineCell, prefix: string): Module[] | null {
    if (type !== 'floor-mark-boarding' && type !== 'floor-mark-waiting') return null
    const st = useStore.getState()
    const variant = type === 'floor-mark-waiting' ? 'waiting' : 'boarding'
    const snapped = snapFloorMarkRun(variant, anchor, target, st.station.modules, st.station.lines)
    return snapped ? snapped.map((mod, index) => ({ ...mod, id: `${prefix}-${index}` })) : null
  }

  /** Preview a live add run. `target` is already in the anchor's own row. */
  private drawLineAdd(target: LineCell, dragging: boolean): void {
    const drag = this.ctx.drag.current
    const scene = this.ctx.scene()
    if (!drag?.decorLine || !scene) return
    const st = useStore.getState()
    const type = drag.lineType ?? st.moduleType
    const snapped = dragging ? this.floorMarkRunCandidates(type, drag.anchor, target, 'line-preview') : null
    let anchors: LineCell[] = [drag.anchor]
    let rot = drag.lineStackRot ?? st.moduleRot
    if (!snapped && dragging && (target[0] !== drag.anchor[0] || target[1] !== drag.anchor[1])) {
      const spec = this.lineRunSpec(type, drag.anchor, target, drag.lineWall, drag.lineStackRot, drag.lineManualRot)
      rot = spec.rot
      drag.lineLastEffectiveRot = spec.rot
      anchors = this.orientedLineAnchors(drag.anchor, target, spec.step, type, drag.lineWall)
    }
    const mods = snapped ?? this.lineCandidates(anchors, type, rot, 'line-preview', drag.lineWall, drag.lineStackAlign)
    const { accepted, blockedCells, colliderIds } = this.lineAccepted(mods, st.station)
    const mounted = isWallMountedType(type) || (isDualSurfaceType(type) && !!drag.lineWall) || isCeilingHung({ type })
    const lastCursor: LineCell = snapped
      ? [snapped[snapped.length - 1]!.x, snapped[snapped.length - 1]!.y, snapped[snapped.length - 1]!.z]
      : anchors[anchors.length - 1] ?? drag.anchor
    scene.setGhost([], 'add', undefined, undefined, blockedCells)
    scene.setModulePreview(accepted.length ? accepted : null, false)
    scene.setCollisionHighlight(colliderIds.length ? colliderIds : null)
    scene.setCursor(mounted ? null : lastCursor, blockedCells.length === 0)
  }

  /** The pieces a right-drag line would lift: the pressed one plus every footprint on the line. */
  private lineRemoveModules(drag: AreaDrag, target: LineCell, dragging: boolean): Module[] {
    const st = useStore.getState()
    const cells = dragging ? straightLineCells(drag.anchor, target, drag.anchor[2], drag.eraseAxis) : [drag.anchor]
    const keys = new Set(cells.map(([x, y]) => `${x},${y}`))
    const out: Module[] = []
    const seen = new Set<string>()
    const first = drag.lineRemoveId ? st.station.modules.find((mod) => mod.id === drag.lineRemoveId) : undefined
    const visibleFirst = first && isLineDeletable(first) ? this.visibleModule(first) : undefined
    if (visibleFirst) {
      out.push(visibleFirst)
      seen.add(visibleFirst.id)
      if (!dragging) return out
    }
    for (const mod of st.station.modules) {
      if (seen.has(mod.id) || !isLineDeletable(mod) || moduleAxisDegrees(mod) !== (drag.eraseAxis??0) || mod.z !== drag.anchor[2]) continue
      if (!this.visibleModule(mod)) continue
      if (!moduleFootprint(mod).some(([x, y]) => keys.has(`${x},${y}`))) continue
      out.push(mod)
      seen.add(mod.id)
    }
    return out
  }

  private drawLineRemove(target: LineCell, dragging: boolean): void {
    const drag = this.ctx.drag.current
    const scene = this.ctx.scene()
    if (!drag?.decorLine || !scene) return
    const modules = this.lineRemoveModules(drag, target, dragging)
    scene.setGhost([], 'remove')
    scene.setModulePreview(modules.length ? modules : null, true)
    scene.setCollisionHighlight(null)
    scene.setCursor(null)
  }

  /** The line drag's move: preview the row, or the row it would lift. */
  private moveLine(info: PointerInfo, drag: AreaDrag, hit: PointerInfo['hit']): void {
    const scene = this.ctx.scene()
    if (!scene) return
    if (!hit) {
      if (drag.mode === 'remove') return
      scene.setGhost([], 'add')
      scene.setModulePreview(null)
      scene.setCursor(null)
      return
    }
    const st = useStore.getState()
    const type = drag.lineType ?? st.moduleType
    const lineAxisDeg = drag.mode === 'add'
      ? (!drag.lineWall && !isWallMountedType(type) ? st.buildAxis : 0)
      : (drag.eraseAxis ?? 0)
    const target: LineCell = lineAxisDeg && hit.point
      ? axisTile(lineAxisDeg, hit.point[0], hit.point[1], drag.anchor[2])
      : this.lineTargetFrom(drag, hit.cell)
    drag.lineTarget = target
    const dragged = this.lineDragging(info) && (target[0] !== drag.anchor[0] || target[1] !== drag.anchor[1])
    drag.lineDrag = dragged
    if (drag.mode === 'remove') {
      this.drawLineRemove(target, dragged)
      return
    }
    if (!dragged) {
      this.cancelPreview()
      this.multiPlace.setNotice(false)
      this.ctx.hover.current = {
        cell: hit.cell,
        place: hit.place,
        solid: hit.solid,
        moduleId: hit.moduleId ?? null,
        point: [hit.point[0], hit.point[1], hit.point[2]],
      }
      this.refreshHover()
      return
    }
    const snapped = this.floorMarkRunCandidates(type, drag.anchor, target, 'line-probe')
    if (snapped) {
      const count = snapped.length
      const key = [...drag.anchor, ...target, type, 'psd', count, st.stationEpoch].join(':')
      if (this.multiPlace.check(count)) {
        scene.setCursor(target, false)
        this.multiPlace.deferRefusal(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          this.multiPlace.refuse(this.ctx.scene(), snapped.map((m) => [m.x, m.y, m.z] as LineCell), target)
        })
        return
      }
      this.multiPlace.setNotice(false)
      this.multiPlace.deferPreview(scene, key, () => {
        if (this.ctx.drag.current !== drag) return
        this.drawLineAdd(target, true)
      })
      return
    }
    this.syncLineManualRotation(drag, st.moduleRot)
    const spec = this.lineRunSpec(type, drag.anchor, target, drag.lineWall, drag.lineStackRot, drag.lineManualRot)
    drag.lineLastEffectiveRot = spec.rot
    const count = this.orientedLineCount(drag.anchor, target, spec.step, type, drag.lineWall)
    const key = [...drag.anchor, ...target, type, drag.lineStackRot ?? drag.lineManualRot ?? st.moduleRot, st.lineSpacing, spec.step, spec.rot, st.buildAxis, st.stationEpoch].join(':')
    if (this.multiPlace.check(count)) {
      scene.setCursor(target, false)
      this.multiPlace.deferRefusal(scene, key, () => {
        if (this.ctx.drag.current !== drag) return
        this.multiPlace.refuse(this.ctx.scene(), this.orientedLineAnchors(drag.anchor, target, spec.step, type, drag.lineWall), target)
      })
      return
    }
    this.multiPlace.setNotice(false)
    this.multiPlace.deferPreview(scene, key, () => {
      if (this.ctx.drag.current !== drag) return
      this.drawLineAdd(target, true)
    })
  }

  /** Release the line: place the whole row, or lift the whole row, in one commit. */
  private finishLine(info: PointerInfo): void {
    const drag = this.ctx.drag.current
    if (!drag?.decorLine) return
    const st = useStore.getState()
    const scene = this.ctx.scene()
    const target = drag.lineTarget ?? (info.hit ? this.lineTargetFrom(drag, info.hit.cell) : drag.anchor)
    const dragged = this.lineDragging(info) && (target[0] !== drag.anchor[0] || target[1] !== drag.anchor[1])
    this.ctx.drag.current = null
    this.cancelPreview()
    scene?.setGhost([], 'add')
    scene?.setModulePreview(null)
    scene?.setCollisionHighlight(null)
    scene?.setCursor(null)
    if (drag.mode === 'remove') {
      const modules = this.lineRemoveModules(drag, target, dragged)
      if (modules.length === 0) {
        const removeType = drag.lineType ?? st.moduleType
        // A quick click on a rail or another non-swept target keeps the old
        // single-target bulldoze; a decor-armed click keeps its own notice.
        if (!dragged && !isDecorType(removeType) && drag.lineHit) {
          this.bulldoze(drag.lineHit.cell, drag.lineHit.place, this.facing(), drag.lineHit.solid ? drag.lineHit.normal : undefined)
          return
        }
        st.setNotice(dragged
          ? msg('nothing_to_remove_along_this_line')
          : msg(isDecorType(removeType) ? 'no_decoration_to_remove_here' : 'nothing_to_remove_here'))
        return
      }
      if (modules.length === 1) {
        this.removePlacedModule(modules[0]!)
        return
      }
      const gone = new Set(modules.map((mod) => mod.id))
      const pillars = new Set(modules.filter((mod) => mod.type === 'pillar').map((mod) => mod.id))
      // A pillar owns its bridge-pier choice and any inscription on it; use its
      // own teardown when the line contains one. Everything else is one list
      // filter, which keeps a long row linear rather than N document copies.
      let next = pillars.size
        ? { ...st.station, modules: st.station.modules.filter((mod) => !gone.has(mod.id) || pillars.has(mod.id)) }
        : { ...st.station, modules: st.station.modules.filter((mod) => !gone.has(mod.id)) }
      for (const id of pillars) next = removeModule(next, id)
      st.commit(next)
      st.select(null)
      st.setNotice(msg('removed_value_line_pieces', modules.length))
      return
    }
    const type = drag.lineType ?? st.moduleType
    // A click is still the piece's own single placement: it keeps every special
    // notice and snap (a wall with no backing, a sign on a booth, a course the
    // pointer aimed at) instead of the run's generic refusal.
    if (!dragged) {
      const click = drag.lineHit
      if (!click) return
      this.placeModule(
        click.cell,
        click.place,
        click.solid,
        type,
        [click.point[0], click.point[1], click.point[2]],
        undefined,
        st.station.modules.find((mod) => mod.id === click.moduleId),
      )
      return
    }
    this.syncLineManualRotation(drag, st.moduleRot)
    const snapped = this.floorMarkRunCandidates(type, drag.anchor, target, 'line-new')
    const spec = snapped ? null : this.lineRunSpec(type, drag.anchor, target, drag.lineWall, drag.lineStackRot, drag.lineManualRot)
    const anchors = snapped ? [] : this.orientedLineAnchors(drag.anchor, target, spec!.step, type, drag.lineWall)
    const count = snapped ? snapped.length : anchors.length
    this.multiPlace.setNotice(count > this.multiPlace.limit)
    if (count > this.multiPlace.limit) return
    const mods = snapped ?? this.lineCandidates(anchors, type, spec!.rot, 'line-new', drag.lineWall, drag.lineStackAlign)
    const { accepted, blockedCells, reason, colliderIds } = this.lineAccepted(mods, st.station)
    const blockers = colliderIds
      .map((id) => st.station.modules.find((mod) => mod.id === id))
      .filter((mod): mod is Module => mod !== undefined)
    const why = reason ? equipmentRefusalNotice(reason, blockers) : ''
    if (accepted.length === 0) {
      st.setNotice(msg('cannot_place_along_this_line_value', why || msg('choose_another_location')))
      return
    }
    // Mint the saved ids after the verdict, so the run the player saw is the
    // run appended. Provisional ids already gave each poster its own campaign.
    const taken = new Set(st.station.modules.map((mod) => mod.id))
    let seed = st.station.modules.length
    const final = accepted.map((mod) => {
      let n = ++seed
      while (taken.has(`${mod.type}-${n}`)) n++
      const id = `${mod.type}-${n}`
      taken.add(id)
      return { ...mod, id }
    })
    st.commit({ ...st.station, modules: [...st.station.modules, ...final] })
    if (blockedCells.length > 0) {
      st.setNotice(msg('placed_value_line_pieces_value_blockedvalue', final.length, mods.length - final.length, why ? `（${why}）` : ''))
    }
  }


  /**
   * The anchor pitch of a fence / court-divider run: one 1 m panel per cell, or
   * one every `间隔 + 1` cells. A 球场分隔网 spans two cells, so its own pitch
   * starts at two and adds the same empty blocks after it.
   */
  private fenceLineStep(type: string): number {
    return (type === 'court-divider' ? 2 : 1) + useStore.getState().lineSpacing
  }

  private runModuleAt(mod: Module, x: number, y: number, z: number): boolean {
    if (useStore.getState().moduleType !== 'court-divider') return mod.type === 'fence' && mod.x === x && mod.y === y && mod.z === z
    return mod.type === 'court' && mod.cfg.variant === 'divider' && mod.z === z && moduleFootprint(mod).some(([mx, my]) => mx === x && my === y)
  }

  private fenceRunRotation(line: Array<[number, number, number]>): number {
    const st = useStore.getState()
    const localLine = st.buildAxis ? line.map(c => axisAddress(st.buildAxis, c, true)) : line
    const axis = fenceRotForLine(localLine)
    if (axis === null) return st.moduleRot
    // An offset barrier has two distinct sides along the same run axis. Keep
    // the R-selected half-turn while the drag chooses the run's axis (§5.4).
    return axis + (st.moduleType.startsWith('noise-barrier') && st.moduleRot >= 2 ? 2 : 0)
  }

  private fenceRunPreview(line: Array<[number, number, number]>, rot: number): { mods: Module[]; blockedCells: Array<[number, number, number]>; colliderIds: string[] } {
    const st = useStore.getState()
    const mods: Module[] = []
    const blockedCells: Array<[number, number, number]> = []
    const colliderIds: string[] = []
    const seen = new Set<string>()
    for (const [x, y, z] of line) {
      const k = cellKey(x, y, z)
      if (seen.has(k)) continue
      seen.add(k)
      const raw = createModule(st.moduleType, x, y, z, 'preview', rot, undefined, 'up', 'lane', [], undefined, { moduleAlign: resolveToolModuleAlign(st.moduleType, st.moduleAlign) })
      if (!raw) continue
      const mod = st.buildAxis ? { ...raw, ...orientedModuleAnchor(x, y, st.buildAxis) } : raw
      // Use the release verdict for each panel, so only skipped cells are red.
      const check = checkModulePlacements(st.station, [{ id: mod.id, module: mod }])
      if (check.refused.size > 0) {
        blockedCells.push([x, y, z])
        for (const id of check.colliderIds) if (!colliderIds.includes(id)) colliderIds.push(id)
        continue
      }
      mods.push(mod)
    }
    return { mods, blockedCells, colliderIds }
  }

  /**
   * The shaft a 电梯 hover would extend. A hover in the same column as a placed
   * shaft grows it a storey — upper half up, lower half down — instead of
   * dropping a second piece. Extending never checks for floor: a shaft may run
   * past a level that has no slab (it just has no landing there).
   *
   * The shaft is found from its own 2 × 2 column (`liftAt`), not from the first
   * module whose envelope covers the cell: a canopy roof or a stair's turn
   * envelope spans the plan without occupying the shaft, and a generic `moduleAt`
   * answers one of those whenever it is earlier in the document, so the snap
   * silently never fires. Hover and release ask the same resolver.
   */
  private liftExtensionTarget(hit: Pick<HoverTile, 'cell' | 'moduleId' | 'exitLiftId' | 'point'>): { shaft: LiftModule; up: boolean; attached: boolean } | null {
    const { station } = useStore.getState()
    const pointed = station.modules.find(m => m.id === (hit.exitLiftId ?? hit.moduleId))
    const picked = pointed?.type === 'lift' ? pointed : undefined
    const shaft = picked ?? liftAt(station.modules, ...hit.cell, station.levelBase, station.storeyHeight)
    if (!shaft) return null
    const z = picked && hit.point?.[2] !== undefined ? hit.point[2] - 1 : hit.cell[2]
    const attached = !!exitForAttachedLift(shaft, station.modules)
    // Keep the street controls at the same height as the shaft grows below them.
    const split = attached ? exitLiftBayHeight(shaft) / 2 : (shaft.from.z + shaft.to.z) / 2
    return { shaft, up: z >= split, attached }
  }

  private liftHover(hit: HoverTile): { mod: LiftModule; blocked: boolean } | null {
    const target = this.liftExtensionTarget(hit)
    if (!target) return null
    const { shaft, up, attached } = target
    const st = useStore.getState()
    return { mod: up ? liftExtendedUp(shaft, st.liftInterval) : liftExtendedDown(shaft, st.liftInterval),
      blocked: up && attached }
  }

  /**
   * A straight ramp type: the pieces an exit bay can hold, and the pieces that
   * carry the run-length variants. A turning stair is
   * excluded — its run does not end at the bay, so snapping it would not line
   * its landing up with the hole.
   */
  private isStraightRamp(type: string): boolean {
    return type === 'escalator' || type === 'stair' || type === 'stair-straight'
  }

  /**
   * The length a hovered run would be built at: the armed one-floor setting for a
   * stair and a 单层 扶梯 (both carry 超长 6 m), and — for a 扶梯 — the family its
   * 单层 / 双层 span selected. A type with no run reads the one-floor default only
   * so the caller has something to hold.
   */
  private rampLengthFor(type: string): RampLength {
    const st = useStore.getState()
    if (type === 'escalator' || isStairType(type)) return st.escalatorSpan === 'triple' ? st.tripleRampLength : st.escalatorSpan === 'double' ? st.doubleRampLength : st.rampLength
    return isStairType(type) ? st.rampLength : RAMP_LENGTH_DEFAULT
  }

  /**
   * The rise and run an exit-bay snap descends at for the armed type: the piece's
   * own length on the station's own grid, exactly as `buildPlacementModule` builds
   * it. The hover must ask the same question the release does, or a bay the ghost
   * says the run will snap into is built unsnapped (and the other way round).
   */
  private rampSnapSpec(type: string): RampLengthSpec {
    const st = useStore.getState()
    const length = this.rampLengthFor(type)
    return type === 'escalator'
      ? escalatorLengthSpec(length, st.station.storeyHeight, st.escalatorSpan)
      : stairLengthSpec(length, st.escalatorSpan)
  }

  /**
   * Build the module a pointer at `cell` would place. A straight stair or
   * escalator dropped inside an exit head-house snaps into a bay: its upper
   * landing on the street in the column under the pointer, its base the chosen
   * rise down toward the mouth, so
   * the pointer positions the run on the top floor the exit opens onto rather
   * than the floor it climbs from. Everywhere else the cell is the base.
   */
  private buildPlacementModule(type: string, cell: [number, number, number], id: string, targetRamp?: Module, directTarget?: Module, rot?: number): Module | null {
    const st = useStore.getState()
    // A line drag asks for the piece at its own run rotation; a click keeps the
    // R setting. Nothing else in the build reads this instead of `st.moduleRot`.
    const placementRot = rot ?? st.moduleRot
    const placementType = type.startsWith('door-')
      ? type.replace(/-[12]$/, st.doorWide ? '-2' : '-1')
      : type === 'tv-double' ? 'tv'
      : type
    let mod: Module | null
    let snappedToExitBay = false
    if (type === 'walkway') {
      // A 自动步道 is level, so it never snaps into an exit bay (whose run descends a
      // storey): the cell is its near landing, the run runs along the placement
      // rotation, and `st.walkwayLength` picks 短 30 m / 中 60 m / 长 90 m. Width and
      // direction are the shared escalator settings.
      mod = walkwayModule(
        { x: cell[0], y: cell[1], z: cell[2] },
        placementRot,
        st.escalatorDir,
        id,
        st.escalatorWidth,
        st.walkwayLength,
      )
    } else if (this.isStraightRamp(type)) {
      const width = type === 'escalator' ? st.escalatorWidth : st.stairWidth
      // The piece's own length decides both the bay snap's descent and the run
      // that is built, so a 超短 / 短 / 中 / 长 / 超长 piece snaps to the floor its
      // own rise reaches instead of always to the storey below. Both a 楼梯 and a
      // 单层 扶梯 take the shared 超长 6 m rung.
      const length = this.rampLengthFor(type)
      const spec = this.rampSnapSpec(type)
      const snap = exitRunSnap(st.station.modules, cell[0], cell[1], cell[2], spec.run, spec.rise, type === 'escalator' ? st.escalatorWidth : Math.max(1, Math.round(st.stairWidth / STAIR_WIDTH_NARROW)))
      snappedToExitBay = !!snap
      mod = type === 'escalator'
        ? escalatorModule(snap ? snap.base : { x: cell[0], y: cell[1], z: cell[2] }, snap ? snap.rot : placementRot, st.escalatorDir, id, st.escalatorWidth, length, st.station.storeyHeight, st.escalatorSpan)
        : snap
          ? createModule(type, snap.base.x, snap.base.y, snap.base.z, id, snap.rot, width, st.escalatorDir, 'lane', [], undefined, { rampLength: length, storeyHeight: st.station.storeyHeight, escalatorSpan: st.escalatorSpan })
          : createModule(type, cell[0], cell[1], cell[2], id, placementRot, width, st.escalatorDir, 'lane', [], undefined, { rampLength: length, storeyHeight: st.station.storeyHeight, escalatorSpan: st.escalatorSpan })
    } else {
      // `st.gateDoor` rides along like the escalator direction: the 闸机's door
      // side is a tool setting, cycled with Tab, and lands in the piece's
      // `cfg.door` (every other type ignores it). The last two arguments are only
      // read by a 指示牌: the station's own lines, so a bare board still wears the
      // player's 1号线 shield, and the **current** boards, so the sign is hung with
      // the pair the editor is showing. A turning 楼梯 reads `rampLength` — every
      // staircase climbs a chosen rise, straight or not — and a 电梯 its interval.
      mod = createModule(
        placementType,
        cell[0],
        cell[1],
        cell[2],
        id,
        placementRot,
        isCounterType(type) ? st.counterLength : type === 'curtain-wall' ? st.curtainWidth : type === 'mirror' ? st.mirrorWidth : type === 'hanger-roof' || type === 'hanger-post' ? st.hangerLength : st.stairWidth,
        st.escalatorDir,
        st.gateDoor,
        st.station,
        st.currentBoards,
        {
          exitWidth: st.exitWidth,
          doorHeight: st.doorHeight,
          curtainHeight: st.curtainHeight,
          mirrorHeight: st.mirrorHeight,
          storeyHeight: st.station.storeyHeight,
          levelBase: st.station.levelBase,
          rampLength: this.rampLengthFor(type),
          escalatorSpan: st.escalatorSpan,
          liftInterval: st.liftInterval,
          liftSize: st.liftSize,
          calligraphyAxis: st.calligraphyAxis,
          calligraphyColour: st.calligraphyColour,
          gateDir: st.gateDir,
          exitLightArrow: st.exitLightArrow,
          parkingLines: st.parkingLines,
          parkingGateWidth: st.parkingGateWidth,
          parkingGateOpen: st.parkingGateOpen,
          moduleAlign: resolveToolModuleAlign(placementType, st.moduleAlign),
          moduleSpanAlign: resolveToolModuleSpanAlign(placementType, st.moduleSpanAlign),
        },
      )
    }
    if (mod?.type === 'calligraphy') mod.cfg.showEnglish = st.calligraphyEnglish && !!st.station.nameEn?.trim()
    if (mod?.type === 'pillar') mod.cfg.height = st.pillarLength
    if (st.buildAxis && mod && !snappedToExitBay && !wallFaceOf(mod) &&
        mod.type !== 'road' && mod.type !== 'track' && mod.type !== 'platform-edge' &&
        mod.type !== 'shop' && mod.type !== 'retail' &&
        !(mod.type === 'exit' && isExitHeadHouse(mod))) {
      Object.assign(mod, orientedModuleAnchor(mod.x, mod.y, st.buildAxis))
    }
    // Fit a door into the curtain panel under the pointer. Use the curtain's
    // own axis and edge as the snap frame, then clamp a double door to its run.
    if (mod?.type === 'door') {
      const curtain = st.station.modules.find((placed) => placed.type === 'glass'
        && placed.z === cell[2]
        && glassStandsOnFloor(glassModuleSpec(placed.cfg?.variant, placed.cfg?.curtainHeight))
        && glassCells(placed).some(([x, y]) => x === cell[0] && y === cell[1]))
      if (curtain?.type === 'glass') mod = snapDoorToCurtain(mod, curtain, [cell[0], cell[1]])
    }
    if (mod?.type === 'glass' && isFloorCurtain(mod) && rot === undefined) {
      const curtain = mod
      const host = isCurtainStackHost(directTarget)
        && curtainStackHostTopZ(directTarget) === cell[2]
        ? directTarget
        : !moduleFloorOk(st.station.cells, st.station.modules, curtain)
          ? st.station.modules.find((placed) => isCurtainStackHost(placed)
            && curtainStackHostTopZ(placed) === cell[2]
            && normRot(placed.rot) % 2 === normRot(curtain.rot) % 2
            && curtainStackHostCells(placed).some(([cx, cy]) => cx === cell[0] && cy === cell[1]))
            ?? st.station.modules.find((placed) => isCurtainStackHost(placed)
              && curtainStackHostTopZ(placed) === cell[2]
              && curtainStackHostCells(placed).some(([cx, cy]) => cx === cell[0] && cy === cell[1]))
          : undefined
      if (host && isCurtainStackHost(host)) {
        mod = snapCurtainToStack(curtain, host, [cell[0], cell[1]], st.station.modules, st.station.cells)
      }
    }
    if (mod?.type === 'guidepost') {
      const exits = sortedExits(st.station.modules, getLanguage())
      const exit = exits.find((m) => m.id === st.guideExitId) ?? exits[0];
      mod.cfg.exitId = exit?.id;
    }
    if (mod?.type === 'psd-end') {
      if (mod.cfg.variant === 'cover') {
        mod = snapPsdEndCover(mod, st.station.modules, st.station.lines, directTarget?.id, directTarget)
      } else {
        mod.cfg.psd = st.psdEndHeight
        mod = snapPsdEnd(mod, st.station.modules, st.station.lines)
      }
    }
    if (mod?.type === 'escalator' || mod?.type === 'walkway') mod.cfg.style = st.balustradeStyle
    if (mod?.type === 'stair' && !mod.cfg.block && st.stairLift !== 'none') mod.cfg.stairLift = st.stairLift
    if (mod?.type === 'lift') mod.cfg.style = st.liftStyle
    if (mod?.type === 'light' && mod.cfg.variant === 'rectangular') mod.cfg.position = st.lightPosition
    if (mod?.type === 'exit' && targetRamp) mod = snapExitToRamp(mod, targetRamp, st.station.modules) ?? mod
    // The ghost and the eventual commit share this prospective id. Ads freeze their
    // campaign from that id when placed, so carry the same poster in the preview.
    if (mod?.type === 'billboard' && mod.cfg.poster === undefined) {
      mod.cfg.poster = randomAdSlug(mod)
    }
    if (mod?.type === 'floor-mark') {
      if (mod.cfg.variant === 'direction') mod.cfg.line = st.station.lines.find((l) => l.id === st.railLineId)?.id || st.station.lines.find((l) => l.id === '5')?.id || st.station.lines[0]?.id || '5'
      mod = snapBoardingMark(mod, st.station.modules, st.station.lines)
    }
    // A sign whose board is open in the editor draws the board being arranged.
    if (mod) mod = signModuleWithPreview(mod, st.signPreview)
    // A fresh exit of any type (covered, uncovered, doorway, virtual) letters
    // itself with the next free bare letter A ~ Z rather than 未命名口.
    if (mod && mod.type === 'exit' && mod.cfg.name === msg('unnamed_exit')) {
      mod.cfg.name = nextExitName(st.station.modules)
    }
    if (mod && mod.type !== 'hanger' && isCeilingHung(mod)) {
      const { ceilingAnchored: _drop, ...bare } = mod
      mod = reconcileCeilingModule(bare as Module, st.station.cells, st.station.modules)
    }
    return mod
  }

  /** The visible rail can sit above the floor that the block picker sees. */
  private bridgePointerHit(info: PointerInfo): PointerInfo['hit'] {
    const picked = this.ctx.scene()?.pickModuleHit(info.clientX, info.clientY)
    const modules = useStore.getState().station.modules
    const pointed = picked ? modules.find((m) => m.id === picked.moduleId) : undefined
    const track = pointed?.type === 'track' ? pointed
      : pointed?.type === 'platform-edge' ? modules.find((m) => m.type === 'track' && m.id === pointed.cfg.from)
      : undefined
    if (!picked || track?.type !== 'track') return info.hit
    // Project onto the owning bed, retaining the hovered half even when a
    // screen-door frame overhangs its platform floor.
    const [i] = rotateLocal(-(track.rot ?? 0), Math.floor(picked.point[0]) - track.x, Math.floor(picked.point[1]) - track.y)
    const [dx, dy] = rotateLocal(track.rot, Math.max(0, Math.min(track.w - 1, i)), 0)
    const cell: [number, number, number] = [track.x + dx, track.y + dy, track.z]
    return { cell, place: cell, point: picked.point, normal: [0, 0, 1], solid: false }
  }

  /** Preview and commit both place one complete module at every stair width. */
  private pickSnapRamp(info: PointerInfo): Extract<Module, { type: 'stair' | 'escalator' }> | undefined {
    const modules = useStore.getState().station.modules
    const pickedId = this.pickModuleAt(info)
    const direct = modules.find((m) => m.id === pickedId)
    if (isSnapRamp(direct)) return direct
    // Stair treads are separated, so a ray can hit the floor in the visible
    // stair footprint. Resolve only eligible straight ramps against their model
    // bounds as a fallback; the renderer still rejects hidden or occluded roots.
    const candidates = modules.filter(isSnapRamp)
    if (candidates.length === 0) return undefined
    const id = this.ctx.scene()?.pickModuleInBounds(
      info.clientX,
      info.clientY,
      new Set(candidates.map((mod) => mod.id)),
    )
    return candidates.find((mod) => mod.id === id)
  }

  /** Preview and commit both place one complete module at every stair width. */
  private buildPlacementModules(type: string, cell: [number, number, number], id: string, targetRamp?: Module, rot?: number, directTarget?: Module): Module[] {
    if (type === 'tv-double') {
      const first = this.buildPlacementModule('tv-double', cell, id, targetRamp, directTarget, rot)
      if (first?.type !== 'tv') return []
      const secondId = nextModuleId([...useStore.getState().station.modules, first], 'tv-double')
      const second = this.buildPlacementModule('tv-double', cell, secondId, targetRamp, directTarget, rot)
      if (second?.type !== 'tv') return []
      second.rot = ((first.rot ?? 0) + 2) % 4
      return [first, second]
    }
    const one = this.buildPlacementModule(type, cell, id, targetRamp, directTarget, rot)
    return one ? [one] : []
  }

  /** A direct screen pick lays one cover over every tile in that screen run. */
  private buildPsdEndCoverModules(cell: [number, number, number], direct?: Module): Module[] {
    const st = useStore.getState()
    const cells = direct?.type === 'platform-edge'
      ? edgeCells(direct)
      : direct?.type === 'psd-end' ? [[direct.x, direct.y, direct.z] as [number, number, number]] : [cell]
    let coveredKeys: Set<string> | undefined
    if (direct) {
      coveredKeys = new Set()
      const placedModules = st.station.modules
      for (let i = 0; i < placedModules.length; i++) {
        const placed = placedModules[i]
        if (placed.type === 'psd-end' && placed.cfg.variant === 'cover' && placed.cfg.support === direct.id) {
          coveredKeys.add(`${placed.x},${placed.y},${placed.z}`)
        }
      }
    }
    const baseId = nextModuleId(st.station.modules, 'psd-end-cover')
    const dash = baseId.lastIndexOf('-')
    const prefix = dash >= 0 ? baseId.slice(0, dash + 1) : 'psd-end-cover-'
    let nextNum = dash >= 0 ? parseInt(baseId.slice(dash + 1), 10) : st.station.modules.length + 1
    if (!Number.isFinite(nextNum)) nextNum = st.station.modules.length + 1
    const mods: Module[] = []
    for (const target of cells) {
      const id = `${prefix}${nextNum}`
      const mod = this.buildPlacementModule('psd-end-cover', target, id, undefined, direct)
      if (!mod) continue
      // A run click fills uncovered cells. Existing covers at the same course
      // already satisfy that tile, so they are not a placement collision.
      const alreadyCovered = coveredKeys !== undefined && mod.type === 'psd-end' &&
        mod.cfg.support === direct!.id && coveredKeys.has(`${mod.x},${mod.y},${mod.z}`)
      if (!alreadyCovered) {
        mods.push(mod)
        nextNum++
      }
    }
    return mods
  }

  /**
   * The billboard a wall-mounted hover would place. Normally it stands on the
   * hovered floor cell; a hover on a wall itself (e.g. the station wall across
   * the track, behind the screen doors) stands the panel in the face-adjacent
   * `place` cell instead — so an ad can be fixed to a wall that has no walkable
   * floor in front of it.
   *
   * The panel is then **turned to face its wall** (`autofaceWallMount`): a poster
   * bolted flat to a wall has exactly one correct orientation, so the player never
   * has to press R to match the wall before the tool agrees. The shared placement
   * validator decides whether that candidate has backing.
   */
  private wallMountPlacement(
    cell: [number, number, number],
    place: [number, number, number],
    id: string,
    near?: readonly [number, number, number?],
    targetId?: string | null,
    type: string = useStore.getState().moduleType,
    rot?: number,
  ): Module | null {
    const st = useStore.getState()
    const groundExit = type.startsWith('exit-doorway-')
    // A 玻璃板 is cladding from its base, so it **hangs over the course the pointer is
    // on** rather than always at the storey floor (`wallMountFollowsCourse`): aim at a
    // wall's third course and the window covers the third course.
    const at = moduleAim(st.station, type, { cell, place, solid: true, point: near ? [...near] : undefined }, { calligraphyAxis: st.calligraphyAxis, mirrorHeight: st.mirrorHeight })
    const hitBlock = st.station.cells.some((block) => block.fill === 'solid'
      && block.x === cell[0] && block.y === cell[1] && block.z === cell[2])
      || st.station.modules.some((m) => isPsdEndCoverAt(m, cell[0], cell[1], cell[2]))
    // A side hit on a solid wall block names the exact face the player aimed at for
    // ground exits, tunnel fixtures, and wall-hung compact AC units, so a 90° corner
    // never flips onto the perpendicular wall under shallow camera angles.
    const snappedRot = (groundExit || type.startsWith('tunnel-') || isDualSurfaceType(type)) && hitBlock
      ? wallRotationForSide(cell[0] - at[0], cell[1] - at[1])
      : null
    // The piece is built the way the hung one is — the tool's own settings, and for a
    // 指示牌 the station's lines and the **current** boards, so a wall board hung while
    // its editor is open carries what is on screen and a bare one still wears the
    // player's 1号线 shield.
    const draft = createModule(
      type,
      at[0],
      at[1],
      at[2],
      id,
      snappedRot ?? rot ?? st.moduleRot,
      type === 'mirror' ? st.mirrorWidth : st.stairWidth,
      st.escalatorDir,
      st.gateDoor,
      st.station,
      st.currentBoards,
      { calligraphyAxis: st.calligraphyAxis, calligraphyColour: st.calligraphyColour, mirrorHeight: st.mirrorHeight, exitWidth: st.exitWidth, gateDir: st.gateDir, exitLightArrow: st.exitLightArrow, moduleAlign: resolveToolModuleAlign(type, st.moduleAlign), moduleSpanAlign: resolveToolModuleSpanAlign(type, st.moduleSpanAlign) },
    )
    if (!draft) return null
    if (draft.type === 'ac-unit' && isDualSurfaceType(type)) {
      draft.cfg = { variant: 'compact', mount: 'wall' }
    }
    if (draft.type === 'calligraphy') draft.cfg.showEnglish = st.calligraphyEnglish && !!st.station.nameEn?.trim()
    const pillarMounted = calligraphyOnPillar(draft, st.station.modules.find(m => m.id === targetId), near)
    if (pillarMounted) return pillarMounted
    if (draft.type === 'exit' && draft.cfg.name === msg('unnamed_exit')) {
      draft.cfg.name = nextExitName(st.station.modules)
    }
    if (groundExit && hitBlock && draft.type === 'exit') draft.cfg.mountZ = cell[2]
    if (draft.type === 'billboard' && draft.cfg.poster === undefined) {
      draft.cfg.poster = randomAdSlug(draft)
    }
    // A wall 指示牌 whose board is open in the editor draws the board being arranged.
    const printed = signModuleWithPreview(draft, st.signPreview)
    if (printed.type === 'sign' && printed.cfg.mount === 'bracket') {
      return aimBracketSign(printed, cell, place, near, st.station.modules.find(m => m.id === targetId),
        firstAuthoredCell(st.station.cells, ...cell), st.station.modules)
    }
    let snapped = printed.type === 'sign' && near
      ? snapSignToBooth(st.station.modules, printed, [near[0], near[1]], cell[2], this.signBoothId ?? undefined)
      : printed
    // Resolve the final configured panel, including custom station lettering and
    // live sign boards, before applying its wall-cell alignment policy.
    if (near?.[2] !== undefined && (cell[0] !== place[0] || cell[1] !== place[1])
      && isWallMounted(snapped) && !groundExit && snapped.type !== 'urinal' && snapped.type !== 'tvm' && !(snapped.type === 'sign' && snapped.cfg.boothId)) {
      snapped = { ...snapped, z: wallDecorAnchorZ(snapped, cell[2]) }
    }
    const faceSnapped = aimWallMountedFace(
      st.station.cells,
      snapped,
      cell,
      place,
      near,
      firstAuthoredCell(st.station.cells, ...cell),
      st.station.modules.find(m => m.id === targetId),
      st.station.modules,
    )
    if (faceSnapped) return faceSnapped
    // The wall the panel hangs on is the one the camera is looking at
    // (`autofaceWallMount`) — except for a 地面出入口, which is a shallow sign on the
    // **block face the pointer clicked** (`snappedRot`, and its `cfg.mountZ` names that
    // course): the view can see the block, but it cannot know which one was aimed at,
    // and a floor cell beside the piece backs a panel just as well.
    const mod = autofaceWallMount(
      st.station.cells,
      snapped,
      near ? [near[0], near[1]] : undefined,
      st.station.modules,
      snappedRot === null ? this.facing() : undefined,
    )
    return mod
  }

  /**
   * The hung piece a ceiling-hover would place. The pointer may be on the floor
   * below, on the ceiling slab overhead, or on a wall course between them —
   * `ceilingMountStandCell` resolves all three to the floor the piece hangs over,
   * so a 指示牌 is aimed at the ceiling the way a 广告牌 is aimed at its wall.
   */
  private ceilingPlacement(
    cell: [number, number, number],
    place: [number, number, number],
    id: string,
    type: string = useStore.getState().moduleType,
    rot?: number,
  ): Module[] {
    const st = useStore.getState()
    const at = moduleAim(st.station, type, { cell, place, solid: true })
    return this.buildPlacementModules(type, at, id, undefined, rot)
  }

  /**
   * Rebuild the equipment hover ghost from the last hovered tile. Only the
   * equipment tool has one: the 方块 tool keeps the same hover ref for its own
   * ghost, and a Tab in *that* tool must not drop a piece into the station
   * (`placementPreviewKey` names the settings of both).
   */
  override refreshHover(): void {
    const st = useStore.getState()
    // The placement settings are shared with the 方块 tool. A cut-mode change
    // can refresh this effect after the tool switch, so never rebuild an
    // equipment ghost unless the equipment tool still owns the pointer (§9.5).
    if (st.tool !== 'module') return
    const activeLine = this.ctx.drag.current
    if (activeLine?.decorLine) {
      const target = activeLine.lineTarget ?? activeLine.anchor
      if (activeLine.mode === 'remove') {
        this.drawLineRemove(target, activeLine.lineDrag === true)
        return
      }
      if (activeLine.lineDrag) {
        this.syncLineManualRotation(activeLine, st.moduleRot)
        this.drawLineAdd(target, true)
        return
      }
      // Before the line starts, the piece's own hover ghost is the preview; the
      // ordinary hover path below draws it from the press's real aim.
    }
    if (st.moduleType === 'road') { new RoadTool(this.ctx).refreshHover(); return }
    if (useStore.getState().moduleType.startsWith('tactile-') || this.ctx.drag.current?.tactile) { new TactileTool(this.ctx).refreshHover(); return }
    if (isForestBrushPalette(st.moduleType) || this.ctx.drag.current?.forest) { new ForestTool(this.ctx).refreshHover(); return }
    if (isParkingLotType(st.moduleType) || this.ctx.drag.current?.parkingLot) { new ParkingLotTool(this.ctx).refreshHover(); return }
    if ((useStore.getState().moduleType.startsWith('roof') || useStore.getState().moduleType === 'stair-block' || isOutdoorSurfacePalette(useStore.getState().moduleType))) { new TileEquipmentTool(this.ctx).refreshHover(); return }
    const scene = this.ctx.scene()
    const h = this.ctx.hover.current
    if (!scene || !h) return
    const [x, y, z] = h.cell
    const pointed = h.moduleId ? st.station.modules.find((m) => m.id === h.moduleId) : undefined
    const snapRamp = isHeadHouseExitType(st.moduleType) && isSnapRamp(pointed) ? pointed : undefined
    if (snapRamp) {
      const exit = this.buildPlacementModules(st.moduleType, [x, y, z], nextModuleId(st.station.modules, st.moduleType), snapRamp)
      const check = checkModulePlacements(st.station, exit.map((module) => ({ id: module.id, module, layer: true })))
      scene.setCursor(null)
      scene.setModulePreview(exit.length > 0 ? exit : null, exit.length === 0 || check.refused.size > 0)
      scene.setCollisionHighlight(check.colliderIds.length > 0 ? check.colliderIds : null)
      return
    }
    if (st.moduleType === 'bridge') {
      const src = railModuleAtPlatform(st.station, ...h.cell) ?? railModuleAtPlatform(st.station, ...h.place)
      if (!src) { scene.setModulePreview(null); scene.setCursor(null); scene.setCollisionHighlight(null); return }
      const bridge = makeBridge(src, freeTunnelEnd(st.station, src, h.cell), st.bridgeLength, 'preview', st.bridgeRailing, st.bridgeCatenaryStyle, st.bridgeStopper, st.trackBed)
      const blocked = trackBlockReason(st.station, bridge) !== null
      scene.setModulePreview([bridge, ...bridgePillarCandidates(st.station.cells, st.station.modules, bridge)], blocked)
      scene.setCollisionHighlight(blocked ? trackColliders(st.station, bridge).map((m) => m.id) : null)
      scene.setCursor(null)
      return
    }
    if (st.moduleType.startsWith('pillar')) {
      const old = pillarAt(st.station.modules, ...h.cell, st.station.levelBase, st.station.storeyHeight)
      if (old) {
        const grown = extendedPillar(old, st.pillarLength)
        const others = st.station.modules.filter((m) => m.id !== old.id)
        const colliders = placementColliders(others, grown, st.station.cells)
        const blocked = equipmentReason(st.station.cells, others, grown, true) !== ''
        scene.setModulePreview(grown, blocked)
        scene.setCollisionHighlight(colliders.length > 0 ? colliders.map((m) => m.id) : null)
        scene.setCursor(null)
        return
      }
    }
    // An exit lays its own floor: cells it covers count even where a ramp
    // carved a hole, so stairs and escalators can land through an exit.
    const floorHere = h.solid || exitFloorAt(st.station.modules, x, y, z)
    // A surface exit is rooted at the street (h = 0 m): it may not be dropped on
    // a concourse or platform slab.
    // 广告牌 is wall-mounted and may hang over a track (there is no floor in front
    // of a station wall across the rails), so it is resolved from the wall alone.
    // The panel lives **on the wall**: the ghost is the panel itself, so no floor
    // cell is highlighted with it.
    if (this.aimsWallSurface(st.moduleType, h.cell, h.place, h.solid)) {
      const billboard = this.wallMountPlacement(
        h.cell,
        h.place,
        nextModuleId(st.station.modules, st.moduleType),
        h.point,
        h.moduleId,
      )
      const check = billboard ? checkModulePlacements(st.station, [{ id: billboard.id, module: billboard }]) : null
      // No wall at all is a refusal of its own: a panel has nowhere to bolt.
      const blocked = check === null || check.refused.size > 0
      scene.setCursor(null)
      scene.setModulePreview(billboard, blocked)
      scene.setCollisionHighlight(check && check.colliderIds.length > 0 ? check.colliderIds : null)
      return
    }
    // A hung piece (指示牌 / 电视 / 时钟 / 监控) lives **on the ceiling**: the
    // pointer may be on the floor below, the slab overhead or a wall course
    // between them, and the ghost is the fitting itself — never a floor cell.
    if (isCeilingHung({ type: st.moduleType })) {
      const hung = this.ceilingPlacement(h.cell, h.place, 'preview')
      const check = checkModulePlacements(
        st.station,
        hung.map((module) => ({ id: module.id, module, layer: true })),
      )
      const blocked = hung.length === 0 || check.refused.size > 0
      scene.setCursor(null)
      scene.setModulePreview(hung.length > 0 ? hung : null, blocked)
      scene.setCollisionHighlight(check.colliderIds.length > 0 ? check.colliderIds : null)
      return
    }
    // 电梯: hovering any cell of an existing shaft previews its extension even
    // where that level has no floor; a fresh lift still needs floor under it.
    const liftExt = st.moduleType === 'lift' ? this.liftHover(h) : null
    const lift = st.moduleType === 'lift' && !liftExt ? this.freshLift(h, 'preview') : null
    // A ramp dropped inside an exit snaps into a bay and descends to the floor
    // below, so the exit's own floor is enough to stand its upper landing on.
    const snapSpec = this.isStraightRamp(st.moduleType) ? this.rampSnapSpec(st.moduleType) : null
    const snap = snapSpec ? exitRunSnap(st.station.modules, x, y, z, snapSpec.run, snapSpec.rise, st.moduleType === 'escalator' ? st.escalatorWidth : Math.max(1, Math.round(st.stairWidth / STAIR_WIDTH_NARROW))) : null
    const directCoverTarget = st.moduleType === 'psd-end-cover' && (pointed?.type === 'platform-edge' || pointed?.type === 'psd-end')
    const placeable = floorHere || !!liftExt || !!lift?.cfg.exitId || !!snap || directCoverTarget
    let mods: Module[] = []
    if (st.moduleType === 'lift') {
      if (liftExt) {
        mods = [liftExt.mod]
      } else if (lift && placeable) {
        mods = [lift]
      }
    } else if (placeable) {
      const placeCell: [number, number, number] = st.buildAxis && h.point && st.moduleType !== 'psd-end-cover' && !snap && !isHeadHouseExitType(st.moduleType)
        ? axisTile(st.buildAxis, h.point[0], h.point[1], h.cell[2])
        : h.cell
      mods = st.moduleType === 'psd-end-cover'
        ? this.buildPsdEndCoverModules(h.cell, directCoverTarget ? pointed : undefined)
        : this.buildPlacementModules(st.moduleType, placeCell, nextModuleId(st.station.modules, st.moduleType), undefined, undefined, pointed)
    }
    // **One verdict, one display.** The rules are `build/validation.ts`'s (the same
    // ones the release asks), so a piece is refused here for exactly the reason it
    // would be refused on release — a 扶梯 whose landings are not solid ground, a
    // 电梯 whose bay is not floor, a 指示牌 with no slab overhead — and the refused
    // pieces are boxed in red beside the red ghost.
    const check = checkModulePlacements(
      st.station,
      mods.map((module) => ({ id: module.id, module, layer: true })),
    )
    const blocked = check.refused.size > 0 || !!liftExt?.blocked
    scene.setCursor(h.cell, placeable && !blocked)
    scene.setModulePreview(mods.length > 0 ? mods : null, blocked)
    scene.setCollisionHighlight(check.colliderIds.length > 0 ? check.colliderIds : null)
  }

  private placeModule(
    cell: [number, number, number],
    place: [number, number, number],
    solid: boolean,
    type: string,
    near?: [number, number, number?],
    targetRamp?: Module,
    directTarget?: Module,
  ): void {
    const st = useStore.getState()
    if (type === 'psd-end-cover') {
      const mods = this.buildPsdEndCoverModules(cell, directTarget)
      if (mods.length === 0 && directTarget && st.station.modules.some((placed) => placed.type === 'psd-end' &&
        placed.cfg.variant === 'cover' && placed.cfg.support === directTarget.id)) return
      if (mods.length === 0 || mods.some((mod) => mod.type !== 'psd-end')) {
        st.setNotice(equipmentRefusalNotice('floor'))
        return
      }
      for (const mod of mods) {
        const refusal = equipmentReason(st.station.cells, st.station.modules, mod, true)
        if (refusal) {
          st.setNotice(equipmentRefusalNotice(refusal, placementColliders(st.station.modules, mod, st.station.cells)))
          return
        }
      }
      st.commit({ ...st.station, modules: [...st.station.modules, ...mods] })
      return
    }
    // A wall-mounted 广告牌 needs only a wall behind it — it may hang over a
    // track, so it goes through the same verdict as everything else and never
    // through the ground rules.
    if (this.aimsWallSurface(type, cell, place, solid)) {
      // The panel turns itself to face whatever wall backs it, so the only
      // failure left is "there is no wall here at all".
      const mod = this.wallMountPlacement(cell, place, nextModuleId(st.station.modules, type), near, directTarget?.id, type)
      if (!mod) {
        st.setNotice(type.startsWith('exit-doorway-')
          ? msg('ground_exits_need_a_solid_block_behind_their_wall_facing_side')
          : equipmentRefusalNotice('wall'))
        return
      }
      const refusal = equipmentReason(st.station.cells, st.station.modules, mod)
      if (refusal !== '') {
        st.setNotice(equipmentRefusalNotice(refusal, placementColliders(st.station.modules, mod, st.station.cells)))
        return
      }
      st.commit(addEquipment(st.station, mod))
      return
    }
    // Aim builds the candidate; the same shared verdict used by the hover
    // decides whether its ceiling and occupied space permit the commit.
    if (isCeilingHung({ type })) {
      const mods = this.ceilingPlacement(cell, place, nextModuleId(st.station.modules, type), type)
      if (mods.length === 0) {
        st.setNotice(equipmentRefusalNotice('ceiling'))
        return
      }
      for (const mod of mods) {
        const refusal = equipmentReason(st.station.cells, st.station.modules, mod, true)
        if (refusal !== '') {
          st.setNotice(equipmentRefusalNotice(refusal, placementColliders(st.station.modules, mod, st.station.cells)))
          return
        }
      }
      st.commit({ ...st.station, modules: [...st.station.modules, ...mods] })
      return
    }
    let at = moduleAim(st.station, type, { cell, place, solid })
    const snapSpec = this.isStraightRamp(type) ? this.rampSnapSpec(type) : null
    const hasExitSnap = snapSpec
      ? !!exitRunSnap(st.station.modules, at[0], at[1], at[2], snapSpec.run, snapSpec.rise, type === 'escalator' ? st.escalatorWidth : Math.max(1, Math.round(st.stairWidth / STAIR_WIDTH_NARROW)))
      : false
    if (st.buildAxis && near && !targetRamp && !hasExitSnap && !isHeadHouseExitType(type) && type !== 'lift') {
      at = axisTile(st.buildAxis, near[0], near[1], at[2])
    }
    const mods = this.buildPlacementModules(type, at, nextModuleId(st.station.modules, type), targetRamp, undefined, directTarget)
    if (mods.length === 0) {
      st.setNotice(msg('cannot_place_equipment_here_choose_another_location'))
      return
    }
    // **One verdict, one refusal.** Every rule a module answers to lives in
    // `build/validation.ts` (which reads `equipmentReason`), so the piece the red
    // ghost refused is the piece this refuses, in the same words — with the
    // conflicting piece named.
    for (const mod of mods) {
      const refusal = equipmentReason(st.station.cells, st.station.modules, mod, true)
      if (refusal !== '') {
        st.setNotice(equipmentRefusalNotice(refusal, placementColliders(st.station.modules, mod, st.station.cells)))
        return
      }
    }
    // A wide stair's lanes are one placement: one commit, so one undo puts the
    // whole flight back.
    st.commit(mods.reduce((state, mod) => addEquipment(state, mod), st.station))
    // The boards a 指示牌 was hung with are `currentBoards`, and they stay current:
    // the next sign the player places carries them too, which is the point of
    // composing one.
  }

  /**
   * Place or extend an elevator. A hover in the same column as an existing shaft
   * grows it one storey — up if the hover is in the shaft's upper half, down if
   * below — with no floor check, so a shaft can run past a level that has no
   * slab. Otherwise a fresh two-storey shaft is dropped on the hovered floor.
   */
  private freshLift(hit: { cell: [number, number, number]; moduleId?: string | null; point?: readonly [number, number, number?] }, id: string): LiftModule {
    const st = useStore.getState()
    const [x, y, z] = hit.cell
    const lift = liftModule({ x, y, z }, st.moduleRot, id, st.liftInterval, st.liftSize)
    lift.cfg.style = st.liftStyle
    const target = st.station.modules.find(m => m.id === hit.moduleId)
    const exit = target?.type === 'exit' && acceptsLiftBay(target) ? target : undefined
    const point = hit.point ? [hit.point[0], hit.point[1]] as const : undefined
    let snapped = snapLiftToExitBay(lift, st.station.modules, exit?.id, point)
    if (st.buildAxis && !snapped.cfg.exitId) {
      const [ax, ay, az] = hit.point ? axisTile(st.buildAxis, hit.point[0], hit.point[1], z) : [x, y, z]
      if (ax !== snapped.x || ay !== snapped.y) {
        snapped = liftModule({ x: ax, y: ay, z: az }, st.moduleRot, id, st.liftInterval, st.liftSize)
        snapped.cfg.style = st.liftStyle
      }
      Object.assign(snapped, orientedModuleAnchor(snapped.x, snapped.y, st.buildAxis))
    }
    return snapped
  }

  private placeLift(hit: { cell: [number, number, number]; solid: boolean; moduleId?: string; exitLiftId?: string; point?: [number, number, number] }): void {
    const st = useStore.getState()
    const target = this.liftExtensionTarget(hit)
    if (target) {
      const { shaft, up, attached } = target
      if (up && attached) {
        st.setNotice(msg('exit_lift_extends_down_only'))
        return
      }
      const grown = up ? liftExtendedUp(shaft, st.liftInterval) : liftExtendedDown(shaft, st.liftInterval)
      const blockers = placementColliders(st.station.modules, grown, st.station.cells)
      if (blockers.length > 0) {
        st.setNotice(msg('cannot_extend_the_lift_through_this_floor_blocked_by_value', blockerLabels(blockers)))
        return
      }
      st.commit(extendLift(st.station, shaft.id, up, st.liftInterval))
      st.setNotice(up ? msg('lift_extended_up_one_floor', st.liftInterval) : msg('lift_extended_down_one_floor', st.liftInterval))
      return
    }
    const lift = this.freshLift(hit, nextModuleId(st.station.modules, 'lift'))
    const reason = hit.solid || lift.cfg.exitId ? equipmentReason(st.station.cells, st.station.modules, lift, true) : 'lift-footprint'
    if (reason) {
      st.setNotice(equipmentRefusalNotice(reason, placementColliders(st.station.modules, lift, st.station.cells)))
      return
    }
    st.commit(addEquipment(st.station, lift))
  }
}
