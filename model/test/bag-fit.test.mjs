import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from 'three';
import { parseAnimeMeshBinary } from '../src/anime-people/loader.js';
import { fitBagGeometryToOutfit } from '../src/anime-people/bag-fit.js';
import { BagArmContact } from '../src/anime-people/bag-arm-pose.js';
import { AnimeContactRig } from '../src/anime-people/contact-rig.js';
import { posedCrossings } from '../scripts/posed-crossings.mjs';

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
    ['cream-navy', 'woman'],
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

    for (const bagId of ['daypack', 'hiking', 'shoulder-left', 'crossbody-left', 'shoulder-right', 'crossbody-right']) {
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
        // At the waist neither strand should scoop inward behind the line
        // from its ring to the chest, even when the jacket narrows there.
        for (const sign of [1, -1]) {
          const at = i => centers[sign > 0 ? i : nRings - 1 - i];
          const a = at(0), b = at(17);
          for (let i = 1; i < 17; i++) {
            const p = at(i);
            const chord = T.MathUtils.lerp(a.z, b.z, (p.y - a.y) / (b.y - a.y));
            assert.ok(sign * (p.z - chord) >= -0.002, `${outfitId}/${bagId}: slack at ring ${i}`);
          }
        }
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

test('both backpack pads follow the staged outfit back from waist to shoulder blades', t => {
  const stagingPath = path.join(stagingRoot, 'manifest.json');
  if (!fs.existsSync(stagingPath)) return t.skip('No staged Blender manifest available');
  const staging = JSON.parse(fs.readFileSync(stagingPath, 'utf8'));
  for (const [outfitId, entry] of Object.entries(staging.outfits)) {
    for (const [bodyKey, variant] of Object.entries(entry.variants)) {
      const { bones, bindPositions } = makeSkeleton(bodyKey);
      const bodyGeo = loadAnpm(path.join(stagingRoot, variant.mesh));
      for (const bagId of ['daypack', 'hiking']) {
        const raw = new T.BufferGeometry();
        const fitted = fitBagGeometryToOutfit(raw, bodyGeo, bagId, bones, bindPositions);
        // Probe the actual padded surface, independent of its nominal depth.
        const material = new T.MeshBasicMaterial({ side: T.DoubleSide });
        const outfit = new T.Mesh(bodyGeo, material);
        const pack = new T.Mesh(fitted, material);
        const scale = bindPositions[0].y / 0.972;
        for (const offset of [0.12, 0.17, 0.22]) {
          const y = bindPositions[0].y + offset * scale;
          const ray = new T.Raycaster(new T.Vector3(0, y, -1), new T.Vector3(0, 0, 1));
          const back = ray.intersectObject(outfit)[0].point.z;
          const pad = ray.intersectObject(pack).at(-1).point.z;
          assert.ok(Math.abs(back - pad) < 0.006 * scale,
            `${outfitId}/${bodyKey}/${bagId}: back contact at ${offset} (gap ${back - pad})`);
        }
        material.dispose();
        fitted.dispose();
        raw.dispose();
      }
      bodyGeo.dispose();
    }
  }
});

test('BagArmContact keeps bag-side arm, sleeve, and hand clear of crossbody & shoulder bags and straps during Idle and Walk clips', (t) => {
  const stagingPath = path.join(stagingRoot, 'manifest.json');
  if (!fs.existsSync(stagingPath)) {
    t.skip('No staged Blender manifest available');
    return;
  }
  const staging = JSON.parse(fs.readFileSync(stagingPath, 'utf8'));
  const checks = [
    ['cream-navy', 'woman'],
    ['blouse-skirt', 'woman'],
    ['street-cardigan', 'woman'],
    ['street-bomber', 'man'],
    ['beach', 'boy'],
  ];

  for (const [outfitId, bodyKey] of checks) {
    const variant = staging.outfits?.[outfitId]?.variants?.[bodyKey];
    if (!variant) continue;
    const { bodyDef, bones, bindPositions } = makeSkeleton(bodyKey);
    const root = new T.Group();
    root.add(bones[0]);
    root.updateMatrixWorld(true);
    const skeleton = new T.Skeleton(bones);
    const bindInverses = skeleton.boneInverses.map(m => m.clone());
    const contactRig = new AnimeContactRig(root, bones);

    const bodyGeo = loadAnpm(path.join(stagingRoot, variant.mesh));
    const bodyMesh = new T.SkinnedMesh(bodyGeo, new T.MeshBasicMaterial());
    bodyMesh.bind(skeleton, new T.Matrix4());
    root.add(bodyMesh);

    const si = bodyGeo.attributes.skinIndex;
    const sw = bodyGeo.attributes.skinWeight;
    const armIdsForSide = (side) => {
      const ids = [];
      const b0 = side > 0 ? 11 : 15, b1 = side > 0 ? 14 : 18;
      const f0 = side > 0 ? 22 : 36, f1 = side > 0 ? 35 : 49;
      for (let i = 0; i < bodyGeo.attributes.position.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) {
          const b = si.array[i * 4 + k];
          if ((b >= b0 && b <= b1) || (b >= f0 && b <= f1)) w += sw.array[i * 4 + k];
        }
        if (w >= 0.5) ids.push(i);
      }
      return ids;
    };

    const clipBuf = fs.readFileSync(path.join(publicRoot, bodyDef.clipsFile));
    const clipAB = clipBuf.buffer.slice(clipBuf.byteOffset, clipBuf.byteOffset + clipBuf.byteLength);
    const stride = 3 + manifest.clipBoneCount * 4;

    for (const bagId of ['crossbody-left', 'crossbody-right', 'shoulder-left', 'shoulder-right']) {
      const side = bagId.endsWith('-left') ? 1 : -1;
      const armIds = armIdsForSide(side);
      const bEntry = manifest.bagMeshes.find(b => b.body === bodyKey && b.bagId === bagId);
      const rawBag = loadAnpm(path.join(publicRoot, bEntry.mesh));
      const bagGeo = fitBagGeometryToOutfit(rawBag, bodyGeo, bagId, bones, bindPositions);
      const bagMesh = new T.SkinnedMesh(bagGeo, new T.MeshBasicMaterial());
      for (let i = 0; i < bindInverses.length; i++) skeleton.boneInverses[i].copy(bindInverses[i]);
      bagMesh.bind(skeleton, new T.Matrix4());
      root.add(bagMesh);

      const bagArm = new BagArmContact(bodyGeo, bagGeo, bagId, skeleton, bindPositions[0].y);
      const strapStart = bagGeo.userData.bagFitMeta.strapStartVert;
      const bagBodyIds = Array.from({ length: strapStart }, (_, i) => i);
      const strapIds = Array.from({ length: bagGeo.attributes.position.count - strapStart }, (_, i) => strapStart + i);
      const shIdx = side > 0 ? 11 : 15;
      const elIdx = shIdx + 1;

      for (const clipName of ['Idle', 'WalkSlow', 'Walk', 'WalkFast']) {
        const meta = bodyDef.clips.find(c => c.name === clipName);
        if (!meta) continue;
        const floats = new Float32Array(clipAB, meta.byteOffset, meta.byteLength / 4);
        let prevAbd = null;
        let maxStepDelta = 0;
        for (let step = 0; step < 12; step++) {
          const f = Math.floor((step / 12) * meta.steps);
          const base = f * stride;
          for (let i = 1; i < bones.length; i++) bones[i].position.copy(bindPositions[i]);
          for (let i = manifest.clipBoneCount; i < bones.length; i++) bones[i].quaternion.identity();
          bones[0].position.set(floats[base], floats[base + 1], floats[base + 2]);
          for (let b = 0; b < manifest.clipBoneCount; b++) {
            const o = base + 3 + b * 4;
            bones[b].quaternion.set(floats[o], floats[o + 1], floats[o + 2], floats[o + 3]);
          }
          root.updateMatrixWorld(true);
          contactRig.apply(null, true);
          root.updateMatrixWorld(true);
          bagArm.fit(contactRig, clipName, null);
          root.updateMatrixWorld(true);

          const sh = new T.Vector3().setFromMatrixPosition(bones[shIdx].matrixWorld);
          const el = new T.Vector3().setFromMatrixPosition(bones[elIdx].matrixWorld);
          const abd = Math.atan2(side * (el.x - sh.x), sh.y - el.y) * 180 / Math.PI;
          if (bagId.startsWith('crossbody') && clipName === 'Walk') {
            const wrist = bones[elIdx + 1].getWorldPosition(new T.Vector3());
            assert.ok(wrist.z > el.z, 'wrist should lead the elbow outside the satchel');
          }
          if (prevAbd !== null) maxStepDelta = Math.max(maxStepDelta, Math.abs(abd - prevAbd));
          prevAbd = abd;

          const testArm = posedCrossings(bodyMesh, armIds);
          const bodyHits = testArm(bagMesh, bagBodyIds);
          const strapHits = testArm(bagMesh, strapIds);
          assert.equal(bodyHits, 0, `${outfitId}/${bodyKey} ${bagId} ${clipName}@${step}: arm pierced bag body (${bodyHits})`);
          assert.equal(strapHits, 0, `${outfitId}/${bodyKey} ${bagId} ${clipName}@${step}: arm pierced bag strap (${strapHits})`);
        }
        assert.ok(maxStepDelta < 16.0, `${outfitId}/${bodyKey} ${bagId} ${clipName}: smooth arm abduction (maxStepDelta=${maxStepDelta.toFixed(1)}deg)`);
      }

      root.remove(bagMesh);
      bagGeo.dispose();
      rawBag.dispose();
    }
    bodyGeo.dispose();
  }
});

