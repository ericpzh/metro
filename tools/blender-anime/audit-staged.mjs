import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBlenderCatalog, STAGING_ROOT } from './catalog.mjs';
import { parseAnimeMeshBinary } from '../../model/src/anime-people/loader.js';

// Run after export, separately from the scaffold tests (which replace staged files temporarily).
const catalog = buildBlenderCatalog();
const hairs = [...catalog.femaleHairs, ...catalog.maleHairs];
assert.equal(hairs.length, 20);
assert.equal(catalog.outfitSwaps.length, 12, 'Expected the local reference swap list');
const atlases = new Set();
let meshes = 0;
for (const row of [...hairs, ...catalog.outfitSwaps]) {
  const id = row.code ?? row.id;
  const bodies = row.code
    ? (row.sex === 'male' ? ['man', 'boy'] : ['woman', 'girl']).flatMap(b => [b, b + '-hat'])
    : [...new Set([...row.bodies, ...row.swap.inBodies])];
  for (const body of bodies) {
    const variant = row.blender?.variants[body];
    const label = id + '/' + body;
    assert.ok(variant, label + ' missing');
    const buf = readFileSync(join(STAGING_ROOT, variant.mesh));
    const geometry = parseAnimeMeshBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    const { position, skinWeight, skinIndex } = geometry.attributes;
    assert.equal(position.count, variant.vertices, label);
    assert.equal(geometry.index.count, variant.triangles * 3, label);
    assert.ok(geometry.index.array.every(i => i < position.count), label + ' invalid index');
    for (const attr of Object.values(geometry.attributes)) {
      assert.ok(attr.array.every(Number.isFinite), label + ' non-finite attribute');
    }
    for (let i = 0; i < skinWeight.array.length; i += 4) {
      let sum = 0;
      for (let j = i; j < i + 4; j++) {
        const w = skinWeight.array[j], bone = skinIndex.array[j];
        assert.ok(w >= 0 && bone < 50 && (!row.code || !w || [2, 3, 4].includes(bone)), label);
        sum += w;
      }
      assert.ok(Math.abs(sum - 1) < 1e-5, label + ' invalid weights');
    }
    const glb = readFileSync(join(STAGING_ROOT, variant.glb));
    assert.equal(glb.toString('ascii', 0, 4), 'glTF', label);
    assert.equal(glb.readUInt32LE(8), glb.length, label);
    atlases.add(variant.atlas);
    meshes++;
  }
}
for (const path of atlases) {
  const png = readFileSync(join(STAGING_ROOT, path));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2048, 2048], path);
}
console.log({ hairstyles: hairs.length, swaps: catalog.outfitSwaps.length, meshes, atlases: atlases.size });
