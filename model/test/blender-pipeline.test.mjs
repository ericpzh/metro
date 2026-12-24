import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  PY_DIR,
  STAGING_MANIFEST_PATH,
  STAGING_ROOT,
  buildBlenderCatalog,
  detectBlender,
  getBlenderStatus,
  runBlenderPythonSync,
} from '../../tools/blender-anime/catalog.mjs';
import { parseAnimeMeshBinary } from '../src/anime-people/loader.js';
import {
  hairCodeForSpec,
  resolveBlenderOverridesForSpec,
} from '../src/anime-people/blender-compare.js';

test('blender catalog builds all 20 hairstyles and 35 outfits cleanly', () => {
  const status = getBlenderStatus();
  assert.equal(status.templates.length, 4);
  for (const t of status.templates) {
    assert.ok(t.exists, `Expected canonical mannequin template ${t.path}`);
  }
  assert.equal(status.templatesReady, true);

  const catalog = buildBlenderCatalog();
  assert.equal(catalog.femaleHairs.length, 10);
  assert.equal(catalog.maleHairs.length, 10);
  assert.equal(catalog.outfits.length, 35);
  assert.equal(catalog.femaleHairs[0].code, 'F01');
  assert.equal(catalog.maleHairs[0].code, 'M01');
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

  const staffRes = resolveBlenderOverridesForSpec(fakeCatalog, {
    type: 'staff',
    body: 'woman',
    cutIndex: 0,
    hatCompressed: false,
    outfitId: 'burgundy-sand',
  });
  assert.equal(staffRes.overrides.hairMeshUrl, '/blender-staging/hair/f01-woman.mesh.bin');
  assert.equal(staffRes.overrides.outfitMeshUrl, null);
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
