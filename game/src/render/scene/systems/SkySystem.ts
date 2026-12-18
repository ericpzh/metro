import type { ModelMaterials } from '../../models/PieceBuilder.ts'
import type { GraphicsQuality } from '../../detailPolicy.ts'
import * as THREE from 'three'
import { STATION_CLEAR } from '../lightRig.ts'
import { DEFAULT_SIM_TIME, timeOfDayOf } from '../../../sim/constants.ts'
import { normalizeSkyStyle, type SkyStyle } from '../../../sim/skyStyles.ts'
import { CityBlocks } from './CityBlocks.ts'
import { SkyPanorama } from './SkyPanorama.ts'
import { PanoramaGround, PHOTO_DEPTH, STREET_TOP } from './PanoramaGround.ts'
import type { GroundBounds } from '../../../sim/ground.ts'
import type { StationData } from '../../../sim/types.ts'

const CUBEMAP_SIZE = 512
const HORIZON = new THREE.Color('#d4e6ef')
const ZENITH = new THREE.Color('#438bd0')
const BELOW = new THREE.Color('#849ba9')
const CLOUD = new THREE.Color('#ffffff')
const PANORAMA_DAY_FOG = new THREE.Color('#8b99a7')
const PANORAMA_NIGHT_FOG = new THREE.Color('#101927')
const PANORAMA_TWILIGHT_FOG = new THREE.Color('#927f79')

/** Local sunrise/sunset, repeating with the simulation's day rather than wall time. */
export function outdoorDaylight(simTime: number): number {
  const hour = skyHour(simTime)
  return smooth(5, 7, hour) * (1 - smooth(17, 19, hour))
}

export function skyIntensity(simTime: number): number {
  return THREE.MathUtils.lerp(0.015, 1, outdoorDaylight(simTime))
}

function skyHour(simTime: number): number {
  return timeOfDayOf(Number.isFinite(simTime) ? simTime : DEFAULT_SIM_TIME) / 3600
}

/** Panorama diffuse light, warm low sun, sun azimuth, and night emissive strength. */
function panoramaLighting(hour: number, target: THREE.Vector4): void {
  const day = smooth(5.05, 7.05, hour) * (1 - smooth(16.95, 18.95, hour))
  const morning = smooth(4.85, 5.65, hour) * (1 - smooth(6.45, 7.55, hour))
  const evening = smooth(16.45, 17.55, hour) * (1 - smooth(18.35, 19.50, hour))
  const lamps = 1 - smooth(0.10, 0.63, day)
  target.set(day, Math.max(morning, evening), 1 - 2 * smooth(8, 16, hour), lamps)
}

function smooth(a: number, b: number, value: number): number {
  const t = THREE.MathUtils.clamp((value - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y)
  const u = smooth(0, 1, x - ix), v = smooth(0, 1, y - iy)
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(hash(ix, iy), hash(ix + 1, iy), u),
    THREE.MathUtils.lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v,
  )
}

function cloudField(x: number, y: number): number {
  return noise(x, y) * 0.55 + noise(x * 2.03 + 17, y * 2.03) * 0.25
    + noise(x * 4.07, y * 4.07 + 31) * 0.13 + noise(x * 8.11, y * 8.11) * 0.07
}

/** A fixed, seamless sky: cloud detail is baked once, rather than animated by sim time. */
function createSky(): THREE.CubeTexture {
  const size = CUBEMAP_SIZE
  const direction = new THREE.Vector3()
  const color = new THREE.Color()
  const faces = Array.from({ length: 6 }, (_, face) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    const pixels = ctx.createImageData(size, size)
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const u = 2 * (col + 0.5) / size - 1
        const v = 1 - 2 * (row + 0.5) / size
        // CubeTexture order is +x, -x, +y, -y, +z, -z; the game uses z-up.
        switch (face) {
          case 0: direction.set(1, v, -u); break
          case 1: direction.set(-1, v, u); break
          case 2: direction.set(u, 1, -v); break
          case 3: direction.set(u, -1, v); break
          case 4: direction.set(u, v, 1); break
          default: direction.set(-u, v, -1)
        }
        direction.normalize()
        const height = direction.z
        color.copy(HORIZON).lerp(height >= 0 ? ZENITH : BELOW, Math.pow(Math.abs(height), 0.55))
        if (height > 0) {
          // Project onto a high cloud layer: distant clouds bunch towards the horizon.
          const x = direction.x * 2.8 / (height + 0.16) + 12
          const y = direction.y * 2.8 / (height + 0.16) + 7
          const field = cloudField(x, y)
          const cover = smooth(0.49, 0.7, field) * smooth(0.01, 0.18, height)
          const shade = smooth(0.48, 0.8, field)
          color.lerp(CLOUD, cover * (0.72 + 0.28 * shade))
        }
        color.convertLinearToSRGB()
        const i = (row * size + col) * 4
        pixels.data[i] = Math.round(color.r * 255)
        pixels.data[i + 1] = Math.round(color.g * 255)
        pixels.data[i + 2] = Math.round(color.b * 255)
        pixels.data[i + 3] = 255
      }
    }
    ctx.putImageData(pixels, 0, 0)
    return canvas
  })
  const texture = new THREE.CubeTexture(faces)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/** Presentation background only (GAME-SPEC §11); no picking, slicing or lighting. */
