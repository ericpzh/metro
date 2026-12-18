import * as THREE from 'three'
import { injectRoomNightField } from './roomNightField.ts'

/**
 * Physically-based #4 hairline-brushed 304 stainless steel surface module for Three.js.
 *
 * Ports the Unity `StationStainless.hlsl` + `export-stainless-textures.mjs` pipeline to
 * WebGL2 (`THREE.MeshStandardMaterial` via `onBeforeCompile`) in Z-up station coordinates:
 *   1. Deterministic 512x512 sRGB #4 hairline-brushed albedo + linear micro-surface
 *      (RG groove slopes, B perceptual roughness, A micro-cavity AO) generated synchronously
 *      as shared module-cached `DataTexture`s (zero external files, zero DOM dependency).
 *   2. Object-space upright metric projection supporting regular `Mesh`, `InstancedMesh`,
 *      and `BatchedMesh`, plus hybrid mode (authored UV albedo + metric micro-surface) for
 *      modular welded sheet cladding (`LiftDetail`, `BoothCounterPanels`).
 *   3. Heitz/Burley anisotropic GGX direct BRDF over scene directional + point lights,
 *      Lagarde bent-normal 3-tap cross-grain IBL (Z-up outdoor daylight dome above grade +
 *      underground concourse luminaire dome below grade), conductor Fresnel, and soft
 *      photographic highlight shoulder.
 *   4. Translucent ghost/clear bypass (`diffuseColor.a < 0.99`) and dynamic color tint
 *      propagation (`ExplodedLayout.select()`), while keeping original `material.color`
 *      intact for GLTF/Unity exporter material-name parity.
 */

export const STAINLESS_PROGRAM_CACHE_KEY = 'station-stainless-304-v1'
export const STAINLESS_MAP_SIZE = 512

/** Shader projection mode matching `StationCommonMaterials.cs`. */
export const STAINLESS_MODE_METRIC = 0
export const STAINLESS_MODE_MESH_UV = 1
export const STAINLESS_MODE_HYBRID_PANEL = 2
export type StainlessMode = 0 | 1 | 2

/**
 * Plain JSON-serializable surface configuration stored on `material.userData.stainlessSurface`
 * so `THREE.Material.prototype.clone()` (`ghostMaterial`, `clearOf`, `ExplodedLayout`)
 * automatically preserves every parameter without closures or non-cloneable references.
 */
export interface StainlessSurfaceConfig {
  readonly strength: number
  readonly anisotropy: number
  readonly tileDensity: number
  readonly mode: StainlessMode
  /** Linear RGB preset reflectance tint. */
  readonly tint: readonly [number, number, number]
  /** Linear RGB of `material.color` when patched (used to detect runtime tint shifts). */
  readonly origColor: readonly [number, number, number]
  /** Canonical key distinguishing stainless shader parameters for `canonicalUntexturedMaterialKey`. */
  readonly key: string
}

export interface StainlessTextureSet {
  readonly albedo: THREE.DataTexture
  readonly surface: THREE.DataTexture
}

