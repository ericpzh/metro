import { finishFrame } from './finishFrame.ts'
import { MeshStandardMaterial } from 'three'
import { injectRoomNightField } from './roomNightField.ts'

// Polished metro marble/stone tile shader (`floor.marble`).
// Mirrored in Unity `StationFinishRelief.hlsl` (profile 13) + `StationFinish.shader`.
//
// Features matched to modern polished station floor tiles:
//   - 0.8 x 0.8 m square slab grid aligned continuously in station metres
//   - Anti-aliased 5 mm recessed dark matte grout joints with grazing parallax
//   - 9 mm chamfered micro-bevel edge normals catching physical specular glints
//   - 22 mm subtle edge AO / patina ramp framing each tile into its grout line
//   - Per-tile deterministic tonal shift, micro-roughness shift, and subtle lippage
//     normal tilt so reflections step slightly across every tile seam
//   - Crisp Fresnel architectural reflection (stronger at grazing angles, subtle
//     straight-down) with zero reflection inside matte grout seams

const marbleVaryings = /* glsl */ `
varying vec3 vMarbleFace;
varying vec3 vMarbleAcrossView;
varying vec3 vMarbleUpView;
varying vec3 vMarbleWorldPos;
varying vec3 vMarbleWorldNormal;
`

const marbleProjectVertex = /* glsl */ `
vec3 marbleAcross = abs(normal.z) < 0.1 && abs(normal.x) > abs(normal.y)
  ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
vec3 marbleUp = abs(normal.z) < 0.1
  ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
vMarbleFace = vec3(dot(position, marbleAcross), dot(position, marbleUp), normal.z);
applyFinishFrame(vMarbleFace, marbleAcross, marbleUp);
mat4 marbleModelMat = modelMatrix;
#ifdef USE_BATCHING
  marbleModelMat = marbleModelMat * batchingMatrix;
#endif
#ifdef USE_INSTANCING
  marbleModelMat = marbleModelMat * instanceMatrix;
#endif
mat3 marbleToView = mat3(viewMatrix) * mat3(marbleModelMat);
vMarbleAcrossView = marbleToView * marbleAcross;
vMarbleUpView = marbleToView * marbleUp;
vMarbleWorldPos = (marbleModelMat * vec4(position, 1.0)).xyz;
vMarbleWorldNormal = normalize(mat3(marbleModelMat) * normal);
`

