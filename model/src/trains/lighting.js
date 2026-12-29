import * as THREE from 'three';

export const LIGHTING_PRESET_IDS = ['studio', 'daylight', 'station', 'night'];

export const DEFAULT_LIGHTING_PRESET = 'studio';
export const DEFAULT_SUN_AZIMUTH_DEG = 42;

const NON_CASTING_MATERIALS = new Set([
  'trainGlass',
  'glass',
  'trainMark',
  'nanjingTrainMark',
  'chongqingTrainMark',
  'headlight',
  'taillight',
  'cabinLight',
  'cabinRouteArtwork',
  'cabinTvArtwork',
  'cabinGangwayArtwork',
  'cabinNetworkMap',
  'driverCabDisplay',
]);

const NON_RECEIVING_MATERIALS = new Set([
  'trainGlass',
  'glass',
  'headlight',
  'taillight',
  'cabinLight',
  'cabinRouteArtwork',
  'cabinTvArtwork',
  'cabinGangwayArtwork',
  'cabinNetworkMap',
  'driverCabDisplay',
]);

/**
 * Curated lighting presets for Train Studio.
 * Coordinates are glTF Y-up: +X = leading nose, +Y = up, -Z = platform side.
 * Azimuth 0° places the key light on the -Z platform side; +42° places it
 * front-right (+X, -Z) so the cab nose and platform bodyside catch crisp light
 * while door recesses, bogies, and underframes show grounded shadow relief.
 */
export const LIGHTING_PRESETS = {
  studio: {
    id: 'studio',
    background: 0xd5e0dd,
    darkBackground: 0x182026,
    fogNear: 210,
    fogFar: 440,
    exposure: 1.06,
    environmentIntensity: 0.68,
    hemi: { sky: 0xf4f9ff, ground: 0x6f7c78, intensity: 0.44 },
    key: { color: 0xfff8ee, intensity: 1.85, elevationDeg: 46, distance: 72 },
    fill: { color: 0xcfe4ff, intensity: 0.56, position: [-22, 13, 24] },
    rim: { color: 0xf7fbff, intensity: 0.42, position: [-8, 12, 28] },
    interior: {
      color: 0xfffaf0,
      stripIntensity: 7.2,
      spotIntensity: 32.0,
      cabSpotIntensity: 20.0,
      distance: 19.0,
      decay: 1.22,
      angle: Math.PI * 0.45,
      penumbra: 0.58,
    },
    lamps: {
      headEmissive: 1.35,
      tailEmissive: 1.25,
      headSpotIntensity: 2.5,
      tailSpotIntensity: 0.8,
      beamOpacity: 0,
    },
    shadowBias: -0.0002,
    shadowRadius: 2.2,
  },
  daylight: {
    id: 'daylight',
    background: 0xcbe0ee,
    darkBackground: 0x16212b,
    fogNear: 230,
    fogFar: 480,
    exposure: 1.08,
    environmentIntensity: 0.58,
    hemi: { sky: 0xdbeeff, ground: 0x6d675b, intensity: 0.52 },
    key: { color: 0xfff1d6, intensity: 2.45, elevationDeg: 38, distance: 76 },
    fill: { color: 0xb7d6ff, intensity: 0.40, position: [-24, 15, 22] },
    rim: { color: 0xe6f2ff, intensity: 0.30, position: [-10, 14, 26] },
    interior: {
      color: 0xfffbf4,
      stripIntensity: 6.4,
      spotIntensity: 28.0,
      cabSpotIntensity: 18.0,
      distance: 18.5,
      decay: 1.22,
      angle: Math.PI * 0.45,
      penumbra: 0.58,
    },
    lamps: {
      headEmissive: 1.1,
      tailEmissive: 1.05,
      headSpotIntensity: 1.5,
      tailSpotIntensity: 0.4,
      beamOpacity: 0,
    },
    shadowBias: -0.00022,
    shadowRadius: 1.6,
  },
  station: {
    id: 'station',
    background: 0x222b32,
    darkBackground: 0x161d23,
    fogNear: 120,
    fogFar: 320,
    exposure: 1.04,
    environmentIntensity: 0.34,
    hemi: { sky: 0xaec4d4, ground: 0x2a3136, intensity: 0.34 },
    key: { color: 0xe9f3ff, intensity: 1.45, elevationDeg: 62, distance: 68 },
    fill: { color: 0x9ab8d0, intensity: 0.34, position: [-18, 9, -18] },
    rim: { color: 0xc8ddf0, intensity: 0.44, position: [0, 8, 22] },
    interior: {
      color: 0xfff8ea,
      stripIntensity: 9.2,
      spotIntensity: 42.0,
      cabSpotIntensity: 26.0,
      distance: 20.0,
      decay: 1.2,
      angle: Math.PI * 0.45,
      penumbra: 0.58,
    },
    lamps: {
      headEmissive: 3.1,
      tailEmissive: 2.6,
      headSpotIntensity: 38.0,
      tailSpotIntensity: 10.0,
      beamOpacity: 0.14,
    },
    shadowBias: -0.00022,
    shadowRadius: 2.8,
  },
  night: {
    id: 'night',
    background: 0x101720,
    darkBackground: 0x0b1017,
    fogNear: 110,
    fogFar: 300,
    exposure: 1.02,
    environmentIntensity: 0.18,
    hemi: { sky: 0x5c7ca3, ground: 0x181d22, intensity: 0.24 },
    key: { color: 0xaac8f0, intensity: 1.05, elevationDeg: 40, distance: 72 },
    fill: { color: 0x4b6a91, intensity: 0.22, position: [-20, 10, 20] },
    rim: { color: 0x89b3e6, intensity: 0.36, position: [-6, 12, 26] },
    interior: {
      color: 0xfff5e0,
      stripIntensity: 10.8,
      spotIntensity: 48.0,
      cabSpotIntensity: 30.0,
      distance: 20.5,
      decay: 1.18,
      angle: Math.PI * 0.45,
      penumbra: 0.58,
    },
    lamps: {
      headEmissive: 4.2,
      tailEmissive: 3.4,
      headSpotIntensity: 85.0,
      tailSpotIntensity: 18.0,
      beamOpacity: 0.22,
    },
    shadowBias: -0.00024,
    shadowRadius: 2.4,
  },
};

