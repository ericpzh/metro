#!/usr/bin/env node
// Offline game-pack baker for the Unity Anime People library.
//
// Reads `model/public/anime-people/` (exported by Unity's AnimePeopleWebExporter.cs)
// and emits compact, WebGL2-ready, 3-tier LOD runtime assets for `game/`:
//   - game/src/assets/anime-crowd-meta.ts            (lightweight metadata imported by game/src/)
//   - game/public/anime-crowd/clips.bin              (zlib-packed 50-bone 3x4 skinning palette)
//   - game/public/anime-crowd/meshes-high-crowd.bin  (zlib-packed High LOD outfits+hairs+bags)
//   - game/public/anime-crowd/meshes-high-staff.bin  (zlib-packed High LOD staff uniform meshes)
//   - game/public/anime-crowd/meshes-balanced-*.bin  (zlib-packed Balanced LOD ~42% triangles)
//   - game/public/anime-crowd/meshes-low-*.bin       (zlib-packed Low LOD <=10% triangles)
//   - game/public/anime-crowd/textures/              (bit-exact 2048x2048 packed RGBA PNG sheets)
//
// Usage:
//   node tools/bake-anime-game-pack.mjs

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import * as T from '../model/node_modules/three/build/three.module.js';
import { MeshoptSimplifier } from '../game/node_modules/meshoptimizer/meshopt_simplifier.js';
import { parseAnimeMeshBinary } from '../model/src/anime-people/loader.js';
import { AnimeContactRig } from '../model/src/anime-people/contact-rig.js';
import { STAFF_WORK } from '../model/src/animation/staff-work.js';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE_ROOT = resolve(ROOT, 'model', 'public', 'anime-people');
const OUT_PUBLIC = resolve(ROOT, 'game', 'public', 'anime-crowd');
const OUT_TEX = resolve(OUT_PUBLIC, 'textures');
const OUT_META = resolve(ROOT, 'game', 'src', 'assets', 'anime-crowd-meta.ts');

const WORKER_LIMIT = 25 * 1024 * 1024;
const MAGIC_CLIPS = 0x434D4E41; // "ANMC"
const MAGIC_MESHES = 0x474D4E41; // "ANMG"
const PACK_VERSION = 1;
const TILE_SIZE = 512;
const SHEET_TILES = 4; // 4x4 = 16 tiles per 2048x2048 sheet
const SHEET_SIZE = TILE_SIZE * SHEET_TILES;
const SHEET_CAP = SHEET_TILES * SHEET_TILES;

const BODY_ORDER = ['woman', 'man', 'boy', 'girl'];
const ACTIVITY_CLIP_BASES = [
  'Sit', 'Shop', 'Ticket', 'Vending', 'QR', 'Card', 'Escalator',
  'Lift', 'Toilet', 'Wash', 'Door', 'Wait', 'Queue', 'EscalatorLeft',
];
const HAND_SUFFIXES = ['', '_Right', '_Left'];
const STAFF_CLIP_NAMES = [
  'screeningDesk', 'scanner', 'detector', 'ticketBooth', 'helpDesk',
  'driver', 'expressDriver', 'checkout', 'counter', 'office',
  'cabinet', 'inspection', 'bin', 'door',
];

const IDLE_SAMPLES = 16;
const WALK_SAMPLES = 24;
const ACTIVITY_SAMPLES = 20;
const RAIL_SAMPLES = 24;
const STAFF_SAMPLES = 24;

const POS_SCALE = 4096;
const NORM_SCALE = 32767;
const UV_SCALE = 32767;

const BALANCED_RATIO = 0.42;
const LOW_RATIO = 0.090;

await MeshoptSimplifier.ready;

const tStart = performance.now();
const manifestPath = resolve(SOURCE_ROOT, 'manifest.json');
if (!existsSync(manifestPath)) {
  throw new Error(`Missing ${manifestPath}. Run Unity AnimePeopleWebExporter first.`);
}
const manifestText = readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(manifestText);
const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const sourceSha256 = sha256(manifestText);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampI16(v) {
  const r = Math.round(v);
  return r < -32767 ? -32767 : r > 32767 ? 32767 : r;
}

function quantizeWeights127(w0, w1, w2, w3) {
  const raw = [Math.max(0, w0), Math.max(0, w1), Math.max(0, w2), Math.max(0, w3)];
  const sum = raw[0] + raw[1] + raw[2] + raw[3];
  if (sum <= 1e-6) return [127, 0, 0, 0];
  const scaled = raw.map(w => (w / sum) * 127);
  const ints = scaled.map(Math.floor);
  let rem = 127 - (ints[0] + ints[1] + ints[2] + ints[3]);
  const order = [0, 1, 2, 3].sort((a, b) => (scaled[b] - ints[b]) - (scaled[a] - ints[a]));
  for (let k = 0; k < rem; k++) ints[order[k]]++;
  return ints;
}

function writeChecked(filePath, data) {
  const bytes = typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
  if (bytes >= WORKER_LIMIT) {
    throw new Error(`${filePath} is ${(bytes / 1048576).toFixed(2)} MiB, exceeding Cloudflare's 25 MiB asset limit.`);
  }
  writeFileSync(filePath, data);
  return bytes;
}

// ============================================================================
// 1. Skeleton + Clip / Contact / Staff Work Poser
// ============================================================================

function buildBodyRig(bodyDef) {
  const root = new T.Group();
  const bones = bodyDef.bones.map(b => {
    const bone = new T.Bone();
    bone.name = b.name;
    bone.position.set(b.pos[0], b.pos[1], b.pos[2]);
    return bone;
  });
  const bindPositions = bodyDef.bones.map(b => new T.Vector3(b.pos[0], b.pos[1], b.pos[2]));
  for (let i = 0; i < bodyDef.bones.length; i++) {
    const p = bodyDef.bones[i].parent;
    if (p < 0) root.add(bones[i]);
    else bones[p].add(bones[i]);
  }
  root.updateMatrixWorld(true);
  const skeleton = new T.Skeleton(bones);
  const bindInverses = skeleton.boneInverses.map(m => m.clone());
  const contactRig = new AnimeContactRig(root, bones);
  const byName = Object.fromEntries(bones.map(b => [b.name, b]));
  return { root, bones, bindPositions, skeleton, bindInverses, contactRig, byName };
}

const _qA = new T.Quaternion();
const _qB = new T.Quaternion();
const _qOut = new T.Quaternion();

function sampleRawClip(rig, clipBuffer, clipMeta, clipBoneCount, time) {
  const duration = clipMeta.duration;
  const t = clipMeta.loop
    ? (((time % duration) + duration) % duration)
    : clamp(time, 0, duration);
  const strideFloats = 3 + clipBoneCount * 4;
  const floats = new Float32Array(clipBuffer, clipMeta.byteOffset, clipMeta.byteLength / 4);
  const exactFrame = (t / duration) * clipMeta.steps;
  const f0 = Math.min(clipMeta.steps, Math.floor(exactFrame));
  const f1 = Math.min(clipMeta.steps, f0 + 1);
  const alpha = exactFrame - f0;
  const base0 = f0 * strideFloats;
  const base1 = f1 * strideFloats;

  for (let i = 1; i < rig.bones.length; i++) rig.bones[i].position.copy(rig.bindPositions[i]);
  for (let i = clipBoneCount; i < rig.bones.length; i++) rig.bones[i].quaternion.identity();

  rig.bones[0].position.set(
    floats[base0] + (floats[base1] - floats[base0]) * alpha,
    floats[base0 + 1] + (floats[base1 + 1] - floats[base0 + 1]) * alpha,
    floats[base0 + 2] + (floats[base1 + 2] - floats[base0 + 2]) * alpha,
  );
  for (let b = 0; b < clipBoneCount; b++) {
    const o0 = base0 + 3 + b * 4;
    const o1 = base1 + 3 + b * 4;
    _qA.set(floats[o0], floats[o0 + 1], floats[o0 + 2], floats[o0 + 3]);
    _qB.set(floats[o1], floats[o1 + 1], floats[o1 + 2], floats[o1 + 3]);
    _qOut.copy(_qA).slerp(_qB, alpha);
    rig.bones[b].quaternion.copy(_qOut);
  }
  rig.root.updateMatrixWorld(true);
}

