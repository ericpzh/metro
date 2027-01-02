/**
 * Pure lighting, shadow frustum, and vehicle night-lamp rig helpers for Vehicle Studio.
 * No DOM dependencies so every lighting preset, shadow box, and lamp rig invariant
 * can be unit-tested directly in Node.
 */

export const DEFAULT_LIGHTING_PRESET = 'studio';
export const DEFAULT_SUN_AZIMUTH_DEG = 42;

/**
 * Four calibrated lighting presets sharing the exact Train Studio lighting contract:
 *  - studio   : clean architectural showroom with balanced IBL and soft shadows
 *  - daylight : high-sun Guangzhou street daylight with crisp shadows
 *  - dusk     : low golden-hour sunset with warm key, indigo fill, and auto headlamps
 *  - night    : moody midnight showroom/street with moonlight rim, dark damp asphalt,
 *               emissive LED headlamps/taillamps/markers, and real headlight beam cones
 */
export const VEHICLE_LIGHTING_PRESETS = Object.freeze({
  studio: Object.freeze({
    id: 'studio',
    background: 0xd5e0dd,
    darkBackground: 0x161d22,
    fogNear: 20,
    fogFar: 58,
    exposure: 1.05,
    environmentIntensity: 0.88,
    autoLamps: false,
    key: Object.freeze({
      color: 0xfff8ee,
      intensity: 1.95,
      elevationDeg: 38,
      distance: 22,
    }),
    hemi: Object.freeze({
      sky: 0xf4f9ff,
      ground: 0x6f7c78,
      intensity: 0.56,
    }),
    fill: Object.freeze({
      color: 0xcfe4ff,
      intensity: 0.62,
      position: Object.freeze([-10, 7.5, -10]),
    }),
    rim: Object.freeze({
      color: 0xf4f9ff,
      intensity: 0.48,
      position: Object.freeze([-6, 6.5, 11]),
    }),
    stage: Object.freeze({
      floorColor: 0xcad5d1,
      darkFloorColor: 0x1c242b,
      ringColor: 0x9fb0aa,
      darkRingColor: 0x32414c,
      gridColor: 0xb1c0bb,
      darkGridColor: 0x28353f,
      roughness: 0.86,
      metalness: 0.03,
      roadMarkOpacity: 0.34,
    }),
    lamps: Object.freeze({
      headEmissive: 1.8,
      tailEmissive: 1.65,
      amberEmissive: 1.35,
      headSpotIntensity: 7.5,
      headSpotDistance: 16,
      headSpotAngle: 0.52,
      tailSpotIntensity: 1.6,
      tailSpotDistance: 6.0,
      beamOpacity: 0.04,
      headGlowOpacity: 0.25,
      tailGlowOpacity: 0.22,
      taxiRoofGlow: 0.5,
    }),
  }),

  daylight: Object.freeze({
    id: 'daylight',
    background: 0xcde1ee,
    darkBackground: 0x141d27,
    fogNear: 24,
    fogFar: 66,
    exposure: 1.03,
    environmentIntensity: 0.96,
    autoLamps: false,
    key: Object.freeze({
      color: 0xfff3dd,
      intensity: 2.55,
      elevationDeg: 48,
      distance: 24,
    }),
    hemi: Object.freeze({
      sky: 0xdff1ff,
      ground: 0x79817c,
      intensity: 0.62,
    }),
    fill: Object.freeze({
      color: 0xb8d9f8,
      intensity: 0.48,
      position: Object.freeze([-12, 8.5, -9]),
    }),
    rim: Object.freeze({
      color: 0xfff6e8,
      intensity: 0.36,
      position: Object.freeze([8, 6.0, 12]),
    }),
    stage: Object.freeze({
      floorColor: 0xc4cfd5,
      darkFloorColor: 0x1d252d,
      ringColor: 0x9aa8b0,
      darkRingColor: 0x35434f,
      gridColor: 0xaab7be,
      darkGridColor: 0x2b3742,
      roughness: 0.88,
      metalness: 0.03,
      roadMarkOpacity: 0.42,
    }),
    lamps: Object.freeze({
      headEmissive: 1.45,
      tailEmissive: 1.5,
      amberEmissive: 1.2,
      headSpotIntensity: 4.5,
      headSpotDistance: 14,
      headSpotAngle: 0.50,
      tailSpotIntensity: 1.1,
      tailSpotDistance: 5.5,
      beamOpacity: 0.02,
      headGlowOpacity: 0.18,
      tailGlowOpacity: 0.16,
      taxiRoofGlow: 0.35,
    }),
  }),

  dusk: Object.freeze({
    id: 'dusk',
    background: 0x222638,
    darkBackground: 0x131622,
    fogNear: 16,
    fogFar: 52,
    exposure: 1.06,
    environmentIntensity: 0.48,
    autoLamps: true,
    key: Object.freeze({
      color: 0xffb366,
      intensity: 1.85,
      elevationDeg: 14,
      distance: 24,
    }),
    hemi: Object.freeze({
      sky: 0x5c75a8,
      ground: 0x20222e,
      intensity: 0.38,
    }),
    fill: Object.freeze({
      color: 0x6280bc,
      intensity: 0.44,
      position: Object.freeze([-11, 6.0, -9]),
    }),
    rim: Object.freeze({
      color: 0xffcc99,
      intensity: 0.64,
      position: Object.freeze([7, 5.2, 11]),
    }),
    stage: Object.freeze({
      floorColor: 0x222634,
      darkFloorColor: 0x171a24,
      ringColor: 0x454e66,
      darkRingColor: 0x353c4d,
      gridColor: 0x363d4f,
      darkGridColor: 0x272d3a,
      roughness: 0.80,
      metalness: 0.04,
      roadMarkOpacity: 0.46,
    }),
    lamps: Object.freeze({
      headEmissive: 3.4,
      tailEmissive: 2.9,
      amberEmissive: 2.2,
      headSpotIntensity: 26.0,
      headSpotDistance: 24,
      headSpotAngle: 0.62,
      tailSpotIntensity: 3.4,
      tailSpotDistance: 8.0,
      beamOpacity: 0.18,
      headGlowOpacity: 0.62,
      tailGlowOpacity: 0.55,
      taxiRoofGlow: 1.4,
    }),
  }),

  night: Object.freeze({
    id: 'night',
    background: 0x060a12,
    darkBackground: 0x04070c,
    fogNear: 15,
    fogFar: 48,
    exposure: 1.15,
    environmentIntensity: 0.24,
    autoLamps: true,
    key: Object.freeze({
      color: 0x7ba8eb,
      intensity: 0.48,
      elevationDeg: 32,
      distance: 22,
    }),
    hemi: Object.freeze({
      sky: 0x203252,
      ground: 0x080c14,
      intensity: 0.22,
    }),
    fill: Object.freeze({
      color: 0x325082,
      intensity: 0.26,
      position: Object.freeze([-10, 5.8, -8]),
    }),
    rim: Object.freeze({
      color: 0x8ebbff,
      intensity: 0.66,
      position: Object.freeze([6, 5.0, 11]),
    }),
    stage: Object.freeze({
      floorColor: 0x0b0f17,
      darkFloorColor: 0x070a10,
      ringColor: 0x22324a,
      darkRingColor: 0x1a2638,
      gridColor: 0x182334,
      darkGridColor: 0x121b28,
      roughness: 0.76,
      metalness: 0.04,
      roadMarkOpacity: 0.36,
    }),
    lamps: Object.freeze({
      headEmissive: 4.8,
      tailEmissive: 2.8,
      amberEmissive: 2.6,
      headSpotIntensity: 58.0,
      headSpotDistance: 24,
      headSpotAngle: 0.68,
      tailSpotIntensity: 5.5,
      tailSpotDistance: 7.5,
      beamOpacity: 0.48,
      headGlowOpacity: 0.95,
      tailGlowOpacity: 0.88,
      taxiRoofGlow: 2.6,
    }),
  }),
});

