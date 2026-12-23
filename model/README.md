# Model library

## Anime people lab

Start the optional model lab with `npm run dev:model` and open:
- [Anime people](http://127.0.0.1:5175/anime-people.html) — universal procedural passenger & staff studio (50-bone Unity rig, all 36 passenger & staff animations including Stairs Up/Down IK, Escalator Up/Down, and all 14 staff work occupations, 4 bodies, modular outfits/hair/bags, 12 city staff uniform packs, live station equipment contact previews, and on-demand high-resolution Unity 6 URP still/turnaround/MP4 animation capture up to 4K via `/api/unity/*`).
- [Unity vs Web compare](http://127.0.0.1:5175/anime-compare.html) — static multi-angle comparison between Unity URP snapshots and live Three.js WebGL renders.

Batch-capture Unity URP stills or 4K MP4 animations from the CLI into `.preview/anime-people-unity/` (served automatically by the model lab with the **Unity captured only** filter and interactive **360° drag-to-orbit** synced with WebGL):
- `npm run capture:anime-orbit` — pre-captures the 12-item 4K (`2160×2160`, 4× MSAA) **360° Orbit** showcase (`Walk` 12 angles every 30° + 8-angle `orbit360` across all 4 passenger bodies, dyed hair, staff, and key actions) so dragging horizontally in the Unity URP pane orbits 360° around the animated character in sync with WebGL (Right-drag or Shift+drag pans 2D; Scroll zooms).
- `npm run capture:anime-showcase` — pre-captures the full 99-item 4K (`2160×2160`, 4× MSAA) showcase subset: all 36 animations, all 35 passenger outfits across all 4 bodies & 7 hair shades, and all 12 cities + all 7 staff occupations.
- `npm run capture:anime-unity -- --all-animations --mode video --resolution 2160x2160 --fps 30`
- `npm run capture:anime-unity -- --all-animations --mode still --resolution 4096x4096`
- `npm run capture:anime-unity -- --all-outfits --body woman --mode still --resolution 2160x2160`
- `npm run capture:anime-unity -- --all-staff --city guangzhou --mode still --resolution 2160x2160`

Unity's `Metro.Editor.AnimePeopleLibraryBuilder` (`Resources/AnimePeople/AnimePeopleCatalogue.asset`) is the canonical source of truth. Run `npm run sync:anime-people` to sync Unity changes into both `model/public/anime-people/` and the 3-tier game crowd pack (`game/public/anime-crowd/` + `game/src/assets/anime-crowd-meta.ts`). See `game/src/assets/PASSENGERS.md`.

Validate with `node --test model/test/anime-people.test.mjs model/test/interactions.test.mjs` and `npm run build:model`.

## Sound studio

The standalone [sound studio](http://127.0.0.1:5175/sounds.html) auditions local
CC0 interaction sounds and camera-distance ambient scenarios, with persistent
volume switches. Start the normal model dev service and open `/sounds.html`.
Source/license records and the game integration proposal live in
`public/sounds/RESEARCH.md`; refresh samples with
`python model/scripts/collect-sounds.py`. This preview does not change game audio.
Build all pages with `npm run build:model`, then run
`node tools/check-sound-preview.mjs` for browser audio/mute/lifecycle checks.
Focused logic checks: `node --test model/test/sound-*.test.mjs`.

The ambience speed lab has 1×/4×/16×/64× simulation controls and a persisted
per-sound, per-speed tactic table. Compare natural playback, a 2× cap, full-rate
playback, original-pitch sample skipping, and mute; solo a layer or replay the
train pass. Presets apply to the selected speed. The train crosses the scene
over 48 simulated seconds with a 16-second gap. Skipping uses 120 ms slices
with 15 ms crossfades and bounded scheduling, so it can sound choppy at high
speeds; it is an audition candidate, not a full time-stretch algorithm.
`sound-ambient.test.mjs` pins tactic defaults, rates, train presence, bounded
grain scheduling and stop cleanup. The browser checker also exercises all four
speeds, live sample rates, solo, the approved game mix and saved choices.
Defaults match the selected policy: passengers always 1×; traffic uses full
rate at 1×/4× and sample skipping at 16×/64×; trains skip above 1×. The studio
imports the game-owned `app/ambientPlayback.ts` player, so audition and runtime
use the same slice/crossfade scheduling. Older audition settings are reset once
for this selected mix; later experiments remain local to the studio.
The preview offers one chosen cue per interaction. `src/sound-preview/effects.js`
owns the mappings, pitch changes and cached softening. The original procedural
WAV archive can be regenerated with `python model/scripts/make-soft-sounds.py`;
only its felt tap is currently selected.

### Background music auditions

The sound studio includes eight local 90-second music excerpts with a three-second
fade out: Dream Culture, Skyline, Sunset Plains, Vanilla Sky, Blue Lagoon, caller,
monoliths and booya-b. Play individual tracks or cycle the collection with Next
and automatic advance. The native player controls music volume/pause/seek; Master
volume applies to music too. Stop all and hiding the page stop music playback.
Music can play over ambient scenes. Nothing is added to the game's soundtrack.

`python model/scripts/collect-music.py` regenerates excerpts using FFmpeg. Source
pages, artist credit, license links, download identifiers, modifications and
SHA-256 hashes are in `public/sounds/music/manifest.json`. CC BY 4.0 excerpts
require attribution; the other excerpts use their CC0 option. Full recordings
remain linked on each card. The browser sound checker plays all eight files and
checks Next, end-of-track advance, Stop all, duration and responsive layout.
