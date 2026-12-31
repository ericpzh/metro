---
name: metro-unity
description: Work on the Station Designer Unity 6 URP C# runtime (unity/Assets/StationDesigner/), assemblies, live Editor workflows (metro-editor.ps1), isolated batch and Windows .exe builds (metro-unity.ps1), EditMode/PlayMode tests, and tools/unity-parity/ oracles. Route bridge/WebView2/Windows packaging to metro-unity-ui and asset/LOD baking to metro-unity-assets.
---

# Station Designer Unity 6 URP Runtime (`metro-unity`)

C# runtime, Editor automation, test suites, and TypeScript parity oracles for the
Station Designer Unity 6 URP port under `unity/` and `tools/unity-parity/`.
`GAME-SPEC.md` and `game/src/` remain the behavioral oracle.

## Routing and References

| Scope | Destination |
| --- | --- |
| Assemblies, C# file map, coordinates, sim parity, audio & `tools/unity-parity/` | [references/architecture.md](references/architecture.md) |
| Load-bearing C# runtime contracts (coordinates, walk mode, staff, hide-walls, delete sweep, hover scan, wall lights, floor-mark arrows) | [references/runtime-contracts.md](references/runtime-contracts.md) |
| Anime animation contacts, stair/escalator IK, exploded-view tray offsets & motion review reel | [references/anime-contacts.md](references/anime-contacts.md) |
| Compile gate, `metro-editor.ps1`, `metro-unity.ps1`, Windows `.exe`, tests & `.gitignore` | [references/workflows.md](references/workflows.md) |
| Retained incremental edits, cell meshing, pointer picking, previews, visibility & cutaway | [references/rendering-and-edits.md](references/rendering-and-edits.md) |
| Finish shading/relief, fixture/glass reflections, glazing, skybox, exploded view, 4-tier LODs, FSR 1.0 & GPU instancing | [references/shading-lighting-lod-fsr.md](references/shading-lighting-lod-fsr.md) |
| Shared React UI (`game/src/unity-ui/`), Bridge v2, WebView2, Windows `.exe`/MSIX packaging & `unity/tests/` | [metro-unity-ui](../metro-unity-ui/SKILL.md) |
| Steam Windows x64 depot, Steamworks SDK 1.65 & SteamCMD deploys | [metro-unity-steam](../metro-unity-steam/SKILL.md) |
| Three.js/GLB conversion (`tools/unity-assets/`), finishes, anime people baker & 4-tier prefabs | [metro-unity-assets](../metro-unity-assets/SKILL.md) |
| Unity performance invariants, Tianhe edit latency matrix & LOD inventory | [perf-unity.md](../metro-repo/references/perf-unity.md), [perf-tianhe-object-latency.md](../metro-repo/references/perf-tianhe-object-latency.md), [unity-model-lod-inventory.md](../metro-unity-assets/references/unity-model-lod-inventory.md) |
| TypeScript behavioral reference (`game/src/` sim, build, render) | [metro-game](../metro-game/SKILL.md), [metro-game-sim](../metro-game-sim/SKILL.md), [metro-game-render](../metro-game-render/SKILL.md) |

## Pinned Toolchain

Pinned in `unity/ProjectSettings/ProjectVersion.txt`, `unity/Packages/manifest.json`,
and `unity/scripts/node-version.txt`:

- **Unity Editor:** `6000.6.12f1 (ab2f669eaf9f)` (`METRO_UNITY_EDITOR` overrides Unity Hub path).
- **Key Unity packages:** `com.unity.render-pipelines.universal@17.6.0`,
  `com.unity.inputsystem@1.20.1`, `com.unity.ugui@2.6.0`,
  `com.unity.cloud.gltfast@6.19.0`, `com.unity.nuget.newtonsoft-json@3.2.1`,
  `com.unity.pipeline@1.0.0`, `com.unity.test-framework@1.8.0`.
- **Host tools:** Node `24.15.0`, `.NET 10 SDK` (`check-unity-compile.ps1`, `MetroEditorWebView.csproj`),
  Microsoft Edge WebView2 Runtime, and the `unity` CLI on `PATH`.

## Execution Loops at a Glance

Choose the lightest loop that proves the layer you changed (details in [references/workflows.md](references/workflows.md)):

```powershell
# 1. Engine-free C# compile gate (~2-4 s; builds CheckCore, CheckUnity, CheckEditor, CheckTests)
powershell -NoProfile -ExecutionPolicy Bypass -File tools/unity-parity/check-unity-compile.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tools/unity-parity/check-unity-compile.ps1 -OutSuffix -tag

# 2. Live Unity Editor (requires unity/ open in Unity 6000.6.12f1 with Pipeline ready)
./unity/scripts/metro-editor.ps1 status
./unity/scripts/metro-editor.ps1 compile
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter StationModelLodTests
./unity/scripts/metro-editor.ps1 test -Mode PlayMode -TestFilter StationExplodedViewPlayTests
./unity/scripts/metro-editor.ps1 smoke -Demo zoo -NoRepeat
./unity/scripts/metro-editor.ps1 verify -TestFilter StationScenePickerTests -Demo zoo

# 3. Isolated batch & portable Windows .exe (never target a locked live Editor copy)
./unity/scripts/metro-unity.ps1 test -Mode EditMode -ProjectPath .preview/unity/<copy> -OutputDirectory .preview/unity/<out>
npm run test:unity                # Node contract & packaging tests (unity/tests/*.test.mjs)
npm run build:unity:windows       # isolated Win64 build + portable .preview/unity/StationDesigner.exe
npm run build:unity:msix          # isolated public Win64 build + Store-ready .preview/unity/StationDesigner-<ver>-x64.msix
npm run build:unity:steam         # isolated public Win64 build + unpacked steam/depot/
```

