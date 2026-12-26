import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from 'three';
import { parseAnimeMeshBinary } from '../src/anime-people/loader.js';
import { fitBagGeometryToOutfit } from '../src/anime-people/bag-fit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const publicRoot = path.join(repoRoot, 'model', 'public', 'anime-people');
const stagingRoot = path.join(repoRoot, '.preview', 'blender-anime');
const manifest = JSON.parse(fs.readFileSync(path.join(publicRoot, 'manifest.json'), 'utf8'));

function loadAnpm(filePath) {
  const buf = fs.readFileSync(filePath);
  return parseAnimeMeshBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function makeSkeleton(bodyKey) {
  const bodyDef = manifest.bodies.find(b => b.key === bodyKey);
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
  return { bodyDef, bones, bindPositions };
}

function assertValidFittedGeo(geo, label) {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  const sw = geo.getAttribute('skinWeight');
  const idx = geo.getIndex();
  assert.ok(pos.count > 1000, `${label}: expected sculpted high-res bag mesh (got ${pos.count} verts)`);
  assert.ok(idx.count > 1000 && idx.count % 3 === 0, `${label}: valid triangle indices`);
  for (let i = 0; i < pos.count * 3; i++) {
    assert.ok(Number.isFinite(pos.array[i]), `${label}: non-finite position at ${i}`);
    assert.ok(Number.isFinite(nrm.array[i]), `${label}: non-finite normal at ${i}`);
  }
  for (let i = 0; i < uv.count * 2; i++) {
    assert.ok(Number.isFinite(uv.array[i]) && uv.array[i] >= 0 && uv.array[i] <= 1, `${label}: UV out of [0,1]`);
  }
  for (let i = 0; i < pos.count; i++) {
    const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
    assert.ok(Math.abs(sum - 1) < 1e-3, `${label}: unnormalized skin weight ${sum} at vert ${i}`);
  }
  for (let i = 0; i < idx.count; i++) {
    assert.ok(idx.array[i] < pos.count, `${label}: out-of-range index ${idx.array[i]}`);
  }
}

test('fitBagGeometryToOutfit produces sculpted soft-fabric bags & finger-cradled handles across all 10 bag IDs', () => {
  const allBags = [
    'daypack', 'hiking',
    'shoulder-left', 'shoulder-right',
    'crossbody-left', 'crossbody-right',
    'handbag-left', 'handbag-right',
    'purse-left', 'purse-right',
  ];

  for (const bodyKey of ['woman', 'man', 'girl', 'boy']) {
    const { bones, bindPositions } = makeSkeleton(bodyKey);
    const baseEntry = manifest.outfitMeshes.find(o => o.body === bodyKey && o.outfitId === 'tee-shorts')
      || manifest.outfitMeshes.find(o => o.body === bodyKey);
    const bodyGeo = loadAnpm(path.join(publicRoot, baseEntry.mesh));

    for (const bagId of allBags) {
      const bEntry = manifest.bagMeshes.find(b => b.body === bodyKey && b.bagId === bagId);
      const rawBag = loadAnpm(path.join(publicRoot, bEntry.mesh));
      const fitted = fitBagGeometryToOutfit(rawBag, bodyGeo, bagId, bones, bindPositions);
      assertValidFittedGeo(fitted, `${bodyKey}/${bagId}`);

      const meta = fitted.userData.bagFitMeta;
      assert.ok(meta, `${bodyKey}/${bagId}: bagFitMeta present`);

      if (bagId.startsWith('handbag-') || bagId.startsWith('purse-')) {
        const side = bagId.endsWith('-left') ? 1 : -1;
        const carryIdx = side > 0 ? 14 : 18;
        const worldCarry = new T.Vector3();
        bones[0].updateWorldMatrix(true, true);
        bones[carryIdx].getWorldPosition(worldCarry);
        const pos = fitted.getAttribute('position');
        let sumDx = 0, count = 0;
        for (let i = meta.handleStartVert; i < pos.count; i++) {
          const z = pos.getZ(i) - worldCarry.z;
          const y = pos.getY(i) - worldCarry.y;
          if (Math.abs(z) < 0.02 && y > 0) {
            sumDx += (pos.getX(i) - worldCarry.x) * side;
            count++;
          }
        }
        assert.ok(count > 20, `${bodyKey}/${bagId}: handle grip bar vertices present`);
        const meanInward = sumDx / count;
        assert.ok(meanInward < -0.010, `${bodyKey}/${bagId}: handle grip bar must sit inside curled fingers (${meanInward.toFixed(4)})`);
        assert.ok(meta.strapEnds[0].distanceTo(meta.sockets.frontLug) < 0.008, `${bodyKey}/${bagId}: front handle anchored in lug`);
        assert.ok(meta.strapEnds[1].distanceTo(meta.sockets.backLug) < 0.008, `${bodyKey}/${bagId}: back handle anchored in lug`);
      }

      fitted.dispose();
      rawBag.dispose();
    }
    bodyGeo.dispose();
  }
});

test('fitBagGeometryToOutfit keeps untangled straps, non-crossing lanes, and tight hardware socket connections on chunky Blender outfits', (t) => {
  const stagingPath = path.join(stagingRoot, 'manifest.json');
  if (!fs.existsSync(stagingPath)) {
    t.skip('No staged Blender manifest available');
    return;
  }
  const staging = JSON.parse(fs.readFileSync(stagingPath, 'utf8'));
  const checks = [
    ['beach', 'man'],
    ['street-bomber', 'man'],
    ['street-rain', 'woman'],
    ['street-cardigan', 'woman'],
    ['blouse-skirt', 'woman'],
  ];

  for (const [outfitId, bodyKey] of checks) {
    const variant = staging.outfits?.[outfitId]?.variants?.[bodyKey];
    if (!variant) continue;
    const { bones, bindPositions } = makeSkeleton(bodyKey);
    const bodyGeo = loadAnpm(path.join(stagingRoot, variant.mesh));

    for (const bagId of ['daypack', 'hiking', 'shoulder-left', 'crossbody-left']) {
      const bEntry = manifest.bagMeshes.find(b => b.body === bodyKey && b.bagId === bagId);
      const rawBag = loadAnpm(path.join(publicRoot, bEntry.mesh));
      const fitted = fitBagGeometryToOutfit(rawBag, bodyGeo, bagId, bones, bindPositions);
      assertValidFittedGeo(fitted, `${outfitId}/${bodyKey}/${bagId}`);

      const pos = fitted.getAttribute('position');
      const meta = fitted.userData.bagFitMeta;
      const start = meta.strapStartVert;
      const nRings = meta.strapRings;
      const cols = meta.strapCols;
      const centers = [];
      const bVecs = [];
      for (let r = 0; r < nRings; r++) {
        const vi = start + r * cols;
        const vL = start + r * cols + 2;
        const vR = start + r * cols + 7;
        centers.push(new T.Vector3(pos.getX(vi), pos.getY(vi), pos.getZ(vi)));
        bVecs.push(new T.Vector3(
          pos.getX(vL) - pos.getX(vR),
          pos.getY(vL) - pos.getY(vR),
          pos.getZ(vL) - pos.getZ(vR)
        ).normalize());
      }
      const turns = [];
      let maxRollDeg = 0;
      for (let r = 2; r < nRings - 2; r++) {
        const d0 = centers[r].clone().sub(centers[r - 1]).normalize();
        const d1 = centers[r + 1].clone().sub(centers[r]).normalize();
        turns.push(Math.acos(Math.max(-1, Math.min(1, d0.dot(d1)))) * 180 / Math.PI);
        const roll = Math.acos(Math.max(-1, Math.min(1, bVecs[r].dot(bVecs[r - 1])))) * 180 / Math.PI;
        if (roll > maxRollDeg) maxRollDeg = roll;
      }
      turns.sort((a, b) => a - b);
      const p95 = turns[Math.floor((turns.length - 1) * 0.95)];
      const maxTurnDeg = turns[turns.length - 1];
      assert.ok(p95 < 26, `${outfitId}/${bodyKey}/${bagId}: smooth strap ribbon overall (p95=${p95.toFixed(1)}deg)`);
      assert.ok(maxTurnDeg < 42, `${outfitId}/${bodyKey}/${bagId}: no sharp wiggles/kinks (maxTurn=${maxTurnDeg.toFixed(1)}deg)`);

      if (bagId === 'daypack' || bagId === 'hiking') {
        const dL = meta.strapEnds[0][1].distanceTo(meta.sockets.lowerLeft);
        const dR = meta.strapEnds[1][1].distanceTo(meta.sockets.lowerRight);
        assert.ok(dL < 0.002 && dR < 0.002, `${outfitId}/${bodyKey}/${bagId}: lower straps anchored inside side tabs`);
        assert.ok(maxRollDeg < 26, `${outfitId}/${bodyKey}/${bagId}: untangled harness strap (maxRoll=${maxRollDeg.toFixed(1)}deg)`);
      } else {
        const dF = meta.strapEnds[0].distanceTo(meta.sockets.frontLug);
        const dB = meta.strapEnds[1].distanceTo(meta.sockets.backLug);
        assert.ok(dF < 0.006 && dB < 0.006, `${outfitId}/${bodyKey}/${bagId}: straps anchored directly inside brass D-rings`);
        assert.ok(maxRollDeg < 14, `${outfitId}/${bodyKey}/${bagId}: untangled flat shoulder/crossbody ribbon (maxRoll=${maxRollDeg.toFixed(1)}deg)`);
        if (bagId.startsWith('shoulder-')) {
          const zSep = meta.frontMinZ - meta.backMaxZ;
          assert.ok(zSep > 0.06, `${outfitId}/${bodyKey}/${bagId}: front & rear straps stay non-crossing (Zsep=${(zSep * 1000).toFixed(0)}mm)`);
        }
      }

      fitted.dispose();
      rawBag.dispose();
    }
    bodyGeo.dispose();
  }
});
