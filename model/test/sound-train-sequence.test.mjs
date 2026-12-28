import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTrainSequenceAudio,
  TRAIN_CYCLE_DURATION_S,
  TRAIN_RUN_DURATION_S,
  TRAIN_RUN_TRAVEL_M,
  TRAIN_SEQUENCE_CUE_IDS,
  trainRunState,
} from '../src/sound-preview/trainSequence.js';
import { STATION_RUN_PHASES, trainDepartProgress } from '../src/trains/sound-events.js';

test('trainRunState matches the full trains.html station-stop sequence and loops with a silent gap', () => {
  assert.equal(TRAIN_CYCLE_DURATION_S, 64);
  assert.ok(Math.abs(TRAIN_RUN_DURATION_S - 48.8) < 1e-6);

  const held = trainRunState(32, false);
  assert.equal(held.phase, 'Held at platform');
  assert.equal(held.x, 0);
  assert.equal(held.gain, 1);

  const start = trainRunState(0, true);
  assert.equal(start.phase, 'arriving');
  assert.equal(start.x, -TRAIN_RUN_TRAVEL_M);
  assert.equal(start.gain, 0);

  // Sample exact start of every phase in STATION_RUN_PHASES
  let t = 0;
  for (const phase of STATION_RUN_PHASES) {
    const snap = trainRunState(t + 0.01, true);
    assert.equal(snap.phase, phase.id, `Expected phase ${phase.id} at t=${t}`);
    if (phase.id !== 'arriving' && phase.id !== 'departing') {
      assert.equal(snap.x, 0, `Train should stay stopped at platform during ${phase.id}`);
    }
    t += phase.duration;
  }

  // Doors open through boarding & closing-warn (27..28.8s), close while alarm stays ON (28.8..31.8s), closed at holds
  assert.equal(trainRunState(15.5, true).doorPhase, 0);
  assert.ok(trainRunState(19.5, true).doorPhase > 0.4 && trainRunState(19.5, true).doorPhase < 0.6);
  assert.equal(trainRunState(22.0, true).doorPhase, 1);
  assert.equal(trainRunState(27.8, true).doorPhase, 1);
  assert.ok(trainRunState(30.3, true).doorPhase > 0.4 && trainRunState(30.3, true).doorPhase < 0.6);
  assert.equal(trainRunState(32.8, true).doorPhase, 0);

  // Departure accelerates via VVVF launch curve out to +travelM (departing is 33.8..48.8s -> midpoint 41.3s)
  const midDep = trainRunState(41.3, true); // 7.5s into 15s departing -> p = 0.5
  assert.equal(midDep.phase, 'departing');
  assert.ok(Math.abs(midDep.x - TRAIN_RUN_TRAVEL_M * trainDepartProgress(0.5)) < 1e-6);

  const gap = trainRunState(TRAIN_RUN_DURATION_S + 0.5, true);
  assert.equal(gap.phase, 'Between trains');
  assert.equal(gap.gain, 0);
  assert.equal(gap.x, TRAIN_RUN_TRAVEL_M);
});

test('createTrainSequenceAudio fires all 6 cues with live tuning and scales rate with speed tactic', async () => {
  const param = (v = 0) => ({
    value: v,
    setTargetAtTime(next) { this.value = next; },
    setValueAtTime(next) { this.value = next; },
    linearRampToValueAtTime(next) { this.value = next; },
  });
  const mkNode = () => ({
    gain: param(1),
    pan: param(0),
    playbackRate: param(1),
    frequency: param(0),
    Q: param(0.707),
    type: '',
    disconnected: false,
    connect() { return this; },
    disconnect() { this.disconnected = true; },
    start(...args) { this.args = args; },
    stop(when) { this.stoppedAt = when; if (when === undefined) { this.stopped = true; this.onended?.(); } },
  });

  const tunings = Object.fromEntries(
    TRAIN_SEQUENCE_CUE_IDS.map(id => [id, { gain: 0.7, pitchSt: 0, hpHz: 80, lpHz: 9000, softDb: -3 }]),
  );
  let currentPolicy = { mode: 'loop', rate: 1, speed: 1 };
  const engine = {
    epoch: 1,
    voices: new Set(),
    buses: { train: mkNode() },
    context: {
      currentTime: 0,
      createBufferSource: mkNode,
      createGain: mkNode,
      createStereoPanner: mkNode,
      createBiquadFilter: mkNode,
    },
    load: async () => ({ duration: 20 }),
  };

  const seq = createTrainSequenceAudio(engine, {
    getTuning: id => tunings[id],
    getPolicy: () => currentPolicy,
  });

  const fired = new Set();
  seq.start(0);
  await Promise.resolve();
  for (const k of seq.cueVoices.keys()) fired.add(k);

  // Step smoothly through the full 48.8 s run at 0.5 s intervals
  for (let step = 0; step < 100; step++) {
    seq.step(0.5, 1, true);
    await Promise.resolve();
    for (const k of seq.cueVoices.keys()) fired.add(k);
  }
  assert.deepEqual([...fired].sort(), [...TRAIN_SEQUENCE_CUE_IDS].sort());

  // Live tuning + speed tactic update during replay
  seq.replay();
  await Promise.resolve();
  const brakingVoice = seq.cueVoices.get('train-slow-down');
  assert.ok(brakingVoice);
  assert.equal(brakingVoice.hp.frequency.value, 80);
  assert.equal(brakingVoice.lp.frequency.value, 9000);

  seq.applyTuning('train-slow-down', { gain: 1.2, pitchSt: -12, hpHz: 150, lpHz: 5000, softDb: -6 });
  assert.equal(brakingVoice.hp.frequency.value, 150);
  assert.equal(brakingVoice.lp.frequency.value, 5000);
  assert.ok(Math.abs(brakingVoice.source.playbackRate.value - 0.5) < 1e-6);

  currentPolicy = { mode: 'loop', rate: 4, speed: 4 };
  tunings['train-slow-down'] = { gain: 1.2, pitchSt: -12, hpHz: 150, lpHz: 5000, softDb: -6 };
  seq.setPolicy(currentPolicy);
  assert.ok(Math.abs(brakingVoice.source.playbackRate.value - 2.0) < 1e-6);

  currentPolicy = { mode: 'mute', rate: 1, speed: 4 };
  seq.setPolicy(currentPolicy);
  assert.equal(seq.cueVoices.size, 0);

  seq.stop();
  assert.equal(seq.active, false);
  assert.equal(seq.level, null);
});

