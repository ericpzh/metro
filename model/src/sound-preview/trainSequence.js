import { createStationRunController, STATION_RUN_PHASES, trainApproachRemaining, trainDepartProgress } from '../trains/sound-events.js';
import { CuePlaybackVoice } from '../../../game/src/app/ambientPlayback.ts';

export const TRAIN_RUN_TRAVEL_M = 105;
export const TRAIN_RUN_DURATION_S = STATION_RUN_PHASES.reduce((sum, p) => sum + p.duration, 0);
export const TRAIN_GAP_DURATION_S = 64 - TRAIN_RUN_DURATION_S;
export const TRAIN_CYCLE_DURATION_S = TRAIN_RUN_DURATION_S + TRAIN_GAP_DURATION_S;

const CLOSING_WARN_DURATION_S = STATION_RUN_PHASES.find(p => p.id === 'closing-warn')?.duration ?? 1.8;

const PHASE_ALLOWED_CUES = Object.freeze({
  arriving: new Set(['train-slow-down']),
  'berth-hold': new Set(['swing-door-open', 'door-closing-warning']),
  opening: new Set(['door-open-movement', 'door-closing-warning']),
  boarding: new Set(['station-broadcast']),
  'closing-warn': new Set(['door-closing-warning']),
  closing: new Set(['door-closing-warning', 'door-close-movement']),
  'depart-hold': new Set(['door-close-movement', 'swing-door-close']),
  departing: new Set(['train-speed-up']),
});

