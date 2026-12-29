import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectPeopleSoundEvents, PEOPLE_SOUND_MAP } from '../src/anime-people/sound-events.js';
import {
  createDoorCycleController,
  createStationRunController,
  DOOR_CYCLE_DURATIONS,
  evaluateDoorWarningLights,
  STATION_RUN_PHASES,
} from '../src/trains/sound-events.js';
import { sanitizeAudioPrefs } from '../src/studio-audio.js';

const MODEL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_IDS = new Set(
  JSON.parse(fs.readFileSync(path.join(MODEL_ROOT, 'public', 'sounds', 'station', 'manifest.json'), 'utf8')).map(e => e.id),
);
const EXTRA_IDS = new Set(['footstep', 'ui-tap']);

test('People sound map references only valid station manifest IDs or built-in cues', () => {
  for (const [actionId, cues] of Object.entries(PEOPLE_SOUND_MAP)) {
    assert.ok(Array.isArray(cues) && cues.length > 0, `Empty cue list for ${actionId}`);
    for (const c of cues) {
      assert.ok(MANIFEST_IDS.has(c.id) || EXTRA_IDS.has(c.id), `Unknown sound id "${c.id}" on ${actionId}`);
      assert.ok(Number.isFinite(c.at) && c.at > 0, `Invalid cue timestamp ${c.at} on ${actionId}`);
    }
  }
});

test('People QR/Card fare-gate actions trigger turnstile-tap-open right before gate wings open', () => {
  for (const action of ['QR', 'Card']) {
    const before = collectPeopleSoundEvents(action, 0, 3.0, { loop: false, duration: 8 });
    assert.equal(before.length, 0);
    const hit = collectPeopleSoundEvents(action, 3.0, 3.25, { loop: false, duration: 8 });
    assert.deepEqual(hit.map(e => e.id), ['turnstile-tap-open']);
    // Scrubbing backwards never re-fires
    const back = collectPeopleSoundEvents(action, 3.4, 2.9, { loop: false, duration: 8 });
    assert.equal(back.length, 0);
  }
});

test('People Lift animation triggers tap, closing warning, door slam, and arrival door open in order', () => {
  const fired = [];
  let prev = 0;
  for (let t = 0.05; t <= 9.01; t += 0.05) {
    for (const ev of collectPeopleSoundEvents('Lift', prev, t, { loop: false, duration: 9 })) {
      fired.push(ev.id);
    }
    prev = t;
  }
  assert.deepEqual(fired, ['ui-tap', 'door-closing-warning', 'door-close-movement', 'door-open-movement']);
});

test('People Walk loop wraps cleanly across clip boundary without missing or doubling steps', () => {
  const wrapEvents = collectPeopleSoundEvents('Walk', 1.08, 0.12, { loop: true, duration: 1.12 });
  assert.deepEqual(wrapEvents.map(e => e.id), ['footstep']);
  const midEvents = collectPeopleSoundEvents('Walk', 0.60, 0.70, { loop: true, duration: 1.12 });
  assert.deepEqual(midEvents.map(e => e.id), ['footstep']);
});

test('People Queue at PSD triggers station-broadcast once per 12s cycle', () => {
  const hit = collectPeopleSoundEvents('Queue', 0.0, 1.0, { loop: true, duration: 12 });
  assert.deepEqual(hit.map(e => e.id), ['station-broadcast']);
});

test('Train door cycle transitions cleanly through open-warn -> open -> dwell -> close-warn -> close -> dwell', () => {
  const ctrl = createDoorCycleController();
  const seen = [];
  const collect = res => {
    for (const ev of res.events) seen.push(ev.id);
  };
  collect(ctrl.start(0));
  assert.equal(ctrl.state, 'opening-warn');

  const totalCycle =
    DOOR_CYCLE_DURATIONS.openingWarn +
    DOOR_CYCLE_DURATIONS.opening +
    DOOR_CYCLE_DURATIONS.dwellOpen +
    DOOR_CYCLE_DURATIONS.closingWarn +
    DOOR_CYCLE_DURATIONS.closing +
    DOOR_CYCLE_DURATIONS.dwellClosed +
    DOOR_CYCLE_DURATIONS.openingWarn +
    0.2;

  for (let t = 0; t < totalCycle; t += 0.1) {
    collect(ctrl.step(0.1));
  }
  assert.deepEqual(seen, [
    'door-closing-warning',
    'door-open-movement',
    'door-closing-warning',
    'door-close-movement',
    'door-closing-warning',
    'door-open-movement',
  ]);
  ctrl.stop();
  assert.equal(ctrl.active, false);
});

