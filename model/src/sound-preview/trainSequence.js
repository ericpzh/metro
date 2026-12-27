import { createStationRunController, STATION_RUN_PHASES, trainApproachRemaining, trainDepartProgress } from '../trains/sound-events.js';

export const TRAIN_RUN_TRAVEL_M = 105;
export const TRAIN_RUN_DURATION_S = STATION_RUN_PHASES.reduce((sum, p) => sum + p.duration, 0);
export const TRAIN_GAP_DURATION_S = 64 - TRAIN_RUN_DURATION_S;
export const TRAIN_CYCLE_DURATION_S = TRAIN_RUN_DURATION_S + TRAIN_GAP_DURATION_S;

export const TRAIN_CUE_FILES = Object.freeze({
  'train-slow-down': 'station/train-slow-down.mp3',
  'door-open-movement': 'station/door-open-movement.mp3',
  'station-broadcast': 'station/station-broadcast.mp3',
  'door-closing-warning': 'station/door-closing-warning.mp3',
  'door-close-movement': 'station/door-close-movement.mp3',
  'train-speed-up': 'station/train-speed-up.mp3',
});

export const TRAIN_SEQUENCE_CUE_IDS = Object.freeze(Object.keys(TRAIN_CUE_FILES));

/**
 * Pure deterministic snapshot of the train dot and phase for any simulated clock
 * time `seconds`, matching the exact `进出站演示` sequence in `trains.html`
 * followed by a silent between-trains gap (`64.0 s` total cycle).
 */
export function trainRunState(seconds, moving = true, travelM = TRAIN_RUN_TRAVEL_M) {
  if (!moving) {
    return {
      x: 0,
      gain: 1,
      phase: 'Held at platform',
      doorPhase: 0,
      phaseProgress: 0,
      cycleTime: 0,
    };
  }
  const cycleTime = ((seconds % TRAIN_CYCLE_DURATION_S) + TRAIN_CYCLE_DURATION_S) % TRAIN_CYCLE_DURATION_S;
  if (cycleTime >= TRAIN_RUN_DURATION_S) {
    return {
      x: travelM,
      gain: 0,
      phase: 'Between trains',
      doorPhase: 0,
      phaseProgress: (cycleTime - TRAIN_RUN_DURATION_S) / TRAIN_GAP_DURATION_S,
      cycleTime,
    };
  }
  let rem = cycleTime;
  for (const phase of STATION_RUN_PHASES) {
    if (rem < phase.duration) {
      const p = Math.max(0, Math.min(1, rem / phase.duration));
      let x = 0;
      let doorPhase = 0;
      let gain = 1;
      if (phase.id === 'arriving') {
        x = -travelM * trainApproachRemaining(p);
        gain = Math.min(1, rem / 1.0);
      } else if (phase.id === 'opening') {
        doorPhase = p;
      } else if (phase.id === 'boarding' || phase.id === 'closing-warn') {
        doorPhase = 1;
      } else if (phase.id === 'closing') {
        doorPhase = 1 - p;
      } else if (phase.id === 'departing') {
        x = travelM * trainDepartProgress(p);
        gain = Math.min(1, (phase.duration - rem) / 1.0);
      }
      return {
        x,
        gain,
        phase: phase.id,
        doorPhase,
        phaseProgress: p,
        cycleTime,
      };
    }
    rem -= phase.duration;
  }
  return {
    x: travelM,
    gain: 0,
    phase: 'Between trains',
    doorPhase: 0,
    phaseProgress: 0,
    cycleTime,
  };
}

function pitchFactorOf(tuning) {
  if (!tuning) return 1;
  return Math.max(0.25, Math.min(2.5, Math.pow(2, (Number(tuning.pitchSt) || 0) / 12)));
}

function baseRateOf(policy) {
  if (!policy || policy.mode === 'mute') return 1;
  if (policy.mode === 'skip') return 1;
  return Number.isFinite(policy.rate) && policy.rate > 0 ? policy.rate : 1;
}

/**
 * Spatial audio driver that plays the full `trains.html` `进出站演示` sequence
 * through one shared spatial bus (`level -> pan -> engine.buses.train`) with live
 * per-cue tuning (gain, pitch, HP, LP, high-shelf soften) from `stationSounds`.
 */
