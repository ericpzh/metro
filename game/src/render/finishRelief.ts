import { Color, MeshStandardMaterial } from 'three'
import { injectRoomNightField } from './roomNightField.ts'

// Station finish relief shaders mirrored from Unity `StationFinishRelief.hlsl`
// so baffle ceilings (`ceil.baffle`, `ceil.baffle-cross`) and recessed panel
// joints (`ceil.metal`, `wall.enamel`, `floor.tile`) render with identical 3D
// parallax depth, lighting, and anti-aliased band integration in Web and Unity.

const bandHelpers = /* glsl */ `
float finishBandIntegral(float phase, float width) {
  return floor(phase) * width + min(fract(phase), width);
}

float finishBand(float phase, float width, float footprint) {
  float radius = max(0.001, footprint * 0.5);
  return clamp((finishBandIntegral(phase + radius, width) -
    finishBandIntegral(phase - radius, width)) / (radius * 2.0), 0.0, 1.0);
}
`

const baffleVaryings = /* glsl */ `
varying vec3 vBaffleFace;
varying vec3 vBaffleX;
varying vec3 vBaffleY;
`

const baffleRelief = /* glsl */ `
${bandHelpers}
uniform vec3 baffleTint;
uniform float baffleCrosswise;

void applyBaffleRelief(vec3 eye, vec3 geometricNormal, vec3 vertexShade, inout vec3 albedo,
  inout vec3 surfaceNormal, inout float roughness) {
  float facing = dot(eye, geometricNormal);
  if (!gl_FrontFacing || vBaffleFace.z > -0.9 || facing <= 0.0) return;

  vec3 axisX = normalize(vBaffleX);
  vec3 axisY = normalize(vBaffleY);
  vec2 rayXY = -vec2(dot(eye, axisX), dot(eye, axisY)) /
    vec2(max(0.0001, length(vBaffleX)), max(0.0001, length(vBaffleY)));
  bool crosswise = baffleCrosswise > 0.5;
  vec2 planePosition = crosswise ? vBaffleFace.yx : vBaffleFace.xy;
  vec2 ray = crosswise ? rayXY.yx : rayXY;

  const float pitch = 0.28;
  const float slatRatio = 0.28;
  const float depth = 0.060;
  float throughRecess = depth / max(0.025, facing);
  float cycle = planePosition.x / pitch;
  float start = (1.0 - slatRatio) * 0.5;
  float phase = fract(cycle) - start;
  float footprint = fwidth(cycle);
  float front = finishBand(phase, slatRatio, footprint);

  float sweep = clamp(ray.x * throughRecess / pitch, -1.0, 1.0);
  float fin = finishBand(phase + max(0.0, sweep), min(1.0, slatRatio + abs(sweep)), footprint);
  float side = max(0.0, fin - front);
  float u = fract(phase);
  float gapU = u < slatRatio * 0.5 ? (1.0 - slatRatio) : max(0.0, u - slatRatio);
  float distFromEdge = sweep > 0.0 ? (1.0 - slatRatio) - gapU : gapU;
  float visibleSideSpan = min(1.0 - slatRatio, max(0.001, abs(sweep)));
  float slotDepth = mix(clamp(distFromEdge / visibleSideSpan, 0.0, 1.0), 0.5, smoothstep(0.25, 0.75, footprint));
  float sideShade = mix(0.68, 0.22, slotDepth);
  float hangerCycle = (planePosition.y + ray.y * throughRecess) / 1.25;
  float hanger = finishBand(fract(hangerCycle), 0.045, fwidth(hangerCycle));
  vec3 recess = mix(vec3(0.035, 0.040, 0.050), vec3(0.10, 0.11, 0.12), hanger);
  vec3 slat = baffleTint * vec3(0.86, 0.87, 0.85);

  albedo = vertexShade * (recess * (1.0 - fin) + slat * (front + side * sideShade));
  roughness = mix(0.75, 0.51, fin);
  vec3 sideNormal = (crosswise ? axisY : axisX) * -sign(sweep);
  surfaceNormal = normalize(surfaceNormal * (1.0 - side) + sideNormal * side);
}
`

