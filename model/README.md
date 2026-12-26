# Model library

## Anime people studio (Blender 5.3 workbench)

Start the optional model lab with `npm run dev:model` and open:
- [Anime people](http://127.0.0.1:5175/anime-people.html) — dedicated **Blender 5.3** hybrid human model workbench & **Character studio** (50-bone Unity rig, all 36 passenger & staff animations including Stairs Up/Down IK, Escalator Up/Down, and all 14 staff work occupations, 4 bodies, modular outfits/hair/bags, 12 city staff uniform packs, live station equipment contact previews, `Current | Blender | Side-by-Side 3D` viewport modes, and the **Blender & Ref Compare** review board for Phase 1 Hairstyles and Phase 2 Outfit Swaps backed by `.preview/blender-anime/` and `/api/blender/*`).

Author, inspect, and stage Blender 5.3 Phase 1 hairstyles (`blender/anime-people/hair/`) and Phase 2 outfits (`blender/anime-people/outfits/`) directly from the CLI into `.preview/blender-anime/` (never modifying in-game assets until promoted):
- `npm run blender:status` — check Blender 5.3 detection, templates, `.blend` counts, and staged counts.
- `npm run blender:init-templates` — regenerate canonical 50-bone mannequin templates in `blender/anime-people/templates/`.
- `npm run blender:new-hair -- --cut F01` / `npm run blender:new-outfit -- --outfit burgundy-sand` — scaffold a new `.blend` from the canonical mannequin.
- `npm run blender:export-hair -- --all` / `npm run blender:export-outfit -- --all` — export `ANPM` + `.glb` + `1024×1024` cel-matched 4-angle Eevee turnarounds into `.preview/blender-anime/` (auto-refreshed with `?v=<timestamp>` cache-busting in `/anime-people.html`).
- `npm run blender:inspect -- <file.blend>` / `npm run blender:exec -- <file.blend> --script <py>` — headless JSON audit and `bpy` automation.

Unity's `Metro.Editor.AnimePeopleLibraryBuilder` (`Resources/AnimePeople/AnimePeopleCatalogue.asset`) remains the canonical in-game source of truth. Run `npm run sync:anime-people` to sync Unity changes into both `model/public/anime-people/` and the 3-tier game crowd pack (`game/public/anime-crowd/` + `game/src/assets/anime-crowd-meta.ts`). CLI-only 4K Unity URP batch captures (`npm run capture:anime-orbit`, `npm run capture:anime-showcase`, `npm run capture:anime-unity`) remain available in `tools/unity-anime-capture.mjs`. See `game/src/assets/PASSENGERS.md` and `.agents/skills/metro-blender-human/SKILL.md`.

Validate with `npm --prefix model test` (including `model/test/anime-people.test.mjs`, `model/test/blender-pipeline.test.mjs`, `model/test/interactions.test.mjs`) and `npm run build:model`.

### Hair clearance in the Blender studio

When both meshes are staged, the studio fits the hair outside the posed shoulders,
hood, scarf and other upper garments, then tucks it beneath the hat. The hair
and its outline share the correction. Scrubbing starts from the original mesh
each time. A posed GLB download preserves the current fit. The standalone
Blender exports and game runtimes do not run the studio contact pass.

For shapes that need to move as a unit under a cap, author a `HatFit` shape
key on the affected hair objects. The exporter evaluates it only for the
compressed variants. See F03 for an example of moving a ponytail tie.

Run `node model/scripts/check-hair-contact.mjs` after staging the complete
hair library. Append outfit IDs such as `trail street-bomber` for a focused
check. The script compares triangle crossings before and after fitting at
six samples of idle, walking, fast walking and sitting. It covers the
upper-body contact region of staged passenger outfits. Check silhouettes
in motion too, especially with a light dye and a raised collar.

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