function applyBakedHandFingers(contactRig, clipName, frac, modern) {
  const isNeutral = clipName === 'Idle' || clipName.startsWith('Walk');
  contactRig.left.relax(isNeutral);
  contactRig.right.relax(isNeutral);

  const isButton = /^(Ticket|Vending|Lift)/.test(clipName);
  const isReader = /^(QR|Card)/.test(clipName);
  const isRail = /^Escalator/.test(clipName);
  if (!isButton && !isReader && !isRail) return;

  const isLeft = clipName.endsWith('_Left') || (clipName.startsWith('EscalatorLeft') && !clipName.endsWith('_Right'));
  const hand = isLeft ? contactRig.left : contactRig.right;
  if (isReader) {
    const phone = clipName.startsWith('QR');
    const normal = modern ? new T.Vector3(0, .540, -.191).normalize()
      : phone ? new T.Vector3(0, 0, -1) : new T.Vector3(0, .170, -.232).normalize();
    const y = modern ? (phone ? .98528 : 1.03181) : (phone ? .688 : .845);
    const target = new T.Vector3(hand.side * .50, y, .24).addScaledVector(normal, phone ? .08 : .016);
    const amount = T.MathUtils.smoothstep(frac, .03, .18) * (1 - T.MathUtils.smoothstep(frac, .36, .58));
    hand.paymentGrip(phone);
    if (amount > 0) hand.reach(target, normal, amount, phone ? 'phone' : 'reader');
    return;
  }
  if (isRail) {
    // 4 consecutive 6-frame bands matching railTimeline (0=narrow up, 1=wide up, 2=narrow down, 3=wide down).
    const sample = frac * (RAIL_SAMPLES - 1);
    const band = clamp(Math.floor((sample + 0.01) / 6), 0, 3);
    const localFrame = sample - band * 6;
    const amount = T.MathUtils.smoothstep(localFrame, 0, 2) * (1 - T.MathUtils.smoothstep(localFrame, 3, 5));
    const wide = (band & 1) === 1;
    const down = band >= 2;
    const slope = (down ? -1 : 1) * Math.tan(Math.PI / 6);
    // Rider-to-rail centreline distance: 0.360 m (1 m narrow), 0.370 m (2 m wide), 0.350 m (3 m triple).
    const railX = wide ? 0.365 : 0.360;
    const railY = 1.03 / Math.cos(Math.PI / 6);
    const target = new T.Vector3(hand.side * railX, railY, 0);
    const railDir = new T.Vector3(0, slope, 1).normalize();
    if (amount > 1e-4) hand.reach(target, railDir, amount, 'rail');
    return;
  }
  hand.flex(0, 20);
  hand.flex(1, 18);
  for (let j = 0; j < 4; j++) {
    const i = 2 + 3 * j;
    const curl = isButton ? (j === 0 ? 0 : 42 + 3 * j) : 5;
    hand.flex(i, curl);
    hand.flex(i + 1, curl * 1.38);
    hand.flex(i + 2, curl * 0.64);
  }
}

function computeSitDrapeAndFixSkirtBones(rig, clipName) {
  if (!/^(Sit|Toilet)/.test(clipName)) return 0;
  const b = rig.bones;
  const axis = b[6].position.clone().applyQuaternion(b[5].quaternion)
    .add(b[9].position.clone().applyQuaternion(b[8].quaternion));
  const pitch = clamp((Math.atan2(axis.z, -axis.y) * 2) / Math.PI, 0, 1);
  // Zero skirt bone rotation when seated so the SeatedDrape morph takes over cleanly
  if (pitch > 0.01) {
    b[20].quaternion.slerp(new T.Quaternion(), pitch);
    b[21].quaternion.slerp(new T.Quaternion(), pitch);
    const settle = (() => {
      const t = clamp((pitch - 0.58) / (0.94 - 0.58), 0, 1);
      return t * t * (3 - 2 * t);
    })();
    const child = b[6].position.length() < 0.36;
    const lift = child ? 8 : 2;
    for (const foreIdx of [12, 16]) {
      const shoulder = b[1].quaternion.clone().multiply(b[foreIdx - 1].quaternion);
      const localX = new T.Vector3(1, 0, 0).applyQuaternion(shoulder.clone().invert());
      b[foreIdx].quaternion.premultiply(new T.Quaternion().setFromAxisAngle(localX, (-lift * settle * Math.PI) / 180));
    }
    rig.root.updateMatrixWorld(true);
  }
  return pitch;
}

// Faithful Three.js RH port of StationStaffWorkPoser.cs for the 50-bone anime rig.
function solveStaffLimb(root, arm, fore, wrist, targetRig, bendRig) {
  root.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert();
  const ptRig = b => b.getWorldPosition(new T.Vector3()).applyMatrix4(invRoot);
  const rotRig = b => {
    const q = b.getWorldQuaternion(new T.Quaternion());
    const rq = root.getWorldQuaternion(new T.Quaternion());
    return rq.invert().multiply(q);
  };

  const a = ptRig(arm);
  const b = ptRig(fore);
  const c = ptRig(wrist);
  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  if (l1 < 1e-4 || l2 < 1e-4) return;

  const delta = targetRig.clone().sub(a);
  const rawLen = delta.length();
  if (rawLen < 1e-5) return;
  const d = clamp(rawLen, Math.abs(l1 - l2) + 0.0001, l1 + l2 - 0.0001);
  const axis = delta.divideScalar(rawLen);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const normal = bendRig.clone().addScaledVector(axis, -bendRig.dot(axis));
  if (normal.lengthSq() < 1e-8) return;
  normal.normalize();
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const elbow = a.clone().addScaledVector(axis, along).addScaledVector(normal, h);

  const aimBone = (bone, childPosRig, goalPosRig) => {
    const from = ptRig(bone);
    const oldDir = childPosRig.clone().sub(from);
    const newDir = goalPosRig.clone().sub(from);
    if (oldDir.lengthSq() < 1e-8 || newDir.lengthSq() < 1e-8) return;
    oldDir.normalize();
    newDir.normalize();
    const deltaQ = new T.Quaternion().setFromUnitVectors(oldDir, newDir);
    const desiredRig = deltaQ.multiply(rotRig(bone));
    const parentRig = bone.parent ? rotRig(bone.parent) : new T.Quaternion();
    bone.quaternion.copy(parentRig.invert().multiply(desiredRig));
    root.updateMatrixWorld(true);
  };

  aimBone(arm, ptRig(fore), elbow);
  aimBone(fore, ptRig(wrist), a.clone().addScaledVector(axis, d));
}