export function createTrainSequenceAudio(engine, { getTuning, getPolicy, travelM = TRAIN_RUN_TRAVEL_M } = {}) {
  const controller = createStationRunController();
  let active = false;
  let inGap = false;
  let gapElapsed = 0;
  let level = null;
  let pan = null;
  let policy = { mode: 'loop', rate: 1, speed: 1 };
  let sessionToken = 0;
  const cueVoices = new Map(); // cueId -> { source, hp, lp, soft, trim, rateScale, maxDuration }

  function ensureSpatialBus() {
    if (level && pan) return;
    if (!engine.context || !engine.buses?.train) return;
    level = engine.context.createGain();
    pan = engine.context.createStereoPanner();
    level.gain.value = 0;
    pan.pan.value = 0;
    level.connect(pan).connect(engine.buses.train);
  }

  function disconnectSpatialBus() {
    try { level?.disconnect(); } catch {}
    try { pan?.disconnect(); } catch {}
    level = null;
    pan = null;
  }

  function setNodeParam(param, val, immediate = false) {
    if (!param) return;
    const ct = engine.context?.currentTime ?? 0;
    if (!immediate && typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(val, ct, 0.015);
    } else {
      param.value = val;
    }
  }

  function stopCue(id) {
    const entry = cueVoices.get(id);
    if (!entry) return;
    cueVoices.delete(id);
    try { entry.source.stop(); } catch {}
  }

  function stopAllCues() {
    for (const id of [...cueVoices.keys()]) stopCue(id);
  }

  function applyVoiceTuning(entry, tuning, immediate = false) {
    const t = tuning || { gain: 1, pitchSt: 0, hpHz: 20, lpHz: 16000, softDb: 0 };
    const effectiveRate = Math.max(0.25, Math.min(64, baseRateOf(policy) * pitchFactorOf(t)));
    setNodeParam(entry.source.playbackRate, effectiveRate, immediate);
    setNodeParam(entry.trim?.gain, Math.max(0, Math.min(2.5, (Number.isFinite(t.gain) ? t.gain : 1) * entry.gainScale)), immediate);
    setNodeParam(entry.hp?.frequency, Math.max(20, Math.min(4000, Number(t.hpHz) || 20)), immediate);
    setNodeParam(entry.lp?.frequency, Math.max(400, Math.min(20000, Number(t.lpHz) || 16000)), immediate);
    setNodeParam(entry.soft?.gain, Math.max(-24, Math.min(6, Number(t.softDb) || 0)), immediate);
  }

  async function triggerCue(cue, extraOffset = 0) {
    if (!active || !cue || !engine.context || !level) return;
    if (policy?.mode === 'mute') return;
    const file = TRAIN_CUE_FILES[cue.id];
    if (!file) return;
    const token = sessionToken;
    const epoch = engine.epoch;
    let buffer;
    try {
      buffer = await engine.load(file);
    } catch {
      return;
    }
    if (!active || token !== sessionToken || epoch !== engine.epoch || !level || !engine.context) return;

    stopCue(cue.id);
    const source = engine.context.createBufferSource();
    source.buffer = buffer;
    source.loop = Boolean(cue.loop);
    if (source.loop && cue.loopEnd > cue.loopStart) {
      source.loopStart = cue.loopStart;
      source.loopEnd = cue.loopEnd;
    }

    const tuning = getTuning?.(cue.id) || { gain: 1, pitchSt: 0, hpHz: 20, lpHz: 16000, softDb: 0 };
    const gainScale = Number.isFinite(cue.gainScale) ? cue.gainScale : 1;
    let hp = null;
    let lp = null;
    let soft = null;
    let trim = null;
    if (typeof engine.context.createBiquadFilter === 'function' && typeof engine.context.createGain === 'function') {
      hp = engine.context.createBiquadFilter();
      hp.type = 'highpass';
      hp.Q.value = 0.707;
      lp = engine.context.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.707;
      soft = engine.context.createBiquadFilter();
      soft.type = 'highshelf';
      soft.frequency.value = 2800;
      trim = engine.context.createGain();
      source.connect(hp).connect(lp).connect(soft).connect(trim).connect(level);
    } else if (typeof engine.context.createGain === 'function') {
      trim = engine.context.createGain();
      source.connect(trim).connect(level);
    } else {
      source.connect(level);
    }

    const duration = Number.isFinite(buffer?.duration) ? buffer.duration : 0;
    const rawOffset = Math.max(0, (Number(cue.offset) || 0) + extraOffset);
    let startOffset = rawOffset;
    if (source.loop && cue.loopEnd > cue.loopStart && rawOffset >= cue.loopEnd) {
      const span = cue.loopEnd - cue.loopStart;
      startOffset = cue.loopStart + ((rawOffset - cue.loopStart) % span);
    } else if (!source.loop && duration > 0 && rawOffset >= duration - 0.04) {
      source.disconnect();
      hp?.disconnect();
      lp?.disconnect();
      soft?.disconnect();
      trim?.disconnect();
      return;
    }

    const entry = { source, hp, lp, soft, trim, gainScale, id: cue.id };
    applyVoiceTuning(entry, tuning, true);
    cueVoices.set(cue.id, entry);
    engine.voices?.add(entry);

    source.onended = () => {
      if (cueVoices.get(cue.id) === entry) cueVoices.delete(cue.id);
      engine.voices?.delete(entry);
      try { source.disconnect(); } catch {}
      try { hp?.disconnect(); } catch {}
      try { lp?.disconnect(); } catch {}
      try { soft?.disconnect(); } catch {}
      try { trim?.disconnect(); } catch {}
    };

    const now = engine.context.currentTime ?? 0;
    const effectiveRate = Math.max(0.25, Math.min(64, baseRateOf(policy) * pitchFactorOf(tuning)));
    if (startOffset > 0) source.start(0, startOffset);
    else source.start();

    if (cue.maxDuration > 0) {
      const remainingSim = Math.max(0.05, cue.maxDuration - extraOffset);
      const wallDur = remainingSim / effectiveRate;
      const stopAt = now + wallDur;
      try { source.stop(stopAt); } catch {}
    }
  }

  async function preload() {
    await Promise.all(TRAIN_SEQUENCE_CUE_IDS.map(id => engine.load(TRAIN_CUE_FILES[id])));
  }

  function start(initialTravel = 0) {
    ensureSpatialBus();
    stopAllCues();
    sessionToken++;
    active = true;
    policy = getPolicy?.() || { mode: 'loop', rate: 1, speed: 1 };
    const cyclePos = ((initialTravel % TRAIN_CYCLE_DURATION_S) + TRAIN_CYCLE_DURATION_S) % TRAIN_CYCLE_DURATION_S;
    if (cyclePos >= TRAIN_RUN_DURATION_S) {
      inGap = true;
      gapElapsed = cyclePos - TRAIN_RUN_DURATION_S;
      return;
    }
    inGap = false;
    gapElapsed = 0;
    const first = controller.start(travelM);
    if (cyclePos > 0) {
      const res = controller.step(cyclePos);
      if (res.active) {
        const activePhase = STATION_RUN_PHASES.find(p => p.id === res.phase);
        if (activePhase?.cue) {
          triggerCue(activePhase.cue, res.phaseProgress * activePhase.duration);
        }
      }
    } else {
      for (const cue of first.events) triggerCue(cue);
    }
  }

  function step(dt, speed = 1, moving = true) {
    if (!active || !moving || !(dt > 0)) return;
    const simDt = dt * Math.max(0, Number(speed) || 1);
    if (!(simDt > 0)) return;

    if (inGap) {
      gapElapsed += simDt;
      if (gapElapsed >= TRAIN_GAP_DURATION_S) {
        const overflow = gapElapsed - TRAIN_GAP_DURATION_S;
        inGap = false;
        gapElapsed = 0;
        const first = controller.start(travelM);
        if (overflow > 0.05) {
          const res = controller.step(overflow);
          if (res.active) {
            const activePhase = STATION_RUN_PHASES.find(p => p.id === res.phase);
            if (activePhase?.cue) triggerCue(activePhase.cue, res.phaseProgress * activePhase.duration);
          }
        } else {
          for (const cue of first.events) triggerCue(cue);
        }
      }
      return;
    }

    const prevPhase = controller.phase;
    const res = controller.step(simDt);
    if (!res.active) {
      stopAllCues();
      inGap = true;
      gapElapsed = 0;
      return;
    }

    if (res.phase !== prevPhase) {
      // Stop cues from previous phase that should not overlap into a different fast-forwarded phase
      if (res.events.length > 0) {
        const lastEvent = res.events[res.events.length - 1];
        // At 64x multiple phases can pass in one tick; only trigger the active cue if it belongs to this phase
        const activePhaseDef = STATION_RUN_PHASES.find(p => p.id === res.phase);
        if (activePhaseDef?.cue && lastEvent.id === activePhaseDef.cue.id) {
          triggerCue(lastEvent, res.phaseProgress * activePhaseDef.duration);
        } else if (activePhaseDef?.delayedCue && lastEvent.id === activePhaseDef.delayedCue.cue.id) {
          triggerCue(lastEvent, 0);
        } else if (activePhaseDef?.cue) {
          triggerCue(activePhaseDef.cue, res.phaseProgress * activePhaseDef.duration);
        }
      } else {
        const activePhaseDef = STATION_RUN_PHASES.find(p => p.id === res.phase);
        if (activePhaseDef?.cue) {
          triggerCue(activePhaseDef.cue, res.phaseProgress * activePhaseDef.duration);
        }
      }
    } else if (res.events.length > 0) {
      for (const cue of res.events) triggerCue(cue, 0);
    }
  }

  function replay() {
    if (!active) return;
    start(0);
  }

  function setPolicy(nextPolicy) {
    policy = nextPolicy || { mode: 'loop', rate: 1, speed: 1 };
    if (policy.mode === 'mute') {
      stopAllCues();
      return;
    }
    for (const [id, entry] of cueVoices.entries()) {
      applyVoiceTuning(entry, getTuning?.(id));
    }
  }

  function applyTuning(cueId, tuning) {
    const entry = cueVoices.get(cueId);
    if (!entry) return;
    applyVoiceTuning(entry, tuning);
  }

  function stop() {
    active = false;
    inGap = false;
    gapElapsed = 0;
    sessionToken++;
    controller.stop();
    stopAllCues();
    disconnectSpatialBus();
  }

  return {
    get active() { return active; },
    get level() { return level; },
    get pan() { return pan; },
    get phase() { return !active ? 'idle' : inGap ? 'Between trains' : controller.phase; },
    get cueVoices() { return cueVoices; },
    preload,
    start,
    step,
    replay,
    setPolicy,
    applyTuning,
    stop,
  };
}
