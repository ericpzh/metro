# Game passenger & staff library (`anime-crowd`)

The active web game crowd (passengers, station staff, and train drivers) uses the
`ORIGINAL_PROCEDURAL` Unity `anime-passengers` modular character library exported
from `unity/Assets/StationDesigner/Resources/AnimePeople/`.

## Unity → Web Sync Pipeline

Run from the repository root whenever Unity procedural people models, outfits,
hairstyles, bags, staff uniforms, or animation clips change:

```powershell
# Export from live Unity Editor (or batchmode) -> model/public/anime-people/ + compare snapshots
# AND bake game/public/anime-crowd/ + game/src/assets/anime-crowd-meta.ts + tests + model build
npm run sync:anime-people

# Also rebake Unity Resources/AnimePeople/ first after editing Unity C# builders
npm run sync:anime-people -- --rebuild-unity

# Rebake only the game pack from existing model/public/anime-people/ (~19 s)
npm run bake:anime-game   # alias: npm run bake:passengers
```

Never edit generated files under `game/public/anime-crowd/` or
`game/src/assets/anime-crowd-meta.ts` by hand.

## Baked Asset Layout (`tools/bake-anime-game-pack.mjs`)

Every emitted binary and texture sheet stays strictly below Cloudflare Workers'
`25 MiB` per-asset cap (enforced by `game/scripts/passenger-assets.ts` on `vite build`):

- `game/src/assets/anime-crowd-meta.ts` — string-wrapped JSON metadata (`ANIME_CROWD_META_JSON`,
  ~91 KB) describing bodies, clips, 12 city staff rosters, outfits, hairs, bags,
  and LOD triangle counts.
- `game/public/anime-crowd/clips.bin` (~2.3 MiB, zlib-deflated) — 50-bone 3×4
  half-float skinning matrices covering all 4 bodies (`woman`, `man`, `boy`, `girl`)
  × 46 Unity clips (with 28-bone articulated hand/contact poses and `SeatedDrape`
  skirt curves/pelvis lifts) plus 2 adult bodies × 14 staff work clips (RH port
  of `StationStaffWorkPoser.cs`).
- Independent 3-tier LOD mesh packs (`High`, `Balanced` ~42% tris, `Low` ≤ 10%
  tris via `meshoptimizer` `simplifyWithAttributes` with UV + limb-group separation):
  - `meshes-{high,balanced,low}-crowd.bin` — outfits (110) + hairs (80) + bags (40)
  - `meshes-{high,balanced,low}-staff.bin` — 12 city staff uniform meshes (92)
- Bit-exact `2048 × 2048` 4×4 RGBA PNG sheets (preserving sRGB + `alpha = 0.5` hair
  dye mask, sampled with half-texel UV clamping and `generateMipmaps = false`):
  - `textures/outfits-{0..6}.png`, `textures/staff-<city>.png` (loaded on demand for
    the active city), `textures/hair-ramp.png`, `textures/bag-atlas.png`.

## Runtime Architecture (`game/src/render/`)

- `animePeopleGenerator.ts` — exact TS port of `AnimePeopleGenerator.cs`:
  - Passengers: 40% Man / 40% Woman / 10% Boy / 10% Girl (1:1 with `passengerIsChild`),
    independent uniform hair & outfit + Daywear bag, rare dyed hair (5% Woman, 1% Man,
    0% Boy/Girl across 6 shades), subtle individual proportions × `trainScaleForStorey()`.
  - Staff: 60% Man / 40% Woman (stable across city switches), 100% black hair, city +
    role uniform + hat-compressed hair.
- `animeCrowdAssets.ts` — pure binary parsers, GPU `DataTexture` pools (`HalfFloatType`
  clips, `RGBA16I` vertex pools, `RGBA16UI` index pools, `RGBA32I` part tables),
  lazy browser preloading, and single-active-tier disposal on Model Detail switches.
- `animeCrowdMaterial.ts` — Three.js WebGL2 `MeshBasicMaterial` + `onBeforeCompile`
  port of `StationAnimePerson.shader` (50-bone GPU skinning, Y-up → Z-up `(z, x, y)`
  proper rotation, world-space cel shading, `DoubleSide` + `gl_FrontFacing` normal flip,
  hairline-safe 6-shade hair dyeing, seated skirt drape, upper-body walking gesture
  blending, `uStaffWorkTime`, and section cutaway clipping).
- `CrowdSystem.ts`, `stationStaffView.ts`, `TrainSystem.ts` — 3-draw O(1) instanced
  passengers (`outfits`, `hairs`, `bags`), modular instanced staff (`body + hair`),
  and modular anime train drivers.

## Validation

```powershell
node --test game/test/passenger-*.test.mjs game/test/station-staff.test.mjs game/test/capture-passengers.test.mjs
npm --prefix game run typecheck
npm --prefix game run build
```
