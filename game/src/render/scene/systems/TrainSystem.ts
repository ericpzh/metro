// TrainSystem — rolling stock: consist poses between worker ticks, per-bank
// door easing and the platform-screen doors that open with the berthed train
// (moved verbatim from `render/scene.ts`: `setTrains`, `updateTrains`,
// `advanceTrainDoors`, `advanceDoors`).
//
// GAME-SPEC §6 (trains) and §1.13 (door banks): the worker sends one pose per
// live train per tick, so each consist is drawn between its last two poses.

import * as THREE from 'three'
import { trainSection } from '../../trainSection.ts'
import { articulate, carPivots } from '../../trainArticulation.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import { batchTrainDoors, batchTrainStatic, batchTrainTransparent } from '../../trainBatches.ts'
import { buildTrain, deriveCabAccentColour, disposeObject, setDoors, setDoorsSides } from '../../models.ts'
import type { TrainPose } from '../../models.ts'
import {
  blenderTrainStore,
  preloadBlenderTrainsForStocks,
  refreshBlenderTrainScreens,
  subscribeBlenderTrains,
  tryBuildBlenderTrain,
} from '../../blenderTrains.ts'
import { resolveTrainScreenRouteFromStation } from '../../trainScreenArt.ts'
import type { StationData } from '../../../sim/types.ts'
import { TRAIN_DOOR_TRAVEL, TRAIN_DWELL } from '../../../sim/constants.ts'
import { trainPreparationFleet } from '../../trainPreparation.ts'
import { floorBand } from '../../../sim/floors.ts'
import { STOCK_CLASSES, trainLength, trainOriginForScale, trainScaleForStorey } from '../../../sim/stock.ts'
import type { StockClass } from '../../../sim/stock.ts'
import { createWalkTrain, type WalkTrain } from '../../../sim/walkMode.ts'
import { SceneSystem } from './SceneSystem.ts'
import type { SceneContext } from './SceneSystem.ts'
import type { LevelSystem } from './LevelSystem.ts'
import { refreshChongqingTrainMark } from '../../chongqingTrainMark.ts'
import { driverStopProgress, poseTrainDriver, trainDriver, updateTrainDriverCity } from '../../stationStaffView.ts'
import { CREW_DOOR_CLOSE_CUE_PROGRESS, CREW_DOOR_PULL_START, CREW_OPEN_WARN_PROGRESS } from '../../driverMotion.ts'
import type { VisitStaffTarget } from '../../stationStaffView.ts'
import type { TrainDriverRun } from '../../../sim/trainSchedule.ts'
import { setStaffUniformCity } from '../../staffUniforms.ts'
import { setStaffWorkTime } from '../../staffWork.ts'
import { DEFAULT_CITY_STYLE, type CityStyle } from '../../../sim/cityStyles.ts'
import type { AudioPoint, StationAudioEventKind } from '../../audioScene.ts'
import { trainBroadcastPositions, trainDoorPositions, trainTractionEmitters, type TrainAudioEmitter, type TrainAudioGeometry } from '../../trainAudioPoints.ts'
import {
  applyPsdIndicatorFlash,
  applyTrainDoorWarningFlash,
  type DoorWarningMode,
  type TrainDoorWarningRig,
} from '../../doorWarningLights.ts'

/**
 * One live consist. The worker only reports a pose per tick (1 Hz at 1×), so the
 * group carries the last two poses and is drawn between them each animation
 * frame — otherwise the train would jump a tick's worth of distance at a time.
 */
interface TrainEntry {
  group: THREE.Group
  sig: string
  /** Pose at the previous snapshot. */
  from: THREE.Vector3
  /** Pose at the current snapshot. */
  to: THREE.Vector3
  /** Whether the consist was present in the previous snapshot. */
  active: boolean
  /** Snapshots this consist has been absent for, so an old one can be evicted. */
  missed: number
  driver?: ReturnType<typeof trainDriver>
  driverProgress?: number
  driverPanel?: THREE.Object3D
  driverAlpha?: number
  driverSeat?: THREE.Vector3
  driverRun?: TrainDriverRun
  previousDistance?: number
  /** Lightweight per-consist audio state for braking/accel and door events. */
  hasMoved?: boolean
  hasOpenedDoors?: boolean
  prevDoorOpen?: boolean
  doorOpenSimS?: number
  warningEmitted?: boolean
  openWarningEmitted?: boolean
  openWarningActive?: boolean
  broadcastEmitted?: boolean
  closeSlamEmitted?: boolean
  crewDoorOpenEmitted?: boolean
  crewDoorCloseEmitted?: boolean
  doorsClosing?: boolean
  doorWarnMode?: DoorWarningMode
  motion?: 'braking' | 'accelerating' | 'stopped'
  motionRunId?: string
  motionElapsedS?: number
  audioGeom?: Omit<TrainAudioGeometry, 'x' | 'y' | 'z' | 'yaw'>
}

export interface TrainMotionAudioGroup {
  readonly runId: string
  readonly elapsedS: number
  readonly emitters: readonly TrainAudioEmitter[]
}

/** Sim seconds a door leaf takes to travel fully open or shut (matches the sim's
 *  `TRAIN_DOOR_TRAVEL`; the renderer eases toward the commanded state). */
const DOOR_TRAVEL_S = TRAIN_DOOR_TRAVEL
/** Door close slam in `door-close-movement.mp3` lands ~0.58 s after onset; fire at `doorT <= 0.20` (`~0.60 s` before 0). */
const DOOR_CLOSE_SLAM_LEAD_S = 0.60
/** Closing alarm starts 1.8 s before doors begin closing and stays ON continuously across the 3.0 s closing stroke (4.8 s total). */
const DOOR_WARN_PRE_CLOSE_S = 1.80

/**
 * Keep eight dormant configurations for later services. The least recently seen
 * is evicted when the cache fills, bounding geometry while avoiding arrival-time
 * rebuilding of every repeated service.
 */
const TRAIN_PARKED_LIMIT = 8

export class TrainSystem extends SceneSystem {
  /** Snapshot live visible consists for First-Person Walk Mode interior traversal. */
  liveWalkTrains(): WalkTrain[] {
    const out: WalkTrain[] = []
    const fallbackScale = trainScaleForStorey(this.ctx.storeyHeight)
    for (const entry of this.trainSlots.values()) {
      if (!entry.active || !entry.group.visible || entry.group.userData.parked) continue
      const pose = entry.group.userData.trainPose as TrainPose | undefined
      if (!pose) continue
      const p = entry.group.position
      const yaw = entry.group.rotation.z
      const doorT = (entry.group.userData.doorT as number[] | undefined) ?? [0, 0]
      out.push(
        createWalkTrain({
          id: entry.sig,
          x: p.x,
          y: p.y,
          z: p.z,
          fx: Math.cos(yaw),
          fy: Math.sin(yaw),
          stock: pose.stock,
          cars: pose.cars,
          scale: pose.modelScale ?? fallbackScale,
          doorOpenPlus: doorT[0] ?? 0,
          doorOpenMinus: doorT[1] ?? 0,
        }),
      )
    }
    return out
  }

