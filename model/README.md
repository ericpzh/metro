# Station Designer Studio & Model Library (`model/`)

Standalone Vite + Three.js Studio app (`http://127.0.0.1:5175`, deployed to `https://stationdesigner.com/studio/` and `/studio/en/`) and offline asset library for anime people and game audio. `game/` never imports `model/` at runtime — only baked outputs under `game/public/` ship in the game.

## Studio Tabs (`npm run dev:model`)

1. **Train Studio (`trains.html`, default `/`):** Live 3D rolling-stock viewer for all 36 Blender 5.3 train modules (Types A/B/C/D/L, pantograph, collector shoe, city marks) with Single / 3-Car / 6-Car consist assembly, **4-LOD switcher** (`Ultra` lossless default, `High`, `Balanced`, `Low`), full/half PSD + `进出站演示` Station Run (`46.8 s` active + `17.2 s` gap = `64.0 s` cycle), real-time shadows toggle, cutaway roof, 11-preset camera dock, and Model Library (36).
2. **People Studio (`anime-people.html`):** Live 3D Blender 5.3 anime human workbench (50-bone Unity rig, 46 passenger & staff animations, 4 bodies, 20 hairstyles, 35 outfits, 168 city/role staff uniforms, 40 sculpted bags, live equipment contacts, hair/garment/bag clearance, and Catalogue & Workbench review board backed by `.preview/blender-anime/` in dev).
3. **Sound Studio (`sounds.html`):** Interactive sound mixer and spatial ambience speed lab (`1×`/`4×`/`16×`/`64×` importing `game/src/app/ambientPlayback.ts`), 6 interaction cues, 11 live-tunable station/train/traffic stems, and 8 music auditions.

## Commands (from repo root)

```powershell
# Dev, build & test Studio
npm run setup:model
npm run dev:model                      # http://127.0.0.1:5175 (Trains default)
npm run build:model
npm --prefix model test                # Unit tests (trains, anime-people, sound, studio-worker)
node tools/check-sound-preview.mjs     # Headless Chrome Sound Studio check

# Hosted /studio/ Worker + R2 deploy
npm run build:studio                   # Builds model/dist-studio/ (VITE_STUDIO_HOSTED=1)
npm run sync:studio:r2                 # Uploads changed binaries to R2 + updates model/worker/r2-versions.json
npm run deploy:studio                  # Deploys metro-studio Worker

# Offline anime-people & audio bakes into game/
npm run sync:anime-people              # Unity Resources/AnimePeople -> model/ + game/public/anime-crowd/
npm run bake:anime-game                # Rebake game/public/anime-crowd/ from model/public/anime-people/
node tools/prepare-game-audio.mjs      # Bake approved cues & stems -> game/public/audio/
```

## Hair & Garment Contact Checks

```powershell
node model/scripts/check-hair-contact.mjs [outfitIds...]
node model/scripts/check-garment-contact.mjs --stairs
node --test model/test/anime-motion.test.mjs
```

See [metro-studio](../.agents/skills/metro-studio/SKILL.md), [metro-model](../.agents/skills/metro-model/SKILL.md), [metro-blender-human](../.agents/skills/metro-blender-human/SKILL.md), and [metro-blender-trains](../.agents/skills/metro-blender-trains/SKILL.md) for full contracts.
