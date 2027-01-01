import { finishFrame } from './finishFrame.ts'
import { MeshStandardMaterial } from 'three'
import { injectRoomNightField } from './roomNightField.ts'

// Shared slope-aware 3D roof projection for both 铝锌屋顶 and 瓦片.
//
// Chunk vertices and module parts are projected onto `(across, downSlope)` in
// real station metres using each face's world/model normal so ribs and barrel
// tiles always run strictly downhill from ridge to eave on pitched roof sheets
// and 45° wedges, align continuously across flat roof decks, and drape cleanly
// downward on vertical walls.

const roofVaryings = /* glsl */ `
varying vec2 vRoofPlane;
varying vec3 vRoofAcrossView;
varying vec3 vRoofDownView;
`

const roofProjectVertex = /* glsl */ `
mat4 roofModelMat = modelMatrix;
#ifdef USE_BATCHING
  roofModelMat = roofModelMat * batchingMatrix;
#endif
#ifdef USE_INSTANCING
  roofModelMat = roofModelMat * instanceMatrix;
#endif
vec3 roofWPos = (roofModelMat * vec4(position, 1.0)).xyz;
vec3 roofWNorm = normalize(mat3(roofModelMat) * normal);
vec3 roofAcrossW;
vec3 roofDownW;
if (abs(roofWNorm.z) >= 0.995) {
  roofAcrossW = vec3(1.0, 0.0, 0.0);
  roofDownW = vec3(0.0, -1.0, 0.0);
} else if (abs(roofWNorm.z) <= 0.05) {
  roofAcrossW = normalize(cross(vec3(0.0, 0.0, 1.0), roofWNorm));
  roofDownW = vec3(0.0, 0.0, -1.0);
} else {
  roofAcrossW = normalize(cross(vec3(0.0, 0.0, 1.0), roofWNorm));
  roofDownW = normalize(cross(roofWNorm, roofAcrossW));
}
vRoofPlane = vec2(dot(roofWPos, roofAcrossW), dot(roofWPos, roofDownW));
#ifdef STATION_PLAN
if (dot(finishAxis,finishAxis)>0.5) {
  vec3 frame=vec3(uv,normal.z);
  applyFinishFrame(frame,roofAcrossW,roofDownW);
  roofDownW=-roofDownW;
  vRoofPlane=vec2(frame.x,-frame.y);
}
#endif
vRoofAcrossView = mat3(viewMatrix) * roofAcrossW;
vRoofDownView = mat3(viewMatrix) * roofDownW;
`

