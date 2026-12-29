// Blender 5.3 modular rolling-stock loader & consist assembler for Web (`game/`).
//
// Serves the same 31 Blender-authored modular parts promoted to Unity (5 stocks ×
// {cab-lead, cab-trail, mid, roof-plain, roof-well, gangway} + shared pantograph)
// from `game/public/trains/{high,balanced,low}/` as Z-up Draco-compressed GLBs.
//
// In headless Node unit tests (`typeof window === 'undefined'`), `tryBuildBlenderTrain`
// returns `null` so procedural `TrainModel` unit tests remain synchronous and intact.
// In browsers, parts load asynchronously per active LOD tier, cache one tier at a
// time (releasing previous tiers on graphics quality switch), and notify `TrainSystem`
// to upgrade any placeholder consists once ready.

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import type { ModelDetail } from './detailPolicy.ts'
import { crewHingeAxis, crewHingeOffset } from './driverMotion.ts'
import { crewHinges } from './crewHinges.ts'
import { bindTrainCityPaint } from './trainCityLivery.ts'
import type { FinishId } from '../sim/types.ts'
import type { ModelMaterials } from './models/PieceBuilder.ts'
import { canvasTexture } from './models/PieceBuilder.ts'
import { trainCabinRefitFor } from './models/pieces/TrainCabinRefit.ts'
import { CAR_GAP } from './models/pieces/TrainGangway.ts'
import { pantographElbowDirection } from './models/pieces/TrainPantograph.ts'
import { deriveCabAccentColour, type TrainPose } from './models/pieces/TrainModel.ts'
import { refreshChongqingTrainMark } from './chongqingTrainMark.ts'
import {
  drawTrainGangwayScreen,
  drawTrainNetworkMap,
  drawTrainRouteScreen,
  drawTrainTvScreen,
  TRAIN_GANGWAY_SCREEN_H,
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_MAP_SCREEN_H,
  TRAIN_MAP_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  TRAIN_TV_SCREEN_W,
  type TrainScreenRouteOverride,
} from './trainScreenArt.ts'
import {
  attachTrainExteriorDoorLamps,
  createTrainDoorAmberMaterial,
  createTrainDoorRedMaterial,
} from './doorWarningLights.ts'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import { CABIN_FLOOR_Z, STOCK, type StockClass } from '../sim/stock.ts'

const TRAINS_BASE_URL = './trains/'
const DRACO_DECODER_PATH = './draco/'
const DOOR_NAME_RE = /^Train[A-Z0-9]+Door\d+$/i

type ReadyListener = () => void

interface BlenderPartTemplate {
  slug: string
  root: THREE.Group
  /** Owned materials/textures/geometries belonging to this cached template (disposed on tier unload). */
  ownedMaterials: THREE.Material[]
  ownedTextures: THREE.Texture[]
  ownedGeometries: THREE.BufferGeometry[]
}

class BlenderTrainAssetStore {
  private loader: GLTFLoader | null = null
  private draco: DRACOLoader | null = null
  private tiers = new Map<ModelDetail, Map<string, BlenderPartTemplate>>()
  private inflight = new Map<string, Promise<BlenderPartTemplate | null>>()
  private failed = new Set<string>()
  private listeners = new Set<ReadyListener>()

  canFetchInBrowser(): boolean {
    return typeof window !== 'undefined' && typeof fetch === 'function'
  }

  private getLoader(): GLTFLoader {
    if (!this.loader) {
      this.loader = new GLTFLoader()
      this.draco = new DRACOLoader()
      this.draco.setDecoderPath(DRACO_DECODER_PATH)
      this.loader.setDRACOLoader(this.draco)
    }
    return this.loader
  }

  subscribe(listener: ReadyListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    for (const fn of this.listeners) fn()
  }

  getPart(detail: ModelDetail, slug: string): BlenderPartTemplate | undefined {
    return this.tiers.get(detail)?.get(slug)
  }

