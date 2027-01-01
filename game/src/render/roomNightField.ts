import * as THREE from 'three'
import type { StationData } from '../sim/types.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
import { floorBand, floorHeightAt } from '../sim/floors.ts'
import { isWallLight, lightCeilingZ, lightOffset } from '../sim/lights.ts'
import { hangCeilingLocal } from '../sim/placement.ts'

/**
 * Floor-agnostic 2D tiled indoor night light field for WebGL2, mirroring Unity's
 * `_StationIndoorNightField` (`StationFixtureReflections.cs` / `StationFixtureReflection.hlsl`).
 *
 * Packs up to 16 distinct ceiling height planes into a 2x2 tiled RGBA `DataTexture`
 * (4 tiles x 4 channels) so every lit room in a multi-storey station — underground or
 * elevated, with zero indoor/outdoor detection — receives smooth, bounded diffuse
 * ceiling-fixture illumination at night without point-light specular blowouts or
 * pitch-black back-faces.
 */

const MAX_PLANES = 16
const FIELD_REACH = 12.0
const FIELD_REACH_SQ = FIELD_REACH * FIELD_REACH
const MAX_TILE_DIM = 384

/** Uniform room-night irradiance gain targeting daytime diffuse room brightness. */
export const ROOM_NIGHT_FIELD_GAIN = 0.78

function createEmptyFieldTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.flipY = false
  tex.generateMipmaps = false
  tex.colorSpace = THREE.NoColorSpace
  tex.needsUpdate = true
  return tex
}

const emptyFieldTexture = createEmptyFieldTexture()

const SHARED_FIELD_TEX: { value: THREE.DataTexture } = { value: emptyFieldTexture }
const SHARED_AREA = { value: new THREE.Vector4(0, 0, 1, 1) }
const SHARED_TILE_CLAMP = { value: new THREE.Vector2(0.0, 1.0) }
const SHARED_CEILINGS = {
  value: [
    new THREE.Vector4(-1e5, -1e5, -1e5, -1e5),
    new THREE.Vector4(-1e5, -1e5, -1e5, -1e5),
    new THREE.Vector4(-1e5, -1e5, -1e5, -1e5),
    new THREE.Vector4(-1e5, -1e5, -1e5, -1e5),
  ],
}
const SHARED_FLOORS = {
  value: [
    new THREE.Vector4(1e5, 1e5, 1e5, 1e5),
    new THREE.Vector4(1e5, 1e5, 1e5, 1e5),
    new THREE.Vector4(1e5, 1e5, 1e5, 1e5),
    new THREE.Vector4(1e5, 1e5, 1e5, 1e5),
  ],
}
// x = planeCount, y = nightFactor (0..1), z = gain, w = hasField (0 or 1)
const SHARED_PARAMS = { value: new THREE.Vector4(0, 0, ROOM_NIGHT_FIELD_GAIN, 0) }

let activeFieldTexture: THREE.DataTexture | null = null
let activeFieldW = 0
let activeFieldH = 0
let activeFieldBuf: Uint8Array | null = null

export interface RoomNightFieldState {
  readonly planeCount: number
  readonly fixtureCount: number
  readonly width: number
  readonly height: number
}

interface FixtureSample {
  readonly x: number
  readonly y: number
  readonly round: boolean
}

