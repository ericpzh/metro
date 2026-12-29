/**
 * Pure deterministic animation + sound event controllers for the Trains (列车) tab,
 * tuned directly to the measured envelopes of the approved Guangzhou Metro stems:
 *   - `door-open-movement.mp3` (3.60 s, open-stop bump at 2.70 s) -> 3.0 s door open
 *   - `door-closing-warning.mp3` (looped 0.60..2.60 s pulse cadence) -> starts 1.8 s
 *     BEFORE doors begin closing (`closing-warn`) and stays ON continuously across the
 *     entire 3.0 s door closing stroke (`4.8 s` total), stopping right at closure!
 *   - `door-close-movement.mp3` (1.45 s, heavy slam at 0.58 s) -> overlaid at t = 2.42 s
 *     of closing (0.58 s before 0.00) so the slam lands right on closure as the alarm ends
 *   - `train-slow-down.mp3` (16.0 s, braking halt at 15.5 s) -> 15.0 s braking arrival (offset 0.5 s)
 *   - `train-speed-up.mp3` (16.0 s, VVVF acceleration 0..15.5 s) -> 15.0 s departing run (offset 0.0 s)
 */

export const DOOR_CYCLE_DURATIONS = Object.freeze({
  openingWarn: 0.9,
  opening: 3.0,
  dwellOpen: 1.4,
  closingWarn: 1.8,
  closing: 3.0,
  dwellClosed: 1.5,
});

/** Trigger `door-close-movement.mp3` 0.58 s before `doorPhase === 0` so the heavy slam hits at closure. */
const DOOR_CLOSE_CUE_AT_S = DOOR_CYCLE_DURATIONS.closing - 0.58;
/** Total opening alarm span: pre-open warning (0.9 s) + entire door-opening stroke (3.0 s) = 3.9 s. */
const DOOR_OPEN_ALARM_SPAN_S = DOOR_CYCLE_DURATIONS.openingWarn + DOOR_CYCLE_DURATIONS.opening;
const DOOR_OPEN_ALARM_CUE = Object.freeze({
  id: 'door-closing-warning',
  offset: 0.45,
  loop: true,
  loopStart: 0.60,
  loopEnd: 2.60,
  maxDuration: DOOR_OPEN_ALARM_SPAN_S,
  fadeIn: 0.04,
  fadeOut: 0.14,
  gainScale: 1.0,
});
/** Total closing alarm span: pre-close warning (1.8 s) + entire door-closing stroke (3.0 s) = 4.8 s. */
const DOOR_ALARM_SPAN_S = DOOR_CYCLE_DURATIONS.closingWarn + DOOR_CYCLE_DURATIONS.closing;
const DOOR_ALARM_CUE = Object.freeze({
  id: 'door-closing-warning',
  offset: 0.45,
  loop: true,
  loopStart: 0.60,
  loopEnd: 2.60,
  maxDuration: DOOR_ALARM_SPAN_S,
  fadeIn: 0.04,
  fadeOut: 0.14,
  gainScale: 1.0,
});

