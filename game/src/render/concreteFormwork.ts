import { finishFrame } from './finishFrame.ts'
import { MeshStandardMaterial } from 'three'
import { injectRoomNightField } from './roomNightField.ts'

const varyings = /* glsl */ `
varying vec3 vConcreteFace;
varying vec3 vConcreteAcrossView;
varying vec3 vConcreteUpView;
`

const projectFace = /* glsl */ `
// Chunk vertices are already in station metres. Use their original positions so
// joints cross chunk boundaries and stay on their faces when a floor tray moves.
bool concreteWall = abs(normal.z) < 0.001;
vec3 across = concreteWall && abs(normal.x) > abs(normal.y)
  ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
vec3 up = concreteWall ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
vConcreteFace = vec3(dot(position, across), dot(position, up), normal.z);
applyFinishFrame(vConcreteFace, across, up);
mat3 concreteToView = mat3(modelViewMatrix);
#ifdef USE_INSTANCING
  concreteToView *= mat3(instanceMatrix);
#endif
#ifdef USE_BATCHING
  concreteToView *= mat3(batchingMatrix);
#endif
vConcreteAcrossView = concreteToView * across;
vConcreteUpView = concreteToView * up;
`

const reliefFunctions = /* glsl */ `
vec2 concreteBandIntegral(vec2 phase, vec2 width) {
  return floor(phase) * width + min(fract(phase), width);
}

// Integrate the gap over the pixel footprint to keep thin lines stable at a distance.
vec2 concreteBand(vec2 phase, vec2 width, vec2 footprint) {
  vec2 radius = max(vec2(0.001), footprint * 0.5);
  return clamp((concreteBandIntegral(phase + radius, width) -
    concreteBandIntegral(phase - radius, width)) / (2.0 * radius), 0.0, 1.0);
}

void applyConcreteRelief(vec3 eye, vec3 geometricNormal, inout vec3 albedo,
  inout vec3 surfaceNormal, inout float surfaceRoughness) {
  vec2 plane = vConcreteFace.xy;
  vec2 footprint = fwidth(plane);
  bool wall = abs(vConcreteFace.z) < 0.001;
  bool floorFace = vConcreteFace.z > 0.999;
  float facing = dot(eye, geometricNormal);
  if (!gl_FrontFacing || !(wall || floorFace) || facing <= 0.0) return;

  vec3 across = normalize(vConcreteAcrossView);
  vec3 up = normalize(vConcreteUpView);
  vec2 panelSize = wall ? vec2(2.0, 1.0) : vec2(2.0);
  vec2 cycles = plane / panelSize;

  if (wall) {
    vec2 panel = floor(cycles);
    float pixel = max(footprint.x, footprint.y);
    float variation = (fract(dot(panel, vec2(0.75487767, 0.56984029))) - 0.5) * 0.07;
    albedo *= 1.0 + variation * (1.0 - min(1.0, pixel));

    // One tie every metre, centred vertically on each 2 × 1 m formwork panel.
    vec2 offset = fract(plane) - 0.5;
    float distanceToTie = length(offset);
    float filterRadius = max(0.001, pixel) * 0.5;
    float resolved = 1.0 - smoothstep(0.020, 0.080, pixel);
    float rim = (1.0 - smoothstep(0.023 - filterRadius, 0.023 + filterRadius, distanceToTie)) * resolved;
    float core = (1.0 - smoothstep(0.016 - filterRadius, 0.016 + filterRadius, distanceToTie)) * resolved;
    float bevel = rim - core;
    vec3 inward = -(offset.x * across + offset.y * up) / max(0.001, distanceToTie);
    surfaceNormal = normalize(surfaceNormal + inward * bevel * 0.55);
    albedo *= 1.0 - bevel * 0.23 - core * 0.80;
    surfaceRoughness = mix(surfaceRoughness, 0.88, rim);
  }

  vec2 jointWidth = (wall ? 0.010 : 0.007) / panelSize;
  vec2 phase = fract(cycles + jointWidth * 0.5);
  vec2 gap = concreteBand(phase, jointWidth, footprint / panelSize);
  // At a grazing angle the eye sees the joint's side before its darker base.
  vec2 axisScale = vec2(length(vConcreteAcrossView), length(vConcreteUpView));
  vec2 ray = -vec2(dot(eye, across), dot(eye, up)) / (axisScale * max(0.035, facing));
  vec2 travel = clamp(ray * 0.004 / panelSize, -jointWidth, jointWidth);
  vec2 sideWidth = abs(travel);
  vec2 sidePhase = phase - (jointWidth - sideWidth) * step(0.0, travel);
  vec2 side = concreteBand(sidePhase, sideWidth, footprint / panelSize);
  float joint = max(gap.x, gap.y);
  float visibleSide = min(joint, max(side.x, side.y));
  vec2 slope = -sign(travel) * side;
  surfaceNormal = normalize(surfaceNormal * (1.0 - visibleSide * 0.55) + slope.x * across + slope.y * up);
  albedo *= 1.0 - joint * (wall ? 0.57 : 0.45) + visibleSide * 0.25;
  surfaceRoughness = mix(surfaceRoughness, 0.83, joint);
}
`

/** Standard concrete shading with Unity's formwork and saw-cut joint profiles.
 * The shader follows the material through ordinary Three.js clones. */
export class ConcreteFormworkMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${finishFrame}${varyings}`)
      .replace('#include <project_vertex>', `${projectFace}\n#include <project_vertex>`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${varyings}\n${reliefFunctions}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 concreteEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        applyConcreteRelief(concreteEye, nonPerturbedNormal, diffuseColor.rgb, normal, roughnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return 'station-concrete-formwork'
  }
}
