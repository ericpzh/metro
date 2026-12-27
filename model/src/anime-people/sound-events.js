/**
 * Pure animation-event -> sound cue registry for the People (人物) studio tab.
 *
 * Timestamps are aligned to `model/src/anime-people/contact-rig.js` and
 * `model/src/interaction-equipment.js`:
 *   - QR / Card: reader hold 0.4..3.3 s, gate wings open 3.5..4.5 s, walk through 3.8..7.2 s
 *   - Lift: floor button press ~1.35 s, doors close 2.6..4.2 s, ride 4.2..6.6 s, reopen 6.6..8.2 s
 *   - Door: swing open 2.0..4.0 s, walk through 4.0..7.0 s, swing shut 7.5..9.0 s
 *   - Ticket / Vending: 5 panel button presses via panelSequence() at 1.66, 3.21, 4.76, 6.31, 7.86 s
 *   - Queue / Wait: 12 s platform PSD / concourse waiting cycle -> station PA broadcast
 *   - Walk / Stairs: heel-strike cadence synced to clip cycle (1.12 s) and 15-step stair climb (5.2 s)
 *   - StaffDriver / StaffExpressDriver: cab traction motor cue
 *   - StaffOffice / ScreeningDesk / TicketBooth / HelpDesk: subtle seated typing cadence
 */

function makeSteps(times, { gainScale = 1.0, baseRate = 1.0 } = {}) {
  return times.map((at, i) => ({
    at,
    id: 'footstep',
    gainScale,
    rateScale: baseRate * (i % 2 === 0 ? 0.96 : 1.05),
    silentBadge: true,
  }));
}

function makeTypingTaps(duration, step = 0.42) {
  const out = [];
  let idx = 0;
  for (let t = 0.35; t < duration - 0.25; t += step) {
    // Natural brief typing pauses
    if (idx % 6 === 5) {
      idx++;
      continue;
    }
    out.push({
      at: Number(t.toFixed(2)),
      id: 'ui-tap',
      gainScale: 0.34,
      rateScale: 1.06 + (idx % 3) * 0.06,
      silentBadge: true,
    });
    idx++;
  }
  return out;
}

const STAIR_STEP_TIMES = Array.from({ length: 15 }, (_, i) => Number((0.26 + i * (4.65 / 14)).toFixed(2)));
const PANEL_PRESS_TIMES = [1.66, 3.21, 4.76, 6.31, 7.86];