export const STATION_RUN_PHASES = Object.freeze([
  {
    id: 'arriving',
    duration: 15.0,
    bedScale: 0.85,
    cue: { id: 'train-slow-down', offset: 0.5, maxDuration: 15.3, fadeIn: 0.22, fadeOut: 0.35, gainScale: 1.0 },
  },
  {
    id: 'berth-hold',
    duration: 5.0,
    bedScale: 1.45,
    cue: null,
    delayedCues: [
      { at: 2.20, cue: { id: 'swing-door-open', offset: 0, maxDuration: 0, fadeIn: 0.01, fadeOut: 0.12, gainScale: 1.0 } },
      { at: 4.10, cue: DOOR_OPEN_ALARM_CUE },
    ],
  },
  {
    id: 'opening',
    duration: 3.0,
    bedScale: 1.10,
    cue: { id: 'door-open-movement', offset: 0, maxDuration: 0, fadeIn: 0.04, fadeOut: 0.25, gainScale: 1.0 },
  },
  {
    id: 'boarding',
    duration: 6.0,
    bedScale: 0.85,
    cue: { id: 'station-broadcast', offset: 0, maxDuration: 5.72, fadeIn: 0.12, fadeOut: 0.18, gainScale: 0.95 },
  },
  {
    id: 'closing-warn',
    duration: DOOR_CYCLE_DURATIONS.closingWarn,
    bedScale: 1.45,
    cue: DOOR_ALARM_CUE,
  },
  {
    id: 'closing',
    duration: DOOR_CYCLE_DURATIONS.closing,
    bedScale: 1.45,
    cue: null,
    delayedCue: { at: DOOR_CLOSE_CUE_AT_S, cue: { id: 'door-close-movement', offset: 0, maxDuration: 0, fadeIn: 0.02, fadeOut: 0.15, gainScale: 1.0 } },
  },
  {
    id: 'depart-hold',
    duration: 6.0,
    bedScale: 1.45,
    cue: null,
    delayedCue: { at: 2.34, cue: { id: 'swing-door-close', offset: 0, maxDuration: 0, fadeIn: 0.01, fadeOut: 0.12, gainScale: 1.0 } },
  },
  {
    id: 'departing',
    duration: 15.0,
    bedScale: 1.00,
    cue: { id: 'train-speed-up', offset: 0, maxDuration: 15.3, fadeIn: 0.15, fadeOut: 0.45, gainScale: 1.0 },
  },
]);

/**
 * Deterministic door warning light flash state for train doorway beacons & PSD lamps:
 *   - `'off'`: all lamps dark/idle
 *   - `'opening'`: 2.5 Hz crisp amber flash (`0.40 s` period, 52% duty)
 *   - `'closing-warn' | 'closing'`: 3.33 Hz urgent red flash (`0.30 s` period, 55% duty)
 *     with counter-phase amber lens pulse on twin interior beacons and urgent amber on PSD.
 */
export function evaluateDoorWarningLights(mode, timeS = 0) {
  const t = Number.isFinite(timeS) && timeS > 0 ? timeS : 0;
  if (mode === 'opening' || mode === 'opening-warn') {
    const on = (t % 0.40) < 0.208;
    return { active: true, urgent: false, on, amber: on ? 1 : 0, red: 0, psd: on ? 1 : 0 };
  }
  if (mode === 'closing-warn' || mode === 'closing') {
    const on = (t % 0.30) < 0.165;
    return { active: true, urgent: true, on, amber: on ? 0 : 1, red: on ? 1 : 0, psd: on ? 1 : 0 };
  }
  return { active: false, urgent: false, on: false, amber: 0, red: 0, psd: 0 };
}

