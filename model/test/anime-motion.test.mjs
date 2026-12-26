import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, Group, Mesh, Vector3 } from 'three';
import { ALL_ACTIONS } from '../src/anime-people/actions.js';
import { resolveLabContact } from '../src/anime-people/contact-rig.js';
import { AnimeCharacterRig, parseAnimeMeshBinary } from '../src/anime-people/loader.js';
import { posedCrossings } from '../scripts/posed-crossings.mjs';

// Sample the shipped skeleton and clips independently of outfit or bag corrections.
const base = new URL('../public/anime-people/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', base)));
const binary = file => new Uint8Array(readFileSync(new URL(file, base))).buffer;
async function motionRig(body) {
  const rig = new AnimeCharacterRig({
    manifest,
    loadManifest: () => manifest,
    loadClipBuffer: key => binary(manifest.bodies.find(b => b.key === key).clipsFile),
    loadGeometry: file => parseAnimeMeshBinary(binary(file)),
    loadTexture: async () => ({}),
  });
  await rig._ensureBody(body);
  return rig;
}

function pose(rig, action, time, equipment = null, suffix = '') {
  const contact = resolveLabContact(action, time, rig, equipment, { body: rig.bodyKey, seed: 7 }, suffix);
  if (contact?.mode === 'stairs') rig.sampleClip('Walk', contact.walkTime, contact);
  else rig.sampleClip(action + suffix, time, contact);
  return contact;
}

const position = bone => bone.getWorldPosition(new Vector3());

test('staff gestures ease out of and back into the sampled pose, including loop boundaries', async () => {
  for (const body of ['woman', 'man']) {
    const rig = await motionRig(body);
    for (const action of ALL_ACTIONS.filter(a => a.staffTask)) {
      let last, previous;
      for (let i = 0; i <= action.duration * 120; i++) {
        rig.sampleClip(action.baseClip, action.seated ? 5 : 0, {
          mode: 'staff-work', task: action.staffTask, time: i / 120,
        });
        const now = [12, 16, 26, 40].map(j => position(rig.bones[j]));
        // Endpoints of the elbow and index chains. Previously a single
        // sample jumped about 150 mm at the start and end of each reach.
        if (last) now.forEach((p, j) => {
          assert.ok(p.distanceTo(last[j]) < 0.04, `${body} ${action.id} at frame ${i}`);
          if (previous) {
            const midpoint = previous[j].clone().lerp(p, 0.5);
            assert.ok(midpoint.distanceTo(last[j]) < 0.005, `${body} ${action.id} jerk at frame ${i}`);
          }
        });
        previous = last;
        last = now;
      }
    }
  }
});

test('machine taps stay planted, use only the selected hand and land on each button', async () => {
  const equipment = { root: new Group() };
  const screen = new Mesh(new BoxGeometry(0.326, 0.282, 0.09));
  screen.name = 'tvm-screen';
  screen.position.set(0.102, 1.109, 0.644);
  equipment.root.add(screen);
  for (let i = 0; i < 16; i++) {
    const key = new Mesh(new BoxGeometry(0.027, 0.023, 0.012));
    key.name = 'keypad-button';
    key.position.set(-0.2115 - 0.036 * (i % 4), 1.047 - 0.032 * Math.floor(i / 4), 0.486);
    equipment.root.add(key);
  }
  for (const { key: body } of manifest.bodies) {
    const rig = await motionRig(body);
    for (const suffix of ['_Left', '_Right']) {
      const { left, right } = rig.contactRig;
      const [hand, free] = suffix === '_Left' ? [left, right] : [right, left];
      const index = rig.bones[hand.start + 4];
      for (const action of ['Ticket', 'Vending', 'Lift']) {
        const label = body + ' ' + action + suffix;
        pose(rig, action, 0, equipment, suffix);
        const foot = position(rig.bones[7]);
        const rest = position(free.wrist);
        let last = index.localToWorld(hand.tip.clone());
        for (let frame = 1; frame <= 60 * (action === 'Lift' ? 9 : 10); frame++) {
          pose(rig, action, frame / 60, equipment, suffix);
          const tip = index.localToWorld(hand.tip.clone());
          assert.ok(tip.distanceTo(last) < 0.032, `${label} jump at ${frame}`);
          assert.ok(position(rig.bones[7]).distanceTo(foot) < 1e-5, label + ' foot slide');
          assert.ok(position(free.wrist).distanceTo(rest) < 0.12, label + ' second reach');
          if (action === 'Ticket' && tip.y < 0.965) {
            // Vertical cabinet below the sloped TVM console.
            const surface = 0.55 + Math.max(0, tip.y - 0.86) * 0.32;
            assert.ok(tip.z < surface, label + ' through cabinet');
          }
          last = tip;
        }
        assert.ok(last.y < rig.contactRig.hipHeight, label + ' did not lower hand');
        for (let i = 0; i < (action === 'Lift' ? 1 : 5); i++) {
          const { target } = pose(rig, action, 1.7 + i * 1.55, equipment, suffix);
          const tip = index.localToWorld(hand.tip.clone());
          assert.ok(tip.distanceTo(target) < 0.005, label + ' missed tap ' + i);
          const fore = position(hand.wrist).sub(position(hand.fore));
          const finger = tip.clone().sub(position(hand.wrist));
          assert.ok(fore.angleTo(finger) < 0.7, label + ' wrist overflexed');
          if (action === 'Ticket') {
            const z = screen.position.z + (tip.y - screen.position.y) * 0.09 / 0.282;
            assert.ok(Math.abs(tip.z - z) < 0.005, label + ' off screen plane');
          }
        }
      }
    }
  }
});