/** Rebuild the shared 2x2 tiled ceiling-light field texture from all station ceiling lights. */
export function buildRoomNightField(data: StationData | null): RoomNightFieldState {
  if (!data || !data.modules || data.modules.length === 0) {
    clearRoomNightField()
    return { planeCount: 0, fixtureCount: 0, width: 0, height: 0 }
  }

  const storeyStep = data.storeyHeight && data.storeyHeight > 0 ? data.storeyHeight : STOREY_HEIGHT
  const levelBase = data.levelBase ?? 0

  const byPlane = new Map<number, { maxUnderside: number; minFloor: number; fixtures: FixtureSample[] }>()
  let fixtureCount = 0

  for (const mod of data.modules) {
    if (mod.type !== 'light' || isWallLight(mod.cfg)) continue
    const dynamicFallback = data.floors && data.floors.length > 0 && !mod.ceilingAnchored
      ? floorHeightAt(mod.z, data.floors, levelBase, storeyStep) - 1
      : lightCeilingZ(mod) - mod.z - 1
    const ceilingLocal = hangCeilingLocal(mod, data.cells, data.modules, dynamicFallback)
    const underside = mod.z + 1 + ceilingLocal
    const band = floorBand(mod.z, data.floors, levelBase, storeyStep)
    const lightFloor = Math.min(band, underside - 1.5)
    const off = lightOffset(mod)
    let ox = off.x, oy = off.y
    if (mod.axis && (ox || oy)) {
      const a = mod.axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
      const rx = ox * c - oy * s, ry = ox * s + oy * c
      ox = rx; oy = ry
    }
    const cx = mod.x + 0.5 + (mod.railOffset?.[0] ?? 0) + ox
    const cy = mod.y + 0.5 + (mod.railOffset?.[1] ?? 0) + oy
    const round = mod.cfg?.variant === 'circular'

    const key = Math.round(underside)
    let group = byPlane.get(key)
    if (!group) {
      group = { maxUnderside: underside, minFloor: lightFloor, fixtures: [] }
      byPlane.set(key, group)
    } else {
      if (underside > group.maxUnderside) group.maxUnderside = underside
      if (lightFloor < group.minFloor) group.minFloor = lightFloor
    }
    group.fixtures.push({ x: cx, y: cy, round })
    fixtureCount++
  }

  if (byPlane.size === 0) {
    clearRoomNightField()
    return { planeCount: 0, fixtureCount: 0, width: 0, height: 0 }
  }

  const keys = Array.from(byPlane.keys())
  if (keys.length > MAX_PLANES) {
    keys.sort((a, b) => byPlane.get(b)!.fixtures.length - byPlane.get(a)!.fixtures.length)
    keys.length = MAX_PLANES
  }
  keys.sort((a, b) => a - b)

  for (let t = 0; t < 4; t++) {
    SHARED_CEILINGS.value[t]!.set(-1e5, -1e5, -1e5, -1e5)
    SHARED_FLOORS.value[t]!.set(1e5, 1e5, 1e5, 1e5)
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const planeCount = keys.length
  for (let p = 0; p < planeCount; p++) {
    const group = byPlane.get(keys[p]!)!
    const tile = p >> 2
    const ch = p & 3
    SHARED_CEILINGS.value[tile]!.setComponent(ch, group.maxUnderside)
    SHARED_FLOORS.value[tile]!.setComponent(ch, group.minFloor)
    for (const f of group.fixtures) {
      if (f.x - FIELD_REACH < minX) minX = f.x - FIELD_REACH
      if (f.y - FIELD_REACH < minY) minY = f.y - FIELD_REACH
      if (f.x + FIELD_REACH > maxX) maxX = f.x + FIELD_REACH
      if (f.y + FIELD_REACH > maxY) maxY = f.y + FIELD_REACH
    }
  }

  const spanX = maxX - minX
  const spanY = maxY - minY
  if (spanX <= 0.01 || spanY <= 0.01) {
    clearRoomNightField()
    return { planeCount: 0, fixtureCount: 0, width: 0, height: 0 }
  }

  const tileW = Math.max(1, Math.min(MAX_TILE_DIM, Math.ceil(spanX * 2)))
  const tileH = Math.max(1, Math.min(MAX_TILE_DIM, Math.ceil(spanY * 2)))
  const texW = tileW * 2
  const texH = tileH * 2
  const texelX = spanX / tileW
  const texelY = spanY / tileH
  const byteCount = texW * texH * 4

  if (!activeFieldBuf || activeFieldBuf.length !== byteCount) {
    activeFieldBuf = new Uint8Array(byteCount)
  } else {
    activeFieldBuf.fill(0)
  }
  const buf = activeFieldBuf

  for (let p = 0; p < planeCount; p++) {
    const tile = p >> 2
    const ch = p & 3
    const tileOffX = (tile & 1) * tileW
    const tileOffY = (tile >> 1) * tileH
    const fixtures = byPlane.get(keys[p]!)!.fixtures
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i]!
      const cx = f.x - minX
      const cy = f.y - minY
      const x0 = Math.max(0, Math.floor((cx - FIELD_REACH) / texelX))
      const y0 = Math.max(0, Math.floor((cy - FIELD_REACH) / texelY))
      const x1 = Math.min(tileW - 1, Math.ceil((cx + FIELD_REACH) / texelX))
      const y1 = Math.min(tileH - 1, Math.ceil((cy + FIELD_REACH) / texelY))
      const strength = f.round ? 195 : 240
      for (let y = y0; y <= y1; y++) {
        const dy = (y + 0.5) * texelY - cy
        const dySq = dy * dy
        const row = (tileOffY + y) * texW + tileOffX
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5) * texelX - cx
          const dSq = dx * dx + dySq
          if (dSq >= FIELD_REACH_SQ) continue
          const falloff = 1 - dSq / FIELD_REACH_SQ
          const add = Math.round(strength * falloff * falloff * (0.35 + 0.65 * falloff))
          const idx = (row + x) * 4 + ch
          const next = buf[idx]! + add
          buf[idx] = next > 255 ? 255 : next
        }
      }
    }
  }

  if (!activeFieldTexture || activeFieldW !== texW || activeFieldH !== texH) {
    activeFieldTexture?.dispose()
    activeFieldTexture = new THREE.DataTexture(buf, texW, texH, THREE.RGBAFormat)
    activeFieldTexture.magFilter = THREE.LinearFilter
    activeFieldTexture.minFilter = THREE.LinearFilter
    activeFieldTexture.wrapS = THREE.ClampToEdgeWrapping
    activeFieldTexture.wrapT = THREE.ClampToEdgeWrapping
    activeFieldTexture.flipY = false
    activeFieldTexture.generateMipmaps = false
    activeFieldTexture.colorSpace = THREE.NoColorSpace
    activeFieldW = texW
    activeFieldH = texH
  }
  activeFieldTexture.needsUpdate = true
  SHARED_FIELD_TEX.value = activeFieldTexture
  SHARED_AREA.value.set(minX, minY, 1 / spanX, 1 / spanY)
  SHARED_TILE_CLAMP.value.set(0.5 / tileW, 0.5 / tileH)
  SHARED_PARAMS.value.x = planeCount
  SHARED_PARAMS.value.z = ROOM_NIGHT_FIELD_GAIN
  SHARED_PARAMS.value.w = 1
  return { planeCount, fixtureCount, width: texW, height: texH }
}

