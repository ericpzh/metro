// Run after staging the passenger catalogue. Optional arguments select outfit IDs.
// Samples the actual studio pose without hair or accessories. Only triangles
// entirely within each group are counted. Inset lining is excluded.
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
  loadGeometry: () => null,
  loadTexture: () => null,
  loadTextureUrl: () => null,
  loadGeometryUrl: path => parseAnimeMeshBinary(binary(resolve(stage, path))),
});

const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(staged.outfits);
let cases = 0, forearm = 0, leg = 0, coat = 0, skirtCases = 0;
for (const id of ids) {
  for (const [body, outfit] of Object.entries(staged.outfits[id].variants)) {
    await rig.applySpec({ type: 'passenger', body, cutIndex: 0, outfitId: id, hairColor: 'black', bagId: 'none' },
      null, { outfitMeshUrl: outfit.mesh, outfitAtlasUrl: outfit.atlas });
    const mesh = rig.bodyMesh;
    const { position, skinIndex, skinWeight, uv, uv1 } = mesh.geometry.attributes;
    const arms = [], core = [], legs = [], skirt = [], cardigan = [], dress = [];
    const hip = rig.bindPositions[0].y;
    for (let i = 0; i < position.count; i++) {
      const b = skinIndex.getX(i), y = (position.getY(i) - hip) * 0.972 / hip;
      if (b === 12 || b === 16) arms.push(i);
      if (b >= 5 && b <= 10) legs.push(i);
      let weight = 0;
      for (let k = 4 * i; k < 4 * i + 4; k++) {
        if ([20, 21].includes(skinIndex.array[k])) weight += skinWeight.array[k];
      }
      if (y < 0.23 && y > -0.28 && (b <= 1 || weight || b === 5 || b === 8)) core.push(i);
      if (weight <= 0.01 || uv1.getY(i) >= 0.99) continue;
      skirt.push(i);
      // Atlas regions of the open cardigan and the dress underneath it.
      if (id === 'street-rain' && ['girl', 'woman'].includes(body)) {
        if (uv.getY(i) <= 0.321) cardigan.push(i);
        if (uv.getX(i) >= 0.709 && uv.getX(i) <= 0.891 && uv.getY(i) >= 0.429 && uv.getY(i) <= 0.571) dress.push(i);
      }
    }
    if (!core.length || !arms.length || (rig._skirtProfile && (!skirt.length || !legs.length))) {
      throw Error('Missing garment samples for ' + id + '/' + body);
    }
    if (id === 'street-rain' && ['girl', 'woman'].includes(body) && !(cardigan.length && dress.length)) {
      throw Error('Check the cardigan and dress atlas regions for ' + body);
    }
    for (const clip of ['Idle', 'WalkSlow', 'Walk', 'WalkFast']) {
      for (let frame = 0; frame < 16; frame++) {
        rig.sampleClip(clip, frame * rig.clipMap.get(clip).duration / 16);
        rig.root.updateMatrixWorld(true);
        const a = posedCrossings(mesh, core)(mesh, arms);
        const l = skirt.length ? posedCrossings(mesh, skirt)(mesh, legs) : 0;
        const c = dress.length ? posedCrossings(mesh, dress)(mesh, cardigan) : 0;
        if (a || l || c) console.log(id, body, clip, frame, { a, l, c });
        cases++;
        if (skirt.length) skirtCases++;
        forearm += a;
        leg += l;
        coat += c;
      }
    }
  }
}
console.log({ cases, skirtCases, forearm, leg, coat });
if (!cases || forearm || leg || coat) process.exitCode = 1;