function mulberry32(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function tileNoise2D(periodX: number, periodY: number, seed: number): (u: number, v: number) => number {
  const rng = mulberry32(seed)
  const grid = new Float32Array(periodX * periodY)
  for (let i = 0; i < grid.length; i++) grid[i] = rng()
  return (u: number, v: number) => {
    const fx = (((u % 1) + 1) % 1) * periodX
    const fy = (((v % 1) + 1) % 1) * periodY
    const x0 = Math.floor(fx) % periodX
    const y0 = Math.floor(fy) % periodY
    const x1 = (x0 + 1) % periodX
    const y1 = (y0 + 1) % periodY
    const tx = fx - Math.floor(fx)
    const ty = fy - Math.floor(fy)
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const n00 = grid[y0 * periodX + x0]!
    const n10 = grid[y0 * periodX + x1]!
    const n01 = grid[y1 * periodX + x0]!
    const n11 = grid[y1 * periodX + x1]!
    const nx0 = n00 + (n10 - n00) * sx
    const nx1 = n01 + (n11 - n01) * sx
    return nx0 + (nx1 - nx0) * sy
  }
}

/** Generate raw RGBA pixel buffers for the seamless 512x512 #4 brushed 304 stainless maps. */
export function buildStainlessMapPixels(size = STAINLESS_MAP_SIZE): {
  albedo: Uint8Array
  surface: Uint8Array
} {
  const rng = mulberry32(0x30457a19)
  const total = size * size
  const mask = size - 1
  const height = new Float32Array(total)
  const roughDelta = new Float32Array(total)
  const toneDelta = new Float32Array(total)

  // Gentle organic mill-finish satin patina clouds (zero visible grid, authentic sheet metal).
  const patina1 = tileNoise2D(3, 3, 0x1104a3)
  const patina2 = tileNoise2D(7, 9, 0x2299b7)
  const bandNoise = tileNoise2D(2, 48, 0x3371c5)

  const rowBias = new Float32Array(size)
  for (let y = 0; y < size; y++) {
    const v = y / size
    const b = bandNoise(0.25, v) - 0.5
    const fine = (rng() - 0.5) * 0.14
    rowBias[y] = b * 0.16 + fine
  }

  for (let y = 0; y < size; y++) {
    const v = y / size
    const rb = rowBias[y]!
    const rowOff = y * size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const p1 = patina1(u, v) - 0.5
      const p2 = patina2(u, v) - 0.5
      const cloud = p1 * 0.65 + p2 * 0.35
      height[rowOff + x] = rb * 0.05 + cloud * 0.04
      roughDelta[rowOff + x] = cloud * 0.045 + rb * 0.018
      toneDelta[rowOff + x] = cloud * 0.014 + rb * 0.010
    }
  }

  function stampHairline(
    x0: number,
    yCenter: number,
    len: number,
    radiusY: number,
    ampHeight: number,
    ampRough: number,
    ampTone: number,
  ): void {
    const yMin = Math.floor(yCenter - radiusY)
    const yMax = Math.ceil(yCenter + radiusY)
    const invLen = 1 / Math.max(1, len)
    const invRad = 1 / Math.max(0.3, radiusY)
    for (let iy = yMin; iy <= yMax; iy++) {
      const dy = (iy - yCenter) * invRad
      if (Math.abs(dy) >= 1) continue
      const wy = 0.5 * (1 + Math.cos(dy * Math.PI))
      const wySq = wy * wy
      const y = ((iy % size) + size) % size
      const rowOff = y * size
      for (let ix = 0; ix < len; ix++) {
        const t = (ix + 0.5) * invLen
        const wx = Math.sin(t * Math.PI)
        const w = wx * wySq
        const x = (x0 + ix) & mask
        const idx = rowOff + x
        height[idx] = height[idx]! + ampHeight * w
        roughDelta[idx] = roughDelta[idx]! + ampRough * w
        toneDelta[idx] = toneDelta[idx]! + ampTone * w
      }
    }
  }

  const scale = size / 1024
  const areaScale = scale * scale

  // 1. Soft overlapping satin finishing passes (subtle broad directional lustre).
  const pass1 = Math.max(1, Math.round(2400 * areaScale * 1.4))
  for (let i = 0; i < pass1; i++) {
    const x0 = Math.floor(rng() * size)
    const y = rng() * size
    const len = Math.max(8, Math.round((180 + rng() * 560) * scale))
    const radiusY = Math.max(0.55, (0.75 + rng() * 0.75) * Math.sqrt(scale))
    const burnished = rng() < 0.5
    const amp = (0.06 + rng() * 0.09) * (burnished ? 1 : -1)
    stampHairline(x0, y, len, radiusY, amp, -amp * 0.14, amp * 0.024)
  }

  // 2. Dense 240-grit architectural #4 hairline micro-scratches.
  const pass2 = Math.max(1, Math.round(55000 * areaScale * 1.45))
  for (let i = 0; i < pass2; i++) {
    const x0 = Math.floor(rng() * size)
    const y = rng() * size
    const len = Math.max(6, Math.round((18 + rng() * 170) * scale))
    const radiusY = 0.46 + rng() * 0.28
    const burnished = rng() < 0.5
    const amp = (0.07 + rng() * 0.14) * (burnished ? 1 : -1)
    stampHairline(x0, y, len, radiusY, amp, -amp * 0.14, amp * 0.018)
  }

  // 3. Delicate micro-burnish glint filaments for close-up anisotropic sparkle.
  const pass3 = Math.max(1, Math.round(3600 * areaScale * 1.5))
  for (let i = 0; i < pass3; i++) {
    const x0 = Math.floor(rng() * size)
    const y = rng() * size
    const len = Math.max(8, Math.round((30 + rng() * 150) * scale))
    const amp = 0.14 + rng() * 0.16
    stampHairline(x0, y, len, 0.52, amp, -0.048, 0.015)
  }

  const albedo = new Uint8Array(total * 4)
  const surface = new Uint8Array(total * 4)
  const hAt = (x: number, y: number): number => height[((y & mask) * size) + (x & mask)]!

  for (let y = 0; y < size; y++) {
    const rowOff = y * size
    for (let x = 0; x < size; x++) {
      const idx = rowOff + x
      const p = idx * 4

      // Clean bright neutral-cool 304 stainless steel base (~#d6dade, F0 ~ 0.67-0.71 linear).
      const td = clamp(toneDelta[idx]!, -0.055, 0.055)
      const base = 216 + td * 96
      albedo[p] = Math.round(clamp(base - 1.5, 200, 236))
      albedo[p + 1] = Math.round(clamp(base + 0.5, 202, 238))
      albedo[p + 2] = Math.round(clamp(base + 2.5, 204, 241))
      albedo[p + 3] = 255

      // Signed micro-groove normal slopes (RG), perceptual roughness (B), micro-cavity AO (A).
      const dHdx = (hAt(x - 1, y) - hAt(x + 1, y)) * 0.5
      const dHdy = (hAt(x, y + 1) - hAt(x, y - 1)) * 0.5
      const slopeU = clamp(dHdx * 0.45, -1, 1)
      const slopeV = clamp(dHdy * 0.85, -1, 1)
      const rough = clamp(0.23 + roughDelta[idx]!, 0.14, 0.36)
      const cavity = clamp(0.96 + height[idx]! * 0.07, 0.88, 1.0)

      surface[p] = Math.round(128 + slopeU * 127)
      surface[p + 1] = Math.round(128 + slopeV * 127)
      surface[p + 2] = Math.round(rough * 255)
      surface[p + 3] = Math.round(cavity * 255)
    }
  }

  return { albedo, surface }
}