export function resolveLightingPreset(presetId) {
  return LIGHTING_PRESETS[presetId] || LIGHTING_PRESETS[DEFAULT_LIGHTING_PRESET];
}

/**
 * Unit vector pointing FROM the target TOWARD the key directional light.
 * Azimuth 0° = -Z (platform side), +90° = +X (leading nose), 180° = +Z, 270° = -X.
 */
export function computeKeyLightDirection(azimuthDeg = DEFAULT_SUN_AZIMUTH_DEG, elevationDeg = 46, out = new THREE.Vector3()) {
  const az = THREE.MathUtils.degToRad(Number.isFinite(azimuthDeg) ? azimuthDeg : DEFAULT_SUN_AZIMUTH_DEG);
  const el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(Number.isFinite(elevationDeg) ? elevationDeg : 46, 12, 82));
  const cosEl = Math.cos(el);
  return out.set(Math.sin(az) * cosEl, Math.sin(el), -Math.cos(az) * cosEl).normalize();
}

/**
 * Determine shadow caster/receiver flags for a loaded train mesh so glazing,
 * emissive screens, and flat decal marks never block sunlight or darken displays.
 */
export function classifyTrainMeshShadow(mesh) {
  const name = (mesh?.name || '').toLowerCase();
  if (
    name.includes('train-door-warn-lens')
    || name.includes('metro-door-indicators')
    || name.includes('-cab-mark')
    || name.includes('-side-mark')
    || name.includes('cabin-light')
    || name.includes('cabin-ring-light')
    || name.includes('driver-cab-light')
  ) {
    return { castShadow: false, receiveShadow: false };
  }
  if (name.includes('metro-light-housings')) {
    return { castShadow: false, receiveShadow: true };
  }
  const mats = Array.isArray(mesh?.material) ? mesh.material : [mesh?.material];
  let allNonCasting = true;
  let allNonReceiving = true;
  let hasMat = false;
  for (const m of mats) {
    if (!m) continue;
    hasMat = true;
    const matName = m.name || '';
    const isGlass = Boolean(m.transparent) || (typeof m.opacity === 'number' && m.opacity < 0.92);
    const nonCast = isGlass || NON_CASTING_MATERIALS.has(matName);
    const nonRecv = isGlass || NON_RECEIVING_MATERIALS.has(matName);
    if (!nonCast) allNonCasting = false;
    if (!nonRecv) allNonReceiving = false;
  }
  if (!hasMat) return { castShadow: true, receiveShadow: true };
  return {
    castShadow: !allNonCasting,
    receiveShadow: !allNonReceiving,
  };
}

/**
 * Compute tight, texel-snapped directional shadow camera frustum and world
 * position/target for the loaded train bounds at a given X travel offset.
 */