const aluzincFragment = /* glsl */ `
float aluzincHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

// Standing-seam / trapezoidal YX-250 aluzinc rib profile (0.25 m pitch, 36 mm depth).
// Includes flat pan with twin stiffening micro-beads, crisp sloped flanks with rolled
// bends, and a flat crown with a subtle centre stiffener groove.
float aluzincProfile(float u, float beadFade) {
  float d = abs(u - 0.68);
  float linearRamp = clamp((0.215 - d) / 0.120, 0.0, 1.0);
  float softRamp = smoothstep(0.215, 0.095, d);
  float rib = mix(linearRamp, softRamp, 0.35);
  float crownGroove = smoothstep(0.024, 0.0, d) * 0.045 * beadFade;
  float panBead1 = smoothstep(0.028, 0.008, abs(u - 0.14));
  float panBead2 = smoothstep(0.028, 0.008, abs(u - 0.30));
  float beads = (panBead1 + panBead2) * 0.085 * beadFade;
  return clamp(rib - crownGroove + beads, 0.0, 1.0);
}

void applyAluzincRoofRelief(vec3 eye, vec3 geometricNormal, inout vec3 albedo,
  inout vec3 surfaceNormal, inout float surfaceRoughness) {
  float facing = dot(eye, geometricNormal);
  if (!gl_FrontFacing || facing <= 0.0) return;

  vec2 plane = vRoofPlane;
  vec2 footprint = fwidth(plane);
  float pixel = max(0.0005, max(footprint.x, footprint.y));

  vec3 across = normalize(vRoofAcrossView);
  vec3 down = normalize(vRoofDownView);

  const float ribPitch = 0.25;
  const float ribDepth = 0.036;
  float parallaxFade = 1.0 - smoothstep(0.020, 0.090, pixel);
  float beadFade = 1.0 - smoothstep(0.015, 0.055, pixel);
  float normalFade = 1.0 - smoothstep(0.075, 0.240, pixel);

  // Ray-stepped 3D parallax occlusion into the raised trapezoidal ribs.
  vec2 pHit = plane;
  float hHit = aluzincProfile(fract(plane.x / ribPitch), beadFade);
  if (parallaxFade > 0.001) {
    vec2 viewDir = vec2(dot(eye, across), dot(eye, down)) / max(0.22, facing);
    vec2 maxShift = viewDir * (ribDepth * parallaxFade);
    float prevH = 1.0;
    float prevS = aluzincProfile(fract((plane.x + maxShift.x) / ribPitch), beadFade);
    float bestT = 0.0;
    bool hit = prevS >= 1.0;
    if (hit) bestT = 1.0;
    for (int i = 1; i <= 10; i++) {
      if (hit) break;
      float t = 1.0 - float(i) / 10.0;
      float s = aluzincProfile(fract((plane.x + maxShift.x * t) / ribPitch), beadFade);
      if (s >= t) {
        float denom = (prevH - prevS) + (s - t);
        float f = denom > 0.0001 ? clamp((prevH - prevS) / denom, 0.0, 1.0) : 0.5;
        bestT = mix(prevH, t, f);
        hit = true;
      }
      prevH = t;
      prevS = s;
    }
    pHit = plane + maxShift * bestT;
    hHit = aluzincProfile(fract(pHit.x / ribPitch), beadFade);
  }

  float u = fract(pHit.x / ribPitch);
  // Pre-filtered analytical slope across the trapezoidal profile.
  float du = max(0.004, pixel * 0.45 / ribPitch);
  float hL = aluzincProfile(fract(u - du), beadFade);
  float hR = aluzincProfile(fract(u + du), beadFade);
  float slopeAcross = (hR - hL) / (2.0 * du * ribPitch) * ribDepth * normalFade;
  float slopeDown = 0.0;

  // Subtle coil-batch sheet tone variation every 1 m across × 2 m down-slope.
  vec2 sheetId = vec2(floor(pHit.x), floor(pHit.y * 0.5));
  float sheetVar = (aluzincHash(sheetId) - 0.5) * 0.05 * (1.0 - min(1.0, pixel * 2.0));
  albedo *= 1.0 + sheetVar;

  // Crevice AO at the base bends of each rib + luminous metallic crown/flank contrast.
  float flankDist = abs(u - 0.68);
  float baseCrevice = smoothstep(0.045, 0.0, abs(flankDist - 0.220)) * (1.0 - hHit * 0.6);
  float crownBand = smoothstep(0.115, 0.075, flankDist);
  float shoulderEdge = smoothstep(0.025, 0.0, abs(flankDist - 0.098)) * beadFade;
  // Soft directional flank contrast so ribs read crisply even under ambient fill.
  float leftFlank = smoothstep(0.42, 0.52, u) * (1.0 - smoothstep(0.55, 0.60, u));
  float rightFlank = smoothstep(0.76, 0.81, u) * (1.0 - smoothstep(0.88, 0.94, u));
  float ribContrast = normalFade;
  albedo *= 1.0 - baseCrevice * 0.22 * ribContrast + leftFlank * 0.14 * ribContrast - rightFlank * 0.26 * ribContrast;
  albedo += vec3(0.035) * shoulderEdge * (0.35 + 0.65 * dot(albedo, vec3(0.299, 0.587, 0.114)));
  surfaceRoughness = mix(surfaceRoughness, 0.27, crownBand * 0.65 * ribContrast);
  surfaceRoughness = mix(surfaceRoughness, 0.52, baseCrevice * ribContrast);

  // Transverse sheet overlap lap seam every 2.0 m down-slope.
  // Evaluated at pHit.y so the overlap naturally zigzags in 3D over the ribs.
  float lapLocal = fract(pHit.y * 0.5) * 2.0;
  float lapFilter = max(0.003, pixel * 0.8);
  float lapShadow = (1.0 - smoothstep(0.005, 0.015 + lapFilter, lapLocal)) * normalFade;
  float lapEdge = smoothstep(2.0 - 0.010 - lapFilter, 2.0 - 0.002, lapLocal) * beadFade;
  albedo *= 1.0 - lapShadow * 0.64;
  albedo += vec3(0.06) * lapEdge;
  slopeDown -= lapShadow * 0.65;
  surfaceRoughness = mix(surfaceRoughness, 0.72, lapShadow);

  // EPDM-sealed hex washer-head self-drilling fasteners every 1.0 m in each flat pan.
  float screwFade = 1.0 - smoothstep(0.008, 0.036, pixel);
  if (screwFade > 0.001) {
    float sx = (u - 0.22) * ribPitch;
    float sy = fract(pHit.y + 0.58) - 0.5;
    float r = length(vec2(sx, sy));
    float f = max(0.0014, pixel * 0.55);
    float washer = (1.0 - smoothstep(0.0105 - f, 0.0105 + f, r)) * screwFade;
    float head = (1.0 - smoothstep(0.0062 - f, 0.0062 + f, r)) * screwFade;
    float screwDrop = (1.0 - smoothstep(0.0095 - f, 0.0145 + f, length(vec2(sx - 0.0025, sy - 0.0045)))) * (1.0 - washer) * screwFade;
    albedo *= 1.0 - screwDrop * 0.45;
    // Dark EPDM rubber washer ring, then metallic hex head with bright top glint.
    albedo = mix(albedo, albedo * 0.24, washer);
    vec3 boltMetal = max(albedo * 1.35, vec3(0.45, 0.48, 0.52));
    albedo = mix(albedo, boltMetal, head);
    surfaceRoughness = mix(surfaceRoughness, 0.84, washer);
    surfaceRoughness = mix(surfaceRoughness, 0.20, head);
    float rim = washer - head;
    vec2 radial = vec2(sx, sy) / max(0.0008, r);
    slopeAcross += radial.x * rim * 0.35;
    slopeDown += radial.y * rim * 0.35;
  }

  surfaceNormal = normalize(surfaceNormal - across * slopeAcross - down * slopeDown);
}
`

