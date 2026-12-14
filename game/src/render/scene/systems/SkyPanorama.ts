import * as THREE from 'three'
import type { SkyStyle } from '../../../sim/skyStyles.ts'

type PanoramaStyle = Exclude<SkyStyle, 'clouds'>

// Both renderers load these same equirectangular environments.
const PANORAMAS: Record<PanoramaStyle, string> = {
  cbd: new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/cbd.jpg', import.meta.url).href,
  apartments: new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/apartments.jpg', import.meta.url).href,
  trees: new URL('../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/trees.jpg', import.meta.url).href,
}

const vertexShader = /* glsl */ `
  uniform mat4 invProjection;
  uniform mat4 viewToWorld;
  varying vec3 skyDirection;
  void main() {
    vec4 ray = invProjection * vec4(position.xy, 1.0, 1.0);
    skyDirection = mat3(viewToWorld) * (isOrthographic ? vec3(0.0, 0.0, -1.0) : ray.xyz);
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`

// Keep the grading and equirectangular sampling in sync with StationSky.shader.
const fragmentShader = /* glsl */ `
  uniform sampler2D panorama;
  uniform vec3 horizonColor;
  uniform vec4 lighting;
  uniform float city;
  varying vec3 skyDirection;

  float luma(vec3 color) {
    return dot(color, vec3(0.2126, 0.7152, 0.0722));
  }

  float noiseCell(vec2 cell) {
    vec3 p = fract(vec3(cell.x, cell.y, cell.x) * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 dir = normalize(skyDirection);
    float elevation = asin(clamp(dir.z, -1.0, 1.0));
    vec2 uv = vec2(atan(dir.y, dir.x) * 0.15915494 + 0.5, 0.5 + elevation * 0.60058469);
    vec3 art = texture2D(panorama, uv).rgb;
    float wrapBlend = 0.5 * (1.0 - smoothstep(0.0, 0.012, min(uv.x, 1.0 - uv.x)));
    art = mix(art, texture2D(panorama, vec2(1.0 - uv.x, uv.y)).rgb, wrapBlend);
    art = mix(art, vec3(0.19, 0.38, 0.67), smoothstep(0.49, 0.82, elevation));

    // Pull the sky and the world toward the same fog color below the horizon.
    float groundFade = smoothstep(-0.23, -0.119, elevation);
    float sunFacing = smoothstep(-0.60, 0.95, dir.x * lighting.z);
    float warmLight = lighting.y * (0.40 + 0.60 * sunFacing);
    float atmosphere = smoothstep(-0.02, 0.14, elevation);
    float towardHorizon = 1.0 - smoothstep(0.03, 0.55, max(0.0, elevation));
    float night = 1.0 - lighting.x;

    vec3 color = art * mix(vec3(0.026, 0.047, 0.084), vec3(1.0), lighting.x);
    color *= mix(vec3(1.0), vec3(1.36, 0.94, 0.66), warmLight * (0.45 + 0.55 * smoothstep(0.10, 0.45, luma(art))));
    color += vec3(0.34, 0.115, 0.035) * warmLight * towardHorizon * mix(0.09, 0.61, atmosphere);
    color += vec3(0.006, 0.012, 0.028) * night * atmosphere;

    // Select dark facade details from the existing photograph as stable lit windows.
    if (city > 0.5 && lighting.w > 0.001) {
      // Keep window sizes and occupancy independent of the photograph's resolution.
      const vec2 windowUnit = 1.0 / vec2(1774.0, 887.0);
      vec3 neighbor = texture2D(panorama, uv + windowUnit * vec2(2.0, 1.5)).rgb;
      float detail = smoothstep(0.022, 0.13, luma(neighbor) - luma(art));
      vec2 cell = uv / (windowUnit * vec2(3.0, 2.0));
      vec2 edge = abs(fract(cell) - 0.5);
      float windowShape = (1.0 - smoothstep(0.26, 0.49, edge.x)) * (1.0 - smoothstep(0.19, 0.49, edge.y));
      float shopBand = step(1.5, city) * (1.0 - smoothstep(0.012, 0.036, abs(elevation + 0.132)));
      float occupied = smoothstep(0.80 - 0.18 * shopBand, 0.95, noiseCell(floor(cell)));
      float belowSky = 1.0 - smoothstep(0.20, 0.43, art.b - art.r);
      float buildings = smoothstep(-0.17, -0.042, elevation) * (1.0 - smoothstep(0.055, 0.19, elevation));
      color += vec3(1.0, 0.62, 0.27) * (0.20 * buildings * detail * occupied * windowShape * belowSky * lighting.w);
    }

    gl_FragColor = vec4(mix(horizonColor, color, groundFade), 1.0);
    #include <colorspace_fragment>
  }
`

export class SkyPanorama {
  private readonly invalidate: () => void
  private style: PanoramaStyle | null = null
  private texture: THREE.Texture | null = null
  private request = 0
  private material = new THREE.ShaderMaterial({
    uniforms: {
      panorama: { value: null }, horizonColor: { value: new THREE.Color() },
      lighting: { value: new THREE.Vector4() },
      city: { value: 0 }, invProjection: { value: new THREE.Matrix4() }, viewToWorld: { value: new THREE.Matrix4() },
    },
    vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
  })
  private mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)

  constructor(scene: THREE.Scene, invalidate: () => void) {
    this.invalidate = invalidate
    this.mesh.name = 'Distant sky panorama'
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10000
    this.mesh.raycast = () => {}
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      this.material.uniforms.invProjection.value.copy(camera.projectionMatrixInverse)
      this.material.uniforms.viewToWorld.value.copy(camera.matrixWorld)
    }
    scene.add(this.mesh)
  }

  show(style: PanoramaStyle, lighting: THREE.Vector4, horizon: THREE.Color): boolean {
    this.mesh.visible = false
    if (style !== this.style) {
      this.clear()
      this.style = style
      this.load(style)
    }
    if (!this.texture) return false
    this.material.uniforms.panorama.value = this.texture
    this.material.uniforms.lighting.value.copy(lighting)
    this.material.uniforms.horizonColor.value.copy(horizon)
    this.material.uniforms.city.value = style === 'trees' ? 0 : style === 'apartments' ? 2 : 1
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

  clear(): void {
    this.request++
    this.style = null
    this.material.uniforms.panorama.value = null
    this.hide()
    this.texture?.dispose()
    this.texture = null
  }

  dispose(): void {
    this.clear()
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
