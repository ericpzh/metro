#!/usr/bin/env node
// Prepares `.preview/blender-anime/promote-manifest.json` and generates the 40
// sculpted soft-fabric modular bag ANPM meshes (`bags/<bodyKey>/<bagId>.mesh.bin`)
// so Unity's `AnimePeopleLibraryBuilder.cs` can bake the complete Blender 5.3
// character library (80 hairs + 20 hair ink atlases, 40 sculpted bags, 112 outfits,
// 168 city/role staff uniforms) directly into `Generated/AnimePeople/` and
// `Resources/AnimePeople/`.
//
// Usage:
//   node tools/promote-blender-anime.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as T from '../model/node_modules/three/build/three.module.js';
import { ANIME_MESH_MAGIC, parseAnimeMeshBinary } from '../model/src/anime-people/loader.js';
import { fitBagGeometryToOutfit } from '../model/src/anime-people/bag-fit.js';
import {
  ADULT_ONLY_OUTFITS,
  STAGING_MANIFEST_PATH,
  STAGING_ROOT,
  MODEL_PUBLIC_ROOT,
} from './blender-anime/catalog.mjs';

const BODY_ORDER = ['woman', 'man', 'boy', 'girl'];
const BAGS = [
  'daypack', 'hiking',
  'shoulder-left', 'shoulder-right',
  'crossbody-left', 'crossbody-right',
  'handbag-left', 'handbag-right',
  'purse-left', 'purse-right',
];

function writeAnpmV1(geo, outPath) {
  const pos = geo.getAttribute('position').array;
  const nrm = geo.getAttribute('normal').array;
  const uv0 = geo.getAttribute('uv').array;
  const uv1 = geo.getAttribute('uv1').array;
  const si = geo.getAttribute('skinIndex').array;
  const sw = geo.getAttribute('skinWeight').array;
  const idx = geo.getIndex().array;
  const vCount = geo.getAttribute('position').count;
  const iCount = idx.length;

  for (let i = 0; i < pos.length; i++) {
    if (!Number.isFinite(pos[i])) throw new Error(`Non-finite vertex in ${outPath}`);
  }
  for (let i = 0; i < idx.length; i++) {
    if (idx[i] >= vCount) throw new Error(`Index ${idx[i]} >= ${vCount} in ${outPath}`);
  }

  const totalBytes = 16 + vCount * (12 + 12 + 8 + 8 + 4 + 16) + iCount * 4;
  const outBuf = new ArrayBuffer(totalBytes);
  const view = new DataView(outBuf);
  view.setUint32(0, ANIME_MESH_MAGIC, true);
  view.setUint32(4, 1, true);
  view.setUint32(8, vCount, true);
  view.setUint32(12, iCount, true);

  let off = 16;
  new Float32Array(outBuf, off, vCount * 3).set(pos); off += vCount * 12;
  new Float32Array(outBuf, off, vCount * 3).set(nrm); off += vCount * 12;
  new Float32Array(outBuf, off, vCount * 2).set(uv0); off += vCount * 8;
  new Float32Array(outBuf, off, vCount * 2).set(uv1); off += vCount * 8;
  const siBytes = new Uint8Array(outBuf, off, vCount * 4);
  for (let i = 0; i < vCount * 4; i++) siBytes[i] = si[i];
  off += vCount * 4;
  new Float32Array(outBuf, off, vCount * 4).set(sw); off += vCount * 16;
  new Uint32Array(outBuf, off, iCount).set(idx);

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, Buffer.from(outBuf));
  return { vertices: vCount, triangles: iCount / 3 };
}

function assertExists(rel) {
  const abs = resolve(STAGING_ROOT, rel);
  if (!existsSync(abs)) throw new Error(`Missing staged Blender asset: ${rel} (${abs})`);
  return rel.replaceAll('\\', '/');
}

if (!existsSync(STAGING_MANIFEST_PATH)) {
  throw new Error(`Missing ${STAGING_MANIFEST_PATH}. Export Blender candidates first.`);
}
const staging = JSON.parse(readFileSync(STAGING_MANIFEST_PATH, 'utf8'));
const baseManifest = JSON.parse(readFileSync(resolve(MODEL_PUBLIC_ROOT, 'manifest.json'), 'utf8'));

// 1. Collect all 80 Blender hairs + 20 per-hair 2048x2048 ink-line atlases
const hairs = [];
const hairAtlases = {};
for (const body of BODY_ORDER) {
  const isMale = body === 'man' || body === 'boy';
  const prefix = isMale ? 'M' : 'F';
  for (let cut = 0; cut < 10; cut++) {
    const code = `${prefix}${String(cut + 1).padStart(2, '0')}`;
    const entry = staging.hairs?.[code];
    if (!entry) throw new Error(`Missing staged Blender hair ${code}`);
    for (const hat of [false, true]) {
      const key = hat ? `${body}-hat` : body;
      const variant = entry.variants?.[key];
      if (!variant) throw new Error(`Missing staged hair variant ${code}/${key}`);
      const meshRel = assertExists(variant.mesh);
      const atlasRel = variant.atlas ? assertExists(variant.atlas)
        : (entry.atlas ? assertExists(entry.atlas) : null);
      if (atlasRel && !hairAtlases[code]) hairAtlases[code] = atlasRel;
      hairs.push({
        body,
        cutIndex: cut,
        code,
        hatCompressed: hat,
        mesh: meshRel,
        atlas: atlasRel,
      });
    }
  }
}