export function createDoorCycleController() {
  let state = 'idle'; // 'idle' | 'opening' | 'dwell-open' | 'closing-warn' | 'closing' | 'dwell-closed'
  let elapsed = 0;
  let doorPhase = 0;
  let closeCueEmitted = false;

  function start(currentPhase = 0) {
    doorPhase = Math.max(0, Math.min(1, currentPhase));
    closeCueEmitted = false;
    const events = [];
    if (doorPhase >= 0.95) {
      state = 'closing-warn';
      elapsed = 0;
      events.push({ ...DOOR_ALARM_CUE });
    } else if (doorPhase <= 0.05) {
      state = 'opening-warn';
      elapsed = 0;
      doorPhase = 0;
      events.push({ ...DOOR_OPEN_ALARM_CUE });
    } else {
      state = 'opening';
      elapsed = doorPhase * DOOR_CYCLE_DURATIONS.opening;
      events.push({
        ...DOOR_OPEN_ALARM_CUE,
        maxDuration: Math.max(0.1, (1 - doorPhase) * DOOR_CYCLE_DURATIONS.opening),
      });
      events.push({
        id: 'door-open-movement',
        offset: doorPhase * 2.4,
        gainScale: 1.0,
      });
    }
    return { state, doorPhase, events };
  }

  function stop() {
    state = 'idle';
    elapsed = 0;
    closeCueEmitted = false;
  }

  function step(dt) {
    if (state === 'idle' || !(dt > 0)) return { state, doorPhase, events: [] };
    elapsed += dt;
    const events = [];

    if (state === 'opening-warn') {
      doorPhase = 0;
      if (elapsed >= DOOR_CYCLE_DURATIONS.openingWarn) {
        state = 'opening';
        elapsed = 0;
        events.push({ id: 'door-open-movement', gainScale: 1.0 });
      }
    } else if (state === 'opening') {
      const p = Math.min(1, elapsed / DOOR_CYCLE_DURATIONS.opening);
      doorPhase = p;
      if (p >= 1) {
        state = 'dwell-open';
        elapsed = 0;
      }
    } else if (state === 'dwell-open') {
      doorPhase = 1;
      if (elapsed >= DOOR_CYCLE_DURATIONS.dwellOpen) {
        state = 'closing-warn';
        elapsed = 0;
        events.push({ ...DOOR_ALARM_CUE });
      }
    } else if (state === 'closing-warn') {
      doorPhase = 1;
      if (elapsed >= DOOR_CYCLE_DURATIONS.closingWarn) {
        state = 'closing';
        elapsed = 0;
        closeCueEmitted = false;
      }
    } else if (state === 'closing') {
      if (!closeCueEmitted && elapsed >= DOOR_CLOSE_CUE_AT_S) {
        closeCueEmitted = true;
        events.push({ id: 'door-close-movement', gainScale: 1.0 });
      }
      const p = Math.min(1, elapsed / DOOR_CYCLE_DURATIONS.closing);
      doorPhase = 1 - p;
      if (p >= 1) {
        doorPhase = 0;
        state = 'dwell-closed';
        elapsed = 0;
      }
    } else if (state === 'dwell-closed') {
      doorPhase = 0;
      if (elapsed >= DOOR_CYCLE_DURATIONS.dwellClosed) {
        state = 'opening-warn';
        elapsed = 0;
        events.push({ ...DOOR_OPEN_ALARM_CUE });
      }
    }

    return { state, doorPhase, events };
  }

  return {
    get state() { return state; },
    get active() { return state !== 'idle'; },
    get doorPhase() { return doorPhase; },
    start,
    stop,
    step,
  };
}

/**
 * Three-stage metro arrival braking profile:
 *   1. Fast approach entry (`q in [0, 0.35]`): light initial braking (`1.0 -> 0.82` of entry speed)
 *      so the train arrives fast into the platform head.
 *   2. Strong mid-phase service braking (`q in [0.35, 0.92]`): heavier deceleration (`0.82 -> 0.09`)
 *      as the consist sweeps through the platform so slowing down reads clearly right past the camera.
 *   3. Firm holding-brake stop (`q in [0.92, 1.0]`): crisp clamp from low creep (`0.09 -> 0`) onto berth.
 */
export const APPROACH_MID_Q = 0.35;
export const APPROACH_MID_RATIO = 0.82;
export const APPROACH_CLAMP_Q = 0.92;
export const APPROACH_CREEP_RATIO = 0.09;
const APPROACH_AREA_1 = ((1 + APPROACH_MID_RATIO) / 2) * APPROACH_MID_Q;
const APPROACH_AREA_2 = ((APPROACH_MID_RATIO + APPROACH_CREEP_RATIO) / 2) * (APPROACH_CLAMP_Q - APPROACH_MID_Q);
const APPROACH_AREA_3 = (APPROACH_CREEP_RATIO / 2) * (1 - APPROACH_CLAMP_Q);
const APPROACH_TOTAL_AREA = APPROACH_AREA_1 + APPROACH_AREA_2 + APPROACH_AREA_3;

/** Normalized remaining distance `[1 -> 0]` for the 3-stage metro braking curve. */
export function trainApproachRemaining(q) {
  const u = Math.max(0, Math.min(1, q));
  let s;
  if (u <= APPROACH_MID_Q) {
    s = u - ((1 - APPROACH_MID_RATIO) / (2 * APPROACH_MID_Q)) * u * u;
  } else if (u <= APPROACH_CLAMP_Q) {
    const du = u - APPROACH_MID_Q;
    const span = APPROACH_CLAMP_Q - APPROACH_MID_Q;
    s = APPROACH_AREA_1 + APPROACH_MID_RATIO * du - ((APPROACH_MID_RATIO - APPROACH_CREEP_RATIO) / (2 * span)) * du * du;
  } else {
    const tail = 1 - APPROACH_CLAMP_Q;
    const rem = 1 - u;
    s = APPROACH_AREA_1 + APPROACH_AREA_2 + (APPROACH_CREEP_RATIO / (2 * tail)) * (tail * tail - rem * rem);
  }
  return Math.max(0, Math.min(1, 1 - s / APPROACH_TOTAL_AREA));
}

