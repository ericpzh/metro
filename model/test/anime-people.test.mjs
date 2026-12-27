import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  generateAnimePerson,
  eligibleOutfitsForBody,
  eligibleStaffCuts,
} from '../src/anime-people/generator.js';
import { parseAnimeMeshBinary, AnimeCharacterRig } from '../src/anime-people/loader.js';
import { resolveLabContact } from '../src/anime-people/contact-rig.js';
import { posedCrossings } from '../scripts/posed-crossings.mjs';
import { ALL_ACTIONS, ACTION_GROUPS, getActionById } from '../src/anime-people/actions.js';
import { STAFF_WORK } from '../src/animation/staff-work.js';
import {
  buildOrbitAngles,
  buildOrbitShowcasePayloads,
  buildShowcasePayloads,
  computeCaptureKey,
  normalizeCaptureRequest,
} from '../../tools/unity-anime-capture.mjs';
import { findBestCapture, resolveFilteredCapture, summarizeCapturedInventory } from '../src/anime-people/capture-filter.js';

const ROOT = resolve(import.meta.dirname, '..', 'public', 'anime-people');
const MANIFEST_PATH = resolve(ROOT, 'manifest.json');

function loadManifest() {
  assert.ok(existsSync(MANIFEST_PATH), `Missing exported manifest at ${MANIFEST_PATH}`);
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
}

test('anime-people exported manifest has complete modular catalogue', () => {
  const m = loadManifest();
  assert.equal(m.schemaVersion, 1);
  assert.equal(m.rights, 'ORIGINAL_PROCEDURAL');
  assert.equal(m.clipBoneCount, 22);
  assert.equal(m.boneNames.length, 50);
  assert.equal(m.bodies.length, 4);
  assert.equal(m.hairs.length, 80);
  assert.equal(m.bagMeshes.length, 40);
  assert.equal(m.outfitDefs.length, 35);
  assert.equal(m.outfitMeshes.length, 112);
  assert.equal(m.cities.length, 12);
  assert.equal(m.staffRoles.length, 7);
  assert.equal(m.hairColors.length, 7);

  // Verify shared textures, per-cut hair atlases, and all body clip binaries exist
  assert.ok(existsSync(resolve(ROOT, m.sharedTextures.hairRamp)));
  assert.ok(existsSync(resolve(ROOT, m.sharedTextures.bagAtlas)));
  for (const h of m.hairs) {
    assert.ok(h.atlas && existsSync(resolve(ROOT, h.atlas)), `Missing hair atlas ${h.atlas}`);
  }
  for (const b of m.bodies) {
    assert.equal(b.bones.length, 50);
    assert.equal(b.clips.length, 46, `Expected 46 clips for ${b.key}, got ${b.clips.length}`);
    assert.ok(existsSync(resolve(ROOT, b.clipsFile)), `Missing clips file ${b.clipsFile}`);
    const names = new Set(b.clips.map(c => c.name));
    for (const base of ['Idle', 'WalkSlow', 'Walk', 'WalkFast']) {
      assert.ok(names.has(base), `Missing clip ${base} on ${b.key}`);
    }
    for (const act of ['Sit', 'Shop', 'Ticket', 'Vending', 'QR', 'Card', 'Escalator', 'EscalatorLeft', 'Lift', 'Toilet', 'Wash', 'Door', 'Wait', 'Queue']) {
      for (const suffix of ['', '_Right', '_Left']) {
        assert.ok(names.has(act + suffix), `Missing clip ${act + suffix} on ${b.key}`);
      }
    }
  }

  // Spot-check all outfit & staff files exist on disk
  for (const o of m.outfitMeshes) {
    assert.ok(existsSync(resolve(ROOT, o.mesh)), `Missing outfit mesh ${o.mesh}`);
    assert.ok(existsSync(resolve(ROOT, o.atlas)), `Missing outfit atlas ${o.atlas}`);
  }
  for (const meshRel of m.staffMeshes) {
    assert.ok(existsSync(resolve(ROOT, meshRel)), `Missing staff mesh ${meshRel}`);
  }
  for (const city of m.cities) {
    for (const role of m.staffRoles) {
      const entry = m.staffCities[city]?.[role.key];
      assert.ok(entry, `Missing staff entry ${city}/${role.key}`);
      for (const body of ['woman', 'man']) {
        assert.ok(existsSync(resolve(ROOT, entry[body].atlas)), `Missing staff atlas ${entry[body].atlas}`);
      }
    }
  }
});

test('anime-people binary mesh parser validates geometry and skinning weights', () => {
  const m = loadManifest();
  const meshPaths = [
    ...m.outfitMeshes.map(x => x.mesh),
    ...m.hairs.map(x => x.mesh),
    ...m.bagMeshes.map(x => x.mesh),
    ...m.staffMeshes,
  ];
  for (const rel of meshPaths) {
    const buf = readFileSync(resolve(ROOT, rel));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const geo = parseAnimeMeshBinary(ab);
    const pos = geo.getAttribute('position');
    const skinIdx = geo.getAttribute('skinIndex');
    const skinW = geo.getAttribute('skinWeight');
    const idx = geo.getIndex();
    assert.ok(pos.count > 20, `${rel} should have >20 vertices`);
    assert.ok(idx.count > 0 && idx.count % 3 === 0, `${rel} should have valid triangle indices`);
    // A rebake can change subdivision counts without changing the asset ID.
    // Detect a stale vertex buffer before it renders as spikes in either viewer.
    assert.ok(idx.array.every(i => i < pos.count), `${rel} triangle outside vertex buffer`);
    assert.ok(pos.array.every(Number.isFinite), `${rel} invalid position`);
    for (let i = 0; i < pos.count; i++) {
      const sum = skinW.getX(i) + skinW.getY(i) + skinW.getZ(i) + skinW.getW(i);
      assert.ok(Math.abs(sum - 1) < 1e-3, `${rel} vertex ${i} skin weight sum ${sum} != 1`);
      for (const bi of [skinIdx.getX(i), skinIdx.getY(i), skinIdx.getZ(i), skinIdx.getW(i)]) {
        assert.ok(bi >= 0 && bi < 50, `${rel} bone index ${bi} out of range`);
      }
    }
  }
});

