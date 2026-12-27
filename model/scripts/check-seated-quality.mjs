// Seated cloth quality audit. Run after staging (or against shipped meshes with --shipped).
// usage: node model/scripts/check-seated-quality.mjs [--shipped] [--verbose] [--strict] [outfitId ...]
// SEATED_TRACE=arms|panel|lower|crush|flip prints the offending triangles.
//
// The contact checks count crossings only. A seated correction can pass them
// and still tear a seam, smear the atlas or crush a sleeve. For each variant
// this compares the Sit pose after SeatedGarment with the same skeleton pose
// before it, so skinning artefacts the correction did not cause are ignored.
//   tear     welded seam vertices (same bind position) that drift apart.
//   stretch  triangles whose texel scale grows past 1.6x and 15% beyond skinning.
//   crush    triangles squashed below 0.4x and 15% beyond skinning (paper wrists).
//   flip     triangles whose facing reverses relative to plain skinning.
//   float    exterior coat panel vertices left more than 4.5 cm off the legs.
//   skin     lower-body triangles already stretched by skinning alone (knees);
//            informational, the correction cannot fix these.
// Region columns split stretch + crush into panel (skirts, coat tails), lower
// (trousers, hems) and arms (sleeves and hands). Tears always fail; --strict
// also fails on any stretch, crush or float.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3 } from 'three';
import { resolveLabContact } from '../src/anime-people/contact-rig.js';
import { AnimeCharacterRig, parseAnimeMeshBinary } from '../src/anime-people/loader.js';

const base = resolve(import.meta.dirname, '../public/anime-people');
const shipped = process.argv.includes('--shipped');
const verbose = process.argv.includes('--verbose');
const stage = shipped ? base : resolve(import.meta.dirname, '../../.preview/blender-anime');
const manifest = JSON.parse(readFileSync(resolve(base, 'manifest.json')));
const binary = path => new Uint8Array(readFileSync(path)).buffer;
const rig = new AnimeCharacterRig({
  manifest,
  loadManifest: () => manifest,
  loadClipBuffer: body => binary(resolve(base, manifest.bodies.find(b => b.key === body).clipsFile)),
  loadGeometry: path => parseAnimeMeshBinary(binary(resolve(base, path))),
  loadTexture: () => null,
  loadTextureUrl: () => null,
  loadGeometryUrl: path => parseAnimeMeshBinary(binary(resolve(stage, path))),
});

function variants() {
  if (!shipped) {
    const staged = JSON.parse(readFileSync(resolve(stage, 'manifest.json')));
    return Object.entries(staged.outfits).flatMap(([id, o]) =>
      Object.entries(o.variants).map(([body, v]) => ({ id, body, overrides: { outfitMeshUrl: v.mesh, outfitAtlasUrl: v.atlas } })));
  }
  return manifest.outfitMeshes.map(o => ({ id: o.outfitId, body: o.body, overrides: null }));
}

const LIMITS = { tear: 0.0015, stretch: 1.6, crush: 0.4, float: 0.045 };
const a = new Vector3(), b = new Vector3(), c = new Vector3();
const e1 = new Vector3(), e2 = new Vector3(), n = new Vector3(), m = new Vector3();

// Singular values of the map from the bind triangle to the posed triangle.
function singular(P0, P1, i, j, k) {
  e1.subVectors(P0[j], P0[i]); e2.subVectors(P0[k], P0[i]);
  const L = e1.length();
  if (L < 1e-7) return null;
  n.crossVectors(e1, e2);
  const A2 = n.length();
  if (A2 < 1e-10) return null;
  // Orthonormal bind frame: u along e1, v in plane.
  const x1 = L, x2 = e2.dot(e1) / L, y2 = A2 / L;
  const f1 = a.subVectors(P1[j], P1[i]), f2 = b.subVectors(P1[k], P1[i]);
  // Columns of the 3x2 Jacobian.
  const Ju = c.copy(f1).divideScalar(x1);
  const Jv = m.copy(f2).addScaledVector(Ju, -x2).divideScalar(y2);
  const E = Ju.lengthSq(), F = Ju.dot(Jv), G = Jv.lengthSq();
  const t = 0.5 * (E + G), d = Math.sqrt(Math.max(0, 0.25 * (E - G) ** 2 + F * F));
  return [Math.sqrt(t + d), Math.sqrt(Math.max(0, t - d))];
}

function normalOf(P, i, j, k, out) {
  e1.subVectors(P[j], P[i]); e2.subVectors(P[k], P[i]);
  return out.crossVectors(e1, e2);
}