  hasConsistParts(detail: ModelDetail, stock: StockClass, cars: number, power: 'third-rail' | 'catenary'): boolean {
    if (cars < 2) return false
    const needed = requiredSlugsForConsist(stock, cars, power)
    const map = this.tiers.get(detail)
    if (!map) return false
    return needed.every(slug => map.has(slug))
  }

  ensurePart(detail: ModelDetail, slug: string): Promise<BlenderPartTemplate | null> {
    const existing = this.tiers.get(detail)?.get(slug)
    if (existing) return Promise.resolve(existing)
    if (!this.canFetchInBrowser()) return Promise.resolve(null)
    const key = `${detail}/${slug}`
    if (this.failed.has(key)) return Promise.resolve(null)
    let promise = this.inflight.get(key)
    if (!promise) {
      const url = `${TRAINS_BASE_URL}${detail}/${slug}.glb`
      promise = new Promise<BlenderPartTemplate | null>(resolve => {
        this.getLoader().load(
          url,
          gltf => {
            const template = prepareTemplate(slug, gltf.scene)
            let tierMap = this.tiers.get(detail)
            if (!tierMap) {
              tierMap = new Map()
              this.tiers.set(detail, tierMap)
            }
            tierMap.set(slug, template)
            this.inflight.delete(key)
            this.notify()
            resolve(template)
          },
          undefined,
          () => {
            this.failed.add(key)
            this.inflight.delete(key)
            resolve(null)
          },
        )
      })
      this.inflight.set(key, promise)
    }
    return promise
  }

  preloadConsist(detail: ModelDetail, stock: StockClass, cars: number, power: 'third-rail' | 'catenary'): Promise<void> {
    if (cars < 2 || !this.canFetchInBrowser()) return Promise.resolve()
    const slugs = requiredSlugsForConsist(stock, cars, power)
    return Promise.all(slugs.map(slug => this.ensurePart(detail, slug))).then(() => undefined)
  }

  preloadStocks(detail: ModelDetail, stocks: Iterable<StockClass>, includeCatenary = true): Promise<void> {
    if (!this.canFetchInBrowser()) return Promise.resolve()
    const slugs = new Set<string>()
    for (const stock of stocks) {
      const s = stock.toLowerCase()
      slugs.add(`train-${s}-cab-lead`)
      slugs.add(`train-${s}-cab-trail`)
      slugs.add(`train-${s}-mid`)
      slugs.add(`train-${s}-roof-plain`)
      slugs.add(`train-${s}-gangway`)
      slugs.add('collector-shoe')
      if (includeCatenary) {
        slugs.add(`train-${s}-roof-well`)
        slugs.add('pantograph')
      }
    }
    return Promise.all([...slugs].map(slug => this.ensurePart(detail, slug))).then(() => undefined)
  }

  releaseOtherTiers(keep: ModelDetail): void {
    for (const [tier, map] of [...this.tiers.entries()]) {
      if (tier === keep) continue
      for (const tpl of map.values()) disposeTemplate(tpl)
      this.tiers.delete(tier)
    }
  }

  disposeAll(): void {
    for (const map of this.tiers.values()) {
      for (const tpl of map.values()) disposeTemplate(tpl)
    }
    this.tiers.clear()
    this.inflight.clear()
    this.draco?.dispose()
    this.draco = null
    this.loader = null
  }
}

function requiredSlugsForConsist(stock: StockClass, cars: number, power: 'third-rail' | 'catenary'): string[] {
  const s = stock.toLowerCase()
  const slugs = [`train-${s}-cab-lead`, `train-${s}-cab-trail`, `train-${s}-gangway`]
  if (cars > 2) slugs.push(`train-${s}-mid`)
  let needsPlain = false
  let needsWell = false
  let needsShoe = false
  for (let c = 0; c < cars; c++) {
    const panDir = pantographElbowDirection(stock, cars, c)
    const dir = power === 'catenary' ? panDir : 0
    if (dir !== 0) needsWell = true
    else needsPlain = true
    if (power === 'third-rail' && panDir !== 0) needsShoe = true
  }
  if (needsPlain) slugs.push(`train-${s}-roof-plain`)
  if (needsWell) {
    slugs.push(`train-${s}-roof-well`, 'pantograph')
  }
  if (needsShoe) slugs.push('collector-shoe')
  return slugs
}

