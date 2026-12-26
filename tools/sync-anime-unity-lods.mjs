#!/usr/bin/env node
// Stages the meshopt-decimated Balanced & Low anime mesh packs from
// `game/public/anime-crowd/` into `unity/Assets/StationDesigner/Resources/AnimePeople/Lods/`
// along with a compact line-based `lod-index.txt` (zero JSON dependency in Metro.View).
//
// Usage:
//   node tools/sync-anime-unity-lods.mjs

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC_CROWD = resolve(ROOT, 'game', 'public', 'anime-crowd');
const SRC_META = resolve(ROOT, 'game', 'src', 'assets', 'anime-crowd-meta.ts');
const OUT_DIR = resolve(ROOT, 'unity', 'Assets', 'StationDesigner', 'Resources', 'AnimePeople', 'Lods');

mkdirSync(OUT_DIR, { recursive: true });

const files = [
  ['meshes-low-crowd.bin', 'low-crowd.bytes'],
  ['meshes-low-hairs.bin', 'low-hairs.bytes'],
  ['meshes-low-staff.bin', 'low-staff.bytes'],
  ['meshes-balanced-crowd.bin', 'balanced-crowd.bytes'],
  ['meshes-balanced-hairs.bin', 'balanced-hairs.bytes'],
  ['meshes-balanced-staff.bin', 'balanced-staff.bytes'],
];

for (const [src, dst] of files) {
  copyFileSync(resolve(SRC_CROWD, src), resolve(OUT_DIR, dst));
}

const metaSrc = readFileSync(SRC_META, 'utf8');
const metaJsonStr = metaSrc.replace(/^[\s\S]*?=\s*/, '').replace(/;\s*$/, '');
const meta = JSON.parse(JSON.parse(metaJsonStr));

const lines = ['# AnimePeople LOD index (O=outfit, H=hair, B=bag, S=staff)'];
for (let i = 0; i < meta.outfits.length; i++) {
  const o = meta.outfits[i];
  lines.push(`O|${o.bodyIndex}|${o.outfitId}|${i}`);
}
for (let i = 0; i < meta.hairs.length; i++) {
  const h = meta.hairs[i];
  lines.push(`H|${h.bodyIndex}|${h.cutIndex}|${h.hatCompressed ? 1 : 0}|${i}`);
}
for (let i = 0; i < meta.bagMeshes.length; i++) {
  const b = meta.bagMeshes[i];
  lines.push(`B|${b.bodyIndex}|${b.bagId}|${i}`);
}
for (const [city, roles] of Object.entries(meta.staffCities)) {
  for (const [roleKey, entry] of Object.entries(roles)) {
    if (entry.woman && typeof entry.woman.meshIndex === 'number') {
      lines.push(`S|${city}|0|${roleKey}|${entry.woman.meshIndex}`);
    }
    if (entry.man && typeof entry.man.meshIndex === 'number') {
      lines.push(`S|${city}|1|${roleKey}|${entry.man.meshIndex}`);
    }
  }
}

writeFileSync(resolve(OUT_DIR, 'lod-index.txt'), lines.join('\n') + '\n', 'utf8');
console.log(`[sync-anime-unity-lods] Staged ${files.length} binary packs + lod-index.txt (${lines.length - 1} entries) -> ${OUT_DIR}`);