/** Update the night factor (0 = daylight, 1 = midnight) for the shared indoor night light field. */
export function setRoomNightFieldFactor(nightFactor: number): void {
  SHARED_PARAMS.value.y = Math.max(0, Math.min(1, Number.isFinite(nightFactor) ? nightFactor : 0))
}

/** Disable and clear the shared indoor night light field (daylight or disposed scene). */
export function clearRoomNightField(): void {
  SHARED_PARAMS.value.set(0, 0, ROOM_NIGHT_FIELD_GAIN, 0)
  SHARED_FIELD_TEX.value = emptyFieldTexture
  if (activeFieldTexture) {
    activeFieldTexture.dispose()
    activeFieldTexture = null
    activeFieldW = 0
    activeFieldH = 0
    activeFieldBuf = null
  }
}

/** Inspect current shared field uniform parameters (for unit tests). */
export function getRoomNightFieldParams(): {
  planeCount: number
  nightFactor: number
  gain: number
  active: boolean
} {
  return {
    planeCount: SHARED_PARAMS.value.x,
    nightFactor: SHARED_PARAMS.value.y,
    gain: SHARED_PARAMS.value.z,
    active: SHARED_PARAMS.value.w > 0.5,
  }
}

const VERTEX_DECLS = /* glsl */ `
varying vec3 vRoomNightPos;
`

const VERTEX_BODY = /* glsl */ `
{
  vec4 _rnWP = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    _rnWP = batchingMatrix * _rnWP;
  #endif
  #ifdef USE_INSTANCING
    _rnWP = instanceMatrix * _rnWP;
  #endif
  _rnWP = modelMatrix * _rnWP;
  vRoomNightPos = _rnWP.xyz;
}
`