function prepareTemplate(slug: string, root: THREE.Group): BlenderPartTemplate {
  const ownedMaterials = new Set<THREE.Material>()
  const ownedTextures = new Set<THREE.Texture>()
  const ownedGeometries = new Set<THREE.BufferGeometry>()

  root.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return
    const geo = obj.geometry as THREE.BufferGeometry
    ownedGeometries.add(geo)

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const mat of mats) {
      if (!mat) continue
      ownedMaterials.add(mat)
      const std = mat as THREE.MeshStandardMaterial
      // Web renderer has no environment map (NoToneMapping), so clamp raw metallic
      // materials from Blender that aren't remapped to Web's brushed-stainless shader.
      if (typeof std.metalness === 'number' && std.metalness > 0.35) {
        std.metalness = 0.25
        std.roughness = Math.max(0.35, std.roughness ?? 0.5)
      }
      if (std.map) ownedTextures.add(std.map)
      if (std.emissiveMap) ownedTextures.add(std.emissiveMap)
      if (std.normalMap) ownedTextures.add(std.normalMap)
      if (std.roughnessMap) ownedTextures.add(std.roughnessMap)
      if (std.metalnessMap) ownedTextures.add(std.metalnessMap)
      if (std.alphaMap) ownedTextures.add(std.alphaMap)
    }
  })

  return {
    slug,
    root,
    ownedMaterials: [...ownedMaterials],
    ownedTextures: [...ownedTextures],
    ownedGeometries: [...ownedGeometries],
  }
}

function disposeTemplate(tpl: BlenderPartTemplate): void {
  for (const g of tpl.ownedGeometries) g.dispose()
  for (const t of tpl.ownedTextures) t.dispose()
  for (const m of tpl.ownedMaterials) m.dispose()
}

export const blenderTrainStore = new BlenderTrainAssetStore()

export function subscribeBlenderTrains(listener: ReadyListener): () => void {
  return blenderTrainStore.subscribe(listener)
}

export function preloadBlenderTrainsForConsist(
  detail: ModelDetail,
  stock: StockClass,
  cars: number,
  power: 'third-rail' | 'catenary' = 'third-rail',
): Promise<void> {
  return blenderTrainStore.preloadConsist(detail, stock, cars, power)
}

export function preloadBlenderTrainsForStocks(
  detail: ModelDetail,
  stocks: Iterable<StockClass>,
  includeCatenary = true,
): Promise<void> {
  return blenderTrainStore.preloadStocks(detail, stocks, includeCatenary)
}

export function releaseOtherBlenderTrainTiers(keep: ModelDetail): void {
  blenderTrainStore.releaseOtherTiers(keep)
}

/**
 * Resolve a Blender GLB material name onto Web's shared ModelMaterials / refit kit
 * or per-consist dynamic livery/accent/badge materials. Unmatched custom Blender
 * cockpit materials (MFD screens, analog gauge, hazard placard, console white, seat)
 * are kept directly from the cached GLB template.
 */
interface BlenderCabinScreens {
  route: THREE.MeshBasicMaterial
  tv: THREE.MeshBasicMaterial
  gangway: THREE.MeshBasicMaterial
  networkMap: THREE.MeshBasicMaterial
}

function createBlenderScreenMaterial(name: string, width: number, height: number): THREE.MeshBasicMaterial {
  const map = canvasTexture(width, height, () => {})
  // Blender cabin screen UVs are authored upright (v=1 at physical top), so glTF exports
  // v_gltf=0 at physical top; keep flipY=false so canvas row 0 lands at the screen top.
  map.flipY = false
  return new THREE.MeshBasicMaterial({ name, map })
}

