// Run after staging the passenger catalogue. Optional arguments select outfit IDs.
// Add --stairs to test exterior panels against the legs after stair IK.
// Add --seated to sample Sit and Toilet including descent and rise.
// Check panel vs leg, free sleeve and hand swings, rain layers and seat support.
// Before contact, standing legs can extend below seat height in front.
// Samples the actual studio pose without hair or accessories. Only triangles
// entirely within each group are counted. Inset lining is excluded.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveLabContact } from '../src/anime-people/contact-rig.js';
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

const seated = process.argv.includes('--seated');
const stairs = process.argv.includes('--stairs');
const requested = process.argv.slice(2).filter(id => id !== '--seated' && id !== '--stairs');
const ids = requested.length ? requested : Object.keys(staged.outfits);
let belowSeat = 0;
let cases = 0, forearm = 0, fingers = 0, leg = 0, coat = 0, skirtCases = 0;
for (const id of ids) {
  for (const [body, outfit] of Object.entries(staged.outfits[id].variants)) {
    await rig.applySpec({ type: 'passenger', body, cutIndex: 0, outfitId: id, hairColor: 'black', bagId: 'none' },
      null, { outfitMeshUrl: outfit.mesh, outfitAtlasUrl: outfit.atlas });
    const mesh = rig.bodyMesh;
    const { position, skinIndex, skinWeight, uv, uv1 } = mesh.geometry.attributes;
    const arms = [], core = [], legs = [], skirt = [], cardigan = [], dress = [];
    const hands = rig.garmentContact.hands.flat();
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
    if (stairs && skirt.length) {
      const { shell } = rig.garmentContact;
      for (const action of ['StairsUp', 'StairsDown']) {
        for (let frame = 0; frame < 48; frame++) {
          const contact = resolveLabContact(action, 5.2 * frame / 48, rig, null, rig.currentSpec, '');
          rig.sampleClip('Walk', contact.walkTime, contact);
          rig.root.updateMatrixWorld(true);
          const hits = posedCrossings(mesh, shell)(mesh, legs);
          if (hits) console.log(id, body, action, frame, { hits });
          cases++;
          skirtCases++;
          leg += hits;
        }
      }
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, 0, 0);
    }
    if (stairs && !seated) continue;
    if (seated) {
      rig.sampleClip('Sit', 4);
      const { panels, lower } = rig.garmentContact.seated;
      const exterior = [...panels].filter(i => uv1.getY(i) < 0.99);
      const inside = legs.filter(i => !panels.has(i));
      const p = rig.root.position.clone();
      for (const clip of ['Sit', 'Toilet']) {
        // CubicleModel seat ring at the studio's -0.26 m equipment offset.
        const [seat, front] = clip === 'Sit' ? [0.490, 0.105] : [0.411, -0.055];
        for (const t of [0, 0.6, 1, 1.2, 1.4, 1.55, 1.7, 1.85, 2, 2.15, 4, 8, 8.45, 10]) {
          rig.sampleClip(clip, t);
          rig.root.updateMatrixWorld(true);
          let below = 0;
          for (const i of lower) {
            mesh.getVertexPosition(i, p);
            const supported = panels.has(i) || (t >= 1.55 && t <= 8.45);
            if (!Number.isFinite(p.y) || (supported && p.z <= front && p.y < seat - 0.0001)) below++;
          }
          const test = posedCrossings(mesh, exterior);
          const a = test(mesh, arms), l = test(mesh, inside);
          const c = dress.length ? posedCrossings(mesh, dress)(mesh, cardigan) : 0;
          if (below || a || l || c) console.log(id, body, clip, t, { below, a, l, c });
          cases++;
          if (exterior.length) skirtCases++;
          forearm += a;
          leg += l;
          coat += c;
          belowSeat += below;
        }
      }
      continue;
    }
    for (const clip of ['Idle', 'WalkSlow', 'Walk', 'WalkFast']) {
      for (let frame = 0; frame < 16; frame++) {
        rig.sampleClip(clip, frame * rig.clipMap.get(clip).duration / 16);
        rig.root.updateMatrixWorld(true);
        const testCore = posedCrossings(mesh, core);
        const a = testCore(mesh, arms), h = testCore(mesh, hands);
        const l = skirt.length ? posedCrossings(mesh, skirt)(mesh, legs) : 0;
        const c = dress.length ? posedCrossings(mesh, dress)(mesh, cardigan) : 0;
        if (a || h || l || c) console.log(id, body, clip, frame, { a, h, l, c });
        fingers += h;
        cases++;
        if (skirt.length) skirtCases++;
        forearm += a;
        leg += l;
        coat += c;
      }
    }
  }
}
console.log({ cases, skirtCases, forearm, fingers, leg, coat, belowSeat });
if (!cases || belowSeat || forearm || fingers || leg || coat) process.exitCode = 1;
