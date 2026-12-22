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
  assert.equal(m.outfitMeshes.length, 110);
  assert.equal(m.cities.length, 12);
  assert.equal(m.staffRoles.length, 7);
  assert.equal(m.hairColors.length, 7);

  // Verify shared textures and all body clip binaries exist
  assert.ok(existsSync(resolve(ROOT, m.sharedTextures.hairRamp)));
  assert.ok(existsSync(resolve(ROOT, m.sharedTextures.bagAtlas)));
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
      const rest = geo.attributes.position;
      for (const [clip, t] of [['Sit', 4], ['Sit_Right', 4], ['Toilet', 4]]) {
        rig.sampleClip(clip, t);
        const knee = rig.bones[6].getWorldPosition(new T.Vector3());
        const waist = rig.bones[0].position;
        let maxZ = -Infinity, bottom = Infinity, count = 0;
        for (let i = 0; i < rest.count; i++) {
          if (moving.getY(i) === 0) continue;
          mesh.getVertexPosition(i, p);
          maxZ = Math.max(maxZ, p.z);
          bottom = Math.min(bottom, p.y);
          if (rest.getZ(i) < .08 || Math.abs(rest.getX(i)) > .04 || rest.getY(i) > .355 * rig.bindPositions[0].y) continue;
          assert.ok(p.z > knee.z + .035 && p.z < knee.z + .115, body + ' hem must stay close to shin');
          assert.ok(p.y < knee.y - .06, body + ' hem must fall below knee');
          count++;
        }
        assert.ok(count >= 3 && maxZ < knee.z + .12 && bottom > waist.y - .32);
        assert.deepEqual(rig.bodyOutline.morphTargetInfluences, mesh.morphTargetInfluences);
      }
      rig.sampleClip('Sit', 1.2);
      assert.ok(mesh.morphTargetInfluences.some(w => w > 0 && w < 1));
      rig.sampleClip('Walk', .1);
      assert.deepEqual(mesh.morphTargetInfluences, [0, 0, 0]);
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
