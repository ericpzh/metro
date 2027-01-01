using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// The dimension-aware booth (port of <c>render/models/pieces/BoothModel.ts</c>
    /// <c>buildBoothCanonical</c>). A booth is authored as a <c>w × h</c> room: its body
    /// is two side runs and a back run inset by <c>depth = min(0.55, w/3, h/3)</c>, with
    /// a counter across the approach face (including the information counter's lowered
    /// accessible shoulder profile), smart counter-seated monitors that never overhang
    /// the slope or edges, and an open overhead fascia frame at 2.08–2.40 m.
    /// For <c>info</c> booths, the overhead canopy is only generated when a real ceiling
    /// sits within <see cref="HeaderMaxHang"/> (3 m) above all four frame corners, hung
    /// from that ceiling by four corner suspension rods.
    ///
    /// Local axes: <c>x</c> along the run, <c>y</c> up from the floor top, <c>z</c>
    /// along the saved plan y. <c>cfg.front</c> turns the whole booth about its
    /// footprint centre, exactly as the source's oriented group does.
    /// </summary>
    public static class BoothModuleViews {
        public const int SlotWhite = 0;
        public const int SlotBinSteel = 1;
        public const int SlotSteel = 2;
        public const int SlotDarkSteel = 3;
        public const int SlotGlass = 4;
        public const int SlotGateRed = 5;
        public const int SlotBlack = 6;
        public const int SlotScreen = 7;
        public const int SlotHeadlight = 8;
        public const int SlotDesktop = 9;
        public const int SlotRubber = 10;
        public const int SlotBlue = 11;
        public const int SlotPanel1x1 = 12;
        public const int SlotPanel2x1 = 13;
        public const int SlotWorktop = 14;
        public const int SlotCount = 15;

        const int FallbackBinSteel = 4;
        const int FallbackGateRed = 9;

        public const float HeaderBottom = 2.08f;
        public const float HeaderTop = 2.4f;
        /// <summary>Maximum vertical hang distance from the info canopy top to a ceiling, metres.</summary>
        public const float HeaderMaxHang = 3f;

        const double CeilingEps = 1e-6;

        /// <summary>
        /// The booth's surfaces and imported screen art. Shared and prefab-owned materials
        /// stay with their owners. Locally created finishes are tracked by the world.
        /// </summary>
        public sealed class BoothPalette {
            readonly Material[] slots;

            BoothPalette(Material[] slots) {
                this.slots = slots;
            }

            public Material this[int slot] => slots[Mathf.Clamp(slot, 0, slots.Length - 1)];

            /// <summary>
            /// Map onto a <see cref="StationMaterials"/> palette (used by translucent placement
            /// ghosts, EditMode unit probes, and LOD coverage counters).
            /// </summary>
            public static BoothPalette FromStationMaterials(StationMaterials materials) {
                if (materials == null) throw new ArgumentNullException(nameof(materials));
                return new BoothPalette(new[] {
                    materials[StationMaterials.Light],
                    materials[FallbackBinSteel],
                    materials[StationMaterials.Steel],
                    materials[StationMaterials.Dark],
                    materials[StationMaterials.Glass],
                    materials[FallbackGateRed],
                    materials[StationMaterials.Dark],
                    materials[StationMaterials.Line],
                    materials[StationMaterials.Light],
                    materials[StationMaterials.Line],
                    materials[StationMaterials.Dark],
                    materials[StationMaterials.Line],
                    materials[StationMaterials.Steel],
                    materials[StationMaterials.Steel],
                    materials[StationMaterials.Light],
                });
            }

            /// <summary>
            /// Reuse architectural glazing, brushed steel and the catalogue's screen artwork.
            /// </summary>
            public static BoothPalette FromCatalogue(
                RuntimeCatalogue catalogue,
                Shader litShader,
                StationMaterials fallback,
                List<Material> ownedMaterials,
                Material sharedPane = null,
                Material sharedSteel = null) {
                Material Extract(string materialName, params string[] keys) {
                    if (catalogue == null || keys == null) return null;
                    for (int i = 0; i < keys.Length; i++) {
                        if (!catalogue.TryGet(keys[i], out var entry) || entry == null || !entry.prefab) continue;
                        var found = ExtractNamedMaterial(entry.prefab, materialName);
                        if (found != null) return found;
                    }
                    return null;
                }

                Material MakeLit(string name, Color32 srgb, float metallic, float roughness, int fallbackSlot) {
                    var shader = litShader != null ? litShader : Shader.Find("Universal Render Pipeline/Lit");
                    if (!shader) return fallback != null ? fallback[fallbackSlot] : null;
                    var mat = new Material(shader) { name = name };
                    Color col = srgb;
                    if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", col);
                    if (mat.HasProperty("_Color")) mat.SetColor("_Color", col);
                    if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", metallic);
                    if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", 1f - roughness);
                    ownedMaterials?.Add(mat);
                    return mat;
                }

                Material MakeUnlit(string name, Color32 srgb, int fallbackSlot) {
                    var shader = Shader.Find("Universal Render Pipeline/Unlit")
                        ?? Shader.Find("Unlit/Color")
                        ?? litShader
                        ?? Shader.Find("Universal Render Pipeline/Lit");
                    if (!shader) return fallback != null ? fallback[fallbackSlot] : null;
                    var mat = new Material(shader) { name = name };
                    Color col = srgb;
                    if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", col);
                    if (mat.HasProperty("_Color")) mat.SetColor("_Color", col);
                    ownedMaterials?.Add(mat);
                    return mat;
                }

                var white = Extract("white", "bench-seat-1", "cctv", "bridge")
                    ?? MakeLit("booth-white", new Color32(0xee, 0xf1, 0xf4, 255), .05f, .45f, StationMaterials.Light);
                Material Brushed(string name, Color32 tint) {
                    var finish = StationGlazing.Steel(litShader, name, tint);
                    ownedMaterials?.Add(finish);
                    return finish;
                }
                Material OwnedStainless(string name, StationStainlessPreset preset, Texture customBaseMap = null) {
                    var finish = StationCommonMaterials.CreateStainless(litShader, name, preset,
                        tint: customBaseMap ? (Color?)Color.white : null, customBaseMap: customBaseMap)
                        ?? StationGlazing.Steel(litShader, name, new Color32(255, 255, 255, 255));
                    ownedMaterials?.Add(finish);
                    return finish;
                }
                var binSteel = OwnedStainless("booth stainless panels", StationStainlessPreset.SatinSheet);
                var steel = sharedSteel ?? OwnedStainless("booth stainless trim", StationStainlessPreset.Brushed304);
                var darkSteel = Brushed("booth dark metal", new Color32(0x3c, 0x43, 0x4c, 255));
                var glass = sharedPane ?? fallback?[StationMaterials.Glass];
                var gateRed = Extract("gateRed", "electrical-cabinet", "psd-end")
                    ?? MakeLit("booth-gateRed", new Color32(0xbc, 0x3a, 0x2f, 255), .10f, .35f, FallbackGateRed);
                var black = Extract("black", "booth", "ac-unit", "bin")
                    ?? MakeLit("booth-black", new Color32(0x1b, 0x1e, 0x24, 255), .20f, .60f, StationMaterials.Dark);
                var screen = Extract("screen", "booth", "tvm", "lift")
                    ?? (fallback != null ? fallback[StationMaterials.Line] : null);
                var headlight = MakeUnlit("booth-headlight", new Color32(0xff, 0xf6, 0xe2, 255), StationMaterials.Light);
                var desktop = Extract("desktopScreen", "desk", "desk-screening") ?? screen;
                var rubber = Extract("rubber", "bench-office-1", "desk") ?? black;
                var blue = MakeLit("booth-blue-vinyl", new Color32(0x1b, 0x6f, 0xd6, 255), 0f, .53f, StationMaterials.Line);
                Material PanelFinish(string name, Texture map) =>
                    OwnedStainless(name, StationStainlessPreset.SatinSheet, customBaseMap: map);

                return new BoothPalette(new[] {
                    white,
                    binSteel,
                    steel,
                    darkSteel,
                    glass,
                    gateRed,
                    black,
                    screen,
                    headlight,
                    desktop,
                    rubber,
                    blue,
                    PanelFinish("booth stainless 1x1", LiftArt.SatinSteelPanel(false)),
                    PanelFinish("booth stainless 2x1", LiftArt.SatinSteelPanel(true)),
                    MakeLit("booth laminate", new Color32(0xd9, 0xdd, 0xde, 255), 0f, .62f, StationMaterials.Light),
                });
            }
        }

        /// <summary>Shared unit cube for <see cref="GeometryKit"/>; never destroyed.</summary>
        public static Mesh Cube() {
            if (!cube) cube = BuildCube(flipV: false, "booth box");
            return cube;
        }

        /// <summary>
        /// Shared unit cube with V flipped (<c>1 - v</c>) so <c>glTFast</c>-imported LCD
        /// screen textures display right-side up while keeping outward winding.
        /// </summary>
        public static Mesh ScreenCube() {
            if (!screenCube) screenCube = BuildCube(flipV: true, "booth screen box");
            return screenCube;
        }

        /// <summary>Unit box sampling Tile 0 (top-left cell) of the 3x2 desktopScreen atlas.</summary>
        public static Mesh DesktopScreenCube() {
            if (!desktopScreenCube) desktopScreenCube = BuildCube(flipV: true, "booth desktop screen box", 0.002f, 1f / 3f - 0.002f, 0.002f, 0.498f);
            return desktopScreenCube;
        }

        static Mesh cube;
        static Mesh screenCube;
        static Mesh desktopScreenCube;
        static Mesh hexCylinderY;
        static Mesh octCylinderY;
        static Mesh hexCylinderZ;

        internal static Mesh UnitCylinder(int segs, bool alongZ) {
            if (alongZ) return hexCylinderZ ? hexCylinderZ : (hexCylinderZ = BuildUnitCylinder(6, true, "booth hex cyl z"));
            if (segs <= 6) return hexCylinderY ? hexCylinderY : (hexCylinderY = BuildUnitCylinder(6, false, "booth hex cyl y"));
            return octCylinderY ? octCylinderY : (octCylinderY = BuildUnitCylinder(8, false, "booth oct cyl y"));
        }

        /// <summary>
        /// Port of <c>sim/booths.ts:boothScreenPositions</c> in canonical centred booth coordinates
        /// (<c>x ∈ [-w/2, w/2]</c>, <c>planY ∈ [-h/2, h/2]</c>). Keeps every monitor base and bezel
        /// fully supported on flat full-height counter surface without overhanging the info slope or edges.
        /// </summary>
        public static void ComputeScreenLayout(bool info, float w, float h, out float screenY, out float[] screenXs) =>
            StationBoothLayout.FrontScreens(info, w, h, out screenY, out screenXs);

        /// <summary>
        /// Port of <c>sim/booths.ts:boothHeaderHang</c>: resolves the lowest real ceiling underside
        /// within <see cref="HeaderMaxHang"/> (3 m) above <c>HeaderTop</c> at each of the four
        /// overhead-frame corners of an <c>info</c> booth. Returns <c>false</c> when any corner
        /// lacks a ceiling within 3 m (in which case the top bar is omitted).
        /// </summary>
        public static bool TryResolveInfoHeaderHang(StationIndex index, ModuleFacts module, out float[] ceilingZs) {
            ceilingZs = null;
            if (index == null || module == null || !string.Equals(module.Config.Text("kind"), "info", StringComparison.Ordinal)) {
                return false;
            }
            int width = Mathf.Max(1, module.Width);
            int depthPlan = Mathf.Max(1, module.Depth);
            int front = ((module.Config.Int("front", 0) % 4) + 4) % 4;
            double ox = (width - 1) * .5, oy = (depthPlan - 1) * .5;
            if (module.Axis != 0) StationBlockAxis.RotateLocal(module.Axis / 90.0, ox, oy, out ox, out oy);
            double cx = module.X + .5 + (module.HasRailOffset ? module.RailOffsetX : 0d) + ox;
            double cy = module.Y + .5 + (module.HasRailOffset ? module.RailOffsetY : 0d) + oy;
            double w = front % 2 == 1 ? depthPlan : width;
            double h = front % 2 == 1 ? width : depthPlan;
            double hx = Math.Max(0.0, w * .5 - 0.09);
            double hy = Math.Max(0.0, h * .5 - 0.098);
            double minZ = module.ExactZ + 1.0 + HeaderTop;
            double maxZ = minZ + HeaderMaxHang;

            var locals = new (double lx, double ly)[] {
                (-hx, -hy),
                (hx, -hy),
                (-hx, hy),
                (hx, hy),
            };
            var result = new float[4];
            double totalRot = front + module.Axis / 90.0;
            for (int i = 0; i < 4; i++) {
                StationBlockAxis.RotateLocal(totalRot, locals[i].lx, locals[i].ly, out double rx, out double ry);
                double wx = cx + rx;
                double wy = cy + ry;
                if (!TryBoothCeilingZ(index, wx, wy, minZ, maxZ, out double ceilZ)) return false;
                result[i] = (float)ceilZ;
            }
            ceilingZs = result;
            return true;
        }

        static bool TryBoothCeilingZ(StationIndex index, double wx, double wy, double minZ, double maxZ, out double bestZ) {
            double best = 0;
            bool found = false;
            int cellX = (int)Math.Floor(wx);
            int cellY = (int)Math.Floor(wy);

            void Offer(double z) {
                if (z < minZ - CeilingEps || z > maxZ + CeilingEps) return;
                if (!found || z < best) {
                    best = z;
                    found = true;
                }
            }

            // 1. Explicit solid cells with open air directly below.
            int czMin = (int)Math.Ceiling(minZ - CeilingEps);
            int czMax = (int)Math.Floor(maxZ + CeilingEps);
            for (int cz = czMin; cz <= czMax; cz++) {
                var cell = index.GetCell(cellX, cellY, cz);
                if (cell == null || !cell.IsSolid) continue;
                var below = index.GetCell(cellX, cellY, cz - 1);
                if (below != null && below.IsSolid) continue;
                Offer(cz);
                break;
            }

            // 2. Unexcavated virtual street plane (GroundZ = 0).
            if (StationCeilingMounts.GroundZ >= minZ - CeilingEps &&
                StationCeilingMounts.GroundZ <= maxZ + CeilingEps &&
                (!found || StationCeilingMounts.GroundZ < best) &&
                !StationFootprints.IsGroundHole(index, cellX, cellY)) {
                var belowGround = index.GetCell(cellX, cellY, StationCeilingMounts.GroundZ - 1);
                if (belowGround == null || !belowGround.IsSolid) {
                    Offer(StationCeilingMounts.GroundZ);
                }
            }

            // 3. Overhead non-tunnel track decks (platform or bridge bed).
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var track = tracks[i];
                if (track?.Facts == null || !StationCeilingMounts.IsCeilingTrack(track.Facts)) continue;
                double underside = StationCeilingMounts.TrackCeilingUnderside(track.Facts);
                if (underside < minZ - CeilingEps || underside > maxZ + CeilingEps) continue;
                if (found && underside >= best) continue;
                if (!StationCeilingMounts.TrackCellAt(track.Facts, cellX, cellY, track.Z)) continue;
                var belowTrack = index.GetCell(cellX, cellY, (int)Math.Round(underside) - 1);
                if (belowTrack != null && belowTrack.IsSolid) continue;
                Offer(underside);
            }

            // 4. Overhead roof / canopy modules.
            var roofs = index.ModulesOfType("roof");
            for (int i = 0; i < roofs.Count; i++) {
                var roof = roofs[i];
                if (roof == null) continue;
                if (TryRoofUndersideAt(roof, wx, wy, cellX, cellY, out double roofZ)) {
                    Offer(roofZ);
                }
            }

            bestZ = best;
            return found;
        }

        static bool TryRoofUndersideAt(StationModuleRecord roof, double wx, double wy, int cellX, int cellY, out double z) {
            z = 0;
            int rw = Math.Max(1, roof.Width);
            int rd = Math.Max(1, roof.Depth);
            double ox = roof.X + 0.5 + (roof.HasRailOffset ? roof.RailOffsetX : 0d);
            double oy = roof.Y + 0.5 + (roof.HasRailOffset ? roof.RailOffsetY : 0d);
            StationBlockAxis.RotateLocal(-roof.EffectiveRotation, wx - ox, wy - oy, out double localX, out double localY);
            if (localX < -0.5 - CeilingEps || localX >= rw - 0.5 - CeilingEps ||
                localY < -0.5 - CeilingEps || localY >= rd - 0.5 - CeilingEps) {
                return false;
            }
            string variant = roof.Config.Text("variant");
            if (string.IsNullOrEmpty(variant)) {
                string snap = roof.Config.Text("plateSnap");
                if (string.Equals(snap, "lower", StringComparison.Ordinal)) z = roof.Z;
                else if (string.Equals(snap, "upper", StringComparison.Ordinal)) z = roof.Z + 0.75;
                else z = roof.Z + 1.0 + StationRoofRules.Base;
                return true;
            }
            z = roof.Z + 1.0 + StationRoofRules.BayUnderside(variant, rd, localY);
            return true;
        }

        /// <summary>
        /// Build one booth under `parent`, positioned and turned by the shared module
        /// placement (the run centre pivot), using <see cref="StationMaterials"/>.
        /// </summary>
        public static bool TryBuild(ModuleFacts module, Transform parent, StationMaterials materials,
            out GameObject view, out string note, float lift = 0f, StationIndex index = null) {
            if (materials == null) {
                view = null;
                note = "";
                return false;
            }
            return TryBuild(module, parent, BoothPalette.FromStationMaterials(materials), out view, out note, lift, index);
        }

        /// <summary>
        /// Build one booth under `parent`, positioned and turned by the shared module
        /// placement (the run centre pivot), using explicit web-matched materials.
        /// </summary>
        public static bool TryBuild(ModuleFacts module, Transform parent, BoothPalette palette,
            out GameObject view, out string note, float lift = 0f, StationIndex index = null) {
            view = null;
            note = "";
            if (module == null || parent == null || palette == null) return false;
            int width = Mathf.Max(1, module.Width);
            int depthPlan = Mathf.Max(1, module.Depth);
            int front = ((module.Config.Int("front", 0) % 4) + 4) % 4;
            bool info = string.Equals(module.Config.Text("kind"), "info", StringComparison.Ordinal);
            float[] headerCeilings = null;
            if (info && TryResolveInfoHeaderHang(index, module, out var resolvedCeilings)) {
                headerCeilings = resolvedCeilings;
            }
            // The source builds the canonical booth in its turned footprint: an odd front
            // quarter turn swaps the two plan extents before the booth is rotated back.
            float w = front % 2 == 1 ? depthPlan : width;
            float h = front % 2 == 1 ? width : depthPlan;
            var kit = new GeometryKit(parent, Cube(), slot => palette[slot]);
            var tempMeshes = new List<Mesh>(1);
            try {
                var yaw = Quaternion.Euler(0f, -90f * front, 0f);
                var panes = new List<(Vector3 center, Vector3 size)>();
                // A canonical-axis box at (lx, planY, elevation) with extents (sx, sy, sz).
                void Box(float lx, float planY, float elevation, float sx, float sy, float sz, int slot, int lastTier = 2) =>
                    kit.LocalBox(Vector3.zero, yaw, new Vector3(lx, elevation, planY),
                        new Vector3(sx, sz, sy), slot, lastTier);
                void Pane(float x, float planY, float elevation, float sx, float sy, float sz) =>
                    panes.Add((new Vector3(x, elevation, planY), new Vector3(sx, sz, sy)));

                float inset = Mathf.Min(.55f, Mathf.Min(w / 3f, h / 3f));
                const float cap = .08f;
                float top = info ? 1.02f : .96f;
                float a = -w * .5f + inset, b = w * .5f - inset, mid = (a + b) * .5f;
                float run = Mathf.Max(.1f, b - a);
                bool staffedBay = w >= 3f && h >= 3f;
                float entry = staffedBay ? .9f : 0f;
                float frontInset = staffedBay ? .014f : 0f;
                (float left, float right)[] RearRuns(float left, float right) => staffedBay
                    ? new[] { (left, mid - entry * .5f), (mid + entry * .5f, right) }
                    : new[] { (left, right) };
                // Side runs own the corners; the back run and counter butt between them.
                if (info) {
                    float laminate = staffedBay ? .04f : 0f;
                    float fullH = top + cap - .11f - laminate;
                    float fullZ = .11f + fullH * .5f;
                    float worktop = top + cap - laminate * .5f;
                    foreach (float x in new[] { -w * .5f + inset * .5f, w * .5f - inset * .5f }) {
                        Box(x, 0f, fullZ, inset, h, fullH, SlotWhite);
                        if (staffedBay) Box(x, 0f, worktop, inset, h, laminate, SlotWorktop);
                    }
                    foreach (var (left, right) in RearRuns(a, b)) {
                        Box((left + right) * .5f, h * .5f - inset * .5f, fullZ, right - left, inset, fullH, SlotWhite);
                        if (staffedBay) Box((left + right) * .5f, h * .5f - inset * .5f, worktop, right - left, inset, laminate, SlotWorktop);
                    }
                    float y0 = -h * .5f;
                    float lowWidth = Mathf.Min(.9f, run * .36f);
                    float shoulder = Mathf.Min(.32f, run * .16f);
                    float[] xs = {
                        a,
                        mid - lowWidth * .5f - shoulder,
                        mid - lowWidth * .5f,
                        mid + lowWidth * .5f,
                        mid + lowWidth * .5f + shoulder,
                        b,
                    };
                    float[] bodyBot = { .11f, .11f, .11f, .11f, .11f, .11f };
                    float[] topLine = { top + cap, top + cap, .72f + cap, .72f + cap, top + cap, top + cap };
                    float[] laminateBase = Array.ConvertAll(topLine, z => z - laminate);
                    var counterPrism = BuildProfilePrism(xs, bodyBot, laminateBase, y0 + frontInset, y0 + inset, "booth info counter");
                    tempMeshes.Add(counterPrism);
                    kit.LocalMesh(Vector3.zero, yaw, counterPrism, SlotWhite);
                    if (staffedBay) {
                        var topPrism = BuildProfilePrism(xs, laminateBase, topLine, y0 + frontInset, y0 + inset, "booth info laminate");
                        tempMeshes.Add(topPrism);
                        kit.LocalMesh(Vector3.zero, yaw, topPrism, SlotWorktop);
                    }
                } else {
                    void Clad(float x, float y, float floor, float ceiling, float length, float width, bool alongY = false) =>
                        CounterPanels(kit, tempMeshes, yaw, x, y, floor, ceiling, length, width, alongY);
                    foreach (float x in new[] { -w * .5f + inset * .5f, w * .5f - inset * .5f }) {
                        Clad(x, 0f, .11f, top, h, inset, true);
                        Clad(x, 0f, top, top + cap, h, inset, true);
                    }
                    foreach (var (left, right) in RearRuns(a, b)) {
                        Clad((left + right) * .5f, h * .5f - inset * .5f, .11f, top, right - left, inset);
                        Clad((left + right) * .5f, h * .5f - inset * .5f, top, top + cap, right - left, inset);
                    }
                    Clad(mid, -h * .5f + (inset + frontInset) * .5f, .11f, top, run, inset - frontInset);
                    Clad(mid, -h * .5f + inset * .5f, top, top + cap, run, inset);
                }
                int kick = info ? SlotSteel : SlotDarkSteel;
                const float kickDepth = .03f;
                Box(mid, -h * .5f + kickDepth * .5f, .055f, w, kickDepth, .11f, kick, lastTier: 1);
                foreach (var (left, right) in RearRuns(-w * .5f, w * .5f))
                    Box((left + right) * .5f, h * .5f - kickDepth * .5f, .055f, right - left, kickDepth, .11f, kick, lastTier: 1);
                foreach (float x in new[] { -w * .5f + kickDepth * .5f, w * .5f - kickDepth * .5f })
                    Box(x, 0f, .055f, kickDepth, h - 2f * kickDepth, .11f, kick, lastTier: 1);

                if (info) {
                    // Only generate the info overhead canopy when a real ceiling sits within 3 m
                    // above all four frame corners, hanging the frame from that ceiling.
                    if (headerCeilings != null) {
                        float fasciaBottom = HeaderBottom + .045f;
                        foreach (float x in new[] { -w * .5f + .09f, w * .5f - .09f }) {
                            Box(x, 0f, (fasciaBottom + HeaderTop) * .5f, .18f, h, HeaderTop - fasciaBottom, SlotDarkSteel);
                            Box(x, 0f, HeaderBottom + .015f, .18f, h, .03f, SlotWhite, lastTier: 1);
                            Box(x, 0f, HeaderBottom + .0375f, .18f, h, .015f, SlotGateRed, lastTier: 0);
                        }
                        foreach (float planY in new[] { -h * .5f + .098f, h * .5f - .098f }) {
                            Box(mid, planY, (fasciaBottom + HeaderTop) * .5f, w - .36f, .18f, HeaderTop - fasciaBottom, SlotDarkSteel);
                            Box(mid, planY, HeaderBottom + .015f, w - .36f, .18f, .03f, SlotWhite, lastTier: 1);
                            Box(mid, planY, HeaderBottom + .0375f, w - .36f, .18f, .015f, SlotGateRed, lastTier: 0);
                        }
                        foreach (float planY in new[] { -h * .5f + .1f, h * .5f - .1f })
                            Box(mid, planY, HeaderBottom - .015f, w - .36f, .12f, .03f, SlotHeadlight, lastTier: 1);
                        foreach (float x in new[] { -w * .5f + .1f, w * .5f - .1f })
                            Box(x, 0f, HeaderBottom - .015f, .12f, h - .36f, .03f, SlotHeadlight, lastTier: 1);

                        float hx = Mathf.Max(0f, w * .5f - .09f);
                        float hy = Mathf.Max(0f, h * .5f - .098f);
                        var corners = new (float rx, float ry)[] {
                            (-hx, -hy),
                            (hx, -hy),
                            (-hx, hy),
                            (hx, hy),
                        };
                        float floorTop = (float)module.ExactZ + 1f + lift;
                        for (int i = 0; i < 4; i++) {
                            float rx = corners[i].rx;
                            float ry = corners[i].ry;
                            float ceilLocal = headerCeilings[i] - floorTop;
                            float drop = Mathf.Max(0f, ceilLocal - HeaderTop);
                            if (drop > .04f) {
                                float rodH = drop - .04f;
                                float plateH = .04f - StationCeilingMounts.CeilingMountClearance;
                                Box(rx, ry, HeaderTop + rodH * .5f, .05f, .05f, rodH, SlotSteel, lastTier: 1);
                                Box(rx, ry, ceilLocal - StationCeilingMounts.CeilingMountClearance - plateH * .5f, .16f, .16f, plateH, SlotDarkSteel, lastTier: 0);
                                if (rodH > .06f) {
                                    AddCeilingMountHardware(kit, yaw, rx, ry, ceilLocal, .16f, .16f, .04f, .05f, HeaderTop, SlotSteel);
                                }
                            } else if (drop > .005f) {
                                float bracketH = Mathf.Max(.002f, drop - StationCeilingMounts.CeilingMountClearance);
                                Box(rx, ry, HeaderTop + bracketH * .5f, .16f, .16f, bracketH, SlotDarkSteel, lastTier: 0);
                            }
                        }
                    }
                } else {
                    // Open rectangular overhead frame supported by corner posts and glazing.
                    foreach (float x in new[] { -w * .5f + .09f, w * .5f - .09f })
                        Box(x, 0f, (HeaderBottom + HeaderTop) * .5f, .18f, h, HeaderTop - HeaderBottom, SlotDarkSteel);
                    foreach (float planY in new[] { -h * .5f + .098f, h * .5f - .098f })
                        Box(mid, planY, (HeaderBottom + HeaderTop) * .5f, w - .36f, .18f, HeaderTop - HeaderBottom, SlotDarkSteel);
                    Box(mid, -h * .5f + .135f, HeaderBottom - .009f, w - .4f, .055f, .018f, SlotHeadlight, lastTier: 0);
                    Glaze(Box, Pane, w, h, top + cap, entry);
                }

                CounterFittings(kit, Box, yaw, info, w, h, inset, top + cap, entry);
                if (panes.Count > 0) {
                    // Separate bounds let the reflection system select the visible pane.
                    kit.Combine("booth");
                    foreach (var (center, size) in panes) {
                        kit.LocalBox(Vector3.zero, yaw, center, size, SlotGlass);
                        kit.Combine("booth glazing");
                    }
                }
                view = kit.Finish(string.IsNullOrEmpty(module.Id) ? "booth" : module.Id);
            } catch (Exception error) {
                DestroyNow(kit.Root ? kit.Root.gameObject : null);
                note = error.GetType().Name + ": " + error.Message;
                return false;
            } finally {
                for (int i = 0; i < tempMeshes.Count; i++) DestroyNow(tempMeshes[i]);
            }
            var axisRot = module.Axis != 0 ? ModulePlacement.Rotation(module.Axis / 90.0) : Quaternion.identity;
            view.transform.SetPositionAndRotation(Pivot(module, lift), axisRot);
            return true;
        }

        static void CounterPanels(GeometryKit kit, List<Mesh> meshes, Quaternion yaw, float x, float y,
            float bottom, float top, float length, float width, bool alongY) {
            const float seam = .004f;
            const float recess = .005f;
            var heading = alongY ? yaw * Quaternion.Euler(0f, -90f, 0f) : yaw;
            float height = top - bottom;
            float elevation = (bottom + top) * .5f;
            Vector3 Center(float offset) => yaw * new Vector3(x + (alongY ? 0f : offset), elevation, y + (alongY ? offset : 0f));
            for (float cursor = 0f; cursor < length - 1e-6f;) {
                float left = length - cursor;
                // Keep the last cutout wide enough to be a plausible fabricated panel.
                float span = left > 2f && left < 2.25f ? left - .5f : Mathf.Min(left, 2f);
                float start = cursor + (cursor > 0f ? seam * .5f : 0f);
                float end = cursor + span - (left > span ? seam * .5f : 0f);
                float offset = (start + end - length) * .5f;
                bool wide = span > 1f;
                var size = new Vector3(end - start, height, width);
                var panel = CounterPanelMesh(size, wide ? 2f : 1f);
                meshes.Add(panel);
                kit.LocalBoxMesh(Center(offset), heading, Vector3.zero, size, panel, wide ? SlotPanel2x1 : SlotPanel1x1);
                if (left > span) {
                    // Only back the joint. The folded steel owns the visible ends of each run.
                    var backing = new Vector3(seam * 2f, height - 2f * recess, width - 2f * recess);
                    kit.Box(Center(cursor + span - length * .5f), backing, SlotDarkSteel, heading, lastTier: 1);
                }
                cursor += span;
            }
        }

        static Mesh CounterPanelMesh(Vector3 size, float nominalWidth) {
            var mesh = UnityEngine.Object.Instantiate(Cube());
            var vertices = mesh.vertices;
            var normals = mesh.normals;
            var uv = new Vector2[vertices.Length];
            for (int i = 0; i < vertices.Length; i++) {
                var point = vertices[i] + Vector3.one * .5f;
                // X follows the length of the run, including on the top face and along the folded edge.
                float u = Mathf.Abs(normals[i].x) > .5f ? point.z * size.z : point.x * size.x;
                float v = Mathf.Abs(normals[i].y) > .5f ? point.z * size.z : point.y * size.y;
                uv[i] = new Vector2(u / nominalWidth, v);
            }
            mesh.uv = uv;
            return mesh;
        }

        delegate void FittingBox(float x, float planY, float elevation, float width, float depth, float height, int slot, int lastTier = 0);

        static void Glaze(FittingBox box, Action<float, float, float, float, float, float> pane,
            float w, float h, float glassBottom, float entry) {
            const float post = .08f;
            float glassTop = HeaderBottom;
            float glassHeight = Mathf.Max(.05f, glassTop - glassBottom);
            float glassMid = (glassBottom + glassTop) * .5f;
            void Glazed(float x, float y, float seat, float span, bool alongY = false) {
                float bottom = seat + .022f;
                pane(x, y, (bottom + glassTop) * .5f,
                    alongY ? .025f : span, alongY ? span : .025f, glassTop - bottom);
                // Two lips cover the glass edge. The pane stays clear of the countertop and base of the shoe.
                void Shoe(float offset, float start, float width, float height) =>
                    box(x + (alongY ? offset : 0f), y + (alongY ? 0f : offset), seat + start + height * .5f,
                        alongY ? width : span, alongY ? span : width, height, SlotRubber, 1);
                Shoe(0f, .001f, .045f, .019f);
                Shoe(-.0175f, .02f, .008f, .013f);
                Shoe(.0175f, .02f, .008f, .013f);
            }
            foreach (float x in new[] { -w * .5f + post * .5f, w * .5f - post * .5f }) {
                foreach (float planY in new[] { -h * .5f + post * .5f, h * .5f - post * .5f })
                    box(x, planY, glassMid, post, post, glassHeight, SlotDarkSteel, 1);
                Glazed(x, 0f, glassBottom, h - 2 * post, true);
            }
            float back = h * .5f - .04f;
            if (entry > 0f) {
                float wing = w * .5f - post - entry * .5f - .025f;
                foreach (float side in new[] { -1f, 1f }) {
                    Glazed(side * (entry * .5f + .025f + wing * .5f), back, glassBottom, wing);
                    box(side * (entry * .5f + .025f), back, glassMid, .05f, .08f, glassHeight, SlotSteel, 1);
                }
            } else {
                Glazed(0f, back, glassBottom, w - 2 * post);
            }
            int bays = Mathf.Max(1, Mathf.FloorToInt((w - .16f) / 1.6f));
            float bayWidth = (w - 2 * post) / bays;
            for (int i = 0; i < bays; i++) {
                float x = -w * .5f + post + bayWidth * (i + .5f);
                float sill = glassBottom + .16f;
                Glazed(x, -h * .5f + .04f, sill - .016f, bayWidth - .03f);
                if (i > 0) box(x - bayWidth * .5f, -h * .5f + .04f, glassMid, .03f, .06f, glassHeight, SlotDarkSteel, 1);
                WindowNotice(box, x, -h * .5f + .026f, bayWidth, i);
            }
        }

        static void WindowNotice(FittingBox box, float x, float y, float width, int bay) {
            box(x, y, 1.54f, width - .05f, .001f, .037f, SlotWhite);
            float noticeWidth = Mathf.Min(.26f, width * .4f);
            float noticeX = x + width * (bay % 2 == 0 ? -.29f : .29f);
            box(noticeX, y, 1.77f, noticeWidth, .001f, .23f, SlotWhite);
            box(noticeX, y - .001f, 1.852f, noticeWidth - .004f, .001f, .06f, SlotBlue);
            foreach (float z in new[] { 1.793f, 1.769f, 1.745f })
                box(noticeX + noticeWidth * .14f, y - .001f, z, noticeWidth * .58f, .001f, .008f, SlotDarkSteel);
            box(noticeX - noticeWidth * .32f, y - .001f, 1.769f, noticeWidth * .16f, .001f, .058f, SlotBlue);
        }

        static void CounterFittings(GeometryKit kit, FittingBox box, Quaternion yaw, bool info,
            float w, float h, float depth, float top, float entry) {
            void Screen(float x, float y, float z, float width, float height, int slot) =>
                kit.LocalBoxMesh(Vector3.zero, yaw, new Vector3(x, z, y), new Vector3(width, height, .002f),
                    ScreenCube(), slot, lastTier: 1);

            var desks = StationBoothLayout.Workstations(info, w, h);
            float y0 = -h * .5f;
            foreach (var desk in desks) {
                var origin = yaw * new Vector3(desk.X, 0f, desk.Y);
                var facing = yaw * Quaternion.Euler(0f, -90f * desk.Turn, 0f);
                void DeskBox(float x0, float y, float z, float width, float length, float height, int slot, int lastTier = 0) =>
                    kit.LocalBox(origin, facing, new Vector3(x0, z, y), new Vector3(width, height, length), slot, lastTier);
                const float x = 0f;
                float screenY = desk.ScreenDepth;
                int casing = desk.Turn == 0 ? SlotBlack : SlotRubber;
                DeskBox(x, screenY, top + .0175f, .28f, .18f, .035f, casing, 1);
                DeskBox(x, screenY, top + .10f, .036f, .04f, .15f, SlotDarkSteel, 1);
                DeskBox(x, screenY, top + .23f, .34f, .045f, .23f, casing, 1);
                kit.LocalBoxMesh(origin, facing, new Vector3(x, top + .23f, screenY + .024f),
                    new Vector3(.30f, .19f, .002f), DesktopScreenCube(), SlotDesktop, lastTier: 1);
                DeskBox(x, screenY - .024f, top + .195f, .18f, .01f, .095f, SlotDarkSteel);
                if (entry <= 0f) continue;

                float shelfY = depth + .16f;
                DeskBox(x + .04f, shelfY, .74f, .58f, .32f, .045f, SlotWorktop, 1);
                foreach (float dx in new[] { -.17f, .25f })
                    DeskBox(x + dx, shelfY - .08f, .68f, .04f, .16f, .075f, SlotDarkSteel);
                float inputY = shelfY + .025f;
                DeskBox(x - .04f, inputY, .773f, .32f, .123f, .021f, SlotRubber);
                foreach (float dy in new[] { -.039f, -.013f, .013f, .039f })
                    DeskBox(x - .04f, inputY + dy, .786f, .28f, .012f, .005f, SlotDarkSteel);
                DeskBox(x + .19f, inputY, .765f, .13f, .15f, .005f, SlotBlue);
                DeskBox(x + .19f, inputY, .769f, .122f, .142f, .004f, SlotDarkSteel);
                DeskBox(x + .19f, inputY - .009f, .782f, .058f, .093f, .022f, SlotRubber);
                DeskBox(x + .19f, inputY - .006f, .796f, .047f, .08f, .012f, SlotDarkSteel);
                DeskBox(x + .19f, inputY - .035f, .803f, .008f, .02f, .008f, SlotSteel);
                if (desk.Turn == 3) {
                    DeskBox(-.44f, screenY, top + .026f, .19f, .19f, .052f, SlotDarkSteel);
                    DeskBox(-.49f, screenY, top + .065f, .044f, .17f, .03f, SlotRubber);
                    foreach (float dy in new[] { -.045f, 0f, .045f })
                        DeskBox(-.414f, screenY + dy, top + .054f, .052f, .016f, .007f, SlotWhite);
                } else if (desk.Turn == 1) {
                    DeskBox(-.42f, screenY, top + .017f, .24f, .23f, .034f, SlotDarkSteel);
                    DeskBox(-.42f, screenY, top + .041f, .21f, .19f, .017f, SlotWhite);
                    DeskBox(-.47f, screenY + .067f, top + .051f, .08f, .024f, .004f, SlotBlue);
                }
            }
            if (entry <= 0f) return;

            float run = w - 2f * depth;
            box(0f, y0 + .011f, .68f, run, .012f, .032f, info ? SlotBlue : SlotDarkSteel);
            int panels = Mathf.CeilToInt(run);
            for (int panel = 1; info && panel < panels; panel++)
                box(run * (panel / (float)panels - .5f), y0 + .012f, .375f, .006f, .008f, .49f, SlotDarkSteel);

            float clipboardX = -w * .5f + depth * .6f;
            float clipboardY = y0 + h * .47f;
            box(clipboardX, clipboardY, top + .006f, .193f, .263f, .012f, SlotBlue);
            box(clipboardX, clipboardY + .005f, top + .013f, .169f, .217f, .004f, SlotWhite);
            box(clipboardX, clipboardY + .107f, top + .021f, .069f, .028f, .012f, SlotSteel);
            foreach (float dy in new[] { -.064f, -.04f, -.016f })
                box(clipboardX, clipboardY + dy, top + .0155f, .121f, .003f, .001f, SlotDarkSteel);
            box(clipboardX + .116f, clipboardY - .03f, top + .007f, .012f, .13f, .014f, SlotDarkSteel);
            box(clipboardX + .116f, clipboardY + .035f, top + .009f, .016f, .038f, .018f, SlotBlue);

            float leafletX = w * .5f - depth * .57f, leafletY = y0 + h * .28f;
            box(leafletX, leafletY, top + .016f, .225f, .285f, .032f, SlotDarkSteel);
            box(leafletX, leafletY, top + .037f, .19f, .25f, .012f, SlotWhite);
            box(leafletX, leafletY + .067f, top + .044f, .172f, .025f, .002f, SlotBlue);

            float wing = (run - entry) * .5f;
            float cabinetWidth = Mathf.Min(.66f, wing - .08f);
            float rearY = h * .5f - depth;
            float right = (run - wing) * .5f;
            float left = -right;
            foreach (float x in new[] { left, right }) {
                box(x, rearY - .003f, .5f, cabinetWidth + .02f, .012f, .68f, SlotDarkSteel);
                box(x, rearY - .012f, .5f, cabinetWidth, .012f, .655f, info ? SlotWhite : SlotBinSteel);
                box(x, rearY - .031f, .743f, .13f, .028f, .019f, SlotSteel);
            }
            float trayY = h * .5f - depth * .55f;
            box(left, trayY, top + .021f, .25f, .32f, .042f, SlotDarkSteel);
            box(left, trayY - .014f, top + .046f, .207f, .258f, .014f, SlotWhite);
            foreach (float dy in new[] { -.06f, -.025f, .02f })
                box(left, trayY + dy, top + .054f, .165f, .008f, .002f, SlotSteel);
            box(right, trayY, top + .025f, .116f, .092f, .05f, SlotDarkSteel);
            box(right, trayY + .008f, top + .12f, .072f, .055f, .16f, SlotRubber);
            box(right + .021f, trayY + .013f, top + .238f, .011f, .011f, .085f, SlotRubber);

            if (info) {
                float x = w * .5f - .34f;
                box(x, y0 + .23f, top + .018f, .36f, .24f, .036f, SlotRubber);
                box(x, y0 + .21f, top + .184f, .42f, .095f, .30f, SlotDarkSteel, 1);
                Screen(x, y0 + .161f, top + .184f, .375f, .252f, SlotScreen);
                box(x - .32f, y0 + .39f, top + .025f, .18f, .19f, .05f, SlotSteel);
                box(x - .32f, y0 + .39f, top + .054f, .15f, .15f, .012f, SlotWhite);
            } else {
                float cardX = desks[0].X + .29f;
                box(cardX, y0 + .16f, top + .047f, .19f, .17f, .094f, SlotRubber);
                box(cardX, y0 + .141f, top + .095f, .14f, .076f, .004f, SlotBlue);
                foreach (float dx in new[] { -.04f, 0f, .04f })
                    box(cardX + dx, y0 + .21f, top + .096f, .025f, .017f, .005f, SlotWhite);
                box(0f, y0 + .419f, top + .059f, .24f, .20f, .118f, SlotBlack);
                box(0f, y0 + .401f, top + .119f, .17f, .028f, .004f, SlotDarkSteel);
                box(0f, y0 + .368f, top + .123f, .125f, .079f, .005f, SlotWhite);
            }
        }

        /// <summary>
        /// Build a closed, flat-shaded, outward-wound prism extruded along canonical <c>planY</c>
        /// (<c>z</c> in Unity local space) from <paramref name="z0"/> to <paramref name="z1"/> for
        /// an x-monotone vertical strip profile (<c>xs[i]</c>, <c>bottoms[i]..tops[i]</c>).
        /// Matches <c>BoothModel.ts</c> <c>profile()</c> with zero internal faces.
        /// </summary>
        static Mesh BuildProfilePrism(float[] xs, float[] bottoms, float[] tops, float z0, float z1, string name) {
            int segs = xs.Length - 1;
            var verts = new List<Vector3>((segs * 4 + 2) * 4);
            var norms = new List<Vector3>((segs * 4 + 2) * 4);
            var uvs = new List<Vector2>((segs * 4 + 2) * 4);
            var tris = new List<int>((segs * 4 + 2) * 6);

            void Quad(Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 outward,
                Vector2 uv0, Vector2 uv1, Vector2 uv2, Vector2 uv3) {
                var normal = outward.normalized;
                int start = verts.Count;
                verts.Add(p0); verts.Add(p1); verts.Add(p2); verts.Add(p3);
                norms.Add(normal); norms.Add(normal); norms.Add(normal); norms.Add(normal);
                uvs.Add(uv0); uvs.Add(uv1); uvs.Add(uv2); uvs.Add(uv3);
                bool flip = Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), normal) < 0f;
                if (flip) {
                    tris.Add(start); tris.Add(start + 2); tris.Add(start + 1);
                    tris.Add(start); tris.Add(start + 3); tris.Add(start + 2);
                } else {
                    tris.Add(start); tris.Add(start + 1); tris.Add(start + 2);
                    tris.Add(start); tris.Add(start + 2); tris.Add(start + 3);
                }
            }

            float xOrigin = xs[0];
            float depth = z1 - z0;
            for (int i = 0; i < segs; i++) {
                float x0 = xs[i], x1 = xs[i + 1];
                if (x1 - x0 <= 1e-5f) continue;
                float b0 = bottoms[i], b1 = bottoms[i + 1];
                float t0 = tops[i], t1 = tops[i + 1];
                float u0 = x0 - xOrigin, u1 = x1 - xOrigin;

                // Front cap (planY = z0, outward = -Z)
                Quad(
                    new Vector3(x0, b0, z0), new Vector3(x0, t0, z0),
                    new Vector3(x1, t1, z0), new Vector3(x1, b1, z0),
                    Vector3.back,
                    new Vector2(u0, b0), new Vector2(u0, t0),
                    new Vector2(u1, t1), new Vector2(u1, b1));

                // Back cap (planY = z1, outward = +Z)
                Quad(
                    new Vector3(x1, b1, z1), new Vector3(x1, t1, z1),
                    new Vector3(x0, t0, z1), new Vector3(x0, b0, z1),
                    Vector3.forward,
                    new Vector2(u1, b1), new Vector2(u1, t1),
                    new Vector2(u0, t0), new Vector2(u0, b0));

                // Top surface (along (x0, t0) -> (x1, t1), outward = (-(t1-t0), x1-x0, 0))
                var topNormal = new Vector3(-(t1 - t0), x1 - x0, 0f);
                Quad(
                    new Vector3(x0, t0, z0), new Vector3(x0, t0, z1),
                    new Vector3(x1, t1, z1), new Vector3(x1, t1, z0),
                    topNormal,
                    new Vector2(u0, 0f), new Vector2(u0, depth),
                    new Vector2(u1, depth), new Vector2(u1, 0f));

                // Bottom surface (along (x0, b0) -> (x1, b1), outward = (b1-b0, -(x1-x0), 0))
                var botNormal = new Vector3(b1 - b0, -(x1 - x0), 0f);
                Quad(
                    new Vector3(x0, b0, z1), new Vector3(x0, b0, z0),
                    new Vector3(x1, b1, z0), new Vector3(x1, b1, z1),
                    botNormal,
                    new Vector2(u0, depth), new Vector2(u0, 0f),
                    new Vector2(u1, 0f), new Vector2(u1, depth));
            }

            // Left end cap (x = xs[0], outward = -X)
            Quad(
                new Vector3(xs[0], bottoms[0], z1), new Vector3(xs[0], tops[0], z1),
                new Vector3(xs[0], tops[0], z0), new Vector3(xs[0], bottoms[0], z0),
                Vector3.left,
                new Vector2(depth, bottoms[0]), new Vector2(depth, tops[0]),
                new Vector2(0f, tops[0]), new Vector2(0f, bottoms[0]));

            // Right end cap (x = xs[segs], outward = +X)
            Quad(
                new Vector3(xs[segs], bottoms[segs], z0), new Vector3(xs[segs], tops[segs], z0),
                new Vector3(xs[segs], tops[segs], z1), new Vector3(xs[segs], bottoms[segs], z1),
                Vector3.right,
                new Vector2(0f, bottoms[segs]), new Vector2(0f, tops[segs]),
                new Vector2(depth, tops[segs]), new Vector2(depth, bottoms[segs]));

            var mesh = new Mesh { name = name };
            mesh.SetVertices(verts);
            mesh.SetNormals(norms);
            mesh.SetUVs(0, uvs);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        static Material ExtractNamedMaterial(GameObject prefab, string targetName) {
            if (!prefab || string.IsNullOrEmpty(targetName)) return null;
            foreach (var renderer in prefab.GetComponentsInChildren<MeshRenderer>(true)) {
                var shared = renderer.sharedMaterials;
                for (int i = 0; i < shared.Length; i++) {
                    var mat = shared[i];
                    if (!mat) continue;
                    if (string.Equals(OutdoorModuleViews.MaterialBaseName(mat.name), targetName, StringComparison.OrdinalIgnoreCase))
                        return mat;
                }
            }
            return null;
        }

        /// <summary>
        /// The footprint centre at the cell's floor top. `BoothModel` draws its canonical
        /// room in **world axes** and owns its orientation through `cfg.front`; the saved
        /// <c>rot</c> is not a turn of a booth (the source never reads it), so neither the
        /// pivot nor the geometry may follow it.
        /// </summary>
        static Vector3 Pivot(ModuleFacts module, float lift = 0f) {
            double ox = (Mathf.Max(1, module.Width) - 1) * .5;
            double oy = (Mathf.Max(1, module.Depth) - 1) * .5;
            if (module.Axis != 0) StationBlockAxis.RotateLocal(module.Axis / 90.0, ox, oy, out ox, out oy);
            var document = new Vector3(
                module.X + .5f + (module.HasRailOffset ? (float)module.RailOffsetX : 0f) + (float)ox,
                module.Y + .5f + (module.HasRailOffset ? (float)module.RailOffsetY : 0f) + (float)oy,
                (float)module.ExactZ + 1f + lift);
            return StationCoordinates.Point(document);
        }

        static void DestroyNow(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }

        /// <summary>
        /// The booth's unit cube. RCA 15 §3: this used to be a hand-built 8-vertex box whose
        /// index table did not match its own bit order (x = bit 0, y = bit 1, z = bit 2), so
        /// every quad was a bowtie and `RecalculateNormals` smoothed the shell into artifacts.
        /// The opening builder's cube is already per-face with correct winding and normals, so
        /// the booth reuses it rather than carrying a second table.
        /// </summary>
        static void AddCeilingMountHardware(
            GeometryKit kit, Quaternion yaw,
            float x, float y, float ceilingZ,
            float flangeW, float flangeD, float flangeH,
            float rodSize, float housingTopZ, int rodSlot) {
            void HwBox(float lx, float planY, float elevation, float sx, float sy, float sz, int slot) =>
                kit.LocalBox(Vector3.zero, yaw, new Vector3(lx, elevation, planY),
                    new Vector3(sx, sz, sy), slot, lastTier: 0);
            void HwCyl(float lx, float planY, float elevation, float radius, float height, bool alongPlanY, int segs, int slot) {
                var size = alongPlanY ? new Vector3(radius, radius, height) : new Vector3(radius, height, radius);
                kit.LocalBoxMesh(Vector3.zero, yaw, new Vector3(lx, elevation, planY),
                    size, UnitCylinder(segs, alongPlanY), slot, lastTier: 0);
            }

            float flangeBotZ = ceilingZ - flangeH;
            float bx = flangeW * 0.34f;
            float by = flangeD * 0.34f;
            float boltR = Mathf.Max(0.0045f, Mathf.Min(0.0075f, flangeW * 0.048f));
            foreach (float sx in new[] { -bx, bx }) {
                foreach (float sy in new[] { -by, by }) {
                    HwCyl(x + sx, y + sy, flangeBotZ - 0.002f, boltR * 1.45f, 0.004f, false, 8, SlotSteel);
                    HwCyl(x + sx, y + sy, flangeBotZ - 0.007f, boltR, 0.008f, false, 6, SlotSteel);
                }
            }

            float collarR = rodSize * 0.92f;
            HwCyl(x, y, flangeBotZ - 0.008f, collarR * 1.12f, 0.014f, false, 8, rodSlot);
            HwCyl(x, y, flangeBotZ - 0.020f, collarR * 0.95f, 0.010f, false, 6, SlotSteel);

            float yokeW = Mathf.Max(rodSize * 1.95f, 0.072f);
            float yokeD = Mathf.Max(rodSize * 1.85f, 0.068f);
            const float saddleH = 0.014f;
            HwBox(x, y, housingTopZ + saddleH * 0.5f, yokeW, yokeD, saddleH, rodSlot);
            foreach (float sx in new[] { -yokeW * 0.34f, yokeW * 0.34f }) {
                HwCyl(x + sx, y, housingTopZ + saddleH + 0.003f, 0.0045f, 0.006f, false, 6, SlotSteel);
            }
            const float earH = 0.032f;
            const float earT = 0.008f;
            float earOffset = rodSize * 0.5f + earT * 0.5f + 0.001f;
            foreach (float sy in new[] { -earOffset, earOffset }) {
                HwBox(x, y + sy, housingTopZ + saddleH + earH * 0.5f, rodSize * 1.32f, earT, earH, rodSlot);
            }
            HwCyl(x, y, housingTopZ + saddleH + earH * 0.54f, 0.0055f, rodSize + earT * 2f + 0.014f, true, 6, SlotSteel);
            HwCyl(x, y, housingTopZ + saddleH + earH + 0.007f, collarR * 0.92f, 0.010f, false, 6, SlotSteel);
        }

        internal static Mesh BuildUnitCylinder(int segs, bool alongZ, string name) {
            var verts = new List<Vector3>(segs * 6 + 2);
            var norms = new List<Vector3>(segs * 6 + 2);
            var uvs = new List<Vector2>(segs * 6 + 2);
            var tris = new List<int>(segs * 12);
            float step = Mathf.PI * 2f / segs;
            var rot = alongZ ? Quaternion.Euler(90f, 0f, 0f) : Quaternion.identity;

            for (int i = 0; i < segs; i++) {
                float a0 = i * step;
                float a1 = (i + 1) * step;
                float mid = (i + 0.5f) * step;
                float c0 = Mathf.Cos(a0), s0 = Mathf.Sin(a0);
                float c1 = Mathf.Cos(a1), s1 = Mathf.Sin(a1);
                var n = rot * new Vector3(Mathf.Cos(mid), 0f, Mathf.Sin(mid));
                int idx = verts.Count;
                verts.Add(rot * new Vector3(c0, -0.5f, s0));
                verts.Add(rot * new Vector3(c0,  0.5f, s0));
                verts.Add(rot * new Vector3(c1,  0.5f, s1));
                verts.Add(rot * new Vector3(c1, -0.5f, s1));
                norms.Add(n); norms.Add(n); norms.Add(n); norms.Add(n);
                float u0 = i / (float)segs;
                float u1 = (i + 1) / (float)segs;
                uvs.Add(new Vector2(u0, 0f)); uvs.Add(new Vector2(u0, 1f));
                uvs.Add(new Vector2(u1, 1f)); uvs.Add(new Vector2(u1, 0f));
                tris.Add(idx); tris.Add(idx + 1); tris.Add(idx + 2);
                tris.Add(idx); tris.Add(idx + 2); tris.Add(idx + 3);
            }

            var topNorm = rot * Vector3.up;
            int topCenter = verts.Count;
            verts.Add(rot * new Vector3(0f, 0.5f, 0f));
            norms.Add(topNorm);
            uvs.Add(new Vector2(0.5f, 0.5f));
            for (int i = 0; i < segs; i++) {
                float a = i * step;
                float c = Mathf.Cos(a), s = Mathf.Sin(a);
                verts.Add(rot * new Vector3(c, 0.5f, s));
                norms.Add(topNorm);
                uvs.Add(new Vector2(0.5f + 0.5f * c, 0.5f + 0.5f * s));
            }
            for (int i = 0; i < segs; i++) {
                int v0 = topCenter + 1 + i;
                int v1 = topCenter + 1 + ((i + 1) % segs);
                tris.Add(topCenter); tris.Add(v1); tris.Add(v0);
            }

            var botNorm = rot * Vector3.down;
            int botCenter = verts.Count;
            verts.Add(rot * new Vector3(0f, -0.5f, 0f));
            norms.Add(botNorm);
            uvs.Add(new Vector2(0.5f, 0.5f));
            for (int i = 0; i < segs; i++) {
                float a = i * step;
                float c = Mathf.Cos(a), s = Mathf.Sin(a);
                verts.Add(rot * new Vector3(c, -0.5f, s));
                norms.Add(botNorm);
                uvs.Add(new Vector2(0.5f + 0.5f * c, 0.5f + 0.5f * s));
            }
            for (int i = 0; i < segs; i++) {
                int v0 = botCenter + 1 + i;
                int v1 = botCenter + 1 + ((i + 1) % segs);
                tris.Add(botCenter); tris.Add(v0); tris.Add(v1);
            }

            var mesh = new Mesh { name = name };
            mesh.SetVertices(verts);
            mesh.SetNormals(norms);
            mesh.SetUVs(0, uvs);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh BuildCube(bool flipV, string name, float u0 = 0f, float u1 = 1f, float v0 = 0f, float v1 = 1f) {
            var source = OpeningBuilder.UnitCube;
            var mesh = new Mesh { name = name };
            mesh.vertices = source.vertices;
            mesh.normals = source.normals;
            var sourceUvs = source.uv;
            bool remap = flipV || u0 != 0f || u1 != 1f || v0 != 0f || v1 != 1f;
            if (remap) {
                var uvs = new Vector2[sourceUvs.Length];
                for (int i = 0; i < sourceUvs.Length; i++) {
                    float u = u0 + sourceUvs[i].x * (u1 - u0);
                    float rawV = flipV ? 1f - sourceUvs[i].y : sourceUvs[i].y;
                    float v = v0 + rawV * (v1 - v0);
                    uvs[i] = new Vector2(u, v);
                }
                mesh.uv = uvs;
            } else {
                mesh.uv = sourceUvs;
            }
            mesh.triangles = source.triangles;
            mesh.RecalculateBounds();
            return mesh;
        }
    }
}
