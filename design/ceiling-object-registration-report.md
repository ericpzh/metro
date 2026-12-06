# Ceiling-object registration & save-location audit

Date: 2026-12-05
Scope: Web `game/src/sim` + Unity `Runtime/Build` ceiling collision, render and save/load
Data: `C:\Users\ericp\Downloads\坦尾.metro.json`, plus the bundled Tanwei/Tianhe/Zoo demos

## Short answer

Yes — ceiling objects are **not registered consistently**, and the inconsistency is
larger than the one light from the original report.

There are three different things being treated as "the location" of a ceiling object:

1. the saved `z` (the anchor cell),
2. the `ceilingAnchored` flag,
3. the real underside the renderer resolves from the grid.

Rendering mostly uses **(3)**. Collision, occupancy and some views use **(1) or (2)**.
When those disagree, a ceiling object reserves the wrong storey, is drawn somewhere
else, or leaves an invisible occupied cell at its old anchor.

The recently added light/vent fix closes this for **lights and vents only**. Signs,
clocks, TVs, CCTV and monitors still use the saved flag for their collision box.

## What counts as a ceiling object

`isCeilingHung` (`game/src/sim/placement.ts:980`) covers:

- hanging `sign` (`cfg.mount` = `ceiling`)
- `clock`, digital/countdown clocks
- `tv`, `tv-double`
- `cctv` / `cctv-ptz` / `cctv-dome` (not post)
- ceiling `monitor`
- `light` / `vent`
- roof-mounted hangers (`hanger`, `hanger-roof`)

All of their models resolve the real ceiling through `hangCeilingLocal`
(`placement.ts:1225`), which checks the top block, then the nearest slab/track
underside, then a fallback. Rendering is therefore usually right even when the
save is stale.

## How the save is currently written

Two conventions coexist in real files:

- **Ceiling-cell convention**: `z = ceilingCell - 1`, and `ceilingAnchored = true`
  when the ceiling is exactly `z + 1`. This is what `hungCeilingAim`
  (`placement.ts:1152`) writes when it can see a ceiling at placement time.
- **Floor/anchor convention**: `z` stays at the floor or pointer cell, usually with
  `ceilingAnchored = false`. This happens when the object was placed before the
  slab above it existed, or in an older save. It is never re-anchored when the
  ceiling is built later.

Because `ceilingAnchored` is only set at placement/move time
(`EquipmentTool.ts:1234`, `placement.ts:2869`, Unity
`StationEditPlanning.cs:1141/1426`), and is not recomputed on load or on cell edits,
it is a snapshot of the support at that moment — not a fact about the current grid.

## Audit of the current 坦尾 save

435 modules are `isCeilingHung` (excluding the 5 hanger roofs below is the cleaner
reading). Categories:

| Group | Count | Saved `z` correct? | Flag consistent? | Collision today |
|---|---:|---|---|---|
| `ok-anchored` (flag true, block at `z+1`) | 255 | yes | yes | hangs below ceiling |
| `stale-flag` (block at `z+1`, flag false) | 142 | yes | **no** | mixed |
| `z-below-ceiling` (real mount 4–5 m above saved `z`) | 13 | **no** | no | wrong / phantom anchor |
| `no solid ceiling` (supported by hanger/roof) | 25 | n/a | no | nominal/flag box |

Breakdown of the 142 stale-flag records:

- **116 lights/vents** (`light/circular` 12, `light/rectangular` 104). Their saved
  `z` is the cell under the real slab, so they are located correctly, and the new
  `ceilingFittingWorldZ` / `blockEnvelope` path now gives them the real ceiling in
  collision. The saved flag is still false, but no longer changes their box.
- **26 other ceiling objects** — 17 hanging signs, 3 clocks, 2 TVs, 4 CCTV. These
  still use the flag in `flatEnvelope` and therefore reserve the **storey above**
  the ceiling instead of the room below it.