  /** Reuse live interpolated consists; parked fleet models are never audible. */
  nearestSoundPosition(x:number,y:number,z:number):[number,number,number]|null {
    let best:THREE.Vector3|null=null,distance=Infinity
    for(const entry of this.trainSlots.values())if(entry.active){
      const p=entry.group.position,d=(p.x-x)**2+(p.y-y)**2+(p.z-z)**2
      if(d<distance){best=p;distance=d}
    }
    return best?[best.x,best.y,best.z]:null
  }
  /** Collect per-consist continuous bogie/motor emitters of all active braking & accelerating consists. */
  collectMotorEmitters(): { braking: TrainMotionAudioGroup[]; accelerating: TrainMotionAudioGroup[] } {
    const braking: TrainMotionAudioGroup[] = []
    const accelerating: TrainMotionAudioGroup[] = []
    for (const entry of this.trainSlots.values()) {
      if (!entry.active || entry.motion === 'stopped' || !entry.motion) continue
      const p = entry.group.position
      const g = entry.audioGeom
      const emitters: TrainAudioEmitter[] = g
        ? trainTractionEmitters({
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: entry.group.rotation.z,
            ...g,
          })
        : [{ position: [p.x, p.y, p.z + 1.15], level: 0.40 }]
      const group: TrainMotionAudioGroup = {
        runId: entry.motionRunId ?? `${entry.sig}:${entry.motion}`,
        elapsedS: entry.motionElapsedS ?? 0,
        emitters,
      }
      if (entry.motion === 'braking') braking.push(group)
      else accelerating.push(group)
    }
    return { braking, accelerating }
  }
  private motionRunSeq = 0
  private pendingAudioEvents: Array<{ kind: StationAudioEventKind; positions: AudioPoint[]; trainId: string }> = []
  private pushTrainEvent(kind: StationAudioEventKind, entry: TrainEntry): void {
    const p = entry.group.position
    const g = entry.audioGeom
    let positions: AudioPoint[]
    if (g) {
      const full: TrainAudioGeometry = { x: p.x, y: p.y, z: p.z, yaw: entry.group.rotation.z, ...g }
      positions = kind === 'broadcast' ? trainBroadcastPositions(full) : trainDoorPositions(full)
    } else {
      positions = [[p.x, p.y, p.z + 1.15]]
    }
    if (positions.length === 0) positions = [[p.x, p.y, p.z + 1.15]]
    if (this.pendingAudioEvents.length >= 24) this.pendingAudioEvents.shift()
    this.pendingAudioEvents.push({ kind, positions, trainId: entry.sig })
  }
  private pushCrewDoorEvent(kind: 'swing-door-open' | 'swing-door-close', entry: TrainEntry, panel: THREE.Object3D): void {
    const pos = this.driverPosition
    panel.getWorldPosition(pos)
    const pt: AudioPoint = Number.isFinite(pos.x + pos.y + pos.z)
      ? [pos.x, pos.y, pos.z]
      : [entry.group.position.x, entry.group.position.y, entry.group.position.z + 1.15]
    if (this.pendingAudioEvents.length >= 24) this.pendingAudioEvents.shift()
    this.pendingAudioEvents.push({ kind, positions: [pt], trainId: entry.sig })
  }
  drainAudioEvents(): Array<{ kind: StationAudioEventKind; positions: AudioPoint[]; trainId: string }> {
    if (this.pendingAudioEvents.length === 0) return []
    const out = this.pendingAudioEvents
    this.pendingAudioEvents = []
    return out
  }
  trainGroup: THREE.Group = new THREE.Group()
  private trainSlots = new Map<string, TrainEntry>()
  private drawBatching = true
  private lastBuffer = new Float32Array()
  private lastDriverRuns?: readonly TrainDriverRun[]
  private preparationKey = ''
  private presentationData?:StationData
  private driversVisible = true
  private driverMaterial?: THREE.MeshBasicMaterial
  private driverHairMaterial?: THREE.MeshBasicMaterial
  private driverWorkTime = 0
  private driverPosition = new THREE.Vector3()
  private unsubscribeBlenderTrains?: () => void
  /** Called by SceneRenderer so async Blender train upgrades repaint even while paused. */
  onTrainsUpgraded?: () => void

  private driverId(entry: TrainEntry): string { return `driver:${entry.driverRun?.id ?? entry.sig}` }

  private visibleDriver(entry: TrainEntry): THREE.Vector3 | undefined {
    if (!entry.active || !entry.driver?.visible || !entry.driverSeat) return
    for (let parent = entry.driver.parent; parent; parent = parent.parent) if (!parent.visible) return
    return entry.driver.parent?.localToWorld(this.driverPosition.copy(entry.driverSeat))
  }

  visitDrivers(visit: VisitStaffTarget): void {
    const height = 1.38 * trainScaleForStorey(this.ctx.storeyHeight)
    for (const entry of this.trainSlots.values()) {
      const point = this.visibleDriver(entry)
      if (point) visit({ id: this.driverId(entry), role: 'driver', moving: true }, point.x, point.y, point.z,
        height * ((entry.driverProgress ?? 0) >= .15 ? 1.23 : 1))
    }
  }

  inspectDriver(id: string, route: Float32Array): { point: THREE.Vector3; count: number } | undefined {
    for (const entry of this.trainSlots.values()) {
      if (this.driverId(entry) !== id) continue
      const point = this.visibleDriver(entry)
      if (!point) return
      const run = entry.driverRun
      if (!run) return { point, count: 0 }
      const { x, y } = entry.group.position
      route.set([x, y, run.z])
      if (run.berth) route.set([...run.berth, run.z], 3)
      const count = run.berth ? 9 : 6
      route.set([...run.end, run.z], count - 3)
      return { point, count }
    }
  }

  setDriverWorkTime(seconds: number): void {
    this.driverWorkTime = seconds
    if (this.driverMaterial) setStaffWorkTime(this.driverMaterial, seconds)
    if (this.driverHairMaterial) setStaffWorkTime(this.driverHairMaterial, seconds)
  }

  setDriversVisible(visible: boolean): void {
    this.driversVisible = visible
    for (const entry of this.trainSlots.values()) if (entry.driver) entry.driver.visible = visible
  }

  setDriverCity(city?: CityStyle): void {
    if (this.driverMaterial) setStaffUniformCity(this.driverMaterial, city)
    for (const entry of this.trainSlots.values()) {
      if (entry.driver) updateTrainDriverCity(entry.driver as THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, city)
    }
  }

