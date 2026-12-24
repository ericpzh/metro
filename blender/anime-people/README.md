# Blender 5.3 Anime Human Project (`blender/anime-people/`)

Hybrid Blender → Station Designer authoring workspace for **Phase 1 (Hairstyles)** and **Phase 2 (Clothing / Outfits)**.
All exports go to `.preview/blender-anime/` (staging) and appear live in `http://localhost:5175/anime-people.html` for direct comparison against current in-game models and references — **nothing is pushed in-game until explicitly promoted**.

## Directory Layout

- `templates/` — Canonical 50-bone mannequin `.blend` templates (`mannequin-{woman,man,boy,girl}.blend` + `mannequins-all.blend`) generated from `model/public/anime-people/manifest.json`.
- `hair/` — Phase 1 hairstyle source files (`F01.blend`..`F10.blend`, `M01.blend`..`M10.blend`). Author geometry inside the **`Hair`** collection (curves or meshes).
- `outfits/` — Phase 2 outfit source files (`<outfitId>.blend` + optional `<outfitId>_atlas.png`). Author geometry inside the **`Outfit`** collection.

## Quick Commands (from repo root)

```powershell
# Check Blender 5.3 detection, templates & staged candidates
npm run blender:status

# Build / refresh all 4 canonical 50-bone mannequin templates
npm run blender:init-templates

# Phase 1: scaffold & export a hairstyle (auto-fits bodies + hatCompressed + 3-bone weights + UVs + 4-angle renders)
npm run blender:new-hair -- --cut F01 --from-current
npm run blender:export-hair -- --cut F01

# Phase 2: scaffold & export an outfit (auto weight-transfer + multi-body refit + atlas + 4-angle renders)
npm run blender:new-outfit -- --outfit burgundy-sand
npm run blender:export-outfit -- --outfit burgundy-sand

# Headless agentic inspection / scripting on any .blend
npm run blender:inspect -- blender/anime-people/hair/F01.blend
npm run blender:exec -- blender/anime-people/hair/F01.blend --expr "import bpy; print([o.name for o in bpy.data.objects])"
```

See `.agents/skills/metro-blender-human/SKILL.md` for full coordinate, rigging, shader, and agentic authoring conventions.