/** Repaint a Blender consist's city-adaptive cabin screens in place when city/line/colour/station route changes. */
export function refreshBlenderTrainScreens(
  group: THREE.Group,
  city?: CityStyle,
  lineId?: string,
  colour?: string,
  lineMapImage?: CanvasImageSource | null,
  route?: TrainScreenRouteOverride,
): void {
  const screens = group.userData.cabinScreens as BlenderCabinScreens | undefined
  if (!screens) return
  const normCity = normalizeCityStyle(city)
  const normLine = (lineId ?? (group.userData.lineId as string | undefined) ?? '1').trim() || '1'
  const normColour = (colour ?? '').trim().toLowerCase()
  const hasMap = lineMapImage ? '1' : '0'
  const routeKey = route
    ? [
        route.fromZh ?? '', route.fromEn ?? '',
        route.toZh ?? '', route.toEn ?? '',
        route.prevStationZh ?? '', route.prevStationEn ?? '',
        route.stationZh ?? '', route.stationEn ?? '',
        route.nextStationZh ?? '', route.nextStationEn ?? '',
      ].join('\u001f')
    : ''
  const key = `${normCity}|${normLine}|${normColour}|${hasMap}|${routeKey}`
  if (group.userData.cabinScreenKey === key) return
  group.userData.cabinScreenKey = key

  const opts = { city: normCity, lineId: normLine, colour: normColour || undefined, lineMapImage, ...route }
  const paint = (mat: THREE.MeshBasicMaterial, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const canvas = mat.map?.image as HTMLCanvasElement | undefined
    const ctx = canvas?.getContext('2d')
    if (!ctx || !canvas || !mat.map) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    draw(ctx, canvas.width, canvas.height)
    mat.map.needsUpdate = true
  }
  paint(screens.route, (g, w, h) => drawTrainRouteScreen(g, w, h, opts))
  paint(screens.tv, (g, w, h) => drawTrainTvScreen(g, w, h, opts))
  paint(screens.gangway, (g, w, h) => drawTrainGangwayScreen(g, w, h, opts))
  paint(screens.networkMap, (g, w, h) => drawTrainNetworkMap(g, w, h, opts))
}

function resolveWebMaterial(
  srcMat: THREE.Material,
  mats: ModelMaterials,
  refit: ReturnType<typeof trainCabinRefitFor>,
  livery: THREE.MeshStandardMaterial,
  floor: THREE.MeshStandardMaterial,
  badge: THREE.MeshBasicMaterial,
  doorWarnAmber: THREE.MeshStandardMaterial,
  doorWarnRed: THREE.MeshStandardMaterial,
  screens: BlenderCabinScreens,
  cabAccent?: THREE.MeshStandardMaterial,
  finish?: (id: FinishId) => THREE.Material,
): THREE.Material {
  const name = srcMat.name
  switch (name) {
    case 'lineLivery': return livery
    case 'bCabAccent': return cabAccent ?? mats.bCabAccent
    case 'cabinFloor': return floor
    case 'floor.hardwood':
    case 'floor.softwood': return finish ? finish(name) : srcMat
    case 'cabButtonAmber': return doorWarnAmber
    case 'cabEmergencyRed': return doorWarnRed
    case 'trainMark': return mats.trainMark
    case 'nanjingTrainMark': return mats.nanjingTrainMark
    case 'chongqingTrainMark': return badge
    case 'trainBody': return mats.trainBody
    case 'trainDark': return mats.trainDark
    case 'darkSteel': return mats.darkSteel
    case 'steel': return mats.steel
    case 'rubber': return mats.rubber
    case 'glass':
    case 'cabWindowGlass': return mats.glass
    case 'trainGlass': return mats.trainGlass
    case 'headlight': return mats.headlight
    case 'taillight': return mats.taillight
    case 'cabinLining': return refit.lining
    case 'cabinLight': return refit.light
    case 'cabinBrushedMetal': return refit.brushed
    case 'cabinRouteArtwork': return screens.route
    case 'cabinTvArtwork': return screens.tv
    case 'cabinGangwayArtwork': return screens.gangway
    case 'cabinNetworkMap': return screens.networkMap
    default: return srcMat
  }
}