**Live Editor vs isolated batch rule:** Drive the open Editor on `unity/` only
through `unity/scripts/metro-editor.ps1` (and `unity ... command ... metro <cmd>`).
Keep `-batchmode` runs, Windows player builds, and unfiltered test sweeps in
`unity/scripts/metro-unity.ps1` against an isolated scratch copy under
`.preview/unity/`. Never delete `Library/PackageCache/com.unity.pipeline@*`.

## Assembly and Dependency Rules

Enforced by `.asmdef` files under `unity/Assets/StationDesigner/` and pinned by
`unity/tests/runtime-layering.test.mjs` and `check-unity-compile.ps1`:

| Assembly | Engine refs | Allowed references | Responsibility |
| --- | --- | --- | --- |
| `Metro.Sim` | Forbidden | None | Clock, RNG, walk graph & workspace, A* & sparse hierarchical routing, service/doors/trains/lifts, road traffic, statistics. |
| `Metro.Build` | Forbidden | `Metro.Sim` | Paged `StationDocument`, sharded `StationIndex`, module facts/footprints, cell/module/road/finish/sign/structure edit planners. |
| `Metro.Persistence` | Forbidden | `Metro.Sim`, `Metro.Build`, `Unity.Newtonsoft.Json` | Sole JSON boundary: `StationSaveV1`, `StationDocumentReader`, `StationLocalEdit`, surgical edits, repairs. |
| `Metro.View` | Allowed | `Metro.Sim`, `Metro.Build` | `StationCoordinates`, `ModulePlacement`, `StationVisibility`, `StationCellMesher`, exploded layout, rail/ramp geometry, catalogues. |
| `Metro.App` | Allowed | `Metro.Sim`, `Metro.Build`, `Metro.Persistence`, `Metro.View`, `Metro.Runtime`, `Unity.InputSystem`, `Unity.ugui`, `Unity.RenderPipelines.Universal.Runtime` | `StationGameHost`, `StationLoadCoordinator`, `StationWorldView`, tools/picker/preview, sky/section/exploded/LOD/FSR, family views & displays. |
| `Metro.Runtime` | Allowed | `Unity.ugui` | Bootstrap & feasibility helpers (`Assets/StationDesigner/Scripts/`). |
| `Assembly-CSharp-Editor` | Editor-only | All runtime + `Unity.Pipeline` + `glTFast` | Scene/catalogue/LOD builders, `BuildWindows`, `ImportAssets`, live Editor `metro` CLI commands (`Assets/StationDesigner/Editor/`). |
| `Metro.EditModeTests` / `Metro.PlayModeTests` | Test-only | Runtime + `Unity.ugui` + `Newtonsoft.Json.dll` + NUnit | Deterministic EditMode oracle/parity suites and PlayMode viewer/lifecycle suites (`Assets/StationDesigner/Tests/`). |

Keep `UnityEngine` out of `Metro.Sim`, `Metro.Build`, and `Metro.Persistence`,
and keep `Newtonsoft.Json` out of `Metro.Sim`, `Metro.Build`, and `Metro.View`.

## Verification Checklist

1. Ensure every new tracked file under `unity/Assets/` has a paired `.meta` file
   (`node tools/unity-assets/ensure-meta.mjs` also enforces 2D `TextureImporter`
   blocks on images).
2. Run `tools/unity-parity/check-unity-compile.ps1` (use `-OutSuffix <tag>` for
   parallel runs) and `npm run test:unity`.
3. Run the owning EditMode/PlayMode tests (`-TestFilter <SingleFixtureOrMethod>`)
   and `smoke` via `metro-editor.ps1` (or `metro-unity.ps1` on a scratch copy;
   pass `-Graphics` for GPU/pixel tests like `StationHighlightRetentionTests`).
4. When touching shared bridge, React UI, or desktop overlay code, run the
   verification steps in [metro-unity-ui](../metro-unity-ui/SKILL.md#verification-checklist).
5. **Always rebuild the portable Windows `.exe`** (`npm run build:unity:windows` →
   `.preview/unity/StationDesigner.exe`) after Unity runtime, UI, or player fixes,
   and smoke-verify IL2CPP Release behaviour (e.g., via `-metroVideoPort`) when
   touching hot pose/frame paths — MSVC `14.51` IL2CPP Win64 Release can miscompile
   field forwarding out of large by-value structs (isolated behind
   `[MethodImpl(MethodImplOptions.NoInlining)]` scalar `ApplyPose`) while Mono Editor tests pass.
6. Keep scratch projects, captures, and build outputs inside `.preview/unity/`.