export const PEOPLE_SOUND_MAP = Object.freeze({
  // Locomotion
  Walk: makeSteps([0.08, 0.64], { gainScale: 0.95, baseRate: 1.0 }),
  WalkSlow: makeSteps([0.10, 0.66], { gainScale: 0.72, baseRate: 0.92 }),
  WalkFast: makeSteps([0.07, 0.63], { gainScale: 1.12, baseRate: 1.08 }),

  // Vertical circulation
  StairsUp: makeSteps(STAIR_STEP_TIMES, { gainScale: 1.0, baseRate: 1.06 }),
  StairsDown: makeSteps(STAIR_STEP_TIMES, { gainScale: 1.05, baseRate: 0.90 }),

  // Fare gates: tap/scan -> beep right as gate wings release -> walk through
  QR: [
    { at: 3.15, id: 'turnstile-tap-open', gainScale: 1.0 },
    ...makeSteps([4.12, 4.68, 5.24, 5.80, 6.36, 6.92], { gainScale: 0.85, baseRate: 1.0 }),
  ],
  Card: [
    { at: 3.15, id: 'turnstile-tap-open', gainScale: 1.0 },
    ...makeSteps([4.12, 4.68, 5.24, 5.80, 6.36, 6.92], { gainScale: 0.85, baseRate: 1.0 }),
  ],

  // Glazed lift: floor button tap -> closing alarm starts 0.75 s before close and stays ON until door slam at 4.2 s -> arrival reopen
  Lift: [
    { at: 1.35, id: 'ui-tap', gainScale: 0.95 },
    { at: 1.85, id: 'door-closing-warning', gainScale: 0.62, loop: true, loopStart: 0.60, loopEnd: 2.60, offset: 0.45, maxDuration: 2.35, fadeOut: 0.14 },
    { at: 3.60, id: 'door-close-movement', gainScale: 0.78 },
    { at: 6.60, id: 'door-open-movement', gainScale: 0.76, maxDuration: 1.85, fadeOut: 0.25 },
  ],

  // Station door: unlatch/open -> walk through -> close slam (lands at 9.0s)
  Door: [
    { at: 2.05, id: 'door-open-movement', gainScale: 0.72, maxDuration: 1.95, fadeOut: 0.25 },
    ...makeSteps([4.30, 4.86, 5.42, 5.98, 6.54], { gainScale: 0.85, baseRate: 1.0 }),
    { at: 8.42, id: 'door-close-movement', gainScale: 0.78 },
  ],
  StaffDoor: [
    { at: 0.12, id: 'door-open-movement', gainScale: 0.65, maxDuration: 0.76, fadeOut: 0.18 },
  ],

  // Platform PSD queue & concourse waiting -> station PA broadcast
  Queue: [
    { at: 0.45, id: 'station-broadcast', gainScale: 0.86, maxDuration: 11.2, fadeOut: 0.35 },
  ],
  Wait: [
    { at: 0.75, id: 'station-broadcast', gainScale: 0.64, maxDuration: 10.8, fadeOut: 0.35 },
  ],

  // TVM touchscreen & Vending keypad 5-tap sequences
  Ticket: PANEL_PRESS_TIMES.map((at, i) => ({
    at,
    id: 'ui-tap',
    gainScale: i === 4 ? 1.05 : 0.85,
    rateScale: i === 4 ? 1.15 : 0.96 + (i % 3) * 0.05,
  })),
  Vending: PANEL_PRESS_TIMES.map((at, i) => ({
    at,
    id: 'ui-tap',
    gainScale: i === 4 ? 1.05 : 0.85,
    rateScale: i === 4 ? 1.15 : 0.94 + (i % 3) * 0.05,
  })),

  // Train drivers: authentic cab traction acceleration sound
  StaffDriver: [
    { at: 0.18, id: 'train-speed-up', gainScale: 0.56, maxDuration: 8.5, fadeOut: 0.45 },
  ],
  StaffExpressDriver: [
    { at: 0.18, id: 'train-speed-up', gainScale: 0.62, maxDuration: 8.5, fadeOut: 0.45 },
  ],

  // Seated staff keyboard workstations
  StaffOffice: makeTypingTaps(8.0, 0.42),
  StaffScreeningDesk: makeTypingTaps(8.0, 0.46),
  StaffTicketBooth: makeTypingTaps(8.0, 0.40),
  StaffHelpDesk: makeTypingTaps(9.0, 0.44),
});

/**
 * Collect sound cues crossed while advancing monotonically forward from
 * `prevT` to `nextT` within `[0, duration]`.
 *
 * Returns `[]` when paused, standing still, scrubbing backwards (on non-looping
 * clips), or jumping on initialization (`prevT < 0`).
 */
export function collectPeopleSoundEvents(actionId, prevT, nextT, { loop = false, duration = 0 } = {}) {
  const cues = PEOPLE_SOUND_MAP[actionId];
  if (!cues || cues.length === 0) return [];
  if (!Number.isFinite(prevT) || !Number.isFinite(nextT) || prevT < 0) return [];
  if (Math.abs(nextT - prevT) < 1e-6) return [];

  if (nextT > prevT) {
    return cues.filter(c => c.at > prevT && c.at <= nextT);
  }

  // Wrapped around the end of a looping clip (e.g. 1.10 -> 0.02 on Walk)
  if (loop && duration > 0 && prevT - nextT > duration * 0.5) {
    return cues.filter(c => c.at > prevT || c.at <= nextT);
  }

  return [];
}