const marbleRelief = /* glsl */ `
float marbleBandIntegral(float phase, float width) {
  return floor(phase) * width + min(fract(phase), width);
}

float marbleBand(float phase, float width, float footprint) {
  float radius = max(0.001, footprint * 0.5);
  return clamp((marbleBandIntegral(phase + radius, width) -
    marbleBandIntegral(phase - radius, width)) / (2.0 * radius), 0.0, 1.0);
}

float marbleHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

vec2 marbleTileLippage(vec2 tileId, float fade) {
  float hx = marbleHash(tileId * 1.13 + vec2(3.7, 19.3)) - 0.5;
  float hy = marbleHash(tileId * 1.71 + vec2(11.1, 7.9)) - 0.5;
  return vec2(hx, hy) * (0.032 * fade);
}

void applyMarbleTileRelief(
  vec3 eye,
  vec3 geometricNormal,
  inout vec3 albedo,
  inout vec3 surfaceNormal,
  inout float surfaceRoughness,
  out float tileSpecMask,
  out float tileBevelMask,
  out float tileAoMask,
  out vec2 tileTilt
) {
  tileSpecMask = 1.0;
  tileBevelMask = 0.0;
  tileAoMask = 1.0;
  tileTilt = vec2(0.0);

  float facing = dot(eye, geometricNormal);
  bool floorOrCeil = abs(vMarbleFace.z) > 0.9;
  bool wallFace = abs(vMarbleFace.z) < 0.1;
  if (!gl_FrontFacing || !(floorOrCeil || wallFace) || facing <= 0.0) return;

  const float tileSize = 1.00;
  const float jointWidthM = 0.0040;
  const float jointDepthM = 0.0026;
  const float bevelWidthM = 0.009;
  const float aoWidthM = 0.018;

  vec2 plane = vMarbleFace.xy;
  vec2 footprintM = fwidth(plane);
  float pixelM = max(0.0005, max(footprintM.x, footprintM.y));
  float detailFade = 1.0 - smoothstep(0.04, 0.22, pixelM);

  vec3 across = normalize(vMarbleAcrossView);
  vec3 up = normalize(vMarbleUpView);
  vec2 axisScale = vec2(max(0.0001, length(vMarbleAcrossView)), max(0.0001, length(vMarbleUpView)));
  vec2 ray = -vec2(dot(eye, across), dot(eye, up)) / (axisScale * max(0.04, facing));

  // Cycles and anti-aliased recessed grout seam.
  vec2 cycles = plane / tileSize;
  vec2 tileId = floor(cycles + 0.5 * (jointWidthM / tileSize));
  vec2 tileLocalM = fract(cycles) * tileSize;
  vec2 distEdgeM = min(tileLocalM, tileSize - tileLocalM);
  vec2 jointWidth = vec2(jointWidthM / tileSize);
  vec2 footprint = footprintM / tileSize;
  vec2 phase = fract(cycles + jointWidth * 0.5);
  vec2 gap = vec2(
    marbleBand(phase.x, jointWidth.x, footprint.x),
    marbleBand(phase.y, jointWidth.y, footprint.y)
  );

  // Subtle parallax depth along the grout walls at grazing viewing angles.
  vec2 travel = clamp(ray * jointDepthM / tileSize, -jointWidth, jointWidth);
  vec2 sideWidth = abs(travel);
  vec2 sidePhase = phase - (jointWidth - sideWidth) * step(vec2(0.0), travel);
  vec2 side = vec2(
    marbleBand(sidePhase.x, sideWidth.x, footprint.x),
    marbleBand(sidePhase.y, sideWidth.y, footprint.y)
  );
  float joint = max(gap.x, gap.y);
  float visibleSide = min(joint, max(side.x, side.y));

  // Subtle per-tile tonal, polish, and lippage variation.
  float hTone = marbleHash(tileId + vec2(0.5, 1.7)) - 0.5;
  float hRough = marbleHash(tileId * 1.47 + vec2(5.3, 2.1)) - 0.5;
  vec2 lippage = marbleTileLippage(tileId, detailFade);
  albedo *= 1.0 + hTone * 0.068 * (1.0 - smoothstep(0.10, 0.45, pixelM));

  // Chamfered micro-bevel along all four edges of every slab.
  // distFromJointM = 0 at grout border, increasing inward onto the flat slab face.
  float halfJoint = jointWidthM * 0.5;
  vec2 distFromJointM = max(vec2(0.0), distEdgeM - halfJoint);
  vec2 edgeSign = vec2(
    tileLocalM.x < tileSize * 0.5 ? -1.0 : 1.0,
    tileLocalM.y < tileSize * 0.5 ? -1.0 : 1.0
  );
  float bevelFade = 1.0 - smoothstep(0.008, 0.045, pixelM);
  float bevelX = (1.0 - smoothstep(0.0, bevelWidthM, distFromJointM.x)) * (1.0 - gap.x) * bevelFade;
  float bevelY = (1.0 - smoothstep(0.0, bevelWidthM, distFromJointM.y)) * (1.0 - gap.y) * bevelFade;
  vec2 bevelSlope = edgeSign * vec2(bevelX, bevelY) * 0.42;

  // Soft edge AO / joint patina hugging each chamfer shoulder.
  float minEdgeDist = min(distFromJointM.x, distFromJointM.y);
  float ao = 1.0 - (1.0 - smoothstep(0.0, aoWidthM, minEdgeDist)) * 0.09 * detailFade;
  albedo *= ao;

  // Grout colour: refined tight architectural stone mortar (not heavy black ink).
  // Lifts slightly on dark charcoal so joints stay legible without looking harsh.
  float luma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  vec3 groutCol = mix(albedo * 0.42 + vec3(0.018), albedo * 0.56 + vec3(0.024), smoothstep(0.04, 0.25, luma));
  groutCol *= 1.0 + visibleSide * 0.20;
  albedo = mix(albedo, groutCol, joint);

  // Subtle crystalline mineral roughness modulation derived from base stone albedo.
  float mineralRough = clamp((0.88 - luma) * 0.05, -0.025, 0.030);
  float slabRough = clamp(surfaceRoughness + hRough * 0.045 + mineralRough, 0.11, 0.32);
  surfaceRoughness = mix(slabRough, 0.88, joint);
  surfaceRoughness = mix(surfaceRoughness, min(0.46, slabRough + 0.12), max(bevelX, bevelY) * 0.55);

  // Combine recessed grout wall slope, chamfer bevel slope, and per-tile lippage tilt.
  vec2 groutSlope = -sign(travel) * side * 0.85;
  vec2 netTilt = lippage + bevelSlope;
  tileTilt = netTilt;
  surfaceNormal = normalize(
    surfaceNormal * (1.0 - visibleSide * 0.55)
    + (groutSlope.x + netTilt.x) * across
    + (groutSlope.y + netTilt.y) * up
  );

  tileSpecMask = 1.0 - joint;
  tileBevelMask = max(bevelX, bevelY) * (1.0 - joint);
  tileAoMask = ao;
}

// Analytical architectural concourse reflection tailored for polished metro floors/walls
// so Web renders realistic grazing Fresnel sheen, ceiling strip/downlight reflections,
// bevel glints, and per-tile reflection stepping without an extra scene capture pass.
vec3 evaluateMarbleReflection(
  vec3 worldPos,
  vec3 worldGeoN,
  vec3 worldEyeDir,
  vec2 tileTilt,
  float roughness,
  float tileSpecMask,
  float tileBevelMask,
  float tileAoMask
) {
  if (tileSpecMask <= 0.002) return vec3(0.0);

  vec3 acrossW = abs(worldGeoN.z) < 0.1 && abs(worldGeoN.x) > abs(worldGeoN.y)
    ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 upW = abs(worldGeoN.z) < 0.1
    ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);

  // Exaggerate lippage slightly in the reflection ray so adjacent tiles catch subtly
  // different glossy sheen angles across every joint.
  vec3 reflN = normalize(worldGeoN + acrossW * (tileTilt.x * 1.45) + upW * (tileTilt.y * 1.45));
  vec3 R = reflect(-worldEyeDir, reflN);

  float ndotv = max(0.0, dot(reflN, worldEyeDir));
  float grazing = 1.0 - ndotv;
  // Clean physically grounded Fresnel: subtle straight-down so colour & speckle stay true,
  // smooth mirror-like sheen at shallow grazing angles.
  float fresnel = 0.028 + 0.54 * pow(grazing, 3.2);
  float polish = clamp(1.0 - (roughness - 0.14) * 2.2, 0.15, 1.0);

  // Smooth architectural overhead bounce & horizon sheen (no synthetic floating dots).
  float upH = clamp(R.z * 0.5 + 0.5, 0.0, 1.0);
  float horz = 1.0 - abs(R.z);
  vec3 env = mix(
    vec3(0.14, 0.15, 0.17),
    mix(vec3(0.42, 0.45, 0.49), vec3(0.62, 0.65, 0.69), pow(upH, 0.75)),
    smoothstep(0.12, 0.88, upH)
  );
  // Subtle bright architectural horizon & broad skylight softbox sheen at grazing angles.
  env += vec3(0.18, 0.19, 0.21) * pow(horz, 2.8);
  vec3 softboxDir = normalize(vec3(0.42, 0.58, 0.69));
  float broadLobe = pow(max(0.0, dot(R, softboxDir)), 10.0) * (0.28 + 0.45 * polish);
  float tightLobe = pow(max(0.0, dot(R, softboxDir)), 48.0) * (0.42 * polish);
  // Secondary soft fill reflection opposite the key so tiles gleam from any orbit angle.
  vec3 fillDir = normalize(vec3(-0.55, -0.45, 0.70));
  float fillLobe = pow(max(0.0, dot(R, fillDir)), 14.0) * (0.16 + 0.22 * polish);

  // Crisp edge bevel glint catches overhead sheen along every chamfered tile edge.
  float bevelGlint = tileBevelMask * (0.22 + 0.58 * grazing);

  vec3 reflection = env * (0.48 + 0.28 * polish) + vec3(1.0, 0.99, 0.97) * (broadLobe + tightLobe + fillLobe);
  float strength = (fresnel * (0.65 + 0.35 * polish) + bevelGlint * 0.24) * tileSpecMask * mix(0.75, 1.0, tileAoMask);
  return reflection * strength;
}
`

