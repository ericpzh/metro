import cbdProfile from '../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/CbdRoofline.json' with { type: 'json' }
import * as THREE from 'three'
import type { SkyStyle } from '../../../sim/skyStyles.ts'
import { PHOTO_DEPTH, STREET_TOP } from './PanoramaGround.ts'

type PanoramaStyle = Exclude<SkyStyle, 'clouds'>

// Both renderers load these same equirectangular environments.
const PANORAMAS: Record<PanoramaStyle, string> = {
  cbd: new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/cbd.jpg', import.meta.url).href,
  apartments: new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/apartments.jpg', import.meta.url).href,
  trees: new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/trees.jpg', import.meta.url).href,
}

// Image rows where the photographic streets or forest floor meet world grade.
const GRADE_V: Record<PanoramaStyle, number> = { cbd: 0.427, apartments: 0.410, trees: 0.400 }
// Sample complete repeats from the continuous interior of the source strips.
// Keep the tall CBD landmark clear of the wrap and avoid the outer gutters.
const STRIPS = {
  cbd: { first: 2, count: 4, heightScale: 1.75 },
  apartments: { first: 1, count: 6, heightScale: 1.4 },
  trees: { first: 0, count: 8, heightScale: 1 },
}
const SECTORS = 8
const SLOT_OFFSETS = [-1, 0, 1] as const

