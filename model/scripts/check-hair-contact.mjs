/**
 * Run from the repo root with node model/scripts/check-hair-contact.mjs.
 * Optional arguments restrict the audit to staged outfit IDs.
 * Count hair triangles crossing posed upper garments or a cap, once per pose.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { posedCrossings } from './posed-crossings.mjs';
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
        const count = posedCrossings(rig.bodyMesh, obstacles);
        const original = count(rig.hairMesh, strands, contact.source.position);
        const fitted = count(rig.hairMesh, strands);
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
