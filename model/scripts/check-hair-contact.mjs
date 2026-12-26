/**
 * Run from the repo root with node model/scripts/check-hair-contact.mjs.
 * Optional arguments restrict the audit to staged outfit IDs.
 * Count hair triangles crossing posed upper garments or a cap, once per pose.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Ray, Vector3 } from 'three';
import { AnimeCharacterRig, parseAnimeMeshBinary } from '../src/anime-people/loader.js';

const base = resolve(import.meta.dirname, '../public/anime-people');
const stage = resolve(import.meta.dirname, '../../.preview/blender-anime');
const manifest = JSON.parse(readFileSync(resolve(base, 'manifest.json')));
const staged = JSON.parse(readFileSync(resolve(stage, 'manifest.json')));
const binary = path => new Uint8Array(readFileSync(path)).buffer;
const rig = new AnimeCharacterRig({
  manifest,
  loadManifest: () => manifest,
  loadClipBuffer: body => binary(resolve(base, manifest.bodies.find(b => b.key === body).clipsFile)),
  loadTextureUrl: () => null,
  loadGeometryUrl: path => parseAnimeMeshBinary(binary(resolve(stage, path))),
});

const hit = new Vector3(), ray = new Ray(), diff = new Vector3();
function crosses(a, b, c, d, e) {
  const length = diff.subVectors(b, a).length();
  ray.set(a, diff.normalize());
  return ray.intersectTriangle(c, d, e, false, hit) && hit.distanceToSquared(a) < length * length;
}

function intersect(a, b, c, d, e, f) {
  return crosses(a, b, d, e, f) || crosses(b, c, d, e, f) || crosses(c, a, d, e, f)
    || crosses(d, e, a, b, c) || crosses(e, f, a, b, c) || crosses(f, d, a, b, c);
}

// Broad phase uses 25 mm cells. Stop after the first hit per hair triangle.
function visit(mesh, position, ids, callback) {
  const indices = mesh.geometry.index.array, vertices = [];
  for (const i of ids) {
    vertices[i] = mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(position, i));
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = vertices[indices[i]], b = vertices[indices[i + 1]], c = vertices[indices[i + 2]];
    if (!a || !b || !c) continue;
    const x0 = Math.floor(40 * Math.min(a.x, b.x, c.x)), x1 = Math.floor(40 * Math.max(a.x, b.x, c.x));
    const y0 = Math.floor(40 * Math.min(a.y, b.y, c.y)), y1 = Math.floor(40 * Math.max(a.y, b.y, c.y));
    const z0 = Math.floor(40 * Math.min(a.z, b.z, c.z)), z1 = Math.floor(40 * Math.max(a.z, b.z, c.z));
    cells: for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          if (callback(x + 100 * y + 10000 * z, a, b, c)) break cells;
        }
      }
    }
  }
}

function crossings(hairIds, obstacleIds) {
  const cells = new Map();
  visit(rig.bodyMesh, rig.bodyMesh.geometry.attributes.position, obstacleIds, (id, a, b, c) => {
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push(a, b, c);
  });
  return [rig.hairContact.source.position, rig.hairMesh.geometry.attributes.position].map(position => {
    let n = 0;
    visit(rig.hairMesh, position, hairIds, (id, a, b, c) => {
      const tris = cells.get(id);
      if (!tris) return false;
      for (let i = 0; i < tris.length; i += 3) {
        if (intersect(a, b, c, tris[i], tris[i + 1], tris[i + 2])) {
          n++;
          return true;
        }
      }
      return false;
    });
    return n;
  });
}

const poses = [['Idle', 0], ['Walk', 0.22], ['Walk', 0.77], ['WalkFast', 0.36], ['WalkFast', 0.88], ['Sit', 4]];
const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(staged.outfits);
let cases = 0, before = 0, after = 0;
for (const id of ids) {
  const hatCompressed = manifest.outfitDefs.find(o => o.id === id).hasHat;
  for (const [body, outfit] of Object.entries(staged.outfits[id].variants)) {
    const prefix = ['woman', 'girl'].includes(body) ? 'F' : 'M';
    for (let cutIndex = 0; cutIndex < 10; cutIndex++) {
      const code = prefix + String(cutIndex + 1).padStart(2, '0');
      const hair = staged.hairs[code].variants[body + (hatCompressed ? '-hat' : '')];
      await rig.applySpec({ type: 'passenger', body, cutIndex, outfitId: id, hairColor: 'black', hatCompressed, bagId: 'none' },
        null, { hairMeshUrl: hair.mesh, outfitMeshUrl: outfit.mesh, hairAtlasUrl: hair.atlas, outfitAtlasUrl: outfit.atlas });
      const contact = rig.hairContact;
      const obstacles = [...contact.clothIds], strands = [...contact.hairIds];
      if (hatCompressed) {
        if (!contact.capIds.length) throw Error('Missing cap fit for ' + body);
        strands.push(...contact.capIds);
        const { position, uv, skinIndex } = contact.outfit;
        for (let i = 0; i < position.count; i++) {
          if (uv.getX(i) > 0.5 && position.getY(i) > contact.rim - 0.025 && skinIndex.getX(i) === 2) obstacles.push(i);
        }
      }
      for (const [clip, t] of poses) {
        rig.sampleClip(clip, t);
        const [original, fitted] = crossings(strands, obstacles);
        cases++;
        before += original;
        after += fitted;
        if (fitted) console.log({ body, id, code, clip, t, original, fitted });
      }
    }
  }
}
console.log({ cases, before, after });
if (after || !cases) process.exitCode = 1;