test('createTrainSequenceAudio handles 4×, 16×, and 64× sample-skipping without lagging or skipping door closing cues', async () => {
  const param = (v = 0) => ({
    value: v,
    setTargetAtTime(next) { this.value = next; },
    setValueAtTime(next) { this.value = next; },
    linearRampToValueAtTime(next) { this.value = next; },
  });
  const mkNode = () => ({
    gain: param(1),
    pan: param(0),
    playbackRate: param(1),
    frequency: param(0),
    Q: param(0.707),
    type: '',
    disconnected: false,
    connect() { return this; },
    disconnect() { this.disconnected = true; },
    start(...args) { this.args = args; },
    stop(when) { this.stoppedAt = when; if (when === undefined) { this.stopped = true; this.onended?.(); } },
  });

  const tunings = Object.fromEntries(
    TRAIN_SEQUENCE_CUE_IDS.map(id => [id, { gain: 0.7, pitchSt: 0, hpHz: 80, lpHz: 9000, softDb: -3 }]),
  );

  for (const speed of [4, 16, 64]) {
    const currentPolicy = { mode: 'skip', rate: 1, speed };
    const engine = {
      epoch: 1,
      voices: new Set(),
      buses: { train: mkNode() },
      context: {
        currentTime: 0,
        createBufferSource: mkNode,
        createGain: mkNode,
        createStereoPanner: mkNode,
        createBiquadFilter: mkNode,
      },
      load: async () => ({ duration: 20 }),
    };

    const seq = createTrainSequenceAudio(engine, {
      getTuning: id => tunings[id],
      getPolicy: () => currentPolicy,
    });

    const fired = new Set();
    let arrivalGrainNodes = 0;
    let arrivalGrainRate = 0;
    seq.start(0);
    await Promise.resolve();
    const arriving = seq.cueVoices.get('train-slow-down');
    assert.ok(arriving, `expected arriving cue at ${speed}×`);
    arrivalGrainNodes = arriving.voice.nodes.size;
    arrivalGrainRate = arriving.source.playbackRate.value;
    assert.ok(arrivalGrainNodes >= 2, `expected granular skip slices for arriving at ${speed}×, got ${arrivalGrainNodes}`);
    assert.equal(arrivalGrainRate, 1, `skip mode keeps natural pitch at ${speed}×`);
    for (const k of seq.cueVoices.keys()) fired.add(k);

    // Step with realistic 60 fps wall dt (1/60 s) across the full 48.8 s run
    const wallDt = 1 / 60;
    const totalWallSteps = Math.ceil((TRAIN_RUN_DURATION_S / speed) / wallDt) + 4;
    for (let i = 0; i < totalWallSteps; i++) {
      engine.context.currentTime += wallDt;
      seq.step(wallDt, speed, true);
      await Promise.resolve();
      // Arriving braking audio must NEVER lag into boarding / closing / departing!
      if (seq.phase === 'opening' || seq.phase === 'boarding' || seq.phase === 'closing' || seq.phase === 'departing') {
        assert.equal(seq.cueVoices.has('train-slow-down'), false, `train-slow-down leaked into ${seq.phase} at ${speed}×`);
      }
      if (seq.phase === 'departing') {
        assert.equal(seq.cueVoices.has('door-closing-warning'), false, `door-closing-warning leaked into departing at ${speed}×`);
      }
      for (const k of seq.cueVoices.keys()) fired.add(k);
    }

    assert.deepEqual(
      [...fired].sort(),
      [...TRAIN_SEQUENCE_CUE_IDS].sort(),
      `expected all 6 cues (including door-closing-warning & door-close-movement) to fire at ${speed}×`,
    );
    seq.stop();
  }
});
