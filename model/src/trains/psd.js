import * as THREE from 'three';
import { createModelMaterials } from '../../../game/src/render/models/PieceBuilder.ts';
import { buildPsd } from '../../../game/src/render/models/pieces/PsdModel.ts';
import { setDoors } from '../../../game/src/render/models/pieces/TrainModel.ts';
import { batchStaticModule } from '../../../game/src/render/batchStaticModule.ts';
import { batchPlatformDoors, syncTrainDoorBatches } from '../../../game/src/render/trainBatches.ts';
import { applyPsdIndicatorFlash } from '../../../game/src/render/doorWarningLights.ts';
import { CITY_SCREEN_PROFILES } from '../../../game/src/render/trainScreenShared.ts';
import { PSD_WALL_OFFSET } from '../../../game/src/sim/constants.ts';
import { STOCK } from '../../../game/src/sim/stock.ts';
import { psdEndTrim } from '../../../game/src/sim/track.ts';
import { STUDIO_PLATFORM_LENGTH, STUDIO_PLATFORM_LENGTH_6 } from './track.js';

const CABIN_FLOOR_Y = 0.62;
// Lift the PSD sill 6 mm above the studio platform's 0.62 m granite coping and trim
// `psd-threshold` to sit strictly on top of y = 0.620 m so neither its top nor its
// track-side edge can ever intersect or Z-fight the platform coping slab.
const PSD_SILL_LIFT = 0.006;
let sharedPsdMats = null;

function getPsdMaterials() {
  if (!sharedPsdMats) sharedPsdMats = createModelMaterials();
  return sharedPsdMats;
}

export function stockSupportsPsd(stock, assembly, partSlug) {
  if (!stock || stock === 'SHARED' || !STOCK[stock]) return false;
  if (assembly === 'consist' || assembly === 'consist6') return true;
  const slug = String(partSlug || '');
  return slug.endsWith('-cab-lead') || slug.endsWith('-cab-trail') || slug.endsWith('-mid');
}

function resolveCityRouteInfo(city, lineId) {
  const profile = CITY_SCREEN_PROFILES[city] || CITY_SCREEN_PROFILES.guangzhou;
  const route = (profile.lines && profile.lines[lineId]) || profile.defaultRoute;
  const stop = route?.stops?.[1] || route?.stops?.[0] || { zh: '地铁站', en: 'Metro Station' };
  const fromZh = route?.fromZh || '';
  const toZh = route?.toZh || '';
  return {
    stationName: stop.zh,
    stationNameEn: stop.en,
    fromZh,
    toZh,
  };
}

/**
 * Compute exact Y-up world placement for a 3-car-aligned Platform Screen Door run
 * alongside the Train Studio platform (`-Z` = platform side, `Y = 0.62 m` floor).
 */
export function computeStudioPsdPlacement({ stock, assembly = 'consist', partSlug = '' }) {
  const spec = STOCK[stock] || STOCK.A;
  const cars = assembly === 'consist6' ? 6 : 3;
  const line = { stock: spec.cls, cars, modelScale: 1 };
  const trackW = cars === 6 ? STUDIO_PLATFORM_LENGTH_6 : STUDIO_PLATFORM_LENGTH;
  // Trim the PSD ends behind the outer passenger doors (same rule as in-game
  // `psdEndTrim`) so cab crew doors remain unobstructed for the driver sequence.
  const trim = psdEndTrim(line, trackW);
  const psdW = Math.max(8, trackW - 2 * trim);

  // Align single-module cab-lead / cab-trail with their corresponding end of the
  // 3-car consist so every passenger doorway matches the PSD opening to < 1 mm.
  let shiftX = 0;
  if (assembly === 'single') {
    if (String(partSlug).endsWith('-cab-lead')) shiftX = -spec.length;
    else if (String(partSlug).endsWith('-cab-trail')) shiftX = spec.length;
  }

  // The studio platform granite coping spans z = -(width/2 + 0.12) .. -(width/2 + 0.62).
  // The PSD threshold sill reaches +0.20 m (full) / +0.16 m (half) toward the train from
  // yWall. Seating yWall at -(width/2 + 0.34) (0.36 on Type D) keeps `psd-threshold`'s
  // track-side face >= 20 mm strictly behind the coping front face (zero vertical face
  // Z-fighting) while staying >= 80 mm clear of plugged-open train doors.
  const wallSetback = spec.cls === 'D' ? 0.36 : 0.34;
  const wallWorldZ = -(spec.width * 0.5 + wallSetback);

  return {
    stock: spec.cls,
    cars,
    trackW,
    trim,
    psdW,
    shiftX,
    wallWorldZ,
    floorWorldY: CABIN_FLOOR_Y,
  };
}

/**
 * Build a live, batched, Y-up Platform Screen Door run for `/studio/trains.html`.
 * Returns `{ root, psdGroup, indicatorMat, placement, dispose }` or `null`.
 */