function applyStaffWorkOverlay(rig, clipBuffer, clipMap, clipBoneCount, staffClipName, time) {
  const def = STAFF_WORK[staffClipName];
  const seated = Boolean(def.seated);
  const baseClip = clipMap.get(seated ? 'Sit' : 'Wait') ?? clipMap.get('Idle');
  const baseTime = seated ? Math.min(5.0, Math.max(0, baseClip.duration - 0.0001)) : 0;
  sampleRawClip(rig, clipBuffer, baseClip, clipBoneCount, baseTime);

  const chest = rig.byName.Chest;
  const head = rig.byName.Head;
  chest.rotation.set(0, 0, 0);
  head.rotation.set(0, 0, 0);
  rig.root.updateMatrixWorld(true);

  const invRoot = rig.root.matrixWorld.clone().invert();
  const captureRest = side => {
    const arm = side < 0 ? rig.byName.RightArm : rig.byName.LeftArm;
    const fore = side < 0 ? rig.byName.RightForearm : rig.byName.LeftForearm;
    const wrist = side < 0 ? rig.byName.RightWrist : rig.byName.LeftWrist;
    const shoulder = arm.getWorldPosition(new T.Vector3()).applyMatrix4(invRoot);
    const elbow = fore.getWorldPosition(new T.Vector3()).applyMatrix4(invRoot);
    let restWrist;
    if (seated) {
      restWrist = wrist.getWorldPosition(new T.Vector3()).applyMatrix4(invRoot);
    } else {
      const armLen = fore.position.length() + wrist.position.length();
      restWrist = shoulder.clone().add(new T.Vector3(side * 0.26, -0.90, 0.06).multiplyScalar(armLen));
    }
    const axis = restWrist.clone().sub(shoulder);
    if (axis.lengthSq() > 1e-8) axis.normalize();
    const toElbow = elbow.clone().sub(shoulder);
    const perp = toElbow.addScaledVector(axis, -toElbow.dot(axis));
    const restBend = perp.lengthSq() > 1e-8 ? perp.normalize() : new T.Vector3(0, -1, 0);
    return { arm, fore, wrist, restWrist, restBend };
  };

  const right = captureRest(-1);
  const left = captureRest(1);

  const cProxy = { chest: { rotation: { x: 0, y: 0 } }, head: { rotation: { x: 0, y: 0 } } };
  const targets = [];
  def.pose(time, (side, point, amount) => targets.push({ side, point, amount }), cProxy);

  chest.rotation.set(cProxy.chest.rotation.x, cProxy.chest.rotation.y, 0, 'XYZ');
  head.rotation.set(cProxy.head.rotation.x, cProxy.head.rotation.y, 0, 'XYZ');
  rig.root.updateMatrixWorld(true);

  for (const { side, point, amount } of targets) {
    if (amount <= 1e-4) continue;
    const limb = side < 0 ? right : left;
    const target = limb.restWrist.clone().lerp(new T.Vector3(point[0], point[1], point[2]), amount);
    const goalBend = new T.Vector3(side * 0.28, -1, -0.22).normalize();
    const bend = limb.restBend.clone().lerp(goalBend, amount);
    if (bend.lengthSq() > 1e-8) bend.normalize();
    solveStaffLimb(rig.root, limb.arm, limb.fore, limb.wrist, target, bend);
  }

  if (staffClipName === 'office' || staffClipName === 'screeningDesk' || staffClipName === 'ticketBooth' || staffClipName === 'helpDesk') {
    rig.contactRig.applyOfficeTyping(time, staffClipName);
  } else {
    rig.contactRig.apply(null, false);
  }
  const sitDrape = seated ? computeSitDrapeAndFixSkirtBones(rig, 'Sit') : 0;
  rig.root.updateMatrixWorld(true);
  return sitDrape;
}

const _skinMat = new T.Matrix4();
function writeSkinFrame(outFloats, frameOffset, rig) {
  rig.root.updateMatrixWorld(true);
  const boneCount = rig.bones.length;
  for (let b = 0; b < boneCount; b++) {
    _skinMat.multiplyMatrices(rig.bones[b].matrixWorld, rig.bindInverses[b]);
    const e = _skinMat.elements;
    // Store 3 rows of 4 floats (row-major 3x4 affine matrix) for fast 3-dot skinning in GLSL
    const o = frameOffset + b * 12;
    outFloats[o + 0] = Math.round(e[0] * 1e5) / 1e5;
    outFloats[o + 1] = Math.round(e[4] * 1e5) / 1e5;
    outFloats[o + 2] = Math.round(e[8] * 1e5) / 1e5;
    outFloats[o + 3] = Math.round(e[12] * 1e5) / 1e5;

    outFloats[o + 4] = Math.round(e[1] * 1e5) / 1e5;
    outFloats[o + 5] = Math.round(e[5] * 1e5) / 1e5;
    outFloats[o + 6] = Math.round(e[9] * 1e5) / 1e5;
    outFloats[o + 7] = Math.round(e[13] * 1e5) / 1e5;

    outFloats[o + 8] = Math.round(e[2] * 1e5) / 1e5;
    outFloats[o + 9] = Math.round(e[6] * 1e5) / 1e5;
    outFloats[o + 10] = Math.round(e[10] * 1e5) / 1e5;
    outFloats[o + 11] = Math.round(e[14] * 1e5) / 1e5;
  }
}

// Bake ALL clips (4 bodies x 46 clips + 2 adult bodies x 14 staff work clips)
console.log('[bake:anime-game] Baking 50-bone animation palette...');
const boneCount = manifest.boneNames.length;
const clipBoneCount = manifest.clipBoneCount;
const allFrameBlocks = [];
let totalFrames = 0;
const bodyMetaList = [];
const staffClipMeta = {};