/** Instantaneous normalized speed `dx/dq` divided by total travel `D` for `trainApproachRemaining`. */
export function trainApproachSpeedNorm(q) {
  const u = Math.max(0, Math.min(1, q));
  if (u <= APPROACH_MID_Q) {
    return (1 - (1 - APPROACH_MID_RATIO) * (u / APPROACH_MID_Q)) / APPROACH_TOTAL_AREA;
  }
  if (u <= APPROACH_CLAMP_Q) {
    const span = APPROACH_CLAMP_Q - APPROACH_MID_Q;
    return (APPROACH_MID_RATIO - (APPROACH_MID_RATIO - APPROACH_CREEP_RATIO) * ((u - APPROACH_MID_Q) / span)) / APPROACH_TOTAL_AREA;
  }
  const tail = 1 - APPROACH_CLAMP_Q;
  return (APPROACH_CREEP_RATIO * ((1 - u) / tail)) / APPROACH_TOTAL_AREA;
}

/**
 * Two-stage VVVF metro departure profile:
 *   1. Constant-torque launch (`p in [0, 0.45]`): punchy initial pull (`0 -> 0.70` of exit speed)
 *      so a 3-car consist gets moving briskly while still framed by the platform.
 *   2. Constant-power climb (`p in [0.45, 1.0]`): smoother upper acceleration (`0.70 -> 1.0`).
 */
export const DEPART_KNEE_P = 0.45;
export const DEPART_KNEE_RATIO = 0.70;
const DEPART_AREA_1 = (DEPART_KNEE_RATIO / 2) * DEPART_KNEE_P;
const DEPART_AREA_2 = ((DEPART_KNEE_RATIO + 1) / 2) * (1 - DEPART_KNEE_P);
const DEPART_TOTAL_AREA = DEPART_AREA_1 + DEPART_AREA_2;

/** Normalized departure progress `[0 -> 1]` for the VVVF torque-to-power curve. */
export function trainDepartProgress(p) {
  const u = Math.max(0, Math.min(1, p));
  let s;
  if (u <= DEPART_KNEE_P) {
    s = (DEPART_KNEE_RATIO / (2 * DEPART_KNEE_P)) * u * u;
  } else {
    const du = u - DEPART_KNEE_P;
    const span = 1 - DEPART_KNEE_P;
    s = DEPART_AREA_1 + DEPART_KNEE_RATIO * du + ((1 - DEPART_KNEE_RATIO) / (2 * span)) * du * du;
  }
  return Math.max(0, Math.min(1, s / DEPART_TOTAL_AREA));
}

/** Instantaneous normalized speed `dx/dp` divided by total travel `D` for `trainDepartProgress`. */
export function trainDepartSpeedNorm(p) {
  const u = Math.max(0, Math.min(1, p));
  if (u <= DEPART_KNEE_P) {
    return (DEPART_KNEE_RATIO * (u / DEPART_KNEE_P)) / DEPART_TOTAL_AREA;
  }
  const span = 1 - DEPART_KNEE_P;
  return (DEPART_KNEE_RATIO + (1 - DEPART_KNEE_RATIO) * ((u - DEPART_KNEE_P) / span)) / DEPART_TOTAL_AREA;
}