/** Polished marble/granite tile material with recessed grout, micro-bevels, lippage, and Fresnel reflection. */
export class MarbleTileMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${finishFrame}${marbleVaryings}`)
      .replace('#include <project_vertex>', `${marbleProjectVertex}\n#include <project_vertex>`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${marbleVaryings}\n${marbleRelief}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 marbleEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        float marbleSpecMask = 1.0;
        float marbleBevelMask = 0.0;
        float marbleAoMask = 1.0;
        vec2 marbleTilt = vec2(0.0);
        applyMarbleTileRelief(
          marbleEye,
          nonPerturbedNormal,
          diffuseColor.rgb,
          normal,
          roughnessFactor,
          marbleSpecMask,
          marbleBevelMask,
          marbleAoMask,
          marbleTilt
        );
      `)
      .replace('#include <opaque_fragment>', `
        #if !defined(TRANSPARENCY)
          if (diffuseColor.a >= 0.99) {
            vec3 marbleWorldEye = isOrthographic
              ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]))
              : normalize(cameraPosition - vMarbleWorldPos);
            vec3 marbleRefl = evaluateMarbleReflection(
              vMarbleWorldPos,
              normalize(vMarbleWorldNormal),
              marbleWorldEye,
              marbleTilt,
              roughnessFactor,
              marbleSpecMask,
              marbleBevelMask,
              marbleAoMask
            );
            outgoingLight += marbleRefl;
          }
        #endif
        #include <opaque_fragment>
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return 'station-marble-tile-v1'
  }
}
