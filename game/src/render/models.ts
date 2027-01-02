import { buildParkedVehicle } from './models/pieces/RoadVehicleModel.ts'
import { outdoorSurfaceLift } from '../sim/placement.ts'
import { moduleAlignWorldOffset } from '../sim/moduleAlign.ts'
import { OutdoorSurfaceModel } from './models/pieces/OutdoorSurfaceModel.ts'
import { TreeModel } from './models/pieces/TreeModel.ts'
import { TrafficLightModel } from './models/pieces/TrafficLightModel.ts'
import { StreetLampModel } from './models/pieces/StreetLampModel.ts'
// Procedural module models â€” dispatcher plus compatibility barrel (Lane E).
//
// buildModule keeps its signature and routes each module type to its piece
// builder (render/models/pieces/*, one class per piece extending PieceBuilder).
// Every other name this file used to define now lives in PieceBuilder.ts or a
// piece file and is re-exported below, so existing import paths keep working.
import * as THREE from 'three'
import { withModelDetail } from './models/tierGeometry.ts'
import type { Module } from '../sim/types.ts'
import type { ModuleContext } from './models/PieceBuilder.ts'
import { RoadModel } from './models/pieces/RoadModel.ts'
import { ParkingLotModel } from './models/pieces/ParkingLotModel.ts'
import { ParkingGateModel } from './models/pieces/ParkingGateModel.ts'
import { PillarModel } from './models/pieces/PillarModel.ts'
import { RoofModel } from './models/pieces/RoofModel.ts'
import { HangerModel } from './models/pieces/HangerModel.ts'
import { TvmModel } from './models/pieces/TvmModel.ts'
import { VendingModel } from './models/pieces/VendingModel.ts'
import { BenchModel } from './models/pieces/BenchModel.ts'
import { ShelfModel } from './models/pieces/ShelfModel.ts'
import { DeskModel } from './models/pieces/DeskModel.ts'
import { MetalDetectorModel, XrayScannerModel } from './models/pieces/SecurityScreeningModel.ts'
import { CheckoutModel } from './models/pieces/CheckoutModel.ts'
import { CubicleModel } from './models/pieces/CubicleModel.ts'
import { UrinalModel } from './models/pieces/UrinalModel.ts'
import { MirrorModel } from './models/pieces/MirrorModel.ts'
import { SinkModel } from './models/pieces/SinkModel.ts'
import { GuidepostModel, BusstopModel } from './models/pieces/StreetDecorModel.ts'
import { BinModel } from './models/pieces/BinModel.ts'
import { ExtinguisherModel } from './models/pieces/ExtinguisherModel.ts'
import { CourtModel } from './models/pieces/CourtModel.ts'
import { BuildingModel } from './models/pieces/BuildingModel.ts'
import { AcUnitModel } from './models/pieces/AcUnitModel.ts'
import { ElectricalCabinetModel } from './models/pieces/ElectricalCabinetModel.ts'
import { TactileModel } from './models/pieces/TactileModel.ts'
import { FloorMarkModel } from './models/pieces/FloorMarkModel.ts'
import { VentModel } from './models/pieces/VentModel.ts'
import { LightModel } from './models/pieces/LightModel.ts'
import { ExitLightModel } from './models/pieces/ExitLightModel.ts'
import { buildStandaloneTunnelFixture } from './models/pieces/TunnelModel.ts'
import { ClockModel } from './models/pieces/ClockModel.ts'
import { CctvModel } from './models/pieces/CctvModel.ts'
import { BillboardModel } from './models/pieces/BillboardModel.ts'
import { GlassModel } from './models/pieces/GlassModel.ts'
import { DoorModel } from './models/pieces/DoorModel.ts'
import { CalligraphyModel } from './models/pieces/CalligraphyModel.ts'
import { LineMapModel } from './models/pieces/LineMapModel.ts'
import { MonitorModel } from './models/pieces/MonitorModel.ts'
import { RailSignalModel } from './models/pieces/RailSignalModel.ts'
import { TvModel } from './models/pieces/TvModel.ts'
import { SignModel } from './models/pieces/SignModel.ts'
import { hangerLiftFor } from '../sim/hangers.ts'
import { GateModel } from './models/pieces/GateModel.ts'
import { FenceModel } from './models/pieces/FenceModel.ts'
import { EscalatorModel } from './models/pieces/EscalatorModel.ts'
import { WalkwayModel } from './models/pieces/WalkwayModel.ts'
import { StairModel } from './models/pieces/StairModel.ts'
import { LiftModel } from './models/pieces/LiftModel.ts'
import { ExitModel } from './models/pieces/ExitModel.ts'
import { PsdEndModel } from './models/pieces/PsdEndModel.ts'
import { PsdModel } from './models/pieces/PsdModel.ts'
import { TrackModel } from './models/pieces/TrackModel.ts'
import { RoomModel } from './models/pieces/RoomModel.ts'
import { BoothModel } from './models/pieces/BoothModel.ts'

