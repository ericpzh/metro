# Blender 5.3 Anime Human Project (`blender/anime-people/`)

Blender 5.3 authoring workspace for Station Designer's **20 hairstyles**, **35 passenger outfits**, **168 city/role staff uniforms** (12 cities × 7 roles × 2 adult bodies), and **40 sculpted bags**.

All authoring exports stage to `.preview/blender-anime/` and overlay live in `http://localhost:5175/anime-people.html` — in-game assets under `unity/` and `game/` are updated only when explicitly promoted.

## Directory Layout

- `templates/` — Canonical 50-bone mannequin `.blend` templates (`mannequin-{woman,man,boy,girl}.blend`, `_atlas.png`, `mannequins-all.blend`).
- `hair/` — 20 hairstyle sources (`F01.blend`..`F10.blend`, `M01.blend`..`M10.blend`, `2048×2048` hair atlases, and `build_*.py` scripts). Author geometry in the **`Hair`** collection.
- `outfits/` — 35 passenger outfit sources (`<outfitId>.blend`, unisex `-man` companions, `2048×2048` atlases, and `build_*.py` scripts). Author geometry in the **`Outfit`** collection.
- `staff/` — 168 staff uniform sources (`staff/<role>/<city>-<role>-{woman,man}.blend` + `2048×2048` atlases) across all 12 cities and 7 roles.

## Quick Commands (from repo root)

```powershell
# Status & mannequin templates
npm run blender:status
npm run blender:init-templates

# Scaffold & export hairstyles, outfits, and staff uniforms
npm run blender:new-hair -- --cut F01 --from-current
npm run blender:export-hair -- --cut F01
npm run blender:new-outfit -- --outfit burgundy-sand
npm run blender:export-outfit -- --outfit burgundy-sand
npm run blender:export-staff -- --role security --sidecar

# Headless inspection & bpy scripting
npm run blender:inspect -- blender/anime-people/hair/F01.blend
npm run blender:exec -- blender/anime-people/hair/F01.blend --expr "import bpy; print([o.name for o in bpy.data.objects])"

# Promote staged models into Unity + Web
node tools/promote-blender-anime.mjs
npm run sync:anime-people -- --rebuild-unity
node tools/sync-anime-unity-lods.mjs
```

See [metro-blender-human](../../.agents/skills/metro-blender-human/SKILL.md) for full coordinate, rigging, shader, and promotion contracts.
