#!/usr/bin/env node
/**
 * Fit a modular bag ANPM mesh to a staged Blender outfit ANPM mesh using the exact
 * WebGL studio algorithm (`model/src/anime-people/bag-fit.js`) and write an ANPM v1 file.
 *
 * Usage:
 *   node tools/blender-anime/fit-bag-anpm.mjs --body woman --bag daypack --outfit <mesh.bin> --out <out.mesh.bin>
 */
import fs from 'node:fs';
import path from 'node:path';
import * as T from '../../model/node_modules/three/build/three.module.js';
import { ANIME_MESH_MAGIC, parseAnimeMeshBinary } from '../../model/src/anime-people/loader.js';
import { fitBagGeometryToOutfit } from '../../model/src/anime-people/bag-fit.js';

const args = process.argv.slice(2);
function getArg(flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
}

const bodyKey = getArg('--body');
const bagId = getArg('--bag');
const outfitPath = getArg('--outfit');
const outPath = getArg('--out');

if (!bodyKey || !bagId || !outfitPath || !outPath) {
  console.error('Usage: fit-bag-anpm.mjs --body <key> --bag <id> --outfit <mesh.bin> --out <out.mesh.bin>');
  process.exit(1);
}

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const manifestPath = path.join(repoRoot, 'model', 'public', 'anime-people', 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const bodyDef = manifest.bodies.find(b => b.key === bodyKey);
if (!bodyDef) throw new Error(`Unknown body: ${bodyKey}`);
const bagEntry = manifest.bagMeshes.find(b => b.body === bodyKey && b.bagId === bagId);
if (!bagEntry) throw new Error(`Unknown bag ${bagId} for body ${bodyKey}`);

const bagFile = path.join(repoRoot, 'model', 'public', 'anime-people', bagEntry.mesh);
const bagBuf = fs.readFileSync(bagFile);
const outfitBuf = fs.readFileSync(outfitPath);

const bagGeo = parseAnimeMeshBinary(bagBuf.buffer.slice(bagBuf.byteOffset, bagBuf.byteOffset + bagBuf.byteLength));
const bodyGeo = parseAnimeMeshBinary(outfitBuf.buffer.slice(outfitBuf.byteOffset, outfitBuf.byteOffset + outfitBuf.byteLength));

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

const fitted = fitBagGeometryToOutfit(bagGeo, bodyGeo, bagId, bones, bindPositions);

const pos = fitted.getAttribute('position').array;
const nrm = fitted.getAttribute('normal').array;
const uv0 = fitted.getAttribute('uv').array;
const uv1 = fitted.getAttribute('uv1').array;
const si = fitted.getAttribute('skinIndex').array;
const sw = fitted.getAttribute('skinWeight').array;
const idx = fitted.getIndex().array;
const vCount = fitted.getAttribute('position').count;
const iCount = idx.length;

const totalBytes = 16 + vCount * (12 + 12 + 8 + 8 + 4 + 16) + iCount * 4;
const outBuf = new ArrayBuffer(totalBytes);
const view = new DataView(outBuf);
view.setUint32(0, ANIME_MESH_MAGIC, true);
view.setUint32(4, 1, true);
view.setUint32(8, vCount, true);
view.setUint32(12, iCount, true);

let off = 16;
new Float32Array(outBuf, off, vCount * 3).set(pos); off += vCount * 12;
new Float32Array(outBuf, off, vCount * 3).set(nrm); off += vCount * 12;
new Float32Array(outBuf, off, vCount * 2).set(uv0); off += vCount * 8;
new Float32Array(outBuf, off, vCount * 2).set(uv1); off += vCount * 8;
const siBytes = new Uint8Array(outBuf, off, vCount * 4);
for (let i = 0; i < vCount * 4; i++) siBytes[i] = si[i];
off += vCount * 4;
new Float32Array(outBuf, off, vCount * 4).set(sw); off += vCount * 16;
new Uint32Array(outBuf, off, iCount).set(idx);

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, Buffer.from(outBuf));
fitted.dispose();
bagGeo.dispose();
bodyGeo.dispose();
