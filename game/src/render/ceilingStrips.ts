import { finishFrame } from './finishFrame.ts'
import { Color, MeshStandardMaterial } from 'three'
import { injectRoomNightField } from './roomNightField.ts'

// Real-life metro sparse-and-dense metal strip ceiling (疏密结合金属条板天花)
// mirrored 1:1 in Unity `StationFinishRelief.hlsl` (profiles 11 and 12).
//
// 4.0 m transverse × 2.0 m longitudinal repeating module in document metres:
// - Dense bay (x ∈ [0.00, 2.00]): recessed cassette of 6 closely-spaced wide
//   powder-coated aluminum strip panels (292 mm face, 18 mm folded shadow seam,
//   fine micro-perforation/ribbing) framed by proud 70 mm × 105 mm carrier beams.
// - Linear HVAC slot diffuser (x ∈ [2.035, 2.217]): continuous 3-vane air slot
//   bordering the dense band.
// - Sparse open-grid bay (x ∈ [2.273, 3.965]): 3 widely-spaced 58 mm × 105 mm
//   longitudinal aluminum box bars (423 mm pitch, 365 mm open dark voids) with
//   transverse cross-bars every 1.0 m, revealing a deep matte-black structural
//   plenum with parallax hanger rails, cable tray, and MEP conduit pipes.

const stripVaryings = /* glsl */ `
varying vec3 vStripFace;
varying vec3 vStripX;
varying vec3 vStripY;
`