test('Train station stop runs all 8 synced phases (alarm starts before close and stays ON through close) and returns train cleanly to origin', () => {
  const run = createStationRunController();
  const seenPhases = [];
  const seenCues = [];
  let departHoldSteps = 0;

  const first = run.start({ approachM: 200, departM: 200 });
  assert.equal(first.active, true);
  assert.equal(first.phase, 'arriving');
  assert.equal(first.trainX, -200);
  assert.ok(first.speedKmh >= 81 && first.speedKmh <= 84, `expected ~82.5 km/h fast entry speed, got ${first.speedKmh}`);
  assert.ok(first.bedScale > 0 && first.bedScale < 1.0, 'arriving keeps base bed moderate underneath motor room tone');
  seenPhases.push(first.phase);
  seenCues.push(...first.events.map(e => e.id));

  let last = first;
  let minDryBed = Infinity;
  let prevDepartSpeed = -1;
  let departMaxSpeed = 0;
  for (let i = 0; i < 600 && last.active; i++) {
    last = run.step(0.1);
    if (seenPhases[seenPhases.length - 1] !== last.phase) seenPhases.push(last.phase);
    if (last.phase === 'berth-hold' || last.phase === 'closing-warn' || last.phase === 'closing' || last.phase === 'depart-hold') {
      minDryBed = Math.min(minDryBed, last.bedScale);
    }
    if (last.phase === 'depart-hold') {
      departHoldSteps++;
      assert.equal(last.doorPhase, 0);
      assert.equal(last.trainX, 0);
      assert.ok(!seenCues.includes('train-speed-up'), 'train-speed-up must wait until depart-hold completes');
    }
    if (last.phase === 'departing') {
      assert.ok(last.speedKmh >= prevDepartSpeed - 1e-6, 'departing speed must increase monotonically under constant acceleration');
      prevDepartSpeed = last.speedKmh;
      departMaxSpeed = Math.max(departMaxSpeed, last.speedKmh);
    }
    seenCues.push(...last.events.map(e => e.id));
  }

  assert.ok(departMaxSpeed >= 74 && departMaxSpeed <= 78, `expected ~76.8 km/h VVVF exit speed, got ${departMaxSpeed}`);
  assert.ok(minDryBed >= 1.4, `dry/gap phases must keep a steady boosted base bed without dipping (saw ${minDryBed})`);
  assert.ok(departHoldSteps >= 59, `Expected ~6s depart-hold wait, saw ${departHoldSteps} x 0.1s steps`);
  assert.equal(last.active, false);
  assert.equal(last.phase, 'done');
  assert.equal(last.trainX, 0);
  assert.equal(last.doorPhase, 0);
  assert.deepEqual(seenPhases, [...STATION_RUN_PHASES.map(p => p.id), 'done']);
  assert.deepEqual(seenCues, [
    'train-slow-down',
    'swing-door-open',
    'door-closing-warning',
    'door-open-movement',
    'station-broadcast',
    'door-closing-warning',
    'door-close-movement',
    'swing-door-close',
    'train-speed-up',
  ]);
  for (const id of seenCues) assert.ok(MANIFEST_IDS.has(id), `Missing manifest id: ${id}`);
});

test('Door warning lights rest off, pulse amber at 2.5 Hz while opening, and flash urgently at 3.33 Hz while closing', () => {
  const off = evaluateDoorWarningLights('off', 0.1);
  assert.equal(off.active, false);
  assert.equal(off.amber, 0);
  assert.equal(off.red, 0);
  assert.equal(off.psd, 0);

  const openOn = evaluateDoorWarningLights('opening', 0.05);
  const openOff = evaluateDoorWarningLights('opening', 0.30);
  assert.equal(openOn.active, true);
  assert.equal(openOn.urgent, false);
  assert.equal(openOn.amber, 1);
  assert.equal(openOn.red, 0);
  assert.equal(openOn.psd, 1);
  assert.equal(openOff.amber, 0);
  assert.equal(openOff.psd, 0);

  for (const mode of ['closing-warn', 'closing']) {
    const hi = evaluateDoorWarningLights(mode, 0.05);
    const lo = evaluateDoorWarningLights(mode, 0.22);
    assert.equal(hi.active, true);
    assert.equal(hi.urgent, true);
    assert.equal(hi.red, 1);
    assert.equal(hi.amber, 0);
    assert.equal(hi.psd, 1);
    assert.equal(lo.red, 0);
    assert.equal(lo.amber, 1);
    assert.equal(lo.psd, 0);
  }
});

test('sanitizeAudioPrefs clamps bounds and supplies safe defaults', () => {
  assert.deepEqual(sanitizeAudioPrefs(null), { muted: false, volume: 0.72, ambience: false });
  assert.deepEqual(sanitizeAudioPrefs({ muted: true, volume: 2.5, ambience: true }), {
    muted: true,
    volume: 1,
    ambience: true,
  });
  assert.deepEqual(sanitizeAudioPrefs({ muted: 'nope', volume: -1, ambience: 1 }), {
    muted: false,
    volume: 0,
    ambience: false,
  });
});