let cachedTextures: StainlessTextureSet | null = null

/** Lazily-created shared singleton #4 brushed 304 stainless textures (never disposed per scene). */
export function stainlessTextures(): StainlessTextureSet {
  if (cachedTextures) return cachedTextures
  const { albedo: albedoPixels, surface: surfacePixels } = buildStainlessMapPixels(STAINLESS_MAP_SIZE)

  const albedo = new THREE.DataTexture(albedoPixels, STAINLESS_MAP_SIZE, STAINLESS_MAP_SIZE, THREE.RGBAFormat)
  albedo.colorSpace = THREE.SRGBColorSpace
  albedo.wrapS = THREE.RepeatWrapping
  albedo.wrapT = THREE.RepeatWrapping
  albedo.magFilter = THREE.LinearFilter
  albedo.minFilter = THREE.LinearMipmapLinearFilter
  albedo.generateMipmaps = true
  albedo.anisotropy = 8
  albedo.needsUpdate = true

  const surface = new THREE.DataTexture(surfacePixels, STAINLESS_MAP_SIZE, STAINLESS_MAP_SIZE, THREE.RGBAFormat)
  surface.colorSpace = THREE.NoColorSpace
  surface.wrapS = THREE.RepeatWrapping
  surface.wrapT = THREE.RepeatWrapping
  surface.magFilter = THREE.LinearFilter
  surface.minFilter = THREE.LinearMipmapLinearFilter
  surface.generateMipmaps = true
  surface.anisotropy = 8
  surface.needsUpdate = true

  cachedTextures = { albedo, surface }
  return cachedTextures
}

const VERTEX_DECLS = /* glsl */ `
varying vec3 vStainlessWorldPos;
varying vec3 vStainlessObjOrigin;
varying vec3 vStainlessObjRight;
`

const VERTEX_BODY = /* glsl */ `
mat4 stObjMat = modelMatrix;
#ifdef USE_INSTANCING
	stObjMat = stObjMat * instanceMatrix;
#endif
#ifdef USE_BATCHING
	stObjMat = stObjMat * batchingMatrix;
#endif
vStainlessWorldPos = ( stObjMat * vec4( transformed, 1.0 ) ).xyz;
vStainlessObjOrigin = stObjMat[ 3 ].xyz;
vec3 stRawRight = vec3( stObjMat[ 0 ].x, stObjMat[ 0 ].y, 0.0 );
float stRightSq = dot( stRawRight, stRawRight );
if ( stRightSq < 1e-6 ) {
	stRawRight = vec3( stObjMat[ 1 ].x, stObjMat[ 1 ].y, 0.0 );
	stRightSq = dot( stRawRight, stRawRight );
}
vStainlessObjRight = stRightSq > 1e-6 ? stRawRight * inversesqrt( stRightSq ) : vec3( 1.0, 0.0, 0.0 );
`