  private staffLeadingCab(entry: TrainEntry): void {
    if (entry.driver) return
    // The train builder adds the leading cab first, including its seat anchor
    // inside the streamlined cab on the express stock.
    const cab = entry.group.getObjectByName('driver-cab-interior')
    const seat = cab?.userData.driverSeat as { position: THREE.Vector3; express: boolean } | undefined
    if (!cab || !seat) return
    const data = this.ctx.stationData ?? this.presentationData
    const city = data?.cityStyle ?? data?.city
    const driver = trainDriver(seat.position, seat.express, entry.sig, this.ctx.graphicsQuality ?? 'high', city)
    const hair = driver.userData.hairMesh as THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | undefined
    if (this.driverMaterial) {
      driver.material.dispose()
      driver.material = this.driverMaterial
    } else {
      this.driverMaterial = driver.material
      setStaffWorkTime(driver.material, this.driverWorkTime)
      setStaffUniformCity(driver.material, city)
    }
    if (hair) {
      if (this.driverHairMaterial) {
        hair.material.dispose()
        hair.material = this.driverHairMaterial
      } else {
        this.driverHairMaterial = hair.material
        setStaffWorkTime(hair.material, this.driverWorkTime)
      }
    }
    driver.visible = this.driversVisible
    cab.add(driver)
    entry.driver = driver
    entry.driverSeat = seat.position.clone()
    entry.driverProgress = undefined
  }

  private updateDriver(entry: TrainEntry, alpha: number): void {
    const { driver, driverSeat, driverRun, group } = entry
    const panels = group.userData.crewPanels as THREE.Object3D[] | undefined
    const sides = group.userData.doorSides
    if (!driver || !driverSeat || !panels?.length) return
    const side = (sides & 1 ? 1 : -1) * group.userData.trainPose.dirSign
    const panel = panels.find(p => p.name === (side > 0 ? 'crew-plus' : 'crew-minus'))
    if (!panel) return
    const progress = sides ? driverStopProgress(driverRun, alpha) : 0
    const prevProgress = entry.driverProgress
    if (panel !== entry.driverPanel) {
      if (entry.driverPanel) {
        entry.driverPanel.position.copy(entry.driverPanel.userData.closed)
        entry.driverPanel.rotation.z = 0
        entry.driverPanel.userData.poseHinges(0, 0)
      }
      entry.driverPanel = panel
    } else if (progress === prevProgress) return
    entry.driverProgress = progress
    poseTrainDriver(driver, panel, driverSeat, side, progress, driverRun?.phase === 'hold')
    entry.openWarningActive = Boolean(sides && driverRun?.phase === 'berth' && progress >= CREW_OPEN_WARN_PROGRESS)
    if (this.playing && sides && driverRun && prevProgress !== undefined) {
      const phase = driverRun.phase
      if (phase === 'approach' || (phase === 'berth' && progress < CREW_DOOR_PULL_START)) {
        entry.crewDoorOpenEmitted = false
        entry.crewDoorCloseEmitted = false
        entry.openWarningEmitted = false
      } else {
        if (
          !entry.crewDoorOpenEmitted &&
          ((phase === 'berth' && progress >= CREW_DOOR_PULL_START) ||
            phase === 'opening' ||
            phase === 'dwell' ||
            phase === 'closing')
        ) {
          entry.crewDoorOpenEmitted = true
          this.pushCrewDoorEvent('swing-door-open', entry, panel)
        }
        if (
          !entry.openWarningEmitted &&
          ((phase === 'berth' && progress >= CREW_OPEN_WARN_PROGRESS) || phase === 'opening')
        ) {
          entry.openWarningEmitted = true
          this.pushTrainEvent('door-open-warning', entry)
        }
        if (
          entry.crewDoorOpenEmitted &&
          !entry.crewDoorCloseEmitted &&
          ((phase === 'hold' && progress <= CREW_DOOR_CLOSE_CUE_PROGRESS) || phase === 'depart')
        ) {
          entry.crewDoorCloseEmitted = true
          this.pushCrewDoorEvent('swing-door-close', entry, panel)
        }
      }
    }
  }

  /** Repaint retained body panels, badges and screens, including parked trains. */
  repaintPresentation(data:StationData):void {
    this.presentationData=data
    this.setDriverCity(data.cityStyle ?? data.city)
    const city = data.cityStyle ?? data.city ?? DEFAULT_CITY_STYLE
    for(const entry of this.trainSlots.values()){
      const pose = entry.group.userData.trainPose as TrainPose | undefined
      // Door instances and merged fallback geometry bake the car section.
      // Rebuild only when a city change crosses a section boundary.
      if (pose && trainSection(pose.cityStyle ?? DEFAULT_CITY_STYLE,pose.stock) !== trainSection(city,pose.stock)) {
        const next=this.buildConsistGroup(entry.group.userData.shapeKey,{...pose,cityStyle:city})
        this.replaceConsist(entry,next,data)
      } else this.repaintBadge(entry.group,data)
    }
  }

  private repaintBadge(group:THREE.Group,data:StationData):void {
    const line=data.lines.find(line=>line.id===group.userData.lineId)
    const colour=line?.colour??`#${(group.userData.liveryMaterial as THREE.MeshStandardMaterial).color.getHexString()}`
    const lineId=line?.id??group.userData.lineId??'1'
    const city = data.cityStyle ?? data.city ?? DEFAULT_CITY_STYLE
    group.userData.repaintCityPaint?.(city, colour)
    const material=group.userData.chongqingTrainMark as THREE.MeshBasicMaterial|undefined
    if(material)refreshChongqingTrainMark(material,city,lineId,colour)
    const mapImage=this.ctx.lineMaps?.image?.(city)??null
    const dirSign=(group.userData.trainPose as TrainPose|undefined)?.dirSign ?? 1
    const route=resolveTrainScreenRouteFromStation(data,line,dirSign)
    refreshBlenderTrainScreens(group,city,lineId,colour,mapImage,route)
  }

  /** Await async Blender train GLBs for this station and build parked consists
   * before benchmark playback starts, so consist construction and shader
   * compilation do not land inside the timed measurement window. */
  async ensureFleetPrepared(data: StationData): Promise<boolean> {
    const stocks = new Set<StockClass>()
    let hasCatenary = false
    for (const line of data.lines) {
      stocks.add(line.stock)
      if (line.power === 'catenary') hasCatenary = true
    }
    const detail = this.ctx.graphicsQuality ?? 'high'
    if (stocks.size > 0 && blenderTrainStore.canFetchInBrowser()) {
      await preloadBlenderTrainsForStocks(detail, stocks, hasCatenary)
    }
    if (this.ctx.disposed) return false
    return this.prepareForStation(data)
  }