for (let bi = 0; bi < BODY_ORDER.length; bi++) {
  const bodyKey = BODY_ORDER[bi];
  const bodyDef = manifest.bodies.find(b => b.key === bodyKey);
  if (!bodyDef) throw new Error(`Missing body ${bodyKey} in manifest`);
  const clipBuf = readFileSync(resolve(SOURCE_ROOT, bodyDef.clipsFile));
  const clipArrayBuf = clipBuf.buffer.slice(clipBuf.byteOffset, clipBuf.byteOffset + clipBuf.byteLength);
  const clipMap = new Map(bodyDef.clips.map(c => [c.name, c]));
  const rig = buildBodyRig(bodyDef);

  // Measure Idle hip height as reference for seated pelvis offsets
  sampleRawClip(rig, clipArrayBuf, clipMap.get('Idle'), clipBoneCount, 0);
  const idleHip = rig.bones[0].position.clone();

  const clipsOut = {};
  const sitDrapeCurves = {};
  const seatedPelvisOffsets = {};

  const bakeOneClip = (clipName, sampleCount, modern = false) => {
    const meta = clipMap.get(clipName) ?? clipMap.get('Idle');
    const startFrame = totalFrames;
    const block = new Float32Array(sampleCount * boneCount * 12);
    const drapeCurve = /^(Sit|Toilet)$/.test(clipName) ? [] : null;
    const pelvisCurve = /^(Sit|Toilet)$/.test(clipName) ? [] : null;

    const isRailClip = /^Escalator/.test(clipName);
    for (let f = 0; f < sampleCount; f++) {
      const frac = meta.loop ? f / sampleCount : f / Math.max(1, sampleCount - 1);
      // For Escalator clips, start from the clean standing frame (t = 0) before applying live rail IK
      // so all 4 bands blend cleanly from relaxed standing arms onto the exact rubber handrail crown.
      const time = isRailClip ? 0 : meta.duration * frac;
      sampleRawClip(rig, clipArrayBuf, meta, clipBoneCount, time);
      applyBakedHandFingers(rig.contactRig, clipName, frac, modern);
      const drape = computeSitDrapeAndFixSkirtBones(rig, clipName);
      if (drapeCurve) drapeCurve.push(Math.round(drape * 1000) / 1000);
      if (pelvisCurve) {
        const hp = rig.bones[0].position;
        pelvisCurve.push([
          Math.round((hp.x - idleHip.x) * 10000) / 10000,
          Math.round((hp.y - idleHip.y) * 10000) / 10000,
          Math.round((hp.z - idleHip.z) * 10000) / 10000,
        ]);
      }
      writeSkinFrame(block, f * boneCount * 12, rig);
    }
    allFrameBlocks.push(block);
    totalFrames += sampleCount;
    if (modern) { clipsOut[clipName].modernStart = startFrame; return; }
    clipsOut[clipName] = { startFrame, frames: sampleCount, duration: meta.duration, loop: Boolean(meta.loop) };
    if (drapeCurve) sitDrapeCurves[clipName] = drapeCurve;
    if (pelvisCurve) seatedPelvisOffsets[clipName] = pelvisCurve;
  };

  bakeOneClip('Idle', IDLE_SAMPLES);
  bakeOneClip('WalkSlow', WALK_SAMPLES);
  bakeOneClip('Walk', WALK_SAMPLES);
  bakeOneClip('WalkFast', WALK_SAMPLES);
  for (const base of ACTIVITY_CLIP_BASES) {
    const samples = base === 'Escalator' || base === 'EscalatorLeft' ? RAIL_SAMPLES : ACTIVITY_SAMPLES;
    for (const suffix of HAND_SUFFIXES) {
      bakeOneClip(base + suffix, samples);
      if (base === 'QR' || base === 'Card') bakeOneClip(base + suffix, samples, true);
    }
  }

  // Bake 14 staff work clips for adult bodies (woman & man)
  if (bodyKey === 'woman' || bodyKey === 'man') {
    staffClipMeta[bodyKey] = {};
    for (const staffClip of STAFF_CLIP_NAMES) {
      const def = STAFF_WORK[staffClip];
      const startFrame = totalFrames;
      const block = new Float32Array(STAFF_SAMPLES * boneCount * 12);
      const isOneShot = staffClip === 'bin' || staffClip === 'door';
      let sitDrape = 0;
      for (let f = 0; f < STAFF_SAMPLES; f++) {
        const frac = f / (STAFF_SAMPLES - 1);
        const time = def.duration * frac;
        const d = applyStaffWorkOverlay(rig, clipArrayBuf, clipMap, clipBoneCount, staffClip, time);
        if (f === 0) sitDrape = Math.round(d * 1000) / 1000;
        writeSkinFrame(block, f * boneCount * 12, rig);
      }
      allFrameBlocks.push(block);
      totalFrames += STAFF_SAMPLES;
      staffClipMeta[bodyKey][staffClip] = {
        startFrame,
        frames: STAFF_SAMPLES,
        duration: def.duration,
        seated: Boolean(def.seated),
        loop: !isOneShot,
        sitDrape,
      };
    }
  }

  bodyMetaList.push({
    key: bodyKey,
    wristOrigins: [17, 13].map(i => new T.Vector3().setFromMatrixPosition(rig.bindInverses[i].clone().invert()).toArray()),
    name: bodyDef.name,
    isMale: Boolean(bodyDef.isMale),
    isChild: Boolean(bodyDef.isChild),
    baseHeightMetres: bodyDef.baseHeightMetres,
    eyeHeightMetres: bodyDef.eyeHeightMetres,
    walkProfiles: bodyDef.walkProfiles,
    clips: clipsOut,
    sitDrapeCurves,
    seatedPelvisOffsets,
  });
}

// Tail of the palette: one bind-space handle grip per body. The shader
// composes just the carrying fingers with the current animated wrist.
for (const key of BODY_ORDER) {
  const rig = buildBodyRig(manifest.bodies.find(b => b.key === key));
  rig.contactRig.left.grip();
  rig.contactRig.right.grip();
  const block = new Float32Array(boneCount * 12);
  writeSkinFrame(block, 0, rig);
  allFrameBlocks.push(block);
  totalFrames++;
}

// Pack clips.bin (header + float16 bone matrices, zlib-deflated)
const totalMatrixFloats = totalFrames * boneCount * 12;
const clipHalfs = new Uint16Array(totalMatrixFloats);
let floatCursor = 0;
for (const block of allFrameBlocks) {
  for (let i = 0; i < block.length; i++) {
    clipHalfs[floatCursor++] = T.DataUtils.toHalfFloat(block[i]);
  }
}
const clipsRawHeader = Buffer.alloc(16);
clipsRawHeader.writeUInt32LE(MAGIC_CLIPS, 0);
clipsRawHeader.writeUInt32LE(PACK_VERSION, 4);
clipsRawHeader.writeUInt32LE(totalFrames, 8);
clipsRawHeader.writeUInt32LE(boneCount, 12);
const clipsRaw = Buffer.concat([
  clipsRawHeader,
  Buffer.from(clipHalfs.buffer, clipHalfs.byteOffset, clipHalfs.byteLength),
]);
const clipsDeflated = deflateSync(clipsRaw, { level: 9 });
console.log(`[bake:anime-game] clips.bin: ${totalFrames} frames x ${boneCount} bones -> ${(clipsDeflated.byteLength / 1048576).toFixed(2)} MiB (raw ${(clipsRaw.byteLength / 1048576).toFixed(2)} MiB)`);

// ============================================================================
// 2. Load Source Meshes + Build 3 Independent LOD Tiers (High / Balanced / Low)
// ============================================================================

function loadSourceMesh(relPath) {
  const buf = readFileSync(resolve(SOURCE_ROOT, relPath));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const geo = parseAnimeMeshBinary(ab);
  const pos = geo.getAttribute('position').array;
  const norm = geo.getAttribute('normal').array;
  const uv = geo.getAttribute('uv').array;
  const uv1 = geo.getAttribute('uv1').array;
  const skinIdx = geo.getAttribute('skinIndex').array;
  const skinW = geo.getAttribute('skinWeight').array;
  const indices = new Uint32Array(geo.getIndex().array);

  // Extract peak SeatedDrape delta if ANPM v2 morph targets exist
  let drapePos = null;
  if (geo.morphAttributes.position && geo.morphAttributes.position.length > 0) {
    const lastFrame = geo.morphAttributes.position[geo.morphAttributes.position.length - 1];
    drapePos = new Float32Array(lastFrame.array);
  }
  geo.dispose();
  return {
    vCount: pos.length / 3,
    pos: new Float32Array(pos),
    norm: new Float32Array(norm),
    uv: new Float32Array(uv),
    uv1: new Float32Array(uv1),
    skinIdx: new Uint16Array(skinIdx),
    skinW: new Float32Array(skinW),
    indices,
    drapePos,
    hasDrape: drapePos !== null,
  };
}

function dominantBoneOf(mesh, v) {
  let bestW = -1;
  let bestB = 0;
  for (let k = 0; k < 4; k++) {
    const w = mesh.skinW[v * 4 + k];
    if (w > bestW) {
      bestW = w;
      bestB = mesh.skinIdx[v * 4 + k];
    }
  }
  return bestB;
}

// Region class for bone separation during Low simplification so arms never web to torso/legs.
function limbGroupOf(boneIdx) {
  if (boneIdx >= 5 && boneIdx <= 7) return 1; // Left leg
  if (boneIdx >= 8 && boneIdx <= 10) return 2; // Right leg
  if ((boneIdx >= 11 && boneIdx <= 14) || (boneIdx >= 22 && boneIdx <= 35)) return 3; // Left arm/hand
  if ((boneIdx >= 15 && boneIdx <= 18) || (boneIdx >= 36 && boneIdx <= 49)) return 4; // Right arm/hand
  if (boneIdx >= 2 && boneIdx <= 4) return 5; // Head/hair
  return 0; // Torso/hips/skirt/satchel
}

