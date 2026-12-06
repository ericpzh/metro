using System;
using System.Collections.Generic;
using Metro.Build;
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
                    materials[StationMaterials.Steel],
                    materials[StationMaterials.Steel],
                    materials[StationMaterials.Light],
                    materials[StationMaterials.Light],
                    materials[StationMaterials.Line],
                    materials[StationMaterials.Dark],
                    materials[StationMaterials.Line],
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
                var binSteel = Brushed("booth stainless panels", new Color32(0xce, 0xce, 0xc6, 255));
                var steel = sharedSteel ?? Brushed("booth stainless trim", new Color32(0xb7, 0xbd, 0xc4, 255));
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
                Material PanelFinish(string name, Texture map) {
                    var panel = Brushed(name, new Color32(255, 255, 255, 255));
                    if (panel.HasProperty("_BaseMap")) panel.SetTexture("_BaseMap", map);
                    if (panel.HasProperty("_Metallic")) panel.SetFloat("_Metallic", .24f);
                    if (panel.HasProperty("_Smoothness")) panel.SetFloat("_Smoothness", .56f);
                    return panel;
                }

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
                    PanelFinish("booth stainless 1x1", LiftArt.SteelPanel1x1()),
                    PanelFinish("booth stainless 2x1", LiftArt.SteelPanel2x1()),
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

        static Mesh cube;
        static Mesh screenCube;

        /// <summary>
        /// Port of <c>sim/booths.ts:boothScreenPositions</c> in canonical centred booth coordinates
        /// (<c>x ∈ [-w/2, w/2]</c>, <c>planY ∈ [-h/2, h/2]</c>). Keeps every monitor base and bezel
        /// fully supported on flat full-height counter surface without overhanging the info slope or edges.
        /// </summary>
        public static void ComputeScreenLayout(bool info, float w, float h, out float screenY, out float[] screenXs) {
            float x0 = -w * .5f;
            float x1 = w * .5f;
            float y0 = -h * .5f;
            float inset = Mathf.Min(.55f, Mathf.Min(w / 3f, h / 3f));
            float a = x0 + inset;
            float b = x1 - inset;
            float mid = (a + b) * .5f;
            float run = Mathf.Max(.1f, b - a);

            float minY = y0 + (info ? .04f : .07f) + .09f;
            float maxY = y0 + inset - .09f - .02f;
            screenY = minY <= maxY ? Mathf.Clamp(y0 + inset * .67f, minY, maxY) : y0 + inset * .55f;

            if (info) {
                float lowWidth = Mathf.Min(.9f, run * .36f);
                float shoulder = Mathf.Min(.32f, run * .16f);
                float shoulderLeft = mid - lowWidth * .5f - shoulder;
                float minX = x0 + .23f;
                float maxX = shoulderLeft - .21f;
                float preferred = a + run * .16f;
                if (minX <= maxX) {
                    screenXs = new[] { Mathf.Clamp(preferred, minX, maxX) };
                    return;
                }
                if (shoulderLeft - x0 >= .32f) {
                    screenXs = new[] { (x0 + shoulderLeft) * .5f };
                    return;
                }
                screenXs = Array.Empty<float>();
                return;
            }

            float safeMin = x0 + .29f;
            float safeMax = x1 - .29f;
            float leftX = Mathf.Max(safeMin, a + run * .2f);
            float rightX = Mathf.Min(safeMax, b - run * .2f);
            if (rightX - leftX >= .44f) {
                screenXs = new[] { leftX, rightX };
                return;
            }
            if (safeMin <= safeMax) {
                screenXs = new[] { mid };
                return;
            }
            screenXs = Array.Empty<float>();
        }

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
            double cx = module.X + width * .5;
            double cy = module.Y + depthPlan * .5;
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
            for (int i = 0; i < 4; i++) {
                StationCeilingMounts.RotateLocal(front, locals[i].lx, locals[i].ly, out double rx, out double ry);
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
            StationCeilingMounts.RotateLocal(-roof.Rotation, cellX - roof.X, cellY - roof.Y, out double cellLocalX, out double cellLocalY);
            if (cellLocalX < -CeilingEps || cellLocalX >= rw - CeilingEps || cellLocalY < -CeilingEps || cellLocalY >= rd - CeilingEps) {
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
            StationCeilingMounts.RotateLocal(-roof.Rotation, wx - (roof.X + 0.5), wy - (roof.Y + 0.5), out _, out double localY);
            double drop = string.Equals(variant, "canopy", StringComparison.Ordinal) ? StationRoofRules.Drop : 0.0;
            double ridgeZ = StationRoofRules.Ridge - drop;
            double eaveZ = StationRoofRules.Eave - drop;
            double crestY = (rd - 1) * 0.5;
            double span = Math.Min(1.0, Math.Abs(localY - crestY) / (rd * 0.5));
            z = roof.Z + 1.0 + ridgeZ - (ridgeZ - eaveZ) * span;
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
                    const float laminate = .04f;
                    float fullH = top + cap - .11f - laminate;
                    float fullZ = .11f + fullH * .5f;
                    float worktop = top + cap - laminate * .5f;
                    foreach (float x in new[] { -w * .5f + inset * .5f, w * .5f - inset * .5f }) {
                        Box(x, 0f, fullZ, inset, h, fullH, SlotWhite);
                        Box(x, 0f, worktop, inset, h, laminate, SlotWorktop);
                    }
                    foreach (var (left, right) in RearRuns(a, b)) {
                        Box((left + right) * .5f, h * .5f - inset * .5f, fullZ, right - left, inset, fullH, SlotWhite);
                        Box((left + right) * .5f, h * .5f - inset * .5f, worktop, right - left, inset, laminate, SlotWorktop);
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
                    var topPrism = BuildProfilePrism(xs, laminateBase, topLine, y0 + frontInset, y0 + inset, "booth info laminate");
                    tempMeshes.Add(topPrism);
                    kit.LocalMesh(Vector3.zero, yaw, topPrism, SlotWorktop);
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
                Box(mid, -h * .5f + .015f, .055f, w, .03f, .11f, kick, lastTier: 1);
                foreach (var (left, right) in RearRuns(-w * .5f, w * .5f))
                    Box((left + right) * .5f, h * .5f - .015f, .055f, right - left, .03f, .11f, kick, lastTier: 1);
                foreach (float x in new[] { -w * .5f + .015f, w * .5f - .015f })
                    Box(x, 0f, .055f, .03f, h, .11f, kick, lastTier: 1);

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
                            float ceilLocal = headerCeilings[i] - floorTop;
                            float drop = Mathf.Max(0f, ceilLocal - HeaderTop);
                            if (drop > .04f) {
                                float rodH = drop - .04f;
                                Box(corners[i].rx, corners[i].ry, HeaderTop + rodH * .5f, .05f, .05f, rodH, SlotSteel, lastTier: 1);
                                Box(corners[i].rx, corners[i].ry, ceilLocal - .02f, .14f, .14f, .04f, SlotDarkSteel, lastTier: 0);
                            } else if (drop > .005f) {
                                Box(corners[i].rx, corners[i].ry, HeaderTop + drop * .5f, .14f, .14f, drop, SlotDarkSteel, lastTier: 0);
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
            view.transform.SetPositionAndRotation(Pivot(module, lift), Quaternion.identity);
            return true;
        }

        delegate void FittingBox(float x, float planY, float elevation, float width, float depth, float height, int slot, int lastTier = 0);

        static void Glaze(FittingBox box, Action<float, float, float, float, float, float> pane,
            float w, float h, float glassBottom, float entry) {
            const float post = .08f;
            float glassTop = HeaderBottom;
            float glassHeight = Mathf.Max(.05f, glassTop - glassBottom);
            float glassMid = (glassBottom + glassTop) * .5f;
            foreach (float x in new[] { -w * .5f + post * .5f, w * .5f - post * .5f }) {
                foreach (float planY in new[] { -h * .5f + post * .5f, h * .5f - post * .5f })
                    box(x, planY, glassMid, post, post, glassHeight, SlotDarkSteel, 1);
                pane(x, 0f, glassMid, .025f, h - 2 * post, glassHeight);
            }
            float back = h * .5f - .04f;
            if (entry > 0f) {
                float wing = w * .5f - post - entry * .5f - .025f;
                foreach (float side in new[] { -1f, 1f }) {
                    pane(side * (entry * .5f + .025f + wing * .5f), back, glassMid, wing, .025f, glassHeight);
                    box(side * (entry * .5f + .025f), back, glassMid, .05f, .08f, glassHeight, SlotSteel, 1);
                }
            } else {
                pane(0f, back, glassMid, w - 2 * post, .025f, glassHeight);
            }
            int bays = Mathf.Max(1, Mathf.FloorToInt((w - .16f) / 1.6f));
            float bayWidth = (w - 2 * post) / bays;
            for (int i = 0; i < bays; i++) {
                float x = -w * .5f + post + bayWidth * (i + .5f);
                float sill = glassBottom + .16f;
                pane(x, -h * .5f + .04f, (sill + glassTop) * .5f, bayWidth - .03f, .025f, glassTop - sill);
                box(x, -h * .5f + .04f, sill, bayWidth - .03f, .045f, .035f, SlotSteel, 1);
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

            ComputeScreenLayout(info, w, h, out float screenY, out var screens);
            float y0 = -h * .5f;
            foreach (float x in screens) {
                box(x, screenY, top + .0175f, .28f, .18f, .035f, SlotBlack, 1);
                box(x, screenY, top + .10f, .036f, .04f, .15f, SlotDarkSteel, 1);
                box(x, screenY, top + .23f, .34f, .045f, .23f, SlotBlack, 1);
                Screen(x, screenY + .024f, top + .23f, .30f, .19f, SlotDesktop);
                box(x, screenY - .024f, top + .195f, .18f, .01f, .095f, SlotDarkSteel);
                if (entry <= 0f) continue;

                float shelfY = y0 + depth + .16f;
                box(x + .04f, shelfY, .74f, .58f, .32f, .045f, SlotWhite, 1);
                foreach (float dx in new[] { -.17f, .25f })
                    box(x + dx, shelfY - .08f, .68f, .04f, .16f, .075f, SlotDarkSteel);
                float inputY = shelfY + .025f;
                box(x - .04f, inputY, .773f, .32f, .123f, .021f, SlotRubber);
                foreach (float dy in new[] { -.039f, -.013f, .013f, .039f })
                    box(x - .04f, inputY + dy, .786f, .28f, .012f, .005f, SlotDarkSteel);
                box(x + .19f, inputY, .766f, .12f, .14f, .007f, SlotDarkSteel);
                box(x + .19f, inputY - .01f, .783f, .046f, .069f, .028f, SlotRubber);
            }
            if (entry <= 0f) return;

            float run = w - 2f * depth;
            box(0f, y0 + .011f, .68f, run, .012f, .032f, info ? SlotBlue : SlotDarkSteel);
            int panels = Mathf.CeilToInt(run);
            for (int panel = 1; panel < panels; panel++)
                box(run * (panel / (float)panels - .5f), y0 + .012f, .375f, .006f, .008f, .49f, SlotDarkSteel);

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
                float cardX = screens[0] + .29f;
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
            var document = new Vector3(
                module.X + Mathf.Max(1, module.Width) * .5f,
                module.Y + Mathf.Max(1, module.Depth) * .5f,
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
        static Mesh BuildCube(bool flipV, string name) {
            var source = OpeningBuilder.UnitCube;
            var mesh = new Mesh { name = name };
            mesh.vertices = source.vertices;
            mesh.normals = source.normals;
            var sourceUvs = source.uv;
            if (flipV) {
                var uvs = new Vector2[sourceUvs.Length];
                for (int i = 0; i < sourceUvs.Length; i++)
                    uvs[i] = new Vector2(sourceUvs[i].x, 1f - sourceUvs[i].y);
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