  /** Prepare the bounded service fleet during station opening, before playback.
   * Parked models carry no live service or pose until the worker reports one.
   * Returns false when the fleet is already prepared for this document, so an
   * edit that changes nothing the fleet depends on requests no frame. */
  prepareForStation(data: StationData): boolean {
    this.repaintPresentation(data)
    const buffer = trainPreparationFleet(data, TRAIN_PARKED_LIMIT)
    const stocks = new Set<StockClass>()
    let hasCatenary = false
    for (const line of data.lines) {
      stocks.add(line.stock)
      if (line.power === 'catenary') hasCatenary = true
    }
    const detail = this.ctx.graphicsQuality ?? 'high'
    if (stocks.size > 0 && blenderTrainStore.canFetchInBrowser()) {
      const preloadKey = `${detail}:${[...stocks].sort().join(',')}:${hasCatenary ? 1 : 0}`
      const allReady = [...stocks].every(stock => {
        const power = hasCatenary ? 'catenary' : 'third-rail'
        return blenderTrainStore.hasConsistParts(detail, stock, 4, power)
      })
      if (!allReady && !this.blenderPreloadAttempted.has(preloadKey)) {
        this.blenderPreloadAttempted.add(preloadKey)
        // Wait for the async Blender GLB templates instead of spending ~4 s
        // building throwaway procedural parked consists that will be discarded
        // as soon as the GLBs arrive.
        void preloadBlenderTrainsForStocks(detail, stocks, hasCatenary).then(() => {
          if (this.ctx.disposed || this.presentationData !== data) return
          if (this.prepareForStation(data)) this.onTrainsUpgraded?.()
        })
        return false
      }
    } else if (stocks.size > 0) {
      void preloadBlenderTrainsForStocks(detail, stocks, hasCatenary)
    }
    const key = Array.from(buffer).join(',')
    if (key === this.preparationKey) return false
    this.preparationKey = key
    const occurrences = new Map<string, number>(), wanted = new Set<string>()
    const modelScale = trainScaleForStorey(this.ctx.storeyHeight)
    const plans: Array<{ sig:string; shapeKey:string; pose:TrainPose }> = []
    for (let o = 0; o < buffer.length; o += 10) {
      const [x,y,z,cars,stockIdx,,colour,dirSign,yaw,flags] = buffer.subarray(o,o+10)
      const shapeKey = `${modelScale}:${dirSign}:${cars}:${stockIdx}:${flags&4}`
      const modelKey = `${modelScale}:${colour}:${dirSign}:${cars}:${stockIdx}:${yaw}:${flags}`
      const occurrence = occurrences.get(modelKey) ?? 0
      occurrences.set(modelKey, occurrence+1)
      const sig = `${modelKey}:${occurrence}`
      wanted.add(sig)
      plans.push({sig,shapeKey,pose:{x,y,z,cars,stock:STOCK_CLASSES[stockIdx] ?? 'B',
        colour:`#${colour.toString(16).padStart(6,'0')}`,dirSign,yaw,modelScale,doorsOpen:false,
        lineId:data.lines[(flags>>>3)-1]?.id,cityStyle:data.cityStyle,
        power:(flags&4)!==0?'catenary':'third-rail'}})
    }
    for (const {sig,shapeKey,pose} of plans) {
      if (this.trainSlots.has(sig)) continue
      let entry=[...this.trainSlots.values()].find(e=>!e.active&&!wanted.has(e.sig)&&e.group.userData.shapeKey===shapeKey)
      if(entry){
        this.trainSlots.delete(entry.sig);entry.sig=sig;this.trainSlots.set(sig,entry)
        ;(entry.group.userData.liveryMaterial as THREE.MeshStandardMaterial).color.set(pose.colour)
        const accent = entry.group.userData.cabAccentMaterial as THREE.MeshStandardMaterial | undefined
        if (accent) deriveCabAccentColour(pose.colour, accent.color)
        entry.group.rotation.z=pose.yaw
      }else entry=this.createEntry(sig,shapeKey,pose)
      entry.active = false; entry.missed = 2
      entry.group.userData.lineId=pose.lineId;this.repaintBadge(entry.group,data)
      entry.group.userData.parked = true; entry.group.visible = false
    }
    const parked = [...this.trainSlots.values()].filter(entry => !entry.active)
    for (const entry of parked.filter(entry => !wanted.has(entry.sig)).slice(0, Math.max(0, parked.length-TRAIN_PARKED_LIMIT))) {
      this.dropConsist(entry.group); this.trainSlots.delete(entry.sig)
    }
    return true
  }

  private buildConsistGroup(shapeKey: string, pose: TrainPose): THREE.Group {
    const fullPose: TrainPose = {
      ...pose,
      detail: this.ctx.graphicsQuality ?? 'high',
      cityStyle: pose.cityStyle ?? this.presentationData?.cityStyle ?? this.presentationData?.city ?? DEFAULT_CITY_STYLE,
    }
    const group = tryBuildBlenderTrain(this.ctx.modelMats, fullPose, id => this.ctx.mats.finish(id)) ?? buildTrain(this.ctx.modelMats, fullPose)
    group.userData.renderFamily = 'train'
    group.userData.shapeKey = shapeKey
    group.userData.trainPose = fullPose
    if(shapeKey.endsWith(':curve')) carPivots(group,fullPose)
    else if (group.userData.blenderTrain) {
      // Blender GLBs are already material-merged per car and share cached
      // template geometries (`sharedGeometry = true`), so skip CPU-side
      // `batchTrainStatic`/`batchTrainTransparent` geometry cloning & merging.
      if (this.drawBatching) batchTrainDoors(group)
    } else if (this.drawBatching) {
      batchTrainStatic(group)
      batchTrainDoors(group)
      batchTrainTransparent(group)
    } else {
      batchStaticParts(group, new Set([...(group.userData.doorParts ?? group.userData.doors), ...(group.userData.crewPanels ?? [])]), false)
    }
    group.userData.doorT = [0, 0]
    const data = this.ctx.stationData ?? this.presentationData
    if (data) this.repaintBadge(group, data)
    return group
  }

  private createEntry(sig: string, shapeKey: string, pose: TrainPose): TrainEntry {
    const group = this.buildConsistGroup(shapeKey, pose)
    this.trainGroup.add(group)
    const entry = { group, sig, from: new THREE.Vector3(pose.x,pose.y,pose.z), to: new THREE.Vector3(pose.x,pose.y,pose.z), active:true, missed:0 }
    this.trainSlots.set(sig, entry)
    return entry
  }

  private pendingUpgradeRaf = 0
  private blenderPreloadAttempted = new Set<string>()