const stripRelief = /* glsl */ `
uniform vec3 stripTint;
uniform float stripCrosswise;

float stripBandIntegral(float phase, float width) {
  return floor(phase) * width + min(fract(phase), width);
}

float stripBand(float phase, float width, float footprint) {
  float radius = max(0.0008, footprint * 0.5);
  return clamp((stripBandIntegral(phase + radius, width) -
    stripBandIntegral(phase - radius, width)) / (radius * 2.0), 0.0, 1.0);
}

float stripHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

// Analytical 1D extruded box-bar intersection across depth [0, depth].
// Returns vec3(frontCoverage, sideCoverage, depthFractionAlongSide).
vec3 evalExtrudedBar(float coord, float rayAxis, float period, float center,
  float widthM, float depthM, float fpCycle, float maxSweepM) {
  float bw = widthM / period;
  float start = center - widthM * 0.5;
  float phase = fract((coord - start) / period);
  float front = stripBand(phase, bw, fpCycle);
  float trueSweep = rayAxis * depthM / period;
  float sweepM = clamp(rayAxis * depthM, -maxSweepM, maxSweepM);
  float sweep = sweepM / period;
  float covered = stripBand(phase + max(0.0, sweep), min(1.0, bw + abs(sweep)), fpCycle);
  float side = max(0.0, covered - front);
  float u = fract(phase);
  float gapU = u < bw * 0.5 ? (1.0 - bw) : max(0.0, u - bw);
  float distFromEdge = sweep > 0.0 ? (1.0 - bw) - gapU : gapU;
  float visSpan = max(0.0004, abs(trueSweep));
  float tDepth = mix(clamp(distFromEdge / visSpan, 0.0, 1.0), 0.5, smoothstep(0.25, 0.75, fpCycle));
  return vec3(front, side, tDepth);
}

// Track the nearest 3D hit along the ceiling ray for front/side box bars.
void accumulateBar(vec3 bar, float depthM, float raySign, vec3 axisDir, float mask,
  inout float bestFront, inout float bestSide, inout float bestZ, inout float bestT, inout vec3 bestSideNormal) {
  float f = bar.x * mask;
  float s = bar.y * mask;
  float cov = min(1.0, f + s);
  if (cov <= 0.001) return;
  float zHit = f >= s ? 0.0 : bar.z * depthM;
  if (f > 0.001) {
    bestFront = max(bestFront, f);
  }
  if (s > 0.001 && (zHit < bestZ || bestSide <= 0.001)) {
    bestZ = zHit;
    bestT = bar.z;
    bestSide = max(bestSide, s);
    bestSideNormal = axisDir * (-raySign);
  } else if (s > 0.001) {
    bestSide = max(bestSide, s);
  }
}

void applyMetalStripRelief(vec3 eye, vec3 geometricNormal, vec3 vertexShade,
  inout vec3 albedo, inout vec3 surfaceNormal, inout float roughness, inout float metalness) {
  float facing = dot(eye, geometricNormal);
  if (!gl_FrontFacing || facing <= 0.0) return;

  vec3 axisX = normalize(vStripX);
  vec3 axisY = normalize(vStripY);
  vec2 rayXY = -vec2(dot(eye, axisX), dot(eye, axisY)) /
    (vec2(max(0.0001, length(vStripX)), max(0.0001, length(vStripY))) * max(0.030, facing));
  bool crosswise = stripCrosswise > 0.5;
  vec2 plane = crosswise ? vStripFace.yx : vStripFace.xy;
  vec2 ray = crosswise ? rayXY.yx : rayXY;
  vec3 acrossDir = crosswise ? axisY : axisX;
  vec3 alongDir = crosswise ? axisX : axisY;

  float fpX4 = fwidth(plane.x * 0.25);
  float fpY2 = fwidth(plane.y * 0.5);
  float pixelM = max(0.0006, max(fpX4 * 4.0, fpY2 * 2.0));

  const float beamDepth = 0.105;
  float rxSign = ray.x >= 0.0 ? 1.0 : -1.0;
  float rySign = ray.y >= 0.0 ? 1.0 : -1.0;

  // --- Group A & B: Foreground aluminum carrier frame + sparse open-grid bars (z = 0..0.105 m) ---
  float fgFront = 0.0;
  float fgSide = 0.0;
  float fgZ = 10.0;
  float fgT = 0.5;
  vec3 fgSideNormal = vec3(0.0);

  // Longitudinal main carrier box beams at x = 0.00, 2.00, 2.245 (period 4.0 m).
  accumulateBar(evalExtrudedBar(plane.x, ray.x, 4.0, 0.000, 0.070, beamDepth, fpX4, 1.85),
    beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
  accumulateBar(evalExtrudedBar(plane.x, ray.x, 4.0, 2.000, 0.070, beamDepth, fpX4, 1.85),
    beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
  accumulateBar(evalExtrudedBar(plane.x, ray.x, 4.0, 2.245, 0.056, beamDepth, fpX4, 0.36),
    beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);

  // Sparse open-grid longitudinal bars at x = 2.696, 3.119, 3.542 (423 mm pitch, 58 mm width -> 365 mm voids).
  accumulateBar(evalExtrudedBar(plane.x, ray.x, 4.0, 2.696, 0.058, beamDepth, fpX4, 0.365),
    beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
  accumulateBar(evalExtrudedBar(plane.x, ray.x, 4.0, 3.119, 0.058, beamDepth, fpX4, 0.365),
    beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);
  accumulateBar(evalExtrudedBar(plane.x, ray.x, 4.0, 3.542, 0.058, beamDepth, fpX4, 0.365),
    beamDepth, rxSign, acrossDir, 1.0, fgFront, fgSide, fgZ, fgT, fgSideNormal);

  // Transverse main carrier beam at y = 0.00 (period 2.0 m), continuous across dense & sparse,
  // uninterrupted by the linear HVAC slot diffuser channel [2.035, 2.217].
  vec3 barT0 = evalExtrudedBar(plane.y, ray.y, 2.0, 0.000, 0.070, beamDepth, fpY2, 0.92);
  float zT0 = barT0.x >= barT0.y ? 0.0 : barT0.z * beamDepth;
  float uT0 = mod(plane.x + ray.x * zT0, 4.0);
  float notDiffuserT0 = 1.0 - stripBand(fract((uT0 - 2.035) * 0.25), 0.182 * 0.25, fpX4);
  accumulateBar(barT0, beamDepth, rySign, alongDir, notDiffuserT0, fgFront, fgSide, fgZ, fgT, fgSideNormal);

  // Mid-bay transverse sparse cross-bar at y = 1.00 (period 2.0 m), inside sparse bay [2.245, 4.00].
  vec3 barT1 = evalExtrudedBar(plane.y, ray.y, 2.0, 1.000, 0.058, beamDepth, fpY2, 0.92);
  float zT1 = barT1.x >= barT1.y ? 0.0 : barT1.z * beamDepth;
  float uT1 = mod(plane.x + ray.x * zT1, 4.0);
  float inSparseT1 = stripBand(fract((uT1 - 2.245) * 0.25), 1.755 * 0.25, fpX4);
  accumulateBar(barT1, beamDepth, rySign, alongDir, inSparseT1, fgFront, fgSide, fgZ, fgT, fgSideNormal);

  // --- Group E: Deep dark structural ceiling plenum (z = 0.165..0.30 m) ---
  vec2 pSlab = plane + ray * 0.30;
  float slabMod = 0.86 + 0.28 * stripHash(floor(pSlab * 1.5));
  float slabRib = stripBand(fract((pSlab.y - 0.45) * 0.5), 0.11, fpY2);
  vec3 plenumCol = mix(vec3(0.0085, 0.0098, 0.0128) * slabMod, vec3(0.015, 0.017, 0.022), slabRib * 0.55);
  float plenumRough = 0.91;
  float plenumMetal = 0.03;
  vec3 plenumNormal = geometricNormal;

  // Dark MEP cable tray & cylindrical conduit pipes at z = 0.235 m inside sparse bay.
  vec2 pMep = plane + ray * 0.235;
  float uMep = mod(pMep.x, 4.0);
  float trayMask = stripBand(fract((uMep - 2.86) * 0.25), 0.30 * 0.25, fpX4);
  float trayRung = stripBand(fract(pMep.y * 4.0), 0.14, fwidth(pMep.y * 4.0));
  float trayRail = stripBand(fract((uMep - 2.86) * 0.25), 0.024 * 0.25, fpX4)
    + stripBand(fract((uMep - 3.136) * 0.25), 0.024 * 0.25, fpX4);
  float trayCover = clamp(max(trayRail, trayMask * (0.28 + 0.55 * trayRung)), 0.0, 1.0);
  vec3 trayCol = mix(vec3(0.014, 0.017, 0.023), vec3(0.030, 0.035, 0.044), min(1.0, trayRail));
  plenumCol = mix(plenumCol, trayCol, trayCover);
  plenumRough = mix(plenumRough, 0.72, trayCover);

  // Two dark steel conduit pipes running longitudinally inside sparse bay (x = 2.52, 3.58).
  float pipe1 = stripBand(fract((uMep - 2.496) * 0.25), 0.048 * 0.25, fpX4);
  float pipe2 = stripBand(fract((uMep - 3.556) * 0.25), 0.048 * 0.25, fpX4);
  float pipeMask = clamp(pipe1 + pipe2, 0.0, 1.0);
  if (pipeMask > 0.001) {
    float pRel = pipe1 >= pipe2 ? (uMep - 2.52) / 0.024 : (uMep - 3.58) / 0.024;
    float cyl = sqrt(max(0.08, 1.0 - clamp(pRel * pRel, 0.0, 0.92)));
    vec3 pipeCol = vec3(0.024, 0.028, 0.036) * (0.55 + 0.65 * cyl);
    plenumCol = mix(plenumCol, pipeCol, pipeMask);
    plenumRough = mix(plenumRough, 0.56, pipeMask);
    plenumMetal = mix(plenumMetal, 0.14, pipeMask);
    plenumNormal = normalize(mix(plenumNormal, normalize(geometricNormal + acrossDir * (pRel * 0.55)), pipeMask));
  }

  // Dark steel unistrut hanger channels at z = 0.165 m (transverse every 1.0 m, offset 0.5 m).
  vec2 pHanger = plane + ray * 0.165;
  float hangerMask = stripBand(fract(pHanger.y - 0.476), 0.048, fwidth(pHanger.y));
  plenumCol = mix(plenumCol, vec3(0.022, 0.026, 0.034), hangerMask);
  plenumRough = mix(plenumRough, 0.76, hangerMask);

  // Start background result with the deep structural plenum.
  vec3 bgCol = plenumCol;
  float bgRough = plenumRough;
  float bgMetal = plenumMetal;
  vec3 bgNormal = plenumNormal;
  float bgDepth = 0.165;

  // --- Group D: Linear HVAC slot diffuser (x ∈ [2.035, 2.217], z = 0.012..0.056 m) ---
  vec2 pDiff = plane + ray * 0.012;
  float uDiff = mod(pDiff.x, 4.0);
  float inDiff = stripBand(fract((uDiff - 2.035) * 0.25), 0.182 * 0.25, fpX4);
  if (inDiff > 0.001) {
    vec3 ductCol = vec3(0.006, 0.007, 0.010);
    float fpVane = fwidth(pDiff.x / 0.0455);
    vec3 vane = evalExtrudedBar(uDiff - 2.035, ray.x, 0.0455, 0.0, 0.011, 0.024, fpVane, 0.0345);
    float vFront = vane.x;
    float vSide = vane.y;
    float vCov = min(1.0, vFront + vSide);
    float vShade = mix(0.40, 0.14, vane.z);
    vec3 vaneCol = stripTint * (0.88 * vFront + 0.85 * vShade * vSide);
    vec3 diffCol = ductCol * (1.0 - vCov) + vaneCol;
    vec3 diffNorm = normalize(geometricNormal * (1.0 - 0.65 * vSide) + acrossDir * (-rxSign * vSide * 0.65));
    bgCol = mix(bgCol, diffCol, inDiff);
    bgRough = mix(bgRough, mix(0.90, 0.42, vCov), inDiff);
    bgMetal = mix(bgMetal, mix(0.02, 0.14, vCov), inDiff);
    bgNormal = normalize(mix(bgNormal, diffNorm, inDiff));
    bgDepth = mix(bgDepth, 0.012, inDiff);
  }

  // --- Group C: Dense metal strip cassette (x ∈ [0.035, 1.965], y ∈ [0.035, 1.965], z = 0.016..0.048 m) ---
  vec2 pDense = plane + ray * 0.016;
  float uD = mod(pDense.x, 4.0);
  float vD = mod(pDense.y, 2.0);
  float inDenseBay = stripBand(fract((uD - 0.035) * 0.25), 1.930 * 0.25, fpX4)
    * stripBand(fract((vD - 0.035) * 0.5), 1.930 * 0.5, fpY2);
  if (inDenseBay > 0.001) {
    // Dark recessed mounting backing behind the 6 floating strip panels.
    vec3 denseCol = vec3(0.014, 0.016, 0.021);
    float denseRough = 0.86;
    float denseMetal = 0.03;
    vec3 denseNormal = geometricNormal;
    float denseZ = 0.052;

    // 6 closely-spaced wide metal strip panels: pitch 0.310 m, face 0.292 m, seam 0.018 m.
    float envX = stripBand(fract((uD - 0.060) * 0.25), 1.880 * 0.25, fpX4);
    float envY = stripBand(fract((vD - 0.079) * 0.5), 1.842 * 0.5, fpY2);
    float inCassette = envX * envY;

    float fpStrip = fwidth(pDense.y / 0.310);
    vec3 stripBar = evalExtrudedBar(vD - 0.079, ray.y, 0.310, 0.146, 0.292, 0.032, fpStrip, 0.018);
    // Outer cassette end flanges (inside the 25 mm X and 44 mm Y perimeter reveals).
    vec3 endX = evalExtrudedBar(pDense.x, ray.x, 4.0, 1.000, 1.880, 0.032, fpX4, 0.025);
    vec3 endY = evalExtrudedBar(pDense.y, ray.y, 2.0, 1.000, 1.842, 0.032, fpY2, 0.044);

    float sFront = stripBar.x * inCassette;
    float sSideY = max(stripBar.y * inCassette, endY.y * envX);
    float sSideX = endX.y * envY;
    float sSide = clamp(max(sSideY, sSideX), 0.0, 1.0);
    float sCover = clamp(sFront + sSide, 0.0, 1.0);

    if (sCover > 0.001) {
      float stripIdx = floor(clamp((vD - 0.079) / 0.310, 0.0, 5.99));
      vec2 bayId = vec2(floor(pDense.x * 0.25), floor(pDense.y * 0.5));
      float toneVar = (stripHash(bayId * 7.3 + vec2(stripIdx * 3.1, 1.7)) - 0.5) * 0.045;
      float varFade = 1.0 - smoothstep(0.08, 0.35, pixelM);

      // Fine longitudinal micro-ribbing / micro-perforation texture on acoustic aluminum strips.
      float microFade = 1.0 - smoothstep(0.007, 0.028, pixelM);
      float ribWave = sin(pDense.y * 448.8) * 0.5 + 0.5;
      float perfDot = (sin(pDense.x * 360.0) * sin(pDense.y * 360.0)) * 0.5 + 0.5;
      float microGrain = ((ribWave - 0.5) * 0.032 + (perfDot - 0.5) * 0.022) * microFade;

      // Soft folded-edge bevel shadow & perimeter carrier overhang AO.
      float localStripY = mod(vD - 0.079, 0.310);
      float edgeDist = min(localStripY, max(0.0, 0.292 - localStripY));
      float bevelFade = 1.0 - smoothstep(0.008, 0.045, pixelM);
      float edgeBevel = (1.0 - smoothstep(0.0, 0.011, edgeDist)) * bevelFade;
      float edgeSign = localStripY < 0.146 ? -1.0 : 1.0;

      float frameDist = min(min(uD - 0.060, 1.940 - uD), min(vD - 0.079, 1.921 - vD));
      float frameAo = 1.0 - (1.0 - smoothstep(0.0, 0.045, max(0.0, frameDist))) * 0.14;

      vec3 panelFaceCol = stripTint * vec3(0.845, 0.855, 0.868)
        * (1.0 + toneVar * varFade + microGrain - edgeBevel * 0.09) * frameAo;
      float sideDepthFrac = sSideY >= sSideX ? stripBar.z : endX.z;
      float flangeShade = mix(0.58, 0.18, sideDepthFrac);
      vec3 flangeCol = stripTint * vec3(0.84, 0.85, 0.87) * flangeShade;

      float sideWeight = max(0.0, sCover - sFront);
      vec3 stripHitCol = (panelFaceCol * sFront + flangeCol * sideWeight) / max(0.001, sCover);
      vec3 flangeNormal = sSideY >= sSideX ? alongDir * (-rySign) : acrossDir * (-rxSign);
      vec3 bevelNormal = normalize(geometricNormal + alongDir * (edgeSign * edgeBevel * 0.16));
      vec3 stripHitNorm = normalize(bevelNormal * (1.0 - 0.72 * sideWeight) + flangeNormal * (0.72 * sideWeight));

      denseCol = mix(denseCol, stripHitCol, sCover);
      denseRough = mix(denseRough, mix(0.38 + (1.0 - perfDot) * 0.04 * microFade, 0.48, sideWeight), sCover);
      denseMetal = mix(denseMetal, mix(0.15, 0.12, sideWeight), sCover);
      denseNormal = normalize(mix(denseNormal, stripHitNorm, sCover));
      denseZ = mix(0.052, mix(0.016, 0.032, sideWeight), sCover);
    }

    bgCol = mix(bgCol, denseCol, inDenseBay);
    bgRough = mix(bgRough, denseRough, inDenseBay);
    bgMetal = mix(bgMetal, denseMetal, inDenseBay);
    bgNormal = normalize(mix(bgNormal, denseNormal, inDenseBay));
    bgDepth = mix(bgDepth, denseZ, inDenseBay);
  }

  // --- Composite foreground carrier frame & sparse open-grid over background layers ---
  // If a foreground beam sidewall is deeper than the recessed panel/diffuser plane (e.g.
  // grazing behind a dense strip), let the closer 3D layer win smoothly.
  float inRecessed = max(inDenseBay, inDiff);
  float fgBehindRecessed = smoothstep(bgDepth - 0.002, bgDepth + 0.002, fgZ) * inRecessed * (1.0 - fgFront);
  float fgSideVisible = fgSide * (1.0 - fgBehindRecessed);
  float fgCover = clamp(fgFront + fgSideVisible, 0.0, 1.0);
  float fgSideWeight = max(0.0, fgCover - fgFront);

  // Powder-coated crisp architectural silver-white aluminum box beams.
  float beamSideShade = mix(0.78, 0.28, fgT);
  vec3 beamFrontCol = stripTint * vec3(1.03, 1.035, 1.045);
  vec3 beamSideCol = stripTint * vec3(0.98, 0.99, 1.00) * beamSideShade;
  vec3 fgCol = (beamFrontCol * fgFront + beamSideCol * fgSideWeight) / max(0.001, fgCover);
  vec3 fgNorm = normalize(geometricNormal * (1.0 - 0.78 * fgSideWeight) + fgSideNormal * (0.78 * fgSideWeight));

  vec3 finalCol = mix(bgCol, fgCol, fgCover);
  albedo = vertexShade * finalCol;
  surfaceNormal = normalize(mix(bgNormal, fgNorm, fgCover));
  roughness = mix(bgRough, mix(0.35, 0.44, fgSideWeight), fgCover);
  metalness = mix(bgMetal, 0.12, fgCover);
}
`