export class SkySystem {
  private clouds?: THREE.CubeTexture
  private panorama: SkyPanorama
  private readonly ground: PanoramaGround
  private readonly originalFogFar: number
  private panoramic = false
  private hour = skyHour(DEFAULT_SIM_TIME)
  private appliedHour = NaN
  private lighting = new THREE.Vector4()
  private horizon = new THREE.Color()
  private readonly city: CityBlocks
  private style: SkyStyle = 'clouds'
  private appliedStyle?: SkyStyle
  private shown = false
  private intensity = skyIntensity(DEFAULT_SIM_TIME)
  private appliedIntensity = NaN
  private scene: THREE.Scene
  private voidColor = new THREE.Color(STATION_CLEAR)

  constructor(scene: THREE.Scene, pavement: THREE.Material, mats: ModelMaterials) {
    this.city = new CityBlocks(this.lighting,this.horizon,mats)
    this.scene = scene
    this.originalFogFar = scene.fog instanceof THREE.Fog ? scene.fog.far : 320
    this.ground = new PanoramaGround(pavement)
    scene.add(this.ground, this.city)
    this.panorama = new SkyPanorama(scene)
  }

  setSimTime(simTime: number): void {
    this.hour = skyHour(simTime)
    this.intensity = skyIntensity(simTime)
  }

  setStyle(value: SkyStyle | undefined): boolean {
    const style = normalizeSkyStyle(value)
    if (style === this.style) return false
    this.style = style
    if (style === 'clouds') this.panorama.hide()
    return true
  }

  setVoidColor(color: number): void {
    this.voidColor.setHex(color)
    if (!this.shown && this.scene.fog instanceof THREE.Fog) this.scene.fog.color.copy(this.voidColor)
  }

  update(hideUI: boolean, street?: GroundBounds | null, camera?: THREE.Camera, data?: StationData | null,
    quality: GraphicsQuality = 'high'): void {
    this.updateBackground(hideUI)
    // Open street and building undersides overlap when viewed from below.
    this.ground.visible = this.panoramic && !!street && !!camera && camera.position.z >= STREET_TOP
    this.city.update(this.style, this.ground.visible ? street : null, camera, data, quality)
    if (this.ground.visible && street && camera) this.ground.update(street, camera)
  }

  private updateBackground(hideUI: boolean): void {
    const timeChanged = this.style !== 'clouds' && this.hour !== this.appliedHour
    if (hideUI === this.shown && this.intensity === this.appliedIntensity && this.style === this.appliedStyle && !timeChanged) return
    this.shown = hideUI
    this.appliedIntensity = this.intensity
    this.appliedStyle = this.style
    this.appliedHour = this.hour

    this.panorama.hide()
    let panoramic = false
    if (hideUI && this.style !== 'clouds') {
      panoramaLighting(this.hour, this.lighting)
      this.horizon.copy(PANORAMA_NIGHT_FOG).lerp(PANORAMA_DAY_FOG, this.lighting.x)
      this.horizon.lerp(PANORAMA_TWILIGHT_FOG, this.lighting.y * 0.46)
      panoramic = true
      this.panorama.show(this.lighting, this.horizon, this.clouds ??= createSky())
    }

    this.panoramic = panoramic
    this.scene.background = hideUI && !panoramic ? this.clouds ??= createSky() : null
    this.scene.backgroundIntensity = hideUI && !panoramic ? this.intensity : 1
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.far = panoramic ? PHOTO_DEPTH : this.originalFogFar
      if (panoramic) this.scene.fog.color.copy(this.horizon)
      else if (hideUI) this.scene.fog.color.copy(HORIZON).multiplyScalar(this.intensity)
      else this.scene.fog.color.copy(this.voidColor)
    }
  }

  dispose(): void {
    if (this.shown) this.scene.background = null
    this.scene.backgroundIntensity = 1
    this.clouds?.dispose()
    this.city.dispose()
    this.ground.removeFromParent()
    this.ground.geometry.dispose()
    this.panorama.dispose()
  }
}
