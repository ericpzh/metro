import * as THREE from 'three'
import type { SkyStyle } from '../../../sim/skyStyles.ts'
import { PHOTO_DEPTH, STREET_TOP } from './PanoramaGround.ts'

type PanoramaStyle = Exclude<SkyStyle, 'clouds'>

const forest = new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/trees.jpg', import.meta.url).href
const SECTORS = 8
const SLOT_OFFSETS = [-1, 0, 1] as const

function detailUrl(sector: number): string {
  return new URL(`../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/Detail/trees-${sector}.jpg`, import.meta.url).href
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
  uniform sampler2D detail0;
  uniform sampler2D detail1;
  uniform sampler2D detail2;
  uniform vec3 detailIds;
  uniform vec3 horizonColor;
  uniform vec4 lighting;
  uniform float city;
  varying vec3 skyDirection;
  varying vec3 photoPoint;

  float luma(vec3 color) {
    return dot(color, vec3(0.2126, 0.7152, 0.0722));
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

  vec3 distantColor() {
    vec3 dir = normalize(skyDirection);
    // Map height onto a vertical plane so the 0 m line stays straight across a wide view.
    float rise = cameraPosition.z - STREET_TOP + photoPoint.z;
    if (rise <= 0.0) return horizonColor;
    float elevation = atan(rise, PHOTO_DEPTH);
    float azimuth = length(photoPoint.xy) > 0.00001 ? atan(photoPoint.y, photoPoint.x) : 0.0;
    float longitude = azimuth * 0.15915494 + 0.5;
    vec2 uv = vec2(longitude, 0.4 + elevation * 0.60058469);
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
    if (city > 0.5) return sky;
    float coverage = smoothstep(1946.0, 2074.0, (1.0 - uv.y) * 4096.0);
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
  private material = new THREE.ShaderMaterial({
    defines: { PHOTO_DEPTH: PHOTO_DEPTH.toFixed(1), STREET_TOP: STREET_TOP.toFixed(1) },
    uniforms: {
      panorama: { value: null }, horizonColor: { value: new THREE.Color() },
      clouds: { value: null },
      lighting: { value: new THREE.Vector4() },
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
      if (this.style === 'trees' && renderer.capabilities.maxTextureSize >= 4104) this.updateDetail(-matrix[8], -matrix[9])
      this.material.uniformsNeedUpdate = true
    }
    scene.add(this.mesh)
  }

  show(style: PanoramaStyle, lighting: THREE.Vector4, horizon: THREE.Color, clouds: THREE.CubeTexture): boolean {
    this.mesh.visible = false
    if (style !== this.style) {
      this.clear()
      this.style = style
      if (style === 'trees') this.load()
    }
    if (style === 'trees' && !this.texture) return false
    this.material.uniforms.panorama.value = this.texture
    this.material.uniforms.clouds.value = clouds
    this.material.uniforms.lighting.value.copy(lighting)
    this.material.uniforms.horizonColor.value.copy(horizon)
    this.material.uniforms.city.value = style === 'trees' ? 0 : style === 'apartments' ? 2 : 1
    this.mesh.visible = true
    return true
  }

  hide(): void { this.mesh.visible = false }

  private load(): void {
    const request = this.request
    const texture = new THREE.TextureLoader().load(forest, image => {
      if (request !== this.request) { image.dispose(); return }
      this.texture = image
      this.invalidate()
    }, undefined, () => texture.dispose())
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = THREE.RepeatWrapping
    texture.anisotropy = 4
  }

  private updateDetail(x: number, y: number): void {
    const count = SECTORS
    const center = Math.floor((Math.atan2(y, x) / (2 * Math.PI) + 0.5) * count) % count
    if (center === this.centerSector) return
    this.centerSector = center
    const sectors = SLOT_OFFSETS.map(offset => (center + offset + count) % count)
    this.activeSectors = sectors
    for (const [sector, tile] of this.tiles) {
      if (sectors.includes(sector)) continue
      tile.dispose()
      this.tiles.delete(sector)
    }
    for (const sector of sectors) {
      if (this.tiles.has(sector)) continue
      const tile = new THREE.TextureLoader().load(detailUrl(sector), () => {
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
    this.material.dispose()
  }
}