export function createStationRunController() {
  let active = false;
  let phaseIndex = 0;
  let elapsed = 0;
  let approachM = 200;
  let departM = 200;
  let doorPhase = 0;
  let trainX = 0;
  let speedKmh = 0;
  const emittedDelayed = new Set();

  function start(travel = 200) {
    if (travel && typeof travel === 'object') {
      approachM = Math.max(20, Math.min(240, Number(travel.approachM) || 200));
      departM = Math.max(20, Math.min(240, Number(travel.departM) || 200));
    } else {
      const m = Math.max(20, Math.min(240, Number(travel) || 200));
      approachM = m;
      departM = m;
    }
    active = true;
    phaseIndex = 0;
    elapsed = 0;
    doorPhase = 0;
    trainX = -approachM;
    emittedDelayed.clear();
    const first = STATION_RUN_PHASES[0];
    speedKmh = (approachM / first.duration) * trainApproachSpeedNorm(0) * 3.6;
    return {
      active,
      phase: first.id,
      phaseProgress: 0,
      doorPhase,
      trainX,
      speedKmh,
      bedScale: first.bedScale,
      events: first.cue ? [{ ...first.cue }] : [],
    };
  }

  function stop() {
    active = false;
    phaseIndex = 0;
    elapsed = 0;
    trainX = 0;
    speedKmh = 0;
    emittedDelayed.clear();
  }

  function step(dt) {
    if (!active || !(dt > 0)) {
      return { active, phase: 'idle', phaseProgress: 0, doorPhase, trainX, speedKmh: 0, bedScale: 0, events: [] };
    }

    elapsed += dt;
    const events = [];

    while (active) {
      const curPhase = STATION_RUN_PHASES[phaseIndex];
      const delayedList = curPhase.delayedCues ?? (curPhase.delayedCue ? [curPhase.delayedCue] : []);
      for (let i = 0; i < delayedList.length; i++) {
        if (!emittedDelayed.has(i) && elapsed >= delayedList[i].at) {
          emittedDelayed.add(i);
          events.push({ ...delayedList[i].cue });
        }
      }
      if (elapsed < curPhase.duration) break;
      elapsed -= curPhase.duration;
      phaseIndex++;
      emittedDelayed.clear();
      if (phaseIndex >= STATION_RUN_PHASES.length) {
        active = false;
        phaseIndex = 0;
        elapsed = 0;
        doorPhase = 0;
        trainX = 0;
        speedKmh = 0;
        return { active: false, phase: 'done', phaseProgress: 1, doorPhase: 0, trainX: 0, speedKmh: 0, bedScale: 0, events };
      }
      const nextPhase = STATION_RUN_PHASES[phaseIndex];
      if (nextPhase.cue) events.push({ ...nextPhase.cue });
    }

    const cur = STATION_RUN_PHASES[phaseIndex];
    const p = Math.max(0, Math.min(1, elapsed / cur.duration));
    const bedScale = emittedDelayed.size > 0 && cur.postCueBedScale !== undefined ? cur.postCueBedScale : cur.bedScale;

    if (cur.id === 'arriving') {
      // Constant service deceleration (~35 km/h -> ~5 km/h over 94%), then firm holding brake stop to 0 km/h
      trainX = -approachM * trainApproachRemaining(p);
      speedKmh = (approachM / cur.duration) * trainApproachSpeedNorm(p) * 3.6;
      doorPhase = 0;
    } else if (cur.id === 'berth-hold' || cur.id === 'depart-hold') {
      // Stopped at platform with doors sealed closed (matching TRAIN_BERTH_HOLD & TRAIN_DEPART_HOLD)
      trainX = 0;
      speedKmh = 0;
      doorPhase = 0;
    } else if (cur.id === 'opening') {
      trainX = 0;
      speedKmh = 0;
      doorPhase = p;
    } else if (cur.id === 'boarding' || cur.id === 'closing-warn') {
      trainX = 0;
      speedKmh = 0;
      doorPhase = 1;
    } else if (cur.id === 'closing') {
      trainX = 0;
      speedKmh = 0;
      doorPhase = 1 - p;
    } else if (cur.id === 'departing') {
      // VVVF torque-to-power launch: punchy initial pull off the platform, then smooth climb to exit speed
      trainX = departM * trainDepartProgress(p);
      speedKmh = (departM / cur.duration) * trainDepartSpeedNorm(p) * 3.6;
      doorPhase = 0;
    }

    return { active, phase: cur.id, phaseProgress: p, doorPhase, trainX, speedKmh, bedScale, events };
  }

  return {
    get active() { return active; },
    get phase() { return active ? STATION_RUN_PHASES[phaseIndex].id : 'idle'; },
    get doorPhase() { return doorPhase; },
    get trainX() { return trainX; },
    get speedKmh() { return speedKmh; },
    start,
    stop,
    step,
  };
}
