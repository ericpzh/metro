import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { writeAsset } from '../model/scripts/write-asset.mjs';
import { createImportedSoftHuman, SOFT_BASE_URL } from '../model/src/soft-human/imported-base.js';
import { createStaffWorkPoser, STAFF_WORK } from '../model/src/soft-human/staff-work.js';

const source = readFileSync(new URL('../model/public' + SOFT_BASE_URL, import.meta.url));
const sha256 = value => createHash('sha256').update(value).digest('hex');
const sourceSha256 = sha256(source);
const inputs = [
  'tools/bake-staff-work.mjs', 'model/src/soft-human/staff-work.js', 'model/src/soft-human/imported-base.js',
  'model/src/soft-human/activities.js', 'model/src/soft-human/relaxed-arms.js', 'model/src/animation/interactions.js',
  'game/src/sim/activities.ts',
];
const sourceHashes = Object.fromEntries(inputs.map(path => [path,
  sha256(readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n'))]));
const character = createImportedSoftHuman(source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength));
const pose = createStaffWorkPoser(character);
const samples = 121;
const boneNames = character.bones.map(bone => bone.name);
const clips = Object.keys(STAFF_WORK);
const durations = clips.map(name => STAFF_WORK[name].duration);
const matrices = new Float32Array(clips.length * samples * boneNames.length * 16);
let offset = 0;
for (const clip of Object.values(STAFF_WORK)) {
  for (let frame = 0; frame < samples; frame++) {
    pose(clip, clip.duration * frame / (samples - 1));
    for (const value of character.body.skeleton.boneMatrices) matrices[offset++] = Math.round(value * 1e6) / 1e6;
  }
}
const data = deflateSync(Buffer.from(matrices.buffer), { level: 9 }).toString('base64');
await writeAsset(new URL('../game/src/assets/staff-work.json', import.meta.url),
  JSON.stringify({ sourceSha256, sourceHashes, encoding: 'zlib-base64', clips, durations, samples, boneNames, matrices: data }) + '\n');
