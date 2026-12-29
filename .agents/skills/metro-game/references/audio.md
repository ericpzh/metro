# Game Audio: SFX, Spatial Ambience, and Music

Game audio runs purely in the browser app layer outside `StationState`, undo history,
and the simulation worker. Changing volume, pausing music, or playing tool cues never
commits a document edit or triggers extra scene raycasts.

## Module Ownership

| File | Ownership |
| --- | --- |
| `game/src/app/gameAudio.ts` | `GameAudio` singleton (`gameAudio`): `AudioContext` unlock, dynamics compressor limiter (`-12 dB`, `8:1`), decoded buffer cache, Web Audio biquad tuning chain (`highpass → lowpass → highshelf@2800Hz`), bounded one-shot & timed-loop SFX/station-event pool, pause silence (`setPlaying`), and spatial ambient beds. |
| `game/src/app/audioSettings.ts` | Four local volume channels (`master`, `effects`, `ambient`, `music`) persisted in `metro-game.audio`, plus `audioAssetBase()` route resolution. |
| `game/src/app/audioActions.ts` | Pure `actionSound()` classifier observing pre/post tool outcomes inside existing pointer dispatches. |
| `game/src/app/ambientPlayback.ts` | Shared speed-scaling policy (`ambientTactic`, `gameAmbientPolicy`) and granular sample-skipping player (`AmbientVoice`); imported directly by `model/sounds.html` so studio defaults match runtime. |
| `game/src/app/gameMusic.ts` | `GameMusic` singleton (`gameMusic`): single `HTMLAudioElement` (`preload = 'none'`) streaming full tracks independently of simulation pause. |
| `game/src/app/musicTracks.ts` | Ordered 8-track playlist (`MUSIC_TRACKS`) with author, source, credit, and Creative Commons license URLs. |
| `game/src/app/windows/topbar/MusicSetting.tsx` | Bilingual music slider, play/pause button, and hover/focus track credits panel inside `SettingsMenu.tsx`. |
| `game/src/render/audioScene.ts` | Pure Z-up architectural acoustics: 1 m voxel DDA concrete occlusion (`createAudioOccluder`), concrete track beds & tunnel shells, `5 m` stair/escalator diffraction portals, Walk vs Editor distance profiles, multi-emitter RMS summation (`combineEmitters`), and bounded crowd clustering (`crowdSound`) emitted by `SceneRenderer`. |
| `game/src/render/trainAudioPoints.ts` | Exact physical 3D emitter positions on rolling stock consists: pantograph/motor car anchors (`trainMotorPositions`), continuous bogie/underframe traction & rolling emitters (`trainTractionEmitters`, 2 bogies/car with motor cars emphasized so departing/arriving consists stay wave-free), every active open door leaf (`trainDoorPositions`), and distributed platform PA speakers (`trainBroadcastPositions`). |

## Volume Preferences and Asset Paths

- **Storage keys:**
  - `metro-game.audio`: `{ master: 1, effects: 0.65, ambient: 0.45, music: 0.1 }`
    (clamped to `[0, 1]`, falls back cleanly on corrupt or blocked `localStorage`).
  - `metro-game.music-paused`: `'true'` / `'false'` (independent of simulation pause).
- **Scaling:** `master` scales `effects`, `ambient`, and `music` while preserving
  individual slider values; `master === 0` mutes and releases active voices/beds and
  pauses music. Music output applies `MUSIC_OUTPUT_SCALE = 0.5` (`-6 dB` ceiling at
  100% slider).
- **Path resolution (`audioAssetBase`):** Strips trailing `/lab`, `/zoo`, `/tanwei`,
  `/tianhe`, and `/en` segments while preserving the deployed `/game/` prefix
  (yielding `/audio/` at dev root or `/game/audio/` in production). Honors
  `globalThis.metroUnityAudioBase` when hosted inside the Unity shell.

## Interaction Cues (SFX)

- **Six baked WAVs in `game/public/audio/`:** `place.wav` (soft impact), `pick.wav`
  (digital pick), `move.wav` (set down), `select.wav` (felt tap), `delete.wav` (soft
  brush), and `refused.wav` (switch click), plus `manifest.json` and CC0 licenses.
- **Triggering (`actionSound`):** Classifies existing gesture state transitions without
  scanning documents or adding raycasts. Hover, cancelled moves, and no-op clicks stay
  silent; multi-cell commits emit one cue; repeated refusals stay audible even when
  hover already displayed the same notice.
- **Bounds & unlock:** `GameAudio.mount()` creates/resumes `AudioContext` only on real
  `pointerdown` / `keydown` gestures (never on mount) and decodes the 6 small WAVs
  once. One-shot playback enforces a `65 ms` cooldown and an 8-voice pool cap.

## Spatial Ambience, Architectural Acoustics, and Station Events