/** 3D parallax linear baffle ceiling with dark plenum and overhead hanger rails. */
export class BaffleCeilingMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.uniforms.baffleTint = { value: new Color(this.userData.baffleTint ?? 0xe8ebef) }
    shader.uniforms.baffleCrosswise = { value: this.userData.baffleCrosswise ? 1.0 : 0.0 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${baffleVaryings}`)
      .replace('#include <project_vertex>', `
        vBaffleFace = vec3(position.xy, normal.z);
        mat3 baffleToView = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          baffleToView *= mat3(instanceMatrix);
        #endif
        #ifdef USE_BATCHING
          baffleToView *= mat3(batchingMatrix);
        #endif
        vBaffleX = baffleToView[0];
        vBaffleY = baffleToView[1];
        #include <project_vertex>
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${baffleVaryings}\n${baffleRelief}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 baffleEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        vec3 baffleShade = vec3(1.0);
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          baffleShade = vColor.rgb;
        #endif
        applyBaffleRelief(baffleEye, nonPerturbedNormal, baffleShade, diffuseColor.rgb, normal, roughnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return this.userData.baffleCrosswise ? 'station-baffle-ceiling-cross' : 'station-baffle-ceiling'
  }
}

const panelVaryings = /* glsl */ `
varying vec3 vPanelFace;
varying vec3 vPanelAcrossView;
varying vec3 vPanelUpView;
`

const panelRelief = /* glsl */ `
${bandHelpers}
uniform vec2 panelSize;
uniform float panelJointWidth;
uniform float panelDepth;
uniform float panelFaceMode;
uniform float panelStripDirection;

void applyStripRelief(vec2 plane, vec2 ray, vec3 across, vec3 up,
  inout vec3 albedo, inout vec3 normal, inout float roughness) {
  // Match the insets and scaled strip pitch of the 512 px albedo cassette.
  float stripScale = 444.0 / 490.0;
  vec3 pitch = vec3(2.0, 2.0, 0.375 * stripScale);
  vec3 cycles = vec3(plane, plane.y - 1.0 + 0.9375 * stripScale) / pitch;
  vec3 width = vec3(88.0 / 256.0, 68.0 / 256.0, 0.020 * stripScale) / pitch;
  vec3 footprint = fwidth(cycles);
  vec3 phase = fract(cycles + width * 0.5);
  vec3 travel = clamp(vec3(ray, ray.y) * vec3(0.065, 0.065, 0.018) / pitch, -width, width);
  vec3 sideWidth = abs(travel);
  vec3 sidePhase = phase - (width - sideWidth) * step(vec3(0.0), travel);
  // Only the four seams between strips belong to the cassette interior.
  vec2 cassette = mod(plane, 2.0);
  vec2 insideFrame = step(vec2(44.0, 34.0) / 256.0, cassette)
    * step(cassette, vec2(468.0, 478.0) / 256.0);
  float interiorRow = step(0.32, cassette.y) * step(cassette.y, 1.68);
  vec3 side = vec3(finishBand(sidePhase.x, sideWidth.x, footprint.x) * insideFrame.y,
    finishBand(sidePhase.y, sideWidth.y, footprint.y) * insideFrame.x,
    finishBand(sidePhase.z, sideWidth.z, footprint.z) * interiorRow * insideFrame.x);
  float visibleSide = max(side.x, max(side.y, side.z));
  vec3 slope = -sign(travel) * side;
  normal = normalize(normal * (1.0 - 0.7 * visibleSide) + slope.x * across + (slope.y + slope.z) * up);
  albedo *= 1.0 + 2.5 * visibleSide;
  roughness = mix(roughness, 0.52, visibleSide);
}

void applyPanelRelief(vec3 eye, vec3 geometricNormal, inout vec3 albedo,
  inout vec3 surfaceNormal, inout float roughness) {
  float facing = dot(eye, geometricNormal);
  bool match = panelFaceMode < 0.5
    ? vPanelFace.z < -0.9
    : panelFaceMode < 1.5
      ? abs(vPanelFace.z) < 0.1
      : vPanelFace.z > 0.9;
  if (!gl_FrontFacing || !match || facing <= 0.0) return;

  vec3 across = normalize(vPanelAcrossView);
  vec3 up = normalize(vPanelUpView);
  vec2 cycles = vPanelFace.xy / panelSize;
  vec2 jointWidth = vec2(panelJointWidth) / panelSize;
  vec2 footprint = fwidth(cycles);
  vec2 phase = fract(cycles + jointWidth * 0.5);
  vec2 gap = vec2(
    finishBand(phase.x, jointWidth.x, footprint.x),
    finishBand(phase.y, jointWidth.y, footprint.y)
  );
  vec2 axisScale = vec2(max(0.0001, length(vPanelAcrossView)), max(0.0001, length(vPanelUpView)));
  vec2 ray = -vec2(dot(eye, across), dot(eye, up)) / (axisScale * max(0.035, facing));
  if (panelStripDirection != 0.0) {
    if (panelStripDirection > 0.0) {
      applyStripRelief(vPanelFace.yx, ray.yx, up, across, albedo, surfaceNormal, roughness);
    } else {
      applyStripRelief(vPanelFace.xy, ray, across, up, albedo, surfaceNormal, roughness);
    }
    return;
  }
  vec2 travel = clamp(ray * panelDepth / panelSize, -jointWidth, jointWidth);
  vec2 sideWidth = abs(travel);
  vec2 sidePhase = phase - (jointWidth - sideWidth) * step(vec2(0.0), travel);
  vec2 side = vec2(
    finishBand(sidePhase.x, sideWidth.x, footprint.x),
    finishBand(sidePhase.y, sideWidth.y, footprint.y)
  );
  float joint = max(gap.x, gap.y);
  float visibleSide = min(joint, max(side.x, side.y));
  vec2 slope = -sign(travel) * side;
  vec3 sideNormal = slope.x * across + slope.y * up;
  surfaceNormal = normalize(surfaceNormal * (1.0 - visibleSide * 0.55) + sideNormal);
  albedo *= 1.0 - joint * 0.65 + visibleSide * 0.25;
  roughness = mix(roughness, 0.83, joint);
}
`