export function buildStudioPsd({
  mode = 'none',
  stock = 'A',
  assembly = 'consist',
  partSlug = '',
  city = 'guangzhou',
  lineId = '1',
  liveryHex = '#edcf3b',
  batch = true,
} = {}) {
  if (mode !== 'full' && mode !== 'half') return null;
  if (!stockSupportsPsd(stock, assembly, partSlug)) return null;

  const placement = computeStudioPsdPlacement({ stock, assembly, partSlug });
  const mats = getPsdMaterials();
  const routeInfo = resolveCityRouteInfo(city, lineId);
  const owned = [];

  const trackMod = {
    id: 'studio-track',
    type: 'track',
    x: -placement.trackW / 2,
    y: 0,
    z: 0,
    rot: 0,
    w: placement.trackW,
    d: 3,
    cfg: { line: lineId, dir: 'up' },
  };
  const edgeMod = {
    id: 'studio-psd',
    type: 'platform-edge',
    x: -placement.psdW / 2,
    y: 0,
    z: 0,
    rot: 0,
    w: placement.psdW,
    d: 1,
    cfg: {
      side: 'left',
      psd: mode,
      line: lineId,
      dir: 'up',
      from: trackMod.id,
    },
  };
  const line = {
    id: lineId,
    name: `${lineId}号线`,
    colour: liveryHex || '#edcf3b',
    stock: placement.stock,
    cars: placement.cars || 3,
    modelScale: 1,
    psd: mode,
    dir: 'up',
    from: routeInfo.fromZh,
    to: routeInfo.toZh,
  };
  const data = {
    name: routeInfo.stationName,
    nameEn: routeInfo.stationNameEn,
    cityStyle: city,
    cells: [],
    lines: [line],
    modules: [trackMod, edgeMod],
  };

  const ctx = {
    mats,
    data,
    preview: false,
    detail: 'high',
    trackCells: new Set(),
    finish: () => mats.concrete,
    owned,
  };

  const psdGroup = buildPsd(ctx, edgeMod);
  // Remove the below-floor concrete foundation (track.js owns the platform wall),
  // seat `psd-threshold` strictly on top of the 0.62 m coping (`y = 0.620..0.626`),
  // and keep the painted yellow safety line seated cleanly on the 0.62 m coping.
  const toRemove = [];
  psdGroup.traverse(o => {
    if (!o.isMesh) return;
    if (o.name === 'psd-concrete-foundation') toRemove.push(o);
    else if (o.name === 'psd-threshold') {
      // Compress the 20 mm below-sill slab into a 6 mm flush threshold plate
      // resting strictly on top of y = 0.620 m (zero penetration into coping).
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      if (bb) {
        const maxZ = bb.max.z;
        const h = maxZ - bb.min.z;
        if (h > 1e-4) {
          const s = PSD_SILL_LIFT / h;
          o.geometry.translate(0, 0, -maxZ);
          o.geometry.scale(1, 1, s);
          o.geometry.translate(0, 0, maxZ);
          o.geometry.computeBoundingBox();
          o.geometry.computeBoundingSphere();
        }
      }
    } else if (o.name === 'platform-yellow-line') o.position.z -= PSD_SILL_LIFT - 0.0005;
  });
  for (const m of toRemove) {
    m.parent?.remove(m);
    m.geometry?.dispose?.();
  }

  // Center the run at local X = 0 and clear the +0.5 cell offset on Y so yWall
  // sits at exact local y = -PSD_WALL_OFFSET (which maps to z = +PSD_WALL_OFFSET after rotX(-pi/2)).
  const cx = -0.5 + placement.psdW * 0.5;
  psdGroup.position.set(-cx, 0, 0);
  psdGroup.rotation.set(0, 0, 0);

  if (batch) {
    batchStaticModule(psdGroup, 'platform-edge');
    batchPlatformDoors(psdGroup);
  }

  const root = new THREE.Group();
  root.name = 'StudioPsdRun';
  root.rotation.x = -Math.PI / 2;
  // After rotX(-pi/2): (x, y, z)_zup -> (x, z, -y)_yup.
  // Floor z0=1 maps to y=+1 -> lift by PSD_SILL_LIFT so psd-threshold sits +3 mm
  // proud of the 0.62 m platform coping without coplanar Z-fighting.
  // Wall yWall=-PSD_WALL_OFFSET maps to z=+PSD_WALL_OFFSET -> root.position.z = wallWorldZ - PSD_WALL_OFFSET.
  root.position.set(
    placement.shiftX,
    placement.floorWorldY - 1.0 + PSD_SILL_LIFT,
    placement.wallWorldZ - PSD_WALL_OFFSET,
  );
  root.add(psdGroup);
  root.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const isTransparent = mats.every(m => !m || m.transparent || (typeof m.opacity === 'number' && m.opacity < 0.92));
    const isFlatMark = o.name === 'platform-yellow-line';
    o.castShadow = !isTransparent && !isFlatMark;
    o.receiveShadow = !isTransparent;
  });
  root.updateMatrixWorld(true);

  const indicatorMat = psdGroup.userData.psdIndicatorMat || null;

  function setPose(phase) {
    const p = Math.max(0, Math.min(1, Number(phase) || 0));
    setDoors(psdGroup, p);
    syncTrainDoorBatches(psdGroup);
  }

  function setWarning(warnMode, timeS) {
    if (indicatorMat) applyPsdIndicatorFlash(indicatorMat, warnMode, timeS);
  }

  function dispose() {
    const disposedGeos = new Set();
    psdGroup.traverse(o => {
      if (o.isMesh && o.geometry && !disposedGeos.has(o.geometry)) {
        disposedGeos.add(o.geometry);
        o.geometry.dispose();
      }
    });
    for (const m of owned) {
      if (m.map) m.map.dispose();
      m.dispose?.();
    }
    owned.length = 0;
  }

  return { root, psdGroup, indicatorMat, placement, setPose, setWarning, dispose };
}