const FRAGMENT_HELPERS = /* glsl */ `
uniform sampler2D uStainlessAlbedo;
uniform sampler2D uStainlessSurface;
uniform vec4 uStainlessParams;
uniform vec3 uStainlessTint;
uniform vec3 uStainlessOrigColor;
uniform float uStainlessDaylight;
varying vec3 vStainlessWorldPos;
varying vec3 vStainlessObjOrigin;
varying vec3 vStainlessObjRight;

vec3 stSafeNormalize( const in vec3 v ) {
	float lenSq = dot( v, v );
	return lenSq > 1e-8 ? v * inversesqrt( lenSq ) : vec3( 0.0, 0.0, 1.0 );
}

float stD_GGX_Aniso( float TdotH, float BdotH, float NdotH, float ax, float ay ) {
	float a2 = ax * ay;
	vec3 v = vec3( ay * TdotH, ax * BdotH, a2 * NdotH );
	float v2 = dot( v, v );
	float w2 = a2 / max( v2, 1e-5 );
	return a2 * w2 * w2 * RECIPROCAL_PI;
}

float stV_SmithGGX_Aniso( float ax, float ay, float TdotV, float BdotV, float TdotL, float BdotL, float NdotV, float NdotL ) {
	float lambdaV = NdotL * length( vec3( ax * TdotV, ay * BdotV, NdotV ) );
	float lambdaL = NdotV * length( vec3( ax * TdotL, ay * BdotL, NdotL ) );
	return 0.5 / max( lambdaV + lambdaL, 1e-4 );
}

vec3 stF_SchlickMetal( vec3 f0, float u ) {
	float f = 1.0 - saturate( u );
	float f2 = f * f;
	return f0 + ( 1.0 - f0 ) * ( f2 * f2 * f );
}

vec3 stF_SchlickRoughness( vec3 f0, float NdotV, float r ) {
	float f = 1.0 - saturate( NdotV );
	float f2 = f * f;
	vec3 maxSpec = max( vec3( 1.0 - r ), f0 );
	return f0 + ( maxSpec - f0 ) * ( f2 * f2 * f );
}

vec3 stDirectLobe(
	vec3 L, vec3 lightColor, vec3 N, vec3 T, vec3 B, vec3 V,
	vec3 f0, vec3 diffuseCol, float ax, float ay, float specBoost
) {
	float NdotL = saturate( dot( N, L ) );
	if ( NdotL <= 1e-4 ) return vec3( 0.0 );
	float NdotV = max( dot( N, V ), 1e-4 );
	vec3 H = stSafeNormalize( L + V );
	float NdotH = saturate( dot( N, H ) );
	float LdotH = saturate( dot( L, H ) );
	float TdotH = dot( T, H );
	float BdotH = dot( B, H );
	float TdotV = dot( T, V );
	float BdotV = dot( B, V );
	float TdotL = dot( T, L );
	float BdotL = dot( B, L );

	float D = stD_GGX_Aniso( TdotH, BdotH, NdotH, ax, ay );
	float Vis = stV_SmithGGX_Aniso( ax, ay, TdotV, BdotV, TdotL, BdotL, NdotV, NdotL );
	vec3 F = stF_SchlickMetal( f0, LdotH );

	vec3 spec = D * Vis * F * specBoost;
	// Match Unity StationRenderRig's 1/PI irradiance convention so direct highlights
	// sit at identical visual luminance across Three.js and URP.
	vec3 radiance = lightColor * ( RECIPROCAL_PI * NdotL );
	return ( diffuseCol + spec ) * radiance;
}

vec3 stHighlightShoulder( vec3 linearRgb ) {
	const float knee = 0.64;
	vec3 over = max( linearRgb - knee, vec3( 0.0 ) );
	return min( linearRgb, vec3( knee ) ) + over / ( 1.0 + over * 2.0 );
}

vec3 stSampleEnvironment( vec3 R, float r, float undergroundMix, vec3 keyDir, vec3 keyCol ) {
	// Z-up reflection vector mapped to the same azimuth compass as Unity's Y-up dome:
	// three.x == unity.x, three.y == unity.z, three.z == unity.y (UP).
	float rz = R.z;
	float az = atan( R.y, R.x );
	float roughDamp = 1.0 - r * 0.36;

	vec2 rawKeyXY = vec2( keyDir.x, keyDir.y );
	float keyXYLen = length( rawKeyXY );
	vec2 keyXY = keyXYLen > 1e-4 ? rawKeyXY / keyXYLen : vec2( 0.60, -0.80 );
	vec2 rXY = vec2( R.x, R.y );
	float rXYLen = length( rXY );
	vec2 rHoriz = rXYLen > 1e-4 ? rXY / rXYLen : vec2( 1.0, 0.0 );
	float keyAz = dot( rHoriz, keyXY );
	float crossAz = rHoriz.x * ( -keyXY.y ) + rHoriz.y * keyXY.x;

	float archBands = saturate(
		0.50
		+ 0.34 * keyAz
		+ 0.22 * sin( az * 2.0 + 0.45 )
		+ 0.14 * cos( az * 4.0 - 0.85 )
	);

	float skyVeil = 0.50
		+ 0.28 * sin( az * 1.0 + 0.70 + rz * 2.1 )
		+ 0.22 * cos( az * 2.0 - 0.55 - rz * 2.6 );

	vec3 outdoorEnv = vec3( 0.0 );
	if ( undergroundMix < 0.999 ) {
		vec3 zenithCol = vec3( 0.38, 0.45, 0.55 );
		vec3 midSkyCol = vec3( 0.58, 0.64, 0.71 );
		vec3 horizonSkyCol = vec3( 0.86, 0.89, 0.93 );

		float skyT = saturate( max( 0.0, rz ) );
		vec3 sky = mix( horizonSkyCol, midSkyCol, smoothstep( 0.0, 0.34, skyT ) );
		sky = mix( sky, zenithCol, smoothstep( 0.30, 0.96, skyT ) );
		sky *= 0.82 + 0.32 * skyVeil * roughDamp;

		float outdoorDay = clamp( uStainlessDaylight, 0.0, 1.0 );
		float rDotKey = saturate( dot( R, keyDir ) );
		float broadSun = pow( rDotKey, mix( 8.0, 3.2, r ) );
		float tightSun = pow( rDotKey, mix( 42.0, 11.0, r ) );
		vec3 sunTint = mix( vec3( 1.0, 0.99, 0.96 ), keyCol, 0.22 );
		sky += sunTint * ( broadSun * 0.24 + tightSun * 0.36 ) * smoothstep( -0.14, 0.16, rz ) * outdoorDay;

		float groundT = saturate( max( 0.0, -rz ) );
		vec3 skylineDark = vec3( 0.068, 0.076, 0.090 );
		vec3 pavingMid = vec3( 0.24, 0.255, 0.28 );
		vec3 nadirDark = vec3( 0.065, 0.072, 0.082 );

		float bandArg = ( rz + 0.12 ) / max( 0.10, r * 0.44 );
		float darkHorizonBand = exp( -( bandArg * bandArg ) );

		float plazaArg = ( rz + 0.42 ) / max( 0.16, r * 0.65 );
		float plazaSheen = exp( -( plazaArg * plazaArg ) )
			* ( 0.35 + 0.65 * saturate( 0.5 + 0.65 * keyAz + 0.25 * crossAz ) );

		vec3 ground = mix( pavingMid, nadirDark, smoothstep( 0.45, 0.96, groundT ) );
		ground = mix( ground, skylineDark, darkHorizonBand * 0.72 * roughDamp );
		ground = ground * ( 0.48 + 0.96 * archBands * roughDamp )
			+ vec3( 0.22, 0.23, 0.25 ) * plazaSheen * roughDamp;

		float horizonBlur = mix( 0.05, 0.22, r );
		float skyMix = smoothstep( -horizonBlur, horizonBlur, rz );
		outdoorEnv = mix( ground, sky, skyMix );

		float crestArg = ( rz - 0.07 ) / max( 0.08, r * 0.38 );
		float horizonCrest = exp( -( crestArg * crestArg ) );
		outdoorEnv += vec3( 0.28, 0.29, 0.31 ) * horizonCrest * ( 1.0 - r * 0.32 );

		// Scale the synthetic outdoor daylight dome with outdoor daylight so roof trusses,
		// railings, poles, and steel beams stay subdued at night unless lit by local lights.
		vec3 nightEnvTint = mix( vec3( 0.76, 0.86, 1.08 ), vec3( 1.0 ), outdoorDay );
		outdoorEnv *= mix( 0.032, 1.0, outdoorDay ) * nightEnvTint;
	}

	vec3 undergroundEnv = vec3( 0.0 );
	if ( undergroundMix > 0.001 ) {
		float bayWave = 0.5 + 0.5 * cos( az * 4.0 + 0.35 );
		float strip1Arg = ( rz - 0.62 ) / max( 0.095, r * 0.44 );
		float strip2Arg = ( rz - 0.26 ) / max( 0.085, r * 0.38 );
		float strip3Arg = ( rz + 0.34 ) / max( 0.11, r * 0.46 );
		float ceilingStrips = exp( -( strip1Arg * strip1Arg ) ) * ( 0.62 + 0.38 * bayWave )
			+ exp( -( strip2Arg * strip2Arg ) ) * ( 0.42 + 0.58 * ( 1.0 - bayWave ) ) * 0.75;
		float floorLightBounce = exp( -( strip3Arg * strip3Arg ) ) * ( 0.35 + 0.65 * archBands );

		vec3 ceilingDark = vec3( 0.22, 0.24, 0.27 );
		vec3 wallSilver = vec3( 0.14, 0.155, 0.18 ) * ( 0.52 + 1.15 * archBands * roughDamp );
		vec3 darkBay = vec3( 0.055, 0.062, 0.074 );
		vec3 floorBounce = vec3( 0.11, 0.12, 0.14 ) * ( 0.55 + 0.95 * archBands * roughDamp );

		float blur = mix( 0.055, 0.22, r );
		float above = smoothstep( -blur, blur, rz );
		float high = smoothstep( 0.12, 0.82, rz );
		float low = smoothstep( -0.08, -0.72, rz );

		vec3 upper = mix( wallSilver * 1.25, ceilingDark, high )
			+ vec3( 0.84, 0.82, 0.78 ) * ceilingStrips;
		float hShadowArg = ( rz + 0.08 ) / max( 0.09, r * 0.42 );
		float horizonShadow = exp( -( hShadowArg * hShadowArg ) );
		vec3 lower = mix( wallSilver, floorBounce, low )
			+ vec3( 0.24, 0.25, 0.27 ) * floorLightBounce * roughDamp;
		lower = mix( lower, darkBay, horizonShadow * 0.62 * roughDamp );

		undergroundEnv = mix( lower, upper, above );
	}

	return mix( outdoorEnv, undergroundEnv, undergroundMix );
}
`

