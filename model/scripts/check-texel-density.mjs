// Texel density audit for shipped (or staged) outfit meshes.
// usage: node model/scripts/check-texel-density.mjs [--staged] [--min 900] [outfitId ...]
//
// A garment whose UV island is squeezed into a short atlas strip renders its
// stripes, folds and patches blurred and stair-stepped, and any pose stretch
// makes it worse. For every triangle this measures atlas pixels per metre
// along its weakest direction (the smaller singular value of the UV-to-bind
// map on a 2048 px atlas), then reports the area-weighted median per region:
//   torso (hips/chest), arms (arm bones), legs (thigh/leg/foot bones).
// Regions under --min px/m (default 900) are listed; exit code 1 if any.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseAnimeMeshBinary } from '../src/anime-people/loader.js';

const base = resolve(import.meta.dirname, '../public/anime-people');
const stage = resolve(import.meta.dirname, '../../.preview/blender-anime');
const staged = process.argv.includes('--staged');
const minIdx = process.argv.indexOf('--min');
const MIN = minIdx > 0 ? Number(process.argv[minIdx + 1]) : 900;
const wanted = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--min');
const ATLAS = 2048;

function variants() {
  if (staged) {
    const m = JSON.parse(readFileSync(resolve(stage, 'manifest.json')));
    return Object.entries(m.outfits).flatMap(([id, o]) =>
      Object.entries(o.variants).map(([body, v]) => ({ id, body, path: resolve(stage, v.mesh) })));
  }
  const m = JSON.parse(readFileSync(resolve(base, 'manifest.json')));
  return m.outfitMeshes.map(o => ({ id: o.outfitId, body: o.body, path: resolve(base, o.mesh) }));
}

const region = b => (b <= 1 || b === 20 || b === 21) ? 'torso' : (b >= 11 && b <= 18) ? 'arms' : (b >= 5 && b <= 10) ? 'legs' : null;

function median(samples) {
  if (!samples.length) return 0;
  samples.sort((a, b) => a[0] - b[0]);
  const total = samples.reduce((s, x) => s + x[1], 0);
  let acc = 0;
  for (const [v, w] of samples) { acc += w; if (acc >= total / 2) return v; }
  return samples.at(-1)[0];
}

const rows = [];
let low = 0;
for (const v of variants()) {
  if (wanted.length && !wanted.includes(v.id)) continue;
  const geo = parseAnimeMeshBinary(new Uint8Array(readFileSync(v.path)).buffer);
  const pos = geo.attributes.position.array, uv = geo.attributes.uv.array, skin = geo.attributes.skinIndex;
  const idx = geo.index.array;
  const acc = { torso: [], arms: [], legs: [] };
  for (let t = 0; t < idx.length; t += 3) {
    const [i, j, k] = [idx[t], idx[t + 1], idx[t + 2]];
    const r = region(skin.getX(i));
    if (!r || r !== region(skin.getX(j)) || r !== region(skin.getX(k))) continue;
    // The left half of every outfit atlas is the mannequin (skin, face,
    // hands): flat colour, so its density does not matter.
    if (uv[2 * i] < 0.5 || uv[2 * j] < 0.5 || uv[2 * k] < 0.5) continue;
    // 3D edges and UV edges (pixels).
    const ax = pos[3 * j] - pos[3 * i], ay = pos[3 * j + 1] - pos[3 * i + 1], az = pos[3 * j + 2] - pos[3 * i + 2];
    const bx = pos[3 * k] - pos[3 * i], by = pos[3 * k + 1] - pos[3 * i + 1], bz = pos[3 * k + 2] - pos[3 * i + 2];
    const du1 = (uv[2 * j] - uv[2 * i]) * ATLAS, dv1 = (uv[2 * j + 1] - uv[2 * i + 1]) * ATLAS;
    const du2 = (uv[2 * k] - uv[2 * i]) * ATLAS, dv2 = (uv[2 * k + 1] - uv[2 * i + 1]) * ATLAS;
    const L = Math.hypot(ax, ay, az);
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const A2 = Math.hypot(cx, cy, cz);
    if (L < 1e-6 || A2 < 1e-9 || Math.abs(du1 * dv2 - du2 * dv1) < 1e-6) continue;
    // Bind triangle in its own plane: e1 = (L, 0), e2 = (x2, y2).
    const x2 = (ax * bx + ay * by + az * bz) / L, y2 = A2 / L;
    // Map M from metres to pixels: M * [L x2; 0 y2] = [du1 du2; dv1 dv2].
    const m00 = du1 / L, m10 = dv1 / L;
    const m01 = (du2 - m00 * x2) / y2, m11 = (dv2 - m10 * x2) / y2;
    const E = m00 * m00 + m10 * m10, F = m00 * m01 + m10 * m11, G = m01 * m01 + m11 * m11;
    const tr = 0.5 * (E + G), d = Math.sqrt(Math.max(0, 0.25 * (E - G) ** 2 + F * F));
    const weak = Math.sqrt(Math.max(0, tr - d));
    // Flat colour swatches (bare legs, linings) map whole panels to a few
    // pixels on purpose; they carry no pattern to blur.
    if (Math.sqrt(tr + d) < 120) continue;
    acc[r].push([weak, A2]);
  }
  const row = { id: v.id, body: v.body };
  for (const r of ['torso', 'arms', 'legs']) row[r] = Math.round(median(acc[r]));
  const bad = ['torso', 'arms', 'legs'].filter(r => row[r] && row[r] < MIN);
  row.low = bad.join(',');
  if (bad.length) low++;
  rows.push(row);
}
rows.sort((a, b) => (a.legs || 1e9) - (b.legs || 1e9));
console.table(rows);
console.log({ variants: rows.length, belowMin: low, min: MIN });
if (low) process.exitCode = 1;