function simplifyMesh(mesh, ratio, isLow) {
  const origTris = mesh.indices.length / 3;
  const targetTris = isLow
    ? Math.max(12, Math.floor(origTris * ratio))
    : Math.max(24, Math.round(origTris * ratio));
  const targetIndices = targetTris * 3;
  if (targetIndices >= mesh.indices.length) return mesh;

  // Build attribute vector: uv (2) + limbGroup one-hot (6) so meshopt respects UV islands and never merges limbs to torso!
  const attrCount = 8;
  const attrs = new Float32Array(mesh.vCount * attrCount);
  const locked = new Uint8Array(mesh.vCount);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let v = 0; v < mesh.vCount; v++) {
    const y = mesh.pos[v * 3 + 1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let v = 0; v < mesh.vCount; v++) {
    const o = v * attrCount;
    attrs[o + 0] = mesh.uv[v * 2];
    attrs[o + 1] = mesh.uv[v * 2 + 1];
    const grp = limbGroupOf(dominantBoneOf(mesh, v));
    attrs[o + 2 + grp] = 1.0;
    const y = mesh.pos[v * 3 + 1];
    // Lock lowest sole vertices and crown apex so silhouette bounds and ground contact survive reduction
    if (y <= minY + 0.008 || y >= maxY - 0.012) locked[v] = 1;
  }
  const attrWeights = [0.6, 0.6, 4.0, 4.0, 4.0, 4.0, 4.0, 4.0];

  let [reduced] = MeshoptSimplifier.simplifyWithAttributes(
    mesh.indices,
    mesh.pos,
    3,
    attrs,
    attrCount,
    attrWeights,
    locked,
    targetIndices,
    isLow ? 0.08 : 0.02,
    ['LockBorder'],
  );

  // If LockBorder prevented hitting <=10% on Low, retry permissive pass while keeping limb separation
  if (isLow && reduced.length > Math.floor(origTris * 0.10) * 3) {
    [reduced] = MeshoptSimplifier.simplifyWithAttributes(
      mesh.indices,
      mesh.pos,
      3,
      attrs,
      attrCount,
      attrWeights,
      locked,
      targetIndices,
      0.25,
    );
  }
  if (isLow && reduced.length > Math.floor(origTris * 0.10) * 3) {
    [reduced] = MeshoptSimplifier.simplify(
      mesh.indices,
      mesh.pos,
      3,
      targetIndices,
      1.0,
      ['Sparse'],
    );
  }
  // Safety cap: drop any triangles that bridge different arm/leg groups on Low
  let cleaned = reduced;
  if (isLow) {
    const kept = [];
    for (let i = 0; i < reduced.length; i += 3) {
      const g0 = limbGroupOf(dominantBoneOf(mesh, reduced[i]));
      const g1 = limbGroupOf(dominantBoneOf(mesh, reduced[i + 1]));
      const g2 = limbGroupOf(dominantBoneOf(mesh, reduced[i + 2]));
      const hasLeftArm = g0 === 3 || g1 === 3 || g2 === 3;
      const hasRightArm = g0 === 4 || g1 === 4 || g2 === 4;
      const hasLeg = g0 === 1 || g0 === 2 || g1 === 1 || g1 === 2 || g2 === 1 || g2 === 2;
      if ((hasLeftArm && hasRightArm) || ((hasLeftArm || hasRightArm) && hasLeg)) continue;
      kept.push(reduced[i], reduced[i + 1], reduced[i + 2]);
    }
    if (kept.length >= 36) cleaned = new Uint32Array(kept);
  }
  // Enforce strict <= 9.5% pre-payment triangle cap for Low so post-payment outfits stay strictly <= 10%
  const hardMax = Math.floor(origTris * 0.095) * 3;
  if (isLow && cleaned.length > hardMax && hardMax >= 3) {
    cleaned = cleaned.subarray(0, hardMax);
  }

  // Compact referenced vertices
  const remap = new Int32Array(mesh.vCount).fill(-1);
  const used = [];
  const newIndices = new Uint32Array(cleaned.length);
  for (let i = 0; i < cleaned.length; i++) {
    const oldV = cleaned[i];
    let nv = remap[oldV];
    if (nv < 0) {
      nv = used.length;
      remap[oldV] = nv;
      used.push(oldV);
    }
    newIndices[i] = nv;
  }

  const nvCount = used.length;
  const pos = new Float32Array(nvCount * 3);
  const norm = new Float32Array(nvCount * 3);
  const uv = new Float32Array(nvCount * 2);
  const uv1 = new Float32Array(nvCount * 2);
  const skinIdx = new Uint16Array(nvCount * 4);
  const skinW = new Float32Array(nvCount * 4);
  const drapePos = mesh.drapePos ? new Float32Array(nvCount * 3) : null;

  for (let i = 0; i < nvCount; i++) {
    const o = used[i];
    pos.set(mesh.pos.subarray(o * 3, o * 3 + 3), i * 3);
    norm.set(mesh.norm.subarray(o * 3, o * 3 + 3), i * 3);
    uv.set(mesh.uv.subarray(o * 2, o * 2 + 2), i * 2);
    uv1.set(mesh.uv1.subarray(o * 2, o * 2 + 2), i * 2);
    skinIdx.set(mesh.skinIdx.subarray(o * 4, o * 4 + 4), i * 4);
    skinW.set(mesh.skinW.subarray(o * 4, o * 4 + 4), i * 4);
    if (drapePos) drapePos.set(mesh.drapePos.subarray(o * 3, o * 3 + 3), i * 3);
  }

  return { vCount: nvCount, pos, norm, uv, uv1, skinIdx, skinW, indices: newIndices, drapePos, hasDrape: mesh.hasDrape };
}

function packPool(meshes) {
  const partCount = meshes.length;
  const partVertexOffsets = new Uint32Array(partCount);
  const partTriangleCounts = new Uint32Array(partCount);
  let totalVertices = 0;
  let maxCorners = 0;

  for (let i = 0; i < partCount; i++) {
    partVertexOffsets[i] = totalVertices;
    partTriangleCounts[i] = meshes[i].indices.length / 3;
    totalVertices += meshes[i].vCount;
    if (meshes[i].indices.length > maxCorners) maxCorners = meshes[i].indices.length;
    if (meshes[i].vCount > 65535) {
      throw new Error(`Part ${i} has ${meshes[i].vCount} vertices (> 65535 uint16 limit)`);
    }
  }

  // 4 RGBA16I texels (16 int16 values) per vertex; indices stored unpadded (padded to maxCorners on load).
  const vertices = new Int16Array(totalVertices * 16);
  let totalIndexCount = 0;
  for (let i = 0; i < partCount; i++) totalIndexCount += meshes[i].indices.length;
  const indices = new Uint16Array(totalIndexCount);
  let indexCursor = 0;

  for (let p = 0; p < partCount; p++) {
    const m = meshes[p];
    const vStart = partVertexOffsets[p];
    for (let v = 0; v < m.vCount; v++) {
      const o = (vStart + v) * 16;
      const dx = m.drapePos ? m.drapePos[v * 3 + 0] : 0;
      const dy = m.drapePos ? m.drapePos[v * 3 + 1] : 0;
      const dz = m.drapePos ? m.drapePos[v * 3 + 2] : 0;

      // Texel 0: posX, posY, posZ, drapeX
      vertices[o + 0] = clampI16(m.pos[v * 3 + 0] * POS_SCALE);
      vertices[o + 1] = clampI16(m.pos[v * 3 + 1] * POS_SCALE);
      vertices[o + 2] = clampI16(m.pos[v * 3 + 2] * POS_SCALE);
      vertices[o + 3] = clampI16(dx * POS_SCALE);

      // Texel 1: normX, normY, normZ, drapeY
      vertices[o + 4] = clampI16(clamp(m.norm[v * 3 + 0], -1, 1) * NORM_SCALE);
      vertices[o + 5] = clampI16(clamp(m.norm[v * 3 + 1], -1, 1) * NORM_SCALE);
      vertices[o + 6] = clampI16(clamp(m.norm[v * 3 + 2], -1, 1) * NORM_SCALE);
      vertices[o + 7] = clampI16(dy * POS_SCALE);

      // Texel 2: uvX, uvY, drapeZ, bone0 + bone1*64
      const b0 = clamp(m.skinIdx[v * 4 + 0], 0, 63);
      const b1 = clamp(m.skinIdx[v * 4 + 1], 0, 63);
      const b2 = clamp(m.skinIdx[v * 4 + 2], 0, 63);
      const b3 = clamp(m.skinIdx[v * 4 + 3], 0, 63);
      const [w0, w1, w2, w3] = quantizeWeights127(
        m.skinW[v * 4 + 0], m.skinW[v * 4 + 1], m.skinW[v * 4 + 2], m.skinW[v * 4 + 3],
      );
      const taper = clamp(m.uv1[v * 2 + 1], 0, 1);

      vertices[o + 8] = clampI16(clamp(m.uv[v * 2 + 0], 0, 1) * UV_SCALE);
      vertices[o + 9] = clampI16(clamp(m.uv[v * 2 + 1], 0, 1) * UV_SCALE);
      vertices[o + 10] = clampI16(dz * POS_SCALE);
      vertices[o + 11] = b0 + b1 * 64;

      // Texel 3: bone2 + bone3*64, w0 + w1*128, w2 + w3*128, taper
      vertices[o + 12] = b2 + b3 * 64;
      vertices[o + 13] = w0 + w1 * 128;
      vertices[o + 14] = w2 + w3 * 128;
      // Negative taper is reserved for rigid payment props (see CrowdSystem).
      vertices[o + 15] = v >= m.paymentStart ? -m.paymentModes[v - m.paymentStart] : clampI16(taper * UV_SCALE);
    }

    for (let i = 0; i < m.indices.length; i++) {
      indices[indexCursor++] = m.indices[i];
    }
  }

  return { partCount, totalVertices, maxCorners, totalIndexCount, partVertexOffsets, partTriangleCounts, vertices, indices };
}

