---
name: metro-blender-human
description: Author, inspect, export, promote, and polish Blender 5.3 anime human models (20 hairstyles, 35 passenger outfits, 12-city x 7-role staff uniforms, and 40 sculpted bags) shipped live in Unity 6 URP and Web via blender/anime-people/, tools/blender-anime/, tools/promote-blender-anime.mjs, and http://localhost:5175/anime-people.html. Use for Blender mannequin templates, curve-to-mesh anime hair, layered garments, city/role staff uniforms, ANPM v2 seated skirt drape, footwear variety, sculpted bags, headless bpy automation, weight transfer, and promoting updates in-game.
---

# Blender 5.3 Anime Human Pipeline (`metro-blender-human`)

Hybrid authoring pipeline for all **20 hairstyles** (`80` body variants + `20` `2048×2048` hair atlases), **35 passenger outfits** (`112` variants, adult-only suits age-gated), **84 staff uniforms** (`12` cities × `7` roles × `2` adult bodies = `168` variants), and **40 sculpted soft-fabric bags** in **Blender 5.3**, preserving Station Designer's canonical **50-bone skeleton**, **46 baked animations**, **28-bone `AnimeContactRig` IK**, **`StationAnimePerson.shader`**, and **3-tier Web/Unity LOD packing**.

## Reference Guides

- [references/hairstyles.md](references/hairstyles.md) — Curve-to-mesh hairstyle authoring, animated hair clearance, and `F01 v9.2` acceptance recipe.
- [references/outfits-and-staff.md](references/outfits-and-staff.md) — All 35 passenger outfits, 12-city × 7-role staff uniform builders, and acceptance recipe.
- [references/polish-and-contacts.md](references/polish-and-contacts.md) — Seated skirt drape (`ANPM` v2), footwear variety, sculpted bags, Studio animation/contact review, `/api/blender/*` wiring, and in-game contact checks.

## Source, Staging & Live Promotion Boundary

- **Source `.blend` project (`blender/anime-people/`):**
  - `templates/` — Canonical 50-bone mannequins (`mannequin-{woman,man,boy,girl}.blend`, `_atlas.png`, `mannequins-all.blend`) with Manekina/Manekin anime face shapes (`anime_face.py`).
  - `hair/` — 20 hairstyle `.blend` files (`F01`..`F10`, `M01`..`M10`), `2048×2048` `<CODE>_hair_atlas.png`, and deterministic builders (`build_f01.py`..`build_m10.py`, `build_all_hairs.py`).
  - `outfits/` — 35 passenger outfits (`61` `.blend`/atlas pairs including `-man` unisex companions) and `build_<slug>.py` builders on shared `tools/blender-anime/py/{anime_body,anime_cloth,anime_garment_mesh}.py`.
  - `staff/` — 168 staff uniform `.blend`/atlas pairs (`staff/<role>/<city>-<role>-{woman,man}.blend`) built via 7 role builders on `tools/blender-anime/py/{staff_catalogue,staff_common,export_staff}.py`.
- **Staged output (gitignored, `.preview/blender-anime/`):** `manifest.json`, `hair/`, `outfits/`, and `staff/<role>/` (`ANPM` v1/v2 `.mesh.bin` + `.atlas.png` + `.glb` + Eevee 4-angle turnarounds). `http://localhost:5175/anime-people.html` automatically overlays staged candidates over the promoted library.
- **Promotion:** Edits stay staged until you run `node tools/promote-blender-anime.mjs` + Unity rebuild & Web bake (`npm run sync:anime-people -- --rebuild-unity` + `node tools/sync-anime-unity-lods.mjs` + `node tools/unity-assets/ensure-meta.mjs`).

## Direct Agentic CLI Commands

All commands run from the repo root, auto-detect Blender 5.3 (`METRO_BLENDER_EXE` overrides), and emit `METRO_BLENDER_JSON:`:

| Command | Purpose |
| --- | --- |
| `npm run blender:status` | Check Blender 5.3, templates, `.blend` counts, and staged counts. |
| `npm run blender:init-templates` | Regenerate canonical 50-bone mannequin templates from `model/public/anime-people/`. |
| `npm run blender:new-hair -- --cut F01 [--body woman] [--from-current] [--overwrite]` | Scaffold `blender/anime-people/hair/<cut>.blend` with `Hair` collection and `CurrentReference`. |
| `npm run blender:new-outfit -- --outfit <id> [--body woman] [--from-current] [--overwrite]` | Scaffold `blender/anime-people/outfits/<id>.blend` with `Outfit` collection and 50-bone `Armature`. |
| `npm run blender:export-hair -- --cut F01 [--bodies woman,girl] [--no-render]` (or `--all`) | Evaluate `Hair`, auto-fit bodies, generate `hatCompressed`, assign 3-bone weights, write `ANPM` + `.glb` + 4-angle Eevee renders. |
| `npm run blender:export-outfit -- --outfit <id> [--bodies ...] [--no-render]` (or `--all`) | Evaluate `Outfit`, auto-transfer 50-bone weights from `MannequinBody`, refit target bodies, write `ANPM` + `.glb` + 4-angle renders. |
| `npm run blender:export-staff -- (--role <r> \| --city <c> --role <r> \| --all \| --merge-manifests) [--sidecar] [--no-render]` | Export staff uniforms to `.preview/blender-anime/staff/<role>/` (`--sidecar` for parallel per-role runs + `--merge-manifests`). |
| `npm run blender:inspect -- <file.blend>` | Headless JSON audit of collections, tri counts, bounds, 50-bone armature, UVs, and vertex groups. |
| `npm run blender:exec -- <file.blend> (--script <py> \| --expr "<py>") [--save]` | Run headless `bpy` scripts/expressions directly on a `.blend` in Blender 5.3. |

## Technical Contracts (Must Preserve)

- **Coordinates (`det = +1`):** Three.js/ANPM `(x, y, z)` (`+X` left, `+Y` up, `+Z` forward) ↔ Blender `(x, -z, y)` (`+X` left, `-Y` forward, `+Z` up); UV `v_blender = 1.0 - v_three` (`tex.flipY = false`).
- **Collections:** Non-exported `Reference` (`Armature`, `MannequinBody`, `ScalpGuide`, `HatCompressCage`), `CurrentReference`, `StudioRig`. Exported: **`Hair`** (3 bones: `2:Head`, `3:Fringe`, `4:HairBack`) and **`Outfit`** (50 bones, max 4 weights/vertex normalized to `1.0`, auto-transferred via `DATA_TRANSFER` `POLYINTERP_NEAREST` if unweighted).
- **Shaders & Atlases:** Hair uses head-ellipsoid normal smoothing (`scene["metro_hair_normal_smooth"]`, default `0.82`) and `2048×2048` dye-compatible `<CODE>_hair_atlas.png` (`c.r ∈ [0.044, 0.255]`, `alpha = 0.5`). Outfits use 2-zone `2048×2048` sRGB PNGs (left `u ∈ [0, 0.5]` preserves mannequin face/scalp/hands; right `u ∈ [0.5, 1]` paints garments and culls covered body faces). Optional `OutlineTaper` (`uv1.y`: `0` full, `1` none).
- **Blender 5.3:** Render engine is `BLENDER_EEVEE` (never `BLENDER_EEVEE_NEXT`); always pass `--background --factory-startup`.

## Promoting Updates In-Game (Unity + Web)

```powershell
# 1. Stage promotion bundle + 40 sculpted bags into .preview/blender-anime/promote-manifest.json
node tools/promote-blender-anime.mjs

# 2. Rebuild Unity Generated/Resources AnimePeople, sync Web (model/ + game/), and stage Unity LOD packs
npm run sync:anime-people -- --rebuild-unity
node tools/sync-anime-unity-lods.mjs
node tools/unity-assets/ensure-meta.mjs
```

Verify with Unity `AnimePeopleGeneratorTests` + `AnimeContactTests`, `npm --prefix model test`, `game/test/passenger-*.test.mjs` / `station-staff` / `ramp-passengers`, and `npm run test:unity`.