- **Audio assets (`game/public/audio/`):**
  - Four ambient beds (`AMBIENT_FILES` in `gameAudio.ts`): `crowd` (`station/station-base-noise.mp3`),
    `train` (`station/train-speed-up.mp3`), `train-brake` (`station/train-slow-down.mp3`, `startOffset: 0.5`),
    and `traffic` (`traffic.mp3`). Legacy Freesound `crowd.mp3` and `train.mp3` were removed.
  - Eight spatial station events (`STATION_EVENT_SPECS`, backed by 10 `station/*.mp3` stems — 17 manifest items total):
    `door-open-warning` (`door-closing-warning.mp3`, `0.90 s` pre-open + `3.00 s` open), `door-open` (`door-open-movement.mp3`),
    `door-warning` (`door-closing-warning.mp3`, `1.8 s` pre-close + `3.0 s` close), `door-close` (`door-close-movement.mp3`),
    `broadcast` (`station-broadcast.mp3`), `turnstile` (`turnstile-tap-open.mp3`),
    `swing-door-open` (`swing-door-open.mp3`, Freesound #400329 CC0 metal latch click), and
    `swing-door-close` (`swing-door-close.mp3`, Freesound #266682 CC0 door close/slam — emitted for both
    train cab crew doors in `TrainSystem.ts` and regular station/restroom/office/Walk-Mode swing doors in `CrowdSystem.ts`), each routed
    through the live Web Audio biquad tuning chain (`highpass → lowpass → highshelf@2800Hz → gain`).
    City-aware broadcast language trim: `AudioSceneFrame.city` (`SceneRenderer` + `unityAudio.ts`)
    checks `cityUsesCantoneseBroadcast(city)` in `sim/cityStyles.ts`; Guangzhou and Shenzhen play
    the full `11.25 s` Mandarin + Cantonese announcement, while all other cities stop cleanly at
    `BROADCAST_MANDARIN_DURATION_S = 5.72 s` inside the `-120 dB` silence gap before Cantonese.
  - Timed looping on station events: `door-open-warning` loops its `0.60–2.60 s` pulse window from
    `startOffset: 0.45` (`maxDuration: 3.90 s`), triggered `0.90 s` before passenger doors open
    (`CREW_OPEN_WARN_PROGRESS = 0.82` at `4.10 s` of the `5 s` berth hold) and staying ON while
    `door-open` plays; `door-warning` loops the same window (`maxDuration: 4.80 s`), triggered
    `1.8 s` before doors begin closing (`DOOR_WARN_PRE_CLOSE_S` in `TrainSystem.ts`) and staying ON
    across the full `3.0 s` closing stroke until the `door-close` slam lands `0.60 s` before closure.
  - Directional train motion playback (`AmbientVoice` `oneShotLoop`, `runId` / `elapsedS`):
    `train` (`train-speed-up.mp3`) and `train-brake` (`train-slow-down.mp3`) play one-shot at `1×`
    without wrapping back to `0.0 s`, carry per-consist dominant `runId` and `elapsedS` from
    `TrainSystem.collectMotorEmitters()` through `SceneRenderer`, ignore transient occlusion
    flickers on the same `runId` (preventing mid-departure replays), and seek cleanly to
    `startOffset + elapsedS` only when a genuinely new dominant consist begins braking or departing.
  - Loaded lazily only when projected gain exceeds `0.005`.
- **Pause silence:** Pausing the simulation (`setPlaying(false)` / `playing: false` on
  `AudioSceneFrame`) immediately silences all ambient beds and active spatial station events, while
  leaving UI tool cues and streaming background music independent.
- **Architectural acoustics & renderer framing (`render/audioScene.ts`, `render/trainAudioPoints.ts`, `SceneRenderer`):**
  - Emits frames at most `10 Hz` (`100 ms`) at `1×` and `~30 Hz` (`33 ms`) above `1×` from the
    active camera (position and right vector), with distinct distance cutoffs for first-person Walk
    Mode (`WALK_AMBIENT_PROFILES` / `WALK_EVENT_PROFILES`, e.g. `45–75 m` ambient, `22–55 m` events)
    and overhead Editor View (`EDITOR_AMBIENT_PROFILES` / `EDITOR_EVENT_PROFILES`, e.g. `120–220 m`
    ambient, `48–130 m` events; strictly silent beyond `radius`).
  - **3D voxel concrete occlusion (`createAudioOccluder`, `CONCRETE_BLOCK_METRES = 0.5`):** Traces a
    1 m voxel DDA ray across authored solid cells, the inverted `z = 0` virtual street slab,
    concrete `trackCells` beds, and underground tunnel shells (`moduleAcousticsOf`); crossing
    `>= 0.5 m` of concrete completely blocks sound (`gain = 0`). Open stair/escalator landings
    provide local inter-floor diffraction (`STAIR_PORTAL_RADIUS_M = 5.0 m`, `0.65` gain) so trains on
    lower platforms are audible only near stairwell openings, not through solid floor slabs.
  - **Exact physical emitters & RMS mixing (`trainAudioPoints.ts`, `combineEmitters`):** Train
    traction/braking emits continuously from two bogie/underframe points per car (`trainTractionEmitters`,
    motor/pantograph cars `0.40` vs trailer cars `0.34`, eliminating multi-dB volume waves between
    sparse pantograph cars while preserving concrete floor isolation), door cues emit simultaneously
    from every active open door leaf (`trainDoorPositions`), and station PA emits from distributed
    platform speakers (`trainBroadcastPositions`), combined via incoherent RMS summation
    (`sqrt(sum(g_i²))`) and power-weighted stereo pan. Samples at most `256` passenger positions
    (clustered into `16 × 16 × 5 m` cells), at most `64` rendered vehicles, and active live trains
    only (parked consists stay silent).
  - Muted ambience detaches `onAudioFrame`; suspended editor views stay silent while
    the standalone exploded viewer emits from its own camera and tray positions.
  - **Speed tactics & speed-aware station cues (`app/ambientPlayback.ts`, `app/gameAudio.ts`, `model/src/sound-preview/trainSequence.js`):**
    - `crowd`: always `natural` (`1×` uninterrupted loop).
    - `train` / `train-brake`: `natural` one-shot at `1×`; non-wrapping one-shot `skip` above `1×`, preserving current source offset across live speed changes (`1× ↔ 4× ↔ 16× ↔ 64×`) and anchoring to dominant `runId` / `elapsedS` at all speeds.
    - `traffic`: `rate` (playback rate = sim speed) at `1×` and `4×`; `skip` at `>= 16×`.
    - Sample-skipping (`AmbientVoice` and `CuePlaybackVoice`) schedules natural-pitch `120 ms` grains with `15 ms` linear crossfades (`105 ms` hop), advancing source offset by simulation speed with at most `3` live grains and discarding missed slices after slow frames.
    - **Station events at all speeds (`CuePlaybackVoice`):** `door-open-warning`, `door-open`, `door-warning`, `door-close`, `broadcast`, `turnstile`, `swing-door-open`, and `swing-door-close` play at `1×`, `4×`, `16×`, and `64×` (never suppressed on fast-forward) with speed-scaled cooldowns and live `setSpeed()` rescaling so active cues never lag behind:
      - Long clips (`door-open`, `broadcast`, plus `train-slow-down`/`train-speed-up` in Studio `sounds.html`) run natural-pitch granular sample-skipping capped to `remainingSim / speed`.
      - Looped `door-warning` plays continuous natural-pitch pulses capped to `4.80 / speed` s (starting on the beep onset at `>= 8×`).
      - Slam-anchored `door-close` aligns onset right before the `0.58 s` heavy slam (`max(0, 0.58 - 0.60 / speed)`) so the slam lands on closure at natural pitch and decays crisply.
      - `TrainSystem` tracks `doorsClosing` and `trainId` so fast-forward worker hops never skip `door-warning` or `door-close`, and `trainSequence.js` prunes stale previous-phase cues on phase transitions while replaying crossed door cues.
- **Tab visibility & cancellation:** Hidden tabs stop active voices/beds, increment an
  epoch counter so late async decodes are ignored, and suspend `AudioContext` until
  the next real user gesture.

## Background Music

- **Streaming player (`app/gameMusic.ts`):** Uses one retained `HTMLAudioElement`
  (`preload = 'none'`) cycling sequentially through 8 full recordings in
  `game/public/audio/music/` (encoded at 80 kbps stereo MP3, each `< 25 MiB`, verified
  by SHA-256 in `game/public/audio/music/manifest.json`).
- **Lifecycle:** Starts only after a real user gesture when unpaused and non-zero
  volume; retains playback position across pause/resume; pauses on zero volume,
  hidden tab, or unmount; ignores late `play()` resolutions via a generation counter;
  surfaces a retryable unavailable notice on decode/network error.
- **Credits (`MusicSetting.tsx`):** Hovering or focusing the music control reveals the
  current track's title, author, source link, and license link; pointer leave or
  clicking play/pause dismisses the credits panel.

## Asset Preparation, Verification, and Limits

Runtime `game/src/` never imports `model/`. Bake audio assets offline from the
repository root:

```powershell
# Re-bake 6 shaped SFX WAVs + copy traffic.mp3 + 8 Guangzhou Metro stems from model/ -> game/public/audio/
node tools/prepare-game-audio.mjs

# Fetch/transcode 8 full music tracks (80 kbps MP3) + SHA-256 manifest -> game/public/audio/music/
python tools/collect-game-music.py

# Deterministic Node suites
node --test game/test/audio.test.mjs game/test/music.test.mjs

# Headless browser audits (requires built game/dist for check-game-audio)
npm --prefix game run build
node tools/check-game-audio.mjs
node tools/check-game-music.mjs
```

- **Current limits:** Concrete occlusion uses direct 1 m voxel DDA plus local `5 m`
  stair/escalator portals without late room reverb or multi-bounce hall reflections.
- For sound-studio auditioning and procedural WAV / station stem collection under
  `model/sounds.html`, see [`metro-model`](../../metro-model/SKILL.md).