export const VEHICLE_LIGHTING_ORDER = Object.freeze(['studio', 'daylight', 'dusk', 'night']);

export function resolveVehicleLightingPreset(id) {
  const key = String(id || '').trim().toLowerCase();
  return VEHICLE_LIGHTING_PRESETS[key] || VEHICLE_LIGHTING_PRESETS[DEFAULT_LIGHTING_PRESET];
}

/**
 * Convert azimuth (0 deg = +X right, 90 deg = +Z rear, 270 deg = -Z front)
 * and elevation into a unit direction vector pointing FROM origin TOWARD the key light.
 */
export function computeKeyLightDirection(azimuthDeg, elevationDeg) {
  const az = ((Number(azimuthDeg) || 0) * Math.PI) / 180;
  const el = (Math.max(4, Math.min(86, Number(elevationDeg) || 35)) * Math.PI) / 180;
  const cosEl = Math.cos(el);
  return {
    x: Math.cos(az) * cosEl,
    y: Math.sin(el),
    z: Math.sin(az) * cosEl,
  };
}

/**
 * Compute a tight texel-snapped directional shadow frustum around the current vehicle
 * bounding box so both a 1.8 m bicycle and a 10.5 m city bus receive crisp PCF shadows.
 */
export function computeVehicleShadowFrustum(bounds, lightDir, opts = {}) {
  const min = bounds?.min || { x: -1.1, y: 0, z: -2.5 };
  const max = bounds?.max || { x: 1.1, y: 1.6, z: 2.5 };
  const mapSize = Math.max(512, Number(opts.mapSize) || 2048);
  const distance = Math.max(12, Number(opts.distance) || 22);

  const cx = (min.x + max.x) * 0.5;
  const cy = Math.max(0.25, (min.y + max.y) * 0.5);
  const cz = (min.z + max.z) * 0.5;

  const dx = Math.max(0.8, max.x - min.x);
  const dy = Math.max(0.8, max.y - min.y);
  const dz = Math.max(1.2, max.z - min.z);
  const radius = Math.max(2.2, Math.hypot(dx, dy, dz) * 0.56 + 1.1);

  const len = Math.hypot(lightDir.x, lightDir.y, lightDir.z) || 1;
  const lx = lightDir.x / len;
  const ly = lightDir.y / len;
  const lz = lightDir.z / len;

  // Snap frustum half-extent to a crisp margin and scale normalBias gently with vehicle span.
  const worldUnitsPerTexel = (radius * 2) / mapSize;
  const half = Math.ceil(radius / Math.max(1e-4, worldUnitsPerTexel)) * worldUnitsPerTexel;

  return {
    target: { x: cx, y: cy * 0.65, z: cz },
    position: {
      x: cx + lx * distance,
      y: cy * 0.65 + ly * distance,
      z: cz + lz * distance,
    },
    left: -half,
    right: half,
    top: half,
    bottom: -half,
    near: Math.max(1.0, distance - half * 2.2),
    far: distance + half * 2.6,
    normalBias: Math.min(0.022, Math.max(0.006, radius * 0.0028)),
  };
}