test('cream shirt is grounded, finite, and skinned cleanly across all 4 bodies', () => {
  const shirts = loadManifest().outfitMeshes.filter(o => o.outfitId === 'cream-navy');
  assert.equal(shirts.length, 4);
  for (const { body, mesh } of shirts) {
    const bytes = readFileSync(resolve(ROOT, mesh));
    const geo = parseAnimeMeshBinary(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const pos = geo.getAttribute('position');
    geo.computeBoundingBox();
    const isChild = body === 'boy' || body === 'girl';
    assert.ok(geo.boundingBox.min.y > -0.02 && geo.boundingBox.min.y < 0.04, `${mesh} grounded minY=${geo.boundingBox.min.y}`);
    assert.ok(geo.boundingBox.max.y > (isChild ? 1.15 : 1.55) && geo.boundingBox.max.y < 1.95, `${mesh} height maxY=${geo.boundingBox.max.y}`);
    assert.ok(pos.count > 2000 && pos.count < 25000, `${mesh} Blender vertex budget`);
    geo.dispose();
  }
});

test('universal people generator matches passenger 40/40/10/10 and dyed-hair rates', () => {
  const m = loadManifest();
  const N = 20000;
  const bodies = { man: 0, woman: 0, boy: 0, girl: 0 };
  const dyedByBody = { man: 0, woman: 0, boy: 0, girl: 0 };
  const dyedColors = new Map();
  const cutsByWoman = new Array(10).fill(0);

  // Determinism check
  assert.deepEqual(
    generateAnimePerson(m, { type: 'passenger', seed: 4242 }),
    generateAnimePerson(m, { type: 'passenger', seed: 4242 })
  );

  for (let i = 1; i <= N; i++) {
    const p = generateAnimePerson(m, { type: 'passenger', seed: i });
    bodies[p.body]++;
    if (p.hairColor !== 'black') {
      dyedByBody[p.body]++;
      dyedColors.set(p.hairColor, (dyedColors.get(p.hairColor) ?? 0) + 1);
    }
    if (p.body === 'woman') cutsByWoman[p.cutIndex]++;
    assert.ok(eligibleOutfitsForBody(m, p.body).some(o => o.id === p.outfitId));
  }

  assert.ok(Math.abs(bodies.man / N - 0.40) < 0.015, `man share=${bodies.man / N}`);
  assert.ok(Math.abs(bodies.woman / N - 0.40) < 0.015, `woman share=${bodies.woman / N}`);
  assert.ok(Math.abs(bodies.boy / N - 0.10) < 0.01, `boy share=${bodies.boy / N}`);
  assert.ok(Math.abs(bodies.girl / N - 0.10) < 0.01, `girl share=${bodies.girl / N}`);

  const womanDyeRate = dyedByBody.woman / bodies.woman;
  const manDyeRate = dyedByBody.man / bodies.man;
  assert.ok(womanDyeRate > 0.04 && womanDyeRate < 0.062, `woman dye rate=${womanDyeRate}`);
  assert.ok(manDyeRate > 0.006 && manDyeRate < 0.016, `man dye rate=${manDyeRate}`);
  assert.equal(dyedByBody.boy, 0);
  assert.equal(dyedByBody.girl, 0);
  assert.equal(dyedColors.size, 6, 'all 6 dyed commuter shades should appear');

  // Uniform hairstyles for woman
  for (let c = 0; c < 10; c++) {
    const share = cutsByWoman[c] / bodies.woman;
    assert.ok(share > 0.08 && share < 0.12, `woman cut ${c} share=${share}`);
  }
});

test('universal people generator matches staff 60/40 and 100% black hair rules', () => {
  const m = loadManifest();
  const N = 5000;
  const bodies = { man: 0, woman: 0 };

  for (let i = 1; i <= N; i++) {
    const s = generateAnimePerson(m, { type: 'staff', seed: i });
    assert.equal(s.type, 'staff');
    assert.equal(s.hairColor, 'black');
    assert.ok(s.body === 'man' || s.body === 'woman');
    bodies[s.body]++;
    const info = m.staffCities[s.city]?.[s.role];
    assert.ok(info, `Valid staff city/role ${s.city}/${s.role}`);
    assert.equal(s.hatCompressed, Boolean(info.hasHat));
    const allowed = eligibleStaffCuts(m, s.body, s.role, Boolean(info.hasHat));
    assert.ok(allowed.includes(s.cutIndex));
  }

  assert.ok(Math.abs(bodies.man / N - 0.60) < 0.025, `staff man share=${bodies.man / N}`);
  assert.ok(Math.abs(bodies.woman / N - 0.40) < 0.025, `staff woman share=${bodies.woman / N}`);
});

function fileStore(m) {
  return {
    manifest: m,
    async loadManifest() { return m; },
    async loadGeometry(rel) {
      const buf = readFileSync(resolve(ROOT, rel));
      return parseAnimeMeshBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    },
    async loadTexture() { return null; },
    async loadClipBuffer(bodyKey) {
      const b = m.bodies.find(x => x.key === bodyKey);
      const buf = readFileSync(resolve(ROOT, b.clipsFile));
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  };

}

test('posed bag, strap and short coat clear the walking layers and release on seek', async () => {
  const store = fileStore(loadManifest());
  store.loadTexture = async () => ({});
  const rig = new AnimeCharacterRig(store);
  for (const [body, outfitId, bagId] of [
    ['girl', 'rose-slate-skirt', 'crossbody-left'],
    ['woman', 'street-trench', 'crossbody-right'],
    ['girl', 'blouse-skirt', 'shoulder-left'],
    ['man', 'street-field', 'crossbody-right'],
    ['boy', 'street-field', 'crossbody-left'],
  ]) {
    await rig.applySpec({ type: 'passenger', body, outfitId, bagId, hairColor: 'black' });
    const { bodyMesh, bagMesh, garmentContact: g } = rig;
    const pos = bagMesh.geometry.attributes.position;
    const bind = pos.array.slice();
    const bag = Array.from({ length: pos.count }, (_, i) => i);
    const torso = [];
    const { skinIndex } = bodyMesh.geometry.attributes;
    for (let i = 0; i < skinIndex.count; i++) {
      if ([0, 1, 5, 8, 20, 21].includes(skinIndex.getX(i))) torso.push(i);
    }
    assert.equal(rig.bagOutline.geometry, bagMesh.geometry);
    if (outfitId === 'street-field') assert.ok(g.coat?.outer.length && g.coat.inner.length);
    for (const clip of ['Idle', 'WalkSlow', 'Walk', 'WalkFast']) {
      for (let j = 0; j < 8; j++) {
        rig.sampleClip(clip, rig.clipDuration(clip) * j / 8);
        rig.root.updateMatrixWorld(true);
        const label = [body, outfitId, bagId, clip, j].join('/');
        const hits = posedCrossings(bodyMesh, torso);
        assert.equal(hits(bagMesh, bag), 0, label + ' bag and strap');
        assert.equal(hits(bodyMesh, g.hands.flat()), 0, label + ' fingers');
        if (g.coat) assert.equal(posedCrossings(bodyMesh, g.coat.outer)(bodyMesh, g.coat.inner), 0, label + ' jacket');
      }
    }
    rig.sampleClip('Walk', 0.23);
    const walk = pos.array.slice();
    assert.notDeepEqual(walk, bind);
    rig.sampleClip('Sit', 4);
    assert.deepEqual(pos.array, bind);
    rig.sampleClip('Walk', 0.23);
    assert.deepEqual(pos.array, walk);
  }
});

test('seated sleeves follow forearm bones without floating off the wrist', async () => {
  const T = await import('three');
  const rig = new AnimeCharacterRig(fileStore(loadManifest()));
  const p0 = new T.Vector3(), p1 = new T.Vector3();
  for (const [body, outfitId, bagId] of [
    ['woman', 'street-field', 'handbag-right'],
    ['woman', 'street-field', 'none'],
    ['woman', 'street-trench', 'none'],
    ['woman', 'blouse-skirt', 'none'],
    ['boy', 'street-field', 'handbag-left'],
  ]) {
    await rig.applySpec({ type: 'passenger', body, outfitId, bagId, hairColor: 'black' });
    rig.sampleClip('Sit', 5);
    rig.root.updateMatrixWorld(true);
    const mesh = rig.bodyMesh, g = rig.garmentContact;
    const dst = mesh.geometry.attributes.position, src = g.source.attributes.position;
    const { skinIndex, skinWeight } = g.source.attributes;
    const saved = dst.array.slice();
    const posed = new Map();
    g.arms.forEach((arm, idx) => {
      const fBone = idx ? 16 : 12;
      const E0 = new T.Vector3().setFromMatrixPosition(g.skeleton.boneInverses[fBone].clone().invert());
      const W0 = new T.Vector3().setFromMatrixPosition(g.skeleton.boneInverses[fBone + 1].clone().invert());
      const fDir = W0.clone().sub(E0).normalize();
      for (const i of arm) {
        if (skinIndex.getX(i) !== fBone || skinWeight.getX(i) <= 0.98) continue;
        if (p1.fromBufferAttribute(src, i).sub(E0).dot(fDir) < 0.062 * g.scale) continue;
        posed.set(i, mesh.getVertexPosition(i, new T.Vector3()));
      }
    });
    assert.ok(posed.size > 50, `${body}/${outfitId} should have forearm sleeve vertices`);
    dst.array.set(src.array);
    let maxDrift = 0;
    for (const [i, after] of posed) {
      mesh.getVertexPosition(i, p0);
      maxDrift = Math.max(maxDrift, after.distanceTo(p0));
    }
    dst.array.set(saved);
    assert.ok(maxDrift < 0.001, `${body}/${outfitId}/${bagId} forearm sleeve drifted ${(maxDrift * 1000).toFixed(1)} mm off bone`);
  }
});

test('seated palms and fingers clear the final morphed skirt', async () => {
  const rig = new AnimeCharacterRig(fileStore(loadManifest()));
  for (const body of ['girl', 'woman']) {
    for (const outfitId of ['blouse-skirt', 'street-cardigan', 'rose-slate-skirt']) {
      await rig.applySpec({ type: 'passenger', body, outfitId, bagId: 'none', hairColor: 'black' });
      for (const clip of ['Sit', 'Toilet']) {
        rig.sampleClip(clip, 4);
        rig.root.updateMatrixWorld(true);
        const { hands, seated } = rig.garmentContact;
        const testLap = posedCrossings(rig.bodyMesh, seated.panels);
        for (const hand of hands) {
          assert.ok(hand.length > 100);
          assert.equal(testLap(rig.bodyMesh, hand), 0, [body, outfitId, clip].join('/'));
        }
      }
    }
  }
});

test('long skirt rolls over the knees, hangs below them and releases when standing', async () => {
  const T = await import('three');
  const m = loadManifest();
  const rig = new AnimeCharacterRig(fileStore(m));
  const p = new T.Vector3();
  for (const body of ['girl', 'woman']) {
    for (const outfitId of ['blouse-skirt', 'rose-slate-skirt', 'street-cardigan']) {
      await rig.applySpec(generateAnimePerson(m, { type: 'passenger', body, outfitId, seed: 11, bagId: 'purse-left' }));
      const mesh = rig.bodyMesh;
      const geo = mesh.geometry;
      assert.equal(geo.userData.drape.length, 3);
      const moving = geo.morphAttributes.position[2];
      const rest = rig.garmentContact?.source.attributes.position ?? geo.attributes.position;
      for (const [clip, t] of [['Sit', 4], ['Sit_Right', 4], ['Toilet', 4]]) {
        rig.sampleClip(clip, t);
        const knee = rig.bones[6].getWorldPosition(new T.Vector3());
        const waist = rig.bones[0].position;
        let maxZ = -Infinity, bottom = Infinity, count = 0, movingCount = 0;
        for (let i = 0; i < rest.count; i++) {
          if (moving.getY(i) === 0) continue;
          movingCount++;
          mesh.getVertexPosition(i, p);
          maxZ = Math.max(maxZ, p.z);
          bottom = Math.min(bottom, p.y);
          if (rest.getZ(i) < .08 || Math.abs(rest.getX(i)) > .04 || rest.getY(i) > .355 * rig.bindPositions[0].y) continue;
          assert.ok(p.z > knee.z + .035 && p.z < knee.z + .115, body + ' ' + outfitId + ' hem must stay close to shin');
          // SeatedGarment cushions the upper hem band near the toilet rim (front=0.194 m) while
          // bench Sit/Sit_Right hangs freely >6 cm below the knee.
          const minDrop = clip === 'Toilet' ? .04 : .06;
          assert.ok(p.y < knee.y - minDrop, body + ' ' + outfitId + ' hem must fall below knee');
          count++;
        }
        if (outfitId === 'rose-slate-skirt') {
          // Short summer sundress rests flush over seated thighs without jutting past the knee.
          assert.ok(movingCount > 100 && maxZ < knee.z && bottom > waist.y - .32, body + ' ' + outfitId);
        } else {
          assert.ok(count >= 3 && maxZ < knee.z + .12 && bottom > waist.y - .32, body + ' ' + outfitId);
        }
        assert.deepEqual(rig.bodyOutline.morphTargetInfluences, mesh.morphTargetInfluences);
      }
      rig.sampleClip('Sit', 1.2);
      assert.ok(mesh.morphTargetInfluences.some(w => w > 0 && w < 1));
      rig.sampleClip('Walk', .1);
      assert.deepEqual(mesh.morphTargetInfluences, [0, 0, 0]);
    }
  }
});

test('only the hand carrying a handle curls, and switching bags releases it', async () => {
  const m = loadManifest();
  const rig = new AnimeCharacterRig(fileStore(m));
  const spec = generateAnimePerson(m, { type: 'passenger', seed: 101, body: 'woman' });
  for (const bagId of ['handbag-left', 'purse-right', 'none']) {
    await rig.applySpec({ ...spec, outfitId: 'cream-navy', bagId });
    for (const clip of ['Walk', 'Idle', 'Sit']) {
      rig.sampleClip(clip, .28);
      for (const [side, start] of [['left', 22], ['right', 36]]) {
        for (let j = 0; j < 4; j++) {
          const bend = 2 * Math.acos(rig.bones[start + 3 + j * 3].quaternion.w);
          assert.equal(bend > 1, bagId.endsWith(side), `${clip} ${bagId} ${side} digit ${j}`);
        }
      }
    }
  }
});

test('swapping outfit or switching passenger to staff mid-walk preserves bind-pose boneInverses', async () => {
  const m = loadManifest();
  const rig = new AnimeCharacterRig(fileStore(m));
  const pSpec = generateAnimePerson(m, { type: 'passenger', seed: 101, body: 'woman' });
  await rig.applySpec(pSpec);
  const initialInverses = rig.skeleton.boneInverses.map(mat => Array.from(mat.elements));

  // Pose rig mid-walk, then swap to staff on the same body AND another outfit on the same body
  rig.sampleClip('Walk', 0.37);
  const sSpec = generateAnimePerson(m, { type: 'staff', seed: 202, body: 'woman', city: 'guangzhou', role: 'security' });
  await rig.applySpec(sSpec);

  for (let i = 0; i < initialInverses.length; i++) {
    const cur = rig.skeleton.boneInverses[i].elements;
    for (let k = 0; k < 16; k++) {
      assert.ok(
        Math.abs(cur[k] - initialInverses[i][k]) < 1e-6,
        `boneInverse[${i}][${k}] drifted after mid-walk swap: ${cur[k]} vs ${initialInverses[i][k]}`
      );
    }
  }
});

test('Reader reach leaves the walking body and opposite arm untouched', async () => {
  const T = await import('three');
  const m = loadManifest();
  const rig = new AnimeCharacterRig(fileStore(m));
  for (const body of ['woman', 'man', 'girl', 'boy']) {
    await rig.applySpec(generateAnimePerson(m, { type: 'passenger', seed: 101, body }));
    for (const side of [-1, 1]) {
      const checkFace = (prop, normal) => {
        const face = new T.Vector3(0, -1, 0).applyNormalMatrix(new T.Matrix3().getNormalMatrix(prop.matrixWorld));
        assert.ok(face.dot(normal) < -0.999999, body + ' ' + prop.name);
      };
      const slope = new T.Vector3(0, .170, -.232).normalize();
      const vertical = new T.Vector3(0, 0, -1);
      rig.sampleClip('Walk', 0.25);
      const before = rig.bones.map(b => b.matrixWorld.clone());
      rig.sampleClip('Walk', 0.25, {
        mode: 'reader', side, amount: 1,
        target: new T.Vector3(side * 0.5, 0.688, 0.24),
        direction: slope,
      });
      const arm = side > 0 ? 11 : 15;
      for (let i = 0; i < 19; i++) {
        if (i >= arm && i < arm + 4) continue;
        assert.deepEqual(rig.bones[i].matrixWorld.elements, before[i].elements, body + ' ' + rig.bones[i].name);
      }
      assert.ok(!rig.bones[arm + 2].matrixWorld.equals(before[arm + 2]));
      const card = rig.contactRig.payment;
      checkFace(card, slope);
      assert.equal(card.name, 'Transit card');
      assert.equal(card.parent, rig.bones[arm + 2]);
      rig.sampleClip('Walk', 0.25, {
        mode: 'phone', side, amount: 1,
        target: new T.Vector3(side * 0.5, 0.768, 0.24),
        direction: vertical,
      });
      assert.equal(card.visible, false);
      checkFace(rig.contactRig.payment, vertical);
      assert.equal(rig.contactRig.payment.name, 'Phone');
      assert.equal(rig.contactRig.payment.parent, rig.bones[arm + 2]);
      rig.sampleClip('Walk', 0.5);
      assert.equal(rig.contactRig.payment.visible, false);
    }
  }
});

test('QR and Card gate animations keep legs still while standing to scan and walk only when the body moves', async () => {
  const m = loadManifest();
  const rig = new AnimeCharacterRig(fileStore(m));
  const legBoneIndices = [0, 5, 6, 7, 8, 9, 10]; // Hips + Left/Right Thigh, Leg, Foot

  for (const body of ['woman', 'man', 'girl', 'boy']) {
    const spec = generateAnimePerson(m, { type: 'passenger', seed: 101, body });
    await rig.applySpec(spec);

    for (const actionId of ['QR', 'Card']) {
      // 1. Stationary scanning phase (0.0 .. 3.8 s): body does not move, so legs must not move.
      const c0 = resolveLabContact(actionId, 0.0, rig, null, spec, '');
      const s0 = rig.sampleClip(actionId, 0.0, c0);
      assert.equal(s0.duration, 8, `${body} ${actionId} keeps 8s duration`);
      assert.equal(s0.loop, false, `${body} ${actionId} stays non-looping`);
      const z0 = rig.root.position.z;
      const standHip = rig.bones[0].position.clone();
      const standQuats = legBoneIndices.map(i => rig.bones[i].quaternion.clone());

      for (const t of [0.8, 1.5, 2.2, 3.0, 3.8]) {
        const c = resolveLabContact(actionId, t, rig, null, spec, '');
        rig.sampleClip(actionId, t, c);
        assert.equal(rig.root.position.z, z0, `${body} ${actionId} body stationary at t=${t}`);
        assert.ok(rig.bones[0].position.distanceTo(standHip) < 1e-6, `${body} ${actionId} hips still at t=${t}`);
        for (let k = 0; k < legBoneIndices.length; k++) {
          const b = rig.bones[legBoneIndices[k]];
          assert.ok(b.quaternion.angleTo(standQuats[k]) < 1e-5, `${body} ${actionId} ${b.name} still at t=${t}`);
        }
        if (t >= 1.5 && t <= 3.0) {
          assert.equal(rig.contactRig.payment?.visible, true, `${body} ${actionId} holds payment prop while scanning at t=${t}`);
        }
      }

      // 2. Walk-through phase (3.8 .. 7.2 s): body advances and legs stride.
      let maxThighDelta = 0;
      for (const t of [4.6, 5.2, 5.8, 6.4]) {
        const c = resolveLabContact(actionId, t, rig, null, spec, '');
        rig.sampleClip(actionId, t, c);
        assert.ok(rig.root.position.z > z0 + 0.05, `${body} ${actionId} body moving at t=${t}`);
        maxThighDelta = Math.max(
          maxThighDelta,
          rig.bones[5].quaternion.angleTo(standQuats[1]),
          rig.bones[8].quaternion.angleTo(standQuats[4]),
        );
      }
      assert.ok(maxThighDelta > 0.12, `${body} ${actionId} legs should stride while walking through gate, got ${maxThighDelta}`);

      // 3. Post-gate stop (7.2 .. 8.0 s): body stopped again, so legs must not move.
      const cStop = resolveLabContact(actionId, 7.2, rig, null, spec, '');
      rig.sampleClip(actionId, 7.2, cStop);
      const zStop = rig.root.position.z;
      const stopQuats = legBoneIndices.map(i => rig.bones[i].quaternion.clone());
      for (const t of [7.5, 8.0]) {
        const c = resolveLabContact(actionId, t, rig, null, spec, '');
        rig.sampleClip(actionId, t, c);
        assert.equal(rig.root.position.z, zStop, `${body} ${actionId} body stopped at t=${t}`);
        for (let k = 0; k < legBoneIndices.length; k++) {
          const b = rig.bones[legBoneIndices[k]];
          assert.ok(b.quaternion.angleTo(stopQuats[k]) < 1e-5, `${body} ${actionId} ${b.name} still after stop at t=${t}`);
        }
      }
    }
  }
});

test('AnimeContactRig poses relaxed fingers during walk and reaches exact button target with pointing index', async () => {
  const T = await import('three');
  const m = loadManifest();
  const rig = new AnimeCharacterRig(fileStore(m));
  await rig.applySpec(generateAnimePerson(m, { type: 'passenger', seed: 101, body: 'woman' }));

  // 1. Walk: all 28 finger bones (22..49) must have relaxed curl (non-identity)
  rig.sampleClip('Walk', 0.25);
  for (let i = 22; i < 50; i++) {
    const angle = 2 * Math.acos(Math.min(1, Math.abs(rig.bones[i].quaternion.w)));
    assert.ok(angle > 0.05, `finger bone ${i} (${rig.bones[i].name}) should have relaxed curl, got ${angle}`);
  }

  // 2. Button contact (Right hand = side -1): index finger straight (~0 deg), middle/ring/little curled (> 35 deg),
  //    and the posed index fingertip pad reaches the target button within 2 cm!
  const target = new T.Vector3(-0.24, 1.04, 0.42);
  rig.sampleClip('Vending', 3.0, {
    mode: 'button',
    side: -1,
    target,
    direction: new T.Vector3(0, 0, 1),
    amount: 1.0,
  });
  const rightIndexAngle = 2 * Math.acos(Math.min(1, Math.abs(rig.bones[38].quaternion.w))); // RightIndex
  const rightMiddleAngle = 2 * Math.acos(Math.min(1, Math.abs(rig.bones[41].quaternion.w))); // RightMiddle
  assert.ok(rightIndexAngle < 0.05, `RightIndex should be straight when pressing button, got ${rightIndexAngle}`);
  assert.ok(rightMiddleAngle > 0.65, `RightMiddle should be curled when pressing button, got ${rightMiddleAngle}`);

  rig.root.updateMatrixWorld(true);
  const tipWorld = rig.bones[40].localToWorld(rig.contactRig.right.tip.clone());
  const err = tipWorld.distanceTo(target);
  assert.ok(err < 0.02, `Right index fingertip should reach vending button target within 2 cm, got ${(err * 100).toFixed(2)} cm`);
});

test('Unity vs Web comparison manifest and all 24 snapshots exist', () => {
  const compareRoot = resolve(ROOT, 'compare');
  const compareManifestPath = resolve(compareRoot, 'manifest.json');
  assert.ok(existsSync(compareManifestPath), 'Missing compare/manifest.json');
  const cm = JSON.parse(readFileSync(compareManifestPath, 'utf8'));
  assert.equal(cm.subjects.length, 6);
  let totalImages = 0;
  for (const subj of cm.subjects) {
    assert.equal(subj.angles.length, 4);
    for (const ang of subj.angles) {
      assert.ok(existsSync(resolve(compareRoot, ang.unityImage)), `Missing snapshot ${ang.unityImage}`);
      totalImages++;
    }
  }
  assert.equal(totalImages, 24);
});

test('all 36 human actions cover locomotion, stairs, escalators, activities, and all 14 staff tasks', async () => {
  const m = loadManifest();
  assert.equal(ALL_ACTIONS.length, 36);
  const ids = new Set(ALL_ACTIONS.map(a => a.id));
  assert.equal(ids.size, 36, 'all action IDs must be unique');
  const groupIds = new Set(ACTION_GROUPS.map(g => g.id));
  for (const a of ALL_ACTIONS) {
    assert.ok(groupIds.has(a.group), `Unknown group ${a.group} on ${a.id}`);
    assert.ok(a.duration > 0, `Positive duration required on ${a.id}`);
  }
  assert.ok(ids.has('StairsUp'));
  assert.ok(ids.has('StairsDown'));
  assert.ok(ids.has('EscalatorDown'));
  assert.ok(ids.has('EscalatorDownLeft'));
  assert.equal(getActionById('OfficeTyping').id, 'StaffOffice');

  const staffTasksInRegistry = new Set(ALL_ACTIONS.filter(a => a.staffTask).map(a => a.staffTask));
  for (const task of Object.keys(STAFF_WORK)) {
    assert.ok(staffTasksInRegistry.has(task), `Missing staff work action for task '${task}'`);
  }

  // Exercise StairsUp, StairsDown, and all 14 staff work animations on a real rig.
  const T = await import('three');
  const { stairWalkTime } = await import('../src/anime-people/contact-rig.js');
  const rig = new AnimeCharacterRig(fileStore(m));
  await rig.applySpec(generateAnimePerson(m, { type: 'passenger', seed: 101, body: 'woman' }));
  for (const dir of [1, -1]) {
    let maxFwdThighDeg = 0;
    let maxFwdKneeDeg = 0;
    for (let s = 0; s < 24; s++) {
      const along = 1.2 + s * 0.03;
      const rootY = (dir > 0 ? 0 : 2.5) + (along / 3.5) * (dir * 2.5);
      rig.root.position.set(0, rootY, 0);
      const stairContact = {
        mode: 'stairs',
        run: 3.5,
        rise: dir * 2.5,
        along,
        startY: dir > 0 ? 0 : 2.5,
      };
      rig.sampleClip('Walk', stairWalkTime(stairContact, 1.12), stairContact);
      for (const b of rig.bones) {
        assert.ok(b.quaternion.toArray().every(Number.isFinite), `Non-finite bone quat in stairs (${dir})`);
      }
      for (const h of [5, 8]) {
        const hip = rig.root.worldToLocal(rig.bones[h].getWorldPosition(new T.Vector3()));
        const knee = rig.root.worldToLocal(rig.bones[h + 1].getWorldPosition(new T.Vector3()));
        const foot = rig.root.worldToLocal(rig.bones[h + 2].getWorldPosition(new T.Vector3()));
        const upper = knee.clone().sub(hip).normalize();
        const lower = foot.clone().sub(knee).normalize();
        const thighFwdDeg = Math.atan2(upper.z, -upper.y) * 180 / Math.PI;
        const kneeBendDeg = Math.acos(Math.max(-1, Math.min(1, upper.dot(lower)))) * 180 / Math.PI;
        maxFwdThighDeg = Math.max(maxFwdThighDeg, thighFwdDeg);
        if (foot.z > 0.02) maxFwdKneeDeg = Math.max(maxFwdKneeDeg, kneeBendDeg);
      }
    }
    assert.ok(maxFwdThighDeg < 45, `Stair thigh lift too dramatic (dir=${dir}): ${maxFwdThighDeg.toFixed(1)}°`);
    assert.ok(maxFwdKneeDeg < 74, `Stair front knee bend too dramatic (dir=${dir}): ${maxFwdKneeDeg.toFixed(1)}°`);

    // Arm swing stays synced 1:1 contralaterally with each stair step:
    // at uEff = 6 (left foot forward) -> right wrist forward; at uEff = 7 (right foot forward) -> left wrist forward.
    const pitch = 3.5 / 15;
    const uShift = dir > 0 ? 0.30 : 0.0;
    // Compare against the same Walk sample so its baked sway cannot pass
    // for stair weight transfer. Check both support legs at midstance.
    for (const phase of [6.5, 7.5]) {
      const along = (phase - uShift) * pitch;
      const c = { mode: 'stairs', run: 3.5, rise: dir * 2.5, along, startY: dir > 0 ? 0 : 2.5 };
      rig.root.position.set(0, c.startY + along * c.rise / c.run, 0);
      const time = stairWalkTime(c);
      rig.sampleClip('Walk', time);
      const chest = rig.bones[1].quaternion.clone();
      const hips = rig.bones[0].quaternion.clone();
      rig.sampleClip('Walk', time, c);
      const delta = new T.Euler().setFromQuaternion(chest.invert().multiply(rig.bones[1].quaternion));
      assert.ok(hips.angleTo(rig.bones[0].quaternion) < 1e-5);
      assert.ok(delta.z * (phase === 6.5 ? -1 : 1) > 0.015);
      assert.ok(dir > 0 ? delta.x > 0.05 && delta.x < 0.11 : delta.x > 0 && delta.x < 0.04);
    }
    for (const [uEff, expectRightArmFwd] of [[6.0, true], [7.0, false]]) {
      const along = (uEff - uShift) * pitch;
      const rootY = (dir > 0 ? 0 : 2.5) + (along / 3.5) * (dir * 2.5);
      rig.root.position.set(0, rootY, 0);
      const c = { mode: 'stairs', run: 3.5, rise: dir * 2.5, along, startY: dir > 0 ? 0 : 2.5 };
      rig.sampleClip('Walk', stairWalkTime(c, 1.12), c);
      const lFoot = rig.root.worldToLocal(rig.bones[7].getWorldPosition(new T.Vector3()));
      const rFoot = rig.root.worldToLocal(rig.bones[10].getWorldPosition(new T.Vector3()));
      const lWrist = rig.root.worldToLocal(rig.bones[13].getWorldPosition(new T.Vector3()));
      const rWrist = rig.root.worldToLocal(rig.bones[17].getWorldPosition(new T.Vector3()));
      if (expectRightArmFwd) {
        assert.ok(lFoot.z > rFoot.z + 0.08, `Expected left foot forward at uEff=${uEff} (dir=${dir})`);
        assert.ok(rWrist.z > lWrist.z + 0.15, `Expected right arm forward when left foot steps forward (dir=${dir})`);
      } else {
        assert.ok(rFoot.z > lFoot.z + 0.08, `Expected right foot forward at uEff=${uEff} (dir=${dir})`);
        assert.ok(lWrist.z > rWrist.z + 0.15, `Expected left arm forward when right foot steps forward (dir=${dir})`);
      }
    }
  }

  await rig.applySpec(generateAnimePerson(m, { type: 'staff', seed: 202, body: 'woman', city: 'guangzhou', role: 'office' }));
  for (const act of ALL_ACTIONS.filter(a => a.staffTask)) {
    rig.sampleClip(act.seated ? 'Sit' : 'Wait', act.seated ? 5.0 : 0.0, {
      mode: 'staff-work',
      task: act.staffTask,
      time: act.duration * 0.4,
    });
    for (const b of rig.bones) {
      assert.ok(b.quaternion.toArray().every(Number.isFinite), `Non-finite bone quat in ${act.id}`);
    }
  }

  // Ticket booth and help desk staff sit and type with alternating fingers right on the booth keyboard.
  rig.root.position.set(0, 0, 0);
  await rig.applySpec(generateAnimePerson(m, { type: 'staff', seed: 203, body: 'woman', city: 'guangzhou', role: 'ticketing' }));
  for (const task of ['ticketBooth', 'helpDesk']) {
    const act = ALL_ACTIONS.find(a => a.staffTask === task);
    assert.equal(act.seated, true, `${task} must be seated`);
    assert.equal(act.typing, true, `${task} must be flagged as typing`);
    let minAngle = Infinity, maxAngle = -Infinity;
    for (let i = 0; i < 18; i++) {
      rig.sampleClip('Sit', 5.0, { mode: 'staff-work', task, time: 1.5 + i * 0.05 });
      const idx = rig.bones[38]; // RightIndex
      const angle = 2 * Math.acos(Math.min(1, Math.abs(idx.quaternion.w))) * (180 / Math.PI);
      minAngle = Math.min(minAngle, angle);
      maxAngle = Math.max(maxAngle, angle);
      rig.root.updateMatrixWorld(true);
      const tipWorld = rig.bones[40].localToWorld(rig.contactRig.right.tip.clone());
      assert.ok(tipWorld.y >= 0.775 && tipWorld.y <= 0.845, `${task} right fingertip Y=${tipWorld.y.toFixed(3)} out of booth keyboard band`);
      assert.ok(tipWorld.z >= 0.18 && tipWorld.z <= 0.31, `${task} right fingertip Z=${tipWorld.z.toFixed(3)} out of booth keyboard band`);
    }
    assert.ok(maxAngle - minAngle > 5, `${task} fingers must alternate while typing (span=${(maxAngle - minAngle).toFixed(1)} deg)`);
  }
});

test('unity capture request normalization clamps resolutions safely and hashes deterministically', () => {
  const stillReq = normalizeCaptureRequest({
    mode: 'still',
    width: 4096,
    height: 4096,
    spec: { type: 'passenger', body: 'woman', outfitId: 'cream-navy', cutIndex: 7, hairColor: 'black' },
    action: 'Walk',
    sampleTime: 0.281234,
    camera: { mode: 'exact', fov: 35, threePosition: [2.3, 1.85, 4.1], threeTarget: [0, 0.92, 0] },
  });
  assert.equal(stillReq.width, 4096);
  assert.equal(stillReq.height, 4096);
  assert.equal(stillReq.sampleTime, 0.28);
  assert.equal(computeCaptureKey(stillReq), computeCaptureKey({ ...stillReq }));

  const vidReq = normalizeCaptureRequest({
    mode: 'video',
    width: 4095,
    height: 4095,
    fps: 60,
    spec: { type: 'staff', body: 'man', city: 'shanghai', role: 'security', hairColor: 'honey-blonde' },
    action: 'StaffDetector',
  });
  assert.equal(vidReq.width, 3840);
  assert.equal(vidReq.height, 2160);
  assert.equal(vidReq.width % 2, 0);
  assert.equal(vidReq.height % 2, 0);
  assert.equal(vidReq.spec.hairColor, 'black', 'staff hair must normalize to black');
  assert.notEqual(computeCaptureKey(stillReq), computeCaptureKey(vidReq));
});

test('showcase preset covers all 36 actions, all 35 outfits, all 4 bodies, all 12 cities, and all 7 staff roles', () => {
  const m = loadManifest();
  const payloads = buildShowcasePayloads(m);
  const actions = new Set(payloads.map(p => p.action));
  const outfits = new Set(payloads.filter(p => p.spec.type === 'passenger').map(p => p.spec.outfitId));
  const bodies = new Set(payloads.filter(p => p.spec.type === 'passenger').map(p => p.spec.body));
  const cities = new Set(payloads.filter(p => p.spec.type === 'staff').map(p => p.spec.city));
  const roles = new Set(payloads.filter(p => p.spec.type === 'staff').map(p => p.spec.role));

  assert.equal(actions.size, 36, `expected all 36 actions, got ${actions.size}`);
  assert.equal(outfits.size, 35, `expected all 35 outfits, got ${outfits.size}`);
  assert.equal(bodies.size, 4, `expected all 4 passenger bodies, got ${bodies.size}`);
  assert.equal(cities.size, 12, `expected all 12 staff cities, got ${cities.size}`);
  assert.equal(roles.size, 7, `expected all 7 staff roles, got ${roles.size}`);

  // Verify capture-filter resolves exact matches and cascading filter constraints cleanly
  const items = payloads.map((p, idx) => ({
    key: `k-${idx}`,
    mode: p.mode,
    width: p.width,
    height: p.height,
    action: p.action,
    handSuffix: p.handSuffix,
    spec: p.spec,
    capturedAt: '2026-12-22T00:00:00Z',
  }));
  const inv = summarizeCapturedInventory(items, items[0].spec);
  assert.equal(inv.actions.size, 36);
  assert.equal(inv.cities.size, 12);
  assert.equal(inv.roles.size, 7);

  const stairHit = resolveFilteredCapture(items, c => c.action === 'StairsUp', items[0].spec, 'StairsUp');
  assert.equal(stairHit.action, 'StairsUp');
  const shanghaiHit = resolveFilteredCapture(items, c => c.spec.type === 'staff' && c.spec.city === 'shanghai', { type: 'staff', city: 'shanghai' }, 'Walk');
  assert.equal(shanghaiHit.spec.city, 'shanghai');
  const exact = findBestCapture(items, shanghaiHit.spec, shanghaiHit.action, '');
  assert.equal(exact.key, shanghaiHit.key);
});

test('orbit360 capture normalization, showcase preset, and capture-filter preference work cleanly', () => {
  const m = loadManifest();
  const ring12 = buildOrbitAngles(12);
  assert.equal(ring12.length, 12);
  assert.equal(ring12[0].azimuthDeg, 0);
  assert.equal(ring12[3].azimuthDeg, 90);
  assert.equal(ring12[6].azimuthDeg, 180);
  assert.equal(ring12[9].azimuthDeg, 270);

  const orbitVid = normalizeCaptureRequest({
    mode: 'orbit360',
    orbitSteps: 8,
    width: 2160,
    height: 2160,
    spec: { type: 'passenger', body: 'woman', outfitId: 'cream-navy', cutIndex: 7, hairColor: 'black' },
    action: 'Walk',
  });
  assert.equal(orbitVid.mode, 'orbit360');
  assert.equal(orbitVid.angles.length, 8);
  assert.equal(orbitVid.camera.mode, 'angle');
  assert.equal(orbitVid.camera.azimuthDeg, 0);

  const orbitStill = normalizeCaptureRequest({
    mode: 'orbit360-still',
    orbitSteps: 12,
    width: 2160,
    height: 2160,
    spec: { type: 'passenger', body: 'woman', outfitId: 'cream-navy', cutIndex: 7, hairColor: 'black' },
    action: 'Walk',
    sampleTime: 0.42,
  });
  assert.equal(orbitStill.mode, 'orbit360-still');
  assert.equal(orbitStill.angles.length, 12);
  assert.equal(orbitStill.sampleTime, 0.42);

  const orbitShowcase = buildOrbitShowcasePayloads(m);
  assert.ok(orbitShowcase.length >= 10, `expected >= 10 orbit360 showcase items, got ${orbitShowcase.length}`);
  assert.ok(orbitShowcase.every(p => p.mode === 'orbit360'));
  const bodies = new Set(orbitShowcase.filter(p => p.spec.type === 'passenger').map(p => p.spec.body));
  assert.deepEqual([...bodies].sort(), ['boy', 'girl', 'man', 'woman']);

  // Verify findBestCapture prefers orbit360 over single-angle video for the exact same character & action
  const singleItem = {
    key: 'single-walk',
    mode: 'video',
    width: 2160,
    height: 2160,
    action: 'Walk',
    handSuffix: '',
    spec: orbitVid.spec,
    capturedAt: '2026-12-23T00:00:00Z',
  };
  const orbitItem = {
    key: 'orbit-walk',
    mode: 'orbit360',
    width: 2160,
    height: 2160,
    action: 'Walk',
    handSuffix: '',
    spec: orbitVid.spec,
    angles: orbitVid.angles,
    capturedAt: '2026-12-22T00:00:00Z',
  };
  const winner = findBestCapture([singleItem, orbitItem], orbitVid.spec, 'Walk', '');
  assert.equal(winner.key, 'orbit-walk');
});
