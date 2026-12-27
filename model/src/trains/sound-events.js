/**
 * Pure deterministic animation + sound event controllers for the Trains (列车) tab,
 * tuned directly to the measured envelopes of the approved Guangzhou Metro stems:
 *   - `door-open-movement.mp3` (3.60 s, open-stop bump at 2.70 s) -> 3.0 s door open
 *   - `door-closing-warning.mp3` (2.70 s) -> 2.7 s closing warning
 *   - `door-close-movement.mp3` (1.45 s, heavy slam at 0.58 s) -> 3.0 s smooth close,
 *     triggered at t = 2.42 s (0.58 s before 0.00) so the slam lands right on closure!
 *   - `train-slow-down.mp3` (16.0 s, braking halt at 15.5 s) -> 15.0 s braking arrival (offset 0.5 s)
 *   - `train-speed-up.mp3` (16.0 s, VVVF acceleration 0..15.5 s) -> 15.0 s departing run (offset 0.0 s)
 */

export const DOOR_CYCLE_DURATIONS = Object.freeze({
  opening: 3.0,
  dwellOpen: 1.4,
  closingWarn: 2.7,
  closing: 3.0,
  dwellClosed: 1.5,
});

/** Trigger `door-close-movement.mp3` 0.58 s before `doorPhase === 0` so the heavy slam hits at closure. */
const DOOR_CLOSE_CUE_AT_S = DOOR_CYCLE_DURATIONS.closing - 0.58;

export const STATION_RUN_PHASES = Object.freeze([
  {
    id: 'arriving',
    duration: 15.0,
    bedScale: 0.85,
    cue: { id: 'train-slow-down', offset: 0.5, maxDuration: 15.3, fadeIn: 0.22, fadeOut: 0.35, gainScale: 1.0 },
  },
  {
    id: 'berth-hold',
    duration: 1.0,
    bedScale: 1.45,
    cue: null,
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
    cue: { id: 'station-broadcast', offset: 0, maxDuration: 6.2, fadeIn: 0.12, fadeOut: 0.45, gainScale: 0.95 },
  },
  {
    id: 'closing-warn',
    duration: 2.7,
    bedScale: 1.45,
    cue: { id: 'door-closing-warning', offset: 0, maxDuration: 0, fadeIn: 0.04, fadeOut: 0.2, gainScale: 1.0 },
  },
  {
    id: 'closing',
    duration: 3.0,
    bedScale: 1.45,
    cue: null,
    delayedCue: { at: DOOR_CLOSE_CUE_AT_S, cue: { id: 'door-close-movement', offset: 0, maxDuration: 0, fadeIn: 0.02, fadeOut: 0.15, gainScale: 1.0 } },
  },
  {
    id: 'depart-hold',
    duration: 2.0,
    bedScale: 1.45,
    cue: null,
  },
  {
    id: 'departing',
    duration: 15.0,
    bedScale: 1.00,
    cue: { id: 'train-speed-up', offset: 0, maxDuration: 15.3, fadeIn: 0.15, fadeOut: 0.45, gainScale: 1.0 },
  },
]);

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
      events.push({ id: 'door-closing-warning', gainScale: 1.0 });
    } else {
      state = 'opening';
      elapsed = doorPhase * DOOR_CYCLE_DURATIONS.opening;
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

    if (state === 'opening') {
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
        events.push({ id: 'door-closing-warning', gainScale: 1.0 });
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
        state = 'opening';
        elapsed = 0;
        events.push({ id: 'door-open-movement', gainScale: 1.0 });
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

export function createStationRunController() {
  let active = false;
  let phaseIndex = 0;
  let elapsed = 0;
  let travelM = 105;
  let doorPhase = 0;
  let trainX = 0;
  let delayedEmitted = false;

  function start(nextTravelM = 105) {
    travelM = Math.max(20, Math.min(140, Number(nextTravelM) || 105));
    active = true;
    phaseIndex = 0;
    elapsed = 0;
    doorPhase = 0;
    trainX = -travelM;
    delayedEmitted = false;
    const first = STATION_RUN_PHASES[0];
    return {
      active,
      phase: first.id,
      phaseProgress: 0,
      doorPhase,
      trainX,
      bedScale: first.bedScale,
      events: first.cue ? [{ ...first.cue }] : [],
    };
  }

  function stop() {
    active = false;
    phaseIndex = 0;
    elapsed = 0;
    trainX = 0;
    delayedEmitted = false;
  }

  function step(dt) {
    if (!active || !(dt > 0)) {
      return { active, phase: 'idle', phaseProgress: 0, doorPhase, trainX, bedScale: 0, events: [] };
    }

    elapsed += dt;
    const events = [];

    while (active) {
      const curPhase = STATION_RUN_PHASES[phaseIndex];
      if (!delayedEmitted && curPhase.delayedCue && elapsed >= curPhase.delayedCue.at) {
        delayedEmitted = true;
        events.push({ ...curPhase.delayedCue.cue });
      }
      if (elapsed < curPhase.duration) break;
      elapsed -= curPhase.duration;
      phaseIndex++;
      delayedEmitted = false;
      if (phaseIndex >= STATION_RUN_PHASES.length) {
        active = false;
        phaseIndex = 0;
        elapsed = 0;
        doorPhase = 0;
        trainX = 0;
        return { active: false, phase: 'done', phaseProgress: 1, doorPhase: 0, trainX: 0, bedScale: 0, events };
      }
      const nextPhase = STATION_RUN_PHASES[phaseIndex];
      if (nextPhase.cue) events.push({ ...nextPhase.cue });
    }

    const cur = STATION_RUN_PHASES[phaseIndex];
    const p = Math.max(0, Math.min(1, elapsed / cur.duration));
    const bedScale = delayedEmitted && cur.postCueBedScale !== undefined ? cur.postCueBedScale : cur.bedScale;

    if (cur.id === 'arriving') {
      // Smooth quadratic braking deceleration matching the game's World.ts `(1 - q)^2` curve
      const rem = 1 - p;
      trainX = -travelM * rem * rem;
      doorPhase = 0;
    } else if (cur.id === 'berth-hold' || cur.id === 'depart-hold') {
      // Stopped at platform with doors sealed closed (matching TRAIN_BERTH_HOLD & TRAIN_DEPART_HOLD)
      trainX = 0;
      doorPhase = 0;
    } else if (cur.id === 'opening') {
      trainX = 0;
      doorPhase = p;
    } else if (cur.id === 'boarding' || cur.id === 'closing-warn') {
      trainX = 0;
      doorPhase = 1;
    } else if (cur.id === 'closing') {
      trainX = 0;
      doorPhase = 1 - p;
    } else if (cur.id === 'departing') {
      // Smooth quadratic traction acceleration matching the game's World.ts `p^2` curve
      trainX = travelM * p * p;
      doorPhase = 0;
    }

    return { active, phase: cur.id, phaseProgress: p, doorPhase, trainX, bedScale, events };
  }

  return {
    get active() { return active; },
    get phase() { return active ? STATION_RUN_PHASES[phaseIndex].id : 'idle'; },
    get doorPhase() { return doorPhase; },
    get trainX() { return trainX; },
    start,
    stop,
    step,
  };
}