function serializeTierPack(pools) {
  const chunks = [];
  const header = Buffer.alloc(12);
  header.writeUInt32LE(MAGIC_MESHES, 0);
  header.writeUInt32LE(PACK_VERSION, 4);
  header.writeUInt32LE(pools.length, 8);
  chunks.push(header);

  for (const pool of pools) {
    const ph = Buffer.alloc(16);
    ph.writeUInt32LE(pool.partCount, 0);
    ph.writeUInt32LE(pool.totalVertices, 4);
    ph.writeUInt32LE(pool.maxCorners, 8);
    ph.writeUInt32LE(pool.totalIndexCount, 12);
    chunks.push(ph);
    chunks.push(Buffer.from(pool.partVertexOffsets.buffer, pool.partVertexOffsets.byteOffset, pool.partVertexOffsets.byteLength));
    chunks.push(Buffer.from(pool.partTriangleCounts.buffer, pool.partTriangleCounts.byteOffset, pool.partTriangleCounts.byteLength));
    chunks.push(Buffer.from(pool.vertices.buffer, pool.vertices.byteOffset, pool.vertices.byteLength));
    chunks.push(Buffer.from(pool.indices.buffer, pool.indices.byteOffset, pool.indices.byteLength));
  }
  return deflateSync(Buffer.concat(chunks), { level: 9 });
}

console.log('[bake:anime-game] Loading source meshes and generating 3 independent LOD tiers...');
const outfitHigh = manifest.outfitMeshes.map(o => loadSourceMesh(o.mesh));
const hairHigh = manifest.hairs.map(h => loadSourceMesh(h.mesh));
const bagHigh = manifest.bagMeshes.map(b => loadSourceMesh(b.mesh));
const staffHigh = manifest.staffMeshes.map(rel => loadSourceMesh(rel));

const tiers = {
  high: [outfitHigh, hairHigh, bagHigh, staffHigh],
  balanced: [
    outfitHigh.map(m => simplifyMesh(m, BALANCED_RATIO, false)),
    hairHigh.map(m => simplifyMesh(m, BALANCED_RATIO, false)),
    bagHigh.map(m => simplifyMesh(m, BALANCED_RATIO, false)),
    staffHigh.map(m => simplifyMesh(m, BALANCED_RATIO, false)),
  ],
  low: [
    outfitHigh.map(m => simplifyMesh(m, LOW_RATIO, true)),
    hairHigh.map(m => simplifyMesh(m, LOW_RATIO, true)),
    bagHigh.map(m => simplifyMesh(m, LOW_RATIO, true)),
    staffHigh.map(m => simplifyMesh(m, LOW_RATIO, true)),
  ],
};

// Append after simplification so a thin card survives every LOD. Both hands
// use the same wrist-local grip as the lab, transformed to the skin bind pose.
function paymentParts(body, low) {
  const rig = buildBodyRig(body);
  const parts = [];
  for (const phone of [true, false]) {
    for (const left of [false, true]) {
      const hand = left ? rig.contactRig.left : rig.contactRig.right;
      const { basis, centre } = hand.paymentGrip(phone);
      const box = low
        ? new T.PlaneGeometry(phone ? .073 : .054, phone ? .147 : .086).rotateX(-Math.PI / 2)
        : phone ? new T.BoxGeometry(.073, .010, .147) : new T.BoxGeometry(.054, .002, .086);
      box.applyQuaternion(basis);
      box.translate(centre.x, centre.y, centre.z);
      box.applyMatrix4(hand.wrist.matrixWorld);
      parts.push({ box, wrist: left ? 13 : 17, mode: (phone ? 4 : 6) + Number(left) });
    }
  }
  return parts;
}

function withPayments(mesh, index, payments) {
  const parts = payments.get(manifest.outfitMeshes[index].body);
  const count = parts.reduce((n, p) => n + p.box.attributes.position.count, 0);
  const extraIndices = parts.reduce((n, p) => n + p.box.index.count, 0);
  const result = { ...mesh, paymentStart: mesh.vCount, paymentModes: new Uint8Array(count) };
  function grow(array, extra) {
    const out = new array.constructor(array.length + extra);
    out.set(array);
    return out;
  }
  for (const [key, size] of Object.entries({pos:3, norm:3, uv:2, uv1:2, skinIdx:4, skinW:4, drapePos:3})) {
    if (mesh[key]) result[key] = grow(mesh[key], size * count);
  }
  result.indices = grow(mesh.indices, extraIndices);
  let cursor = mesh.indices.length;
  for (const { box, wrist, mode } of parts) {
    const start = result.vCount;
    result.pos.set(box.attributes.position.array, start * 3);
    result.norm.set(box.attributes.normal.array, start * 3);
    result.uv.set(box.attributes.uv.array, start * 2);
    for (const i of box.index.array) result.indices[cursor++] = start + i;
    result.vCount += box.attributes.position.count;
    for (let i = start; i < result.vCount; i++) {
      result.skinIdx[i * 4] = wrist;
      result.skinW[i * 4] = 1;
      result.paymentModes[i - mesh.vCount] = mode;
    }
  }
  return result;
}
for (const [tier, pools] of Object.entries(tiers)) {
  const payments = new Map(manifest.bodies.map(body => [body.key, paymentParts(body, tier === 'low')]));
  pools[0] = pools[0].map((mesh, index) => withPayments(mesh, index, payments));
}

// Prepare clean output directories
if (existsSync(OUT_PUBLIC)) rmSync(OUT_PUBLIC, { recursive: true, force: true });
mkdirSync(OUT_TEX, { recursive: true });