const FRAGMENT_EVAL = /* glsl */ `
{
	vec3 stGeomN = stSafeNormalize( transformNormalByInverseViewMatrix( nonPerturbedNormal, viewMatrix ) );
	vec3 stObjRight = stSafeNormalize( vStainlessObjRight );
	vec3 stObjUp = vec3( 0.0, 0.0, 1.0 );
	vec3 stObjFwd = stSafeNormalize( cross( stObjUp, stObjRight ) );

	vec3 stRelWS = vStainlessWorldPos - vStainlessObjOrigin;
	vec3 stPLocal = vec3( dot( stRelWS, stObjRight ), dot( stRelWS, stObjFwd ), dot( stRelWS, stObjUp ) );
	vec3 stNLocal = vec3( dot( stGeomN, stObjRight ), dot( stGeomN, stObjFwd ), dot( stGeomN, stObjUp ) );
	vec3 stAn = abs( stNLocal );

	float stDensity = uStainlessParams.z;
	float stMode = uStainlessParams.w;

	vec3 stRawT;
	vec3 stRawB;
	vec2 stMetricUV;
	if ( stAn.z >= stAn.x + 1e-3 && stAn.z >= stAn.y + 1e-3 ) {
		stRawT = stObjRight;
		stRawB = stObjFwd;
		stMetricUV = stPLocal.xy * stDensity;
	} else if ( stAn.y + 1e-3 >= stAn.x ) {
		stRawT = stObjRight;
		stRawB = stObjUp;
		stMetricUV = stPLocal.xz * stDensity;
	} else {
		stRawT = stObjFwd;
		stRawB = stObjUp;
		stMetricUV = stPLocal.yz * stDensity;
	}

	vec3 stT = stSafeNormalize( stRawT - stGeomN * dot( stGeomN, stRawT ) );
	if ( dot( stT, stT ) < 0.25 ) stT = stSafeNormalize( stRawB - stGeomN * dot( stGeomN, stRawB ) );
	vec3 stB = stSafeNormalize( cross( stGeomN, stT ) );

	vec3 stDpdx = dFdx( vStainlessWorldPos );
	vec3 stDpdy = dFdy( vStainlessWorldPos );
	vec2 stMetricDuvdx = vec2( dot( stDpdx, stT ), dot( stDpdx, stB ) ) * stDensity;
	vec2 stMetricDuvdy = vec2( dot( stDpdy, stT ), dot( stDpdy, stB ) ) * stDensity;

	vec4 stTexSurf = textureGrad( uStainlessSurface, stMetricUV, stMetricDuvdx, stMetricDuvdy );
	vec3 stColorShift = diffuse / max( uStainlessOrigColor, vec3( 0.05 ) );

	vec3 stAlbedo;
	if ( stMode >= 1.5 ) {
		// Hybrid panel mode: preserve authored UV canvas albedo (e.g. modular welded sheets)
		// while injecting metric #4 hairline slopes and anisotropic reflectance.
		stAlbedo = diffuseColor.rgb * ( uStainlessTint / max( uStainlessOrigColor, vec3( 0.05 ) ) );
	} else {
		vec3 stTexAlbedo = textureGrad( uStainlessAlbedo, stMetricUV, stMetricDuvdx, stMetricDuvdy ).rgb;
		stAlbedo = stTexAlbedo * uStainlessTint * stColorShift;
		#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
			stAlbedo *= vColor.rgb;
		#endif
	}

	#if defined( RE_IndirectDiffuse )
		vec3 stAmbient = irradiance * RECIPROCAL_PI;
	#else
		vec3 stAmbient = vec3( 0.35 );
	#endif

	if ( diffuseColor.a < 0.99 ) {
		// Ghost / Clear storey transparency: bypass dark metallic diffuse and render clean ghost.
		reflectedLight.directDiffuse = vec3( 0.0 );
		reflectedLight.directSpecular = vec3( 0.0 );
		reflectedLight.indirectDiffuse = stAlbedo * ( stAmbient + vec3( 0.22, 0.24, 0.26 ) );
		reflectedLight.indirectSpecular = vec3( 0.0 );
	} else {
		vec2 stSlopes = ( stTexSurf.rg * 255.0 - 128.0 ) / 127.0;
		float stWave1 = sin( stPLocal.x * 3.1 + stPLocal.y * 2.0 + stPLocal.z * 2.4 );
		float stWave2 = cos( stPLocal.x * 1.8 - stPLocal.z * 3.4 + stPLocal.y * 2.6 );
		vec3 stN = stSafeNormalize(
			stGeomN
			+ stT * ( stSlopes.x * 0.038 + stWave1 * 0.024 )
			+ stB * ( stSlopes.y * 0.105 + stWave2 * 0.044 )
		);

		float stMapRoughness = clamp( stTexSurf.b, 0.12, 0.52 );
		float stTargetRoughness = clamp( roughnessFactor, 0.12, 0.62 );
		float stRoughness = clamp(
			mix( stTargetRoughness, stMapRoughness + ( stTargetRoughness - 0.23 ) * 0.65, 0.88 ),
			0.13,
			0.58
		);
		float stCavityAo = mix( 0.90, 1.0, stTexSurf.a );

		float stAniso = clamp( uStainlessParams.y, 0.0, 0.88 );
		float stABase = max( 0.045, stRoughness * stRoughness );
		float stAspect = sqrt( max( 0.08, 1.0 - 0.84 * stAniso ) );
		float stAx = max( 0.035, stABase * stAspect );
		float stAy = min( 0.82, max( 0.075, stABase / stAspect ) );

		float stMetallic = clamp( metalnessFactor, 0.60, 0.98 );
		vec3 stF0 = mix( vec3( 0.04 ), stAlbedo, stMetallic );
		vec3 stDiffuseCol = stAlbedo * ( 1.0 - stMetallic );

		vec3 stViewWS = stSafeNormalize( transformDirectionByInverseViewMatrix( geometryViewDir, viewMatrix ) );
		float stNdotV = max( dot( stN, stViewWS ), 0.001 );

		vec3 stKeyDir = normalize( vec3( 60.0, -80.0, 120.0 ) );
		vec3 stKeyCol = vec3( 1.5, 1.35, 1.12 );
		vec3 stDirect = vec3( 0.0 );
		#if NUM_DIR_LIGHTS > 0
			float stBestLum = -1.0;
			vec3 stLDir;
			vec3 stLCol;
			float stLum;
			#pragma unroll_loop_start
			for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
				stLDir = stSafeNormalize( transformDirectionByInverseViewMatrix( directionalLights[ i ].direction, viewMatrix ) );
				stLCol = directionalLights[ i ].color;
				stLum = dot( stLCol, vec3( 0.3333333 ) );
				if ( stLum > stBestLum ) {
					stBestLum = stLum;
					stKeyDir = stLDir;
					stKeyCol = stLCol;
				}
				stDirect += stDirectLobe( stLDir, stLCol, stN, stT, stB, stViewWS, stF0, stDiffuseCol, stAx, stAy, 1.65 );
			}
			#pragma unroll_loop_end
		#endif
		#if NUM_POINT_LIGHTS > 0
			IncidentLight stPointLight;
			vec3 stPDir;
			#pragma unroll_loop_start
			for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
				getPointLightInfo( pointLights[ i ], geometryPosition, stPointLight );
				if ( stPointLight.visible ) {
					stPDir = stSafeNormalize( transformDirectionByInverseViewMatrix( stPointLight.direction, viewMatrix ) );
					stDirect += stDirectLobe( stPDir, stPointLight.color, stN, stT, stB, stViewWS, stF0, stDiffuseCol, stAx, stAy, 1.50 );
				}
			}
			#pragma unroll_loop_end
		#endif

		// Smooth grade-to-underground dome transition below z = 0 (preserves daylight dome
		// on grade equipment at z >= 0 and build-rail thumbnails built at the origin).
		float stUndergroundMix = smoothstep( -0.02, -0.32, vStainlessWorldPos.z );

		// Lagarde anisotropic bent normal + 3-tap cross-grain environment reflection.
		vec3 stAnisoBi = stSafeNormalize( cross( stT, stViewWS ) );
		vec3 stAnisoN = stSafeNormalize( cross( stAnisoBi, stT ) );
		vec3 stBentN = stSafeNormalize( mix( stN, stAnisoN, stAniso * 0.30 ) );

		float stSpread = stRoughness * ( 0.14 + 0.22 * stAniso );
		vec3 stR0 = reflect( -stViewWS, stBentN );
		vec3 stR1 = reflect( -stViewWS, stSafeNormalize( stBentN + stB * stSpread ) );
		vec3 stR2 = reflect( -stViewWS, stSafeNormalize( stBentN - stB * stSpread ) );

		vec3 stEnv0 = stSampleEnvironment( stR0, stRoughness, stUndergroundMix, stKeyDir, stKeyCol );
		vec3 stEnv1 = stSampleEnvironment( stR1, stRoughness, stUndergroundMix, stKeyDir, stKeyCol );
		vec3 stEnv2 = stSampleEnvironment( stR2, stRoughness, stUndergroundMix, stKeyDir, stKeyCol );
		vec3 stEnvRadiance = stEnv0 * 0.50 + ( stEnv1 + stEnv2 ) * 0.25;

		vec3 stFresnelIBL = stF_SchlickRoughness( stF0, stNdotV, stRoughness );
		float stGrazing = 1.0 - saturate( stNdotV );
		float stGrazingLift = 1.0 + ( stGrazing * stGrazing * stGrazing ) * 0.28;
		vec3 stMultiScatter = 1.0 + stF0 * ( 0.20 * stRoughness );
		float stIblStrength = clamp( uStainlessParams.x, 0.0, 1.25 );
		vec3 stIndirectSpec = stEnvRadiance * stFresnelIBL * stMultiScatter * stGrazingLift * stCavityAo * stIblStrength;

		// Subtle ground-bounce darkening on downward undersides (Z-up).
		float stUndersideOcclusion = mix( 0.66, 1.0, smoothstep( -0.85, 0.15, stGeomN.z ) );
		stIndirectSpec *= stUndersideOcclusion;

		vec3 stIndirectDiffuse = stDiffuseCol * stAmbient * stCavityAo;
		vec3 stRoomNight = sampleRoomNightIrradiance( vStainlessWorldPos, stGeomN );
		vec3 stRoomNightMetal = ( stDiffuseCol + stF0 * 0.42 ) * stRoomNight;
		vec3 stFinalRgb = stHighlightShoulder( stIndirectDiffuse + stIndirectSpec + stDirect + stRoomNightMetal );

		reflectedLight.directDiffuse = vec3( 0.0 );
		reflectedLight.directSpecular = vec3( 0.0 );
		reflectedLight.indirectDiffuse = vec3( 0.0 );
		reflectedLight.indirectSpecular = stFinalRgb;
	}
}
`