export interface PanelReliefConfig {
  mode: 'ceiling' | 'wall' | 'floor'
  size: [number, number]
  jointWidth: number
  depth: number
  strips?: 'longitudinal' | 'crosswise'
}

/** 3D parallax recessed panel joints for metal ceilings, enamel walls, and floor tiles. */
export class PanelReliefMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    const cfg = (this.userData.panelRelief ?? {
      mode: 'wall',
      size: [1, 1],
      jointWidth: 0.012,
      depth: 0.008,
    }) as PanelReliefConfig
    const modeCode = cfg.mode === 'ceiling' ? 0.0 : cfg.mode === 'wall' ? 1.0 : 2.0
    shader.uniforms.panelSize = { value: cfg.size }
    shader.uniforms.panelJointWidth = { value: cfg.jointWidth }
    shader.uniforms.panelDepth = { value: cfg.depth }
    shader.uniforms.panelFaceMode = { value: modeCode }
    shader.uniforms.panelStripDirection = { value: cfg.strips === 'crosswise' ? 1 : cfg.strips ? -1 : 0 }
    const isWall = cfg.mode === 'wall'
    const projectFace = isWall
      ? `
        vec3 panelAcross = abs(normal.x) > abs(normal.y) ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 panelUp = vec3(0.0, 0.0, 1.0);
      `
      : `
        vec3 panelAcross = vec3(1.0, 0.0, 0.0);
        vec3 panelUp = vec3(0.0, 1.0, 0.0);
      `
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${panelVaryings}`)
      .replace('#include <project_vertex>', `
        ${projectFace}
        vPanelFace = vec3(dot(position, panelAcross), dot(position, panelUp), normal.z);
        mat3 panelToView = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          panelToView *= mat3(instanceMatrix);
        #endif
        #ifdef USE_BATCHING
          panelToView *= mat3(batchingMatrix);
        #endif
        vPanelAcrossView = panelToView * panelAcross;
        vPanelUpView = panelToView * panelUp;
        #include <project_vertex>
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${panelVaryings}\n${panelRelief}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 panelEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        applyPanelRelief(panelEye, nonPerturbedNormal, diffuseColor.rgb, normal, roughnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    const cfg = this.userData.panelRelief as PanelReliefConfig | undefined
    return `station-panel-relief-${cfg?.mode ?? 'wall'}`
  }
}

const ceramicVaryings = /* glsl */ `
varying vec3 vCeramicFace;
varying vec3 vCeramicAcrossView;
varying vec3 vCeramicUpView;
`