// 2. Synthesize 40 sculpted soft-fabric bags fitted cleanly to each body's canonical Blender commuter silhouette
const bags = [];
for (const body of BODY_ORDER) {
  const bodyDef = baseManifest.bodies.find(b => b.key === body);
  if (!bodyDef) throw new Error(`Missing body ${body} in base manifest`);

  // Use Blender 'commuter' outfit (medium-ease everyday jacket+trousers) as the balanced reference shell
  const refVariant = staging.outfits?.commuter?.variants?.[body];
  if (!refVariant) throw new Error(`Missing staged Blender commuter/${body} reference outfit`);
  const refBuf = readFileSync(resolve(STAGING_ROOT, refVariant.mesh));
  const bodyGeo = parseAnimeMeshBinary(refBuf.buffer.slice(refBuf.byteOffset, refBuf.byteOffset + refBuf.byteLength));

  const bones = bodyDef.bones.map(b => {
    const bn = new T.Bone();
    bn.name = b.name;
    bn.position.set(b.pos[0], b.pos[1], b.pos[2]);
    return bn;
  });
  const bindPositions = bodyDef.bones.map(b => new T.Vector3(b.pos[0], b.pos[1], b.pos[2]));
  for (let i = 0; i < bodyDef.bones.length; i++) {
    if (bodyDef.bones[i].parent >= 0) bones[bodyDef.bones[i].parent].add(bones[i]);
  }

  for (const bagId of BAGS) {
    const baseBagEntry = baseManifest.bagMeshes.find(b => b.body === body && b.bagId === bagId);
    if (!baseBagEntry) throw new Error(`Missing legacy bag ${body}/${bagId} in base manifest`);
    const baseBagBuf = readFileSync(resolve(MODEL_PUBLIC_ROOT, baseBagEntry.mesh));
    const baseBagGeo = parseAnimeMeshBinary(
      baseBagBuf.buffer.slice(baseBagBuf.byteOffset, baseBagBuf.byteOffset + baseBagBuf.byteLength)
    );

    const fitted = fitBagGeometryToOutfit(baseBagGeo, bodyGeo, bagId, bones, bindPositions);
    const rel = `bags/${body}/${bagId}.mesh.bin`;
    const stats = writeAnpmV1(fitted, resolve(STAGING_ROOT, rel));
    fitted.dispose();
    baseBagGeo.dispose();

    bags.push({
      body,
      bagId,
      mesh: rel,
      vertices: stats.vertices,
      triangles: stats.triangles,
    });
  }
  bodyGeo.dispose();
}

// 3. Collect all 112 passenger outfits (35 designs, respecting adult-only suits & Phase 2 unisex swaps)
const outfits = [];
for (const [outfitId, entry] of Object.entries(staging.outfits ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
  const adultOnly = ADULT_ONLY_OUTFITS.has(outfitId);
  for (const body of BODY_ORDER) {
    if (adultOnly && (body === 'boy' || body === 'girl')) continue;
    const variant = entry.variants?.[body];
    if (!variant) continue;
    outfits.push({
      body,
      outfitId,
      mesh: assertExists(variant.mesh),
      atlas: assertExists(variant.atlas),
      hasSeatedDrape: Boolean(variant.hasSeatedDrape),
    });
  }
}

// 4. Collect all 168 staff uniforms (12 cities x 7 roles x 2 adult bodies)
const staff = [];
for (const [id, entry] of Object.entries(staging.staff ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
  for (const body of ['woman', 'man']) {
    const variant = entry.variants?.[body];
    if (!variant) throw new Error(`Missing staged staff variant ${id}/${body}`);
    staff.push({
      city: entry.city,
      role: entry.role,
      body,
      mesh: assertExists(variant.mesh),
      atlas: assertExists(variant.atlas),
    });
  }
}

const promoteManifest = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  sourceUpdatedAt: staging.updatedAt ?? null,
  blenderVersion: staging.blenderVersion ?? null,
  counts: {
    hairs: hairs.length,
    hairAtlases: Object.keys(hairAtlases).length,
    bags: bags.length,
    outfits: outfits.length,
    staff: staff.length,
  },
  hairAtlases,
  hairs,
  bags,
  outfits,
  staff,
};

const outPath = resolve(STAGING_ROOT, 'promote-manifest.json');
writeFileSync(outPath, JSON.stringify(promoteManifest, null, 2) + '\n', 'utf8');
console.log(
  `[promote-blender-anime] Ready -> ${outPath}\n` +
  `  hairs=${hairs.length} (atlases=${Object.keys(hairAtlases).length}), ` +
  `bags=${bags.length}, outfits=${outfits.length}, staff=${staff.length}\n` +
  `  Next: unity command --project-path unity --timeout 300 metro build_anime_people --manifest "${outPath}"`
);