export const TRAIN_CUE_FILES = Object.freeze({
  'train-slow-down': 'station/train-slow-down.mp3',
  'swing-door-open': 'station/swing-door-open.mp3',
  'door-open-movement': 'station/door-open-movement.mp3',
  'station-broadcast': 'station/station-broadcast.mp3',
  'door-closing-warning': 'station/door-closing-warning.mp3',
  'door-close-movement': 'station/door-close-movement.mp3',
  'swing-door-close': 'station/swing-door-close.mp3',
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

/**
 * Spatial audio driver that plays the full `trains.html` `进出站演示` sequence
 * through one shared spatial bus (`level -> pan -> engine.buses.train`) with live
 * per-cue tuning (gain, pitch, HP, LP, high-shelf soften) from `stationSounds`
 * and full speed-aware playback (`natural`, `cap2`, `rate`, `skip`, `mute`) via
 * the shared `CuePlaybackVoice` engine.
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
  const cueVoices = new Map(); // cueId -> { voice, source, hp, lp, soft, trim, gainScale, id }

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

  function stopCue(id, fadeS = 0) {
    const entry = cueVoices.get(id);
    if (!entry) return;
    cueVoices.delete(id);
    engine.voices?.delete(entry);
    entry.voice.stop(fadeS);
  }

  function stopAllCues(fadeS = 0) {
    for (const id of [...cueVoices.keys()]) stopCue(id, fadeS);
  }

  function pruneStaleCues(phaseId) {
    const allowed = PHASE_ALLOWED_CUES[phaseId];
    for (const id of [...cueVoices.keys()]) {
      if (!allowed || !allowed.has(id)) stopCue(id, 0.05);
    }
  }

  function applyVoiceTuning(entry, tuning, immediate = false) {
    const t = tuning || { gain: 1, pitchSt: 0, hpHz: 20, lpHz: 16000, softDb: 0 };
    entry.voice.setPitchFactor(pitchFactorOf(t), immediate);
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
    if (policy?.mode === 'mute') return;

    stopCue(cue.id);
    const tuning = getTuning?.(cue.id) || { gain: 1, pitchSt: 0, hpHz: 20, lpHz: 16000, softDb: 0 };
    const gainScale = Number.isFinite(cue.gainScale) ? cue.gainScale : 1;
    let hp = null;
    let lp = null;
    let soft = null;
    let trim = null;
    let destination = level;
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
      hp.connect(lp).connect(soft).connect(trim).connect(level);
      destination = hp;
    } else if (typeof engine.context.createGain === 'function') {
      trim = engine.context.createGain();
      trim.connect(level);
      destination = trim;
    }

    const rawOffset = Math.max(0, (Number(cue.offset) || 0) + Math.max(0, extraOffset));
    const remainingMax = cue.maxDuration > 0 ? Math.max(0.05, cue.maxDuration - Math.max(0, extraOffset)) : 0;
    const isDoorClose = cue.id === 'door-close-movement';
    const isSwingDoorClose = cue.id === 'swing-door-close';

    let entry = null;
    const voice = new CuePlaybackVoice(
      engine.context,
      buffer,
      destination,
      policy,
      {
        startOffset: isDoorClose || isSwingDoorClose ? 0 : rawOffset,
        maxDuration: remainingMax,
        loop: Boolean(cue.loop),
        loopStart: cue.loopStart,
        loopEnd: cue.loopEnd,
        pitchFactor: pitchFactorOf(tuning),
        fadeIn: cue.fadeIn ?? 0,
        fadeOut: cue.fadeOut ?? 0.16,
        anchorPeakS: isDoorClose ? 0.58 : isSwingDoorClose ? 0.18 : undefined,
        anchorLeadSimS: isDoorClose ? 0.58 : isSwingDoorClose ? 0.18 : undefined,
        minWallDuration: isDoorClose ? 0.18 : isSwingDoorClose ? 0.16 : cue.loop ? 0.12 : 0.10,
        onEnded: () => {
          if (entry && cueVoices.get(cue.id) === entry) cueVoices.delete(cue.id);
          if (entry) engine.voices?.delete(entry);
          try { hp?.disconnect(); } catch {}
          try { lp?.disconnect(); } catch {}
          try { soft?.disconnect(); } catch {}
          try { trim?.disconnect(); } catch {}
        },
      },
    );

    if (voice.nodes.size === 0) return;

    entry = {
      voice,
      get source() { return voice.source; },
      stop: () => stopCue(cue.id),
      hp,
      lp,
      soft,
      trim,
      gainScale,
      id: cue.id,
    };
    applyVoiceTuning(entry, tuning, true);
    cueVoices.set(cue.id, entry);
    engine.voices?.add(entry);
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
        if (res.phase === 'opening') {
          const berthPhase = STATION_RUN_PHASES.find(p => p.id === 'berth-hold');
          const openWarn = berthPhase?.delayedCues?.find(d => d.cue?.id === 'door-closing-warning');
          if (openWarn) {
            triggerCue(openWarn.cue, (berthPhase.duration - openWarn.at) + res.phaseProgress * activePhase.duration);
          }
        } else if (res.phase === 'closing') {
          const warnPhase = STATION_RUN_PHASES.find(p => p.id === 'closing-warn');
          if (warnPhase?.cue) triggerCue(warnPhase.cue, CLOSING_WARN_DURATION_S + res.phaseProgress * activePhase.duration);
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

    for (const entry of cueVoices.values()) entry.voice.tick();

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
      stopAllCues(0.05);
      inGap = true;
      gapElapsed = 0;
      return;
    }

    if (res.phase !== prevPhase) {
      pruneStaleCues(res.phase);
      const allowed = PHASE_ALLOWED_CUES[res.phase];
      const activePhaseDef = STATION_RUN_PHASES.find(p => p.id === res.phase);
      const triggered = new Set();

      // Replay every event crossed in this tick that remains relevant in the current phase
      // (e.g. door-closing-warning crossed into `closing`, or door-close-movement crossed into `depart-hold`)
      // so fast-forward (16× / 64×) never skips door-warning or door-closing cues.
      for (const ev of res.events) {
        if (!allowed?.has(ev.id)) continue;
        triggered.add(ev.id);
        if (activePhaseDef?.cue && ev.id === activePhaseDef.cue.id) {
          triggerCue(ev, res.phaseProgress * activePhaseDef.duration);
        } else if (ev.id === 'door-closing-warning' && res.phase === 'opening' && activePhaseDef) {
          const berthPhase = STATION_RUN_PHASES.find(p => p.id === 'berth-hold');
          const openWarn = berthPhase?.delayedCues?.find(d => d.cue?.id === 'door-closing-warning');
          const lead = openWarn ? berthPhase.duration - openWarn.at : 0.9;
          triggerCue(ev, lead + res.phaseProgress * activePhaseDef.duration);
        } else if (ev.id === 'door-closing-warning' && res.phase === 'closing' && activePhaseDef) {
          triggerCue(ev, CLOSING_WARN_DURATION_S + res.phaseProgress * activePhaseDef.duration);
        } else {
          triggerCue(ev, 0);
        }
      }

      if (activePhaseDef?.cue && !triggered.has(activePhaseDef.cue.id) && !cueVoices.has(activePhaseDef.cue.id)) {
        triggerCue(activePhaseDef.cue, res.phaseProgress * activePhaseDef.duration);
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
    for (const [id, entry] of [...cueVoices.entries()]) {
      entry.voice.setPolicy(policy);
      applyVoiceTuning(entry, getTuning?.(id));
      entry.voice.tick();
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