/**
 * Determine shadow cast/receive flags for a vehicle mesh.
 * Beam cones and guide overlays never cast shadows; solid bodywork, wheels,
 * and tinted vehicle glazing cast and receive crisp studio shadows.
 */
export function classifyVehicleMeshShadow(mesh) {
  const name = String(mesh?.name || '').toLowerCase();
  if (name.includes('beam') || name.includes('guide') || name.includes('glow')) {
    return { castShadow: false, receiveShadow: false };
  }
  const mat = Array.isArray(mesh?.material) ? mesh.material[0] : mesh?.material;
  const matName = String(mat?.name || '').toLowerCase();
  if (matName === 'lamp' || matName === 'tail') {
    return { castShadow: false, receiveShadow: true };
  }
  return { castShadow: true, receiveShadow: true };
}

/**
 * On sedan & SUV Blender models, the `amber` slot colors the brake calipers inside the wheels.
 * On box-truck models, the `amber` slot is also shared by the painted yellow steel side
 * underride guard rail. Keep those non-lamp metal parts non-emissive at dusk/night.
 */
export function vehicleAmberIsBrakeCaliper(variant) {
  const v = String(variant || '');
  return v === 'sedan' || v === 'sedan-red' || v === 'suv' || v === 'suv-blue';
}

export function vehicleAmberIsNonEmissive(variant) {
  const v = String(variant || '');
  return vehicleAmberIsBrakeCaliper(v) || v === 'box-truck' || v === 'box-truck-orange';
}

