import { normalizeCityStyle, type CityStyle } from '../../sim/cityStyles.ts'
import { refreshCityTrainMark, refreshNanjingTrainMark } from '../cityBranding.ts'
// SceneRenderer — the thin orchestrator (Lane F).
//
// The old `render/scene.ts` god-class (~70 methods: chunks, modules, ghosts,
// levels, trains, lifts, crowd, grid, camera, overlays) is split into one
// system per unit under `systems/`; this class owns the GL setup, the shared
// `SceneContext`, one instance per system, and the frame loop. Public methods
// do nothing but forward — all meshing, slicing and preview logic lives in the
// systems. `render/scene.ts` re-exports this file, so `Viewport.tsx` and the
// `/lab` page keep importing the path they always did.

import * as THREE from 'three'
import { ExplodedLayout } from '../explodedLayout.ts'
import { ExplodedRamps } from '../explodedRamps.ts'
import { populationEdit, hasPresentationEdit } from '../../sim/populationEdit.ts'
import { STOREY_HEIGHT } from '../../sim/constants.ts'
import { DEFAULT_MATERIAL } from '../../sim/finishes.ts'
import { trainOriginForScale, trainScaleForStorey } from '../../sim/stock.ts'
import { RenderDemand } from '../renderDemand.ts'
import { EXPLODED_LIFT_ABSENT, isExplodedStructure } from '../explodedView.ts'
import { isDenseStation } from '../detailPolicy.ts'
import type { GraphicsQuality } from '../detailPolicy.ts'
import type { UpscalingMode } from '../upscaling.ts'
import { FsrUpscaler } from './FsrUpscaler.ts'
import type { TrainDriverRun, TrainService } from '../../sim/trainSchedule.ts'
import type { StaffTarget, VisitStaffTarget } from '../stationStaffView.ts'
import { cellHasCustomFinish, createMaterials, finishesInUse, moduleHasCustomFinish } from '../materials.ts'
import type { MaterialSet } from '../materials.ts'
import { localCellEdit } from '../localCellEdit.ts'
import { changedModules } from '../moduleDependencies.ts'
import { floorsOnlyKeepIds, isZoneMetadataOnlyEdit } from '../retainPaintedModules.ts'
import { createModelMaterials, disposeModelMaterials, refreshSignFaceMaterial } from '../models.ts'
import { preloadTreeLeafTextures } from '../models/pieces/TreeModel.ts'
import { preloadPassengerAssets, subscribePassengerAssets } from '../passengerModel.ts'
import type { ModelMaterials } from '../models.ts'
import { createAdArt } from '../adArt.ts'
import { createLineMapArt } from '../lineMapArt.ts'
import { loadPictograms } from '../pictograms.ts'
import { addStationLights, applyStationRenderer, STATION_CLEAR } from './lightRig.ts'
import type { Cell, CellShape, Face, GroundFaceTarget, Module, StationData } from '../../sim/types.ts'
import { mountedSignBoards, signBoardsOf } from '../../sim/sign.ts'
import { SceneContextData } from './systems/SceneSystem.ts'
import type { SceneStats } from './systems/SceneSystem.ts'
import { ChunkSystem } from './systems/ChunkSystem.ts'
import { ModuleSystem } from './systems/ModuleSystem.ts'
import { GhostSystem } from './systems/GhostSystem.ts'
import { LevelSystem } from './systems/LevelSystem.ts'
import { TrainSystem } from './systems/TrainSystem.ts'
import {
  preloadBlenderTrainsForStocks,
  releaseOtherBlenderTrainTiers,
} from '../blenderTrains.ts'
import {
  preloadBlenderExitsForCity,
  releaseOtherBlenderExitTiers,
  subscribeBlenderExits,
} from '../blenderExits.ts'
import { parkedModelReady, preloadMovingFleet, preloadParkedModel, subscribeBlenderVehicles } from '../blenderVehicles.ts'
import { LiftSystem } from './systems/LiftSystem.ts'
import { CrowdSystem } from './systems/CrowdSystem.ts'
import { GridSystem } from './systems/GridSystem.ts'
import { CameraSystem } from './systems/CameraSystem.ts'
import { PlateSystem } from './systems/PlateSystem.ts'
import { RoadTrafficSystem } from './systems/RoadTrafficSystem.ts'
import { ClockSystem } from './systems/ClockSystem.ts'
import { SectionSystem } from './systems/SectionSystem.ts'
import { outdoorDaylight, SkySystem } from './systems/SkySystem.ts'
import { RoomNightLights } from './systems/RoomNightLights.ts'
import { CctvMonitorSystem } from './systems/CctvMonitorSystem.ts'
import type { WalkLiftOverride, WalkTrain } from '../../sim/walkMode.ts'
import type { PickResult } from './systems/SceneSystem.ts'
import {
  combineEmitters,
  createAudioOccluder,
  crowdSound,
  EDITOR_AMBIENT_PROFILES,
  EDITOR_EVENT_PROFILES,
  WALK_AMBIENT_PROFILES,
  WALK_EVENT_PROFILES,
} from '../audioScene.ts'
import type { AudioSceneEvent, AudioSceneFrame, AudioPoint, AmbientSource } from '../audioScene.ts'
import { DEFAULT_SECTION_AZIMUTH, sectionNormal } from '../section.ts'
import type { Section, Vec3 } from '../section.ts'

export type { PickResult, SceneStats }

export class SceneRenderer {
  private explodedLayout: ExplodedLayout | null = null
  private explodedModuleStages: Generator<void> | null = null
  private pendingModuleStages: { stages: Generator<void>; data: StationData } | null = null

  /** True once any time-sliced dense station module build has completed. */
  isStationReady(): boolean {
    return this.pendingModuleStages === null
  }