/**
 * Build one placed module. Returns a group in world space, or null for a module
 * with nothing to draw. The caller owns disposal.
 */
export function buildModule(mod: Module, ctx: ModuleContext): THREE.Object3D | null {
  const model = withModelDetail(ctx.detail, () => buildRawModule(mod, ctx))
  if (model) {
    const faceCfg = mod.cfg as { wallFace?: unknown; bracketFace?: unknown } | undefined
    const hasFaceMount = Boolean(faceCfg?.wallFace || faceCfg?.bracketFace)
    if (!hasFaceMount && mod.axis && mod.type !== 'road') {
      const a = mod.axis*Math.PI/180, c = Math.cos(a), s = Math.sin(a)
      const x = model.position.x-mod.x-.5, y = model.position.y-mod.y-.5
      model.position.x = mod.x+.5+x*c-y*s
      model.position.y = mod.y+.5+x*s+y*c
      if (mod.type === 'escalator' || mod.type === 'walkway') {
        model.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a))
      } else {
        model.rotation.z += a
      }
    }
    if (!hasFaceMount && mod.railOffset) {
      model.position.x += mod.railOffset[0]
      model.position.y += mod.railOffset[1]
    }
    model.position.z += outdoorSurfaceLift(ctx.data.modules, mod)
    const [ax, ay] = moduleAlignWorldOffset(mod)
    if (ax || ay) {
      model.position.x += ax
      model.position.y += ay
    }
  }
  return model
}