export function vehicleLampClass(variant) {
  const v = String(variant || '');
  if (v.startsWith('bicycle')) return 'bicycle';
  if (v.startsWith('moped')) return 'moped';
  if (v === 'taxi' || v === 'taxi-yellow') return 'taxi';
  if (v.startsWith('bus-') || v.startsWith('box-truck') || v.startsWith('flatbed') || v === 'mixer') return 'heavy';
  return 'car';
}

/**
 * Build the 3D headlamp SpotLight, volumetric beam cone, taillight ground-glow SpotLight,
 * and optional taxi roof lightbox glow specification in normalized Y-up vehicle space
 * (where +Y is up and -Z is forward, matching both Ultra and rotated Game LOD GLBs).
 *
 * `measured` optionally carries exact vertex-extracted centroids from the loaded GLB:
 *   { headLeft, headRight, headCenter, tailLeft, tailRight, tailCenter }
 */
export function computeVehicleLampRig(bounds, variant, measured = null) {
  const min = bounds?.min || { x: -1.0, y: 0, z: -2.4 };
  const max = bounds?.max || { x: 1.0, y: 1.5, z: 2.4 };
  const sx = Math.max(0.3, max.x - min.x);
  const sy = Math.max(0.6, max.y - min.y);
  const sz = Math.max(1.2, max.z - min.z);
  const cx = (min.x + max.x) * 0.5;
  const frontZ = min.z;
  const rearZ = max.z;
  const lampClass = vehicleLampClass(variant);
  if (lampClass === 'bicycle') {
    return {
      lampClass,
      hasLamps: false,
      headSpots: [],
      beams: [],
      headGlows: [],
      tailSpots: [],
      tailGlows: [],
      taxiRoofGlow: null,
    };
  }
  const isSingle = lampClass === 'moped';

  const intensityScale = lampClass === 'moped'
    ? 0.65
    : lampClass === 'heavy'
      ? 1.25
      : 1.0;

  const beamLength = lampClass === 'moped'
    ? 3.8
    : lampClass === 'heavy'
      ? 6.4
      : 5.0;

  const nearRadius = lampClass === 'moped' ? 0.08 : 0.13;
  const farRadius = lampClass === 'moped' ? 0.68 : 0.98;

  // Determine headlamp origin points (front of vehicle faces -Z)
  let headOrigins = [];
  if (isSingle) {
    const p = measured?.headCenter || {
      x: cx,
      y: min.y + Math.min(0.88, sy * 0.62),
      z: frontZ + sz * 0.06,
    };
    headOrigins = [{ x: p.x, y: p.y, z: p.z - 0.04 }];
  } else if (measured?.headLeft && measured?.headRight) {
    headOrigins = [
      { x: measured.headLeft.x, y: measured.headLeft.y, z: measured.headLeft.z - 0.04 },
      { x: measured.headRight.x, y: measured.headRight.y, z: measured.headRight.z - 0.04 },
    ];
  } else {
    const offsetX = Math.max(0.28, sx * 0.34);
    const lampY = min.y + Math.min(0.92, Math.max(0.58, sy * 0.46));
    headOrigins = [
      { x: cx - offsetX, y: lampY, z: frontZ - 0.04 },
      { x: cx + offsetX, y: lampY, z: frontZ - 0.04 },
    ];
  }

  const throwDist = lampClass === 'moped' ? 4.4 : lampClass === 'heavy' ? 7.2 : 5.6;
  const headSpots = headOrigins.map(o => ({
    position: { x: o.x, y: o.y, z: o.z },
    target: { x: o.x * 0.88, y: 0.0, z: o.z - throwDist },
    intensityScale: isSingle ? intensityScale : intensityScale * 0.65,
    distanceScale: lampClass === 'moped' ? 0.68 : 1.0,
    angleScale: lampClass === 'moped' ? 0.90 : 1.0,
  }));

  const beams = headOrigins.map(o => ({
    position: { x: o.x, y: o.y, z: o.z },
    length: beamLength,
    nearRadius,
    farRadius,
    pitchDownRad: lampClass === 'heavy' ? 0.13 : 0.12,
    opacityScale: lampClass === 'moped' ? 0.8 : 1.0,
  }));

  const headGlowW = lampClass === 'moped' ? 0.44 : lampClass === 'heavy' ? 0.78 : 0.68;
  const headGlowH = lampClass === 'moped' ? 0.34 : lampClass === 'heavy' ? 0.52 : 0.42;
  const headGlows = headOrigins.map(o => ({
    position: {
      x: o.x + (Math.abs(o.x) > 0.1 ? Math.sign(o.x) * 0.035 : 0),
      y: o.y,
      z: o.z - 0.055,
    },
    scaleX: headGlowW,
    scaleY: headGlowH,
    opacityScale: lampClass === 'moped' ? 0.85 : 1.0,
  }));

  // Rear crimson taillight ground glow (aimed outward toward +Z so it never leaks inside)
  let tailOrigins = [];
  if (isSingle) {
    const tp = measured?.tailCenter || {
      x: cx,
      y: min.y + Math.min(0.75, sy * 0.48),
      z: rearZ,
    };
    tailOrigins = [{ x: tp.x, y: tp.y, z: tp.z + 0.05 }];
  } else if (measured?.tailLeft && measured?.tailRight) {
    tailOrigins = [
      { x: measured.tailLeft.x, y: measured.tailLeft.y, z: measured.tailLeft.z + 0.05 },
      { x: measured.tailRight.x, y: measured.tailRight.y, z: measured.tailRight.z + 0.05 },
    ];
  } else {
    const offsetX = Math.max(0.28, sx * 0.34);
    const tailY = min.y + Math.min(0.95, Math.max(0.55, sy * 0.48));
    tailOrigins = [
      { x: cx - offsetX, y: tailY, z: rearZ + 0.05 },
      { x: cx + offsetX, y: tailY, z: rearZ + 0.05 },
    ];
  }

  const tailThrow = lampClass === 'moped' ? 2.05 : 2.15;
  const tailSpots = tailOrigins.map(o => ({
    position: { x: o.x, y: o.y, z: o.z },
    target: { x: o.x, y: 0.0, z: o.z + tailThrow },
    intensityScale: lampClass === 'moped' ? 0.48 : 0.58,
    distanceScale: lampClass === 'moped' ? 0.68 : 1.0,
  }));

  const tailGlowW = lampClass === 'moped' ? 0.38 : lampClass === 'heavy' ? 0.58 : 0.64;
  const tailGlowH = lampClass === 'moped' ? 0.28 : lampClass === 'heavy' ? 0.44 : 0.30;
  const tailGlows = tailOrigins.map(o => ({
    position: {
      x: o.x + (Math.abs(o.x) > 0.1 ? Math.sign(o.x) * 0.025 : 0),
      y: o.y,
      z: o.z + 0.045,
    },
    scaleX: tailGlowW,
    scaleY: tailGlowH,
    opacityScale: lampClass === 'moped' ? 0.85 : 0.95,
  }));
  if (!isSingle && tailOrigins.length === 2 && lampClass === 'car') {
    tailGlows.push({
      position: {
        x: (tailOrigins[0].x + tailOrigins[1].x) * 0.5,
        y: (tailOrigins[0].y + tailOrigins[1].y) * 0.5,
        z: Math.max(tailOrigins[0].z, tailOrigins[1].z) + 0.055,
      },
      scaleX: Math.max(1.05, Math.abs(tailOrigins[1].x - tailOrigins[0].x) * 0.95),
      scaleY: 0.24,
      opacityScale: 0.68,
    });
  }

  const taxiRoofGlow = lampClass === 'taxi'
    ? {
        position: { x: cx, y: max.y + 0.06, z: (min.z + max.z) * 0.5 - 0.14 },
        distance: 1.65,
        color: 0xfff0c8,
      }
    : null;

  return {
    lampClass,
    hasLamps: true,
    headSpots,
    beams,
    headGlows,
    tailSpots,
    tailGlows,
    taxiRoofGlow,
  };
}