/**
 * Clone a cached Blender part into the consist root.
 *
 * - Static meshes stay under a car wrapper placed at `(offsetX, 0, 0)` with `rotation.z = rotZ`.
 * - Movable door leaves (`Train*DoorNN`) are promoted directly onto `consistRoot` with
 *   consist-space `closedX`, `closedY`, `side`, `openSign`, `travel`, and `plugTravel`
 *   so `setDoorsSides` and `batchTrainDoors` work identically for both `rotZ = 0` and `Math.PI`.
 */
function instantiatePart(
  template: BlenderPartTemplate,
  consistRoot: THREE.Group,
  offsetX: number,
  rotZ: number,
  doorsOut: THREE.Object3D[],
  resolveMat: (m: THREE.Material) => THREE.Material,
): void {
  const flipped = Math.abs(rotZ) > 0.1
  const wrap = new THREE.Group()
  wrap.name = `blender-${template.slug}`
  wrap.position.x = offsetX
  wrap.rotation.z = rotZ

  const cloneNode = (src: THREE.Object3D): THREE.Object3D => {
    if (src instanceof THREE.Mesh) {
      // Share cached template geometry across consists so building/upgrading a
      // multi-million-triangle Blender consist never clones vertex buffers on
      // the main thread. `sharedGeometry = true` tells `disposeObject` to skip
      // disposing it; `disposeTemplate` frees it on tier unload/dispose.
      const mat = Array.isArray(src.material)
        ? src.material.map(m => resolveMat(m))
        : resolveMat(src.material)
      const mesh = new THREE.Mesh(src.geometry, mat)
      mesh.userData.sharedGeometry = true
      mesh.name = src.name
      mesh.position.copy(src.position)
      mesh.quaternion.copy(src.quaternion)
      mesh.scale.copy(src.scale)
      return mesh
    }
    const grp = new THREE.Group()
    grp.name = src.name
    grp.position.copy(src.position)
    grp.quaternion.copy(src.quaternion)
    grp.scale.copy(src.scale)
    for (const child of src.children) {
      if (src.userData.metro_crew_only && child instanceof THREE.Mesh && child.material.name === 'cabinDoorDecals') continue
      grp.add(cloneNode(child))
    }
    return grp
  }

  // Traverse direct part root children (Blender exports <PartId> -> [doors..., static_*...])
  const partRoot = template.root.children.length === 1 && template.root.children[0].children.length > 0
    ? template.root.children[0]
    : template.root

  for (const child of partRoot.children) {
    const crew = child.name.startsWith('metro-crew-door-') || child.userData.metro_crew_only
    if (crew) {
      const panel = cloneNode(child)
      const plus = child.name.startsWith('metro-crew-door-') ? child.name.endsWith('plus') : child.userData.metro_side > 0
      const end = template.slug.endsWith('-cab-trail') ? 'trail-' : ''
      panel.name = end + (plus ? 'crew-plus' : 'crew-minus')
      panel.traverse(node => { node.userData.crewPanel = true })
      wrap.add(panel)
    } else if (DOOR_NAME_RE.test(child.name) || child.name.startsWith("metro-runner-")) {
      const doorObj = cloneNode(child)
      const localX = child.position.x
      const localY = child.position.y
      const localZ = child.position.z
      const localSide = typeof child.userData.metro_side === 'number'
        ? child.userData.metro_side
        : (localY >= 0 ? 1 : -1)
      const localOpenSign = typeof child.userData.metro_open_sign === 'number'
        ? child.userData.metro_open_sign
        : 1
      const travel = typeof child.userData.metro_travel === 'number'
        ? child.userData.metro_travel
        : 0.7
      const plugTravel = typeof child.userData.metro_plug_travel === 'number'
        ? child.userData.metro_plug_travel
        : 0.06

      if (flipped) {
        doorObj.position.set(offsetX - localX, -localY, localZ)
        doorObj.rotation.z += Math.PI
      } else {
        doorObj.position.set(offsetX + localX, localY, localZ)
      }
      doorObj.userData.side = flipped ? -localSide : localSide
      doorObj.userData.openSign = flipped ? -localOpenSign : localOpenSign
      doorObj.userData.travel = travel
      doorObj.userData.plugTravel = plugTravel
      if (child.name.startsWith("metro-runner-")) {
        doorObj.userData.closedAngle = doorObj.rotation.z
        doorObj.userData.runnerReach = Math.sin(child.userData.metro_stop)
        doorObj.userData.runnerStroke = plugTravel / child.userData.metro_radius
      }
      doorObj.userData.closedX = doorObj.position.x
      doorObj.userData.closedY = doorObj.position.y

      consistRoot.add(doorObj)
      if (!child.userData.metro_crew_only) {
        consistRoot.userData.doorParts.push(doorObj)
        if (DOOR_NAME_RE.test(child.name)) doorsOut.push(doorObj)
      }
    } else {
      wrap.add(cloneNode(child))
    }
  }

  consistRoot.add(wrap)
}