function buildRawModule(mod: Module, ctx: ModuleContext): THREE.Object3D | null {
  const raised = (model: THREE.Object3D): THREE.Object3D => {
    model.position.z += hangerLiftFor(ctx.data.modules, mod)
    return model
  }
  switch (mod.type) {
    case 'sidewalk':
    case 'lawn': return new OutdoorSurfaceModel(ctx).build(mod)
    case 'court': return new CourtModel(ctx).build(mod)
    case 'building': return new BuildingModel(ctx).build(mod)
    case 'tree': return new TreeModel(ctx).build(mod)
    case 'road': return new RoadModel(ctx).build(mod)
    case 'parking-lot': return new ParkingLotModel(ctx).build(mod)
    case 'parking-gate': return new ParkingGateModel(ctx).build(mod)
    case 'hanger': return new HangerModel(ctx).build(mod)
    case 'pillar': return new PillarModel(ctx).build(mod)
    case 'roof': return new RoofModel(ctx).build(mod)
    case 'tvm':
      return new TvmModel(ctx).build(mod)
    case 'vending':
      return new VendingModel(ctx).build(mod)
    case 'bench':
      return new BenchModel(ctx).build(mod)
    case 'shelf':
      return new ShelfModel(ctx).build(mod)
    case 'desk':
      return new DeskModel(ctx).build(mod)
    case 'xray-scanner':
      return new XrayScannerModel(ctx).build(mod)
    case 'metal-detector':
      return new MetalDetectorModel(ctx).build(mod)
    case 'checkout':
      return new CheckoutModel(ctx).build(mod)
    case 'cubicle':
      return new CubicleModel(ctx).build(mod)
    case 'urinal': return new UrinalModel(ctx).build(mod)
    case 'sink':
      return new SinkModel(ctx).build(mod)
    case 'mirror':
      return new MirrorModel(ctx).build(mod)
    case 'guidepost': return new GuidepostModel(ctx).build(mod)
    case 'parked-vehicle': return buildParkedVehicle(mod, ctx)
    case 'busstop': return new BusstopModel(ctx).build(mod)
    case 'bin':
      return new BinModel(ctx).build(mod)
    case 'extinguisher':
      return new ExtinguisherModel(ctx).build(mod)
    case 'exit-light':
      return new ExitLightModel(ctx).build(mod)
    case 'ac-unit': return new AcUnitModel(ctx).build(mod)
    case 'electrical-cabinet': return new ElectricalCabinetModel(ctx).build(mod)
    case 'tactile': return new TactileModel(ctx).build(mod)
    case 'floor-mark': return new FloorMarkModel(ctx).build(mod)
    case 'vent':
      return raised(new VentModel(ctx).build(mod))
    case 'light':
      return raised(new LightModel(ctx).build(mod))
    case 'tunnel-fixture':
      return buildStandaloneTunnelFixture(mod, ctx.mats)
    case 'clock':
      return raised(new ClockModel(ctx).build(mod))
    case 'cctv':
      return raised(new CctvModel(ctx).build(mod))
    case 'billboard':
      return new BillboardModel(ctx).build(mod)
    case 'glass':
      return new GlassModel(ctx).build(mod)
    case 'door':
      return new DoorModel(ctx).build(mod)
    case 'calligraphy':
      return new CalligraphyModel(ctx).build(mod)
    case 'linemap':
      return new LineMapModel(ctx).build(mod)
    case 'monitor': return raised(new MonitorModel(ctx).build(mod))
    case 'traffic-light': return new TrafficLightModel(ctx).build(mod)
    case 'street-lamp': return new StreetLampModel(ctx).build(mod)
    case 'rail-signal': return new RailSignalModel(ctx).build(mod)
    case 'tv':
      return raised(new TvModel(ctx).build(mod))
    case 'sign':
      return raised(new SignModel(ctx).build(mod))
    case 'gate':
      return new GateModel(ctx).build(mod)
    case 'fence':
      return new FenceModel(ctx).build(mod)
    case 'escalator':
      return new EscalatorModel(ctx).build(mod)
    case 'walkway':
      return new WalkwayModel(ctx).build(mod)
    case 'stair':
      return new StairModel(ctx).build(mod)
    case 'lift':
      return new LiftModel(ctx).build(mod)
    case 'exit':
      return new ExitModel(ctx).build(mod)
    case 'psd-end': return new PsdEndModel(ctx).build(mod)
    case 'platform-edge':
      return new PsdModel(ctx).build(mod)
    case 'track':
      return new TrackModel(ctx).build(mod)
    case 'shop':
      return new RoomModel(ctx).build(mod)
    case 'booth':
      return new BoothModel(ctx).build(mod)
    case 'retail':
      return new RoomModel(ctx).build({ ...mod, type: 'shop', cfg: { kind: 'store' } } as Extract<Module, { type: 'shop' }>)
    default:
      return null
  }
}

export type { ModelMaterials, ModuleContext, PrintedFace } from './models/PieceBuilder.ts'
export {
  canvasTexture,
  createModelMaterials,
  disposeModelMaterials,
  disposeObject,
  drawMetroMark,
  isSharedGeometry,
  litPanelMaterial,
  refreshSignFaceMaterial,
} from './models/PieceBuilder.ts'
export { setGateWing } from './models/pieces/GateModel.ts'
export { CLOCK_POSE_SECONDS, reposeClockHands } from './models/pieces/ClockModel.ts'
export type { ClockRig } from './models/pieces/ClockModel.ts'
export type { EscalatorRoll } from './models/pieces/EscalatorModel.ts'
export { rollEscalator } from './models/pieces/EscalatorModel.ts'
export { animateLift } from './models/pieces/LiftDetail.ts'
export type { TrainPose } from './models/pieces/TrainModel.ts'
export { buildTrain, deriveCabAccentColour, setDoors, setDoorsSides } from './models/pieces/TrainModel.ts'