/** Analytical 3D parallax sparse-and-dense metal strip ceiling (疏密结合金属条板天花). */
export class MetalStripCeilingMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.uniforms.stripTint = { value: new Color(this.userData.stripTint ?? 0xdce0e6) }
    shader.uniforms.stripCrosswise = { value: this.userData.stripCrosswise ? 1.0 : 0.0 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${finishFrame}${stripVaryings}`)
      .replace('#include <project_vertex>', `
        bool stripIsWall = abs(normal.z) < 0.5;
        vec3 stripAcross = stripIsWall && abs(normal.x) > abs(normal.y)
          ? vec3(0.0, 1.0, 0.0)
          : vec3(1.0, 0.0, 0.0);
        vec3 stripUp = stripIsWall ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vStripFace = vec3(dot(position, stripAcross), dot(position, stripUp), normal.z);
        applyFinishFrame(vStripFace, stripAcross, stripUp);
        mat3 stripToView = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          stripToView *= mat3(instanceMatrix);
        #endif
        #ifdef USE_BATCHING
          stripToView *= mat3(batchingMatrix);
        #endif
        vStripX = stripToView * stripAcross;
        vStripY = stripToView * stripUp;
        #include <project_vertex>
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${stripVaryings}\n${stripRelief}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 stripEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        vec3 stripShade = vec3(1.0);
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          stripShade = vColor.rgb;
        #endif
        applyMetalStripRelief(stripEye, nonPerturbedNormal, stripShade, diffuseColor.rgb, normal, roughnessFactor, metalnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return this.userData.stripCrosswise ? 'station-metal-strips-cross' : 'station-metal-strips'
  }
}
