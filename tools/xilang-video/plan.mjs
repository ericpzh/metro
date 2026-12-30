// Document coordinates in metres, Z up. Each pair is [eye, look-at].
// The route cuts across the interchange, while the clock runs continuously.
export const preRoll = 264
export const shots = [
  {
    id: 'frontage', end: 4.8, level: 16, fov: 42, mode: 'drone',
    cue: 'Descend along the glazed frontage toward the entrance end of the station.',
    from: [[86, -38, 32], [20, -12, 8]], to: [[68, -83, 18], [20, -37, 8]],
    bend: [6, 0, -2],
  },
  {
    id: 'entrance-a', end: 8.4, level: 16, fov: 49, mode: 'walk',
    cue: 'Follow the commuters toward the red Xilang sign at Entrance A.',
    from: [[26.6, -153, 2.64], [21.5, -141, 3.85]], to: [[24, -148.4, 2.64], [21.9, -141, 3.58]],
  },
  {
    id: 'gates', end: 12, level: 6, fov: 56, mode: 'walk',
    cue: 'Approach the fare gates with the pink tile band leading into the paid hall.',
    from: [[10, -85.6, 8.64], [9.5, -71, 8.75]], to: [[10, -80, 8.64], [8.8, -70, 8.5]],
  },
  {
    id: 'descent', end: 15.6, level: 6, fov: 65, mode: 'glide',
    cue: 'Skim the last stretch of the escalator and lift the gaze between the two tracks.',
    from: [[3.5, -40.3, 6.8], [3.5, -51, 1.4]], to: [[3.5, -46.8, 3.64], [3.5, -57, 3.65]],
  },
  {
    id: 'line-1', end: 21.6, level: 1, fov: 58, mode: 'walk',
    cue: 'Pass the red station lettering and turn left toward the train behind half-height doors.',
    from: [[0.86, -17.8, 3.64], [1.9, -6, 3.65]], to: [[0.86, -9.1, 3.64], [-6.5, -3, 3.52]],
  },
  {
    id: 'transfer', end: 26.4, level: -10, fov: 57, mode: 'glide',
    cue: 'Rise above the passenger stream and follow the wayfinding through the transfer hall.',
    from: [[41, -43, -6.4], [35, -27, -8.2]], to: [[41, -22, -6.15], [38, -7, -8]],
  },
  {
    id: 'line-10', end: 32.4, level: -20, fov: 56, mode: 'walk',
    cue: 'Follow the blue platform strip into a three-quarter view of the closing doors.',
    from: [[38.95, -25, -17.04], [40, -13, -17.28]], to: [[38.95, -16, -17.04], [45, -12, -17.28]],
  },
  {
    id: 'line-22', end: 37.2, level: -20, fov: 59, mode: 'walk',
    cue: 'Match the screen doors on Line 22 and walk alongside the longer express train.',
    from: [[-41, -19.5, -17.36], [-35, -13, -17.4]], to: [[-41, -12.3, -17.36], [-39, 2, -17.3]],
  },
  {
    id: 'island', end: 42, level: -20, fov: 54, mode: 'walk',
    cue: 'Look across the island to the calligraphy, seats and glass escalator.',
    from: [[-50.5, -14.5, -17.36], [-44, -4, -17.4]], to: [[-50.5, -7.6, -17.36], [-44, -6, -17.13]],
  },
  {
    id: 'guangfo-hall', end: 46.8, level: -5, fov: 59, mode: 'walk',
    cue: 'Walk beneath the clock and direction boards in the terracotta concourse.',
    from: [[89.4, 74, -2.36], [103, 74, -2.2]], to: [[96.6, 74, -2.36], [111, 75, -2.6]],
  },
  {
    id: 'guangfo-down', end: 50.4, level: -5, fov: 64, mode: 'glide',
    cue: 'Dip down the glass escalator beside the stairs.',
    from: [[104.3, 75.5, -2.55], [115, 75.5, -8.65]], to: [[111.7, 75.5, -6.65], [122, 75.5, -8.15]],
  },
  {
    id: 'guangfo', end: 55.2, level: -10, fov: 57, mode: 'walk',
    cue: 'Frame the black station lettering against the lime platform band as the train arrives.',
    from: [[96.5, 69.25, -7.36], [109, 70, -7.28]], to: [[103.7, 69.25, -7.36], [111, 64, -7.32]],
  },
  {
    id: 'pullback', end: 60, level: 16, fov: 42, mode: 'drone',
    cue: 'Climb away from the rail portals to reveal the full roof, plaza and surrounding blocks.',
    from: [[56, 84, 27], [-3, 27, 6]], to: [[90, 111, 68], [1, -13, 5]],
    bend: [5, 2, 2],
  },
].map((shot, i, all) => ({ ...shot, start: all[i - 1]?.end ?? 0 }))

export function camera(shot, seconds) {
  const u = Math.max(0, Math.min(1, seconds / (shot.end - shot.start)))
  const smooth = u * u * (3 - 2 * u)
  const walk = shot.mode === 'walk'
  const t = walk ? u : 0.62 * u + 0.38 * smooth
  const position = shot.from[0].map((v, i) =>
    v + (shot.to[0][i] - v) * t + (shot.bend?.[i] ?? 0) * 4 * t * (1 - t))
  const target = shot.from[1].map((v, i) => v + (shot.to[1][i] - v) * (walk ? smooth : t))
  if (walk) {
    // Stabilised eye-height walk. Move eye and gaze together to avoid pitching the horizon.
    const stride = 2 * Math.PI * seconds * 0.9
    const dx = shot.to[0][0] - shot.from[0][0], dy = shot.to[0][1] - shot.from[0][1]
    const sway = 0.022 * Math.sin(stride) / Math.hypot(dx, dy)
    for (const p of [position, target]) {
      p[0] -= dy * sway
      p[1] += dx * sway
      p[2] += 0.014 * Math.sin(2 * stride)
    }
  }
  return { position, target, fov: shot.fov, ortho: false }
}

export function* framesFor(shot, fps) {
  const count = Math.round((shot.end - shot.start) * fps)
  for (let i = 0; i < count; i++) {
    // Bias the first tick by a tenth of a nanosecond so summing 30 steps
    // cannot land just below 1.0 in the player's floating-point accumulator.
    const simDeltaSeconds = 1 / fps + (shot.start === 0 && i === 0 ? 1e-10 : 0)
    yield { camera: camera(shot, i / fps), simDeltaSeconds, compositeUi: false }
  }
}