const DEFAULT_CONFIG: StainlessSurfaceConfig = {
  strength: 1.0,
  anisotropy: 0.66,
  tileDensity: 3.0,
  mode: STAINLESS_MODE_METRIC,
  tint: [1, 1, 1],
  origColor: [1, 1, 1],
  key: '1:0.66:3:0:1,1,1:1,1,1',
}

const SHARED_OUTDOOR_DAYLIGHT = { value: 1.0 }

/** Update the shared outdoor daylight factor (0 = midnight, 1 = daylight) for all brushed stainless materials. */
export function setStainlessOutdoorDaylight(daylight: number): void {
  SHARED_OUTDOOR_DAYLIGHT.value = clamp(Number.isFinite(daylight) ? daylight : 1.0, 0, 1)
}

/** Current shared outdoor daylight factor applied to brushed stainless materials. */
export function getStainlessOutdoorDaylight(): number {
  return SHARED_OUTDOOR_DAYLIGHT.value
}

/** Shared stateless `customProgramCacheKey` hook so all stainless materials & clones share programs. */
export function stainlessProgramCacheKey(): string {
  return STAINLESS_PROGRAM_CACHE_KEY
}

/**
 * Shared stateless `onBeforeCompile` hook for every brushed 304 stainless material and its
 * clones (`ghostMaterial`, `clearOf`, `ExplodedLayout`). Reads per-material parameters from
 * `this.userData.stainlessSurface` and binds the singleton brushed textures via uniforms.
 */
