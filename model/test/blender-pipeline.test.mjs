import test from 'node:test';
import { posedCrossings } from '../scripts/posed-crossings.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  ADULT_ONLY_OUTFITS,
  PY_DIR,
  STAGING_MANIFEST_PATH,
  STAGING_ROOT,
  buildBlenderCatalog,
  detectBlender,
  getBlenderStatus,
  runBlenderPythonSync,
} from '../../tools/blender-anime/catalog.mjs';
import { parseAnimeMeshBinary, AnimeCharacterRig } from '../src/anime-people/loader.js';
import {
  generateAnimePerson,
  eligibleOutfitsForBody,
  outfitSupportsBags,
  outfitBagColorHex,
} from '../src/anime-people/generator.js';
import {
  hairCodeForSpec,
  resolveBlenderOverridesForSpec,
} from '../src/anime-people/blender-compare.js';

test('blender catalog builds all 20 hairstyles, 35 outfits, and 84 staff uniforms cleanly', () => {
  const status = getBlenderStatus();
  assert.equal(status.templates.length, 4);
  for (const t of status.templates) {
    assert.ok(t.exists, `Expected canonical mannequin template ${t.path}`);
  }
  assert.equal(status.templatesReady, true);
  assert.equal(typeof status.sourceCounts.staff, 'number');
  assert.equal(typeof status.stagedCounts.staff, 'number');

  const catalog = buildBlenderCatalog();
  assert.equal(catalog.femaleHairs.length, 10);
  assert.equal(catalog.maleHairs.length, 10);
  assert.equal(catalog.outfits.length, 35);
  assert.equal(catalog.staff.length, 84);
  assert.equal(catalog.femaleHairs[0].code, 'F01');
  assert.equal(catalog.maleHairs[0].code, 'M01');
  const gzSec = catalog.staff.find(s => s.id === 'guangzhou-security');
  assert.ok(gzSec, 'Expected guangzhou-security in catalog.staff');
  assert.equal(gzSec.city, 'guangzhou');
  assert.equal(gzSec.role, 'security');
  assert.equal(gzSec.hasHat, true);
  assert.equal(gzSec.hat, 'Peaked');
  assert.deepEqual(gzSec.bodies, ['woman', 'man']);
});

test('Phase 3 rules decouple bags across all 35 outfits and age-gate adult suits', () => {
  const manifest = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '..', 'public', 'anime-people', 'manifest.json'), 'utf8')
  );
  const catalog = buildBlenderCatalog();

  // 1. All 35 Blender outfits support modular bags with non-white harmonious bag colors
  for (const o of catalog.outfits) {
    assert.equal(o.blenderSupportsBags, true, `${o.id} should support modular bags in Blender mode`);
    assert.ok(
      /^#[0-9a-f]{6}$/i.test(o.blenderBagColorHex) && o.blenderBagColorHex.toLowerCase() !== '#ffffff',
      `${o.id} should have a harmonized non-white bagColorHex, got ${o.blenderBagColorHex}`
    );
    const def = manifest.outfitDefs.find(d => d.id === o.id);
    assert.equal(outfitSupportsBags(def, catalog), true);
    assert.equal(outfitBagColorHex(def, catalog), o.blenderBagColorHex);
  }

  // 2. Adult-only suits & trench exclude boy/girl in Blender eligibility & random generator
  for (const suitId of ADULT_ONLY_OUTFITS) {
    const row = catalog.outfits.find(o => o.id === suitId);
    assert.ok(row, `Missing adult-only outfit ${suitId}`);
    assert.equal(row.adultOnly, true);
    assert.ok(!row.blenderBodies.includes('boy'), `${suitId} must exclude boy`);
    assert.ok(!row.blenderBodies.includes('girl'), `${suitId} must exclude girl`);
  }
  for (const childBody of ['boy', 'girl']) {
    const pool = eligibleOutfitsForBody(manifest, childBody, catalog);
    for (const suitId of ADULT_ONLY_OUTFITS) {
      assert.ok(!pool.some(o => o.id === suitId), `${childBody} pool must not include ${suitId}`);
    }
    for (let seed = 1; seed <= 80; seed++) {
      const p = generateAnimePerson(manifest, { type: 'passenger', body: childBody, seed, blenderCatalog: catalog });
      assert.ok(!ADULT_ONLY_OUTFITS.has(p.outfitId), `seed ${seed} rolled adult suit ${p.outfitId} on ${childBody}`);
    }
  }

  // 3. Streetwear receives modular bags in Blender mode
  const streetSpec = generateAnimePerson(manifest, {
    type: 'passenger',
    body: 'woman',
    outfitId: 'street-rain',
    bagId: 'daypack',
    seed: 7,
    blenderCatalog: catalog,
  });
  assert.equal(streetSpec.bagId, 'daypack');
  assert.notEqual(streetSpec.bagColorHex.toLowerCase(), '#ffffff');

  // 4. Phase 3 showcase tab payload is populated across all 4 workstreams
  assert.ok(catalog.phase3, 'catalog.phase3 should be defined');
  assert.equal(catalog.phase3.seatedDrape.length, 12);
  assert.equal(catalog.phase3.footwearUpgrades.length, 5);
  assert.equal(catalog.phase3.bagDecoupling.length, 6);
  assert.equal(catalog.phase3.adultOnlySuits.length, 5);
});

