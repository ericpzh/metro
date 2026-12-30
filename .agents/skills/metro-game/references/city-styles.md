# City Styles: Contracts and Verification

`game/src/sim/cityStyles.ts` defines twelve station-wide visual identities:
`CITY_STYLE_IDS = ['guangzhou', 'shenzhen', 'shanghai', 'beijing', 'chengdu',
'chongqing', 'wuhan', 'nanjing', 'tianjin', 'hangzhou', 'xian', 'zhengzhou']`
(with `REFERENCE_CITY_STYLES = ['tianjin', 'hangzhou', 'xian', 'zhengzhou']`
and `DEFAULT_CITY_STYLE = 'guangzhou'`).

## Save Schema, Defaults, and Preserved Data

- **Wire vs internal fields:** `persistence/save.ts` writes top-level `city` on
  `serialize()` and normalizes `d.city ?? d.cityStyle` on `parse()`. Missing or
  unknown values default to `guangzhou`. Internal state uses `StationState.cityStyle`
  and `StationData.cityStyle` (the three shipped `StationData` demo JSON files under
  `game/src/data/` set `"cityStyle": "guangzhou"`).
- **Non-destructive city switches:** Switching city via `CityStyleSelect` commits one
  undoable presentation edit (`StationSlice.setCityStyle`). Existing line colours and
  existing exit identifiers are never rewritten; city defaults apply only to newly
  created lines and newly placed exits.
- **New-line palettes (`lineColourFor`, `cityLineColourPresets`):** Pass the station's `cityStyle` to
  the line factory when the player adds a line. Tables cover
  in-service, planned, branch, suburban, airport, and tram identifiers with both
  English keys and full Chinese aliases where defined in `sim/cityStyles.ts`.
  `cityLineColourPresets(city)` deduplicates the active city's table (preserving order and
  grouped aliases) to populate the predefined swatches inside `LineColourPicker`.
- **New-exit naming (`build/model/Equipment.ts` `nextExitName`, Unity `StationModuleFamilies.NextExitName`):**
  - Unified across all cities and all four exit types (`有盖`, `无盖`, `地面` doorway, `虚拟`):
    the next available bare letter `A`–`Z` starting from `A` via `nextExitLetter` / `NextExitLetter`
    (reusing freed gaps, still recognizing existing suffixed names like `A口` / `E1口` and legacy
    `Exit A` prefixes, and falling back to `未命名口` only when all 26 letters are taken).

## Shared Rendering, Artwork, and Presentation Invalidation

- **Presentation-only fast path:** City switches travel through `sim/populationEdit.ts`
  and `SceneRenderer.updatePopulationData`, preserving chunks, walking topology, and
  transient preview state without chunk remeshes or raycasts.
- **Staff uniforms:** `render/staffUniformCatalogue.ts` defines one outfit per role and city.
  Existing station staff and cab drivers update the passenger material's uniform values when
  the city changes, preserving assignments, poses, and prepared geometry.