test('BagArmContact.fitSeated keeps handheld and side bags on the bench surface clear of legs, skirts, and arms during Sit', () => {
  const seatedCases = [
    { outfitId: 'cream-navy', bodyKey: 'woman' },
    { outfitId: 'blue-navy-skirt', bodyKey: 'woman' },
    { outfitId: 'blouse-skirt', bodyKey: 'woman' },
    { outfitId: 'cream-navy', bodyKey: 'man' },
    { outfitId: 'cream-navy', bodyKey: 'boy' },
    { outfitId: 'blue-navy-skirt', bodyKey: 'girl' },
  ];
  const seatedBags = ['handbag-left', 'purse-left', 'crossbody-left', 'shoulder-left', 'handbag-right', 'crossbody-right', 'shoulder-right'];

  for (const { outfitId, bodyKey } of seatedCases) {
    const meshPath = path.join(stagingRoot, 'outfits', `${outfitId}-${bodyKey}.mesh.bin`);
    if (!fs.existsSync(meshPath)) continue;
    const { bodyDef, bones, bindPositions } = makeSkeleton(bodyKey);
    const root = new T.Group();
    root.add(bones[0]);
    root.updateMatrixWorld(true);
    const skeleton = new T.Skeleton(bones);
    const bindInverses = skeleton.boneInverses.map(m => m.clone());
    const bodyGeo = loadAnpm(meshPath);
    const bodyMesh = new T.SkinnedMesh(bodyGeo, new T.MeshBasicMaterial());
    bodyMesh.bind(skeleton, new T.Matrix4());
    root.add(bodyMesh);
    const contactRig = new AnimeContactRig(root, bones);

    const si = bodyGeo.attributes.skinIndex;
    const sw = bodyGeo.attributes.skinWeight;
    const legIds = [];
    const armIdsBySide = { 1: [], [-1]: [] };
    for (let i = 0; i < bodyGeo.attributes.position.count; i++) {
      const b0 = si.getX(i);
      if (b0 === 0 || b0 === 1 || b0 === 5 || b0 === 6 || b0 === 8 || b0 === 9 || b0 === 20 || b0 === 21) legIds.push(i);
      else if ((b0 >= 11 && b0 <= 14) || (b0 >= 22 && b0 <= 35)) armIdsBySide[1].push(i);
      else if ((b0 >= 15 && b0 <= 18) || (b0 >= 36 && b0 <= 49)) armIdsBySide[-1].push(i);
    }

    const clipBuf = fs.readFileSync(path.join(publicRoot, bodyDef.clipsFile));
    const clipAB = clipBuf.buffer.slice(clipBuf.byteOffset, clipBuf.byteOffset + clipBuf.byteLength);
    const stride = 3 + manifest.clipBoneCount * 4;
    const sitMeta = bodyDef.clips.find(c => c.name === 'Sit');
    const floats = new Float32Array(clipAB, sitMeta.byteOffset, sitMeta.byteLength / 4);
    const fSit = Math.min(sitMeta.steps, Math.floor((4.0 / sitMeta.duration) * sitMeta.steps));
    const base = fSit * stride;

    for (const bagId of seatedBags) {
      const side = bagId.endsWith('-left') ? 1 : -1;
      const bEntry = manifest.bagMeshes.find(b => b.body === bodyKey && b.bagId === bagId);
      const rawBag = loadAnpm(path.join(publicRoot, bEntry.mesh));
      const bagGeo = fitBagGeometryToOutfit(rawBag, bodyGeo, bagId, bones, bindPositions);
      const bagMesh = new T.SkinnedMesh(bagGeo, new T.MeshBasicMaterial());
      for (let i = 0; i < bindInverses.length; i++) skeleton.boneInverses[i].copy(bindInverses[i]);
      bagMesh.bind(skeleton, new T.Matrix4());
      root.add(bagMesh);

      const bagArm = new BagArmContact(bodyGeo, bagGeo, bagId, skeleton, bindPositions[0].y);
      const bodyEnd = bagGeo.userData.bagFitMeta?.strapStartVert ?? bagGeo.userData.bagFitMeta?.handleStartVert ?? bagGeo.attributes.position.count;
      const bagBodyIds = Array.from({ length: bodyEnd }, (_, i) => i);

      // Pose at Sit@4.0s (including SeatedDrape morph on skirts)
      for (let i = 1; i < bones.length; i++) bones[i].position.copy(bindPositions[i]);
      for (let i = manifest.clipBoneCount; i < bones.length; i++) bones[i].quaternion.identity();
      bones[0].position.set(floats[base], floats[base + 1], floats[base + 2]);
      for (let b = 0; b < manifest.clipBoneCount; b++) {
        const o = base + 3 + b * 4;
        bones[b].quaternion.set(floats[o], floats[o + 1], floats[o + 2], floats[o + 3]);
      }
      if (bodyGeo.userData.drape && bodyMesh.morphTargetInfluences) {
        bodyMesh.morphTargetInfluences.fill(0);
        bodyMesh.morphTargetInfluences[bodyMesh.morphTargetInfluences.length - 1] = 1;
        bones[20].quaternion.identity();
        bones[21].quaternion.identity();
      }
      root.updateMatrixWorld(true);
      contactRig.apply(null, false);
      root.updateMatrixWorld(true);
      bagArm.fitSeated(root, contactRig, 'Sit', bodyMesh, null);
      root.updateMatrixWorld(true);

      if (bagArm.handheldBag) {
        const wrist = bones[bagArm.wristBoneIdx];
        const carry = bones[bagArm.carryBoneIdx];
        const hand = new T.Vector3(0, -1, 0).transformDirection(wrist.matrixWorld);
        const down = new T.Vector3(0, -1, 0).transformDirection(carry.matrixWorld);
        assert.ok(hand.z > 0.85 && down.y < -0.95, 'hand reaches forward while bag stays upright');
      }

      // Verify bottom rests cleanly ON TOP of the 0.490 m bench surface (zero bench penetration!)
      const bPos = bagGeo.attributes.position;
      const bSi = bagGeo.attributes.skinIndex.array;
      const bSw = bagGeo.attributes.skinWeight.array;
      const mats = bones.map((bn, bi) => new T.Matrix4().multiplyMatrices(bn.matrixWorld, skeleton.boneInverses[bi]));
      let minY = Infinity;
      const p = new T.Vector3(), q = new T.Vector3();
      for (let i = 0; i < bodyEnd; i++) {
        p.fromBufferAttribute(bPos, i);
        q.set(0, 0, 0);
        for (let k = 0; k < 4; k++) {
          const w = bSw[i * 4 + k];
          if (w > 0) q.addScaledVector(p.clone().applyMatrix4(mats[bSi[i * 4 + k]]), w);
        }
        if (q.y < minY) minY = q.y;
      }
      assert.ok(minY >= 0.489, `${outfitId}/${bodyKey} ${bagId} Sit@4s pierced bench (minY=${minY.toFixed(4)} < 0.489)`);

      const legHits = posedCrossings(bodyMesh, legIds)(bagMesh, bagBodyIds);
      const armHits = posedCrossings(bodyMesh, armIdsBySide[side])(bagMesh, bagBodyIds);
      assert.equal(legHits, 0, `${outfitId}/${bodyKey} ${bagId} Sit@4s collided with legs/skirt (${legHits})`);
      assert.equal(armHits, 0, `${outfitId}/${bodyKey} ${bagId} Sit@4s collided with bag-side arm (${armHits})`);

      root.remove(bagMesh);
      bagGeo.dispose();
      rawBag.dispose();
    }
    bodyGeo.dispose();
  }
});