export function computeShadowFrustum(bounds, lightDir, {
  trainOffsetX = 0,
  mapSize = 2048,
  distance = 72,
  includePlatform = true,
} = {}) {
  const min = bounds.min.clone();
  const max = bounds.max.clone();
  if (bounds.isEmpty()) {
    min.set(-11, -0.7, -1.5);
    max.set(11, 3.3, 1.5);
  }

  min.x += trainOffsetX;
  max.x += trainOffsetX;

  const sizeX = Math.max(0.5, max.x - min.x);
  const sizeY = Math.max(0.5, max.y - min.y);
  const sizeZ = Math.max(0.5, max.z - min.z);
  const isSmallPart = sizeX < 8 && sizeZ < 5;

  const padX = isSmallPart ? 1.2 : 2.5;
  const padZ = isSmallPart ? 1.2 : 2.2;
  const boxMin = new THREE.Vector3(
    min.x - padX,
    isSmallPart ? Math.min(min.y - 0.5, -1.72) : Math.min(min.y - 1.1, -1.75),
    includePlatform && !isSmallPart ? Math.min(min.z - padZ, -5.6) : min.z - padZ,
  );
  const boxMax = new THREE.Vector3(
    max.x + padX,
    max.y + (isSmallPart ? 0.8 : 1.2),
    includePlatform && !isSmallPart ? Math.max(max.z + padZ, 2.6) : max.z + padZ,
  );

  const center = boxMin.clone().add(boxMax).multiplyScalar(0.5);
  const dir = lightDir.clone().normalize();
  if (dir.y < 0.15) {
    dir.y = 0.15;
    dir.normalize();
  }

  // Light orthonormal basis (matches Object3D.lookAt with world up = +Y)
  const upRef = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(upRef, dir).normalize();
  const up = new THREE.Vector3().crossVectors(dir, right).normalize();

  // Project all 8 corners of the expanded world AABB onto light basis around center
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let minW = Infinity;
  let maxW = -Infinity;

  const corner = new THREE.Vector3();
  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      for (let iz = 0; iz < 2; iz++) {
        corner.set(
          ix ? boxMax.x : boxMin.x,
          iy ? boxMax.y : boxMin.y,
          iz ? boxMax.z : boxMin.z,
        ).sub(center);
        const u = corner.dot(right);
        const v = corner.dot(up);
        const w = corner.dot(dir);
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
        if (w < minW) minW = w;
        if (w > maxW) maxW = w;
      }
    }
  }

  // Keep a mild safety margin and square texel ratio? No — rectangular frustums
  // waste far fewer texels on 66 m trains as long as texel snap uses per-axis steps.
  const margin = isSmallPart ? 0.45 : 1.4;
  const width = Math.max(2, (maxU - minU) + margin * 2);
  const height = Math.max(2, (maxV - minV) + margin * 2);

  // Snap target in light (u, v) space to exact shadow-map texel grid to prevent
  // edge shimmering when the train moves along X during Station Run.
  const texelU = width / Math.max(256, mapSize);
  const texelV = height / Math.max(256, mapSize);
  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;

  const worldCenterU = center.dot(right) + midU;
  const worldCenterV = center.dot(up) + midV;
  const snappedU = Math.round(worldCenterU / texelU) * texelU;
  const snappedV = Math.round(worldCenterV / texelV) * texelV;
  const deltaU = snappedU - worldCenterU;
  const deltaV = snappedV - worldCenterV;

  const target = center.clone()
    .addScaledVector(right, midU + deltaU)
    .addScaledVector(up, midV + deltaV);

  const lightDist = Math.max(distance, maxW + 18);
  const position = target.clone().addScaledVector(dir, lightDist);

  // Near/far in light camera space (looking along -dir from position)
  const near = Math.max(1, lightDist - maxW - 8);
  const far = Math.max(near + 12, lightDist - minW + 14);

  // Scale normalBias gently with world texel size to prevent both acne and peter-panning
  const maxTexel = Math.max(texelU, texelV);
  const normalBias = THREE.MathUtils.clamp(maxTexel * 0.85, 0.004, 0.028);

  return {
    position,
    target,
    left: -width * 0.5,
    right: width * 0.5,
    top: height * 0.5,
    bottom: -height * 0.5,
    near,
    far,
    normalBias,
    texelSize: maxTexel,
  };
}

/**
 * Extract true linear ceiling light bar geometries (`cabin-light-strip*`) from
 * the loaded train so each bar becomes a real `THREE.RectAreaLight` face light
 * source radiating downward & outward along the full car length.
 */