  /** Hot-swap at most one procedural placeholder consist per frame once its Blender GLBs finish loading. */
  private upgradePendingConsists(): void {
    this.pendingUpgradeRaf = 0
    if (this.ctx.disposed) return
    let upgraded = false
    let morePending = false
    const data = this.ctx.stationData ?? this.presentationData
    for (const entry of this.trainSlots.values()) {
      if (entry.group.userData.blenderTrain) continue
      const savedPose = entry.group.userData.trainPose as TrainPose | undefined
      if (!savedPose || savedPose.cars < 2) continue
      if (upgraded) {
        morePending = true
        break
      }
      const livery = entry.group.userData.liveryMaterial as THREE.MeshStandardMaterial | undefined
      const freshPose: TrainPose = {
        ...savedPose,
        x: entry.group.position.x,
        y: entry.group.position.y,
        z: entry.group.position.z,
        yaw: entry.group.rotation.z,
        colour: livery ? `#${livery.color.getHexString()}` : savedPose.colour,
        lineId: entry.group.userData.lineId as string | undefined ?? savedPose.lineId,
        cityStyle: data?.cityStyle ?? data?.city ?? savedPose.cityStyle,
        detail: this.ctx.graphicsQuality ?? 'high',
      }
      const next = tryBuildBlenderTrain(this.ctx.modelMats, freshPose, id => this.ctx.mats.finish(id))
      if (!next) continue

      next.userData.renderFamily = 'train'
      next.userData.shapeKey = entry.group.userData.shapeKey
      next.userData.trainPose = freshPose
      if(next.userData.shapeKey.endsWith(':curve')) carPivots(next,freshPose)
      else if (next.userData.blenderTrain) {
        if (this.drawBatching) batchTrainDoors(next)
      } else if (this.drawBatching) {
        batchTrainStatic(next)
        batchTrainDoors(next)
        batchTrainTransparent(next)
      } else {
        batchStaticParts(next, new Set([...(next.userData.doorParts ?? next.userData.doors), ...(next.userData.crewPanels ?? [])]), false)
      }
      this.replaceConsist(entry,next,data)
      upgraded = true
    }
    if (upgraded) this.onTrainsUpgraded?.()
    if (morePending && !this.ctx.disposed && typeof requestAnimationFrame === 'function') {
      this.pendingUpgradeRaf = requestAnimationFrame(() => this.upgradePendingConsists())
    }
  }

  private replaceConsist(entry:TrainEntry, next:THREE.Group, data?:StationData|null):void {
    const oldGroup = entry.group
    next.userData.levelZs = oldGroup.userData.levelZs
    next.userData.parked = oldGroup.userData.parked
    next.userData.doorOpen = oldGroup.userData.doorOpen
    next.userData.doorSides = oldGroup.userData.doorSides
    next.userData.lineId = oldGroup.userData.lineId
    const doorT = (oldGroup.userData.doorT as number[] | undefined) ?? [0, 0]
    next.userData.doorT = [...doorT]
    if (doorT[0] !== 0 || doorT[1] !== 0) {
      setDoorsSides(next, doorT[0], doorT[1])
      next.userData.lastDoorLeft = doorT[0]
      next.userData.lastDoorRight = doorT[1]
    }
    next.position.copy(oldGroup.position)
    next.rotation.z = oldGroup.rotation.z
    if (data) this.repaintBadge(next, data)
    this.dropConsist(oldGroup)
    entry.driver = undefined
    entry.driverSeat = undefined
    entry.group = next
    this.trainGroup.add(next)
    if (!next.userData.parked) this.staffLeadingCab(entry)
    this.level?.applyGroupLevel(next, 'train')
  }