const clipsBytes = writeChecked(resolve(OUT_PUBLIC, 'clips.bin'), clipsDeflated);

const tierStats = {};
for (const [tierName, poolMeshes] of Object.entries(tiers)) {
  const packed = poolMeshes.map(packPool);
  const crowdDeflated = serializeTierPack([packed[0]]);
  const hairsDeflated = serializeTierPack([packed[1], packed[2]]);
  const staffDeflated = serializeTierPack([packed[3]]);
  const crowdFile = `meshes-${tierName}-crowd.bin`;
  const hairsFile = `meshes-${tierName}-hairs.bin`;
  const staffFile = `meshes-${tierName}-staff.bin`;
  const crowdBytes = writeChecked(resolve(OUT_PUBLIC, crowdFile), crowdDeflated);
  const hairsBytes = writeChecked(resolve(OUT_PUBLIC, hairsFile), hairsDeflated);
  const staffBytes = writeChecked(resolve(OUT_PUBLIC, staffFile), staffDeflated);
  tierStats[tierName] = {
    crowdFile,
    hairsFile,
    staffFile,
    crowdBytes,
    hairsBytes,
    staffBytes,
    bytes: crowdBytes + hairsBytes + staffBytes,
    outfits: { parts: packed[0].partCount, vertices: packed[0].totalVertices, maxTriangles: packed[0].maxCorners / 3, partTriangles: Array.from(packed[0].partTriangleCounts) },
    hairs: { parts: packed[1].partCount, vertices: packed[1].totalVertices, maxTriangles: packed[1].maxCorners / 3, partTriangles: Array.from(packed[1].partTriangleCounts) },
    bags: { parts: packed[2].partCount, vertices: packed[2].totalVertices, maxTriangles: packed[2].maxCorners / 3, partTriangles: Array.from(packed[2].partTriangleCounts) },
    staff: { parts: packed[3].partCount, vertices: packed[3].totalVertices, maxTriangles: packed[3].maxCorners / 3, partTriangles: Array.from(packed[3].partTriangleCounts) },
  };
  console.log(`[bake:anime-game] ${crowdFile}=${(crowdBytes / 1048576).toFixed(2)} MiB, ${hairsFile}=${(hairsBytes / 1048576).toFixed(2)} MiB, ${staffFile}=${(staffBytes / 1048576).toFixed(2)} MiB | max tris: body=${packed[0].maxCorners / 3}, hair=${packed[1].maxCorners / 3}, bag=${packed[2].maxCorners / 3}, staff=${packed[3].maxCorners / 3}`);
}

// ============================================================================
// 3. Pack Bit-Exact 2048x2048 RGBA Texture Sheets
// ============================================================================

function downsampleRgbaExact(src, srcSize, dstSize) {
  if (srcSize === dstSize) return src;
  if (srcSize % dstSize !== 0) {
    throw new Error(`Cannot box-downsample ${srcSize} -> ${dstSize} (non-integer factor)`);
  }
  const factor = srcSize / dstSize;
  const area = factor * factor;
  const half = area >> 1;
  const dst = Buffer.allocUnsafe(dstSize * dstSize * 4);
  for (let y = 0; y < dstSize; y++) {
    const sy0 = y * factor;
    for (let x = 0; x < dstSize; x++) {
      const sx0 = x * factor;
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < factor; dy++) {
        let rowOff = ((sy0 + dy) * srcSize + sx0) * 4;
        for (let dx = 0; dx < factor; dx++) {
          r += src[rowOff];
          g += src[rowOff + 1];
          b += src[rowOff + 2];
          a += src[rowOff + 3];
          rowOff += 4;
        }
      }
      const dstOff = (y * dstSize + x) * 4;
      dst[dstOff] = (r + half) / area | 0;
      dst[dstOff + 1] = (g + half) / area | 0;
      dst[dstOff + 2] = (b + half) / area | 0;
      dst[dstOff + 3] = (a + half) / area | 0;
    }
  }
  return dst;
}

async function loadTileRgba(rel) {
  const { data, info } = await sharp(resolve(SOURCE_ROOT, rel))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 4 || info.width !== info.height || info.width < TILE_SIZE || info.width % TILE_SIZE !== 0) {
    throw new Error(`Expected square multiple of ${TILE_SIZE} RGBA for ${rel}, got ${info.width}x${info.height}x${info.channels}`);
  }
  return downsampleRgbaExact(data, info.width, TILE_SIZE);
}