export function stainlessOnBeforeCompile(
  this: THREE.Material,
  shader: THREE.WebGLProgramParametersWithUniforms,
): void {
  const cfg = (this.userData?.stainlessSurface as StainlessSurfaceConfig | undefined) ?? DEFAULT_CONFIG
  const { albedo, surface } = stainlessTextures()

  shader.uniforms.uStainlessAlbedo = { value: albedo }
  shader.uniforms.uStainlessSurface = { value: surface }
  shader.uniforms.uStainlessParams = {
    value: new THREE.Vector4(cfg.strength, cfg.anisotropy, cfg.tileDensity, cfg.mode),
  }
  shader.uniforms.uStainlessTint = {
    value: new THREE.Vector3(cfg.tint[0], cfg.tint[1], cfg.tint[2]),
  }
  shader.uniforms.uStainlessOrigColor = {
    value: new THREE.Vector3(cfg.origColor[0], cfg.origColor[1], cfg.origColor[2]),
  }
  shader.uniforms.uStainlessDaylight = SHARED_OUTDOOR_DAYLIGHT

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_DECLS}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_BODY}`)

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT_HELPERS}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${FRAGMENT_EVAL}`)
  injectRoomNightField(shader, { skipStandardEval: true })
}

/** True when `material` carries the station's brushed stainless `onBeforeCompile` hook. */
export function isStainlessMaterialHook(material: THREE.Material): boolean {
  return (
    material.onBeforeCompile === stainlessOnBeforeCompile &&
    typeof (material.userData?.stainlessSurface as StainlessSurfaceConfig | undefined)?.key === 'string'
  )
}