// CBD roofline traced in the 8192 × 4096 base image. The second half repeats
// the first. Store row offsets from y=2110 in a single 4 KiB texture so the
// silhouette stays put while higher resolution facade tiles stream in.
function cbdRoofline(): THREE.DataTexture {
  const rows = new Uint8Array(cbdProfile.rows)
  const texture = new THREE.DataTexture(rows, rows.length, 1, THREE.RedFormat)
  texture.wrapS = THREE.RepeatWrapping
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

function detailUrl(style: PanoramaStyle, sector: number): string {
  return new URL(`../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/Detail/${style}-${sector}.jpg`, import.meta.url).href
}

const vertexShader = /* glsl */ `
  uniform mat4 invProjection;
  uniform mat4 viewToWorld;
  varying vec3 skyDirection;
  varying vec3 photoPoint;
  void main() {
    vec4 ray = invProjection * vec4(position.xy, 1.0, 1.0);
    vec3 viewRay = isOrthographic ? vec3(0.0, 0.0, -1.0) : ray.xyz / -ray.z;
    skyDirection = mat3(viewToWorld) * viewRay;
    vec3 origin = isOrthographic ? vec3(ray.xy, 0.0) : vec3(0.0);
    vec3 point = origin + viewRay * PHOTO_DEPTH;
    photoPoint = mat3(viewToWorld) * point;
    // Stop the street exactly where Three's view-depth fog becomes opaque.
    vec4 clip = projectionMatrix * vec4(point, 1.0);
    gl_Position = vec4(position.xy, clip.z / clip.w, 1.0);
  }
`

// Keep the grading and equirectangular sampling in sync with StationSky.shader.
const fragmentShader = /* glsl */ `
  uniform sampler2D panorama;
  uniform samplerCube clouds;
  uniform sampler2D roofline;
  uniform vec3 strip;
  uniform sampler2D detail0;
  uniform sampler2D detail1;
  uniform sampler2D detail2;
  uniform vec3 detailIds;
  uniform vec3 horizonColor;
  uniform vec4 lighting;
  uniform float gradeV;
  uniform float city;
  varying vec3 skyDirection;
  varying vec3 photoPoint;

  float luma(vec3 color) {
    return dot(color, vec3(0.2126, 0.7152, 0.0722));
  }

  float noiseCell(vec2 cell) {
    vec3 p = fract(vec3(cell.x, cell.y, cell.x) * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  vec3 panoramaColor(vec2 uv) {
    vec3 base = texture2D(panorama, uv).rgb;
    float band = (uv.y - 0.3984375) * 4.0;
    if (band <= 0.0 || band >= 1.0) return base;

    // Eight 4096-pixel sectors with a four-pixel gutter all around.
    float longitude = fract(uv.x) * 8.0;
    float sector = floor(longitude);
    vec2 tileUv = (vec2(fract(longitude), band) * 4096.0 + 4.0) / 4104.0;
    vec3 fine;
    if (sector == detailIds.x) fine = texture2D(detail0, tileUv).rgb;
    else if (sector == detailIds.y) fine = texture2D(detail1, tileUv).rgb;
    else if (sector == detailIds.z) fine = texture2D(detail2, tileUv).rgb;
    else return base;
    return mix(base, fine, smoothstep(0.0, 0.08, min(band, 1.0 - band)));
  }

  float landCoverage(vec2 uv) {
    float row = (1.0 - uv.y) * 4096.0;
    float edge;
    float feather;
    if (city == 1.0) {
      edge = 2110.0 + texture2D(roofline, vec2(uv.x * 2.0, 0.5)).r * 255.0;
      feather = 3.0;
    } else if (city == 2.0) {
      edge = 2341.0;
      feather = 9.0;
    } else {
      edge = 2010.0;
      feather = 64.0;
    }
    return smoothstep(edge - feather, edge + feather, row);
  }

  vec3 distantColor() {
    vec3 dir = normalize(skyDirection);
    // Map height onto a vertical plane so the 0 m line stays straight across a wide view.
    float rise = cameraPosition.z - STREET_TOP + photoPoint.z;
    if (rise <= 0.0) return horizonColor;
    float elevation = atan(rise, PHOTO_DEPTH);
    float azimuth = length(photoPoint.xy) > 0.00001 ? atan(photoPoint.y, photoPoint.x) : 0.0;
    float longitude = azimuth * 0.15915494 + 0.5;
    vec2 uv = vec2(strip.x + longitude * strip.y, gradeV + elevation * 0.60058469 / strip.z);
    float artElevation = (uv.y - 0.5) / 0.60058469;

    // The foreground haze meets the station fog at grade and thins with elevation.
    float visibility = smoothstep(0.0, 0.032, elevation);
    float haze = 0.70 * exp(-elevation / 0.34);
    float sunFacing = smoothstep(-0.60, 0.95, dir.x * lighting.z);
    float warmLight = lighting.y * (0.40 + 0.60 * sunFacing);
    float atmosphere = smoothstep(-0.02, 0.14, artElevation);
    float towardHorizon = 1.0 - smoothstep(0.03, 0.55, max(0.0, elevation));
    float night = 1.0 - lighting.x;

    // Match Three's background cube handedness and the station clock. Keep
    // the low sky in the same bank of haze as the distant buildings.
    vec3 air = horizonColor * (1.0 + 0.46 * smoothstep(0.0, 0.16, elevation));
    vec3 sky = textureCube(clouds, vec3(-dir.x, dir.yz)).rgb * mix(0.015, 1.0, lighting.x);
    sky += vec3(0.34, 0.115, 0.035) * warmLight * towardHorizon;
    sky = mix(air, sky, smoothstep(0.0, 0.48, elevation));
    float coverage = landCoverage(uv);
    if (coverage <= 0.0) return sky;

    vec3 art = panoramaColor(uv);
    if (city == 0.0) {
      float wrapBlend = 0.5 * (1.0 - smoothstep(0.0, 0.012, min(uv.x, 1.0 - uv.x)));
      if (wrapBlend > 0.0) art = mix(art, panoramaColor(vec2(1.0 - uv.x, uv.y)), wrapBlend);
      coverage *= 1.0 - smoothstep(0.32, 0.52, luma(art));
    }
    vec3 color = art * mix(vec3(0.026, 0.047, 0.084), vec3(1.0), lighting.x);
    color *= mix(vec3(1.0), vec3(1.36, 0.94, 0.66), warmLight * (0.45 + 0.55 * smoothstep(0.10, 0.45, luma(art))));
    color += vec3(0.34, 0.115, 0.035) * warmLight * towardHorizon * mix(0.09, 0.61, atmosphere);
    color += vec3(0.006, 0.012, 0.028) * night * atmosphere;

    // Select dark facade details from the existing photograph as stable lit windows.
    if (city > 0.5 && lighting.w > 0.001) {
      // Keep window sizes and occupancy independent of the photograph's resolution.
      const vec2 windowUnit = 1.0 / vec2(1774.0, 887.0);
      vec3 neighbor = panoramaColor(uv + windowUnit * vec2(2.0, 1.5));
      float detail = smoothstep(0.022, 0.13, luma(neighbor) - luma(art));
      vec2 cell = uv / (windowUnit * vec2(3.0, 2.0));
      vec2 edge = abs(fract(cell) - 0.5);
      float windowShape = (1.0 - smoothstep(0.26, 0.49, edge.x)) * (1.0 - smoothstep(0.19, 0.49, edge.y));
      float shopBand = step(1.5, city) * (1.0 - smoothstep(0.012, 0.036, abs(artElevation + 0.132)));
      float occupied = smoothstep(0.80 - 0.18 * shopBand, 0.95, noiseCell(floor(cell)));
      float belowSky = 1.0 - smoothstep(0.20, 0.43, art.b - art.r);
      float buildings = smoothstep(-0.17, -0.042, artElevation) * (1.0 - smoothstep(0.055, 0.19, artElevation));
      color += vec3(1.0, 0.62, 0.27) * (0.20 * buildings * detail * occupied * windowShape * belowSky * lighting.w);
    }

    return mix(sky, mix(air, color, visibility * (1.0 - haze)), coverage);
  }

  void main() {
    gl_FragColor = vec4(distantColor(), 1.0);
    #include <colorspace_fragment>
  }
`

export class SkyPanorama {
  private readonly invalidate: () => void
  private style: PanoramaStyle | null = null
  private texture: THREE.Texture | null = null
  private readonly tiles = new Map<number, THREE.Texture>()
  private activeSectors: number[] = []
  private centerSector = -1
  private request = 0
  private readonly roofline = cbdRoofline()
  private material = new THREE.ShaderMaterial({
    defines: { PHOTO_DEPTH: PHOTO_DEPTH.toFixed(1), STREET_TOP: STREET_TOP.toFixed(1) },
    uniforms: {
      panorama: { value: null }, horizonColor: { value: new THREE.Color() },
      clouds: { value: null }, roofline: { value: this.roofline }, strip: { value: new THREE.Vector3() },
      lighting: { value: new THREE.Vector4() },
      gradeV: { value: 0.5 },
      detail0: { value: null }, detail1: { value: null }, detail2: { value: null },
      detailIds: { value: new THREE.Vector3(-1, -1, -1) },
      city: { value: 0 }, invProjection: { value: new THREE.Matrix4() }, viewToWorld: { value: new THREE.Matrix4() },
    },
    vertexShader, fragmentShader, toneMapped: false,
  })
  private mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)

  constructor(scene: THREE.Scene, invalidate: () => void) {
    this.invalidate = invalidate
    this.mesh.name = 'Distant sky panorama'
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10000
    this.mesh.raycast = () => {}
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      this.material.uniforms.invProjection.value.copy(camera.projectionMatrixInverse)
      this.material.uniforms.viewToWorld.value.copy(camera.matrixWorld)
      const matrix = camera.matrixWorld.elements
      if (this.style && renderer.capabilities.maxTextureSize >= 4104) this.updateDetail(this.style, -matrix[8], -matrix[9])
      this.material.uniformsNeedUpdate = true
    }
    scene.add(this.mesh)
  }

  show(style: PanoramaStyle, lighting: THREE.Vector4, horizon: THREE.Color, clouds: THREE.CubeTexture): boolean {
    this.mesh.visible = false
    if (style !== this.style) {
      this.clear()
      this.style = style
      this.load(style)
    }
    if (!this.texture) return false
    this.material.uniforms.panorama.value = this.texture
    this.material.uniforms.clouds.value = clouds
    const strip = STRIPS[style]
    this.material.uniforms.strip.value.set(strip.first / SECTORS, strip.count / SECTORS, strip.heightScale)
    this.material.uniforms.lighting.value.copy(lighting)
    this.material.uniforms.horizonColor.value.copy(horizon)
    this.material.uniforms.city.value = style === 'trees' ? 0 : style === 'apartments' ? 2 : 1
    this.material.uniforms.gradeV.value = GRADE_V[style]
    this.mesh.visible = true
    return true
  }

  hide(): void { this.mesh.visible = false }

  private load(style: PanoramaStyle): void {
    const request = this.request
    const texture = new THREE.TextureLoader().load(PANORAMAS[style], image => {
      if (request !== this.request) { image.dispose(); return }
      this.texture = image
      this.invalidate()
    }, undefined, () => texture.dispose())
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = THREE.RepeatWrapping
    texture.anisotropy = 4
  }

  private updateDetail(style: PanoramaStyle, x: number, y: number): void {
    const { first, count } = STRIPS[style]
    const center = Math.floor((Math.atan2(y, x) / (2 * Math.PI) + 0.5) * count) % count
    if (center === this.centerSector) return
    this.centerSector = center
    const sectors = SLOT_OFFSETS.map(offset => first + (center + offset + count) % count)
    this.activeSectors = sectors
    for (const [sector, tile] of this.tiles) {
      if (sectors.includes(sector)) continue
      tile.dispose()
      this.tiles.delete(sector)
    }
    for (const sector of sectors) {
      if (this.tiles.has(sector)) continue
      const tile = new THREE.TextureLoader().load(detailUrl(style, sector), () => {
        if (this.tiles.get(sector) !== tile) { tile.dispose(); return }
        this.bindDetail()
        this.invalidate()
      }, undefined, () => tile.dispose())
      tile.colorSpace = THREE.SRGBColorSpace
      tile.anisotropy = 4
      this.tiles.set(sector, tile)
    }
    this.bindDetail()
  }

  private bindDetail(): void {
    const uniforms = this.material.uniforms
    const ids = uniforms.detailIds.value
    ids.set(-1, -1, -1)
    for (let i = 0; i < SLOT_OFFSETS.length; i++) {
      const sector = this.activeSectors[i]
      const tile = this.tiles.get(sector)
      uniforms[`detail${i}`].value = tile?.image ? tile : null
      if (tile?.image) ids.setComponent(i, sector)
    }
    this.material.uniformsNeedUpdate = true
  }

  clear(): void {
    this.request++
    this.style = null
    this.material.uniforms.panorama.value = null
    this.hide()
    this.texture?.dispose()
    this.texture = null
    this.centerSector = -1
    this.activeSectors = []
    for (const tile of this.tiles.values()) tile.dispose()
    this.tiles.clear()
    this.bindDetail()
  }

  dispose(): void {
    this.clear()
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.roofline.dispose()
    this.material.dispose()
  }
}
