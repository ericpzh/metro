#!/usr/bin/env node
/**
 * Stage the 16 unique Blender vehicle base models (all 4 LOD tiers: ultra, high,
 * balanced, low), rider texture atlases, and deterministic manifest.json into
 * `model/public/vehicle-models/` for Station Designer Studio (`/studio/vehicles.html`).
 *
 * Usage:
 *   node tools/blender-vehicles/sync-studio-vehicles.mjs
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PARKED_VEHICLES,
  PLATE_STYLE_BY_VARIANT,
  VEHICLE_PAINTS,
  hasVehicleMesh,
  vehicleBody,
} from '../../game/src/sim/parkedVehicles.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const ULTRA_SRC_DIR = resolve(REPO_ROOT, '.preview', 'vehicles');
const GAME_SRC_DIR = resolve(REPO_ROOT, 'game', 'public', 'vehicles');
const OUT_DIR = resolve(REPO_ROOT, 'model', 'public', 'vehicle-models');
const MAX_GLB_BYTES = 25 * 1024 * 1024; // Cloudflare Workers 25 MiB asset limit

const CATEGORIES = [
  { id: 'cars', variants: ['sedan', 'sedan-red', 'suv', 'suv-blue', 'taxi', 'taxi-yellow'] },
  { id: 'vans', variants: ['mpv', 'mpv-black', 'offroad', 'offroad-green', 'minivan', 'minivan-blue'] },
  { id: 'buses', variants: ['bus-orange', 'bus-red', 'bus-mosaic'] },
  { id: 'trucks', variants: ['box-truck', 'box-truck-orange', 'flatbed', 'flatbed-blue', 'mixer'] },
  {
    id: 'cycles',
    variants: [
      'moped', 'moped-yellow', 'moped-rider', 'moped-mint-rider', 'moped-yellow-rider',
      'bicycle', 'bicycle-red', 'bicycle-rider', 'bicycle-yellow-rider', 'bicycle-red-rider',
    ],
  },
];

const CATEGORY_BY_VARIANT = new Map();
for (const cat of CATEGORIES) {
  for (const v of cat.variants) CATEGORY_BY_VARIANT.set(v, cat.id);
}

function parseGlbStats(filePath, upAxis) {
  const buf = readFileSync(filePath);
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`Invalid GLB header: ${filePath}`);
  }
  if (buf.length >= MAX_GLB_BYTES) {
    throw new Error(`GLB exceeds 25 MiB Cloudflare limit (${(buf.length / 1024 / 1024).toFixed(2)} MiB): ${filePath}`);
  }
  const jsonLen = buf.readUInt32LE(12);
  const chunkType = buf.toString('ascii', 16, 20);
  if (chunkType !== 'JSON') {
    throw new Error(`Expected JSON chunk in GLB: ${filePath}`);
  }
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen).replace(/\0+$/, ''));
  const accessors = gltf.accessors || [];
  let triangles = 0;
  let meshes = 0;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  for (const mesh of gltf.meshes || []) {
    for (const prim of mesh.primitives || []) {
      meshes++;
      if (typeof prim.indices === 'number' && accessors[prim.indices]) {
        triangles += Math.floor((accessors[prim.indices].count || 0) / 3);
      } else if (typeof prim.attributes?.POSITION === 'number' && accessors[prim.attributes.POSITION]) {
        triangles += Math.floor((accessors[prim.attributes.POSITION].count || 0) / 3);
      }
      const posAcc = typeof prim.attributes?.POSITION === 'number' ? accessors[prim.attributes.POSITION] : null;
      if (posAcc?.min && posAcc?.max) {
        for (let i = 0; i < 3; i++) {
          if (posAcc.min[i] < min[i]) min[i] = posAcc.min[i];
          if (posAcc.max[i] > max[i]) max[i] = posAcc.max[i];
        }
      }
    }
  }

  const clips = (gltf.animations || []).map(a => a.name).filter(Boolean);
  const materials = [...new Set((gltf.materials || []).map(m => m.name).filter(Boolean))];
  const span = [
    Number.isFinite(min[0]) ? +(max[0] - min[0]).toFixed(3) : 0,
    Number.isFinite(min[1]) ? +(max[1] - min[1]).toFixed(3) : 0,
    Number.isFinite(min[2]) ? +(max[2] - min[2]).toFixed(3) : 0,
  ];
  // Ultra GLBs are Y-up (root basis rotates Z-up children -90° around X; local mesh bounds are still in Z-up).
  // Both Ultra meshes and game meshes store vertices in local Z-up: X=width, Y=length, Z=height.
  const bounds = { width: span[0], length: span[1], height: span[2] };

  return {
    bytes: buf.length,
    triangles,
    meshes,
    upAxis,
    clips,
    materials,
    bounds,
  };
}

function stageVehicles() {
  rmSync(OUT_DIR, { recursive: true, force: true });
  for (const tier of ['ultra', 'high', 'balanced', 'low']) {
    mkdirSync(join(OUT_DIR, tier), { recursive: true });
  }

  const baseBodies = [...new Set(PARKED_VEHICLES.map(v => vehicleBody(v.variant)))];
  const bases = {};
  let totalFiles = 0;
  let totalBytes = 0;
  let maxFileBytes = 0;

  // 1. Copy rider atlases needed by high/balanced/low tiers
  const riderAtlases = {};
  for (const body of baseBodies) {
    if (!body.endsWith('-rider')) continue;
    const src = join(GAME_SRC_DIR, `${body}.png`);
    if (!existsSync(src)) throw new Error(`Missing rider atlas: ${src}`);
    const dst = join(OUT_DIR, `${body}.png`);
    copyFileSync(src, dst);
    const size = statSync(dst).size;
    riderAtlases[body] = `${body}.png`;
    totalFiles++;
    totalBytes += size;
    if (size > maxFileBytes) maxFileBytes = size;
  }

  // 2. Copy all 4 LOD tiers for the 16 unique base bodies
  for (const body of baseBodies) {
    const tierStats = {};
    const availableTiers = [];

    // Ultra (Y-up full-detail GLB with clearcoat, embedded rider atlas, Turntable/Drive clips)
    const ultraSrc = join(ULTRA_SRC_DIR, `${body}.glb`);
    if (!existsSync(ultraSrc)) throw new Error(`Missing Ultra GLB: ${ultraSrc}`);
    const ultraDst = join(OUT_DIR, 'ultra', `${body}.glb`);
    copyFileSync(ultraSrc, ultraDst);
    const ultraInfo = parseGlbStats(ultraDst, 'Y');
    tierStats.ultra = {
      file: `ultra/${body}.glb`,
      ...ultraInfo,
    };
    availableTiers.push('ultra');
    totalFiles++;
    totalBytes += ultraInfo.bytes;
    if (ultraInfo.bytes > maxFileBytes) maxFileBytes = ultraInfo.bytes;

    // Game LOD tiers (Z-up)
    for (const tier of ['high', 'balanced', 'low']) {
      if (!hasVehicleMesh(body, tier)) continue;
      const src = join(GAME_SRC_DIR, tier, `${body}.glb`);
      if (!existsSync(src)) throw new Error(`Missing ${tier} GLB: ${src}`);
      const dst = join(OUT_DIR, tier, `${body}.glb`);
      copyFileSync(src, dst);
      const info = parseGlbStats(dst, 'Z');
      tierStats[tier] = {
        file: `${tier}/${body}.glb`,
        ...info,
      };
      availableTiers.push(tier);
      totalFiles++;
      totalBytes += info.bytes;
      if (info.bytes > maxFileBytes) maxFileBytes = info.bytes;
    }

    // Use high tier bounds (true world-space Z-up bounds) as canonical dimensions
    const dims = tierStats.high?.bounds ?? ultraInfo.bounds;
    bases[body] = {
      body,
      hasRider: body.endsWith('-rider'),
      riderAtlas: riderAtlases[body] || null,
      dimensions: dims,
      tiers: availableTiers,
      tierStats,
    };
  }

  // 3. Build 30-variant catalogue referencing the 16 base models
  const vehicles = PARKED_VEHICLES.map(spec => {
    const body = vehicleBody(spec.variant);
    const base = bases[body];
    const plateStyle = PLATE_STYLE_BY_VARIANT[spec.variant] || null;
    const isBus = spec.variant === 'bus-orange' || spec.variant === 'bus-red' || spec.variant === 'bus-mosaic';
    const isTaxi = spec.variant === 'taxi' || spec.variant === 'taxi-yellow';
    const isCycle = body === 'moped' || body === 'moped-rider' || body === 'bicycle' || body === 'bicycle-rider';
    const isBicycle = body === 'bicycle' || body === 'bicycle-rider';
    return {
      variant: spec.variant,
      body,
      category: CATEGORY_BY_VARIANT.get(spec.variant) || 'cars',
      isBus,
      isTaxi,
      isCycle,
      isBicycle,
      hasLamps: !isBicycle,
      hasRider: base.hasRider,
      riderAtlas: base.riderAtlas,
      plateStyle,
      paintOverride: Boolean(VEHICLE_PAINTS[spec.variant]),
      footprint: { w: spec.w, d: spec.d, height: spec.height },
      dimensions: base.dimensions,
      tiers: base.tiers,
      clips: base.tierStats.ultra.clips,
    };
  });

  const manifest = {
    version: 1,
    assetPrefix: 'vehicle-models',
    defaultVehicle: 'mpv',
    defaultCity: 'guangzhou',
    defaultTier: 'ultra',
    tiers: ['ultra', 'high', 'balanced', 'low'],
    categories: CATEGORIES.map(c => ({ id: c.id, count: c.variants.length })),
    baseCount: baseBodies.length,
    variantCount: vehicles.length,
    bases,
    vehicles,
  };

  const manifestPath = join(OUT_DIR, 'manifest.json');
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  console.log(
    `Staged Studio vehicle assets -> ${OUT_DIR}\n`
    + `  Bases: ${baseBodies.length} · Variants: ${vehicles.length} · Files: ${totalFiles} + manifest.json\n`
    + `  Total: ${(totalBytes / 1024 / 1024).toFixed(2)} MiB · Largest GLB: ${(maxFileBytes / 1024 / 1024).toFixed(2)} MiB (< 25 MiB limit)`,
  );
}

stageVehicles();