/** Canonical shader key for `materialCanonical.ts`, or `null` if not a station stainless material. */
export function stainlessCanonicalKey(material: THREE.Material): string | null {
  if (!isStainlessMaterialHook(material)) return null
  return (material.userData.stainlessSurface as StainlessSurfaceConfig).key
}

function formatFloat(n: number): string {
  return Number(n.toFixed(4)).toString()
}

/** Attach the brushed stainless surface hook and JSON-cloneable config onto a standard material. */
export function patchStainlessMaterial(
  material: THREE.MeshStandardMaterial,
  params: {
    strength: number
    anisotropy: number
    tileDensity: number
    mode: StainlessMode
    tintLinear: readonly [number, number, number]
  },
): THREE.MeshStandardMaterial {
  const origColor: readonly [number, number, number] = [
    Number(material.color.r.toFixed(5)),
    Number(material.color.g.toFixed(5)),
    Number(material.color.b.toFixed(5)),
  ]
  const tint: readonly [number, number, number] = [
    Number(params.tintLinear[0].toFixed(5)),
    Number(params.tintLinear[1].toFixed(5)),
    Number(params.tintLinear[2].toFixed(5)),
  ]
  const key = [
    formatFloat(params.strength),
    formatFloat(params.anisotropy),
    formatFloat(params.tileDensity),
    String(params.mode),
    tint.map(formatFloat).join(','),
    origColor.map(formatFloat).join(','),
  ].join(':')

  const config: StainlessSurfaceConfig = {
    strength: params.strength,
    anisotropy: params.anisotropy,
    tileDensity: params.tileDensity,
    mode: params.mode,
    tint,
    origColor,
    key,
  }

  material.userData.stainlessSurface = config
  material.onBeforeCompile = stainlessOnBeforeCompile
  material.customProgramCacheKey = stainlessProgramCacheKey
  material.needsUpdate = true
  return material
}
