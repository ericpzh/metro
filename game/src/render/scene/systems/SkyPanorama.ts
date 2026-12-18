import * as THREE from 'three'
import { PHOTO_DEPTH, STREET_TOP } from './PanoramaGround.ts'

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

// Keep the sky grading in sync with StationSky.shader.
const fragmentShader = /* glsl */ `
  uniform samplerCube clouds;
  uniform vec3 horizonColor;
  uniform vec4 lighting;
  varying vec3 skyDirection;
  varying vec3 photoPoint;

  vec3 distantColor() {
    vec3 dir = normalize(skyDirection);
    // Map height onto a vertical plane so the 0 m line stays straight across a wide view.
    float rise = cameraPosition.z - STREET_TOP + photoPoint.z;
    if (rise <= 0.0) return horizonColor;
    float elevation = atan(rise, PHOTO_DEPTH);
    float sunFacing = smoothstep(-0.60, 0.95, dir.x * lighting.z);
    float warmLight = lighting.y * (0.40 + 0.60 * sunFacing);
    float towardHorizon = 1.0 - smoothstep(0.03, 0.55, max(0.0, elevation));

    // Match Three's background cube handedness and the station clock. Keep
    // the low sky in the same bank of haze as the distant buildings.
    vec3 air = horizonColor * (1.0 + 0.46 * smoothstep(0.0, 0.16, elevation));
    vec3 sky = textureCube(clouds, vec3(-dir.x, dir.yz)).rgb * mix(0.015, 1.0, lighting.x);
    sky += vec3(0.34, 0.115, 0.035) * warmLight * towardHorizon;
    sky = mix(air, sky, smoothstep(0.0, 0.48, elevation));
    return sky;
  }

  void main() {
    gl_FragColor = vec4(distantColor(), 1.0);
    #include <colorspace_fragment>
  }
`

export class SkyPanorama {
  private material = new THREE.ShaderMaterial({
    defines: { PHOTO_DEPTH: PHOTO_DEPTH.toFixed(1), STREET_TOP: STREET_TOP.toFixed(1) },
    uniforms: {
      horizonColor: { value: new THREE.Color() },
      clouds: { value: null },
      lighting: { value: new THREE.Vector4() },
      invProjection: { value: new THREE.Matrix4() }, viewToWorld: { value: new THREE.Matrix4() },
    },
    vertexShader, fragmentShader, toneMapped: false,
  })
  private mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)

  constructor(scene: THREE.Scene) {
    this.mesh.name = 'Distant sky panorama'
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10000
    this.mesh.raycast = () => {}
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      this.material.uniforms.invProjection.value.copy(camera.projectionMatrixInverse)
      this.material.uniforms.viewToWorld.value.copy(camera.matrixWorld)
      this.material.uniformsNeedUpdate = true
    }
    scene.add(this.mesh)
  }

  show(lighting: THREE.Vector4, horizon: THREE.Color, clouds: THREE.CubeTexture): void {
    this.material.uniforms.clouds.value = clouds
    this.material.uniforms.lighting.value.copy(lighting)
    this.material.uniforms.horizonColor.value.copy(horizon)
    this.mesh.visible = true
  }

  hide(): void { this.mesh.visible = false }

  dispose(): void {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