  /** Wait until deferred train GLBs, parked consists, dense module staging,
   * and parallel WebGL shader compilation have all completed so benchmarks
   * measure steady-state playback rather than cold load/compile stalls. */
  async waitForBenchmarkReady(timeoutMs = 30_000): Promise<void> {
    const deadline = performance.now() + timeoutMs
    if (!this.standalonePresentation && this.ctx.stationData) {
      try {
        if (await this.trains.ensureFleetPrepared(this.ctx.stationData)) {
          this.requestRender()
        }
      } catch { /* keep going with procedural fallback */ }
    }
    const waitFrame = (): Promise<void> => new Promise((resolve) => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
      else window.setTimeout(resolve, 16)
    })
    const trainsCompiled = (): boolean => {
      if (this.standalonePresentation || !this.renderer.extensions.has('KHR_parallel_shader_compile')) return true
      for (const train of this.trains.trainGroup.children) {
        if (train.visible && this.trainPrograms.get(train) !== true) return false
      }
      return true
    }
    while (!this.ctx.disposed && performance.now() < deadline) {
      this.requestRender()
      await waitFrame()
      if (
        this.pendingModuleStages === null &&
        !this.needsShaderPrecompile &&
        this.pendingShaderCompile === null &&
        trainsCompiled()
      ) {
        await waitFrame()
        return
      }
    }
  }

  /** Add one batch at its packed coordinates. The existing tray supplies any drag offset. */
  appendExplodedEquipment(): boolean {
    const layout = this.explodedLayout
    if (!layout) return true
    const stages = this.explodedModuleStages
    if (stages) {
      const roots = this.modules.moduleMeshes.children
      const start = roots.length
      const done = stages.next().done === true
      const added = roots.slice(start)
      for (const root of added) {
        this.level.applyGroupLevel(root, 'module')
      }
      layout.generate(added, [], this.ctx.levelBase, undefined, true, this.ctx.floors)
      if (done) {
        this.explodedModuleStages = null
        layout.flushPendingStep(6)
      }
      if (layout.selected !== null) layout.select(layout.selected)
      this.requestRender()
      return !this.explodedModuleStages && !layout.hasPending()
    }
    if (layout.hasPending()) {
      const finished = layout.flushPendingStep(6)
      if (layout.selected !== null) layout.select(layout.selected)
      this.requestRender()
      return finished
    }
    return true
  }
  private layoutAgents: {buffer:Float32Array;count:number;intervalMs:number}|null=null
  private layoutTrains: Float32Array|null=null
  private readonly layoutPassengerFloors=new Map<number,number>()
  onExplodedFloorAnchor:((point:readonly [number,number])=>void)|null=null
  getExplodedFloorAnchor():[number,number]|null {
    const size=this.renderer.getSize(new THREE.Vector2())
    return this.explodedLayout?.screenAnchor(this.cameraSys.activeCamera(),size.x,size.y)??null
  }
  setExplodedFloorVisibility(index:number,visible:boolean,walls:boolean):void {
    this.requestRender()
    const floorChanged=this.explodedLayout?.floorVisible[index]!==visible
    this.explodedLayout?.setVisibility(index,visible,walls)
    if(floorChanged)this.refreshLayoutPoses()
  }
  private refreshLayoutPoses():void {
    if(this.layoutAgents){const {buffer,count,intervalMs}=this.layoutAgents;this.setAgents(buffer,count,intervalMs)}
    if(this.layoutTrains)this.setTrains(this.layoutTrains)
    this.crowd.snapPresentationPoses()
    this.trains.snapPresentationPoses()
  }
  enableExplodedLayout(levels: readonly number[],source:StationData,offsets:ReadonlyMap<number,number>,direction:readonly [number,number],frontWalls?:readonly Cell[]): void {
    if (this.standalonePresentation && levels.length && !this.explodedLayout) {
      const sources: THREE.Object3D[] = [...this.chunks.levelGroups.values(), this.modules.moduleMeshes]
      if(this.explodedRamps)sources.push(this.explodedRamps.group)
      this.explodedLayout = new ExplodedLayout(levels, this.ctx.stationData?.floors)
      this.explodedLayout.generate(sources,[...sources,this.modules.batches.root],this.ctx.stationData?.levelBase??0,frontWalls,false,this.ctx.stationData?.floors)
      const visible=new Set(this.ctx.stationData?.modules.map(m=>m.id))
      const modules=source.modules.filter(m=>visible.has(m.id)||(m.type==='lift'&&[...visible].some(id=>id.startsWith(`${m.id}:exploded:`))))
      this.explodedLayout.setConnections(modules,offsets,direction)
      this.ctx.scene.add(this.explodedLayout.root)
    }
    this.requestRender()
  }
  pickExplodedFloor(clientX:number,clientY:number):number|null {
    const rect=this.renderer.domElement.getBoundingClientRect()
    return this.explodedLayout?.pick((clientX-rect.left)/rect.width*2-1,1-(clientY-rect.top)/rect.height*2,this.cameraSys.activeCamera())??null
  }
  selectExplodedFloor(index:number|null):void {this.explodedLayout?.select(index);this.requestRender()}
  moveExplodedFloor(index: number, dx: number, dy: number): void {
    const shift = this.explodedLayout?.shifts[index]
    if (!shift) return
    const camera = this.cameraSys.activeCamera()
    const size = this.renderer.getSize(new THREE.Vector2())
    const a = new THREE.Vector3(0, 0, 0).unproject(camera)
    const b = new THREE.Vector3(2 * dx / size.x, -2 * dy / size.y, 0).unproject(camera)
    shift.add(b.sub(a))
    this.explodedLayout?.connections?.update()
    this.refreshLayoutPoses()
    this.requestRender()
  }
  resetExplodedLayout(): void { this.explodedLayout?.reset(); this.refreshLayoutPoses(); this.requestRender() }
  settleExplodedCamera(): void {
    this.requestRender()
    const controls = this.cameraSys.controls
    const damping = controls.enableDamping
    controls.enableDamping = false
    controls.update()
    controls.enableDamping = damping
    this.cameraSys.syncOrtho()
  }
  private explodedRamps: ExplodedRamps | null = null
  setExplodedRampSections(offsets:ReadonlyMap<number,number>, direction:readonly [number,number]):void {
    this.requestRender()
    if (!this.standalonePresentation || !this.ctx.stationData) return
    this.explodedRamps?.dispose()
    this.explodedRamps = new ExplodedRamps(this.modules.moduleMeshes,this.ctx.stationData,offsets,direction)
    this.ctx.scene.add(this.explodedRamps.group)
    this.modules.batches.invalidateViews()
    this.modules.syncBatches()
  }
  onAudioFrame: ((frame:AudioSceneFrame)=>void)|null = null
  onWalkTick: ((dt: number) => void) | null = null
  private walkActive = false
  audioSpeed = 1
  private lastAudioTime = 0
  renderer: THREE.WebGLRenderer
  private readonly upscaler: FsrUpscaler
  onStats: ((s: SceneStats) => void) | null = null
  /**
   * The camera's own horizontal aim, notified when it changes: a wall-mounted
   * ghost takes the wall the camera is looking at (`autofaceWallMount`), so an
   * orbit has to re-aim the piece already under the pointer — the pointer never
   * moved, and the settings-driven refresh (`placementPreviewKey`) knows nothing
   * about the view. The step is the one `pickFacing` reports (piece → eye).
   */
  onCameraAim: ((facing: readonly [number, number]) => void) | null = null
  /** The aim last notified, so a still camera notifies nobody. */
  private lastAim: readonly [number, number] = [NaN, NaN]
  private ctx: SceneContextData
  private chunks: ChunkSystem
  private modules: ModuleSystem
  private ghostSys: GhostSystem
  private level: LevelSystem
  private trains: TrainSystem
  private lifts: LiftSystem
  private crowd: CrowdSystem
  private grid: GridSystem
  private cameraSys: CameraSystem
  private plates: PlateSystem
  private roads: RoadTrafficSystem
  private clocks: ClockSystem
  private sectionSys: SectionSystem
  private sky: SkySystem
  private roomNightLights: RoomNightLights
  private readonly setDaylight: ReturnType<typeof addStationLights>
  private daylight = 1
  private cctvMonitors: CctvMonitorSystem
  private standalonePresentation = false
  private suspended = false
  private deferredTrains: { buffer: Float32Array; driverRuns?: readonly TrainDriverRun[] } | null = null

  captureEditorView(): ReturnType<CameraSystem['captureView']> { return this.cameraSys.captureView() }
  restoreEditorView(view: ReturnType<CameraSystem['captureView']>): void {
    this.cameraSys.restoreView(view)
    this.requestRender()
  }

  setSuspended(on: boolean): void {
    this.requestRender()
    this.suspended = on
    if(on)this.onAudioFrame?.({position:[0,0,0],right:[1,0,0],sources:[]})
    this.ctx.keys.clear()
    this.lastFrame = 0
    if (!on && this.deferredTrains) {
      const latest = this.deferredTrains
      this.deferredTrains = null
      this.setTrains(latest.buffer, latest.driverRuns)
    }
  }
  private lastFrame = 0
  private frameCount = 0
  private fpsTime = 0
  private fps = 0
  private readonly demand = new RenderDemand()
  private playing = true
  private artReady = false
  private readonly artworkReady: Promise<void>
  private readonly unsubPassengerAssets: () => void
  private readonly unsubBlenderModels: () => void
  private blenderRefreshQueued = false
  private readonly refreshBlenderModels: () => void
  private blenderRefreshPending = false
  private pendingBuildViews: StationData | null = null
  private pendingPrewarm: { data: StationData; levels: number[]; index: number; selectionDone: boolean } | null = null
  private trainPrograms = new WeakMap<THREE.Object3D, boolean>()
  private pendingShaderCompile: { token: number } | null = null
  private shaderCompileToken = 0
  private needsShaderPrecompile = false
  private compiledSceneModes = new Set<string>()
  private lastNightLightKey = ''
  private readonly restoreFrame = (): void => {
    this.trainPrograms = new WeakMap()
    this.compiledSceneModes.clear()
    this.queueShaderPrecompile()
    this.requestRender()
  }
  /** True while dense module staging or parallel shader compilation is still in progress. */
  get isLoading(): boolean {
    return this.pendingModuleStages !== null || this.pendingShaderCompile !== null
  }
  /** Actual GL submissions, independent of RAF cadence while retaining a still frame. */
  framesRendered = 0
  /** Authoritative sim tick ID of the latest snapshot installed in this renderer. */
  lastSnapshotTick = -1
  /** Wall-clock timestamp (`timeOrigin + now`) when `lastSnapshotTick` arrived. */
  lastSnapshotDeliveredAt = 0
  /** Authoritative sim tick ID actually used by the latest submitted frame. */
  lastRenderedTick = -1
  /** Milliseconds between installing `lastRenderedTick` and submitting the frame. */
  lastRenderedLagMs = 0
  onNextFrame?: () => void

  requestRender(): void { this.demand.invalidate() }

  /** Presentation preference only; the sky remains in charge in Hide UI. */
  setVoidColor(color: number, standaloneColor = color): void {
    this.requestRender()
    this.renderer.setClearColor(color)
    this.sky.setVoidColor(color)
    if (this.standalonePresentation) this.ctx.scene.background = new THREE.Color(standaloneColor)
  }

  /** Diagnostics compare actual rendering throughput with the same scene on every RAF. */
  setContinuousRendering(on: boolean): void {
    this.requestRender()
    this.demand.continuous = on
  }

  /** Wait for artwork before attaching the viewer's deferred equipment. */
  async prepareStandaloneArtwork(data: StationData): Promise<void> {
    await Promise.all([
      this.artworkReady,
      ...data.modules.flatMap(m => m.type === 'parked-vehicle'
        ? [preloadParkedModel(m.cfg.variant, this.ctx.graphicsQuality ?? 'high')] : []),
      preloadPassengerAssets(this.ctx.graphicsQuality ?? 'high', data.cityStyle ?? data.city),
      ...(this.ctx.graphicsQuality !== 'low'
        ? [preloadPassengerAssets('low', data.cityStyle ?? data.city)]
        : []),
      data.modules.some(module =>
        module.type === 'linemap' ||
        (module.type === 'tvm' && module.cfg.variant !== 'recharge' && module.cfg.variant !== 'recharge-wall'))
        ? this.ctx.lineMaps?.load(undefined, normalizeCityStyle(data.cityStyle))
        : undefined,
    ])
  }

  /** Independent read-only viewer; its controls never dispatch editor picks. */
  setStandalonePresentation(): void {
    this.requestRender()
    this.standalonePresentation = true
    this.sky.update(false)
    // The floor layout consumes the original module meshes and hides the
    // equipment batches. Building those batches here duplicates the geometry
    // and atlas just before throwing them away, particularly on large stations.
    this.modules.batches.enabled = false
    this.crowd.teleportBetweenStoreys = true
    this.ctx.scene.background = new THREE.Color(0x192532)
    this.ctx.scene.fog = null
    const controls = this.cameraSys.controls
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.PAN }
    controls.enablePan = true
    controls.maxDistance = 1800
    this.setPlaying(false)
  }

  frameStandalonePresentation(): void {
    this.setPreset('iso')
    this.setOrtho(true)
    this.cameraSys.syncOrtho()
    const camera = this.cameraSys.activeCamera()
    camera.updateMatrixWorld()
    const boxes = this.chunks.chunkMeshes.filter(mesh => mesh.visible)
      .map(mesh => mesh.geometry.boundingBox).filter((box): box is THREE.Box3 => !!box)
    for (const root of this.modules.moduleMeshes.children) {
      if (root.visible) boxes.push(new THREE.Box3().setFromObject(root))
    }
    let extent = 0
    for (const bounds of boxes) {
      if (bounds.isEmpty()) continue
      for (const x of [bounds.min.x, bounds.max.x])
        for (const y of [bounds.min.y, bounds.max.y])
          for (const z of [bounds.min.z, bounds.max.z]) {
            const point = new THREE.Vector3(x, y, z).project(camera)
            extent = Math.max(extent, Math.abs(point.x), Math.abs(point.y))
          }
    }
    if (!extent) return
    this.cameraSys.zoomBy(extent / 0.9)
    this.requestRender()
  }

  setStaticDetail(on: boolean): void {
    this.requestRender()
    this.ctx.detailEnabled = on
    this.modules.batches.detailEnabled = on
    this.crowd.applyDetail()
    this.ctx.levelKey = ''; this.level.applyLevel()
  }

  /** Compare fixture approximations while preserving the existing tree/tile detail policy. */
  setEquipmentDetail(on: boolean): void {
    this.requestRender()
    this.modules.batches.equipmentDetailEnabled = on
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    const previous = this.ctx.graphicsQuality
    this.ctx.graphicsQuality = quality
    this.modules.batches.graphicsQuality = quality
    if (previous === quality) return
    if (this.ctx.stationData && !this.standalonePresentation) {
      this.reloadModelsForQuality(quality)
    } else {
      const city = this.ctx.stationData?.cityStyle ?? this.ctx.stationData?.city
      void preloadPassengerAssets(quality, city)
      if (quality !== 'low') void preloadPassengerAssets('low', city)
      this.crowd.switchDetail(quality)
      this.roads.unloadModels()
      this.trains.unloadModels()
      this.ctx.levelKey = ''
      this.level.applyLevel()
    }
    this.requestRender()
  }

  /**
   * Unload all models for the previous LOD tier, switch to `quality`, rebuild
   * only the new tier's models while preserving chunks, finishes, camera,
   * document and simulation state, and wait until the first rebuilt frame paints.
   */
  async switchGraphicsQuality(quality: GraphicsQuality): Promise<void> {
    if (this.ctx.disposed) return
    if (this.ctx.graphicsQuality === quality && (!this.ctx.stationData || this.modules.moduleMeshes.children.length > 0)) {
      return
    }
    this.ctx.graphicsQuality = quality
    this.modules.batches.graphicsQuality = quality
    if (this.ctx.stationData && !this.standalonePresentation) {
      this.reloadModelsForQuality(quality)
    } else {
      const city = this.ctx.stationData?.cityStyle ?? this.ctx.stationData?.city
      void preloadPassengerAssets(quality, city)
      if (quality !== 'low') void preloadPassengerAssets('low', city)
      this.crowd.switchDetail(quality)
      this.roads.unloadModels()
      this.trains.unloadModels()
      this.ctx.levelKey = ''
      this.level.applyLevel()
      this.requestRender()
    }
    const city = this.ctx.stationData?.cityStyle ?? this.ctx.stationData?.city
    const lineStocks = new Set((this.ctx.stationData?.lines ?? []).map(line => line.stock))
    const hasCatenary = (this.ctx.stationData?.lines ?? []).some(line => line.power === 'catenary')
    const hasRoads = (this.ctx.stationData?.modules ?? []).some(m => m.type === 'road')
    await Promise.all([
      preloadPassengerAssets(quality, city),
      ...(quality !== 'low' ? [preloadPassengerAssets('low', city)] : []),
      ...(lineStocks.size > 0 ? [preloadBlenderTrainsForStocks(quality, lineStocks, hasCatenary)] : []),
      ...(hasRoads ? [preloadMovingFleet(quality)] : []),
      preloadBlenderExitsForCity(quality, city),
    ])
    await new Promise<void>((resolve) => {
      if (this.ctx.disposed) { resolve(); return }
      const previous = this.onNextFrame
      let settled = false
      const done = (): void => {
        if (settled) return
        settled = true
        resolve()
      }
      this.onNextFrame = () => {
        previous?.()
        done()
      }
      this.requestRender()
      if (typeof window !== 'undefined') window.setTimeout(done, 250)
      else done()
    })
  }

  private reloadModelsForQuality(quality: GraphicsQuality): void {
    const data = this.ctx.stationData
    if (!data) return
    this.pendingModuleStages?.stages.return(undefined)
    this.pendingModuleStages = null
    this.compiledSceneModes.clear()
    this.queueShaderPrecompile()
    // 1. Unload old-tier visual assets completely before constructing the new tier.
    this.ghostSys.clearModulePreview()
    this.ghostSys.clearFencePreview()
    this.modules.unloadModels()
    this.trains.unloadModels()
    releaseOtherBlenderTrainTiers(quality)
    releaseOtherBlenderExitTiers(quality)
    this.roads.unloadModels()
    this.crowd.switchDetail(quality)
    // 2. Rebuild station modules, trains, crowd and road vehicles at the new tier.
    this.modules.buildModules(data, new Set())
    this.trains.reloadModels()
    this.finishStationBuild(data, true)
  }
  setUpscalingMode(mode: UpscalingMode): void {
    this.requestRender()
    this.upscaler.setMode(mode)
  }
  /** The live animation-frame handle, so `dispose` can stop the loop it started. */
  private raf = 0

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, stencil: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.upscaler = new FsrUpscaler(this.renderer)
    applyStationRenderer(this.renderer)
    this.renderer.shadowMap.enabled = false
    canvas.addEventListener('webglcontextrestored', this.restoreFrame)
    this.renderer.localClippingEnabled = true

    const scene = new THREE.Scene()
    // The scene is the station's world origin. Recomputing its identity
    // matrix forces even baked static descendants to update every frame.
    scene.matrixAutoUpdate = false
    scene.fog = new THREE.Fog(STATION_CLEAR, 120, 320)
    const mats = createMaterials()
    const modelMats = createModelMaterials()
    this.sky = new SkySystem(scene, mats.finish(DEFAULT_MATERIAL),modelMats)
    this.roomNightLights = new RoomNightLights(scene)
    // The station's ad artwork, one cache per scene so every screen shares a
    // texture per poster and nothing re-uploads on a rebuild. The JPEGs decode
    // in the background; until they land a 装饰 screen prints the placeholder
    // face, and `onReady` redraws the modules so every poster appears without a
    // reload — see `render/adArt.ts` for why the pixels are not loaded lazily.
    const ads = createAdArt(this.renderer)
    // The 线网图's poster, one cache per scene: ensureCityMap decodes the selected
    // city in the background and refreshes map roots, so every map hangs the real
    // 线网示意图 without a reload. Until then each prints the **drawn placeholder board**
    // (`render/lineMapFace.ts`), because a material minted around an image-less texture
    // uploads empty and stays blank.
    const lineMaps = createLineMapArt(this.renderer)
    this.ctx = new SceneContextData(scene, mats, modelMats, ads, lineMaps)
    this.ctx.onCalligraphyFontLoaded = () => this.requestRender()
    // Decode in parallel, then refresh the models once. Separate completion
    // callbacks rebuilt the entire station up to three times and could discard
    // views just prepared during opening.
    let artChanged = false
    this.artworkReady = Promise.all([
      this.ctx.ads.load(() => { artChanged = true }),
      loadPictograms(),
      preloadTreeLeafTextures(modelMats),
      preloadPassengerAssets(this.ctx.graphicsQuality ?? 'high'),
      ...(this.ctx.graphicsQuality !== 'low' ? [preloadPassengerAssets('low')] : []),
    ]).then(([, icons]) => {
      if (this.ctx.disposed) return
      this.artReady = true
      if (icons.size > 0) refreshSignFaceMaterial(this.ctx.modelMats)
      if (this.ctx.stationData && !this.standalonePresentation && !this.pendingModuleStages) {
        if (artChanged || icons.size > 0) this.modules.buildModules(this.ctx.stationData, new Set())
        else this.modules.batches.invalidateViews()
        this.ctx.levelKey = ''; this.level.applyLevel()
        this.requestRender()
      }
      const pending = this.pendingBuildViews
      this.pendingBuildViews = null
      if (pending && pending === this.ctx.stationData) this.prepareBuildViews()
    })

    // Light rig: one key + ambient + a soft fill. §2.3 item 3 — and the same call the
    // capture passes make, so the sheets photograph the light the player sees.
    this.setDaylight = addStationLights(scene)

    this.chunks = new ChunkSystem(this.ctx)
    this.plates = new PlateSystem(this.ctx)
    this.plates.budgetedTvRepaint = true
    this.clocks = new ClockSystem(this.ctx)
    this.roads = new RoadTrafficSystem(this.ctx)
    this.trains = new TrainSystem(this.ctx)
    this.trains.onTrainsUpgraded = () => this.requestRender()
    this.lifts = new LiftSystem(this.ctx)
    this.unsubPassengerAssets = subscribePassengerAssets(() => this.requestRender())
    const refreshModels = () => {
      if (this.ctx.disposed || this.blenderRefreshQueued || this.standalonePresentation) return
      const data = this.ctx.stationData
      if (!data) return
      this.blenderRefreshPending = !!this.pendingModuleStages
      if (this.blenderRefreshPending) return
      this.blenderRefreshQueued = true
      queueMicrotask(() => {
        this.blenderRefreshQueued = false
        if (this.ctx.disposed || this.ctx.stationData !== data || this.standalonePresentation || this.pendingModuleStages) return
        const upgradeIds = new Set<string>()
        for (const m of data.modules) {
          if (m.type === 'parked-vehicle' && parkedModelReady(m.cfg.variant, this.ctx.graphicsQuality ?? 'high')) {
            const root = this.modules.moduleRootsById.get(m.id)
            if (root && !root.getObjectByName('blender-parked-vehicle')) upgradeIds.add(m.id)
          }
          if (m.type !== 'exit' || m.cfg.style === 'doorway' || m.cfg.style === 'virtual') continue
          const root = this.modules.moduleRootsById.get(m.id)
          if (root && !root.getObjectByName('blender-exit-shell')) upgradeIds.add(m.id)
        }
        if (upgradeIds.size === 0) return
        const keep = new Set<string>()
        for (const m of data.modules) {
          if (!upgradeIds.has(m.id)) keep.add(m.id)
        }
        this.modules.buildModules(data, new Set(), true, keep)
        this.ctx.levelKey = ''
        this.level.applyLevel()
        this.sectionSys.applyClip()
        this.modules.refreshSelection()
        this.modules.refreshCollisionHighlight()
        this.modules.refreshHoverHighlight()
        this.ghostSys.clearModulePreview()
        this.requestRender()
      })
    }
    this.refreshBlenderModels = refreshModels
    const exits = subscribeBlenderExits(refreshModels)
    const vehicles = subscribeBlenderVehicles(() => {
      this.requestRender()
      refreshModels()
    })
    this.unsubBlenderModels = () => { exits(); vehicles() }
    this.crowd = new CrowdSystem(this.ctx)
    this.modules = new ModuleSystem(this.ctx)
    this.ghostSys = new GhostSystem(this.ctx)
    this.level = new LevelSystem(this.ctx)
    this.grid = new GridSystem(this.ctx)
    this.cameraSys = new CameraSystem(canvas, this.ctx, this.renderer)
    this.sectionSys = new SectionSystem(this.ctx)
    this.cctvMonitors = new CctvMonitorSystem(this.ctx)

    this.trains.level = this.level
    this.modules.trains = this.trains
    this.modules.lifts = this.lifts
    this.modules.crowd = this.crowd
    this.modules.plates = this.plates
    this.modules.clocks = this.clocks
    this.modules.ghost = this.ghostSys
    this.ghostSys.plates = this.plates
    this.ghostSys.modules = this.modules
    this.ghostSys.level = this.level
    this.ghostSys.clocks = this.clocks
    // The slice walks the chunk meshes (`outlineSet`, `levelGroups`) as well as
    // the fixtures and the trains, so all three have to be wired before the
    // first `applyLevel` — which `setStation` calls on the station's first build.
    this.level.chunks = this.chunks
    this.level.crowd = this.crowd
    this.level.modules = this.modules
    this.level.trains = this.trains
    this.cameraSys.modules = this.modules
    this.sectionSys.chunks = this.chunks
    this.sectionSys.crowd = this.crowd
    this.sectionSys.modules = this.modules
    // The cut and the slice are two halves of one picture while 剖切 is on: the
    // plane decides what is invisible, and the slice walk has to clip the ghost and
    // 隐藏墙壁 materials **derived** from the ones it hands over (`applyClip`).
    this.sectionSys.level = this.level
    this.cctvMonitors.level = this.level
    this.cctvMonitors.modules = this.modules
    this.cctvMonitors.chunks = this.chunks
    this.cctvMonitors.crowd = this.crowd
    this.cctvMonitors.trains = this.trains
    this.cctvMonitors.roads = this.roads
    this.cctvMonitors.onTextureUpdated = () => this.requestRender()

    this.cameraSys.setPreset('iso')
    this.animate()
  }

  /* Compatibility with the old public surface. External code (Viewport, the
   * /lab page) only ever used methods, `keys` and `onStats`, but the fields
   * below were public, so they stay readable. */
  get scene(): THREE.Scene {
    // Callers can attach/remove overlays through this compatibility surface.
    this.requestRender()
    return this.ctx.scene
  }

  get mats(): MaterialSet {
    return this.ctx.mats
  }

  get modelMats(): ModelMaterials {
    return this.ctx.modelMats
  }

  get solid(): Set<number> {
    return this.ctx.solid
  }

  get camera(): THREE.PerspectiveCamera {
    return this.cameraSys.camera
  }

  get ortho(): THREE.OrthographicCamera {
    return this.cameraSys.ortho
  }

  get controls(): import('three/examples/jsm/controls/OrbitControls.js').OrbitControls {
    return this.cameraSys.controls
  }

  /** Keys held for WASD panning and the Ctrl+Q/E vertical pan; the viewport keeps this in sync. */
  get keys(): Set<string> {
    return this.ctx.keys
  }

  /* ------------------------------------------------------------ station */

  setMovingModule(id: string | null): void {
    this.requestRender()
    this.ghostSys.movingModuleId = id
    this.modules.setMovingModule(id)
  }

  private loadingMapCities = new Set<CityStyle>()
  /** Decode only the selected city's supplied poster; refresh map roots without a document edit. */
  private ensureCityMap(data: StationData): void {
    const art=this.ctx.lineMaps,city=normalizeCityStyle(data.cityStyle)
    if(!art||art.ready(city)||this.loadingMapCities.has(city))return
    this.loadingMapCities.add(city)
    void art.load(undefined,city).then(()=>{
      this.loadingMapCities.delete(city)
      const current=this.ctx.stationData
      if(this.ctx.disposed||!current||normalizeCityStyle(current.cityStyle)!==city||!art.ready(city))return
      const keep=new Set(current.modules.filter(m=>m.type!=='linemap').map(m=>m.id))
      this.plates.repaintTvmScreens()
      this.trains.repaintPresentation(current)
      if (keep.size < current.modules.length) {
        this.modules.buildModules(current,new Set(),true,keep)
        this.ctx.levelKey='';this.level.applyLevel();this.sectionSys.applyClip()
        this.modules.refreshSelection();this.ghostSys.clearModulePreview()
      }
      this.requestRender()
    })
  }

  private retainFinishes(previous: StationData | null, next: StationData): void {
    const mats = this.ctx.mats
    if (mats.hasCustomFinishes && !mats.hasCustomFinishes()) return
    if (previous && !mats.hasUnretainedCustomFinishes?.()) {
      let droppedCustom = false
      if (previous.cells !== next.cells) {
        const edit = localCellEdit(previous, next)
        if (!edit) { mats.retain(finishesInUse(next)); return }
        droppedCustom = edit.removed.some(cellHasCustomFinish)
      }
      if (!droppedCustom && previous.modules !== next.modules) {
        for (const m of changedModules(previous, next)) {
          if (moduleHasCustomFinish(m)) { droppedCustom = true; break }
        }
      }
      if (!droppedCustom && previous.groundFaces !== next.groundFaces) {
        droppedCustom = true
      }
      if (!droppedCustom) return
    }
    mats.retain(finishesInUse(next))
  }

  setStation(data: StationData, trackCells: Set<number> = new Set(), effective?: Cell[]): void {
    this.ghostSys.restorePortals()
    if (this.sky.setStyle(data.skyStyle)) this.requestRender()
    this.requestRender()
    if (this.pendingModuleStages) {
      this.pendingModuleStages.stages.return(undefined)
      this.pendingModuleStages = null
    }
    refreshCityTrainMark(this.ctx.modelMats.trainMark, data.cityStyle)
    refreshNanjingTrainMark(this.ctx.modelMats.nanjingTrainMark, data.cityStyle)
    this.trains.setDriverCity(data.cityStyle ?? data.city)
    const previousData = this.ctx.stationData
    if (!this.standalonePresentation && previousData && isZoneMetadataOnlyEdit(previousData, data) && this.modules.adoptStationData(data)) {
      this.ctx.stationData = data
      this.chunks.adoptZoneMetadataEdit(previousData, data, effective)
      this.requestRender()
      return
    }
    this.ctx.levelBase = data.levelBase ?? 0
    this.ctx.storeyHeight = data.storeyHeight ?? STOREY_HEIGHT
    this.ctx.floors = data.floors
    // A sign-board preview changes no cell and no other module, so the chunks
    // this meshes are identical: only that sign's own model and plates are
    // rebuilt, and the chunk remesh plus the station-wide plate repaints are
    // skipped. A delete lands here too — it only takes marks off one board —
    // which is what keeps dragging a tile to the bin from freezing the modal.
    // Ordinary equipment has no chunk geometry. Functional machines/barriers
    // still update worker routing, while only changed or dependent models rebuild.
    // Anything else takes the full path below.
    const signOnly = this.modules.signBoardsOnlyChanged(data)
    const equipmentOnly = signOnly === null && this.modules.equipmentOnlyChanged(data)
    const groundOnly = !equipmentOnly && signOnly === null && this.modules.equipmentContentChanged(data)
    if (signOnly !== null || equipmentOnly) this.ctx.stationData = data
    else this.chunks.prepareStation(data, effective, groundOnly)
    // A painted colour the document no longer holds can go: each finish material
    // wraps a 128² canvas texture, and the colour picker hands out a new id per
    // shade, so a long painting session used to keep every shade it ever tried.
    this.retainFinishes(previousData, data)
    this.ghostSys.clearModulePreview()
    const retainedModules = this.modules.retainPaintedModules(data)
    const floorsKeep = (signOnly === null && !equipmentOnly && !retainedModules && previousData)
      ? floorsOnlyKeepIds(previousData, data)
      : null
    // A 指示牌 prints the station's lines, so a line edit reprints every face
    // already hanging before the rebuild replaces them — and the two 装饰 pieces that
    // carry the station's own words, a 站名's name and a 线网图's network, are
    // reprinted for the same reason: a rename or a recoloured line reaches the wall.
    if (signOnly === null && !equipmentOnly && !retainedModules && !floorsKeep && !this.modules.hasSameMetadata(data)) {
      this.plates.redrawSignPlates(previousData ?? undefined)
      this.plates.redrawDecorPlates(previousData ?? undefined)
    }
    if (signOnly === null && !equipmentOnly) {
      this.chunks.meshStation(groundOnly)
    }
    const isFullStationLoad = !previousData || Math.abs(previousData.modules.length - data.modules.length) > 1000
    let stagingDense = false
    if (this.standalonePresentation && !previousData) {
      const stages = this.modules.buildModuleStages(data, false, undefined, isExplodedStructure)
      if (!stages.next().done) this.explodedModuleStages = stages
    } else if (!retainedModules) {
      const canStageDense = !this.standalonePresentation && signOnly === null && !equipmentOnly && !floorsKeep &&
        !this.suspended && typeof requestAnimationFrame === 'function' &&
        isDenseStation(data.modules.length) &&
        isFullStationLoad
      if (canStageDense) {
        const stages = this.modules.buildModuleStages(data, true, undefined, undefined, { sliceBudgetMs: 16, batchDoors: true })
        if (!stages.next().done) {
          this.pendingModuleStages = { stages, data }
          stagingDense = true
        }
      } else {
        const keepIds = floorsKeep ?? (signOnly === null ? undefined : new Set(data.modules.map((m) => m.id).filter((id) => id !== signOnly)))
        this.modules.buildModules(
          data,
          trackCells,
          true,
          keepIds,
        )
      }
    }
    if (isFullStationLoad || stagingDense) {
      this.compiledSceneModes.clear()
      this.queueShaderPrecompile()
    }
    // `meshStation` clears the level key because it rebuilds the meshes the slice
    // dresses; both fast paths above skip it, so clear it here instead — otherwise
    // the trailing `applyLevel` early-outs and neither new-group storey visibility
    // nor the cross-module batches (`syncBatches`) catch the added/removed groups.
    // A deleted shelf kept drawing its batched body until a reload for exactly this.
    if ((signOnly !== null || equipmentOnly || floorsKeep !== null) && !retainedModules) this.ctx.levelKey = ''
    if (signOnly !== null) this.repaintSignPreview(data, signOnly)
    this.grid.buildGrid()
    if (!stagingDense) {
      this.finishStationBuild(data, false)
    } else {
      this.cameraSys.setPickables([...this.chunks.chunkMeshes, ...this.chunks.wallPick.children, ...this.lifts.liftPickMeshes])
      this.level.applyLevel()
      this.sectionSys.applyClip()
    }
  }

  private finishStationBuild(data: StationData, clearLevelKey: boolean): void {
    if (this.blenderRefreshPending) this.refreshBlenderModels()
    if (clearLevelKey) this.ctx.levelKey = ''
    if (!this.standalonePresentation) this.cctvMonitors.syncMonitors(data)
    this.cameraSys.setPickables([...this.chunks.chunkMeshes, ...this.chunks.wallPick.children, ...this.lifts.liftPickMeshes])
    this.level.applyLevel()
    // A rebuild mints fresh chunk, crowd and module materials, which are not
    // clipped until this walks them again — and a cut that is on has to stay on.
    this.sectionSys.applyClip()
    // Rebuild the selection box against the freshly built modules, so an edit
    // does not drop the highlight.
    this.modules.refreshSelection()
    this.modules.refreshCollisionHighlight()
    this.modules.refreshHoverHighlight()
    if (!this.standalonePresentation) {
      this.ensureCityMap(data)
      // The bounded service fleet is opening preparation, not station drawing:
      // no consist can arrive while the station opens paused (`loadSim` reports
      // `playing: false`), and building it here keeps the loading shell up for
      // 1.6–4.9 s on the shipped demos. Prepare it once the browser is idle
      // after this install — an idle callback runs after the station's first
      // paint, so the player sees the station before the fleet walk starts. The
      // 2 s timeout keeps the fleet ready even on a busy thread, and `setTrains`
      // still builds any consist that arrives before it.
      if (!this.suspended) this.scheduleFleetPreparation(data)
    }
    this.requestRender()
  }

  /** Prepare the bounded service fleet after the station is on screen. */
  private scheduleFleetPreparation(data: StationData): void {
    const run = (): void => {
      if (this.ctx.disposed || this.suspended || data !== this.ctx.stationData) return
      // A fleet that did not change must not request a frame: invisible edits
      // still open normally and stay frameless.
      if (this.trains.prepareForStation(data)) this.requestRender()
    }
    // A repeat for the same document (an edit) only needs the early-out in
    // `prepareForStation`; a newer install supersedes an older pending one
    // because `run` compares the document identity.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2000 })
    else window.setTimeout(run, 0)
  }

  /** Nonstructural edits keep cache metadata current. Visible artwork repaints
   * its owned resources; invisible settings retain the framebuffer as well. */
  updatePopulationData(data: StationData): boolean {
    if (this.sky.setStyle(data.skyStyle)) this.requestRender()
    const previous = this.ctx.stationData
    const edit = previous && populationEdit(previous, data)
    if (edit && hasPresentationEdit(edit)) {
      const candidates = this.modules.presentationKeepIds(data)
      if (!candidates) return false
      this.ctx.stationData = data
      refreshCityTrainMark(this.ctx.modelMats.trainMark, data.cityStyle)
      refreshNanjingTrainMark(this.ctx.modelMats.nanjingTrainMark, data.cityStyle)
      this.trains.repaintPresentation(data)
      this.plates.redrawSignPlates(previous ?? undefined)
      this.plates.redrawDecorPlates(previous ?? undefined)
      const keep = this.modules.repaintPresentation(data,candidates)
      if (keep.size === data.modules.length) this.modules.updatePopulationData(data)
      else {
        const previousScreens = new Map<string, THREE.Object3D>(
          this.trains.psdGroups.map(({ group }) => [group.userData.moduleId, group]),
        )
        this.modules.buildModules(data, new Set(), true, keep)
        this.trains.restoreScreenDoors(previousScreens)
        this.ctx.levelKey = ''
        this.level.applyLevel()
        this.sectionSys.applyClip()
        this.modules.setMovingModule(this.ghostSys.movingModuleId)
        this.modules.refreshSelection()
        this.modules.refreshCollisionHighlight()
        this.modules.refreshHoverHighlight()
      }
      this.plates.refreshSettings()
      this.ensureCityMap(data)
      this.cctvMonitors.refreshAll()
      this.requestRender()
      return true
    }
    if (!this.modules.updatePopulationData(data)) return false
    this.ctx.stationData = data
    if (edit && (edit.settings || edit.headways)) {
      this.plates.refreshSettings()
      this.requestRender()
    }
    return true
  }

  /**
   * Repaint the one sign a boards-only change belongs to, after its model was
   * rebuilt. The model carries the new panel size; this repaints the retained
   * same-size plates with the new boards, so a reorder — or a delete that keeps
   * the panel — mints no new canvas.
   */
  private repaintSignPreview(data: StationData, signId: string): void {
    const mod = data.modules.find((m) => m.id === signId)
    if (!mod || mod.type !== 'sign') return
    const boards = mountedSignBoards(mod.cfg.mount, signBoardsOf(mod.cfg, data))
    this.plates.repaintSignPreview(signId, boards, data.lines, data.cityStyle)
  }

  /**
   * The 剖切 surface a station defaults to: the middle of its plan, on the
   * storey being edited, looking +y — the fixed cut of the old toggle, now the
   * starting point the drag slides away from. Called once per station, so an edit
   * never throws away the cut the player placed.
   */
  defaultSection(): Section {
    const b = this.ctx.bounds
    const anchor: [number, number, number] = Number.isFinite(b.min.x)
      ? [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, this.ctx.activeZ]
      : [0, 0, this.ctx.activeZ]
    return { anchor, orientation: { azimuth: DEFAULT_SECTION_AZIMUTH }, offset: 0 }
  }

  /**
   * Highlight one placed module with a world-space box, or clear it with null.
   * The id is remembered, so a `setStation` rebuild re-finds the module.
   */
  setSelection(moduleId: string | null): void {
    this.requestRender()
    this.modules.setSelection(moduleId)
  }

  /** Blue outline for the equipment currently under a tool pointer. */
  setHoverHighlight(moduleId: string | null): void {
    this.requestRender()
    this.modules.setHoverHighlight(moduleId)
  }

  /**
   * Highlight the placed modules a blocked preview collides with — the
   * offending pieces beside the red ghost itself. Ids are remembered, so a
   * `setStation` rebuild re-finds the modules. Pass null or an empty list to
   * clear.
   */
  setCollisionHighlight(moduleIds: readonly string[] | null): void {
    this.requestRender()
    this.modules.setCollisionHighlight(moduleIds)
  }

  /**
   * The simulation clock, printed in the plate's information column and **pointed at** by
   * every 时钟's hands. Called from the worker's state frame. When the printed minute changes,
   * every plate is redrawn in place — the meshes keep their geometry and material, so nothing
   * rebuilds but the pixels — while the hands are swept between snapshots every frame.
   */
  setSimClock(simTime: number, services: TrainService[] = []): void {
    this.requestRender()
    this.sky.setSimTime(simTime)
    this.daylight = outdoorDaylight(simTime)
    this.plates.setSimClock(simTime, services)
    this.clocks.setSimTime(simTime, services)
    this.roads.setSimTime(simTime)
  }

  setTrains(buffer: Float32Array, driverRuns?: readonly TrainDriverRun[]): void {
    this.requestRender()
    // The exploded viewer receives this same worker frame. Keep the editor's
    // latest poses, but do not build a second invisible consist during playback.
    if (this.suspended) { this.deferredTrains = { buffer, driverRuns }; return }
    if(this.explodedLayout)this.layoutTrains=buffer
    this.trains.setTrains(this.explodedLayout?.offsetPoses(buffer,10,trainOriginForScale(trainScaleForStorey()))??buffer, driverRuns)
  }

  setLifts(buffer: Float32Array): void {
    this.requestRender()
    this.lifts.setLifts(buffer)
    if (this.standalonePresentation) for (const rig of this.lifts.liftRigs) {
      rig.cabin.visible = rig.have && (rig.side & EXPLODED_LIFT_ABSENT) === 0
    }
  }

  /* ------------------------------------------------------------- levels */

  setLevel(z: number, ghost: boolean): void {
    this.pendingPrewarm = null
    this.requestRender()
    this.level.setLevel(z, ghost)
    this.grid.buildGrid()
  }

  /** Opening work only: prepare both Q/E neighbours of the actual editing storey
   * non-blockingly, one adjacent storey per animation frame. */
  prepareBuildViews(): void {
    this.requestRender()
    if (!this.artReady) {
      this.pendingBuildViews = this.ctx.stationData
      return
    }
    if (this.ctx.cutaway || this.ctx.hideUI || this.chunks.levelGroups.size === 0) return
    if (isDenseStation(this.ctx.stationData?.modules.length ?? 0)) return
    const data = this.ctx.stationData
    if (!data) return
    const levels = this.level.adjacentViewLevels()
    if (levels.length === 0) return
    this.pendingPrewarm = { data, levels, index: 0, selectionDone: false }
  }

  private stepBuildViewsPrewarm(): boolean {
    const task = this.pendingPrewarm
    if (!task) return false
    if (
      task.data !== this.ctx.stationData ||
      this.ctx.cutaway ||
      this.ctx.hideUI ||
      this.chunks.levelGroups.size === 0 ||
      task.index >= task.levels.length
    ) {
      this.pendingPrewarm = null
      return false
    }
    const level = task.levels[task.index++]!
    if (task.index >= task.levels.length) this.pendingPrewarm = null
    // Populate the renderer's buffer/program caches one storey per frame so
    // station opening never stalls the main thread across all neighbours at once.
    const target = new THREE.WebGLRenderTarget(1, 1)
    const previous = this.renderer.getRenderTarget()
    try {
      if (!task.selectionDone) {
        task.selectionDone = true
        this.modules.prepareSelection(helper => this.renderer.compile(helper, this.cameraSys.activeCamera(), this.ctx.scene))
      }
      this.renderer.setRenderTarget(target)
      this.level.prepareViews([level], () => {
        const camera = this.cameraSys.activeCamera()
        camera.updateMatrixWorld()
        this.modules.batches.updateDetail(camera, this.renderer.domElement.clientHeight)
        this.modules.surfaces.updateDetail(camera)
        this.modules.batches.withHiddenSources(camera, () =>
          this.modules.moduleMeshes.withVisibleRoots(() => this.renderer.render(this.ctx.scene, camera)))
        this.framesRendered++
      })
    } finally {
      this.renderer.setRenderTarget(previous)
      target.dispose()
    }
    return true
  }

  /** 隐藏天花板: stop hiding the ceilings of the storey above the active one. */
  setAutoCeiling(on: boolean): void {
    this.requestRender()
    this.level.setAutoCeiling(on)
  }

  setHideRoof(on: boolean): void {
    this.requestRender()
    this.level.setHideRoof(on)
  }

  /**
   * 剖切: the placed cut surface (`render/section.ts`). The plane is written in
   * place, so sliding the cut costs two numbers rather than a rebuild — but the
   * **materials** are only re-listed when the cut is switched on or off, which
   * is the only time the plane's membership changes.
   */
  setSection(section: Section, on: boolean): void {
    this.requestRender()
    const wasOn = this.sectionSys.on
    this.sectionSys.setSection(section, on)
    if (wasOn !== on) this.sectionSys.applyClip()
  }

  /**
   * 隐藏剖切面: keep the clip, put the section's own drawing away — the sheet,
   * its border and grid, and the direction arrow (`SectionSystem`). With it off
   * there is nothing to grab, so the surface stops taking the pointer too.
   */
  setSectionSurface(on: boolean): void {
    this.requestRender()
    this.sectionSys.setSurfaceVisible(on)
  }

  /**
   * The store's 剖切 flag, for callers that only carry the toggle. It reaches the
   * **storey walk** as well as the clip, because while a cut is on the slice is put
   * away: Q/E stop choosing a storey to ghost (`levelSlicing.sliceOptions` takes the
   * cut), so the only thing hiding any of the station is the plane — and the walk is
   * what restates the plane on the materials it derives from the clipped ones.
   */
  setCutaway(on: boolean): void {
    this.requestRender()
    if (this.level.cutaway === on) return
    this.level.setCutaway(on)
    // The walk has just dressed every mesh again, so the clip has to be re-stated
    // over the result: the plane decides what is invisible, not the slice.
    this.sectionSys.applyClip()
  }

  /** The section surface under the pointer — the handle a slide grabs. */
  sectionHit(clientX: number, clientY: number): boolean {
    return this.sectionSys.hit(clientX, clientY, this.renderer.domElement, this.cameraSys.activeCamera())
  }

  /** Where the pointer's ray meets the section plane, for a slide. */
  sectionPoint(clientX: number, clientY: number): [number, number, number] | null {
    return this.sectionSys.rayPoint(clientX, clientY, this.renderer.domElement, this.cameraSys.activeCamera())
  }

  /**
   * The cut's axis as the drag needs it: the direction it slides, in **canvas
   * pixels per metre**, so the pointer's travel on screen can be read as metres
   * of cut.
   *
   * This is what makes the mouse do exactly one thing. The pointer is measured
   * along this screen line, and a step across it counts for nothing, so the cut
   * only ever moves the way `R`'s turn points it — no reading a sideways drag as
   * a slide just because the camera happens to be oblique. The span is a length,
   * so a drag feels the same in a plan as in a corner isometric.
   *
   * A zero-length axis means the cut slides straight at the camera: there is no
   * screen direction that moves it, so the drag stands still rather than running
   * away (`app/Viewport.tsx` gives up on the grab).
   */
  sectionDragAxis(): { axis: [number, number]; span: number } {
    const n = sectionNormal(this.ctx.section.orientation)
    const c = this.ctx.bounds.getCenter(new THREE.Vector3())
    const origin: Vec3 = [c.x, c.y, c.z]
    const a = this.sectionScreenPoint(origin)
    const b = this.sectionScreenPoint([origin[0] + n[0], origin[1] + n[1], origin[2] + n[2]])
    if (!a || !b) return { axis: [0, 0], span: 0 }
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const span = Math.hypot(dx, dy)
    if (span < 1e-6) return { axis: [0, 0], span: 0 }
    return { axis: [dx / span, dy / span], span }
  }

  /** A station-space point in canvas-relative CSS pixels, or null behind the camera. */
  /** Centre an editor preview without changing the player's viewing direction. */
  framePreview(x: number, y: number, z: number, span?: number): void {
    const delta = new THREE.Vector3(x,y,z).sub(this.controls.target)
    this.controls.target.add(delta)
    this.camera.position.add(delta)
    this.controls.update()
    if (span) {
      const visible = this.cameraSys.activeCamera() === this.ortho
        ? this.ortho.top - this.ortho.bottom
        : 2 * this.controls.getDistance() * Math.tan(this.camera.fov * Math.PI / 360)
      this.zoomBy(span / (visible * Math.min(1,this.camera.aspect)))
    }
    this.requestRender()
  }

  sectionScreenPoint(point: Vec3): [number, number] | null {
    const v = new THREE.Vector3(point[0], point[1], point[2]).project(this.cameraSys.activeCamera())
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return null
    const size = this.renderer.getSize(new THREE.Vector2())
    return [((v.x + 1) / 2) * size.x, ((1 - v.y) / 2) * size.y]
  }

  setSectionHover(on: boolean): void {
    this.requestRender()
    this.sectionSys.setHover(on)
  }

  /**
   * 隐藏界面: the drawing lattice and its cell cursor off the picture, and the
   * storey slice put away with them.
   *
   * One flag per system that owns a drawing, rather than a hard
   * `setGridVisible(false)` and a ghost material set on the rail's behalf: the
   * grid and the slice are the same picture seen twice, and one owner each keeps
   * them from disagreeing (`GridSystem`, `LevelSystem.setHideUI`).
   */
  setHideUI(on: boolean): void {
    this.requestRender()
    this.grid.setHideUI(on)
    this.level.setHideUI(on)
    // Reapply the quality policy; Hide UI removes storey reduction, while Low stays reduced.
    this.crowd.applyDetail()
  }

  /** 隐藏墙壁: fade every wall and platform screen door, or restore them. */
  setHideWalls(on: boolean): void {
    this.requestRender()
    this.level.setHideWalls(on)
  }

  /**
   * 隐藏地面: draw the street plane, or take it away. It reaches the storey walk
   * and nothing else: the street is meshed as its own pass
   * (`ChunkSystem.meshStation`), so the toggle is a `visible` flag on meshes that
   * already exist — no rebuild, no document write, and the walk graph is
   * untouched (`sim/ground.ts` still walks the same window).
   */
  setHideGround(on: boolean): void {
    this.requestRender()
    this.level.setHideGround(on)
  }

  /* -------------------------------------------------------------- agents */

  setStaff(roster: Parameters<CrowdSystem['staff']['setRoster']>[0]): void {
    if (this.crowd.staff.setRoster(roster)) this.requestRender()
  }

  setAgents(buffer: Float32Array, count: number, intervalMs: number, tick?: number): void {
    this.requestRender()
    if (tick !== undefined) {
      this.lastSnapshotTick = tick
      this.lastSnapshotDeliveredAt = performance.timeOrigin + performance.now()
    }
    if(this.explodedLayout)this.layoutAgents={buffer,count,intervalMs}
    const poses=this.explodedLayout?.offsetPoses(buffer.subarray(0,count*6),6,0,this.layoutPassengerFloors)
    this.crowd.setAgents(poses??buffer, poses?poses.length/6:count, intervalMs,poses?this.layoutPassengerFloors:undefined)
  }

  setPlaying(on: boolean): void {
    this.requestRender()
    const now = performance.now()
    this.playing = on
    this.crowd.setPlaying(on, now)
    this.lifts.setPlaying(on)
    this.trains.setPlaying(on, now)
    if (!on) {
      this.trains.drainAudioEvents()
      this.crowd.drainAudioEvents()
      this.onAudioFrame?.({ position: [0, 0, 0], right: [1, 0, 0], sources: [], events: [], playing: false })
    }
  }

  setDensity(nodes: Float32Array, density: Float32Array, on: boolean): void {
    this.requestRender()
    this.crowd.setDensity(nodes, density, on)
  }

  setOverlayVisible(on: boolean): void {
    this.requestRender()
    this.crowd.setOverlayVisible(on)
  }

  clearDensity(): void {
    this.requestRender()
    this.crowd.clearDensity()
  }

  /** 区域 map visibility alone, so an unchanged map is not rebuilt to show it. */
  setZoneOverlayVisible(on: boolean): void {
    this.requestRender()
    this.crowd.setZoneOverlayVisible(on)
  }

  setZoneOverlay(
    quads: Float32Array,
    zones: Uint8Array,
    labels: Array<{ x: number; y: number; z: number; zone: number; label?: string }>,
    on: boolean,
    resolvedPolys?: readonly import('../../sim/zoneTiles.ts').ResolvedZonePoly[] | null,
  ): void {
    this.requestRender()
    this.crowd.setZoneOverlay(quads, zones, labels, on, resolvedPolys)
  }

  setAgentsVisible(on: boolean): void {
    this.requestRender()
    this.crowd.setAgentsVisible(on)
    this.trains.setDriversVisible(on)
  }

  /**
   * The 选择 tool's route preview: one passenger's remaining walk as xyz
   * waypoints, drawn as a light-blue line on the floor (`CrowdSystem.setRoute`).
   */
  setRoute(points: Float32Array, agentId: number): void {
    this.requestRender()
    this.crowd.setRoute(points, agentId)
  }

  setStaffSelection(id: string | null): void {
    this.requestRender()
    this.crowd.setStaffSelection(id)
  }

  /** Reuse the pointer event's geometry intersections for person occlusion. */
  pickPerson(clientX: number, clientY: number): number | StaffTarget | null {
    const hit = this.cameraSys.pick(clientX, clientY, this.ctx.activeZ, true)
    const cam = this.cameraSys.activeCamera()
    const blocker = hit && hit.solid
      ? -new THREE.Vector3(...hit.point).applyMatrix4(cam.matrixWorldInverse).z
      : Infinity
    const visitPeople = (visit: VisitStaffTarget) => {
      this.crowd.staff.visitTargets(visit)
      this.trains.visitDrivers(visit)
    }
    const person = this.crowd.pickPerson(clientX, clientY, cam, this.renderer.domElement.getBoundingClientRect(), blocker,
      visitPeople, this.sectionSys.on ? this.sectionSys.plane : undefined)
    return person === -1 ? null : person
  }

  /* ------------------------------------------------------------- camera */

  setPreset(name: 'iso' | 'plan' | 'front' | 'side' | 'custom'): void {
    this.requestRender()
    this.cameraSys.setPreset(name)
  }

  setOrtho(on: boolean): void {
    this.requestRender()
    this.cameraSys.setOrtho(on)
  }

  setEdgeScrolling(on: boolean): void {
    this.requestRender()
    this.cameraSys.setEdgeScrolling(on)
  }

  frame(): void {
    this.cameraSys.frame()
  }

  setViewDirection(dir: THREE.Vector3, useOrtho: boolean): void {
    this.requestRender()
    this.cameraSys.setViewDirection(dir, useOrtho)
  }

  zoomBy(factor: number): void {
    this.requestRender()
    this.cameraSys.zoomBy(factor)
  }

  orbitBy(dxPx: number, dyPx: number): void {
    this.requestRender()
    this.cameraSys.orbitBy(dxPx, dyPx)
  }

  panByScreenFraction(rightFraction: number, forwardFraction: number): void {
    this.requestRender()
    this.cameraSys.panByScreenFraction(rightFraction, forwardFraction)
  }

  /** The perspective lens, in degrees (`CameraSystem.fov`). */
  fov(): number {
    return this.cameraSys.fov()
  }

  /** Set the perspective lens, in degrees; the flat ortho views are unaffected. */
  setFov(deg: number): void {
    this.requestRender()
    this.cameraSys.setFov(deg)
  }

  /* -------------------------------------------------------------- ghosts */

  setCursor(cell: [number, number, number] | null, valid = true, matchShape = false, selected?: Cell): void {
    this.requestRender()
    this.grid.setCursor(cell, valid, matchShape, selected)
  }

  setGhost(
    cells: Array<[number, number, number]>,
    kind: 'add' | 'remove',
    colour = 0xff5d5d,
    thin?: ReadonlyMap<number, CellShape>,
    refused?: ReadonlyArray<[number, number, number]>,
    axis = 0,
    stroke?: Array<[number,number,number]>,
    shape?: {tiles:Cell[];hidden:Set<Cell>},
  ): void {
    this.requestRender()
    this.ghostSys.setGhost(cells, kind, colour, thin, refused, axis, stroke, shape, this.chunks.chunkMeshes)
  }

  setFaceGhost(
    cells: Array<[number, number, number]>,
    face: Face,
    colour: number,
    liftAboveSurfaces = false,
    groundFaces?: readonly GroundFaceTarget[],
  ): void {
    this.requestRender()
    this.ghostSys.setFaceGhost(cells, face, colour, liftAboveSurfaces, groundFaces)
  }

  setPolygonFaceGhost(
    polys: ReadonlyArray<{ poly: readonly [number, number][]; z: number }>,
    colour: number,
  ): void {
    this.requestRender()
    this.ghostSys.setPolygonFaceGhost(polys, colour)
  }

  setTrackFaceGhost(track:Extract<Module,{type:'track'}>,face:Face|null,colour:number) {
    this.requestRender()
    this.ghostSys.setTrackFaceGhost(track,face,colour)
  }

  setBoxFaceGhost(bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }, face: Face | null, colour: number): void {
    this.requestRender()
    this.ghostSys.setBoxFaceGhost(bounds, face, colour)
  }

  appendFaceGhost(
    cells: Array<[number, number, number]>,
    face: Face,
    colour: number,
    liftAboveSurfaces = false,
    groundFaces?: readonly GroundFaceTarget[],
  ): void {
    this.requestRender()
    this.ghostSys.appendFaceGhost(cells, face, colour, liftAboveSurfaces, groundFaces)
  }

  setMultiFaceGhost(targets: ReadonlyArray<{ cell: [number, number, number]; face: Face }>, colour: number): void {
    this.requestRender()
    this.ghostSys.setMultiFaceGhost(targets, colour)
  }

  appendMultiFaceGhost(targets: ReadonlyArray<{ cell: [number, number, number]; face: Face }>, colour: number): void {
    this.requestRender()
    this.ghostSys.appendMultiFaceGhost(targets, colour)
  }

  clearFaceGhost(): void {
    this.requestRender()
    this.ghostSys.clearFaceGhost()
  }

  transformQuick(x:number,y:number,turn:number,lift:number): void {
    this.ghostSys.transformQuick(x,y,turn,lift)
    this.requestRender()
  }

  setQuickPreview(data: StationData, x: number, y: number, blocked: boolean, caps?:ReadonlySet<Cell>): void {
    this.requestRender()
    this.ghostSys.setQuickPreview(data,x,y,blocked,this.chunks.chunkMeshes,caps)
  }

  setModulePreview(mod: Module | readonly Module[] | null, blocked = false, tintOverride?: number): void {
    this.requestRender()
    this.ghostSys.setModulePreview(mod, blocked, tintOverride)
  }
  setRoadNodePreview(nodes:readonly {x:number;y:number;z:number}[],from?:[number,number],to?:[number,number],z=this.ctx.activeZ):void {
    this.requestRender()
    this.ghostSys.setRoadNodePreview(nodes,from,to,z)
  }

  setFencePreview(mods: Module[] | null, blocked = false): void {
    this.requestRender()
    this.ghostSys.setFencePreview(mods, blocked)
  }

  setBuildAxis(axis:number): void {
    this.grid.setBuildAxis(axis)
    this.requestRender()
  }

  setGridVisible(on: boolean): void {
    this.requestRender()
    this.grid.setGridVisible(on)
  }

  /* -------------------------------------------------------------- picking */

  withPointerPick<T>(action: () => T): T {
    return this.cameraSys.withPointerPick(action)
  }

  pick(clientX: number, clientY: number, workPlaneZ: number): PickResult | null {
    return this.cameraSys.pick(clientX, clientY, workPlaneZ)
  }

  pickPlacement(clientX: number, clientY: number, workPlaneZ: number): PickResult | null {
    return this.cameraSys.pick(clientX, clientY, workPlaneZ, true)
  }

  pickHorizontalPlane(clientX: number, clientY: number, height: number, anchorZ: number): PickResult | null {
    return this.cameraSys.pickHorizontalPlane(clientX, clientY, height, anchorZ)
  }

  pickVerticalPlane(
    clientX: number,
    clientY: number,
    axis: 'x' | 'y',
    planeCoord: number,
    anchorCoord: number,
  ): [number, number, number] | null {
    return this.cameraSys.pickVerticalPlane(clientX, clientY, axis, planeCoord, anchorCoord)
  }

  pickWalkPoint(clientX: number, clientY: number, workPlaneZ: number, allFloors = false): { x: number; y: number; z: number; yaw: number } | null {
    return this.cameraSys.pickWalkPoint(clientX, clientY, workPlaneZ, allFloors)
  }

  setWalkDropRing(target: { x: number; y: number; z: number; valid: boolean } | null): void {
    this.ghostSys.setWalkDropRing(target)
    this.requestRender()
  }

  setWalkDropHighlight(rects: ReadonlyArray<[number, number, number, number, number]> | null): void {
    this.ghostSys.setWalkDropHighlight(rects)
    this.requestRender()
  }

  beginWalkMode(eyeX: number, eyeY: number, eyeZ: number, yaw: number): void {
    this.walkActive = true
    this.ghostSys.setWalkDropRing(null)
    this.ghostSys.setWalkDropHighlight(null)
    this.cameraSys.beginWalkView(eyeX, eyeY, eyeZ, yaw)
    this.requestRender()
  }

  setWalkPose(eyeX: number, eyeY: number, eyeZ: number, yaw: number, pitch: number, dt: number): void {
    this.cameraSys.setWalkPose(eyeX, eyeY, eyeZ, yaw, pitch, dt)
    this.requestRender()
  }

  setWalkLiftOverride(override: WalkLiftOverride | null): void {
    this.lifts.setWalkLiftOverride(override)
    this.requestRender()
  }

  setWalkDoorOverrides(overrides: ReadonlyMap<string, number> | null): void {
    this.crowd.setWalkDoorOverrides(overrides)
    if (overrides && overrides.size > 0) this.requestRender()
  }

  getWalkTrains(): WalkTrain[] {
    return this.trains.liveWalkTrains()
  }

  endWalkMode(relocate = false): void {
    this.walkActive = false
    this.onWalkTick = null
    this.lifts.setWalkLiftOverride(null)
    this.crowd.setWalkDoorOverrides(null)
    this.cameraSys.endWalkView(relocate)
    this.requestRender()
  }

  pickModule(clientX: number, clientY: number, psdCoverSupport = false): string | null {
    return this.cameraSys.pickModule(clientX, clientY, psdCoverSupport)
  }

  pickModuleSurface(clientX: number, clientY: number): { moduleId: string; normal: [number, number, number] } | null {
    const hit = this.cameraSys.pickModuleSurfaceHit(clientX, clientY)
    return hit ? { moduleId: hit.moduleId, normal: hit.normal } : null
  }

  pickModuleInBounds(clientX: number, clientY: number, moduleIds: ReadonlySet<string>): string | null {
    return this.cameraSys.pickModuleInBounds(clientX, clientY, moduleIds)
  }

  /** Whether a document module is currently shown by level and view visibility. */
  isModuleVisible(id: string): boolean {
    return this.modules.isModuleVisible(id)
  }

  pickModuleHit(clientX: number, clientY: number): ReturnType<CameraSystem['pickModuleHit']> {
    return this.cameraSys.pickModuleHit(clientX, clientY)
  }

  pickRoofModuleNear(clientX: number, clientY: number, moduleIds: ReadonlySet<string>, radiusPx = 24): { moduleId: string; point: [number, number, number] } | null {
    return this.cameraSys.pickRoofModuleNear(clientX, clientY, moduleIds, radiusPx)
  }

  pickFacing(): [number, number] {
    return this.cameraSys.pickFacing()
  }

  zoneAt(clientX: number, clientY: number, workPlaneZ: number): [number, number, number] | null {
    return this.cameraSys.zoneAt(clientX, clientY, workPlaneZ)
  }

  /* --------------------------------------------------------------- loop */

  private queueShaderPrecompile(): void {
    this.pendingShaderCompile = null
    this.shaderCompileToken++
    if (
      !this.standalonePresentation &&
      typeof this.renderer.compileAsync === 'function' &&
      this.renderer.extensions.has('KHR_parallel_shader_compile')
    ) {
      this.needsShaderPrecompile = true
    }
  }

  /**
   * Kick off (or wait for) parallel WebGL shader compilation via
   * `KHR_parallel_shader_compile` before the first cold render of a loaded
   * station, LOD tier switch, or first Hide UI / night-light mode transition.
   * Keeps `#game-loading` responsive and avoids multi-second synchronous
   * `gl.getProgramInfoLog()` main-thread freezes on D3D11/ANGLE.
   */
  private tryStartOrWaitShaderPrecompile(camera: THREE.Camera, modeKey: string): boolean {
    if (
      this.standalonePresentation ||
      typeof this.renderer.compileAsync !== 'function' ||
      !this.renderer.extensions.has('KHR_parallel_shader_compile')
    ) {
      this.needsShaderPrecompile = false
      return false
    }
    if (this.pendingShaderCompile) return true
    const needsHideUiWarm = this.ctx.hideUI && !this.compiledSceneModes.has(modeKey)
    if (!this.needsShaderPrecompile && !needsHideUiWarm) return false
    this.needsShaderPrecompile = false

    const drawing = new THREE.Group()
    this.ctx.scene.traverseVisible((object) => {
      if (
        (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points) &&
        object.layers.test(camera.layers)
      ) {
        drawing.children.push(object)
      }
    })
    if (drawing.children.length === 0) {
      this.compiledSceneModes.add(modeKey)
      return false
    }
    const token = ++this.shaderCompileToken
    this.pendingShaderCompile = { token }
    const finish = (): void => {
      if (this.ctx.disposed || this.pendingShaderCompile?.token !== token) return
      this.pendingShaderCompile = null
      this.compiledSceneModes.add(modeKey)
      this.requestRender()
    }
    void this.renderer.compileAsync(drawing, camera, this.ctx.scene).then(finish, finish)
    return true
  }

  private drawFrame(camera: THREE.Camera): void {
    const render = () => this.renderer.render(this.ctx.scene, camera)
    if (this.standalonePresentation ||
        !this.renderer.extensions.has('KHR_parallel_shader_compile')) {
      render()
      return
    }
    const hidden: THREE.Object3D[] = []
    let started = false
    try {
      for (const train of this.trains.trainGroup.children) {
        if (!train.visible || this.trainPrograms.get(train) === true) continue
        if (!started && !this.trainPrograms.has(train)) {
          started = true
          const programs = this.trainPrograms
          programs.set(train, false)
          const drawing = new THREE.Group()
          train.traverseVisible(object => {
            if (object instanceof THREE.Mesh && object.layers.test(camera.layers)) drawing.children.push(object)
          })
          // compileAsync traverses even non-rendering source leaves. Prepare
          // the draw meshes only, with the actual scene lighting and fog.
          void this.renderer.compileAsync(drawing, camera, this.ctx.scene).then(() => {
            if (this.ctx.disposed || programs !== this.trainPrograms || !train.parent) return
            programs.set(train, true)
            this.requestRender()
          })
        }
        // A newly visible train continues to receive poses. Its draw joins
        // the scene once the GPU can use its first shader programs.
        hidden.push(train)
        train.visible = false
      }
      render()
    } finally {
      for (const train of hidden) train.visible = true
    }
  }

  followPassenger(id: number | null, onLost?: () => void): void {
    this.requestRender()
    this.crowd.followAgentId = id
    this.crowd.onFollowLost = onLost
    if (id === null) {
      this.crowd.onEyePose = undefined
      this.cameraSys.endEyeView()
    } else {
      this.cameraSys.beginEyeView()
      this.crowd.onEyePose = (x, y, z, yaw) => this.cameraSys.setEyePose(x, y, z, yaw)
    }
  }

  /** Clear transient camera/follow state before framing a newly loaded station. */
  resetCameraForStation(): void {
    this.requestRender()
    this.walkActive = false
    this.onWalkTick = null
    this.lifts.setWalkLiftOverride(null)
    this.ghostSys.setWalkDropRing(null)
    this.ghostSys.setWalkDropHighlight(null)
    this.crowd.followAgentId = null
    this.crowd.onFollowLost = undefined
    this.crowd.onEyePose = undefined
    this.cameraSys.resetForStation()
  }

  private animate = (): void => {
    // A disposed renderer must not keep drawing: the loop used to run for the rest
    // of the session after `dispose()` (an unmount, an HMR reload, the /lab page
    // closing), re-creating GPU resources on a renderer that had just released them.
    if (this.ctx.disposed) return
    this.raf = requestAnimationFrame(this.animate)
    if (this.suspended) return
    if (this.pendingModuleStages) {
      const { stages, data } = this.pendingModuleStages
      if (data !== this.ctx.stationData) {
        stages.return(undefined)
        this.pendingModuleStages = null
      } else if (stages.next().done) {
        this.pendingModuleStages = null
        this.finishStationBuild(data, true)
      } else {
        return
      }
    }
    const now = performance.now()
    const dt = this.lastFrame > 0 ? Math.min(0.05, (now - this.lastFrame) / 1000) : 0
    this.lastFrame = now
    let trainsUpdated = false
    if (this.walkActive) {
      this.trains.updateTrains(now, dt)
      trainsUpdated = true
      this.onWalkTick?.(dt)
    } else if (this.cameraSys.isWalkExitSwooping()) {
      this.cameraSys.tickWalkExitSwoop(dt)
    } else {
      this.cameraSys.panCamera(dt)
      this.cameraSys.panCameraVertical(dt)
      if (this.cameraSys.controls.enabled) this.cameraSys.controls.update()
    }
    const dropRingActive = this.ghostSys.isWalkDropRingActive()
    if (dropRingActive) this.ghostSys.tickWalkDropRing(dt)
    this.cameraSys.syncOrtho()
    if (this.plates.updateAdScreens(now)) this.requestRender()
    const cam = this.cameraSys.activeCamera()
    cam.updateMatrixWorld()
    this.notifyCameraAim()
    // Snapshots, fades and cabins finish interpolating after pause. All other
    // edits/ghosts/async art invalidate explicitly; still frames retain the GL buffer.
    const animating =
      this.playing ||
      this.walkActive ||
      dropRingActive ||
      this.cameraSys.isWalkExitSwooping() ||
      now < this.ctx.lastStateTime + this.ctx.stateIntervalMs
    if (this.demand.needsFrame(cam.matrixWorld.elements, cam.projectionMatrix.elements, animating)) {
      if (!trainsUpdated) {
        this.trains.updateTrains(now, dt)
        trainsUpdated = true
      }
      if (this.cctvMonitors.update(this.renderer, cam, now, this.standalonePresentation) ||
        this.cctvMonitors.hasPendingBursts()) {
        this.requestRender()
      }
      const activeCam = this.cameraSys.activeCamera()
      this.crowd.renderAgents(now, activeCam)
      const alpha = Math.min(1, Math.max(0, (now - this.ctx.lastStateTime) / this.ctx.stateIntervalMs))
      const staffSeconds = Math.max(0, this.lastSnapshotTick - 1 + alpha)
      this.crowd.staff.render(staffSeconds, this.playing,
        this.sectionSys.on ? this.sectionSys.plane : null, activeCam)
      if (this.playing) this.trains.setDriverWorkTime(staffSeconds)
      this.crowd.renderStaffSelection((id, route) => this.trains.inspectDriver(id, route))
      this.lifts.updateLifts(now)
      this.crowd.updateGates(dt * (1000 / this.ctx.stateIntervalMs))
      this.plates.flushTvPlates(1, this.standalonePresentation ? undefined : id => this.modules.isModuleVisible(id))
      if (this.plates.hasPendingTvPlates) this.requestRender()
      this.modules.batches.atlas.update(this.renderer)
      if (this.modules.batches.atlas.pendingUpdates) this.requestRender()
      if (this.explodedLayout?.atlas) {
        this.explodedLayout.atlas.update(this.renderer)
        if (this.explodedLayout.atlas.pendingUpdates) this.requestRender()
      }
      this.clocks.updateClocks(now)
      this.roads.update(now, this.modules.roadTrafficRoots, this.sectionSys.on ? this.sectionSys.plane : null)
      this.cameraSys.syncOrtho()
      this.explodedRamps?.update()
      this.notifyCameraAim()
      const appliedDaylight = !this.standalonePresentation && this.ctx.hideUI ? this.daylight : 1
      this.setDaylight(appliedDaylight)
      // Following a passenger may update or leave eye view during renderAgents.
      // Sort transparent instances and choose detail against that final camera.
      const drawCamera = this.cameraSys.activeCamera()
      drawCamera.updateMatrixWorld()
      this.roomNightLights.update(
        this.ctx.stationData,
        appliedDaylight,
        drawCamera,
        !this.standalonePresentation,
        this.modules.roadTrafficRoots,
      )
      const nightLightKey = this.roomNightLights.shaderLightKey
      if (nightLightKey !== this.lastNightLightKey) {
        this.lastNightLightKey = nightLightKey
        this.trainPrograms = new WeakMap()
        this.cctvMonitors.invalidateCompiledPrograms()
      }
      if (!this.standalonePresentation) {
        const street = this.ctx.hideGround || this.ctx.cutaway ? null : this.chunks.streetBounds
        this.sky.update(this.ctx.hideUI, street, drawCamera, this.ctx.stationData, this.ctx.graphicsQuality)
        // Keep the entire editing plane legible when fitting a long line with turnouts.
        const fog = this.ctx.scene.fog
        if (fog instanceof THREE.Fog) {
          fog.near = this.ctx.hideUI ? 120 : Math.max(120,this.controls.getDistance()*1.35)
          if (!this.ctx.hideUI) fog.far = fog.near + 200
        }
      }
      const anchor=this.onExplodedFloorAnchor?this.getExplodedFloorAnchor():null
      if(anchor)this.onExplodedFloorAnchor?.(anchor)
      this.modules.batches.updateDetail(drawCamera, this.renderer.domElement.height / this.renderer.getPixelRatio())
      this.modules.surfaces.updateDetail(drawCamera)
      this.ghostSys.updateDetail(drawCamera, this.renderer.domElement.height / this.renderer.getPixelRatio())
      if (!this.standalonePresentation) this.lifts.updateEscalators(dt * (1000 / this.ctx.stateIntervalMs))
      this.explodedLayout?.hideSources()
      const modeKey = `${this.ctx.graphicsQuality ?? 'high'}:${this.ctx.hideUI ? 1 : 0}:${nightLightKey}`
      let rendered = false
      this.modules.batches.withHiddenSources(drawCamera, () => this.modules.moduleMeshes.withVisibleRoots(() => {
        if (this.tryStartOrWaitShaderPrecompile(drawCamera, modeKey)) return
        this.upscaler.render(() => this.drawFrame(drawCamera))
        rendered = true
      }))
      if (!rendered) return
      this.framesRendered++
      this.lastRenderedTick = this.lastSnapshotTick
      this.lastRenderedLagMs = this.lastSnapshotDeliveredAt > 0
        ? Math.max(0, (performance.timeOrigin + performance.now()) - this.lastSnapshotDeliveredAt)
        : 0
      const afterFrame = this.onNextFrame
      this.onNextFrame = undefined
      afterFrame?.()
    } else {
      this.stepBuildViewsPrewarm()
    }
    if(this.onAudioFrame && now-this.lastAudioTime>=(this.audioSpeed>1?33:100)){
      this.lastAudioTime=now
      const camera=this.cameraSys.activeCamera(),m=camera.matrixWorld.elements
      const position:AudioPoint=[m[12],m[13],m[14]],right:AudioPoint=[m[0],m[1],m[2]]
      if (!this.playing) {
        this.trains.drainAudioEvents()
        this.crowd.drainAudioEvents()
        this.onAudioFrame({position,right,sources:[],events:[],playing:false})
      } else {
        const walkMode = this.walkActive
        const sliceTopZ = (walkMode || this.ctx.hideUI)
          ? undefined
          : (this.ctx.activeZ + this.ctx.storeyHeight - 1)
        const occluder = createAudioOccluder(this.ctx.stationData, sliceTopZ)
        const ambProfiles = walkMode ? WALK_AMBIENT_PROFILES : EDITOR_AMBIENT_PROFILES
        const evProfiles = walkMode ? WALK_EVENT_PROFILES : EDITOR_EVENT_PROFILES
        const sources:AmbientSource[]=[]

        const crowd=crowdSound(this.crowd.cur,this.crowd.agentCount,position,6,1,right,occluder,walkMode)
        if(crowd)sources.push(crowd)

        const { braking, accelerating } = this.trains.collectMotorEmitters()
        const pushTrainMotionSource = (
          kind: 'train' | 'train-brake',
          groups: readonly { readonly runId: string; readonly elapsedS: number; readonly emitters: readonly { readonly position: AudioPoint; readonly level: number }[] }[],
        ): void => {
          if (groups.length === 0) return
          const profile = ambProfiles[kind]
          let totalEnergy = 0
          let panWeighted = 0
          let dominant: { runId: string; elapsedS: number; gain: number; nearest: AudioPoint } | null = null
          for (let i = 0; i < groups.length; i++) {
            const g = groups[i]
            const mix = combineEmitters(position, right, g.emitters, profile, occluder, 0.78)
            if (!mix.nearest || mix.gain <= 0) continue
            const e = mix.gain * mix.gain
            totalEnergy += e
            panWeighted += e * mix.pan
            if (!dominant || mix.gain > dominant.gain) {
              dominant = { runId: g.runId, elapsedS: g.elapsedS, gain: mix.gain, nearest: mix.nearest }
            }
          }
          if (!dominant || totalEnergy <= 0) return
          sources.push({
            kind,
            position: dominant.nearest,
            level: 0.68,
            resolved: {
              gain: Math.min(0.78, Math.sqrt(totalEnergy)),
              pan: Math.max(-1, Math.min(1, panWeighted / totalEnergy)),
            },
            runId: dominant.runId,
            elapsedS: dominant.elapsedS,
          })
        }
        pushTrainMotionSource('train-brake', braking)
        pushTrainMotionSource('train', accelerating)

        if(!crowd){
          const fallbackTrain=this.trains.nearestSoundPosition(...position)
          if(fallbackTrain){
            const fallbackMix = combineEmitters(
              position,
              right,
              [{ position: [fallbackTrain[0], fallbackTrain[1], fallbackTrain[2] + 1.2], level: 0.22 }],
              ambProfiles.crowd,
              occluder,
              0.25,
            )
            if (fallbackMix.nearest && fallbackMix.gain > 0) {
              sources.push({
                kind: 'crowd',
                position: fallbackMix.nearest,
                level: 0.22,
                resolved: { gain: fallbackMix.gain, pan: fallbackMix.pan },
              })
            }
          }
        }

        if (this.roads.audioCount > 0) {
          const roadEmitters: Array<{ position: AudioPoint; level: number }> = []
          const b = this.roads.audioPositions
          for (let i = 0; i < this.roads.audioCount; i++) {
            const o = i * 3
            roadEmitters.push({ position: [b[o], b[o + 1], b[o + 2]], level: 0.4 })
          }
          const roadMix = combineEmitters(position, right, roadEmitters, ambProfiles.traffic, occluder, 0.55)
          if (roadMix.nearest && roadMix.gain > 0) {
            sources.push({
              kind: 'traffic',
              position: roadMix.nearest,
              level: 0.4,
              resolved: { gain: roadMix.gain, pan: roadMix.pan },
            })
          }
        }

        const events: AudioSceneEvent[] = []
        for (const ev of this.trains.drainAudioEvents()) {
          const mix = combineEmitters(
            position,
            right,
            ev.positions.map(p => ({ position: p, level: 1 })),
            evProfiles[ev.kind],
            occluder,
            1.0,
          )
          if (mix.nearest && mix.gain > 0.015) {
            events.push({ kind: ev.kind, position: mix.nearest, resolved: { gain: mix.gain, pan: mix.pan }, trainId: ev.trainId })
          }
        }
        const crowdEvents = this.crowd.drainAudioEvents()
        if (crowdEvents.length > 0) {
          const byKind = new Map<AudioSceneEvent['kind'], Array<{ position: AudioPoint; level: number }>>()
          for (const ev of crowdEvents) {
            let list = byKind.get(ev.kind)
            if (!list) {
              list = []
              byKind.set(ev.kind, list)
            }
            list.push({ position: ev.position, level: 1 })
          }
          for (const [kind, emitters] of byKind) {
            const mix = combineEmitters(position, right, emitters, evProfiles[kind], occluder, 1.0)
            if (mix.nearest && mix.gain > 0.015) {
              events.push({ kind, position: mix.nearest, resolved: { gain: mix.gain, pan: mix.pan } })
            }
          }
        }

        const city = this.ctx.stationData?.cityStyle ?? this.ctx.stationData?.city
        this.onAudioFrame({position,right,sources,events,playing:true,city})
      }
    } else if (!this.onAudioFrame) {
      this.trains.drainAudioEvents()
      this.crowd.drainAudioEvents()
    }
    this.frameCount++
    if (now - this.fpsTime > 500) {
      this.fps = Math.round((this.frameCount * 1000) / (now - this.fpsTime))
      this.frameCount = 0
      this.fpsTime = now
      this.onStats?.({
        fps: this.fps,
        triangles: this.renderer.info.render.triangles,
        drawCalls: this.renderer.info.render.calls,
        agents: this.crowd.agentCount,
        lastChunkMs: this.ctx.lastChunkMs,
        chunks: this.chunks.chunkMeshes.length,
      })
    }
  }

  /**
   * Hand the camera's aim to `onCameraAim` when it really moved. The tolerance is
   * a thousandth of a unit of the view direction: the aim drifts in its last
   * decimals while the controls settle (`OrbitControls.update` re-derives the
   * camera every frame), and re-aiming a ghost on every one of those would rebuild
   * the piece 60 times a second for nothing.
   */
  private notifyCameraAim(): void {
    if (!this.onCameraAim) return
    const aim = this.cameraSys.pickFacing()
    if (Math.abs(aim[0] - this.lastAim[0]) <= 1e-3 && Math.abs(aim[1] - this.lastAim[1]) <= 1e-3) return
    this.lastAim = aim
    this.onCameraAim(aim)
  }

  resize(w: number, h: number): void {
    this.requestRender()
    this.cameraSys.resize(w, h)
  }

  dispose(): void {
    this.pendingPrewarm = null
    this.pendingShaderCompile = null
    this.needsShaderPrecompile = false
    this.shaderCompileToken++
    this.compiledSceneModes.clear()
    this.pendingModuleStages?.stages.return(undefined)
    this.pendingModuleStages = null
    this.explodedModuleStages?.return(undefined)
    this.explodedModuleStages = null
    this.explodedLayout?.dispose()
    this.explodedRamps?.dispose()
    this.ctx.disposed = true
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restoreFrame)
    cancelAnimationFrame(this.raf)
    this.cameraSys.dispose()
    this.sky.dispose()
    this.roomNightLights.dispose()
    this.chunks.disposeChunks()
    this.ghostSys.dispose()
    this.grid.dispose()
    this.sectionSys.dispose()
    this.modules.disposeSelection()
    // The module groups, the plates they carry and the builder-minted materials go
    // first (teardown keeps nothing), then the shared kit, then the finish set —
    // whose every material wraps a canvas texture of its own.
    this.modules.clearModules()
    this.modules.surfaces.dispose()
    disposeModelMaterials(this.ctx.modelMats)
    this.ctx.ads.dispose()
    this.ctx.lineMaps?.dispose()
    this.plates.clearTvPlates()
    this.plates.clearSignPlates()
    this.plates.clearDecorPlates()
    this.plates.tvScreens.length = 0
    this.cctvMonitors.dispose()
    this.ctx.mats.dispose()
    this.roads.dispose()
    this.trains.dispose()
    this.unsubPassengerAssets()
    this.unsubBlenderModels()
    this.crowd.dispose()
    this.upscaler.dispose()
    this.renderer.dispose()
    void this.ctx.disposed
  }
}