export function extractCeilingLightStrips(modelRoot) {
  modelRoot.updateMatrixWorld(true);
  const invRoot = modelRoot.matrixWorld.clone().invert();
  const strips = [];
  const tmpBox = new THREE.Box3();
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();

  modelRoot.traverse(o => {
    if (!o.isMesh) return;
    const n = (o.name || '').toLowerCase();
    if (!n.startsWith('cabin-light-strip')) return;
    tmpBox.setFromObject(o);
    if (tmpBox.isEmpty()) return;
    tmpBox.applyMatrix4(invRoot);
    tmpBox.getCenter(center);
    tmpBox.getSize(size);
    if (size.x < 1.0) return;
    const side = center.z < 0 ? -1 : 1;
    strips.push({
      x: center.x,
      // Seat flush 1.4 cm beneath the glowing white diffuser face
      y: tmpBox.min.y - 0.014,
      z: center.z,
      width: size.x,
      height: Math.max(0.18, size.z),
      side,
      // Local RectAreaLight emits along -Z. Rotating by -PI/2 emits straight down
      // (-Y); tilting outward by 0.24 rad (~14°) illuminates the adjacent sloping
      // upper cant-rail wall brightest right beside the light bar while bathing
      // the full aisle, handrails, and seats across a 180° hemisphere.
      rotX: -Math.PI / 2 - side * 0.24,
    });
  });

  return strips;
}

/**
 * Compute fixed, camera-independent interior shadow-casting SpotLights and cab
 * luminaires in modelRoot local coordinates (paired with the linear ceiling
 * `RectAreaLight` bars from `extractCeilingLightStrips`).
 */
export function computeInteriorLightPositions(bounds, stockSpec) {
  if (bounds.isEmpty()) return [];
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  // Skip interior lights on small shared parts (pantograph, marks, gangways, roof wells)
  if (size.x < 7.5 || size.y < 1.6) return [];

  const ySaloon = Math.min(bounds.max.y - 0.36, 2.74);
  const yCab = Math.min(bounds.max.y - 0.48, 2.56);
  // Offset saloon shadow spots laterally by ±0.28 m clear of z=0 center poles.
  const lateralZ = 0.28;
  const lights = [];

  if (size.x > 35 && stockSpec?.length) {
    // Multi-car consist (3-car, 6-car, etc.): 1 fixed ceiling SpotLight centered in every car
    // (up to 3 shadow-casting spots distributed across the consist) + 2 cab spots.
    const L = stockSpec.length;
    const carCount = Math.max(2, Math.round(size.x / L));
    const shadowSet = carCount <= 3
      ? new Set(Array.from({ length: carCount }, (_, i) => i))
      : new Set([0, Math.floor((carCount - 1) / 2), carCount - 1]);
    for (let carIndex = 0; carIndex < carCount; carIndex++) {
      const cx = (carIndex - (carCount - 1) / 2) * L;
      const sign = carIndex % 2 === 0 ? 1 : -1;
      lights.push({
        role: 'saloon',
        castShadow: shadowSet.has(carIndex),
        carIndex,
        x: cx + sign * 1.65,
        y: ySaloon,
        z: center.z + sign * lateralZ,
      });
    }
    lights.push(
      { role: 'cab', castShadow: false, carIndex: carCount - 1, x: bounds.max.x - 1.55, y: yCab, z: center.z },
      { role: 'cab', castShadow: false, carIndex: 0, x: bounds.min.x + 1.55, y: yCab, z: center.z },
    );
  } else {
    // Single car module: 3 fixed shadow-casting ceiling SpotLights spanning the car
    const span = Math.max(4.4, size.x * 0.29);
    lights.push(
      { role: 'saloon', castShadow: true, carIndex: 0, x: center.x - span, y: ySaloon, z: center.z - lateralZ },
      { role: 'saloon', castShadow: true, carIndex: 0, x: center.x + 1.25, y: ySaloon, z: center.z + lateralZ },
      { role: 'saloon', castShadow: true, carIndex: 0, x: center.x + span, y: ySaloon, z: center.z - lateralZ },
    );
  }
  return lights;
}

/**
 * Identify opaque interior meshes tucked strictly beneath cantilevered seat pans
 * (`cabin-bench`, `d-transverse-seat`) so indirect ambient/IBL light is occluded
 * inside the recessed under-seat cavity rather than glowing bright white.
 */