async function packSheet(tileRelPaths, destPath) {
  const buf = Buffer.alloc(SHEET_SIZE * SHEET_SIZE * 4);
  for (let i = 0; i < tileRelPaths.length; i++) {
    const rel = tileRelPaths[i];
    if (!rel) continue;
    const tileData = await loadTileRgba(rel);
    const tx = (i % SHEET_TILES) * TILE_SIZE;
    const ty = Math.floor(i / SHEET_TILES) * TILE_SIZE;
    const rowBytes = TILE_SIZE * 4;
    for (let y = 0; y < TILE_SIZE; y++) {
      const srcOff = y * rowBytes;
      const dstOff = ((ty + y) * SHEET_SIZE + tx) * 4;
      tileData.copy(buf, dstOff, srcOff, srcOff + rowBytes);
    }
  }
  const png = await sharp(buf, { raw: { width: SHEET_SIZE, height: SHEET_SIZE, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return writeChecked(destPath, png);
}

console.log('[bake:anime-game] Packing bit-exact 2048x2048 RGBA texture sheets...');
const outfitSheetFiles = [];
const outfitSheetCount = Math.ceil(manifest.outfitMeshes.length / SHEET_CAP);
let outfitTexBytes = 0;
for (let s = 0; s < outfitSheetCount; s++) {
  const slice = manifest.outfitMeshes.slice(s * SHEET_CAP, (s + 1) * SHEET_CAP).map(o => o.atlas);
  const rel = `textures/outfits-${s}.png`;
  outfitTexBytes += await packSheet(slice, resolve(OUT_PUBLIC, rel));
  outfitSheetFiles.push(rel);
}

const staffRoleKeys = manifest.staffRoles.map(r => r.key);
const staffCitySheets = {};
let staffTexBytes = 0;
for (const city of manifest.cities) {
  const tiles = [];
  for (const roleKey of staffRoleKeys) {
    for (const bodyKey of ['woman', 'man']) {
      tiles.push(manifest.staffCities[city]?.[roleKey]?.[bodyKey]?.atlas ?? null);
    }
  }
  const rel = `textures/staff-${city}.png`;
  staffTexBytes += await packSheet(tiles, resolve(OUT_PUBLIC, rel));
  staffCitySheets[city] = rel;
}

// Pack unique per-cut 2048x2048 hair ink-line atlases (excluding shared non-square hairRamp)
const uniqueHairAtlases = [];
const hairAtlasSlot = new Map();
for (const h of manifest.hairs) {
  if (!h.atlas || h.atlas === manifest.sharedTextures.hairRamp) continue;
  if (!hairAtlasSlot.has(h.atlas)) {
    const slotIdx = uniqueHairAtlases.length;
    uniqueHairAtlases.push(h.atlas);
    hairAtlasSlot.set(h.atlas, {
      sheet: Math.floor(slotIdx / SHEET_CAP),
      tileX: (slotIdx % SHEET_CAP) % SHEET_TILES,
      tileY: Math.floor((slotIdx % SHEET_CAP) / SHEET_TILES),
    });
  }
}
const hairSheetFiles = [];
const hairSheetCount = Math.ceil(uniqueHairAtlases.length / SHEET_CAP);
let hairTexBytes = 0;
for (let s = 0; s < hairSheetCount; s++) {
  const slice = uniqueHairAtlases.slice(s * SHEET_CAP, (s + 1) * SHEET_CAP);
  const rel = `textures/hairs-${s}.png`;
  hairTexBytes += await packSheet(slice, resolve(OUT_PUBLIC, rel));
  hairSheetFiles.push(rel);
}

copyFileSync(resolve(SOURCE_ROOT, manifest.sharedTextures.hairRamp), resolve(OUT_TEX, 'hair-ramp.png'));
const bagTile = await loadTileRgba(manifest.sharedTextures.bagAtlas);
const bagPng = await sharp(bagTile, { raw: { width: TILE_SIZE, height: TILE_SIZE, channels: 4 } })
  .png({ compressionLevel: 9 })
  .toBuffer();
writeChecked(resolve(OUT_TEX, 'bag-atlas.png'), bagPng);
console.log(`[bake:anime-game] Packed ${outfitSheetFiles.length} outfit sheets (${(outfitTexBytes / 1048576).toFixed(2)} MiB) + ${hairSheetFiles.length} hair sheets (${(hairTexBytes / 1048576).toFixed(2)} MiB) + ${manifest.cities.length} staff city sheets (${(staffTexBytes / 1048576).toFixed(2)} MiB)`);

// ============================================================================
// 4. Write Lightweight Metadata JSON (`game/src/assets/anime-crowd-meta.json`)
// ============================================================================

const outfitsMeta = manifest.outfitMeshes.map((o, idx) => ({
  body: o.body,
  bodyIndex: BODY_ORDER.indexOf(o.body),
  outfitId: o.outfitId,
  sheet: Math.floor(idx / SHEET_CAP),
  tileX: (idx % SHEET_CAP) % SHEET_TILES,
  tileY: Math.floor((idx % SHEET_CAP) / SHEET_TILES),
  hasDrape: outfitHigh[idx].hasDrape,
  highTriangles: tierStats.high.outfits.partTriangles[idx],
  balancedTriangles: tierStats.balanced.outfits.partTriangles[idx],
  lowTriangles: tierStats.low.outfits.partTriangles[idx],
}));

const hairsMeta = manifest.hairs.map((h, idx) => {
  const slot = h.atlas ? hairAtlasSlot.get(h.atlas) : null;
  return {
    body: h.body,
    bodyIndex: BODY_ORDER.indexOf(h.body),
    cutIndex: h.cutIndex,
    code: h.code,
    label: h.label,
    hatCompressed: Boolean(h.hatCompressed),
    sheet: slot ? slot.sheet : -1,
    tileX: slot ? slot.tileX : 0,
    tileY: slot ? slot.tileY : 0,
    highTriangles: tierStats.high.hairs.partTriangles[idx],
    balancedTriangles: tierStats.balanced.hairs.partTriangles[idx],
    lowTriangles: tierStats.low.hairs.partTriangles[idx],
  };
});

const bagsMeta = manifest.bagMeshes.map((b, idx) => ({
  body: b.body,
  bodyIndex: BODY_ORDER.indexOf(b.body),
  bagId: b.bagId,
  highTriangles: tierStats.high.bags.partTriangles[idx],
  balancedTriangles: tierStats.balanced.bags.partTriangles[idx],
  lowTriangles: tierStats.low.bags.partTriangles[idx],
}));

const staffCitiesMeta = {};
for (const city of manifest.cities) {
  const cityObj = {};
  for (let ri = 0; ri < staffRoleKeys.length; ri++) {
    const roleKey = staffRoleKeys[ri];
    const srcRole = manifest.staffCities[city][roleKey];
    const roleObj = { hasHat: Boolean(srcRole.hasHat), hat: srcRole.hat };
    for (let bi = 0; bi < 2; bi++) {
      const bodyKey = bi === 0 ? 'woman' : 'man';
      const tileIndex = ri * 2 + bi;
      roleObj[bodyKey] = {
        meshIndex: srcRole[bodyKey].meshIndex,
        tileX: tileIndex % SHEET_TILES,
        tileY: Math.floor(tileIndex / SHEET_TILES),
      };
    }
    cityObj[roleKey] = roleObj;
  }
  staffCitiesMeta[city] = cityObj;
}

const recipeSha256 = sha256(JSON.stringify({
  sourceSha256,
  totalFrames,
  tiers: Object.fromEntries(Object.entries(tierStats).map(([k, v]) => [k, v.bytes])),
  clipsBytes,
  outfitTexBytes,
  hairTexBytes,
  staffTexBytes,
}));

const metaJson = {
  schemaVersion: PACK_VERSION,
  style: 'anime-people',
  rights: manifest.rights,
  sourceSha256,
  recipeSha256,
  boneCount,
  totalFrames,
  walkFrames: WALK_SAMPLES,
  activitySamples: ACTIVITY_SAMPLES,
  staffSamples: STAFF_SAMPLES,
  tileSize: TILE_SIZE,
  sheetTiles: SHEET_TILES,
  clipsFile: 'clips.bin',
  sharedTextures: {
    hairRamp: 'textures/hair-ramp.png',
    bagAtlas: 'textures/bag-atlas.png',
  },
  outfitSheets: outfitSheetFiles,
  hairSheets: hairSheetFiles,
  staffCitySheets,
  hairColors: manifest.hairColors,
  hairLabels: manifest.hairLabels,
  bags: manifest.bags,
  cities: manifest.cities,
  staffRoles: manifest.staffRoles,
  staffClipNames: STAFF_CLIP_NAMES,
  staffClips: staffClipMeta,
  bodies: bodyMetaList,
  outfitDefs: manifest.outfitDefs,
  outfits: outfitsMeta,
  hairs: hairsMeta,
  bagMeshes: bagsMeta,
  staffMeshCount: manifest.staffMeshes.length,
  staffCities: staffCitiesMeta,
  tiers: Object.fromEntries(Object.entries(tierStats).map(([k, v]) => [k, {
    crowdFile: v.crowdFile,
    hairsFile: v.hairsFile,
    staffFile: v.staffFile,
    crowdBytes: v.crowdBytes,
    hairsBytes: v.hairsBytes,
    staffBytes: v.staffBytes,
    bytes: v.bytes,
    outfits: { parts: v.outfits.parts, vertices: v.outfits.vertices, maxTriangles: v.outfits.maxTriangles },
    hairs: { parts: v.hairs.parts, vertices: v.hairs.vertices, maxTriangles: v.hairs.maxTriangles },
    bags: { parts: v.bags.parts, vertices: v.bags.vertices, maxTriangles: v.bags.maxTriangles },
    staff: { parts: v.staff.parts, vertices: v.staff.vertices, maxTriangles: v.staff.maxTriangles },
  }])),
};

const metaJsonText = JSON.stringify(metaJson);
const metaText = `// Auto-generated by tools/bake-anime-game-pack.mjs — do not edit by hand.\nexport const ANIME_CROWD_META_JSON: string = ${JSON.stringify(metaJsonText)}\n`;
// Replace atomically even when an editor has memory-mapped the previous metadata.
const tempMeta = OUT_META + '.' + process.pid + '.tmp';
const metaBytes = writeChecked(tempMeta, metaText);
renameSync(tempMeta, OUT_META);

const elapsed = ((performance.now() - tStart) / 1000).toFixed(2);
console.log(`[bake:anime-game] Done in ${elapsed}s! meta=${(metaBytes / 1024).toFixed(1)} KB, clips=${(clipsBytes / 1048576).toFixed(2)} MiB, high=${(tierStats.high.bytes / 1048576).toFixed(2)} MiB, balanced=${(tierStats.balanced.bytes / 1048576).toFixed(2)} MiB, low=${(tierStats.low.bytes / 1048576).toFixed(2)} MiB`);