  /** Unload all active and parked consists + driver material before switching LOD tiers. */
  unloadModels(): void {
    if (this.pendingUpgradeRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingUpgradeRaf)
      this.pendingUpgradeRaf = 0
    }
    this.preparationKey = ''
    this.blenderPreloadAttempted.clear()
    for (const entry of this.trainSlots.values()) this.dropConsist(entry.group)
    this.trainSlots.clear()
    this.driverMaterial?.dispose()
    this.driverMaterial = undefined
    this.driverHairMaterial?.dispose()
    this.driverHairMaterial = undefined
  }

  /** Rebuild live trains from the last simulation buffer at the new LOD tier. */
  reloadModels(): void {
    if (this.lastBuffer.length > 0) this.setTrains(this.lastBuffer, this.lastDriverRuns)
  }

  /** Profiling ablation on the same scene/assets; does not change simulation. */
  setDrawBatching(enabled: boolean): void {
    if (this.drawBatching === enabled) return
    this.drawBatching = enabled
    this.preparationKey = ''
    this.blenderPreloadAttempted.clear()
    for (const entry of this.trainSlots.values()) this.dropConsist(entry.group)
    this.trainSlots.clear()
    this.setTrains(this.lastBuffer, this.lastDriverRuns)
  }
  /** Platform-screen-door runs with their berth position, for per-rail opening. */
  psdGroups: Array<{ group: THREE.Object3D; x: number; y: number; z: number; half: number; fx: number; fy: number }> = []

  /** A presentation edit can replace a screen's mesh while its train is still berthed. */
  restoreScreenDoors(previous: ReadonlyMap<string, THREE.Object3D>): void {
    for (const { group } of this.psdGroups) {
      const old = previous.get(group.userData.moduleId)
      if (!old || old === group) continue
      const fraction = old.userData.doorT ?? 0
      group.userData.doorTarget = old.userData.doorTarget ?? 0
      group.userData.doorT = fraction
      if (fraction !== 0) setDoors(group, fraction)
    }
  }
  /** Level slicing for newly arrived consists; wired by the orchestrator. */
  level!: LevelSystem
  /** False while the sim is paused: doors hold their pose like the crowd. */
  private playing = true
  /** Keep the first post-resume snapshot anchored to the pose shown during pause. */
  private resumeSnapshotPending = false
  /** Real-time flash clock (seconds) paused whenever simulation playback is paused. */
  private doorFlashTime = 0

  constructor(ctx: SceneContext) {
    super(ctx)
    this.ctx.scene.add(this.trainGroup)
    this.unsubscribeBlenderTrains = subscribeBlenderTrains(() => this.upgradePendingConsists())
  }

  /**
   * Rolling stock (§6). The worker sends one pose per live train as a flat
   * `Float32Array`, stride 10: x, y, z, cars, stock index, doors-open, colour,
   * direction, yaw, flags (bits 0–1 doors, bit 2 catenary, bits 3+ one-based line index).
   * A consist is cached by its signature (colour + direction + length + flags),
   * so it survives slot reordering, and its two
   * latest poses are kept so `updateTrains` can glide it between ticks.
   *
   * The mask says which door banks may open (§1.13): bit 0 the consist's local
   * +y, bit 1 its local −y. Only a side with platform screen doors is set, so
   * the leaves on the tunnel-wall side stay shut however long the train stands.
   */
  setTrains(buffer: Float32Array, driverRuns?: readonly TrainDriverRun[]): void {
    this.lastBuffer = buffer.slice()
    this.lastDriverRuns = driverRuns
    const STRIDE = 10
    const n = Math.min(Math.floor(buffer.length / STRIDE), 64)
    for (const entry of this.trainSlots.values()) {
      entry.active = false
      entry.missed++
    }
    const berthedTrains: Array<{ sig: string; x: number; y: number; z: number; fx: number; fy: number; half: number; doorsOpen: boolean; doorSides: number }> = []
    const occurrences = new Map<string, number>()
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE
      const x = buffer[o]
      const y = buffer[o + 1]
      const z = buffer[o + 2]
      const cars = buffer[o + 3] | 0
      const stockIdx = buffer[o + 4] | 0
      const doorsOpen = buffer[o + 5] > 0.5
      const colour = buffer[o + 6] & 0xffffff
      const dirSign = buffer[o + 7] >= 0 ? 1 : -1
      const yaw = buffer[o + 8]
      const flags = buffer[o + 9] | 0
      const data=this.ctx.stationData??this.presentationData
      const lineId=data?.lines[(flags>>>3)-1]?.id
      const doorSides = flags & 3
      const power = (flags & 4) !== 0 ? 'catenary' : 'third-rail'
      const modelScale = trainScaleForStorey(this.ctx.storeyHeight)
      const route=driverRuns?.[i]?.route
      const variant=route?':curve':''
      const modelKey = `${modelScale}:${colour}:${dirSign}:${cars}:${stockIdx}:${route?.yaw??yaw}:${flags}${variant}`
      // A snapshot may contain several identical consists on different tracks.
      // Appearance selects the model, while its occurrence owns a distinct pose.
      const occurrence = occurrences.get(modelKey) ?? 0
      occurrences.set(modelKey, occurrence + 1)
      const sig = `${modelKey}:${occurrence}`
      if (doorSides !== 0) {
        const cls = STOCK_CLASSES[stockIdx] ?? 'B'
        berthedTrains.push({ sig, x, y, z, fx: Math.cos(yaw), fy: Math.sin(yaw), half: trainLength({ stock: cls, cars, modelScale }) / 2, doorsOpen, doorSides })
      }
      let entry = this.trainSlots.get(sig)
      const shapeKey = `${modelScale}:${dirSign}:${cars}:${stockIdx}:${flags&4}${variant}`
      if (!entry) {
        // A colour edit posts the same pose without stepping. Re-key that live
        // consist and recolour its owned material; retain door rigs and buffers.
        entry = [...this.trainSlots.values()].find(e => e.missed === 1 &&
          e.group.userData.shapeKey === shapeKey && (e.to.x-x)**2+(e.to.y-y)**2+(e.to.z-z)**2 < 0.001)
          ?? [...this.trainSlots.values()].find(e=>e.missed>1 && e.group.userData.shapeKey===shapeKey)
        if (entry) {
          this.trainSlots.delete(entry.sig)
          entry.sig = sig
          const material = entry.group.userData.liveryMaterial as THREE.MeshStandardMaterial
          material.color.setHex(colour)
          if (!data) entry.group.userData.repaintCityPaint?.(DEFAULT_CITY_STYLE, '#' + material.color.getHexString())
          const accent = entry.group.userData.cabAccentMaterial as THREE.MeshStandardMaterial | undefined
          if (accent) deriveCabAccentColour(colour, accent.color)
          this.trainSlots.set(sig, entry)
        }
      }
      let reappeared = false
      let moveDist = 0
      if (!entry) {
        const stock: StockClass = STOCK_CLASSES[stockIdx] ?? 'B'
        entry = this.createEntry(sig, shapeKey, { x,y,z,cars,stock,power,doorsOpen,modelScale,
          lineId,cityStyle:data?.cityStyle,
          colour:`#${colour.toString(16).padStart(6,'0')}`,dirSign,yaw })
        reappeared = true
      } else {
        // Advance from the previous sim tick pose (matching `CrowdSystem`'s
        // `prev = cur`) so approaching/departing consists stay locked 1:1 with
        // their cabin riders instead of compounding render-frame lag. A consist
        // that has reappeared after an absent snapshot snaps to its approach
        // start rather than streaking back from its previous service.
        reappeared = entry.missed > 1 || Boolean(entry.group.userData.parked)
        moveDist = Math.hypot(x - entry.to.x, y - entry.to.y, z - entry.to.z)
        if (this.resumeSnapshotPending && !entry.group.userData.parked) {
          // Duplicate resume copy: keep the frozen interpolation span intact
          // (matching `CrowdSystem.setAgents`) so play/pause never snaps.
          if (moveDist > 1e-6) entry.from.copy(entry.to)
        } else if (entry.missed === 1) {
          entry.from.copy(entry.to)
        } else {
          entry.from.set(x, y, z)
          // Prepared/parked consists have no current live pose. A first paused
          // snapshot must place them too, without waiting for interpolation.
          entry.group.position.set(x, y, z)
        }
        entry.to.set(x, y, z)
        entry.active = true
        entry.missed = 0
      }
      const stockCls: StockClass = STOCK_CLASSES[stockIdx] ?? 'B'
      entry.audioGeom = { stock: stockCls, cars, modelScale, power, doorSides }
      entry.group.rotation.z = yaw
      const prevMotion = entry.motion
      if (reappeared) {
        entry.hasMoved = false
        entry.hasOpenedDoors = doorsOpen
        entry.prevDoorOpen = doorsOpen
        entry.doorOpenSimS = 0
        entry.warningEmitted = false
        entry.openWarningEmitted = false
        entry.broadcastEmitted = false
        entry.closeSlamEmitted = false
        entry.crewDoorOpenEmitted = false
        entry.crewDoorCloseEmitted = false
        entry.doorsClosing = false
        entry.motion = doorsOpen ? 'stopped' : 'braking'
        entry.motionElapsedS = 0
        entry.motionRunId = entry.motion === 'stopped' ? undefined : `${entry.sig}:b:${++this.motionRunSeq}`
      } else {
        if (doorsOpen) {
          entry.motion = 'stopped'
          entry.hasOpenedDoors = true
          entry.doorsClosing = false
          if (!entry.prevDoorOpen && doorSides !== 0) {
            if (!entry.openWarningEmitted) {
              entry.openWarningEmitted = true
              this.pushTrainEvent('door-open-warning', entry)
            }
            this.pushTrainEvent('door-open', entry)
            entry.doorOpenSimS = 0
            entry.warningEmitted = false
            entry.broadcastEmitted = false
            entry.closeSlamEmitted = false
          }
        } else {
          if (entry.prevDoorOpen && doorSides !== 0) {
            entry.closeSlamEmitted = false
            entry.doorsClosing = true
            // At fast-forward speeds (16× / 64×), worker ticks can flip doorsOpen -> false
            // before rendered `doorOpenSimS` reaches `warnAt`; guarantee warning still fires.
            if (!entry.warningEmitted) {
              entry.warningEmitted = true
              this.pushTrainEvent('door-warning', entry)
            }
          }
          if (moveDist > 0.02) {
            entry.hasMoved = true
            entry.motion = entry.hasOpenedDoors ? 'accelerating' : 'braking'
            if (entry.hasOpenedDoors && entry.doorsClosing && !entry.closeSlamEmitted && doorSides !== 0) {
              // Fast-forward jumped directly from dwell into departure before doors finished rendering shut.
              entry.closeSlamEmitted = true
              entry.doorsClosing = false
              this.pushTrainEvent('door-close', entry)
            }
          } else if (entry.hasOpenedDoors && prevMotion === 'accelerating') {
            // Preserve active departure phase across duplicate snapshots (e.g. pause/resume or model reload).
            entry.motion = 'accelerating'
          } else if (!entry.hasMoved && !entry.hasOpenedDoors) {
            entry.motion = 'braking'
          } else {
            entry.motion = 'stopped'
          }
        }
        if (entry.motion !== prevMotion) {
          entry.motionElapsedS = 0
          entry.motionRunId = entry.motion === 'stopped'
            ? undefined
            : `${entry.sig}:${entry.motion === 'accelerating' ? 'a' : 'b'}:${++this.motionRunSeq}`
        }
        entry.prevDoorOpen = doorsOpen
      }
      // `visible` here is the sim's own state — a consist between services is
      // parked — and `parked` carries it across an `applyLevel`, which owns the
      // flag otherwise (the level slicing and the sim both write it).
      // Recover the track anchor from the platform-aligned cabin origin, including cached poses.
      if(lineId!==undefined)entry.group.userData.lineId=lineId
      if(data)this.repaintBadge(entry.group,data)
      entry.group.userData.levelZs = [floorBand(Math.round(z - trainOriginForScale(modelScale)), this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)]
      entry.group.userData.parked = false
      // Doors ease open and shut per bank in `updateTrains`, never snapping.
      entry.group.userData.doorOpen = doorsOpen ? 1 : 0
      entry.group.userData.doorSides = doorSides
      if(route) {
        entry.previousDistance=reappeared ? route.distance : entry.driverRun?.route?.distance??route.distance
        entry.group.userData.routeOrigin=entry.to
        articulate(entry.group,route,route.distance)
      }
      entry.driverRun = driverRuns?.[i]
      entry.driverAlpha = 0
      this.staffLeadingCab(entry)
      this.updateDriver(entry, 0)
      this.level.applyGroupLevel(entry.group, 'train')
    }
    const parked: TrainEntry[] = []
    for (const entry of this.trainSlots.values()) {
      // Park it first: the sim's own state (a consist between services) is what the
      // storey slice reads, and a stale entry is parked exactly like a waiting one.
      if (!entry.active) {
        entry.group.userData.parked = true
        entry.group.visible = false
        parked.push(entry)
      }
    }
    parked.sort((left, right) => left.missed - right.missed)
    for (const entry of parked.slice(TRAIN_PARKED_LIMIT)) {
      this.dropConsist(entry.group)
      this.trainSlots.delete(entry.sig)
    }
    // A screen opens with the consist berthed at its own rail — not with any
    // train of the line — so 上行/下行 (and two stations on one line) move
    // independently. Both island faces match the one consist between them.
    for (const psd of this.psdGroups) {
      let open = false
      let berthSig: string | null = null
      for (const t of berthedTrains) {
        if (Math.abs(psd.z - t.z) > 2) continue
        const dx = psd.x - t.x
        const dy = psd.y - t.y
        const along = Math.abs(dx * t.fx + dy * t.fy)
        const acrossSigned = -dx * t.fy + dy * t.fx
        const across = Math.abs(acrossSigned)
        if (along <= t.half + psd.half + 2 && across <= 3.5) {
          const sideBit = acrossSigned >= 0 ? 1 : 2
          if ((t.doorSides & sideBit) !== 0) {
            berthSig = t.sig
            if (t.doorsOpen) open = true
            if (open) break
          }
        }
      }
      psd.group.userData.berthTrainSig = berthSig
      psd.group.userData.doorTarget = open ? 1 : 0
    }
    this.resumeSnapshotPending = false
    this.updateTrains(performance.now(), 0)
  }

  /** Keep a paused consist rigidly attached when its presentation tray is dragged. */
  snapPresentationPoses():void {
    for(const entry of this.trainSlots.values()) {
      entry.from.copy(entry.to)
      entry.group.position.copy(entry.to)
    }
  }

  /** Place every visible consist between its last two worker poses, and ease doors. */
  updateTrains(now: number, dt: number): void {
    const alpha = Math.min(1, Math.max(0, (now - this.ctx.lastStateTime) / this.ctx.stateIntervalMs))
    const doorDt = this.playing ? dt : 0
    const simDt = doorDt > 0 ? doorDt * (1000 / this.ctx.stateIntervalMs) : 0
    if (doorDt > 0) this.doorFlashTime += doorDt
    for (const entry of this.trainSlots.values()) {
      if (this.playing && entry.active) entry.group.position.lerpVectors(entry.from, entry.to, alpha)
      const route=entry.driverRun?.route
      if(route && entry.active) {
        const from=entry.previousDistance??route.distance
        articulate(entry.group,route,this.playing?from+(route.distance-from)*alpha:route.distance)
      }
      if (!entry.group.visible) {
        entry.doorWarnMode = 'off'
        continue
      }
      if (simDt > 0 && entry.active && entry.motion && entry.motion !== 'stopped') {
        entry.motionElapsedS = (entry.motionElapsedS ?? 0) + simDt
      }
      const prevDoorT = (entry.group.userData.doorT as number[] | undefined) ?? [0, 0]
      const prevMaxDoor = Math.max(prevDoorT[0], prevDoorT[1])
      this.advanceTrainDoors(entry.group, doorDt)
      if (this.playing) entry.driverAlpha = alpha
      this.updateDriver(entry, entry.driverAlpha ?? 0)
      const curDoorT = (entry.group.userData.doorT as number[] | undefined) ?? [0, 0]
      const curMaxDoor = Math.max(curDoorT[0], curDoorT[1])
      const doorIsOpenCmd = ((entry.group.userData.doorOpen as number) ?? 0) > 0.5
      const doorSides = (entry.group.userData.doorSides as number) ?? 0
      const hasOpenableSides = doorSides !== 0
      if (simDt > 0 && entry.active && hasOpenableSides) {
        if (doorIsOpenCmd) {
          entry.doorOpenSimS = (entry.doorOpenSimS ?? 0) + simDt
          if (!entry.broadcastEmitted && entry.doorOpenSimS >= 2.2) {
            entry.broadcastEmitted = true
            this.pushTrainEvent('broadcast', entry)
          }
          const warnAt = Math.max(TRAIN_DOOR_TRAVEL + 1, TRAIN_DOOR_TRAVEL + TRAIN_DWELL - DOOR_WARN_PRE_CLOSE_S)
          if (!entry.warningEmitted && entry.doorOpenSimS >= warnAt) {
            entry.warningEmitted = true
            this.pushTrainEvent('door-warning', entry)
          }
        } else if (prevMaxDoor > curMaxDoor || (entry.doorsClosing && !entry.closeSlamEmitted)) {
          // Fallback if a train joined mid-dwell or fast-forward jumped straight to closed:
          // guarantee door-warning and door-close still fire in order without skipping.
          if (!entry.warningEmitted) {
            entry.warningEmitted = true
            this.pushTrainEvent('door-warning', entry)
          }
          if (!entry.closeSlamEmitted) {
            const slamThresh = Math.min(0.95, DOOR_CLOSE_SLAM_LEAD_S / DOOR_TRAVEL_S)
            if (curMaxDoor <= slamThresh) {
              entry.closeSlamEmitted = true
              entry.doorsClosing = false
              this.pushTrainEvent('door-close', entry)
            }
          }
        }
      }
      let warnMode: DoorWarningMode = 'off'
      if (entry.active && hasOpenableSides) {
        if ((doorIsOpenCmd && curMaxDoor < 0.995) || (!doorIsOpenCmd && entry.openWarningActive)) warnMode = 'opening'
        else if (doorIsOpenCmd && entry.warningEmitted) warnMode = 'closing-warn'
        else if (!doorIsOpenCmd && curMaxDoor > 0.005) warnMode = 'closing'
      }
      entry.doorWarnMode = warnMode
      applyTrainDoorWarningFlash(
        entry.group.userData.doorWarningRig as TrainDoorWarningRig | undefined,
        warnMode,
        this.doorFlashTime,
        doorSides,
      )
    }
    for (const psd of this.psdGroups) {
      if (!psd.group.visible) continue
      this.advanceDoors(psd.group, doorDt)
      const berthSig = psd.group.userData.berthTrainSig as string | null | undefined
      const berth = berthSig ? this.trainSlots.get(berthSig) : undefined
      let psdMode: DoorWarningMode = 'off'
      if (berth?.active && berth.doorWarnMode && berth.doorWarnMode !== 'off') {
        psdMode = berth.doorWarnMode
      } else {
        const target = (psd.group.userData.doorTarget as number) ?? 0
        const cur = (psd.group.userData.doorT as number) ?? 0
        if (target > 0.5 && cur < 0.995) psdMode = 'opening'
        else if (target < 0.5 && cur > 0.005) psdMode = 'closing'
      }
      applyPsdIndicatorFlash(
        psd.group.userData.psdIndicatorMat as THREE.MeshStandardMaterial | undefined,
        psdMode,
        this.doorFlashTime,
      )
    }
  }

  /** Freeze train poses and doors while paused; resume interpolation from the held pose. */
  setPlaying(on: boolean, now?: number): void {
    if (on === this.playing) return
    if (!on) {
      // Snap to the exact pause instant matching `CrowdSystem.setPlaying(false, now)`
      // so fast-forward pauses/resumes never leave cabin riders ahead of the consist.
      if (now !== undefined) this.updateTrains(now, 0)
    } else {
      for (const entry of this.trainSlots.values()) entry.from.copy(entry.group.position)
      this.resumeSnapshotPending = true
    }
    this.playing = on
  }

  /**
   * Ease a consist's two door banks separately (§1.13). A bank opens only when
   * the doors are commanded open *and* its bit is set in the berth's mask, so
   * the side facing the tunnel wall never opens — that side simply has no
   * platform screen doors to meet.
   */
  private advanceTrainDoors(root: THREE.Object3D, dt: number): void {
    const sides = (root.userData.doorSides as number) ?? 0
    const open = ((root.userData.doorOpen as number) ?? 0) > 0.5
    const target = [open && (sides & 1) !== 0 ? 1 : 0, open && (sides & 2) !== 0 ? 1 : 0]
    const t = (root.userData.doorT as number[] | undefined) ?? [0, 0]
    const step = (dt * (1000 / this.ctx.stateIntervalMs)) / DOOR_TRAVEL_S
    for (let i = 0; i < 2; i++) {
      const cur = t[i]
      if (cur === target[i]) continue
      t[i] = target[i] > cur ? Math.min(target[i], cur + step) : Math.max(target[i], cur - step)
    }
    if (t[0] !== root.userData.lastDoorLeft || t[1] !== root.userData.lastDoorRight) {
      root.userData.doorT = t
      setDoorsSides(root, t[0], t[1])
      root.userData.lastDoorLeft = t[0]
      root.userData.lastDoorRight = t[1]
    }
  }

  /**
   * Ease one group's doors toward their target. A leaf takes `DOOR_TRAVEL_S` of
   * sim time to cross, so the motion stays proportional to the sim clock at any
   * fast-forward multiplier (`stateIntervalMs` shrinks as speed climbs).
   */
  private advanceDoors(root: THREE.Object3D, dt: number): void {
    const target = (root.userData.doorTarget as number) ?? 0
    const cur = (root.userData.doorT as number) ?? 0
    if (cur === target) return
    const step = (dt * (1000 / this.ctx.stateIntervalMs)) / DOOR_TRAVEL_S
    const t = target > cur ? Math.min(target, cur + step) : Math.max(target, cur - step)
    root.userData.doorT = t
    setDoors(root, t)
  }

  /**
   * Take one consist off the scene for good: its geometry, its per-consist livery
   * (`TrainModel` tags what it minted in `userData.ownedMats`) and any instance
   * buffers it holds. The materials of the shared kit are kept — they are drawn by
   * the next consist too.
   */
  private dropConsist(group: THREE.Group): void {
    this.trainGroup.remove(group)
    disposeObject(group)
    const owned = group.userData.ownedMats as THREE.Material[] | undefined
    if (!owned) return
    for (const m of owned) {
      const map = (m as THREE.MeshStandardMaterial).map
      if (map && !m.userData.sharedMap) map.dispose()
      m.dispose()
    }
    group.userData.ownedMats = []
  }

  override dispose(): void {
    if (this.pendingUpgradeRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingUpgradeRaf)
      this.pendingUpgradeRaf = 0
    }
    this.unsubscribeBlenderTrains?.()
    this.unsubscribeBlenderTrains = undefined
    for (const entry of this.trainSlots.values()) this.dropConsist(entry.group)
    this.trainSlots.clear()
    this.driverMaterial?.dispose()
    this.driverHairMaterial?.dispose()
  }
}
