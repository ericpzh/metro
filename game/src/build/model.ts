// Build model: C2 barrel. Logic lives in model/ — this file only re-exports,
// so the ~40 test files importing this deep path keep resolving every name.
// Explicit lists (no `export *`): internal cross-file helpers such as
// `cloneCell`, `assignAdPosters` and `NEIGH4` must not leak out as public API.

export { addSuspendedCeiling, SUSPENDED_CEILING } from './model/Ceilings.ts';
export { addCells, cellKey, GROUND_Z, isSolid, nearestLevel, removeCells, sameCells, storeyColumnsAt } from './model/Cells.ts';
export { isGridCell, isGridModule, repairGrid } from './model/Grid.ts';
export { cloneState, toData, toState, toStateRepairing, type StationState } from './model/State.ts';
export {
  addEquipment,
  createModule,
  ESCALATOR_RISE,
  ESCALATOR_RUN,
  fenceRotForLine,
  nextEscalatorDir,
  nextExitLetter,
  nextExitName,
  nextModuleId,
  randomAdSlug,
  moveEquipment,
  removeModule,
  replaceEquipment,
  tactileVariantForPalette,
  type ModuleBuildSettings,
  type SignLineInput,
} from './model/Equipment.ts';
export { extendLift, liftInColumn, removeLiftExtension } from './model/Lifts.ts';
export { addRoadSegment, removeRoadSegment, removeRoadFixture } from './model/Roads.ts';
export { paintBridgeSurface } from './model/BridgePaint.ts';
export { paintTrackSurface, paintTunnelCasing } from './model/TrackPaint.ts';
export { hasBridgeOrBridgePillar, syncBridgePillars } from './model/BridgePillars.ts';
export {
  eraseFace,
  eraseFaces,
  eraseGroundFaces,
  faceFinish,
  faceOverride,
  facePresent,
  fillSurface,
  fillVolume,
  groundFaceFinish,
  groundFacePresent,
  groundFaceRectTargets,
  paintFace,
  paintFaces,
  paintGroundFaces,
  paintSurfaceMixed,
  paintStairSurface,
  paintPillarSurface,
  PROGRESSIVE_PAINT_BATCH_SIZES,
  progressivePaintBatchSize,
  surfaceRegion,
  surfaceRegionProgressive,
  volumeFaces,
  volumeFacesProgressive,
  type SurfaceRegionResult,
  type VolumeFaceTarget,
} from './model/Paint.ts';
export {
  clearCeilingZoneLabels,
  eraseOrientedZoneTiles,
  eraseZoneCells,
  paintOrientedZoneTiles,
  paintZone,
  paintZoneCells,
  zoneAt,
  zoneFloorAt,
  zoneFloorKeys,
  zoneMapFloors,
  zoneMapFloorsAt,
  zoneRegionLabels,
  type ZoneLabel,
} from './model/Zones.ts';
export { addFloor, AUTO_FLOOR, plannedAutoWalls, removeFloor, syncAutoWalls } from './model/Floors.ts';
export {
  addWalls,
  AUTO_WALL,
  AUTO_WALL_H,
  halfWallRunSide,
  halfWallSideDirs,
  thinWallSideMap,
  triangleRunSide,
  triangleSideDirs,
  WALL,
  wallColumnAt,
  wallColumnsAt,
  wallDirRot,
  wallPointerDir,
  wallRun,
  storeyWallRun,
  wallSnap,
  WALL_DIRS,
  type WallDir,
  type WallSnap,
} from './model/Walls.ts';
export type { CellShape, TriangleKind, TriSide } from '../sim/types.ts';
export {
  boothBenchSpots,
  carveFacilityOpenings,
  ensureRoomFurniture,
  FACILITY_MIN,
  facilitiesOverlapping,
  facilityAt,
  facilityCovers,
  facilityFloorCells,
  facilityOpeningCells,
  facilityPlan,
  facilityRect,
  facilityRectOf,
  facilityStandZ,
  facilityWallCells,
  isWalledRoomKind,
  officeDeskSpots,
  placeFacility,
  removeFacility,
  restroomSpots,
  SHOP_WALL_H,
  storeShelfSpots,
  type FacilityKind,
  type FacilityPlan,
  type FacilityRect,
  type FurnitureSpot,
} from './model/Facilities.ts';
export { initialStation, labStation } from './model/Reference.ts';

export { connectedRoofs, paintRoofModules, paintRoofSurface, roofsInRect, type RoofPaintFace } from './model/RoofPaint.ts';