- **Shell rebuild vs artwork repaint (`ModuleSystem.repaintPresentation`):**
  - Covered entrance roots tag `userData.exitCityStyle`; guidepost and virtual-exit
    roots tag `userData.guideCityStyle`; exit headers tag `userData.exitHeaderScale`
    (`render/exitHeaderResolution.ts`: `4×` native resolution capped at `4096 px`
    width for `chengdu`, `chongqing`, `wuhan`, `nanjing`, and
    `REFERENCE_CITY_STYLES`, and `1×` for others; `exitPlateLayout` scales width
    and height uniformly to each plate's physical aspect); full/half PSD roots tag
    `userData.psdCityStyle` (`psdStyleFor(cityStyle)`); TVM roots tag
    `userData.tvmCityStyle` + `userData.tvmLineHex`; gate roots tag
    `userData.gateCityStyle` + `userData.gateLineHex`; bus stop roots tag
    `userData.busstopCityStyle` (`busstopStyleFor(cityStyle)`).
  - `ModuleSystem.repaintPresentation` skips in-place `repaintArtwork` and rebuilds
    the module root whenever any of those tags disagrees with the active city (or
    active primary line hex for line-coupled TVMs/gates), while retaining all
    unaffected equipment. This is mandatory for any module that registers
    `bindArtworkTexture` **and** changes 3D child geometry across cities (e.g.
    Chongqing's PSD door-number badges, covered entrance shells, or city bus stops);
    otherwise `repaintArtwork` would re-add the stale 3D root to `retained`.
  - `presentationEdit.ts` (`presentationKeepIds`) replaces `sign` when
    `signStyleFor(before) !== signStyleFor(after)`, `tv` when
    `tvStyleFor(before) !== tvStyleFor(after)`, `platform-edge` when
    `psdStyleFor(before) !== psdStyleFor(after)`, `tvm` when
    `tvmStyleFor(before) !== tvmStyleFor(after)` (or when the station's primary line
    colour `lines[0]` changes on a line-coupled TVM city), `gate` when
    `gateStyleFor(before) !== gateStyleFor(after)` (or when `lines[0]` changes on a
    line-coupled gate city/variant), and `busstop` when
    `busstopStyleFor(before) !== busstopStyleFor(after)`.
  - Virtual exits participate in presentation invalidation alongside decor guideposts.
- **Train branding & retained consists:**
  - `render/cityBranding.ts` owns `drawMetroMark`, `drawCityTrainAtlas`,
    `refreshCityTrainMark`, and `refreshNanjingTrainMark` (suppressing no-op texture
    uploads).
  - `render/trainMarkAtlas.ts` maps a shared 3-slot `384 × 150` nose decal texture
    (slot 0: Guangzhou/Shenzhen/Shanghai/Wuhan plus Tianjin/Hangzhou/Xi'an/Zhengzhou,
    with Shanghai/Wuhan and `REFERENCE_CITY_STYLES` fitted inside the `128 px` slot;
    slot 1: Beijing calligraphy; slot 2: Chengdu). All slots remain in prepared cab
    geometry so switching city repaints the retained atlas in place without
    rebuilding live or parked trains. Empty pixels discard via `alphaTest` before
    depth writes. Unity additionally ships pre-flipped `384 × 150` PNGs for
    `REFERENCE_CITY_STYLES` under `Resources/CityTrainMarks/` (exported by
    `tools/unity-assets/export-city-train-marks.mjs`) so `TrainLiveryBinder` displays
    their emblems immediately without waiting on WebView.
  - Chongqing uses a per-consist retained `512 × 128` badge texture
    (`render/chongqingTrainMark.ts`) driven by the 1-based document line index packed
    into bits 3+ of the 10-float train pose flags (`sim/trainFlags.ts`), because line
    colour alone does not uniquely identify a line.
  - Nanjing clears all three nose-atlas slots and paints a separate scene-owned
    `256 px` cab-side texture (`render/models/pieces/NanjingTrainMark.ts` +
    `StreamlinedCab.ts`).
- **Lazy city network maps:** `render/lineMapCity.ts` (`cityLineMapSlug`,
  `cityLineMapSuffix`), `render/lineMapArt.ts`, and `render/cityLineMapCache.ts`
  decode only the requested city's poster, coalesce concurrent requests, suppress
  callbacks after disposal, and store separate textures/materials per city. Include
  city in `PlateSystem` map-cache keys and fit every poster whole at its native aspect
  ratio without cropping or stretching.
- **Shared simulation footprints:** Decorative city elements (projecting entrance
  signs, roof signs, pylons, fitted canopy glazing) never alter simulation footprints,
  walking openings, or collision rules. Ground guideposts and virtual exits remain
  separate modules, never attached to head-houses.

## Top-Bar Selector and Cached Menu Thumbnails

- **Top-bar popover (`app/windows/topbar/CityStyleSelect.tsx`):** Sits beside Example
  Stations and opens a native `popover="auto"` grid of `84 px` square tiles, at most
  four columns wide (`gridTemplateColumns: repeat(min(4, count), 84px)`), wrapping to
  multiple rows. Measure the rendered popover width when clamping left position so
  inherited demo-menu width does not override content sizing. Scope theme styling to
  `blueprint`, `site`, and `studio` selectors.
- **Pre-rendered LHS PNGs (`game/public/module-thumbnails/`):** Menu thumbnails are
  checked-in `132 × 132` PNGs, never startup WebGL renders. `moduleThumbnailAssets.ts`
  routes `exit`, `exit-*`, `guidepost`, `linemap-*`, `tvm`, `gate`, `gate-new`,
  `busstop-short`, and `busstop-long` (19 assets per non-Guangzhou city) to
  `module-thumbnails/<city>/<id>.png`.
  `TileGrid` and `VariantMenu` subscribe to `station.cityStyle`.
- **Regeneration workflow (`tools/render-menu-thumbnails.mjs`):**
  1. `npm --prefix game run build`
  2. `node tools/render-menu-thumbnails.mjs` (set `MENU_CITY=<id>` to regenerate one
     city without touching `index.json` or other cities, or set
     `MENU_IDS=tvm,gate,gate-new` to refresh only specific city-scoped PNGs across
     non-Guangzhou cities while preserving `index.json` and Guangzhou base PNGs)
  3. `npm --prefix game run build`
  `app/moduleThumbnails.ts` builds city fixtures on a synthetic station completely
  isolated from committed documents.

## Per-City Model, Branding, and Map Contracts

| City | Branding / Contours | Canopy, Header & Guidepost | Train Mark | Line Map (`src/assets/linemaps/`) | Browser Checker |
| --- | --- | --- | --- | --- | --- |
| **Guangzhou** (`guangzhou`) | `cityBranding.ts` (red stylised ram mark) | Default `ExitModel.ts`, `StreetDecorModel.ts` | Nose atlas slot 0 | `network-map.jpg` (`2000×1998`) | `tools/check-city-styles.mjs` |
| **Shenzhen** (`shenzhen`) | `cityBranding.ts` (green symmetric emblem) | `ShenzhenExitCanopy.ts` (curved charcoal shell, ribbed soffit and right Metro sign), `ShenzhenGuidepost.ts` (green lollipop and Metro panel) | Nose atlas slot 0 | `shenzhen-map.jpg` (`1200×1200`) | `tools/check-city-styles.mjs` |
| **Shanghai** (`shanghai`) | `cityBranding.ts` (red circular S/M mark) | `ShanghaiExitCanopy.ts`, `ShanghaiExitHeader.ts`, `ShanghaiGuidepost.ts` (lantern pylon) | Nose atlas slot 0 | `shanghai-map.png` (`2279×3189`, portrait frame) | `tools/check-shanghai-style.mjs` |
| **Beijing** (`beijing`) | `cityBranding.ts` (blue DC roundel) + `beijingTrainMark.ts` (white calligraphic 北京) | `BeijingExitCanopy.ts` (flat stainless canopy, diamond holes in High/Low), `BeijingExitHeader.ts` (1 shared texture for doorway + front/side roof signs), `BeijingGuidepost.ts` (square blue pylon with four DC emblems) | Nose atlas slot 1 (1.5× over headlamps) | `beijing-map.png` (`6564×6537`, lazy decode) | `tools/check-beijing-style.mjs` |
| **Chengdu** (`chengdu`) | `chengduBranding.ts` + `chengdu-contours.json` (`tools/trace-chengdu-branding.py`) | `ChengduExitCanopy.ts` (silver curved roof, green trim, inclined legs clipped with 4 mm joint gap), `ChengduExitHeader.ts` (4× fascia forward of columns), `ChengduGuidepost.ts` (equilateral `0.30 m` prism, 30°-rotated blue collar) | Nose atlas slot 2 (lower colour band; D draped on ring) | `chengdu-map.png` (`3000×3202`, lazy decode) | `tools/check-chengdu-style.mjs` |
| **Chongqing** (`chongqing`) | `chongqingBranding.ts` + `chongqing-contours.json` (`tools/trace-chongqing-branding.py`) | `ChongqingExitCanopy.ts` (silver curved roof, 3 sealed glass sides), `ChongqingExitHeader.ts` (cream 4× plate), `ChongqingGuidepost.ts` (dark shaft, silver ring, bowed green CRT box) | Per-consist `chongqingTrainMark.ts` (`512×128` CRT + line number in line colour) | `chongqing-map.png` (`2000×1833`, lazy decode) | `tools/check-chongqing-style.mjs` |
| **Wuhan** (`wuhan`) | `wuhanBranding.ts` + `wuhan-contours.json` (`tools/trace-wuhan-branding.py`) | `WuhanExitCanopy.ts` (folded silver roof, 3 sealed glass sides, retracted shutter), `WuhanExitHeader.ts` (navy 4× plate with letter+subscript exit), `WuhanGuidepost.ts` (closed square shaft & logo cube) | Nose atlas slot 0 (square gradient M inside 128 px slot) | `wuhan-map.png` (`2732×2731`, lazy decode) | `tools/check-wuhan-style.mjs` |
| **Nanjing** (`nanjing`) | `nanjingBranding.ts` + `nanjing-contours.json` (`tools/trace-nanjing-branding.py`) | `NanjingExitCanopy.ts` (descending curved rear roof, 3 sealed glass sides, 1.2 m side-labeled white columns), `NanjingRoofSign.ts` (raised blossom), `NanjingExitHeader.ts` (navy 4× plate), `NanjingGuidepost.ts` (white blade, blue crown) | Side-only `NanjingTrainMark.ts` + `StreamlinedCab.ts` (`256 px` texture; nose cleared) | `nanjing-map.png` (`1497×1618`, lazy decode) | `tools/check-nanjing-style.mjs` |
| **Tianjin** (`tianjin`) | `cityBranding.ts` + `reference-city-contours.json` (`#cb333b`) | `ReferenceCityWayfinding.ts` (brick piers, dark roof with metallic rim, roof emblem and column pictogram blade, framed dark 4× fascia with portal-train & bilingual badges, square crown-topped pylon) | Nose atlas slot 0 (128 px fit; Unity `Resources/CityTrainMarks/tianjin.png`) | `tianjin-map.jpg` (`700×1050`, lazy decode) | `tools/check-city-styles.mjs` |
| **Hangzhou** (`hangzhou`) | `cityBranding.ts` + `reference-city-contours.json` (`#e60012`) | `ReferenceCityWayfinding.ts` (sloped glass roof, rising rear stone wedge & diagonal sill, dark steel 4× fascia with boxed exit & bilingual badges, wide grey pylon with light crown) | Nose atlas slot 0 (128 px fit; Unity `Resources/CityTrainMarks/hangzhou.png`) | `hangzhou-map.jpg` (`1772×1403`, lazy decode) | `tools/check-city-styles.mjs` |
| **Xi'an** (`xian`) | `cityBranding.ts` + `reference-city-contours.json` (`#e5002b`) | `ReferenceCityWayfinding.ts` (sloped dark roof, curved crimson side ribbon and steel rear wall, crimson 4× fascia with crenelated emblem & white-tile badges, square slate pylon with crimson arch crown) | Nose atlas slot 0 (128 px fit; Unity `Resources/CityTrainMarks/xian.png`) | `xian-map.jpg` (`4096×2175`, lazy decode) | `tools/check-city-styles.mjs` |
| **Zhengzhou** (`zhengzhou`) | `cityBranding.ts` + `reference-city-contours.json` (`#c99a45`) | `ReferenceCityWayfinding.ts` (champagne cantilever over glazed walls, charcoal 4× fascia with portal-train and compact badges, square 4-face pylon with red edge trim) | Nose atlas slot 0 (128 px fit; Unity `Resources/CityTrainMarks/zhengzhou.png`) | `zhengzhou-map.jpg` (`2804×4096`, lazy decode) | `tools/check-city-styles.mjs` |

### Ground Exit and Guidepost Photo References

Each city uses one covered entrance and one street guidepost design. The photo numbers
refer to the `exit-*` and `guidepost-*` files in that city's folder under
`.preview/city-exit-guidepost-refs`.

| City | Covered entrance | Freestanding guidepost |
| --- | --- | --- |
| Guangzhou | 15 · Shuixi red outer portals and blue roof | 01 · Kengkou triangular red shaft and yellow arrow |
| Shenzhen | 03 · Xin'an Park curved charcoal shell with a ribbed underside | 05 · Classic green disc and green Metro panel |
| Shanghai | 01 · Zhaojiabang silver vault and red V braces | 02 · SJTU white logo lantern on a black mast |
| Beijing | 08 · Lingjing Hutong stainless shell with diamond glazing | 01 · Zhuxinzhuang square navy pillar and DC crown |
| Chengdu | 07 · Nanxun green-edged wing and raked jambs | 01 · Sancha dark blade and blue projecting fin |
| Chongqing | 15 · Lijia silver arch and full side glazing | 03 · Haitangxi green CRT shield in a silver ring |
| Wuhan | 01 · Tongji Hospital silver roof and full-width blue fascia | 01 · Optics Valley logo cube and line bands |
| Nanjing | 23 · Jiulonghunan angled silver wing and plum blossom | 01 · Dajiaochang white pylon with a plum-blossom crown |
| Tianjin | 16 · Meijiangdao brick piers and dark roof with a beacon | 01 · Jinzhonghe charcoal pillar with a square crown |
| Hangzhou | 04 · Daguan sloping glass wedge with stone cheeks | 02 · Xianghu broad grey directory post with a red emblem |
| Xi'an | 02 · Baoquanlu sloped canopy with a crimson side ribbon | 01 · Changninggong navy column and crimson crown |
| Zhengzhou | 17 · Dongzhao champagne cantilever and glazed side bays | 02 · Dongzhou slim square black pillar with red edging |

### City-Specific Geometry Guardrails

- **All 12 cities (sealed covered exit rear & column clearance):** Every city's
  covered head-house (`有盖`) must keep its rear (`EXIT_BACK_Y`) completely sealed
  from the plinth top (`z = 0`) to the roof/soffit underside across High, Balanced,
  and Low (guarded by `module-build.test.mjs` rear-seal and portal-column conflict
  tests). Re-export affected `city-exit-*.glb` models and rebuild Unity
  `Resources/ModelTiers/{High,Balanced,Low}/CityExit*.prefab` tiers whenever canopy
  geometry changes.
- **Shenzhen:** Entrance badges invalidate on line colour edits. Canopy glazing clears
  plinth/gasket/post volumes; intermediate mullions start at the plinth; side plinth
  ends at the front jamb; rear glass (`width - 0.38`) and corner mullions seal flush to
  the soffit without interpenetrating opaque frames.
- **Shanghai:** Rear seals with `shanghai-rear-plinth` (`z = 0..0.90`) between the
  rear corner mullions and an arched `shanghai-rear-glass` lunette following the exact
  `vaultZ(t)` barrel-vault profile across High, Balanced, and Low.
- **Beijing:** Keep `trainMark.alphaTest` discarding empty atlas pixels so unused
  overlapping slots never clip the white calligraphic lettering. Both High and Low
  canopy geometry must preserve the real diamond openings in the metal side panels,
  spanning floor (`z = 0`) to soffit (`EXIT_H - 0.03`) with flush diamond glazing.
- **Chengdu:** Silver roof and soffit stop inside the green trim without overlapping
  end-cap volumes. Side stone bases, green sills, and end glass clip against actual
  inclined column rear faces with a `4 mm` gap; rear seals with `chengdu-rear-plinth`
  (`0..0.50`), `chengdu-rear-sill` (`0.50..0.59`), and full-height `chengdu-rear-glass`
  to the roof underside across High/Balanced/Low; High and Low share the coarse roof
  profile with glazing/posts. The equilateral guidepost's black shaft stops at the
  30°-rotated blue collar, keeping both exposed collar caps in High and Low.
- **Chongqing:** Side and rear glass seal tightly to the sloped roof underside, column
  rear faces, and stone bases in both High and Low (only the street entrance opens).
  Guidepost housing ends, top, and bottom face outward; Low retains a closed box and
  open silver ring. Hanging signs and TVs use matte `darkSteel` suspension rods;
  full-height PSDs use neutral metallic bottom fascia trim (`#c5cbd3` / Unity
  `OpeningColour.Steel`) and square line-colour door-number badges (`psd-door-number`).
- **Wuhan:** Keep two horizontal white separators and three separate lower bars on the
  M mark. All three glass sides seal to roof and base in High/Low; side and rear stone
  bases stop at portal-column inner faces so Low (without collars) never Z-fights;
  guidepost cube and shaft retain all exterior faces in Low.
- **Nanjing:** Place column logo, station name, and outlined exit number on the wide
  outward side faces (`1.2 m` deep), not the narrow entrance front. Keep all four
  cab-side decals on A/B/C/L (between crew door/cab window and first passenger door)
  and on D's tapered black cab panel.
- **Reference cities (`tianjin`, `hangzhou`, `xian`, `zhengzhou`):** Share
  `ReferenceCityWayfinding.ts` canopies/headers/guideposts, `reference-city-contours.json`
  emblems, `4×` exit headers, and per-bay Unity prefabs (`CityExit<City><1..4>`,
  `CityGuidepost<City>` via `ImportCityWayfinding.cs`, plus `guideCityFace` in
  `exitFaceProvider.ts`). Side stone plinths stop at portal-column inner faces, side
  reveal beams inset `8 mm` (`style.column - 0.008`) to clear portal columns without
  coplanar Z-fighting, `hangzhou-rising-stone-end` starts at `z = 0` so Low retains a
  closed rear stone corner, and rear glass/steel tucks `2 mm` into the rear plinth.
  Re-export Unity's packaged `Resources/CityTrainMarks/*.png` with
  `node tools/unity-assets/export-city-train-marks.mjs` whenever their logos or
  colours change.

## City-Specific Wayfinding Signs, TVs (PIDS), PSD Panels, TVMs, Turnstiles, and Bus Stops

All **12 cities** (`CITY_STYLE_IDS`) ship distinct photo-verified **wayfinding signs
(`指示牌`)**, **platform TVs (PIDS)**, **PSD panels (`站台门`)**, **TVMs (`售票机`)**,
**turnstiles / fare gates (`闸机` — classic `gate` + modern `gate-new`)**, and
**street bus stops (`公交站` — `busstop-short` 4×2 m + `busstop-long` 8×2 m)** (unknown
or omitted save values default to `guangzhou`). **Every feature must stay in sync
across Web (Three.js + React) and Unity 6 URP. For changes limited to city
styling, keep the Guangzhou GLBs, prefabs and base thumbnails byte-identical.**

### 1. Wayfinding Signs (`指示牌`) & Per-Face Background Colours

- **Pure registry & contrast rules (`sim/signStyles.ts`, re-exported by `sim/sign.ts`):**
  - `CITY_SIGN_STYLES` maps all 12 `CityStyle` IDs (`signStyleFor(city)`) to distinct
    `defaultBg`, `lineStyle` (`'shield' | 'bar' | 'pillar' | 'outlined-pill' | 'square-num' | 'tall-rect' | 'circle-num'`),
    `arrowStyle` (`'filled' | 'chunky-filled' | 'chevron' | 'stout-chevron' | 'slender-chevron'`;
    Guangzhou uses `'chevron'` open 45° chevron arrows and open-chevron U-turns),
    `iconStyle` (`'plain' | 'framed' | 'outlined-square' | 'sharp-outlined' | 'light-tile'`),
    `exitStyle` (`'green-plate' | 'green-outlined' | 'green-deep' | 'green-full' | 'doorway' | 'yellow-text' | 'yellow-doorway-tile' | 'yellow-doorway-outline'`),
    `exitAccent`, `rodFinish` (`'steel'` for `guangzhou`/`beijing`/`nanjing`; `'darkSteel'`
    for the other 9 cities), frame colours (`innerFrame` for Hangzhou's double white
    border; silver bezel `#929ca6` for Xi'an), and city-tailored quick `presets`.
  - Per-face custom backgrounds live on optional `SignBoards.frontBg` / `backBg` and
    `SignModule.cfg.{frontBg,backBg}` (`undefined` = follow active city default; wall
    mounts always drop `backBg`). **Never emit `undefined` keys** onto settled
    `SignBoards` or `toolAdapter` JSON so existing `assert.deepEqual` and legacy save
    tests remain exact.
  - Contrast helpers (`resolveSignBg`, `normalizeSignBg`, `isLightSignBg`,
    `signInkForBg`, `signFrameForBg`, `signColourDistance`): luminance threshold `0.42`
    places white (`#f4f6f8`), exit yellow (`#f5cf1b`), and gold (`#f2a900`) on dark
    charcoal ink (`#1e2328`), while saturated mid-tone line grounds (e.g. Chongqing
    Line 6 pink `#f67599` or Line 4 orange `#dc8633`) take light ink (`#f4f7fa`).
- **2D Canvas & 3D Web rendering (`render/signFace.ts`, `SignModel.ts`, `PlateSystem.ts`):**
  - `drawSignPanel` reads `ctx.cityStyle` and `ctx.bg`. Guangzhou's `'shield'` badge
    uses contrast-aware ink (`isLightSignBg(shieldColour) ? SIGN_INK_DARK : '#ffffff'`),
    rendering numbered lines (`N号线` / `Line N`) as a two-column rounded line-colour
    shield — tall regular-weight numeral on the left paired with left-aligned `号线`
    over `Line N` on the right (or vertically centred `号线` when `english` is off) —
    and stacking named non-numbered lines (e.g. `广佛线` over `Guangfo Line`,
    `APM线` over `APM Line`, `佛山2号线` over `Foshan Line 2`, or any custom Chinese
    line name) with auto-generated Mandarin Pinyin via `sim/pinyin.ts`
    (`guangzhouLineEnglish`, using ICU `zh-CN-u-co-pinyin` + transit polyphone
    overrides; omitted when `english` is off or unassigned). When a custom
    ground clashes with a line badge, exit plate, or red `stop` ring
    (`signColourDistance < 0.24`), draw a contrast plaque/outline/disc backing. For
    non-Guangzhou named Chinese lines (e.g. `江跳线`), only stack an English sub-label
    when `signLineEnglish` yields Latin characters (`/[A-Za-z]/`). Unframed or
    outlined bitmap pictograms on custom grounds tint via cached offscreen
    `tintedIconArt`.
  - Keep existing `SIGN_SIZE`, `PANEL_MIN_H = 0.4`, and RCA 15 §2 promoted holder
    dimensions/clearances untouched so city switches never invalidate layouts.
  - `PlateSystem.signPlates` tracks `cityStyle`, `bg`, and `previewStamp`;
    `moduleDependencies.ts` (`signBoardsOnlyChange`) ignores `frontBg`/`backBg` so
    live background edits use the fast sign-only path; `moduleThumbnails.ts` keys
    sign thumbnails by `cityStyle` + `bg`.
- **Sign Editor UI (`app/windows/sign/*`, `styles.css`):**
  - `SignEditor`, `BinStrip`, `tileArt`, `palette`, `TextFields`, and `dragGhost` all
    forward `cityStyle` and per-face `bg` so editor previews match 3D plates pixel for
    pixel (`node tools/check-sign-preview.mjs`).
  - `SignBgPicker.tsx` uses a pure-DOM `popover="auto"` panel (never native
    `<input type="color">` or `<select>`, which WebView2 offscreen capture cannot see)
    with City Default reset, ground presets, station line chips, and HSV/hex controls
    reusing `lineColourUtils.ts` + `beginPointerDrag`. Pair `.signBgPopover` CSS rules
    alongside `.panel .lineColourPopover` across `blueprint`, `site`, and `studio`
    themes, and guard `SignEditor`'s `Escape` handler while `.signBgPopover:popover-open`.
- **Unity parity (`unity-ui/` + C#):**
  - Bridge: `signFaceProvider.ts` (`cityStyle`, `bg`), `signCommitAdapter.ts` (sends
    explicit `null` to reset a face to city default), `toolAdapter.ts` (`currentBoards`).
  - C#: `StationSignRepair.cs` (preserve validated `#rrggbb` `frontBg`/`backBg`),
    `StationSignEdits.cs` (`HasBg`/`Bg`/`NormalizeBg`), `StationEditPlanning.cs` &
    `StationModuleRuns.cs`, `StationPointerRouter.cs`, `StationPlacementPreview.cs`
    (include `index?.Document?.City` in ghost keys), `StationSignTextureCache.cs`
    (hash `CityStyle` + `Background` into `ContentKey` and emit in `FaceJson`), and
    `StationSignView.cs` (note C# uses `document.City`, not `document.CityStyle`;
    `DefaultBgHexForCity` tints unpainted placeholders to each city's resolved ground
    and `UsesDarkRods` applies `DarkSteel` vs `Steel` rods across all 12 cities).

### 2. Platform TVs / PIDS (`stationDisplay.ts`, `TvModel.ts`, Unity `StationTv*`)

- **Style selector & 4-bucket aperture geometry (`sim/cityStyles.ts` `tvStyleFor`, `render/stationDisplay.ts`):**
  - `tvPosterRectFor(cityStyle)` keeps the exact **`0.75 × 0.82`** content-window size
    for all 12 cities across 4 `(x, y)` buckets so Unity's promoted `tv` / `tv-double`
    GLBs switch layouts at runtime **without re-exporting GLBs**:
    - `TV_POSTER_RECT` (`x: 0.25, y: 0`): `guangzhou`, `shenzhen`, `beijing`, `nanjing`, `tianjin`, `xian`
    - `TV_POSTER_RECT_TOP_RIGHT` (`x: 0.25, y: 0.09`): `chengdu`, `wuhan`, `zhengzhou`
    - `TV_POSTER_RECT_CHONGQING` (`x: 0, y: 0`): `chongqing`
    - `TV_POSTER_RECT_TOP_LEFT` (`x: 0, y: 0.09`): `shanghai`, `hangzhou`
- **Web renderer (`stationDisplay.ts`, `TvModel.ts`, `PlateSystem.ts`, `moduleThumbnails.ts`):**
  - `drawStationDisplay(..., cityStyle)` renders the `960 × 540` city plate (never
    fabricate first/last train times or fake carriage percentages — crowding bars on
    `shenzhen`, `shanghai`, `tianjin`, `xian`, and `zhengzhou` draw schematic `1`–`6`
    car silhouettes; localize all copy in `sim/i18n/messages.ts`).
  - `TvModel.ts` positions `adWindow` from `tvPosterRectFor(ctx.data.cityStyle)` and
    uses `steel` rods for `guangzhou`/`nanjing` and `darkSteel` for the other 10 cities.
  - `PlateSystem` includes `normalizeCityStyle(data.cityStyle)` in `tvPlateStamp`,
    `setSimClock`'s `baseInk`, and `pendingTvPlates`; `makeTvPlate` repaints retained
    textures immediately when `!tvInk.has(id)` so paused city switches never keep stale
    plates.
- **Unity parity (`StationTvSchedule.cs`, `StationTvPlatePainter.cs`, `StationDisplayTvArtwork.cs`):**
  - `StationDisplayWords` (`StationTvSchedule.cs`) holds localized copy and per-city
    `WelcomeFor` / `BrandFor` tables for all 12 cities.
  - `StationTvPlatePainter` appends `|{city}|{accentHex}` to `PlateData.Key` for every
    non-Guangzhou city and owns **5 isolated pooled offscreen rigs** (`PainterRig`,
    `ChongqingPainterRig`, `RightVideoCityRig`, `TopBarRightVideoRig`,
    `TopBarLeftVideoRig`, all disposed in `DisposePool()`). **Critical isolation rule:**
    every pooled rig MUST sit at its own distinct world origin (`RigOrigin(slot) =
    PainterOrigin + slot * 4000f`) and keep its WorldSpace `CanvasObject` inactive
    except during its own `RenderCanvas(...)` call; otherwise active canvases on Layer
    31 overlap and bleed across city switches.
  - `StationDisplayTvArtwork` tracks `LastCity` in `RepaintPlate`/`StampFace` and
    repositions `face.Window.transform.localPosition` from `BaseWindowLocalPos` via
    `StationTvPlatePainter.WindowShiftFor(city)` (`Vector2` along `FrameRight *
    plateWidth` and `FrameUp * plateHeight`, tracked in `AppliedWindowShift`; only when
    `!ReferenceEquals(face.Window, face.Plate)`), handling lone `tv` and both sides of
    `tv-double` at every 90° rotation.

### 3. Platform Screen Door (PSD) Panels (`PsdHeader.ts`, `PsdModel.ts`, Unity `OpeningModuleViews.cs`)

- **Style selector & factual header data (`sim/cityStyles.ts` `psdStyleFor`, `PsdHeader.ts`):**
  - `psdStyleFor` resolves all 12 cities (`CityPsdStyle = CityStyle`). `psdHeaderInfo`
    exposes `lineName`, `lineNumber` (`signLineNumber`), and factual `stationCode`
    (only when `stationName` appears in `line.stations`; never invent station names or
    numbers).
  - `drawPsdHeader(..., cityStyle)` draws `1024 × 256` `route` and `station` panels
    (and paired `2048 × 256` half-height `sticker` panels):
    - Leave the lower-centre of `station` panels (`x ∈ [420..604], y ∈ [170..256]`)
      clear for the 3D oval amber indicator lamp (`psd-station-light`).
    - When drawing circular badges (e.g. Chongqing's station roundel, Hangzhou's
      companion ring/arrow roundel, or Nanjing's circle badge) on the `4:1` canvas
      mapped to a `~3.3:1` physical doorway header, compensate horizontal radius
      (`ellipse` with fallback to `arc` for Node stubs) so it projects as a true circle.
- **Web 3D model & invalidation (`PsdModel.ts`, `ModuleSystem.ts`, `presentationEdit.ts`):**
  - Pass `ctx.data.cityStyle` into both initial `drawPsdHeader` calls and
    `bindArtworkTexture` callbacks; keep `psd-line-colour-band`'s part name and bounds
    stable (`#c5cbd3` metallic for `chongqing`/`shanghai`, `#c4c7cb` for `chengdu`,
    `#273a4b` gunmetal for `xian`, and live `lineHex` for the other 8 cities).
  - Tag `g.userData.psdCityStyle = psdStyleFor(cityStyle)` and guard
    `ModuleSystem.repaintPresentation` so live city switches rebuild 3D PSD extras
    (`psd-door-number` badges: `shenzhen` blue `N车` pill, `shanghai` ringed white
    medallion, `beijing` navy white-ringed circle, `chengdu` charcoal/yellow square,
    `chongqing` line-colour square, `nanjing` white/black `PSD` plaque, `xian` dark
    white-ringed circle; none on `guangzhou`, `wuhan`, `tianjin`, `hangzhou`,
    `zhengzhou`) cleanly in both directions.
- **Unity parity (`OpeningModuleViews.cs`, `PsdHeaderArtwork.cs`, `psdHeaderProvider.ts`):**
  - `OpeningRequest` and `PsdHeaderPlan` carry `CityStyle`, `LineName`, and
    `StationCode` (included in `PsdHeaderPlan.ContentKey` so city switches invalidate
    cached header textures); `OpeningModuleViews.PsdBottomTrimSlot` maps
    `chongqing`/`shanghai`/`chengdu` to `OpeningColour.Steel`, `xian` to
    `OpeningColour.Black`, and the remaining 8 cities to `paint.LineColourSlot`.
    Full-height `psd-end` returns resolve their line colour from their corner
    `platform-edge` (falling back to `index.Lines[0]`), emit both
    `psd-line-colour-band` and a trimmed `FixedBand` vinyl decal slot, and
    `OpeningModuleViews.PsdHeaderKey` keys vinyl decals by `cityStyle` (plus
    `colour` for `FixedBand`) so city switches and multi-line stations never collide.
  - `PsdHeaderArtwork.PanelJson` emits `cityStyle`, `lineName`, and `stationCode`;
    `psdHeaderProvider.ts` parses and forwards them to the shared `drawPsdHeader`.

### 4. TVMs (`售票机`) & Turnstiles / Fare Gates (`闸机`)

- **Pure registry & primary-line coupling (`sim/cityStyles.ts`, `sim/concourseEquipmentStyles.ts`):**
  - `tvmStyleFor(city)` and `gateStyleFor(city)` resolve all 12 cities (`CityTvmStyle`,
    `CityGateStyle`). `concourseEquipmentStyles.ts` (Three-free) defines
    `CITY_TVM_STYLES`, `CITY_GATE_STYLES` (`old` classic + `new` modern variants),
    `primaryStationLineHex(data)` (`lines[0].colour` fallback to city default),
    `tvmUsesPrimaryLine`, `resolveTvmPalette`, `gateUsesPrimaryLine`, and
    `resolveGatePalette`.
  - **Primary-line-coupled cities:** TVMs couple to `lines[0]` on `chengdu`,
    `chongqing`, and `wuhan`; turnstiles couple on `chengdu` (`old`/`new`), `chongqing`
    (`old`/`new`), and `zhengzhou` (`new` only). Both Web (`presentationEdit.ts` +
    `ModuleSystem.repaintPresentation`) and Unity (`StationEquipmentModuleRenderer` +
    `OpeningModuleRenderer` `TryStageLocalDelta`) mark affected modules dirty on both
    city switches and primary line colour edits.
  - **Translucent vs opaque wing flaps (`wingOpacity`):** `chengdu` `new` (`0.62`
    smoked bronze), `nanjing` `old` (`0.78`) & `new` (`0.74` smoked olive-bronze), and
    `zhengzhou` `new` (`0.34` clear acrylic) render translucent wings; all other city
    variants use opaque wings (`1.0`).
- **Web 3D models (`TvmModel.ts`, `TvmScreenArt.ts`, `GateModel.ts`):**
  - `TvmModel.ts` uses one folded cabinet for all 12 cities and tints non-Guangzhou cabinets,
    plinths, trims, consoles, bezels, instruction panels, upper bands, step dots, and
    hoppers via `ownedMaterial`, renders a shared `896 × 812` bilingual touchscreen UI
    (`TvmScreenArt.ts:drawTvmScreen` — LHS supplied city line map + QR promo + e-CNY/Alipay/Weixin
    payment bar, RHS city emblem + current station + `¥2`–`¥20` beveled fare grid + operation
    guide + language switch buttons) and a `512 × 128` localized top marquee
    (`TvmScreenArt.ts:drawTvmMarquee`, drawing city emblems via `drawMetroMark` for
    `shanghai`, `hangzhou`, `xian`, and `zhengzhou`) retained per active `(city, language)`
    in `PlateSystem` (`livePanel = true`, repainted in place on `ensureCityMap` decode and
    station rename), and tags `userData.tvmCityStyle` + `userData.tvmLanguage` +
    `userData.tvmLineHex`.
    `CabinetPanels.ts` also builds the recessed doors, ventilation slots and
    fasteners on both recharge variants. The standard TVM keeps its sloped
    screen, ticket tray and marquee on Web Low detail.
    Keep the outer skin continuous through the console fold. Cut vents, service
    gaps and collection openings into the panel geometry. Review both front
    and rear angles, then refresh the base and all 11 city-specific TVM PNGs.
  - `GateModel.ts` + `GateArt.ts` build realistic `1.50 m × 1.00 m` (`1.46 m` brushed
    SUS304 chassis + end LED bezels to `±0.75 m`, `1.02 m` classic / `1.22 m` modern)
    turnstiles with recessed side maintenance hatches, 4 mm vertical weld seams, louvers,
    chrome locks/screws/coin dish, 12 IR eyes, EPDM gaskets, 512² sticker & 256² backlit
    screen atlases, and 38 mm beveled filleted matte elastomer rubber wings (translucent
    acrylic for Chengdu/Nanjing/Zhengzhou); leave `guangzhou` on its named `GateArt`
    slots for Unity export, style housings/belts/heads/caps/readers/stickers/wings across
    all 12 cities, add 20 photo-verified cabinet-bounded accents at `faceY = 0.730`
    (strictly within `x ∈ [-0.50, -0.20]` and `z ≤ 1.298 ≤ FLAT_HEIGHT.gate = 1.3`,
    tagged with `omitModelDetail(mesh, true)` so Low-detail triangles and lane clearance
    stay unchanged), and tag `userData.gateCityStyle` + `userData.gateLineHex`.
- **Unity 6 URP parity (`StationTvmStyle.cs`, `StationGateStyle.cs`, `StationModuleGroups.cs`, `OpeningModuleViews.cs`):**
  - `Tvm.prefab`, `Gate.prefab`, and `GateNew.prefab` are re-skinned at runtime.
    When tinting glTFast-imported materials in Unity, set `baseColorFactor`,
    `_BaseColor`, and `_Color` and clear `baseColorTexture`,
    `_BaseMap`, and `_MainTex` (`StationTvmStyle.ApplySolidColour`) so glTFast PBR
    shaders pick up the override.
  - **TVMs (`StationTvmStyle.cs` + `StationModuleGroups.cs` + `StationExitArtwork.cs`):**
    `"tvm"` is excluded from `IsBatchableEquipment` and built via `BuildTvm` (active
    tier `Tvm.prefab` + `StationTvmStyle.Apply`). Both `tvm-screen` (`896 × 812`) and
    `tvmMarquee` (`512 × 128`) load deterministic baked PNGs from
    `Resources/TvmArt/{screen,marquee}-<city>-{zh,en}.png` (exported from
    `TvmScreenArt.ts` via `tools/unity-assets/export-tvm-art.mjs`, vertically flipped
    for glTFast's V=0-top UVs, uncompressed trilinear Clamp `nPOTScale: 0` sRGB via
    `ensure-meta.mjs`), bind across all 12 cities (preserving Guangzhou's baked cabinet
    body/console materials), cache materials on `WorldState` (`TvmMaterials`,
    `TvmMarquees`, `Textures`) with full disposal in `Purge()`, and live-repaint
    placed TVMs via `StationEquipmentModuleRenderer.RefreshTvmLocale` whenever
    `exit.locale` switches between Chinese and English. For geometry changes, export with
    `node tools/unity-assets/export-display.mjs <out> --tvm-only`, replace the
    generated `tvm.glb` with its existing GUID, and rebuild tiers via
    `export-model-tiers.mjs` + `metro-unity.ps1 build-model-tiers`. Keep the named shell,
    covers, console and trim roles in sync with `StationTvmStyle.Apply`.
  - **Gates (`StationGateStyle.cs` + `OpeningModuleViews.cs`):** `RequestFor` populates
    `request.LineColour` from `index.Lines[0].Colour` for `gate`; `StationGateStyle.Apply`
    re-skins cabinet meshes by clean glTFast node name (`gate-body`, `gate-maint-hatch`,
    `gate-belt`, `gate-head`, `old-reader-fascia`, `gate-cap`, `gate-reader`, `gate-sticker`,
    `left-leaf`/`right-leaf`, preserving decals, screens, chrome hardware, seams, IR sensors,
    and EPDM gaskets), keeps `gateWing`'s neutral rubber grain on opaque matte wings
    (`roughness = 0.80, metalness = 0.0`), sets translucent wings via
    `StationGlass.MakeTransparent`, and attaches matching cabinet-bounded accents at
    `faceY = 0.730f` via `OpeningBuilder.SharedUnitCube` +
    `OpeningModuleViews.Local`/`LocalSize` **before** `StationCommonMaterials.UpgradePrefabHierarchy`
    and `CompactGateInstance`. Pass `StationGateStyle.StyleTag(city, modern, lineHex)` as the
    compaction cache tag so compacted meshes never collide across cities or primary line colours.

### 5. Street Bus Stops (`公交站` — `busstop-short` 4×2 m & `busstop-long` 8×2 m)

- **Pure registry (`sim/cityStyles.ts` `busstopStyleFor`, `sim/busstopStyles.ts`):**
  - `CITY_BUSSTOP_STYLES` maps all 12 `CityStyle` IDs (`busstopStyleSpec(city)`) to
    distinct photo-verified canopy archetypes, palettes, bench proportions, and 6-route
    local route-board layouts (photo references archived in
    `.preview/city-busstop-refs/README.md`):
    - `guangzhou`: unchanged classic dark-green/cream/orange shelter + lime-green route
      board (`StreetDecorModel.ts`, `userData.busstopCityStyle = 'guangzhou'`).
    - `shenzhen`: curved vaulted ribbed teal-emerald canopy + elevated royal-blue rooftop
      station box + blue/white route board.
    - `shanghai`: upward-pitched dark bronze-charcoal roof + brushed-silver cylindrical
      columns + hanging transom w/ crimson stripe + red/green route board.
    - `beijing`: palace-wall crimson columns + stepped charcoal roof + raised crimson
      attic cornice signboard w/ gold moulding + red/black/white Beijing bus totem +
      redwood bench.
    - `chengdu`: satin-silver wraparound monolithic shell + flush stepped end wings w/
      wind-screen glass + Park-City emerald-green LED strip + white/emerald route totem.
    - `chongqing`: brushed-silver forward-sloping chamfered C-portal + crimson rooftop
      station crest + royal-blue arched-cap route board + terracotta bench.
    - `wuhan`: thick beveled double-tier gunmetal roof + wraparound Yangtze river-blue
      fascia + gunmetal H-columns + extra-wide contoured bench w/ armrests + red-column
      route board.
    - `nanjing`: translucent teal curved glass barrel vault w/ exposed arched silver ribs
      + Minguo dark-bronze collared columns + silver arched-cap royal-blue route board.
    - `tianjin`: titanium-grey canopy + deep navy-teal fascia w/ silver beading & crimson
      corner marks + navy/cream-yellow route board + cedar bench.
    - `hangzhou`: CAA "Silk Ribbon" curved-corner warm bronze-charcoal portal + tinted
      skylight + champagne-bronze/jade trim + rounded-arch blue/orange/teal totem.
    - `xian`: Tang upturned pitched dark-slate eaves + dougong corbel brackets + gold
      ridge crest + jade soffit + vermilion-red twin pillars framing silver route cabinet.
    - `zhengzhou`: monolithic cool-grey C-canopy wrapping into a thick solid dark-slate
      right end pier + elevated white/emerald/orange rooftop logo cube + teal-header
      route totem + golden-yellow bench.
- **Web 3D model (`CityBusstopModel.ts`, `StreetDecorModel.ts`):**
  - `StreetDecorModel.ts` dispatches all 12 cities (including `guangzhou`, 38/54 meshes with
    exact `3.88×1.88×3` / `7.88×1.88×3` bounds) to `buildCityBusstop`. Every shelter strictly
    honours the `4×2 m` / `8×2 m` × `3.0 m` reservation envelope, preserves double-sided
    `adPoster` lightboxes (1 short / 2 long, 2 flanks each), mounts proportion-locked text
    plates (`cityHeaderCanvasSize` matching exact `w / h` on rooftop signs, `306×768` matching
    `0.76×1.91 m` on route boards, and uniform `fitFontPx` scaling — guarded `< 2%`
    distortion), avoids coplanar distinct-material overlaps (disjoint Zhengzhou C-portal
    shadow reveals, recessed Guangzhou orange fascia channel, and raised transom beams
    clearing all cabinets), merges High-only steel fabrication details (`FabricationDetails`:
    bolted anchor baseplates + 4 hex nuts, segmented transom beams with bolted splice
    fishplates & mid-span flanges, cabinet clamping brackets, panel expansion seams, and
    soffit LED bars) with `omitModelDetail` while keeping route boards, rooftop headers, and
    simplified bench legs visible in Low detail (`≤ 50%` of High triangles), and tags
    `g.userData.busstopCityStyle`.
  - Menu thumbnails (`busstop-short`, `busstop-long`) are regenerated with
    `MENU_IDS=busstop-short,busstop-long node tools/render-menu-thumbnails.mjs` (plus
    Guangzhou's base `busstop-{short,long}.png` & `index.json` byte sizes).
- **Unity 6 URP parity (`export-canopy.mjs`, `export-city-busstops.mjs`, `CityBusstopImporter.cs`, `ModuleViews.cs`, `StationModuleGroups.cs`):**
  - `node tools/unity-assets/export-canopy.mjs` exports Guangzhou's canonical
    `busstop-short.glb` (3,100 tris) and `busstop-long.glb` (4,800 tris) preserving existing
    `.glb.meta` and `BusstopShort.prefab` / `BusstopLong.prefab` GUIDs.
  - `node tools/unity-assets/export-city-busstops.mjs` deterministically exports and
    `gltf-validator`-verifies all 22 non-Guangzhou GLBs (`city-busstop-<city>-<short|long>.glb`).
  - `CityBusstopImporter.cs` (`metro import_city_busstops`)
    imports all 22 GLBs into `Generated/Models/` and creates 180°-Y basis prefabs
    `CityBusstop<City><Short|Long>.prefab` with `≤ 0.02 m` bounds parity; rebuild
    independent tiers (`Resources/ModelTiers/{High,Balanced,Low}/CityBusstop*.prefab`)
    via `export-model-tiers.mjs` + `metro-unity.ps1 build-model-tiers`.
  - `tools/unity-assets/build-runtime-views.mjs` registers `city:<city>:busstop-{short,long}`
    (`cells: 4 / 8`, `offset: [0.5, 0.5, 1]`) and aliases Guangzhou to `busstop-{short,long}`.
  - `ModuleViews.cs` resolves `busstop` through `CityPart(baseKey)` with Guangzhou fallback;
    `StationModuleGroups.cs` passes `context.NextDocument?.City` in
    `TryStagePrefabGroupDeltaExcluding`, overrides `ExpandLocalDirtyIds` on
    `StationStreetModuleRenderer` to rebuild `"busstop"` modules on `context.CityChanged`,
    and binds/rebinds `StationExitArtwork` (`busstopRouteBoard` on all 12 cities +
    `busstopHeaderSign` on Shenzhen/Beijing/Chongqing via `game/src/unity-ui/exitFaceProvider.ts`)
    so bus stop station names and bilingual labels repaint live on load, station rename
    (`NameChanged`), city switch, and locale change (`exit.locale`) using the exact Web painters.

### Adding Another City's Sign / TV / PSD / TVM / Gate Style (Checklist)

1. **Declare style IDs in `sim/`:** Add specs in `sim/signStyles.ts` and
   `sim/concourseEquipmentStyles.ts`, and register the new city in `sim/cityStyles.ts`
   (`tvStyleFor` / `psdStyleFor` / `tvmStyleFor` / `gateStyleFor` return
   `normalizeCityStyle`). Put all new printed/UI strings in `sim/i18n/messages.ts`.
2. **Paint & build in `render/`:** Implement the new branch in `signFace.ts` /
   `SignModel.ts`, `stationDisplay.ts` / `TvModel.ts`, `PsdHeader.ts` / `PsdModel.ts`,
   and `TvmModel.ts` / `GateModel.ts`. Verify `presentationEdit.ts`,
   `ModuleSystem.repaintPresentation`, `PlateSystem.ts`, and `moduleThumbnails.ts`
   invalidate on city switch (and primary line edits if line-coupled). Regenerate
   per-city menu thumbnails with `MENU_CITY=<id>` or `MENU_IDS=...`.
3. **Sync Unity & Bridge v2:** Update `StationSignView.UsesDarkRods` /
   `DefaultBgHexForCity`, `OpeningModuleViews.PsdBottomTrimSlot`, `StationTvSchedule`
   copy, `StationTvPlatePainter` (reusing one of the isolated layout-family rigs or
   adding a new `RigOrigin(slot)` rig + `WindowShiftFor` entry), `StationTvmStyle.cs`,
   and `StationGateStyle.cs`.
4. **Verify end-to-end:**
   - `npm --prefix game run typecheck` · `npm run audit:i18n`
   - `npm --prefix game run build` · `npm --prefix game run build:unity-ui`
   - Node suites: `sign-render`, `sign-model`, `sign-editor`, `unity-sign-commit`,
     `station-display`, `tv-screen`, `psd-header`, `tvm-gate-city-styles`, `gate-door`,
     `city-style`, `menu-thumbnails`, `layering`, `nonstructural-updates`,
     `equipment-retention`, `model-detail`, plus `npm run test:unity`
   - Unity checks: `tools/unity-parity/check-unity-compile.ps1`,
     `unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter OpeningModuleViewTests`
     (and `StationEquipmentParityTests`, `StationSign`), plus
     `unity/scripts/metro-unity.ps1 test -Mode EditMode -Graphics -TestFilter StationPerfLockFreeAndTvTests`
     (`-Graphics` is required for `RenderTexture` TV plate GPU tests)
   - Visual checks: `node tools/check-sign-preview.mjs`, `node tools/check-city-styles.mjs`,
     plus headless Chrome contact sheets / 3D screenshots across all cities **and a live
     switch back to `guangzhou`** to confirm zero stale meshes or textures.

## Deterministic Verification Ownership

| Contract | Owning `game/test/` Suite(s) |
| --- | --- |
| Wire `city` / fallback, demo city, undo/redo, preserved custom colours, palettes & aliases, cab textures | `city-style`, `line-colour-picker` |
| City presentation fast path, entrance badge recolouring, covered/pylon/sign/TV/PSD/TVM/gate shell invalidation | `city-style`, `nonstructural-updates`, `psd-header`, `sign-editor`, `tvm-gate-city-styles` |
| Wayfinding sign city styles, per-face backgrounds, contrast plaques, dark rods & Unity bridge commit | `sign-render`, `sign-model`, `sign-editor`, `unity-sign-commit`, Unity `StationSignEditTests` |
| City TV (PIDS) layout polarity, ticker/sidebar rendering, 3D window/rods & Unity `RenderTexture` painter | `station-display`, `tv-screen`, `tv-double`, `tv-pair`, Unity `StationPerfLockFreeAndTvTests` |
| City PSD doorway/route headers, roundel/ribbon/terminal rules, door badges & Unity header plan keys | `psd-header`, `psd-decals`, Unity `StationPerfLockFreeAndTvTests` |
| City TVM & classic/modern turnstile palettes, primary-line coupling, marquees, translucent wings, bounded accents & Unity parity | `tvm-gate-city-styles`, `gate-door`, Unity `OpeningModuleViewTests`, Unity `StationEquipmentParityTests` |
| City street bus stops (`busstop-short`/`long`) across all 12 cities, envelopes, route boards, High/Low LODs, live station name/city/locale repaint & Unity prefabs | `busstop-city-styles`, `street-decor`, `menu-thumbnails`, `unity/tests/runtime-views.test.mjs`, `unity/tests/exit-face.test.mjs`, Unity `ModuleViewResolverTests`, `StationExitArtworkTests` |
| City High/Low triangle budgets, geometry restoration & batching | `model-detail` |
| Canopy bay counts × 4 rotations, glazing/plinth/column fit, guidepost & virtual-exit geometry | `module-build` |
| City poster routing, lazy decode/coalescing/disposal/retry, retained map cache, mounts | `line-map` |
| Chongqing per-consist badges, pose line-index flags, Nanjing side marks, Beijing/Chengdu nose slots | `train-preparation`, `train-cab`, `train-lod` |
| Checked-in `132 px` PNG catalogue, city-specific diffs, reactive rail tiles | `menu-thumbnails` |

Run the relevant focused suites plus `npm --prefix game run typecheck`,
`npm --prefix game run build`, `npm --prefix game test`, and the matching
`node tools/check-*-style.mjs` production browser script when changing city assets or
rendering. Record any hardware performance timings only in
[performance.md](../../metro-repo/references/performance.md).
### Shared card recharge machines

The 售票机 family keeps city styling on the standard `tvm` tile. The
`tvm-recharge` and `tvm-recharge-wall` tiles share models and base palette PNGs
across cities. Their saves store `type: 'tvm'` and a `cfg.variant` of
`recharge` or `recharge-wall`. The wall variant uses the local −y wall face
with two backing courses and a fixed mounting height above the floor.

The shared `RechargeMachineModel.ts` builds each cabinet as a continuous folded
shell with narrow chamfers. Cut service hatches, vent slots, and payment pockets
into the shell and keep the panel faces inset. Preserve the silhouette and
screen opening in Low LOD. Review front and rear angles on both variants
before refreshing their base thumbnails and Unity assets.

Re-export both Unity models from the shared Three.js builder with
`node tools/unity-assets/export-display.mjs .preview/unity/recharge-export --recharge-only`.
Import and bake the rigid LODs with the live Unity command
`metro import_recharge_machines --export-path <export-directory>` or the isolated
`metro-unity.ps1 import-recharge-models -Manifest <export-directory>` workflow.
Regenerate the runtime view mapping and Unity catalogue when their entries change.