export function findUnderSeatMeshes(modelRoot) {
  modelRoot.updateMatrixWorld(true);
  const invRoot = modelRoot.matrixWorld.clone().invert();
  const seatBoxes = [];
  const candidates = [];
  const tmpBox = new THREE.Box3();

  modelRoot.traverse(o => {
    if (!o.isMesh) return;
    const n = (o.name || '').toLowerCase();
    tmpBox.setFromObject(o);
    if (tmpBox.isEmpty()) return;
    tmpBox.applyMatrix4(invRoot);
    if (n.startsWith('cabin-bench') || n.startsWith('d-transverse-seat')) {
      seatBoxes.push(tmpBox.clone());
      return;
    }
    if (
      n.includes('floor')
      || n.includes('bogie')
      || n.includes('wheel')
      || n.includes('axle')
      || n.includes('underframe')
      || n.includes('coupler')
      || n.includes('door')
    ) {
      return;
    }
    if (tmpBox.min.y >= 0.56 && tmpBox.max.y <= 1.12) {
      candidates.push({ mesh: o, box: tmpBox.clone() });
    }
  });

  if (seatBoxes.length === 0) return [];
  const matched = [];
  const center = new THREE.Vector3();
  for (const { mesh, box } of candidates) {
    box.getCenter(center);
    for (const seat of seatBoxes) {
      if (
        box.max.y <= seat.min.y + 0.045
        && center.x >= seat.min.x - 0.06 && center.x <= seat.max.x + 0.06
        && center.z >= seat.min.z - 0.06 && center.z <= seat.max.z + 0.06
      ) {
        matched.push({ mesh, seatBottomY: seat.min.y, floorY: Math.min(box.min.y, 0.62) });
        break;
      }
    }
  }
  return matched;
}

/**
 * Apply physically grounded ambient-occlusion cavity darkening to recessed
 * under-seat enclosures (heater boxes & plinths tucked directly beneath seat
 * overhangs) using a shared uniform so toggling Shadows also toggles AO.
 */
export function applyUnderSeatOcclusion(modelRoot, strengthUniform = { value: 1.0 }) {
  const entries = findUnderSeatMeshes(modelRoot);
  if (entries.length === 0) return 0;

  const clonedBySource = new Map();
  const patchMaterial = (srcMat, seatBottomY, floorY) => {
    if (!srcMat || srcMat.transparent) return srcMat;
    const key = `${srcMat.uuid}:${seatBottomY.toFixed(2)}:${floorY.toFixed(2)}`;
    if (clonedBySource.has(key)) return clonedBySource.get(key);

    const mat = srcMat.clone();
    const prevCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => `metro-underseat-ao-${seatBottomY.toFixed(2)}-${floorY.toFixed(2)}`;
    mat.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile(shader, renderer);
      shader.uniforms.uUnderSeatAoStrength = strengthUniform;
      shader.uniforms.uUnderSeatTopY = { value: seatBottomY };
      shader.uniforms.uUnderSeatBotY = { value: floorY };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying float vUnderSeatWorldY;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vUnderSeatWorldY = (modelMatrix * vec4(transformed, 1.0)).y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uUnderSeatAoStrength;
uniform float uUnderSeatTopY;
uniform float uUnderSeatBotY;
varying float vUnderSeatWorldY;`,
        )
        .replace(
          '#include <aomap_fragment>',
          `#include <aomap_fragment>
{
  float h = clamp((vUnderSeatWorldY - uUnderSeatBotY) / max(0.05, uUnderSeatTopY - uUnderSeatBotY), 0.0, 1.0);
  // Deepest occlusion right beneath the cantilevered seat overhang (h -> 1)
  // and along the floor-plinth crease (h -> 0), keeping the recess genuinely dark.
  float topDark = mix(0.16, 0.03, smoothstep(0.28, 0.98, h));
  float botCrease = mix(0.08, 1.0, smoothstep(0.0, 0.24, h));
  float cavityAo = mix(1.0, topDark * botCrease, uUnderSeatAoStrength);
  reflectedLight.indirectDiffuse *= cavityAo;
  reflectedLight.indirectSpecular *= cavityAo;
  float directOcc = mix(1.0, mix(0.24, 0.06, smoothstep(0.32, 0.98, h)), uUnderSeatAoStrength);
  reflectedLight.directDiffuse *= directOcc;
  reflectedLight.directSpecular *= directOcc;
}`,
        );
    };
    mat.needsUpdate = true;
    clonedBySource.set(key, mat);
    return mat;
  };

  for (const { mesh, seatBottomY, floorY } of entries) {
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(m => patchMaterial(m, seatBottomY, floorY));
    } else if (mesh.material) {
      mesh.material = patchMaterial(mesh.material, seatBottomY, floorY);
    }
  }
  return entries.length;
}