const roofTileFragment = /* glsl */ `
float roofTileHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

// Semicircular barrel / Spanish S-tile profile (0.25 m width × 0.333 m exposed course).
float roofTileBarrel(float u, float v) {
  // Subtle traditional barrel flare from top (v = 0) to bottom lip (v = 1).
  float halfW = mix(0.350, 0.382, v);
  float dx = (u - 0.5) / halfW;
  float inside = max(0.0, 1.0 - dx * dx);
  // Crisp semicircular arch blending smoothly into a shallow U-trough.
  float arch = sqrt(inside);
  float valleyU = clamp((abs(u - 0.5) - halfW) / max(0.01, 0.5 - halfW), 0.0, 1.0);
  float trough = 0.06 * valleyU * valleyU;
  return max(arch, trough);
}

float roofTileHeight(vec2 p) {
  const float tileW = 0.25;
  const float courseH = 0.33333333;
  float u = fract(p.x / tileW);
  float v = fract(p.y / courseH);
  float arch = roofTileBarrel(u, v);
  // Down-slope shingle tilt + rounded 14 mm thick front bullnose lip at v in [0.91, 1.0].
  float tilt = 0.14 * v;
  float lipT = clamp((v - 0.905) / 0.095, 0.0, 1.0);
  float lipCap = sqrt(max(0.0, 1.0 - lipT * lipT));
  float body = (0.10 + 0.76 * arch + tilt) * mix(1.0, lipCap, smoothstep(0.895, 0.915, v));
  return clamp(body, 0.0, 1.0);
}

void applyRoofTileRelief(vec3 eye, vec3 geometricNormal, inout vec3 albedo,
  inout vec3 surfaceNormal, inout float surfaceRoughness) {
  float facing = dot(eye, geometricNormal);
  if (!gl_FrontFacing || facing <= 0.0) return;

  vec2 plane = vRoofPlane;
  vec2 footprint = fwidth(plane);
  float pixel = max(0.0005, max(footprint.x, footprint.y));

  vec3 across = normalize(vRoofAcrossView);
  vec3 down = normalize(vRoofDownView);

  const float tileW = 0.25;
  const float courseH = 0.33333333;
  const float tileDepth = 0.052;
  float parallaxFade = 1.0 - smoothstep(0.022, 0.095, pixel);
  float normalFade = 1.0 - smoothstep(0.085, 0.260, pixel);

  // 10-step ray-stepped parallax occlusion into the overlapping barrel tile relief.
  vec2 pHit = plane;
  if (parallaxFade > 0.001) {
    vec2 viewDir = vec2(dot(eye, across), dot(eye, down)) / max(0.28, facing);
    vec2 maxShift = viewDir * (tileDepth * parallaxFade);
    float prevH = 1.0;
    float prevS = roofTileHeight(plane + maxShift);
    float bestT = 0.0;
    bool hit = prevS >= 1.0;
    if (hit) bestT = 1.0;
    for (int i = 1; i <= 10; i++) {
      if (hit) break;
      float t = 1.0 - float(i) / 10.0;
      float s = roofTileHeight(plane + maxShift * t);
      if (s >= t) {
        float denom = (prevH - prevS) + (s - t);
        float f = denom > 0.0001 ? clamp((prevH - prevS) / denom, 0.0, 1.0) : 0.5;
        bestT = mix(prevH, t, f);
        hit = true;
      }
      prevH = t;
      prevS = s;
    }
    pHit = plane + maxShift * bestT;
  }

  float col = floor(pHit.x / tileW);
  float row = floor(pHit.y / courseH);
  float u = fract(pHit.x / tileW);
  float v = fract(pHit.y / courseH);
  float arch = roofTileBarrel(u, v);

  // Pre-filtered 3D surface normal from the analytical barrel heightfield.
  float eps = max(0.0035, pixel * 0.35);
  float hL = roofTileHeight(pHit - vec2(eps, 0.0));
  float hR = roofTileHeight(pHit + vec2(eps, 0.0));
  float hU = roofTileHeight(pHit - vec2(0.0, eps));
  float hD = roofTileHeight(pHit + vec2(0.0, eps));
  float slopeAcross = (hR - hL) / (2.0 * eps) * tileDepth * normalFade;
  float slopeDown = (hD - hU) / (2.0 * eps) * tileDepth * normalFade;

  // Individual kiln-fired terracotta colour variation per tile (zero repeating grid).
  float h1 = roofTileHash(vec2(col, row));
  float h2 = roofTileHash(vec2(col * 1.37 + 19.1, row * 2.13 + 7.3));
  float h3 = roofTileHash(vec2(col * 0.73 + 5.7, row * 1.61 + 31.9));
  float tileVarFade = 1.0 - smoothstep(0.18, 0.55, pixel);
  vec3 kilnTint = vec3(
    0.90 + h1 * 0.21,
    0.85 + h2 * 0.24 + (h1 - 0.5) * 0.05,
    0.80 + h3 * 0.22
  );
  albedo *= mix(vec3(1.0), kilnTint, tileVarFade);

  // Subtle sun-bleaching along upper barrel crown + clay extrusion striations along v.
  float crownHighlight = smoothstep(0.45, 0.96, arch);
  float streak = sin(u * 37.7 + h2 * 6.283) * 0.022 * (1.0 - smoothstep(0.015, 0.06, pixel));
  albedo *= 1.0 + crownHighlight * 0.075 * normalFade + streak;

  // Concave drainage valley weathering, ambient occlusion, and interlocking side-lap seam.
  float valleyMask = 1.0 - smoothstep(0.05, 0.44, arch);
  float sideSeam = (1.0 - smoothstep(0.008, 0.036 + pixel * 1.2, min(u, 1.0 - u))) * normalFade;
  albedo *= 1.0 - valleyMask * 0.36 * normalFade - sideSeam * 0.24;

  // Signature scalloped horizontal drop shadow cast by the overlapping upper tile course.
  float upperArch = roofTileBarrel(u, 1.0);
  float shadowLen = 0.105 + 0.155 * upperArch;
  float shadowEdge = max(0.016, pixel * 1.6);
  float courseShadow = (1.0 - smoothstep(shadowLen - shadowEdge, shadowLen + shadowEdge * 1.4, v)) * (0.35 + 0.65 * normalFade);
  float undercut = (1.0 - smoothstep(0.012, 0.052 + shadowEdge, v)) * normalFade;
  albedo *= 1.0 - courseShadow * 0.60 - undercut * 0.30;

  // Crisp sunlit front bullnose lip just above the dark overlap step.
  float frontLip = smoothstep(0.84, 0.91, v) * (1.0 - smoothstep(0.95, 1.0, v)) * arch * normalFade;
  albedo *= 1.0 + frontLip * 0.12;

  // Sun-baked crown is smoother matte clay; weathered valleys & under-lips are rougher.
  surfaceRoughness = mix(0.80, 0.70, crownHighlight * normalFade);
  surfaceRoughness = mix(surfaceRoughness, 0.92, clamp(valleyMask * 0.7 + courseShadow * 0.8, 0.0, 1.0));

  surfaceNormal = normalize(surfaceNormal - across * slopeAcross - down * slopeDown);
}
`