const wanted = process.argv.slice(2).filter(s => !s.startsWith('--'));
const totals = { variants: 0, tear: 0, armDrift: 0, stretch: 0, crush: 0, flip: 0, float: 0, panel: 0, lower: 0, arms: 0, skin: 0, smear: 0 };
const rows = [];
for (const v of variants()) {
  if (wanted.length && !wanted.includes(v.id)) continue;
  await rig.applySpec({ type: 'passenger', body: v.body, cutIndex: 0, outfitId: v.id, hairColor: 'black', bagId: 'none' }, null, v.overrides);
  const mesh = rig.bodyMesh, g = rig.garmentContact;
  if (!g) continue;
  const geo = mesh.geometry, pos = geo.attributes.position, src = g.source.attributes.position;
  const count = pos.count, s = g.scale;
  const contact = resolveLabContact('Sit', 5, rig, null, rig.currentSpec, '');
  rig.sampleClip('Sit', 5, contact);
  rig.root.updateMatrixWorld(true);
  const after = [], before = [], bind = [];
  for (let i = 0; i < count; i++) {
    after[i] = mesh.getVertexPosition(i, new Vector3());
    bind[i] = new Vector3().fromBufferAttribute(src, i);
  }
  const saved = pos.array.slice();
  pos.array.set(src.array);
  for (let i = 0; i < count; i++) before[i] = mesh.getVertexPosition(i, new Vector3());
  pos.array.set(saved);

  const seat = g.seated;
  const lower = new Set(seat?.lower ?? []);
  // Trousers, hems and knees: where a smeared pattern shows. Panels fold
  // (pleats) by design and are judged by stretch/crush instead.
  const kneeY = rig.bindPositions[0].y + rig.bindPositions[5].y + rig.bindPositions[6].y;
  const legs = new Set([...lower].filter(i => !seat.panels.has(i)));
  for (let i = 0; i < count; i++) {
    const bone = g.source.attributes.skinIndex.getX(i);
    if ((bone === 6 || bone === 9) && Math.abs(bind[i].y - kneeY) < 0.12 * s) legs.add(i);
  }
  const arms = new Set([...g.arms.flat(), ...g.hands.flat()]);
  const touched = new Set();
  for (let i = 0; i < count; i++) if (after[i].distanceToSquared(before[i]) > 1e-10) touched.add(i);

  // Pure-forearm sleeve drift: distal forearm/cuff vertices (past the 4.5 cm
  // elbow bend arc) weighted >98% to a forearm bone must stay locked to the bone.
  let armDrift = 0;
  const { skinIndex, skinWeight } = g.source.attributes;
  g.arms.forEach((arm, idx) => {
    const fBone = idx ? 16 : 12;
    const E0 = new Vector3().setFromMatrixPosition(g.skeleton.boneInverses[fBone].clone().invert());
    const W0 = new Vector3().setFromMatrixPosition(g.skeleton.boneInverses[fBone + 1].clone().invert());
    const fDir = W0.clone().sub(E0).normalize();
    for (const i of arm) {
      if (skinIndex.getX(i) !== fBone || skinWeight.getX(i) <= 0.98) continue;
      if (bind[i].clone().sub(E0).dot(fDir) < 0.062 * s) continue;
      if (after[i].distanceTo(before[i]) > 0.001 * s) armDrift++;
    }
  });

  // Tears: welded seams split by UV keep identical bind positions.
  const welds = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(bind[i].x * 1e5)},${Math.round(bind[i].y * 1e5)},${Math.round(bind[i].z * 1e5)}`;
    (welds.get(key) ?? welds.set(key, []).get(key)).push(i);
  }
  let tear = 0, worstTear = 0;
  for (const group of welds.values()) {
    if (group.length < 2 || !group.some(i => touched.has(i))) continue;
    let gap = 0;
    for (const i of group) for (const j of group) gap = Math.max(gap, after[i].distanceTo(after[j]) - before[i].distanceTo(before[j]));
    if (gap > LIMITS.tear * s) tear++;
    worstTear = Math.max(worstTear, gap);
  }

  // Skinned vertex normals give the intended facing of each posed triangle.
  const normals = [];
  const nrm = g.source.attributes.normal;
  for (let i = 0; i < count; i++) {
    const q = before[i], w = new Vector3().fromBufferAttribute(src, i).add(new Vector3().fromBufferAttribute(nrm, i).multiplyScalar(0.01));
    const saved2 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    pos.setXYZ(i, w.x, w.y, w.z);
    normals[i] = mesh.getVertexPosition(i, new Vector3()).sub(q);
    pos.setXYZ(i, ...saved2);
  }
  const idx = geo.index.array;
  let stretch = 0, crush = 0, flip = 0, skin = 0, smear = 0, worstStretch = 1, worstCrush = 1;
  const where = { panel: 0, lower: 0, arms: 0 };
  const na = new Vector3(), nb = new Vector3();
  const flipped = (P, i, j, k) => {
    normalOf(P, i, j, k, na);
    nb.copy(normals[i]).add(normals[j]).add(normals[k]);
    return na.dot(nb) < 0;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t], j = idx[t + 1], k = idx[t + 2];
    const s0 = singular(bind, before, i, j, k);
    if (!s0) continue;
    if (legs.has(i) && s0[0] > LIMITS.stretch) skin++;
    if (legs.has(i)) {
      const s2 = singular(bind, after, i, j, k);
      if (s2 && s2[0] > LIMITS.stretch) smear++;
    }
    if (!touched.has(i) && !touched.has(j) && !touched.has(k)) continue;
    const s1 = singular(bind, after, i, j, k);
    if (!s1) continue;
    const region = arms.has(i) ? 'arms' : seat?.panels.has(i) ? 'panel' : 'lower';
    const grow = s1[0] / Math.max(s0[0], 1);
    const squash = s1[1] / Math.min(s0[1], 1);
    if (s1[0] > LIMITS.stretch && grow > 1.15) {
      stretch++; where[region]++;
      if (process.env.SEATED_TRACE === region) console.log(region, [i, j, k].map(v => `${g.source.attributes.skinIndex.getX(v)}@${bind[v].y.toFixed(3)},${bind[v].z.toFixed(3)}`).join(' '), s0[0].toFixed(2), s1[0].toFixed(2));
    }
    if (s1[1] < LIMITS.crush && squash < 0.85) {
      crush++; where[region]++;
      if (process.env.SEATED_TRACE === 'crush') console.log('crush', region, [i, j, k].map(v => `${g.source.attributes.skinIndex.getX(v)}@${bind[v].x.toFixed(3)},${bind[v].y.toFixed(3)},${bind[v].z.toFixed(3)}`).join(' '), s0[1].toFixed(2), s1[1].toFixed(2));
    }
    worstStretch = Math.max(worstStretch, grow);
    worstCrush = Math.min(worstCrush, squash);
    if (flipped(after, i, j, k) && !flipped(before, i, j, k)) {
      flip++;
      if (process.env.SEATED_TRACE === 'flip') console.log('flip', region, [i, j, k].map(v => `${g.source.attributes.skinIndex.getX(v)}@${bind[v].x.toFixed(3)},${bind[v].y.toFixed(3)},${bind[v].z.toFixed(3)}`).join(' '));
    }
  }

  // Floating exterior panels: far from every leg and core vertex.
  let float = 0;
  if (seat?.panels.size) {
    const body = [];
    for (let i = 0; i < count; i++) {
      const bone = g.source.attributes.skinIndex.getX(i);
      if (bone >= 5 && bone <= 10 && !seat.panels.has(i)) body.push(after[i]);
    }
    const seatY = contact?.seatHeight ?? 0.49;
    for (const i of seat.panels) {
      if (g.source.attributes.uv1.getY(i) >= 0.99 || after[i].y < seatY + 0.02 * s) continue;
      let d = Infinity;
      for (const q of body) d = Math.min(d, after[i].distanceToSquared(q));
      if (Math.sqrt(d) > LIMITS.float * s) float++;
    }
  }

  const row = { id: v.id, body: v.body, tear, armDrift, stretch, crush, flip, float, skin, smear,
    worstTearMm: +(worstTear * 1000).toFixed(1), worstStretch: +worstStretch.toFixed(2), worstCrush: +worstCrush.toFixed(2), ...where };
  rows.push(row);
  totals.variants++;
  for (const key of ['tear', 'armDrift', 'stretch', 'crush', 'flip', 'float', 'panel', 'lower', 'arms', 'skin', 'smear']) totals[key] += row[key];
  if (verbose || tear || armDrift) console.log(JSON.stringify(row));
}
console.log(totals);
const strict = process.argv.includes('--strict');
if (totals.tear || totals.armDrift || (strict && (totals.stretch || totals.crush || totals.float))) process.exitCode = 1;