The 13 `z-below-ceiling` records are 5 hanging signs and 8 CCTV. They were left at
their placement-time floor/anchor cell; the slab above was built later. Rendering
still hangs them near the real ceiling, but collision and occupancy still use the
old anchor.

## Concrete reproductions from the save

- `sign-ceiling-587` at `(14,-15,5)`, flag `false`, real mount `z=6`.
  Current envelope: `6.00..10.00`. It refuses cells `6..9` as `equipment` — the
  storey **above** its ceiling — while the room below the board is not reserved.
  The same pattern appears on `clock-584`, `tv-587/589`, `cctv-ptz-592`,
  `sign-ceiling-591/603/605/606`, and every other stale-flag sign/clock/TV/CCTV.

- `sign-ceiling-582` at `(21,-2,1)`, flag `false`, real mount `z=6`.
  Its envelope is `2..6`, but the saved anchor cell `(21,-2,1)` is still added by
  `occupyingCells` (`placement.ts:1619`). `blockReason(..., 21, -2, 1)` returns
  `equipment` with **no blocker** from `equipmentBlockingCell`. That is an invisible
  occupied floor cell for a sign hanging five metres above it.

- 63 ceiling objects have this phantom-anchor shape: the saved `z` cell is reserved
  but lies outside the object's own envelope. This includes the 13
  `z-below-ceiling` records, the 20 signs/TVs/CCTV under hanger roofs, the 26 stale
  non-light records, and the 5 hanger roofs themselves.

- The originally reported light at `(50,1,10)` is no longer in the current copy of
  the save, and `(50,1,14)` is now solid. The pattern is still easy to reproduce on
  another stale-flag record, e.g. `light-circular-1884` at `(61,-3,10)` now has
  envelope `10.92..11`, so `(61,-3,14)` is free; before the light/vent fix it was
  reserved.

## The inverse stale case (not in this save, but in shipped demos)

`ceilingAnchored = true` with no block at `z + 1` but a real ceiling higher up also
exists. Because `hangCeilingLocal` returns `0` immediately for an anchored piece,
the renderer hangs it at the old `z + 1`, not at the real slab.

- Tianhe demo: 8 records at `z=-12` with the real mount at `z=-6`
  (`cctv-3628/3633`, `light-rectangular-3643/3644/3648/3658`,
  `light-circular-3668/3670`). They are drawn and reserved at `-11`, five metres
  below the actual ceiling.
- Zoo demo: `cctv-334` at `(117,3,-20)` (mount `-15`), and
  `monitor-ceiling-729/730` at `(16,1,-15)` / `(118,1,-20)`.

This shows the flag can be stale in **both** directions. It is not safe to treat it
as a source of truth for collision or persistence.

## Root causes, by file

### Web

- `placement.ts:361` — all non-light/vent ceiling-hung pieces with
  `ceilingAnchored` reserve `z0 - 3 .. z0`; without the flag they fall through to
  their ordinary box, which for hanging signs is `z0 .. z0 + 4` (the storey above).
  The flag therefore decides which side of the ceiling is reserved.
- `placement.ts:1596` / `1619` — `moduleBlockedCells` always adds
  `occupyingCells(m)` at the saved `z`, even when the ceiling object's body is
  elsewhere. This is what creates invisible occupied floor cells.
- `placement.ts:339` / `1590` — the new light/vent `ceilingFittingWorldZ` and
  `blockEnvelope` are the right shape, but only light/vent use them.
- `placement.ts:1225` / `1432` — `hangCeilingLocal` and `ceilingMountHeight` are the
  render-side truth. They handle solids, track decks, ground, hangers and the
  storey fallback, but are not the collision envelope for signs/TVs/clocks/CCTV.
- `build/model/State.ts:130` — load path does not re-derive `ceilingAnchored` or
  re-anchor `z`.

### Unity

The same split exists:

- `StationFootprints.TryClearance(m, index, ...)` special-cases only `light` and
  `vent` (`StationFootprints.cs:829–841`). Other ceiling-hung types fall through
  to the flag branch at `:911`.
- `StationFootprints.TryClearance(m)` without an index still uses
  `m.CeilingAnchored ? z+1 : z+5` for light/vent (`:945/:950`).
- `StationCellEditPlanning` and `StationEditPlanning` call the index-aware overload,
  but only light/vent benefit from it.
- `StationCeilingMounts.Resolve` (`:296–321`) uses the real support for rendering,
  so Unity has the same render-vs-collision divergence.
- `ModuleFactsReader.cs:34` reads the flag verbatim; nothing reconciles it on load.

## Why it feels like "ceiling objects are saved in the wrong place"

1. **Any consumer of the clearance box** — a stale sign at `z=5` is drawn just
   under the `z=6` ceiling, but its collision box is `6..10`; anything reasoning
   from the box treats it as belonging to the storey above. (Unity's storey-band
   view reads the anchor `z`, so it currently avoids this particular consequence,
   but the collision box still disagrees with the drawing.)
2. **Invisible block refusals** — `occupyingCells` reserves the saved `z` even when
   the object hangs elsewhere. The block tool says `equipment` with no visible
   blocker (the `sign-ceiling-582` case).
3. **Two `z` meanings** — sometimes `z` is the cell under the ceiling, sometimes a
   floor/anchor cell. Any consumer that reads `z` directly (demo capture floor
   selection, diagnostics, older save tooling) gets different answers for the same
   kind of object.
4. **The flag lies after edits** — building a slab over a placed object leaves
   `ceilingAnchored` false; deleting the slab under an anchored object leaves it
   true. Neither is repaired.

## What is already fixed

The light/vent collision envelope now reads the real grid support through
`ceilingFittingWorldZ` / `blockEnvelope`, and the Unity overload mirrors it for
light/vent. Regression coverage exists in
`game/test/ceiling-fitting-clearance.test.mjs` and the EditMode ceiling-light test.
That fixes the originally reported “light reserves the cell 4 m above it” case, but
not the other ceiling families.

## Recommended fix (report only — nothing changed here)

1. **Introduce one ceiling-mount resolver** used by render, collision, support
   checks and load migration, returning the world mount and a flag derived from it.
   `hangCeilingLocal` / `ceilingMountHeight` already contain most of the rule; the
   missing part is hanger handling in one place.
2. **Use it for every `isCeilingHung` family**, not just light/vent, in both
   `flatEnvelope` and `StationFootprints.TryClearance`.
3. **Stop `occupyingCells` from adding the raw `z` for hung pieces**, or derive the
   occupied cell from the resolved body/column. A ceiling object should not reserve
   an anchor cell its body never touches.
4. **Make the save canonical**: either re-anchor `z` to the resolved mount cell on
   load and after cell edits, or explicitly document `z` as an aim anchor and never
   use it for collision/occupancy. The first is safer for external tooling, but
   needs a migration and a decision about hanger supports and render-only
   suspended ceilings.
5. **Recompute or drop `ceilingAnchored` on cell edits** (build/erase/move of a slab)
   or treat it as a legacy hint only. Add tests for:
   - stale false + top block → reserves below, not above;
   - stale true + higher slab → follows the higher slab;
   - saved `z` below the ceiling → no phantom anchor cell.

Open question for the canonical-save option: explicit `suspended-ceiling` /
`opening-ceiling` plates and hanger beams are not always ordinary solid cells, so a
pure `topBlockOver(cells)` migration would drop valid anchors. The resolver must be
the same one the renderer uses before any migration rewrites `z` or the flag.

## Verification status

- JS audit scripts and the existing `ceiling-fitting-clearance.test.mjs` reproduce
  and cover the light/vent case.
- A filtered Unity EditMode run could not be started because the live Editor holds
  the project lock; no Unity test result is claimed for the broader ceiling families.