/**
 * Assemble a full multi-car Blender consist when all required modular GLBs for
 * `(pose.detail, pose.stock, pose.cars, pose.power)` are resident in memory.
 * Returns `null` (and triggers background preload if in a browser) when any part
 * is not loaded yet or `cars < 2`.
 */
export function tryBuildBlenderTrain(
  mats: ModelMaterials,
  pose: TrainPose,
  finish?: (id: FinishId) => THREE.Material,
): THREE.Group | null {
  const detail: ModelDetail = pose.detail ?? 'high'
  const power = pose.power ?? 'third-rail'
  if (pose.cars < 2 || !blenderTrainStore.canFetchInBrowser()) return null
  if (!blenderTrainStore.hasConsistParts(detail, pose.stock, pose.cars, power)) {
    void blenderTrainStore.preloadConsist(detail, pose.stock, pose.cars, power)
    return null
  }

  const s = STOCK[pose.stock]
  const stockLower = pose.stock.toLowerCase()
  const total = s.length * pose.cars
  const halfLen = (s.length - CAR_GAP) / 2
  const mountOffset = halfLen - 2
  const cabExt = s.cabExtension ?? 0
  const express = pose.stock === 'D'

  const g = new THREE.Group()
  g.rotation.z = pose.yaw
  g.userData.blenderTrain = true

  const blue = new THREE.MeshStandardMaterial({ color: new THREE.Color(pose.colour), roughness: 0.3, metalness: 0.4 })
  g.userData.liveryMaterial = blue
  const floor = new THREE.MeshStandardMaterial({ color: 0x586879, roughness: 0.85, metalness: 0 })
  const doorWarnAmber = createTrainDoorAmberMaterial()
  const doorWarnRed = createTrainDoorRedMaterial()
  const ownedMats: THREE.Material[] = [blue, floor, doorWarnAmber, doorWarnRed]
  g.userData.ownedMats = ownedMats

  let cabAccent: THREE.MeshStandardMaterial | undefined
  if (pose.stock === 'B') {
    cabAccent = new THREE.MeshStandardMaterial({
      name: 'bCabAccent',
      color: deriveCabAccentColour(pose.colour),
      roughness: 0.42,
    })
    g.userData.cabAccentMaterial = cabAccent
    g.userData.ownedMats.push(cabAccent)
  }

  const badge = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.01, map: canvasTexture(512, 128, () => {}) })
  g.userData.chongqingTrainMark = badge
  g.userData.lineId = pose.lineId
  g.userData.ownedMats.push(badge)
  refreshChongqingTrainMark(badge, pose.cityStyle, pose.lineId ?? '1', pose.colour)

  const cabinScreens: BlenderCabinScreens = {
    route: createBlenderScreenMaterial('cabinRouteArtwork', TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H),
    tv: createBlenderScreenMaterial('cabinTvArtwork', TRAIN_TV_SCREEN_W, TRAIN_TV_SCREEN_H),
    gangway: createBlenderScreenMaterial('cabinGangwayArtwork', TRAIN_GANGWAY_SCREEN_W, TRAIN_GANGWAY_SCREEN_H),
    networkMap: createBlenderScreenMaterial('cabinNetworkMap', TRAIN_MAP_SCREEN_W, TRAIN_MAP_SCREEN_H),
  }
  g.userData.cabinScreens = cabinScreens
  g.userData.ownedMats.push(cabinScreens.route, cabinScreens.tv, cabinScreens.gangway, cabinScreens.networkMap)
  refreshBlenderTrainScreens(g, pose.cityStyle, pose.lineId ?? '1', pose.colour)

  const refit = trainCabinRefitFor(mats)
  const resolveMat = (src: THREE.Material) =>
    resolveWebMaterial(src, mats, refit, blue, floor, badge, doorWarnAmber, doorWarnRed, cabinScreens, cabAccent, finish)

  const doors: THREE.Object3D[] = []
  g.userData.doors = doors
  // Sliding hardware shares the door motion but does not count as extra leaves.
  g.userData.doorParts = []

  const tpl = (slug: string) => blenderTrainStore.getPart(detail, slug)!
  const leadTpl = tpl(`train-${stockLower}-cab-lead`)
  const trailTpl = tpl(`train-${stockLower}-cab-trail`)
  const midTpl = pose.cars > 2 ? tpl(`train-${stockLower}-mid`) : null
  const gangwayTpl = tpl(`train-${stockLower}-gangway`)

  const dirSign = pose.dirSign >= 0 ? 1 : -1
  const carCentre = (c: number) => c * s.length + s.length / 2 - total / 2

  // Match Unity's `export-formations.mjs` (`assembleCell`) layout exactly:
  //   cab-lead gap.localX = -mountOffset, cab-trail gap.localX = +mountOffset, mid gap.localX = -mountOffset
  for (let c = 0; c < pose.cars; c++) {
    const centre = carCentre(c)
    const isFirst = c === 0
    const isLast = c === pose.cars - 1
    const panDir = pantographElbowDirection(pose.stock, pose.cars, c)
    const elbowDir = power === 'catenary' ? panDir : 0

    let carTpl: BlenderPartTemplate
    let rotZ = 0
    let gapLocalX = -mountOffset

    if (!isFirst && !isLast) {
      carTpl = midTpl!
      rotZ = elbowDir === -1 ? Math.PI : 0
      gapLocalX = -mountOffset
    } else if (isLast) {
      carTpl = dirSign >= 0 ? leadTpl : trailTpl
      rotZ = dirSign >= 0 ? 0 : Math.PI
      gapLocalX = dirSign >= 0 ? -mountOffset : mountOffset
    } else {
      carTpl = dirSign >= 0 ? trailTpl : leadTpl
      rotZ = dirSign >= 0 ? 0 : Math.PI
      gapLocalX = dirSign >= 0 ? mountOffset : -mountOffset
    }

    instantiatePart(carTpl, g, centre, rotZ, doors, resolveMat)

    const gapX = centre + (rotZ !== 0 ? -gapLocalX : gapLocalX)
    const roofSlug = elbowDir === 0 ? `train-${stockLower}-roof-plain` : `train-${stockLower}-roof-well`
    instantiatePart(tpl(roofSlug), g, gapX, 0, doors, resolveMat)

    if (elbowDir !== 0) {
      // Pantograph GLB is authored with elbow = +1; flip 180° when elbowDir = -1.
      instantiatePart(tpl('pantograph'), g, gapX, elbowDir < 0 ? Math.PI : 0, doors, resolveMat)
    } else if (power === 'third-rail' && panDir !== 0) {
      // Third-rail collector shoe mounts on both sides in the middle of the bogie matching the pantograph location.
      const panDelta = (!isFirst && !isLast)
        ? (panDir === -1 ? mountOffset : -mountOffset)
        : (gapX - centre)
      const shoeX = centre + Math.sign(panDelta) * (Math.abs(panDelta) - 0.925)
      instantiatePart(tpl('collector-shoe'), g, shoeX, 0, doors, resolveMat)
    }

    if (c > 0) {
      const joint = c * s.length - total / 2
      instantiatePart(gangwayTpl, g, joint, 0, doors, resolveMat)
    }
  }

  // Attach the leading driver cab seat anchor (`driver-cab-interior`) so
  // `TrainSystem.staffLeadingCab` seats the live anime driver inside the new cockpit.
  const leadNose = (total / 2 + cabExt) * dirSign
  const driverCabAnchor = new THREE.Group()
  driverCabAnchor.name = 'driver-cab-interior'
  driverCabAnchor.position.x = leadNose
  driverCabAnchor.rotation.z = dirSign >= 0 ? 0 : Math.PI
  // Both directions use cab-lead at the driving end. The anchor already
  // rotates with it, so convert the exported cushion to nose-relative space once.
  const seat = leadTpl.root.children[0]?.userData.metro_driver_seat
  const position = Array.isArray(seat) && seat.length === 3
    ? new THREE.Vector3(seat[0] - s.length / 2 - cabExt, seat[1], seat[2] - .427)
    : new THREE.Vector3(express ? -3.2 : -1.33, pose.stock === 'C' ? -s.width * .205 : 0,
        CABIN_FLOOR_Z + (express ? .47 : 0))
  driverCabAnchor.userData.driverSeat = { position, express }
  g.add(driverCabAnchor)
  // Bind in nose-relative space, including the reversed formation and D's offset pivot.
  const panels: THREE.Object3D[] = []
  for (const name of ['crew-plus', 'crew-minus']) {
    const side = name === 'crew-plus' ? 1 : -1
    for (const nose of [1, -1]) {
      const panel = g.getObjectByName(nose > 0 ? name : 'trail-' + name)
      if (!panel) continue
      if (nose > 0) driverCabAnchor.attach(panel)
      const bounds = new THREE.Box3()
      panel.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return
        node.geometry.computeBoundingBox()
        bounds.union(node.geometry.boundingBox!)
      })
      panel.userData.closed = panel.position.clone()
      panel.userData.hinge = bounds.getCenter(new THREE.Vector3())
      panel.userData.hinge.x = (nose > 0 ? bounds.min.x : bounds.max.x) + nose * crewHingeOffset()
      panel.userData.hinge.y = side * crewHingeAxis(express, Math.abs(panel.userData.hinge.y))
      panel.userData.hinge.z = 0
      const hardware = crewHinges(express, side, mats.darkSteel, express || pose.stock === 'L' ? refit.lining : refit.brushed)
      hardware.frame.scale.x = nose
      hardware.frame.position.copy(panel.userData.hinge).add(panel.position)
      hardware.frame.position.z = 0
      hardware.bindPivot(delta=>{
        const shift = side * delta
        hardware.frame.position.y -= shift
        panel.userData.hinge.y -= shift
      })
      panel.parent!.add(hardware.frame)
      if (nose < 0) continue
      panel.userData.poseHinges = hardware.pose
      panel.userData.doorX = panel.position.x + bounds.getCenter(new THREE.Vector3()).x
      panels.push(panel)
    }
  }
  g.userData.crewPanels = panels
  driverCabAnchor.userData.halfWidth = s.width / 2

  const { extPlus, extMinus } = attachTrainExteriorDoorLamps(g, mats, ownedMats, pose.stock, pose.cars, detail)
  g.userData.doorWarningRig = { amber: doorWarnAmber, red: doorWarnRed, extPlus, extMinus }
  g.userData.repaintCityPaint = bindTrainCityPaint(g, pose.stock, mats)
  g.userData.repaintCityPaint(normalizeCityStyle(pose.cityStyle), pose.colour)

  g.scale.setScalar(pose.modelScale ?? 1)
  g.position.set(pose.x, pose.y, pose.z)
  return g
}