test('waiting and queueing glance in different directions and loop without a head snap', async () => {
  const rig = await motionRig('woman');
  for (const action of ['Wait', 'Queue']) {
    pose(rig, action, 2);
    const glance = rig.bones[2].quaternion.clone();
    assert.ok(rig.bones[2].rotation.y * (action === 'Wait' ? 1 : -1) > 0.1);
    pose(rig, action, 11.999);
    const end = rig.bones[2].quaternion.clone();
    pose(rig, action, 0.001);
    assert.ok(end.angleTo(rig.bones[2].quaternion) < 0.001);
    pose(rig, action, 2);
    assert.ok(glance.angleTo(rig.bones[2].quaternion) < 1e-5);
  }
});

test('waiting hands stay outside a wide skirt and shoulder bag during glances', async () => {
  const rig = await motionRig('woman');
  for (const bagId of ['none', 'shoulder-left']) {
    await rig.applySpec({ type: 'passenger', body: 'woman', outfitId: 'blouse-skirt', bagId, hairColor: 'black' });
    const { bodyMesh, bagMesh } = rig;
    const hands = [];
    const { skinIndex } = bodyMesh.geometry.attributes;
    const skirt = [];
    for (let i = 0; i < skinIndex.count; i++) {
      const bone = skinIndex.getX(i);
      if (bone === 13 || bone === 17 || bone >= 22) hands.push(i);
      if ([0, 20, 21].includes(bone)) skirt.push(i);
    }
    assert.ok(skirt.length && hands.length);
    for (const action of ['Wait', 'Queue']) {
      for (const t of [0, 2, 5, 7.5, 10]) {
        pose(rig, action, t);
        rig.root.updateMatrixWorld(true);
        const hits = posedCrossings(bodyMesh, hands);
        assert.equal(hits(bodyMesh, skirt), 0, action + ' skirt at ' + t);
        if (bagMesh) {
          const vertices = bagMesh.geometry.attributes.position.count;
          assert.equal(hits(bagMesh, Array.from({ length: vertices }, (_, i) => i)), 0, action + ' bag at ' + t);
        }
      }
    }
  }
});

test('stair weight transfers and landings keep pelvis velocity continuous', async () => {
  for (const { key: body } of manifest.bodies) {
    const rig = await motionRig(body);
    for (const action of ['StairsUp', 'StairsDown']) {
      let last, previousDy;
      for (let i = 0; i <= 624; i++) {
        pose(rig, action, i / 120);
        const y = position(rig.bones[0]).y;
        const dy = y - last;
        if (i > 1) assert.ok(Math.abs(dy - previousDy) < 0.006, `${body} ${action} at frame ${i}`);
        previousDy = dy;
        last = y;
      }
    }
  }
});