/**
 * Coated aluzinc trapezoidal ribbed metal roof (铝锌屋顶) with slope-aware
 * 3D parallax relief, transverse lap seams, and EPDM-sealed fasteners.
 * Follows the material through ordinary Three.js clones and custom colour tints.
 */
export class AluzincRoofMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${finishFrame}${roofVaryings}`)
      .replace('#include <project_vertex>', `${roofProjectVertex}\n#include <project_vertex>`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${roofVaryings}\n${aluzincFragment}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 aluzincEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        applyAluzincRoofRelief(aluzincEye, nonPerturbedNormal, diffuseColor.rgb, normal, roughnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return 'station-aluzinc-roof-v1'
  }
}

/**
 * Overlapping kiln-fired terracotta barrel roof tiles (瓦片) with slope-aware
 * 3D parallax arches, scalloped course drop shadows, and per-tile kiln variation.
 */
export class RoofTileMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${finishFrame}${roofVaryings}`)
      .replace('#include <project_vertex>', `${roofProjectVertex}\n#include <project_vertex>`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${roofVaryings}\n${roofTileFragment}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 roofTileEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        applyRoofTileRelief(roofTileEye, nonPerturbedNormal, diffuseColor.rgb, normal, roughnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return 'station-roof-tile-v1'
  }
}