const FRAGMENT_HELPERS = /* glsl */ `
uniform sampler2D uRoomNightField;
uniform vec4 uRoomNightArea;
uniform vec2 uRoomNightTileClamp;
uniform vec4 uRoomNightCeilings[4];
uniform vec4 uRoomNightFloors[4];
uniform vec4 uRoomNightParams;
varying vec3 vRoomNightPos;

float sampleRoomNightTile(int tile, vec2 nuv, vec2 tileOff, float z, float upperBias, int pCount) {
  int baseIdx = tile * 4;
  if (baseIdx >= pCount) return 0.0;
  vec4 cVec = uRoomNightCeilings[tile];
  vec4 fVec = uRoomNightFloors[tile];
  bvec4 inBand = bvec4(
    baseIdx + 0 < pCount && z >= fVec.x - 0.02 && z < cVec.x + upperBias,
    baseIdx + 1 < pCount && z >= fVec.y - 0.02 && z < cVec.y + upperBias,
    baseIdx + 2 < pCount && z >= fVec.z - 0.02 && z < cVec.z + upperBias,
    baseIdx + 3 < pCount && z >= fVec.w - 0.02 && z < cVec.w + upperBias
  );
  if (!any(inBand)) return 0.0;
  vec2 clamped = clamp(nuv, uRoomNightTileClamp, vec2(1.0) - uRoomNightTileClamp);
  vec4 nfield = texture2D(uRoomNightField, (clamped + tileOff) * 0.5);
  float r = 0.0;
  if (inBand.x) r = max(r, nfield.r);
  if (inBand.y) r = max(r, nfield.g);
  if (inBand.z) r = max(r, nfield.b);
  if (inBand.w) r = max(r, nfield.a);
  return r;
}

vec3 sampleRoomNightIrradiance(vec3 posWS, vec3 normalWS) {
  if (uRoomNightParams.w < 0.5 || uRoomNightParams.y <= 0.001) return vec3(0.0);
  vec2 nuv = (posWS.xy + normalWS.xy * 0.14 - uRoomNightArea.xy) * uRoomNightArea.zw;
  if (any(lessThan(nuv, vec2(0.0))) || any(greaterThan(nuv, vec2(1.0)))) return vec3(0.0);
  float upperBias = normalWS.z > 0.5 ? -0.02 : 0.02;
  int pCount = min(int(uRoomNightParams.x + 0.5), 16);
  float raw = 0.0;
  raw = max(raw, sampleRoomNightTile(0, nuv, vec2(0.0, 0.0), posWS.z, upperBias, pCount));
  raw = max(raw, sampleRoomNightTile(1, nuv, vec2(1.0, 0.0), posWS.z, upperBias, pCount));
  raw = max(raw, sampleRoomNightTile(2, nuv, vec2(0.0, 1.0), posWS.z, upperBias, pCount));
  raw = max(raw, sampleRoomNightTile(3, nuv, vec2(1.0, 1.0), posWS.z, upperBias, pCount));
  if (raw <= 0.001) return vec3(0.0);
  float room = clamp(raw * 1.45, 0.0, 1.0);
  room = room / (0.28 + 0.72 * room);
  // Match daytime ambient + hemisphere + sun diffuse distribution across Z-up normals
  // (ceiling underside ~0.34, vertical walls ~0.67, upward floors ~1.0).
  float facing = mix(0.34, 1.0, clamp(normalWS.z * 0.5 + 0.5, 0.0, 1.0));
  float gain = uRoomNightParams.z;
  float strength = room * facing * gain * uRoomNightParams.y;
  // Uniform soft ceiling so stacked fixtures never blow out past daytime brightness.
  float cap = gain;
  float over = max(strength - cap, 0.0);
  float limited = min(strength, cap) + over / (1.0 + over * 1.6);
  return vec3(0.98, 0.96, 0.91) * limited;
}
`

const FRAGMENT_EVAL = /* glsl */ `
if ( uRoomNightParams.w > 0.5 && uRoomNightParams.y > 0.001 ) {
  vec3 _rnWorldN = inverseTransformDirection( geometryNormal, viewMatrix );
  irradiance += sampleRoomNightIrradiance( vRoomNightPos, _rnWorldN ) * PI;
}
`

/**
 * Inject the floor-agnostic indoor night light field into any `MeshStandardMaterial`
 * or `MeshPhysicalMaterial` shader. Safe to call on custom `onBeforeCompile` subclasses
 * (idempotent if already injected).
 */
export function injectRoomNightField(
  shader: THREE.WebGLProgramParametersWithUniforms,
  options?: { readonly skipStandardEval?: boolean },
): void {
  shader.uniforms.uRoomNightField = SHARED_FIELD_TEX
  shader.uniforms.uRoomNightArea = SHARED_AREA
  shader.uniforms.uRoomNightTileClamp = SHARED_TILE_CLAMP
  shader.uniforms.uRoomNightCeilings = SHARED_CEILINGS
  shader.uniforms.uRoomNightFloors = SHARED_FLOORS
  shader.uniforms.uRoomNightParams = SHARED_PARAMS

  if (!shader.vertexShader.includes('vRoomNightPos')) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECLS}`)
      .replace('#include <project_vertex>', `${VERTEX_BODY}\n#include <project_vertex>`)
  }

  if (!shader.fragmentShader.includes('vec3 sampleRoomNightIrradiance(')) {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HELPERS}`)
  }

  if (!options?.skipStandardEval && !shader.fragmentShader.includes('_rnWorldN')) {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_end>', `${FRAGMENT_EVAL}\n#include <lights_fragment_end>`)
  }
}

let prototypeHookInstalled = false

/**
 * Install the shared indoor night light field hook onto `THREE.Material.prototype.onBeforeCompile`
 * so every plain `MeshStandardMaterial` and `MeshPhysicalMaterial` (including clones and
 * canonical batched materials) automatically evaluates the field without breaking
 * `material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile` identity checks.
 */
export function installRoomNightFieldHook(): void {
  if (prototypeHookInstalled) return
  prototypeHookInstalled = true
  const baseCompile = THREE.Material.prototype.onBeforeCompile
  THREE.Material.prototype.onBeforeCompile = function roomNightFieldCompile(
    this: THREE.Material,
    shader: THREE.WebGLProgramParametersWithUniforms,
    renderer: THREE.WebGLRenderer,
  ): void {
    if (baseCompile) baseCompile.call(this, shader, renderer)
    if (this instanceof THREE.MeshStandardMaterial) {
      injectRoomNightField(shader)
    }
  }
}

installRoomNightFieldHook()