function stagedRig() {
  const ROOT = resolve(import.meta.dirname, '..', 'public', 'anime-people');
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'manifest.json'), 'utf8'));
  const staging = JSON.parse(readFileSync(STAGING_MANIFEST_PATH, 'utf8'));
  const store = {
    manifest,
    async loadManifest() { return manifest; },
    async loadGeometry(rel) {
      const b = readFileSync(resolve(ROOT, rel));
      return parseAnimeMeshBinary(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    },
    async loadGeometryUrl(url) {
      const b = readFileSync(resolve(STAGING_ROOT, url.replace(/^\/blender-staging\//, '')));
      return parseAnimeMeshBinary(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    },
    async loadTexture() { return null; },
    async loadTextureUrl() { return null; },
    async loadClipBuffer(bodyKey) {
      const bd = manifest.bodies.find(x => x.key === bodyKey);
      const b = readFileSync(resolve(ROOT, bd.clipsFile));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    },
  };

  return { manifest, staging, rig: new AnimeCharacterRig(store) };
}

test('walking folds follow the advancing thigh locally and release on seek', {
  skip: !existsSync(resolve(STAGING_ROOT, 'outfits', 'blue-navy-skirt-woman.mesh.bin')),
}, async () => {
  const { manifest, staging, rig } = stagedRig();
  const outfitId = 'blue-navy-skirt';
  const spec = generateAnimePerson(manifest, { type: 'passenger', body: 'woman', outfitId, bagId: 'none' });
  await rig.applySpec(spec, null, { outfitMeshUrl: staging.outfits[outfitId].variants.woman.mesh });
  const { source, panels, legs, shell } = rig.garmentContact;
  const rest = source.attributes.position, posed = rig.bodyMesh.geometry.attributes.position;
  assert.notEqual(rest, posed);
  assert.equal(rig.bodyOutline.geometry.attributes.position, posed);
  const original = rest.array.slice();
  const hem = rig._skirtProfile.hemY;
  for (const side of [1, -1]) {
    rig.sampleClip('Walk', side === 1 ? 0 : rig.clipMap.get('Walk').duration / 2);
    rig.root.updateMatrixWorld(true);
    assert.equal(posedCrossings(rig.bodyMesh, shell)(rig.bodyMesh, legs), 0);
    let leading = 0, trailing = 0;
    for (const i of panels) {
      assert.equal(posed.getY(i), rest.getY(i), 'keep waist and hem height');
      if (rest.getY(i) > hem + 0.02 || rest.getZ(i) < 0.05 || Math.abs(rest.getX(i)) < 0.05) continue;
      const displacement = posed.getZ(i) - rest.getZ(i);
      if (side * rest.getX(i) > 0) leading = Math.max(leading, displacement);
      else trailing = Math.max(trailing, displacement);
    }
    assert.ok(leading > 0.02 && trailing < leading / 2, 'one thigh cannot drive both sides');
  }
  const repeat = posed.array.slice();
  rig.sampleClip('Sit', 4);
  assert.deepEqual(posed.array, original);
  rig.sampleClip('Walk', rig.clipMap.get('Walk').duration / 2);
  assert.deepEqual(posed.array, repeat);
  assert.deepEqual(rest.array, original);
});

const flaredSwaps = ['rose-slate-skirt', 'burgundy-sand', 'olive-charcoal', 'street-rain', 'sage-stone', 'navy-sand'];
test('Phase 2 staged hand swings clear skirts at idle and all three walking speeds', {
  skip: !flaredSwaps.every(id => ['woman', 'girl'].every(body =>
    existsSync(resolve(STAGING_ROOT, 'outfits', id + '-' + body + '.mesh.bin')))),
}, async () => {
  const { manifest, staging, rig } = stagedRig();
  for (const id of flaredSwaps) {
    for (const body of ['woman', 'girl']) {
      const variant = staging.outfits[id].variants[body];
      await rig.applySpec(
        generateAnimePerson(manifest, { type: 'passenger', body, outfitId: id, seed: 11, bagId: 'none' }),
        null, { outfitMeshUrl: variant.mesh }
      );
      const { skinIndex } = rig.bodyMesh.geometry.attributes;
      const hands = [], skirt = [];
      for (let i = 0; i < skinIndex.count; i++) {
        const bone = skinIndex.getX(i);
        if (bone === 13 || bone === 17 || bone >= 22) hands.push(i);
        if (bone === 0 || bone === 20 || bone === 21) skirt.push(i);
      }
      assert.ok(hands.length && skirt.length && rig._skirtProfile, id + '/' + body);
      for (const clip of ['Idle', 'WalkSlow', 'Walk', 'WalkFast']) {
        for (let frame = 0; frame < 16; frame++) {
          rig.sampleClip(clip, rig.clipMap.get(clip).duration * frame / 16);
          rig.root.updateMatrixWorld(true);
          const count = posedCrossings(rig.bodyMesh, skirt);
          assert.equal(count(rig.bodyMesh, hands), 0, [id, body, clip, frame].join('/'));
        }
      }
    }
  }
});

test('Phase 3 staged Blender skirts carry ANPM v2 SeatedDrape morphs and release on Walk', {
  skip: !existsSync(resolve(STAGING_ROOT, 'outfits', 'blouse-skirt-woman.mesh.bin')),
}, async () => {
  const { manifest, staging, rig } = stagedRig();
  const skirts = ['blouse-skirt', 'street-cardigan', 'street-rain', 'burgundy-sand', 'rose-slate-skirt', 'tee-skirt'];
  for (const body of ['woman', 'girl']) {
    for (const id of skirts) {
      const v = staging.outfits[id]?.variants?.[body];
      assert.ok(v?.hasSeatedDrape, `${id}-${body} should record hasSeatedDrape=true`);
      await rig.applySpec(
        generateAnimePerson(manifest, { type: 'passenger', body, outfitId: id, seed: 11, bagId: 'purse-left' }),
        null,
        { outfitMeshUrl: `/blender-staging/${v.mesh}`, outfitAtlasUrl: null }
      );
      const geo = rig.bodyMesh.geometry;
      assert.equal(geo.userData.drape?.length, 3, `${id}-${body} should have 3 SeatedDrape frames`);
      rig.sampleClip('Sit', 4.0);
      assert.ok(rig.bodyMesh.morphTargetInfluences[2] > 0.9, `${id}-${body} Sit@4s should engage frame 2`);
      assert.deepEqual(rig.bodyOutline.morphTargetInfluences, rig.bodyMesh.morphTargetInfluences);
      rig.sampleClip('Sit', 1.2);
      assert.ok(rig.bodyMesh.morphTargetInfluences.some(w => w > 0 && w < 1), `${id}-${body} Sit@1.2s should interpolate`);
      rig.sampleClip('Walk', 0.1);
      assert.deepEqual(rig.bodyMesh.morphTargetInfluences, [0, 0, 0], `${id}-${body} Walk must zero morphs`);
    }
  }
});

test('resolveBlenderOverridesForSpec resolves hair, hat fallback, and outfit overrides', () => {
  const fakeCatalog = {
    femaleHairs: [
      {
        code: 'F01',
        blender: {
          variants: {
            woman: { meshUrl: '/blender-staging/hair/f01-woman.mesh.bin' },
            'woman-hat': { meshUrl: '/blender-staging/hair/f01-woman-hat.mesh.bin' },
          },
        },
      },
    ],
    maleHairs: [],
    outfits: [
      {
        id: 'burgundy-sand',
        blender: {
          variants: {
            woman: {
              meshUrl: '/blender-staging/outfits/burgundy-sand-woman.mesh.bin',
              atlasUrl: '/blender-staging/outfits/burgundy-sand.atlas.png',
            },
          },
        },
      },
    ],
    staff: [
      {
        id: 'guangzhou-security',
        city: 'guangzhou',
        role: 'security',
        hasHat: true,
        blender: {
          variants: {
            woman: {
              meshUrl: '/blender-staging/staff/security/guangzhou-security-woman.mesh.bin',
              atlasUrl: '/blender-staging/staff/security/guangzhou-security-woman.atlas.png',
            },
          },
        },
      },
    ],
  };

  assert.equal(hairCodeForSpec({ body: 'woman', cutIndex: 0 }), 'F01');
  assert.equal(hairCodeForSpec({ body: 'man', cutIndex: 9 }), 'M10');

  const passengerRes = resolveBlenderOverridesForSpec(fakeCatalog, {
    type: 'passenger',
    body: 'woman',
    cutIndex: 0,
    hatCompressed: false,
    outfitId: 'burgundy-sand',
  });
  assert.equal(passengerRes.overrides.hairMeshUrl, '/blender-staging/hair/f01-woman.mesh.bin');
  assert.equal(passengerRes.overrides.outfitMeshUrl, '/blender-staging/outfits/burgundy-sand-woman.mesh.bin');
  assert.equal(passengerRes.overrides.outfitAtlasUrl, '/blender-staging/outfits/burgundy-sand.atlas.png');

  const hatRes = resolveBlenderOverridesForSpec(fakeCatalog, {
    type: 'passenger',
    body: 'woman',
    cutIndex: 0,
    hatCompressed: true,
    outfitId: 'commuter',
  });
  assert.equal(hatRes.overrides.hairMeshUrl, '/blender-staging/hair/f01-woman-hat.mesh.bin');
  assert.equal(hatRes.overrides.outfitMeshUrl, null);

  const staffUnstagedRes = resolveBlenderOverridesForSpec(fakeCatalog, {
    type: 'staff',
    body: 'woman',
    city: 'beijing',
    role: 'office',
    cutIndex: 0,
    hatCompressed: false,
    outfitId: null,
  });
  assert.equal(staffUnstagedRes.overrides.hairMeshUrl, '/blender-staging/hair/f01-woman.mesh.bin');
  assert.equal(staffUnstagedRes.overrides.outfitMeshUrl, null);

  const staffStagedRes = resolveBlenderOverridesForSpec(fakeCatalog, {
    type: 'staff',
    body: 'woman',
    city: 'guangzhou',
    role: 'security',
    cutIndex: 0,
    hatCompressed: true,
    outfitId: null,
  });
  assert.equal(staffStagedRes.overrides.hairMeshUrl, '/blender-staging/hair/f01-woman-hat.mesh.bin');
  assert.equal(staffStagedRes.overrides.outfitMeshUrl, '/blender-staging/staff/security/guangzhou-security-woman.mesh.bin');
  assert.equal(staffStagedRes.overrides.outfitAtlasUrl, '/blender-staging/staff/security/guangzhou-security-woman.atlas.png');
  assert.equal(staffStagedRes.outfit.id, 'guangzhou-security');
});

test('Phase 2 Staff catalogue, common builder, and ANPM export contract', {
  skip: !detectBlender().available,
}, () => {
  const scratchDir = resolve(STAGING_ROOT, '_test-staff-scratch');
  mkdirSync(scratchDir, { recursive: true });
  try {
    const pyScript = join(scratchDir, 'test_staff_roundtrip.py');
    writeFileSync(
      pyScript,
      [
        'import json, sys',
        'from pathlib import Path',
        `sys.path.insert(0, ${JSON.stringify(PY_DIR)})`,
        'import staff_catalogue as sc, staff_common as scm, export_staff as es',
        `tmp = Path(${JSON.stringify(scratchDir)})`,
        'assert len(sc.iter_all_specs()) == 84',
        'scm.staff_blend_path = lambda c, r, b: tmp / f"{c}-{r}-{b}.blend"',
        'scm.staff_atlas_path = lambda c, r, b: tmp / f"{c}-{r}-{b}_atlas.png"',
        'es.staff_blend_path = scm.staff_blend_path',
        'es.STAFF_STAGING_DIR = tmp / "staged"',
        'built = scm.build_staff_uniform("guangzhou", "security", "woman", run_audit=True)',
        'spec = sc.get_staff_spec("guangzhou", "security")',
        'manifest = es.load_game_manifest()',
        'var_meta, _ = es.export_single_variant(spec, "woman", manifest, {}, no_render=True, render_size=512)',
        'print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "audit": built["audit"]["ok"], "meshPath": str(es.STAGING_ROOT / var_meta["mesh"]), "vertices": var_meta["vertices"], "triangles": var_meta["triangles"]}))',
      ].join('\n'),
      'utf8'
    );
    const res = runBlenderPythonSync(pyScript);
    assert.equal(res.ok, true);
    assert.equal(res.audit, true);
    assert.ok(res.triangles > 500);
    const buf = readFileSync(res.meshPath);
    const geo = parseAnimeMeshBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const pos = geo.getAttribute('position');
    const skinIdx = geo.getAttribute('skinIndex');
    const skinW = geo.getAttribute('skinWeight');
    assert.ok(pos.count > 500);
    assert.ok(pos.array.every(Number.isFinite));
    for (let i = 0; i < pos.count; i++) {
      const sum = skinW.getX(i) + skinW.getY(i) + skinW.getZ(i) + skinW.getW(i);
      assert.ok(Math.abs(sum - 1) < 1e-3, `Staff vertex ${i} weight sum ${sum} != 1`);
      for (const bi of [skinIdx.getX(i), skinIdx.getY(i), skinIdx.getZ(i), skinIdx.getW(i)]) {
        assert.ok(bi >= 0 && bi < 50, `Staff bone ${bi} out of range`);
      }
    }
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
});

test('Phase 1 (Hair) and Phase 2 (Outfit) Blender 5.3 roundtrip exports valid ANPM meshes', {
  skip: !detectBlender().available,
}, () => {
  const scratchDir = resolve(STAGING_ROOT, '_test-scratch');
  mkdirSync(scratchDir, { recursive: true });
  const prevManifest = existsSync(STAGING_MANIFEST_PATH)
    ? readFileSync(STAGING_MANIFEST_PATH, 'utf8')
    : null;

  const trackedFiles = [
    'hair/f01-woman.mesh.bin', 'hair/f01-woman.glb', 'hair/f01-woman-hat.mesh.bin', 'hair/f01-woman-hat.glb',
    'hair/f01-girl.mesh.bin', 'hair/f01-girl.glb', 'hair/f01-girl-hat.mesh.bin', 'hair/f01-girl-hat.glb',
    'outfits/burgundy-sand-woman.mesh.bin', 'outfits/burgundy-sand-woman.glb',
    'outfits/burgundy-sand-man.mesh.bin', 'outfits/burgundy-sand-man.glb', 'outfits/burgundy-sand.atlas.png',
  ];
  const savedBackups = new Map();
  for (const sub of trackedFiles) {
    const p = resolve(STAGING_ROOT, sub);
    if (existsSync(p)) savedBackups.set(sub, readFileSync(p));
  }

  const hairBlend = join(scratchDir, 'F01-test.blend');
  const outfitBlend = join(scratchDir, 'burgundy-sand-test.blend');

  try {
    // 1. Phase 1 Hair: scaffold -> inspect -> export (woman,girl + hatCompressed)
    const hairScaffold = runBlenderPythonSync(join(PY_DIR, 'scaffold.py'), [
      '--kind', 'hair', '--id', 'F01', '--body', 'woman', '--overwrite', '--out', hairBlend,
    ]);
    assert.equal(hairScaffold.ok, true);

    const hairInspect = runBlenderPythonSync(join(PY_DIR, 'inspect_blend.py'), [hairBlend]);
    assert.equal(hairInspect.ok, true);
    assert.equal(hairInspect.armature.boneCount, 50);
    assert.deepEqual(hairInspect.armature.missingCanonicalBones, []);
    assert.ok(hairInspect.collections.Hair.length > 0);

    const hairExport = runBlenderPythonSync(join(PY_DIR, 'export_hair.py'), [
      '--blend', hairBlend, '--cut', 'F01', '--bodies', 'woman,girl', '--no-render',
    ]);
    assert.equal(hairExport.ok, true);
    assert.ok(hairExport.triangles > 10);

    for (const rel of hairExport.exported) {
      const buf = readFileSync(resolve(STAGING_ROOT, rel));
      const geo = parseAnimeMeshBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      const pos = geo.getAttribute('position');
      const skinIdx = geo.getAttribute('skinIndex');
      const skinW = geo.getAttribute('skinWeight');
      const idx = geo.getIndex();
      assert.ok(pos.count > 10);
      assert.ok(idx.count > 0 && idx.count % 3 === 0);
      assert.ok(pos.array.every(Number.isFinite));
      for (let i = 0; i < pos.count; i++) {
        const sum = skinW.getX(i) + skinW.getY(i) + skinW.getZ(i) + skinW.getW(i);
        assert.ok(Math.abs(sum - 1) < 1e-3, `Hair vertex ${i} weight sum ${sum} != 1`);
        for (let k = 0; k < 4; k++) {
          const w = [skinW.getX(i), skinW.getY(i), skinW.getZ(i), skinW.getW(i)][k];
          const bi = [skinIdx.getX(i), skinIdx.getY(i), skinIdx.getZ(i), skinIdx.getW(i)][k];
          if (w > 1e-4) {
            assert.ok(bi === 2 || bi === 3 || bi === 4, `Hair bone ${bi} outside {Head=2,Fringe=3,HairBack=4}`);
          }
        }
      }
    }

    // 2. Phase 2 Outfit: scaffold -> inspect -> export (woman,man)
    const outfitScaffold = runBlenderPythonSync(join(PY_DIR, 'scaffold.py'), [
      '--kind', 'outfit', '--id', 'burgundy-sand', '--body', 'woman', '--overwrite', '--out', outfitBlend,
    ]);
    assert.equal(outfitScaffold.ok, true);

    const outfitInspect = runBlenderPythonSync(join(PY_DIR, 'inspect_blend.py'), [outfitBlend]);
    assert.equal(outfitInspect.ok, true);
    assert.equal(outfitInspect.armature.boneCount, 50);
    assert.ok(outfitInspect.collections.Outfit.length > 0);

    const outfitExport = runBlenderPythonSync(join(PY_DIR, 'export_outfit.py'), [
      '--blend', outfitBlend, '--outfit', 'burgundy-sand', '--bodies', 'woman,man', '--no-render',
    ]);
    assert.equal(outfitExport.ok, true);
    assert.ok(outfitExport.triangles > 100);

    for (const rel of outfitExport.exported) {
      const buf = readFileSync(resolve(STAGING_ROOT, rel));
      const geo = parseAnimeMeshBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      const pos = geo.getAttribute('position');
      const skinIdx = geo.getAttribute('skinIndex');
      const skinW = geo.getAttribute('skinWeight');
      const idx = geo.getIndex();
      assert.ok(pos.count > 100);
      assert.ok(idx.count > 0 && idx.count % 3 === 0);
      assert.ok(pos.array.every(Number.isFinite));
      for (let i = 0; i < pos.count; i++) {
        const sum = skinW.getX(i) + skinW.getY(i) + skinW.getZ(i) + skinW.getW(i);
        assert.ok(Math.abs(sum - 1) < 1e-3, `Outfit vertex ${i} weight sum ${sum} != 1`);
        for (const bi of [skinIdx.getX(i), skinIdx.getY(i), skinIdx.getZ(i), skinIdx.getW(i)]) {
          assert.ok(bi >= 0 && bi < 50, `Outfit bone ${bi} out of range`);
        }
      }
    }
  } finally {
    // Clean up test outputs while restoring any previously staged candidate files
    rmSync(scratchDir, { recursive: true, force: true });
    for (const sub of trackedFiles) {
      const p = resolve(STAGING_ROOT, sub);
      if (savedBackups.has(sub)) {
        writeFileSync(p, savedBackups.get(sub));
      } else if (existsSync(p)) {
        rmSync(p, { force: true });
      }
    }
    if (prevManifest !== null) {
      writeFileSync(STAGING_MANIFEST_PATH, prevManifest, 'utf8');
    } else if (existsSync(STAGING_MANIFEST_PATH)) {
      rmSync(STAGING_MANIFEST_PATH, { force: true });
    }
  }
});