const ceramicRelief = /* glsl */ `
${bandHelpers}

void applyCeramicTileRelief(vec3 eye, vec3 geometricNormal, inout vec3 albedo,
  inout vec3 surfaceNormal, inout float roughness) {
  float facing = dot(eye, geometricNormal);
  if (!gl_FrontFacing || facing <= 0.0) return;

  // 16 x 4 vertical glazed ceramic strip tiles per 1 m² (0.0625 m × 0.25 m).
  const vec2 tileSize = vec2(0.0625, 0.25);
  const vec2 jointMetres = vec2(0.004, 0.005);
  const float depth = 0.005;

  vec3 across = normalize(vCeramicAcrossView);
  vec3 up = normalize(vCeramicUpView);
  vec2 cycles = vCeramicFace.xy / tileSize;
  vec2 jointWidth = jointMetres / tileSize;
  vec2 footprint = fwidth(cycles);
  vec2 phase = fract(cycles + jointWidth * 0.5);
  vec2 gap = vec2(
    finishBand(phase.x, jointWidth.x, footprint.x),
    finishBand(phase.y, jointWidth.y, footprint.y)
  );
  vec2 axisScale = vec2(max(0.0001, length(vCeramicAcrossView)), max(0.0001, length(vCeramicUpView)));
  vec2 ray = -vec2(dot(eye, across), dot(eye, up)) / (axisScale * max(0.035, facing));
  vec2 travel = clamp(ray * depth / tileSize, -jointWidth, jointWidth);
  vec2 sideWidth = abs(travel);
  vec2 sidePhase = phase - (jointWidth - sideWidth) * step(vec2(0.0), travel);
  vec2 side = vec2(
    finishBand(sidePhase.x, sideWidth.x, footprint.x),
    finishBand(sidePhase.y, sideWidth.y, footprint.y)
  );
  float joint = max(gap.x, gap.y);
  float visibleSide = min(joint, max(side.x, side.y));

  // Subtle kiln-glazed pillow curvature across each tile so specular highlights roll across strips.
  vec2 tileUv = clamp((phase - jointWidth) / max(vec2(0.01), vec2(1.0) - jointWidth), 0.0, 1.0);
  float pillowFade = 1.0 - smoothstep(0.18, 0.55, max(footprint.x, footprint.y));
  vec2 pillow = (tileUv - 0.5) * 2.0 * (1.0 - joint) * pillowFade;

  // Deterministic subtle per-tile tonal variation across distance fade.
  vec2 tileId = floor(cycles + jointWidth * 0.5);
  float h = fract(sin(dot(tileId, vec2(127.1, 311.7))) * 43758.5453123);
  float varFade = 1.0 - smoothstep(0.25, 0.85, max(footprint.x, footprint.y));
  albedo *= 1.0 + (h - 0.5) * 0.05 * varFade * (1.0 - joint);

  vec2 slope = -sign(travel) * side * 0.72 + pillow * vec2(0.12, 0.045);
  vec3 sideNormal = slope.x * across + slope.y * up;
  surfaceNormal = normalize(surfaceNormal * (1.0 - visibleSide * 0.55) + sideNormal);
  albedo *= 1.0 - joint * 0.42 + visibleSide * 0.18;
  roughness = mix(0.18, 0.86, joint);
}
`

/** 3D parallax recessed vertical glazed ceramic strip tiles (16×4 per 1 m²). */
export class CeramicTileMaterial extends MeshStandardMaterial {
  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]): void {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ceramicVaryings}`)
      .replace('#include <project_vertex>', `
        bool ceramicIsWall = abs(normal.z) < 0.5;
        vec3 ceramicAcross = ceramicIsWall && abs(normal.x) > abs(normal.y)
          ? vec3(0.0, 1.0, 0.0)
          : vec3(1.0, 0.0, 0.0);
        vec3 ceramicUp = ceramicIsWall ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vCeramicFace = vec3(dot(position, ceramicAcross), dot(position, ceramicUp), normal.z);
        mat3 ceramicToView = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          ceramicToView *= mat3(instanceMatrix);
        #endif
        #ifdef USE_BATCHING
          ceramicToView *= mat3(batchingMatrix);
        #endif
        vCeramicAcrossView = ceramicToView * ceramicAcross;
        vCeramicUpView = ceramicToView * ceramicUp;
        #include <project_vertex>
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ceramicVaryings}\n${ceramicRelief}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 ceramicEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        applyCeramicTileRelief(ceramicEye, nonPerturbedNormal, diffuseColor.rgb, normal, roughnessFactor);
      `)
    injectRoomNightField(shader)
  }

  override customProgramCacheKey(): string {
    return 'station-ceramic-tiles'
  }
}
