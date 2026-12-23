// Elevator (电梯) recipe for the Unity runtime: a glazed or stainless 2 × 2 / 3 × 3 shaft
// with a moving car, built procedurally in C# from the saved module. Everything here is
// authored in Unity, not exported from the Three.js builder.
//
// Glass: a painted steel frame (corner posts, centre mullions, ring beams, roof grid)
// stands inside a skin of point-fixed laminated glass held by stainless spiders, with
// manifestation stripes and stickers on the glass at every landing. Steel: the solid
// stainless shaft carries the same landings, stickers and hoistway kit behind its walls.
// Both styles share the landing portal and hall station, the hoistway machinery (T-rails,
// counterweight, ropes, traction sheave and motor), the car interior (granite floor,
// suspended ceiling, handrails, operating panels) and the car-top kit.
//
// Moving parts beyond the car and its leaves live in `LiftAnimRig`, driven from
// `ApplyLift`: the counterweight runs opposite the car, the ropes pay out over the sheave,
// the sheave turns, the hall lanterns and car arrows light while the car travels and
// every position indicator shows the floor nearest the car.

using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>One position-indicator face whose UVs follow the car's nearest floor.</summary>
    internal sealed class LiftDisplay {
        public Mesh Mesh;
        readonly List<Vector2> uv = new List<Vector2>(6);

        public void Show(LiftArt.Cell c) {
            var a = new Vector2(c.U0, c.VBottom);
            var b = new Vector2(c.U1, c.VBottom);
            var d = new Vector2(c.U1, c.VTop);
            var e = new Vector2(c.U0, c.VTop);
            uv.Clear();
            uv.Add(a); uv.Add(b); uv.Add(d); uv.Add(a); uv.Add(d); uv.Add(e);
            if (Mesh) Mesh.SetUVs(0, uv);
        }
    }

    /// <summary>A rope whose top is fixed at the sheave and whose foot rides the car or counterweight.</summary>
    internal sealed class LiftRope {
        public Transform Node;
        public float X, Z, Top, Foot;
        public bool FollowsCabin;
    }

    /// <summary>The lift's secondary rig, posed from the car's height by <see cref="Pose"/>.</summary>
    internal sealed class LiftAnimRig {
        public Transform Counterweight;
        public float CounterweightX, CounterweightZ, CounterweightBase;
        public readonly List<LiftRope> Ropes = new List<LiftRope>();
        public Transform Sheave;
        public float SheaveRadius = 1f;
        public readonly List<GameObject> Up = new List<GameObject>();
        public readonly List<GameObject> Down = new List<GameObject>();
        public readonly List<LiftDisplay> Displays = new List<LiftDisplay>();
        /// <summary>Each served level's floor height in shaft-frame metres, and its LED cell.</summary>
        public float[] LevelY = Array.Empty<float>();
        public LiftArt.Cell[] LevelCells = Array.Empty<LiftArt.Cell>();

        int shown = -1;
        int heading = 2; // not -1/0/1, so the first pose lights the arrows
        float previousY = float.NaN;
        float lastMove;

        public int Heading => heading == 2 ? 0 : heading;

        /// <summary>Pose every secondary part for a car whose floor stands at <paramref name="cabinY"/>.</summary>
        public void Pose(float cabinY) {
            float now = Time.unscaledTime;
            int next = heading == 2 ? 0 : heading;
            if (float.IsNaN(previousY)) { previousY = cabinY; lastMove = now; next = 0; }
            else if (Mathf.Abs(cabinY - previousY) > 1e-5f) { next = cabinY > previousY ? 1 : -1; previousY = cabinY; lastMove = now; }
            else if (now - lastMove > .3f) next = 0;

            float counterweightY = CounterweightBase - cabinY;
            if (Counterweight) Counterweight.localPosition = new Vector3(CounterweightX, counterweightY, CounterweightZ);
            for (int i = 0; i < Ropes.Count; i++) {
                var rope = Ropes[i];
                if (!rope.Node) continue;
                float foot = rope.Foot + (rope.FollowsCabin ? cabinY : counterweightY);
                float length = Mathf.Max(.01f, rope.Top - foot);
                rope.Node.localPosition = new Vector3(rope.X, foot + length * .5f, rope.Z);
                rope.Node.localScale = new Vector3(1f, length, 1f);
            }
            if (Sheave) Sheave.localRotation = Quaternion.Euler(0f, 0f, -cabinY / SheaveRadius * Mathf.Rad2Deg);
            if (next != heading) {
                heading = next;
                for (int i = 0; i < Up.Count; i++) if (Up[i]) Up[i].SetActive(next > 0);
                for (int i = 0; i < Down.Count; i++) if (Down[i]) Down[i].SetActive(next < 0);
            }
            int best = 0;
            for (int i = 1; i < LevelY.Length; i++)
                if (Mathf.Abs(LevelY[i] - cabinY) < Mathf.Abs(LevelY[best] - cabinY)) best = i;
            if (best != shown && best < LevelCells.Length) {
                shown = best;
                for (int i = 0; i < Displays.Count; i++) Displays[i].Show(LevelCells[best]);
            }
        }
    }

    public static partial class VerticalModuleViews {
        // Lift detail constants (metres, × plan scale k where they follow the shaft's plan).
        const float LiftGlassPlane = .982f;
        const float LiftFrameLine = .90f;
        const float LiftGlassThickness = .012f;
        const float LiftCarHitch = 2.56f;
        const float LiftCounterweightHeight = 1.15f;
        // Steel shaft cladding: 1×2 and 1×1 brushed panels with 14 mm dark welding seams.
        const float LiftSteelPanelOuter = .988f;
        const float LiftSteelPanelThick = .012f;
        const float LiftSteelPanelGap = .014f;
        const float LiftSteelPanelUnit = .87f;
        const float LiftFootCap = .065f;

        /* ------------------------------------------------------------- kit */

        /// <summary>A face-aligned frame: origin, outward normal, viewer's right and up (document axes).</summary>
        readonly struct LiftPlane {
            public readonly Vector3 O, N, R, U;
            public LiftPlane(Vector3 origin, Vector3 normal, Vector3 up) {
                O = origin; N = normal.normalized; U = up.normalized;
                R = Vector3.Cross(-N, U);
            }
            public Vector3 At(float r, float u, float o) => O + R * r + U * u + N * o;
        }

        static readonly Vector3 DocUp = new Vector3(0f, 0f, 1f);

        /// <summary>The mesh bins one lift part emits, one per material.</summary>
        sealed class LiftBins {
            public readonly PartMesh Steel = new PartMesh(Vector3.zero), Frame = new PartMesh(Vector3.zero),
                Dark = new PartMesh(Vector3.zero), Black = new PartMesh(Vector3.zero), Glass = new PartMesh(Vector3.zero),
                Decal = new PartMesh(Vector3.zero), Red = new PartMesh(Vector3.zero), Warm = new PartMesh(Vector3.zero),
                Glow = new PartMesh(Vector3.zero), Machine = new PartMesh(Vector3.zero), Floor = new PartMesh(Vector3.zero),
                Panel2x1 = new PartMesh(Vector3.zero), Panel1x1 = new PartMesh(Vector3.zero);

            public void Flush(VerticalModuleView view, Transform parent, string prefix, LiftArt.Kit kit, Func<int, Material> material, int bodyPalette) {
                Emit(view, parent, Steel, prefix == "cabin" ? "cabin-body" : prefix, material(bodyPalette));
                Emit(view, parent, Frame, prefix + "-posts", kit.Frame);
                Emit(view, parent, Dark, prefix == "shaft" ? "guides" : prefix + "-dark", material(PaletteDark));
                Emit(view, parent, Black, prefix + "-black", kit.Black);
                Emit(view, parent, Glass, prefix + "-glass", material(PaletteLiftGlass));
                Emit(view, parent, Decal, prefix + "-decals", kit.Decal);
                Emit(view, parent, Red, prefix + "-stripes", kit.Red);
                Emit(view, parent, Warm, prefix + "-warm", material(PaletteWarm));
                Emit(view, parent, Glow, prefix + "-light", kit.Glow);
                Emit(view, parent, Machine, prefix + "-machine", kit.Machine);
                Emit(view, parent, Floor, prefix + "-floor", kit.Floor);
                Emit(view, parent, Panel2x1, prefix + "-panels-2x1", kit.Panel2x1);
                Emit(view, parent, Panel1x1, prefix + "-panels-1x1", kit.Panel1x1);
            }

            static void Emit(VerticalModuleView view, Transform parent, PartMesh bin, string name, Material material) {
                if (bin.VertexCount == 0) return;
                view.Meshes.Add(bin.Build(parent, material, name));
            }
        }

        /// <summary>Everything one lift build shares between its shell, landings, machinery and car.</summary>
        sealed class LiftBuild {
            public BuildContext Context;
            public VerticalModuleView View;
            public LiftArt.Kit Kit;
            public float K, Height, Top;
            public int Size;
            public bool Steel, AnyBack, HasExitBay;
            public int FromZ, Lowest, Highest, Main;
            public List<double> Stops;
            public List<int> Levels;
            public string[] Labels;
            public bool[] Front, Back;
            public LiftBins Shaft = new LiftBins(), Cabin = new LiftBins();
            public LiftAnimRig Anim = new LiftAnimRig();
            public Transform Frame, CabinNode;
            public float Outer => LiftOuter * K;
            public float GlassPlane => LiftGlassPlane * K;
            public float FrameLine => LiftFrameLine * K;
            public float StoryTop(int i) => (float)(Stops[i + 1] - FromZ);
            public bool Served(int level, bool back) {
                int i = Levels.IndexOf(level);
                return i >= 0 && (back ? Back[i] : Front[i]);
            }
        }

        /* ------------------------------------------------------- primitives */

        /// <summary>A printed atlas rectangle: <paramref name="outward"/> picks the visible face.</summary>
        static void Decal(PartMesh m, Vector3 centre, Vector3 right, Vector3 up, float w, float h, LiftArt.Cell cell, Vector3 outward) {
            var r = right.normalized * (w * .5f);
            var u = up.normalized * (h * .5f);
            var a = centre - r - u; var b = centre + r - u; var c = centre + r + u; var d = centre - r + u;
            var uvA = new Vector2(cell.U0, cell.VBottom); var uvB = new Vector2(cell.U1, cell.VBottom);
            var uvC = new Vector2(cell.U1, cell.VTop); var uvD = new Vector2(cell.U0, cell.VTop);
            m.TriDoc(a, b, c, outward, uvA, uvB, uvC, true);
            m.TriDoc(a, c, d, outward, uvA, uvC, uvD, true);
        }

        /// <summary>A round printed atlas disc: <paramref name="outward"/> picks the visible face.</summary>
        static void DiscDecal(PartMesh m, Vector3 centre, Vector3 right, Vector3 up, float radius, LiftArt.Cell cell, Vector3 outward, int segments = 24) {
            var r = right.normalized * radius;
            var u = up.normalized * radius;
            float uMid = (cell.U0 + cell.U1) * .5f, uRad = (cell.U1 - cell.U0) * .5f;
            float vMid = (cell.VBottom + cell.VTop) * .5f, vRad = (cell.VTop - cell.VBottom) * .5f;
            var uvCenter = new Vector2(uMid, vMid);
            for (int i = 0; i < segments; i++) {
                float a0 = 2f * Mathf.PI * i / segments, a1 = 2f * Mathf.PI * (i + 1) / segments;
                float c0 = Mathf.Cos(a0), s0 = Mathf.Sin(a0), c1 = Mathf.Cos(a1), s1 = Mathf.Sin(a1);
                var p0 = centre + r * c0 + u * s0;
                var p1 = centre + r * c1 + u * s1;
                var uv0 = new Vector2(uMid + c0 * uRad, vMid + s0 * vRad);
                var uv1 = new Vector2(uMid + c1 * uRad, vMid + s1 * vRad);
                m.TriDoc(centre, p0, p1, outward, uvCenter, uv0, uv1, true);
            }
        }

        /// <summary>A smooth-shaded round bar from <paramref name="a"/> to <paramref name="b"/>.</summary>
        static void Rod(PartMesh m, Vector3 a, Vector3 b, float radius, int segments = 10, bool capA = true, bool capB = true) {
            var axis = b - a;
            float length = axis.magnitude;
            if (length < 1e-5f) return;
            axis /= length;
            var helper = Mathf.Abs(axis.z) < .9f ? DocUp : new Vector3(1f, 0f, 0f);
            var u = Vector3.Cross(axis, helper).normalized;
            var v = Vector3.Cross(axis, u);
            for (int i = 0; i < segments; i++) {
                float a0 = 2f * Mathf.PI * i / segments, a1 = 2f * Mathf.PI * (i + 1) / segments;
                var n0 = u * Mathf.Cos(a0) + v * Mathf.Sin(a0);
                var n1 = u * Mathf.Cos(a1) + v * Mathf.Sin(a1);
                m.SmoothQuadDoc(a + n0 * radius, a + n1 * radius, b + n1 * radius, b + n0 * radius, n0, n1);
                if (capA) m.TriDoc(a, a + n1 * radius, a + n0 * radius, -axis);
                if (capB) m.TriDoc(b, b + n0 * radius, b + n1 * radius, axis);
            }
        }

        static void FBox(PartMesh m, in LiftPlane p, float r, float u, float o, float w, float d, float h) =>
            m.Box(p.At(r, u, o), new Vector3(w, d, h), RotationFromBasis(p.R, -p.N, p.U));

        static void FDecal(PartMesh m, in LiftPlane p, float r, float u, float o, float w, float h, LiftArt.Cell cell) =>
            Decal(m, p.At(r, u, o), p.R, p.U, w, h, cell, p.N);

        static void FDiscDecal(PartMesh m, in LiftPlane p, float r, float u, float o, float radius, LiftArt.Cell cell, int segments = 24) =>
            DiscDecal(m, p.At(r, u, o), p.R, p.U, radius, cell, p.N, segments);

        static void FRod(PartMesh m, in LiftPlane p, float r, float u, float o0, float o1, float radius, int segments = 12) =>
            Rod(m, p.At(r, u, o0), p.At(r, u, o1), radius, segments);

        /// <summary>A face frame for a wall whose outward normal is horizontal.</summary>
        static LiftPlane Face(Vector3 origin, Vector3 normal) => new LiftPlane(origin, normal, DocUp);

        /// <summary>A round push button: smooth dark halo ring, protruding cap and circular face disc.</summary>
        static void PushButton(LiftBins bins, in LiftPlane p, LiftArt.Cell glyph, float r, float u, float radius = .016f, PartMesh cap = null) {
            const int segments = 24;
            FRod(bins.Black, p, r, u, 0f, .003f, radius + .005f, segments);
            FRod(cap ?? bins.Steel, p, r, u, .003f, .011f, radius, segments);
            FDiscDecal(bins.Decal, p, r, u, .0114f, radius * .96f, glyph, segments);
        }

        /// <summary>A position indicator: LED window, the nearest floor's digits and the travel arrows.</summary>
        static void Indicator(LiftBuild c, Transform parent, LiftBins bins, in LiftPlane p, string label, float r, float u, float s) {
            FBox(bins.Black, p, r, u, .0012f, .09f * s, .0024f, .052f * s);
            AddLedFace(c, parent, p, r + .017f * s, u, .0026f, .042f * s, LiftArt.Led(label), display: true);
            foreach (bool up in new[] { true, false }) {
                var lamp = AddLedFace(c, parent, p, r - .024f * s, u, .0026f, .032f * s, up ? LiftArt.ArrowUp : LiftArt.ArrowDown, display: false);
                lamp.SetActive(false);
                (up ? c.Anim.Up : c.Anim.Down).Add(lamp);
            }
        }

        static GameObject AddLedFace(LiftBuild c, Transform parent, in LiftPlane p, float r, float u, float o, float size, LiftArt.Cell cell, bool display) {
            var part = new PartMesh(Vector3.zero);
            FDecal(part, p, r, u, o, size, size, cell);
            var mesh = part.BuildMesh(display ? "lift-display" : "lift-arrow");
            c.View.Meshes.Add(mesh);
            var node = NewMeshObject(display ? "lift-display" : "lift-arrow", parent, mesh, c.Kit.Led);
            if (display) c.Anim.Displays.Add(new LiftDisplay { Mesh = mesh });
            return node.gameObject;
        }

        /* ----------------------------------------------------------- build */

        static bool BuildLift(BuildContext context, VerticalModuleView view) {
            var request = context.Request;
            var config = ParseConfig(request.ConfigJson);
            var rises = ReadNumbers(config, "rises");
            int baseZ = request.FromZ;
            int topZ = request.ToZ;
            if (!request.HasEndpoints && topZ <= baseZ) {
                float span = 0f;
                for (int i = 0; i < rises.Count; i++) span += (float)rises[i];
                if (span <= 0f) span = LiftStep;
                baseZ = request.Z;
                topZ = request.Z + Mathf.RoundToInt(span);
            }
            if (topZ <= baseZ) return false;
            int fromZ = Mathf.Min(baseZ, topZ);
            int toZ = Mathf.Max(baseZ, topZ);
            float height = toZ - fromZ;
            int size = Math.Abs(config.Number("size", 2) - 3) < 1e-6 ||
                string.Equals(config.Text("size"), "large", StringComparison.Ordinal) ? 3 : 2;
            float k = size * .5f;
            bool steel = string.Equals(config.Text("style"), "steel", StringComparison.Ordinal);
            view.OpaqueShaftSidePanels = steel ? 2 : 0;
            var stops = LiftStops(fromZ, toZ, rises);
            var levels = LiftLevels(fromZ, rises);
            var doors = config.Object("doors");
            var pivot = new Vector3(request.X + k, request.Y + k, fromZ + 1f - LiftFloorSink);
            view.PivotDocument = pivot;
            view.RunLength = height;
            view.LoopSeconds = 0;
            view.Stops = stops;
            view.Levels = levels;
            context.Root.localPosition = StationCoordinates.Point(pivot);
            context.Root.localRotation = Quaternion.identity;
            var frame = new GameObject("shaft-frame").transform;
            frame.SetParent(context.Root, false);
            frame.localPosition = Vector3.zero;
            frame.localRotation = Quaternion.Euler(0f, -90f * request.Rotation, 0f);
            view.Register("pivot", NewAnchor(context.Root, "pivot", pivot, Quaternion.identity), false);
            view.Register("shaft", frame, false);
            // The promoted Lift.prefab is one 2 x 2 shaft with a single five-metre
            // interval; a supplied reference is rejected unless the authored shaft is
            // exactly that (the two Zoo shafts are 9 m and 13 m).
            bool liftPrefabExact = request.Prefab != null && Math.Abs(height - CanonicalLiftShaftHeight) < 1e-3f &&
                size == 2 && levels.Count == 1;
            if (request.Prefab != null) view.PrefabRejectReason = liftPrefabExact ? "cabin-rig-not-bound" : "dimensions";
            if (levels.Count > 0) {
                view.Register("lower-landing", NewAnchor(context.Root, "lower-landing",
                    LandingAnchor(request, size, request.Rotation, levels[0], false), Quaternion.identity), false);
                view.Register("upper-landing", NewAnchor(context.Root, "upper-landing",
                    LandingAnchor(request, size, request.Rotation, levels[levels.Count - 1], false), Quaternion.identity), false);
            }

            bool anyBack = false;
            for (int i = 0; i < levels.Count; i++) if (ServesSide(doors, levels[i], true)) anyBack = true;
            var frontServed = new bool[levels.Count];
            var backServed = new bool[levels.Count];
            int portalCount = 0;
            for (int i = 0; i < levels.Count; i++) {
                int level = levels[i];
                float local = level - fromZ;
                int stopIndex = stops.IndexOf(level);
                float storyTop = stopIndex >= 0 && stopIndex + 1 < stops.Count ? (float)(stops[stopIndex + 1] - fromZ) : height;
                bool fits = local + LiftDoorwayHeight <= storyTop + 1e-6f;
                frontServed[i] = fits && ServesSide(doors, level, false) &&
                    (request.Solid == null || LandingFloor(request.Solid, request.X, request.Y, size, request.Rotation, level, false));
                backServed[i] = fits && anyBack && ServesSide(doors, level, true) &&
                    (request.Solid == null || LandingFloor(request.Solid, request.X, request.Y, size, request.Rotation, level, true));
                if (frontServed[i] || backServed[i]) portalCount++;
            }
            view.PortalCount = portalCount;

            var c = new LiftBuild {
                Context = context, View = view, Kit = LiftArt.KitFor(context.Material(PaletteDark).shader),
                K = k, Size = size, Height = height, Top = height - LiftCap, Steel = steel, AnyBack = anyBack,
                HasExitBay = request.HasExitLiftBay, FromZ = fromZ, Stops = stops, Levels = levels,
                Labels = LiftArt.FloorLabels(levels), Front = frontServed, Back = backServed, Frame = frame,
            };
            c.Lowest = levels[0];
            c.Highest = levels[levels.Count - 1];
            c.Main = levels.Contains(0) ? 0 : c.Lowest;
            c.Anim.LevelY = new float[levels.Count];
            c.Anim.LevelCells = new LiftArt.Cell[levels.Count];
            for (int i = 0; i < levels.Count; i++) {
                c.Anim.LevelY[i] = levels[i] + 1f - pivot.z;
                c.Anim.LevelCells[i] = LiftArt.Led(c.Labels[i]);
            }

            if (steel) BuildSteelShell(c); else BuildGlassShell(c);
            BuildLiftCaps(c);
            BuildLiftMachinery(c);
            var levelRigs = BuildLiftLandings(c, request, size);

            // Every stop the cabin can park at gets a traversal anchor: served levels use
            // their landing-row cell, the top cap uses the shaft centre at the cabin floor.
            for (int i = 0; i < stops.Count; i++) {
                int stop = (int)Math.Round(stops[i]);
                bool isLevel = false;
                for (int l = 0; l < levels.Count; l++) if (levels[l] == stop) { isLevel = true; break; }
                if (isLevel) continue;
                view.Register("stop-" + stop, NewAnchor(context.Root, "stop-" + stop,
                    new Vector3(request.X + k, request.Y + k, stop + 1f), Quaternion.identity), false);
            }

            var cabin = new GameObject("cabin").transform;
            cabin.SetParent(frame, false);
            cabin.localPosition = new Vector3(0f, (float)(fromZ + 1f - pivot.z), 0f);
            cabin.localRotation = Quaternion.identity;
            c.CabinNode = cabin;
            view.Register("cabin", cabin, true);
            BuildLiftCabin(c, cabin);

            var cabinPanel = context.Material(steel ? PaletteSteel : PaletteLiftGlass);
            var cabinDress = new LiftLeafDress {
                Glazed = !steel, FrameMaterial = context.Material(PaletteLiftSteel), StickerMaterial = c.Kit.Decal,
                Sticker = LiftArt.HandSticker, StickerWidth = .08f, StickerHeight = .08f, StickerZ = -.04f, RoundSticker = true,
            };
            var cabinFrontGroup = new GameObject("cabin-door-front").transform;
            cabinFrontGroup.SetParent(cabin, false);
            view.Register("cabin-door-front", cabinFrontGroup, true);
            var cabinFront = new List<LiftLeaf>(4);
            cabinDress.Facing = 1f;
            BuildLiftLeaves(view, cabinFrontGroup, cabinFront, false, k, cabinPanel, 2.15f, 1.24f, true, cabinDress);
            var cabinBack = new List<LiftLeaf>(4);
            if (anyBack) {
                var cabinBackGroup = new GameObject("cabin-door-back").transform;
                cabinBackGroup.SetParent(cabin, false);
                view.Register("cabin-door-back", cabinBackGroup, true);
                cabinDress.Facing = -1f;
                BuildLiftLeaves(view, cabinBackGroup, cabinBack, true, k, cabinPanel, 2.15f, 1.24f, true, cabinDress);
            }

            int bodyPalette = steel ? PaletteSteel : PaletteLiftSteel;
            c.Shaft.Flush(view, frame, "shaft", c.Kit, context.Material, bodyPalette);
            view.Lift = new LiftRig {
                Frame = frame, Cabin = cabin, PivotZ = pivot.z, Height = height,
                Stops = stops, Levels = levels, LevelRigs = levelRigs,
                CabinFront = cabinFront, CabinBack = cabinBack,
                BottomStopZ = fromZ, TopStopZ = toZ, Anim = c.Anim,
            };
            view.CabinFloorZ = fromZ + 1f;
            view.AlignedStop = fromZ;
            context.LevelMin = fromZ;
            context.LevelMax = toZ;
            // Seat the parked car and closed doors at the bottom stop.
            ApplyLift(view, ModuleMotionState.Lift(request.ModuleId, 0f, 0f));
            return true;
        }

        /* ------------------------------------------------------------ shells */

        /// <summary>Glass bands: every storey is split into equal panes no taller than 2.6 m.</summary>
        static List<Vector2> LiftBands(LiftBuild c) {
            var bands = new List<Vector2>();
            for (int i = 0; i + 1 < c.Stops.Count; i++) {
                float lo = (float)(c.Stops[i] - c.FromZ), hi = c.StoryTop(i);
                int n = Mathf.Max(1, Mathf.CeilToInt((hi - lo) / 2.6f));
                for (int j = 0; j < n; j++) bands.Add(new Vector2(lo + (hi - lo) * j / n, lo + (hi - lo) * (j + 1) / n));
            }
            if (bands.Count == 0) bands.Add(new Vector2(0f, c.Height));
            return bands;
        }

        static void BuildGlassShell(LiftBuild c) {
            float k = c.K, P = c.FrameLine, G = c.GlassPlane, top = c.Top, T = LiftGlassThickness;
            var b = c.Shaft;
            var bands = LiftBands(c);
            for (int sx = -1; sx <= 1; sx += 2) {
                for (int sy = -1; sy <= 1; sy += 2) {
                    b.Frame.Box(new Vector3(sx * P, sy * P, top * .5f), new Vector3(.1f * k, .1f * k, top), Quaternion.identity);
                    b.Steel.Box(new Vector3(sx * c.Outer, sy * c.Outer, .04f), new Vector3(.16f * k, .16f * k, .08f), Quaternion.identity);
                }
                b.Frame.Box(new Vector3(sx * P, 0f, top - .05f), new Vector3(.08f * k, 1.7f * k, .1f), Quaternion.identity);
                b.Frame.Box(new Vector3(0f, sx * P, top - .05f), new Vector3(1.7f * k, .08f * k, .1f), Quaternion.identity);
                // Centre mullion (inset 2 mm from ring-beam X faces), skirt, then ring beams and two panes per band.
                b.Frame.Box(new Vector3(sx * P, 0f, top * .5f), new Vector3(.076f * k, .06f * k, top), Quaternion.identity);
                b.Steel.Box(new Vector3(sx * (G + T * .5f + .003f), 0f, .075f), new Vector3(.006f, 1.92f * k, .15f), Quaternion.identity);
                foreach (var band in bands) {
                    float lo = band.x, hi = Mathf.Min(band.y, top);
                    if (hi - lo <= .1f) continue;
                    b.Frame.Box(new Vector3(sx * P, 0f, lo + .05f), new Vector3(.08f * k, 1.7f * k, .1f), Quaternion.identity);
                    for (int sy = -1; sy <= 1; sy += 2)
                        b.Glass.Box(new Vector3(sx * G, sy * .485f * k, (lo + hi) * .5f), new Vector3(T, .95f * k, hi - lo - .03f), Quaternion.identity);
                    foreach (float z in SpiderRows(lo, hi)) foreach (float u in new[] { -P, 0f, P }) Spider(b, true, sx, u, z, k, G);
                }
            }
            // The door side (front) and back wall are glazed story by story: a story whose
            // landing opens on a face is cut open at the doorway and glassed above it, so an
            // extension never leaves a bare frame in the door side.
            for (int face = 0; face < 2; face++) {
                bool back = face == 1;
                float s = back ? 1f : -1f;
                for (int i = 0; i + 1 < c.Stops.Count; i++) {
                    float local = (float)(c.Stops[i] - c.FromZ), hi = c.StoryTop(i);
                    int level = (int)Math.Round(c.Stops[i]);
                    float lo = c.Served(level, back) ? local + LiftDoorwayHeight : local;
                    if (hi - lo <= .1f) continue;
                    int n = Mathf.Max(1, Mathf.CeilToInt((hi - lo) / 2.6f));
                    for (int j = 0; j < n; j++) {
                        float bottom = lo + (hi - lo) * j / n, topEdge = Mathf.Min(lo + (hi - lo) * (j + 1) / n, top);
                        if (topEdge - bottom <= .1f) break;
                        b.Glass.Box(new Vector3(0f, s * G, (bottom + topEdge) * .5f), new Vector3(1.92f * k, T, topEdge - bottom - .03f), Quaternion.identity);
                        b.Frame.Box(new Vector3(0f, s * P, bottom + .05f), new Vector3(1.7f * k, .08f * k, .1f), Quaternion.identity);
                        foreach (float z in SpiderRows(bottom, topEdge)) foreach (float u in new[] { -P, P }) Spider(b, false, s, u, z, k, G);
                    }
                }
                if (!c.Served(c.Lowest, back))
                    b.Steel.Box(new Vector3(0f, s * (G + T * .5f + .003f), .075f), new Vector3(1.92f * k, .006f, .15f), Quaternion.identity);
            }
        }

        static float[] SpiderRows(float lo, float hi) => hi - lo > .8f ? new[] { lo + .3f, hi - .3f } : new[] { (lo + hi) * .5f };

        /// <summary>
        /// A point-fixed glass spider: a hub off the frame, an X of arms behind the pane and
        /// stainless bolt caps through the glass. <paramref name="wallX"/> names the wall
        /// axis, <paramref name="s"/> its sign and <paramref name="u"/> the position along it.
        /// </summary>
        static void Spider(LiftBins b, bool wallX, float s, float u, float z, float k, float glassPlane) {
            float hub = .963f * k, arm = .972f * k, bolt = s * (glassPlane + LiftGlassThickness * .5f + .004f);
            var axis = wallX ? new Vector3(1f, 0f, 0f) : new Vector3(0f, 1f, 0f);
            Vector3 P(float along, float across, float up) => wallX ? new Vector3(along, across, up) : new Vector3(across, along, up);
            b.Steel.Box(P(s * hub, u, z), wallX ? new Vector3(.026f * k, .03f, .03f) : new Vector3(.03f, .026f * k, .03f), Quaternion.identity);
            foreach (float angle in new[] { 45f, -45f }) {
                var size = wallX ? new Vector3(.006f, .17f, .02f) : new Vector3(.17f, .006f, .02f);
                b.Steel.Box(P(s * arm, u, z), size, Quaternion.AngleAxis(angle, axis));
            }
            foreach (float du in new[] { -.06f, .06f }) foreach (float dz in new[] { -.06f, .06f }) {
                if (Mathf.Abs(u + du) > .965f * k) continue;
                var at = P(bolt, u + du, z + dz);
                Rod(b.Steel, at - axis * (s * .004f), at + axis * (s * .004f), .015f, 6, false, true);
            }
        }

        /// <summary>One brushed stainless panel box with unstretched physical UVs.</summary>
        static void SteelPanelBox(PartMesh m, Vector3 centre, Vector3 size, float nomW, float nomH, bool flipU) {
            float hx = size.x * .5f, hy = size.y * .5f, hz = size.z * .5f;
            float x0 = centre.x - hx, x1 = centre.x + hx;
            float y0 = centre.y - hy, y1 = centre.y + hy;
            float z0 = centre.z - hz, z1 = centre.z + hz;
            float U(float d) { float u = Mathf.Clamp01(d / nomW); return flipU ? 1f - u : u; }
            float V(float d) => Mathf.Clamp01(d / nomH);
            void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 n, float ua, float ub, float va, float vb) {
                var uvA = new Vector2(ua, va); var uvB = new Vector2(ub, va);
                var uvC = new Vector2(ub, vb); var uvD = new Vector2(ua, vb);
                m.TriDoc(a, b, c, n, uvA, uvB, uvC, true);
                m.TriDoc(a, c, d, n, uvA, uvC, uvD, true);
            }
            // Side faces (±x): u along y, v along z.
            Quad(new Vector3(x1, y0, z0), new Vector3(x1, y1, z0), new Vector3(x1, y1, z1), new Vector3(x1, y0, z1), new Vector3(1f, 0f, 0f), U(0f), U(size.y), V(0f), V(size.z));
            Quad(new Vector3(x0, y1, z0), new Vector3(x0, y0, z0), new Vector3(x0, y0, z1), new Vector3(x0, y1, z1), new Vector3(-1f, 0f, 0f), U(size.y), U(0f), V(0f), V(size.z));
            // Front/back faces (±y): u along x, v along z.
            Quad(new Vector3(x0, y0, z0), new Vector3(x1, y0, z0), new Vector3(x1, y0, z1), new Vector3(x0, y0, z1), new Vector3(0f, -1f, 0f), U(0f), U(size.x), V(0f), V(size.z));
            Quad(new Vector3(x1, y1, z0), new Vector3(x0, y1, z0), new Vector3(x0, y1, z1), new Vector3(x1, y1, z1), new Vector3(0f, 1f, 0f), U(size.x), U(0f), V(0f), V(size.z));
            // Top/bottom faces (±z): u along x, v along y.
            Quad(new Vector3(x0, y0, z1), new Vector3(x1, y0, z1), new Vector3(x1, y1, z1), new Vector3(x0, y1, z1), new Vector3(0f, 0f, 1f), U(0f), U(size.x), V(0f), V(size.y));
            Quad(new Vector3(x0, y1, z0), new Vector3(x1, y1, z0), new Vector3(x1, y0, z0), new Vector3(x0, y0, z0), new Vector3(0f, 0f, -1f), U(0f), U(size.x), V(size.y), V(0f));
        }

        static List<Vector2> LiftSteelPanelRows(float z0, float z1, float unit) {
            var rows = new List<Vector2>();
            float span = z1 - z0;
            if (span <= .06f) return rows;
            if (span <= unit * 1.12f) { rows.Add(new Vector2(z0, z1)); return rows; }
            int full = Mathf.FloorToInt(span / unit);
            float rem = span - full * unit;
            if (rem < .06f) {
                float step = span / full;
                for (int i = 0; i < full; i++) rows.Add(new Vector2(z0 + i * step, z0 + (i + 1) * step));
            } else if (rem < .36f && full >= 1) {
                for (int i = 0; i < full - 1; i++) rows.Add(new Vector2(z0 + i * unit, z0 + (i + 1) * unit));
                float b = z0 + (full - 1) * unit, half = (z1 - b) * .5f;
                rows.Add(new Vector2(b, b + half));
                rows.Add(new Vector2(b + half, z1));
            } else {
                for (int i = 0; i < full; i++) rows.Add(new Vector2(z0 + i * unit, z0 + (i + 1) * unit));
                rows.Add(new Vector2(z0 + full * unit, z1));
            }
            return rows;
        }

        static int[] LiftSteelPanelCols(int cols, int row) =>
            cols <= 2 ? (row % 2 == 0 ? new[] { 2 } : new[] { 1, 1 }) : (row % 2 == 0 ? new[] { 2, 1 } : new[] { 1, 2 });

        /// <summary>
        /// Clad one steel shaft bay (`1.74·k` wide, `[z0, z1]` tall) with a dark recessed
        /// structural backing and modular 1×2 + 1×1 brushed stainless panels separated by
        /// 14 mm welding seams.
        /// </summary>
        static void CladSteelWall(LiftBuild c, bool wallX, float sign, float z0, float z1) {
            if (z1 - z0 <= .1f) return;
            float k = c.K, bayW = 1.74f * k, halfBay = bayW * .5f;
            float outer = LiftSteelPanelOuter * k;
            float backInner = .88f * k, backOuter = outer - LiftSteelPanelThick;
            float backT = backOuter - backInner, backMid = (backInner + backOuter) * .5f;
            float panelMid = outer - LiftSteelPanelThick * .5f;
            float zMid = (z0 + z1) * .5f, spanZ = z1 - z0;
            var b = c.Shaft;
            if (wallX) b.Dark.Box(new Vector3(sign * backMid, 0f, zMid), new Vector3(backT, bayW, spanZ), Quaternion.identity);
            else b.Dark.Box(new Vector3(0f, sign * backMid, zMid), new Vector3(bayW, backT, spanZ), Quaternion.identity);

            const float unit = LiftSteelPanelUnit, gap = LiftSteelPanelGap;
            var rows = LiftSteelPanelRows(z0, z1, unit);
            for (int r = 0; r < rows.Count; r++) {
                float pz0 = rows[r].x + gap * .5f, pz1 = rows[r].y - gap * .5f, ph = pz1 - pz0;
                if (ph <= .04f) continue;
                var cols = LiftSteelPanelCols(c.Size, r);
                int col = 0;
                for (int ci = 0; ci < cols.Length; ci++) {
                    int span = cols[ci];
                    float u0 = -halfBay + col * unit + gap * .5f, u1 = -halfBay + (col + span) * unit - gap * .5f;
                    float pw = u1 - u0, um = (u0 + u1) * .5f, zm = (pz0 + pz1) * .5f;
                    var bin = span == 2 ? b.Panel2x1 : b.Panel1x1;
                    bool flipU = ((r + ci) & 1) == 1;
                    if (wallX) SteelPanelBox(bin, new Vector3(sign * panelMid, um, zm), new Vector3(LiftSteelPanelThick, pw, ph), span * unit, unit, flipU);
                    else SteelPanelBox(bin, new Vector3(um, sign * panelMid, zm), new Vector3(pw, LiftSteelPanelThick, ph), span * unit, unit, flipU);
                    col += span;
                }
            }
        }

        static void BuildSteelShell(LiftBuild c) {
            float k = c.K, outer = c.Outer, top = c.Top;
            var b = c.Shaft;
            for (int sx = -1; sx <= 1; sx += 2) {
                for (int sy = -1; sy <= 1; sy += 2) {
                    b.Dark.Box(new Vector3(sx * outer, sy * outer, top * .5f), new Vector3(.14f * k, .14f * k, top), Quaternion.identity);
                    b.Steel.Box(new Vector3(sx * outer, sy * outer, .04f), new Vector3(.16f * k, .16f * k, .08f), Quaternion.identity);
                }
                CladSteelWall(c, true, sx, 0f, top);
            }
            if (c.AnyBack) {
                for (int i = 0; i + 1 < c.Stops.Count; i++) {
                    float local = (float)(c.Stops[i] - c.FromZ), storyTop = Mathf.Min(c.StoryTop(i), top);
                    int level = (int)Math.Round(c.Stops[i]);
                    float loBack = c.Served(level, true) ? local + LiftDoorwayHeight : local;
                    CladSteelWall(c, false, 1f, loBack, storyTop);
                }
            } else {
                CladSteelWall(c, false, 1f, 0f, top);
            }
            for (int i = 0; i + 1 < c.Stops.Count; i++) {
                float local = (float)(c.Stops[i] - c.FromZ), storyTop = Mathf.Min(c.StoryTop(i), top);
                int level = (int)Math.Round(c.Stops[i]);
                float loFront = c.Served(level, false) ? local + LiftDoorwayHeight : local;
                CladSteelWall(c, false, -1f, loFront, storyTop);
            }
        }

        /// <summary>A closed plate over the top and a ring around the cabin at the foot.</summary>
        static void BuildLiftCaps(LiftBuild c) {
            float k = c.K, capPlan = LiftCapPlan * k, ringDepth = .27f * k;
            float ringOffset = c.K * 2f * .5f - ringDepth * .5f - .005f;
            float ringWidth = 2f * ringOffset + ringDepth, ringLength = 2f * ringOffset - ringDepth;
            var b = c.Shaft;
            var bin = c.Steel ? b.Dark : b.Steel;
            if (c.Steel) {
                // Dark structural roof deck with a four-sided coping rim framing pieced-out
                // 1×2 + 1×1 brushed steel roof panels separated by 14 mm welding seams.
                float baseH = LiftCap - LiftSteelPanelThick;
                float topZ = c.Height - LiftSteelPanelThick * .5f;
                b.Dark.Box(new Vector3(0f, 0f, c.Top + baseH * .5f), new Vector3(capPlan, capPlan, baseH), Quaternion.identity);
                float halfCap = capPlan * .5f, halfBay = .87f * k, rim = halfCap - halfBay, rimMid = halfBay + rim * .5f;
                for (int s = -1; s <= 1; s += 2) {
                    b.Dark.Box(new Vector3(0f, s * rimMid, topZ), new Vector3(capPlan, rim, LiftSteelPanelThick), Quaternion.identity);
                    b.Dark.Box(new Vector3(s * rimMid, 0f, topZ), new Vector3(rim, halfBay * 2f, LiftSteelPanelThick), Quaternion.identity);
                }
                const float unit = LiftSteelPanelUnit, gap = LiftSteelPanelGap;
                for (int r = 0; r < c.Size; r++) {
                    float y0 = -halfBay + r * unit + gap * .5f, y1 = -halfBay + (r + 1) * unit - gap * .5f;
                    float ph = y1 - y0, ym = (y0 + y1) * .5f;
                    var cols = LiftSteelPanelCols(c.Size, r);
                    int col = 0;
                    for (int ci = 0; ci < cols.Length; ci++) {
                        int span = cols[ci];
                        float x0 = -halfBay + col * unit + gap * .5f, x1 = -halfBay + (col + span) * unit - gap * .5f;
                        float pw = x1 - x0, xm = (x0 + x1) * .5f;
                        SteelPanelBox(span == 2 ? b.Panel2x1 : b.Panel1x1, new Vector3(xm, ym, topZ),
                            new Vector3(pw, ph, LiftSteelPanelThick), span * unit, unit, ((r + ci) & 1) == 1);
                        col += span;
                    }
                }
            } else {
                bin.Box(new Vector3(0f, 0f, c.Height - LiftCap * .5f), new Vector3(capPlan, capPlan, LiftCap), Quaternion.identity);
            }
            for (int s = -1; s <= 1; s += 2) {
                bin.Box(new Vector3(0f, s * ringOffset, LiftFootCap * .5f), new Vector3(ringWidth, ringDepth, LiftFootCap), Quaternion.identity);
                bin.Box(new Vector3(s * ringOffset, 0f, LiftFootCap * .5f), new Vector3(ringDepth, ringLength, LiftFootCap), Quaternion.identity);
            }
        }

        /* --------------------------------------------------------- machinery */

        /// <summary>
        /// The hoistway kit both finishes share: black T-rails up the side walls, a
        /// counterweight on its own rails along the −x wall roped 1:1 over a traction sheave,
        /// and the machine on its bedplate under the roof.
        /// </summary>
        static void BuildLiftMachinery(LiftBuild c) {
            float k = c.K, top = c.Top;
            var b = c.Shaft;
            for (int s = -1; s <= 1; s += 2) {
                b.Dark.Box(new Vector3(s * .84f * k, 0f, top * .5f), new Vector3(.055f * k, .065f * k, top), Quaternion.identity);
                for (float z = .4f; z < top - .05f; z += 2f)
                    b.Steel.Box(new Vector3(s * .88f * k, 0f, z), new Vector3(.13f * k, .16f * k, .06f), Quaternion.identity);
            }
            float cwX = -.815f * k, cwY = .42f * k;
            foreach (float dy in new[] { -.22f, .22f }) {
                b.Dark.Box(new Vector3(cwX, cwY + dy * k, top * .5f), new Vector3(.03f * k, .022f * k, top), Quaternion.identity);
                for (float z = .4f; z < top; z += 2f)
                    b.Frame.Box(new Vector3(-.85f * k, cwY + dy * k, z), new Vector3(.05f * k, .02f * k, .04f), Quaternion.identity);
            }
            // The counterweight: side frames, end bars, seven stacked weights and its rope hitch.
            var cwBins = new LiftBins();
            foreach (float dy in new[] { -.19f, .19f })
                cwBins.Black.Box(new Vector3(0f, dy * k, LiftCounterweightHeight * .5f), new Vector3(.05f * k, .025f * k, LiftCounterweightHeight), Quaternion.identity);
            foreach (float z in new[] { .03f, LiftCounterweightHeight - .03f })
                cwBins.Black.Box(new Vector3(0f, 0f, z), new Vector3(.055f * k, .42f * k, .06f), Quaternion.identity);
            for (int i = 0; i < 7; i++)
                cwBins.Dark.Box(new Vector3(0f, 0f, .145f + i * .142f), new Vector3(.045f * k, .355f * k, .13f), Quaternion.identity);
            cwBins.Steel.Box(new Vector3(0f, 0f, LiftCounterweightHeight + .025f), new Vector3(.02f * k, .06f * k, .05f), Quaternion.identity);
            var counterweight = new GameObject("lift-counterweight").transform;
            counterweight.SetParent(c.Frame, false);
            cwBins.Flush(c.View, counterweight, "counterweight", c.Kit, c.Context.Material, PaletteLiftSteel);
            c.Anim.Counterweight = counterweight;
            c.Anim.CounterweightX = cwX;
            c.Anim.CounterweightZ = cwY;
            c.Anim.CounterweightBase = top - .35f - LiftCounterweightHeight;

            // Traction machine under the roof: bedplate, cheek plates, motor and sheave.
            float sheaveX = -.74f * k, sheaveY = top - .16f, R = .075f * k;
            b.Frame.Box(new Vector3(sheaveX, 0f, top - .05f), new Vector3(.1f * k, 1.76f * k, .1f), Quaternion.identity);
            foreach (float dy in new[] { -.045f, .045f })
                b.Frame.Box(new Vector3(sheaveX, cwY + dy * k, top - .13f), new Vector3(.05f * k, .01f, .16f), Quaternion.identity);
            Rod(b.Machine, new Vector3(sheaveX, .09f * k, sheaveY), new Vector3(sheaveX, .35f * k, sheaveY), .085f * k, 16);
            Rod(b.Dark, new Vector3(sheaveX, .3525f * k, sheaveY), new Vector3(sheaveX, .3775f * k, sheaveY), .09f * k, 16);
            b.Machine.Box(new Vector3(sheaveX, .22f * k, top - .08f), new Vector3(.06f * k, .12f * k, .04f), Quaternion.identity);

            var sheaveBins = new LiftBins();
            Rod(sheaveBins.Dark, new Vector3(0f, -.03f * k, 0f), new Vector3(0f, .03f * k, 0f), R, 18);
            foreach (float s in new[] { -1f, 1f })
                sheaveBins.Warm.Box(new Vector3(0f, s * .0305f * k, s * R * .5f), new Vector3(.014f, .002f, R * .9f), Quaternion.identity);
            var sheave = new GameObject("lift-sheave").transform;
            sheave.SetParent(c.Frame, false);
            sheave.localPosition = Doc(new Vector3(sheaveX, cwY, sheaveY));
            sheaveBins.Flush(c.View, sheave, "sheave", c.Kit, c.Context.Material, PaletteLiftSteel);
            c.Anim.Sheave = sheave;
            c.Anim.SheaveRadius = R;

            var ropeMesh = BoxMesh("lift rope", new Vector3(.012f, 1f, .012f));
            c.View.Meshes.Add(ropeMesh);
            var ropeMaterial = c.Context.Material(PaletteDark);
            foreach (float dy in new[] { -.015f, .015f }) {
                foreach (bool cabinRope in new[] { true, false }) {
                    var node = NewMeshObject("lift-rope", c.Frame, ropeMesh, ropeMaterial);
                    c.Anim.Ropes.Add(new LiftRope {
                        Node = node, X = sheaveX + (cabinRope ? R : -R), Z = cwY + dy * k, Top = sheaveY,
                        Foot = cabinRope ? LiftCarHitch : LiftCounterweightHeight + .05f, FollowsCabin = cabinRope,
                    });
                }
            }
        }

        /* ---------------------------------------------------------- landings */

        sealed class LiftLeafDress {
            public bool Glazed;
            public bool RoundSticker;
            public Material FrameMaterial, StickerMaterial;
            public LiftArt.Cell Sticker;
            public float StickerWidth, StickerHeight, StickerZ;
            /// <summary>+1 or −1 along document y: the face the sticker is stuck to.</summary>
            public float Facing;
        }

        static List<LiftLevelRig> BuildLiftLandings(LiftBuild c, VerticalModuleRequest request, int size) {
            var view = c.View;
            var rigs = new List<LiftLevelRig>(c.Levels.Count);
            float k = c.K, outer = c.Outer, G = c.GlassPlane, T = LiftGlassThickness;
            var b = c.Shaft;
            for (int i = 0; i < c.Levels.Count; i++) {
                int level = c.Levels[i];
                float local = level - c.FromZ;
                var rig = new LiftLevelRig { LevelZ = level };
                bool streetBay = level == 0 && c.HasExitBay;
                bool steelLanding = c.Steel || streetBay;
                var landingMaterial = c.Context.Material(steelLanding ? PaletteSteel : PaletteLiftGlass);
                if (!c.Steel && local + 1.2f < c.Top) {
                    // Red manifestation stripes on the side glass, and across any closed door face.
                    foreach (float dz in new[] { .95f, .985f }) {
                        for (int sx = -1; sx <= 1; sx += 2) for (int sy = -1; sy <= 1; sy += 2)
                            b.Red.Box(new Vector3(sx * (G + T * .5f + .002f), sy * .485f * k, local + dz), new Vector3(.002f, .93f * k, .012f), Quaternion.identity);
                        for (int face = 0; face < 2; face++) {
                            if (c.Served(level, face == 1)) continue;
                            b.Red.Box(new Vector3(0f, (face == 1 ? 1f : -1f) * (G + T * .5f + .002f), local + dz), new Vector3(1.88f * k, .002f, .012f), Quaternion.identity);
                        }
                    }
                }
                for (int face = 0; face < 2; face++) {
                    bool back = face == 1;
                    if (!c.Served(level, back)) continue;
                    BuildLandingPortal(c, local, back, streetBay, level);
                    float side = back ? 1f : -1f;
                    var group = new GameObject("landing-doors-" + level + (back ? "-back" : "-front")).transform;
                    group.SetParent(c.Frame, false);
                    group.localPosition = new Vector3(0f, local, side * outer);
                    group.localRotation = Quaternion.identity;
                    var leaves = new List<LiftLeaf>(4);
                    var dress = new LiftLeafDress {
                        Glazed = !steelLanding, FrameMaterial = c.Context.Material(PaletteLiftSteel), StickerMaterial = c.Kit.Decal,
                        Sticker = LiftArt.DoorWarning, StickerWidth = .27f, StickerHeight = .09f, StickerZ = .27f, Facing = side,
                    };
                    BuildLiftLeaves(view, group, leaves, back, k, landingMaterial, 2.24f, 1.19f, false, dress);
                    view.Register("landing-doors-" + level + (back ? "-back" : "-front"), group, true);
                    if (back) { rig.BackGroup = group; rig.Back = leaves; } else { rig.FrontGroup = group; rig.Front = leaves; }
                    if (!streetBay) BuildWallStickers(c, local, back, c.Steel ? LiftSteelPanelOuter * k : G + T * .5f + .002f, !c.Steel);
                }
                rigs.Add(rig);
                view.Register("stop-" + level, NewAnchor(c.Context.Root, "stop-" + level,
                    LandingAnchor(request, size, request.Rotation, level, false), Quaternion.identity), false);
            }
            return rigs;
        }

        /// <summary>
        /// One face's stainless portal (sill with its groove, jambs, header and floor plate) and
        /// the hall station on its right-hand jamb: LED position indicator with travel arrows,
        /// up/down call buttons, key switch and, on the main level, the fire-service switch.
        /// </summary>
        static void BuildLandingPortal(LiftBuild c, float L, bool back, bool streetBay, int level) {
            float k = c.K, side = back ? 1f : -1f;
            float jamb = side * .93f * k;
            var b = c.Shaft;
            b.Steel.Box(new Vector3(0f, side * .90f * k, L + .035f), new Vector3((c.Steel ? 1.74f : 1.76f) * k, .22f * k, .07f), Quaternion.identity);
            b.Black.Box(new Vector3(0f, side * .90f * k, L + .0705f), new Vector3(1.0f * k, .012f * k, .002f), Quaternion.identity);
            for (int s = -1; s <= 1; s += 2)
                b.Steel.Box(new Vector3(s * .79f * k, jamb, L + 1.195f), new Vector3(.18f * k, .14f * k, 2.25f), Quaternion.identity);
            b.Steel.Box(new Vector3(0f, jamb, L + 2.45f), new Vector3(1.74f * k, .14f * k, .26f), Quaternion.identity);
            if (streetBay) return;
            int index = c.Levels.IndexOf(level);
            string label = c.Labels[index];
            var normal = new Vector3(0f, side, 0f);
            // The floor-number plate sits on the header, the hall station on the right-hand jamb.
            var header = Face(new Vector3(0f, side * k, L), normal);
            FDecal(b.Decal, header, 0f, 2.45f, .001f, .1f, .1f, LiftArt.Plate(label));
            float hx = (back ? -1f : 1f) * .79f * k;
            var hall = Face(new Vector3(hx, side * k, L), normal);
            FBox(b.Steel, hall, 0f, 1.22f, .003f, .11f * k, .006f, .42f);
            // Fixtures stand on the faceplate's front face, not inside it.
            var front = Face(new Vector3(hx, side * k + side * .006f, L), normal);
            Indicator(c, c.Frame, b, front, label, 0f, 1.36f, 1f);
            if (level < c.Highest) PushButton(b, front, LiftArt.CallUp, 0f, 1.24f);
            if (level > c.Lowest) PushButton(b, front, LiftArt.CallDown, 0f, level < c.Highest ? 1.16f : 1.2f);
            FRod(b.Dark, front, 0f, 1.07f, 0f, .006f, .009f, 8);
            if (level == c.Main) {
                FBox(b.Steel, hall, 0f, 1.86f, .003f, .11f * k, .006f, .1f);
                FDecal(b.Decal, hall, 0f, 1.86f, .0065f, .084f, .056f, LiftArt.FireBox);
            }
        }

        /// <summary>
        /// Stickers on the side walls beside one landing face: the green 温馨提示 board on the
        /// left wall, the accessible-lift and no-use-in-fire stickers on the right and, on glass
        /// only, a 小心玻璃 band across both. <paramref name="plane"/> is the wall's outer face.
        /// </summary>
        static void BuildWallStickers(LiftBuild c, float L, bool back, float plane, bool glass) {
            float k = c.K, side = back ? 1f : -1f;
            // The viewer's right on this face: +x on the front, -x on the back.
            float rightX = back ? -1f : 1f;
            var b = c.Shaft;
            for (int wall = -1; wall <= 1; wall += 2) {
                var n = new Vector3(wall, 0f, 0f);
                var right = Vector3.Cross(-n, DocUp);
                Vector3 At(float y, float z) => new Vector3(wall * (plane + .0015f), y, z);
                if (glass) Decal(b.Decal, At(side * .485f * k, L + 1.18f), right, DocUp, .88f, .055f, LiftArt.CautionBand, n);
                if (wall == -rightX) {
                    Decal(b.Decal, At(side * .6f * k, L + 1.55f), right, DocUp, .26f, .325f, LiftArt.Notice, n);
                } else {
                    Decal(b.Decal, At(side * .66f * k, L + 1.55f), right, DocUp, .18f, .24f, LiftArt.Accessible, n);
                    Decal(b.Decal, At(side * .36f * k, L + 1.55f), right, DocUp, .135f, .18f, LiftArt.NoFire, n);
                }
            }
        }

        /// <summary>
        /// Telescoping door leaves for one face. Leaf positions are authored in document axes
        /// inside a canonical lift frame: width along doc x, thickness along doc y, height
        /// along doc z. Glazed leaves carry a stainless stile/rail/kick frame and every leaf its
        /// warning sticker as children, so both move with the leaf.
        /// </summary>
        static void BuildLiftLeaves(VerticalModuleView view, Transform parent, List<LiftLeaf> leaves, bool back, float k,
            Material material, float height, float zCenter, bool cabin, LiftLeafDress dress) {
            float documentY = cabin ? (back ? .73f * k : -.73f * k) : 0f;
            float track = (back ? -1f : 1f) * .075f * k;
            bool glazed = dress != null && dress.Glazed;
            var mesh = BoxMesh("lift door leaf", new Vector3((glazed ? LiftPanelWidth - .002f : LiftPanelWidth) * k, glazed ? height - .002f : height, .035f * k));
            view.Meshes.Add(mesh);
            Mesh frameMesh = null, stickerMesh = null, astragalMesh = null;
            if (glazed) {
                var part = new PartMesh(Vector3.zero);
                float innerW = (LiftPanelWidth - .10f) * k;
                const float kickH = .49f;
                for (int s = -1; s <= 1; s += 2)
                    part.Box(new Vector3(s * (LiftPanelWidth * .5f - .025f) * k, 0f, 0f), new Vector3(.05f * k, .06f * k, height), Quaternion.identity);
                part.Box(new Vector3(0f, 0f, height * .5f - .04f), new Vector3(innerW, .06f * k, .08f), Quaternion.identity);
                part.Box(new Vector3(0f, 0f, -height * .5f + kickH * .5f), new Vector3(innerW, .06f * k, kickH), Quaternion.identity);
                frameMesh = part.BuildMesh("lift door leaf frame");
                view.Meshes.Add(frameMesh);
            }
            {
                var part = new PartMesh(Vector3.zero);
                part.Box(new Vector3(LiftPanelWidth * .5f * k, 0f, 0f), new Vector3(.004f * k, .028f * k, height - .004f), Quaternion.identity);
                astragalMesh = part.BuildMesh("lift door astragal");
                view.Meshes.Add(astragalMesh);
            }
            if (dress != null && dress.StickerMaterial != null && dress.Facing != 0f) {
                var part = new PartMesh(Vector3.zero);
                var normal = new Vector3(0f, dress.Facing, 0f);
                var right = Vector3.Cross(-normal, DocUp);
                var pos = new Vector3(0f, dress.Facing * (.0175f * k + .0015f), dress.StickerZ);
                if (dress.RoundSticker) {
                    DiscDecal(part, pos, right, DocUp, dress.StickerHeight * .5f, dress.Sticker, normal, 24);
                } else {
                    Decal(part, pos, right, DocUp, dress.StickerWidth * k, dress.StickerHeight, dress.Sticker, normal);
                }
                stickerMesh = part.BuildMesh("lift door leaf sticker");
                view.Meshes.Add(stickerMesh);
            }
            Material astragalMat = dress != null && dress.FrameMaterial != null ? dress.FrameMaterial : material;
            for (int sign = -1; sign <= 1; sign += 2) {
                for (int i = 0; i < 2; i++) {
                    float x = sign * (i == 0 ? LiftPanelWidth * .5f : .54f) * k;
                    var leaf = NewMeshObject("lift-door-leaf", parent, mesh, material);
                    leaf.localPosition = new Vector3(x, zCenter, documentY + i * track);
                    leaf.localRotation = Quaternion.identity;
                    if (frameMesh != null) NewMeshObject("lift-door-leaf-frame", leaf, frameMesh, dress.FrameMaterial);
                    if (i == 0 && sign == -1) NewMeshObject("door-astragal", leaf, astragalMesh, astragalMat);
                    if (stickerMesh != null) NewMeshObject("lift-door-leaf-sticker", leaf, stickerMesh, dress.StickerMaterial);
                    leaves.Add(new LiftLeaf { Transform = leaf, ClosedX = x, Sign = sign, Travel = i == 0 ? .68f - LiftPanelWidth * .5f : .14f });
                }
            }
        }

        /* --------------------------------------------------------------- car */

        /// <summary>
        /// The car: frame, walls, polished granite floor, suspended ceiling with its lit panel
        /// and downlights, CCTV dome, round handrails, the main operating panel beside the
        /// front door and a tilted accessible panel at hand height, plus the car-top kit
        /// (stiles and guide shoes, crosshead and rope hitch, door operators, inspection box
        /// and a yellow balustrade) seen through the glazed shaft or in cutaway.
        /// </summary>
        static void BuildLiftCabin(LiftBuild c, Transform cabin) {
            float k = c.K;
            var b = c.Cabin;
            bool glass = !c.Steel, anyBack = c.AnyBack;
            // Structure.
            b.Steel.Box(new Vector3(0f, 0f, .05f), new Vector3(1.5f * k, 1.5f * k, .1f), Quaternion.identity);
            (glass ? b.Steel : b.Dark).Box(new Vector3(0f, 0f, 2.42f), new Vector3(1.54f * k, 1.54f * k, .12f), Quaternion.identity);
            for (int s = -1; s <= 1; s += 2) {
                float x = s * .72f * k;
                if (glass) {
                    for (int t = -1; t <= 1; t += 2) b.Steel.Box(new Vector3(x, t * .72f * k, 1.24f), new Vector3(.055f * k, .055f * k, 2.32f), Quaternion.identity);
                    b.Glass.Box(new Vector3(x, 0f, 1.3f), new Vector3(.025f * k, 1.38f * k, 2.12f), Quaternion.identity);
                    b.Steel.Box(new Vector3(x, 0f, .2f), new Vector3(.055f * k, 1.385f * k, .2f), Quaternion.identity);
                    b.Steel.Box(new Vector3(x, 0f, 2.3f), new Vector3(.055f * k, 1.385f * k, .12f), Quaternion.identity);
                } else {
                    b.Steel.Box(new Vector3(x, 0f, 1.24f), new Vector3(.06f * k, 1.44f * k, 2.32f), Quaternion.identity);
                    // Brushed wall panels: recessed seams, a dark kick plate and a top frieze.
                    float face = s * (LiftInner - .032f) * k;
                    foreach (float y in new[] { -.24f, .24f }) b.Dark.Box(new Vector3(face, y * k, 1.23f), new Vector3(.004f, .008f, 2.2f), Quaternion.identity);
                    b.Dark.Box(new Vector3(face, 0f, .17f), new Vector3(.004f, 1.4f * k, .12f), Quaternion.identity);
                    b.Dark.Box(new Vector3(face, 0f, 2.27f), new Vector3(.004f, 1.4f * k, .01f), Quaternion.identity);
                }
            }
            if (!anyBack) {
                if (glass) {
                    b.Glass.Box(new Vector3(0f, .72f * k, 1.3f), new Vector3(1.38f * k, .025f * k, 2.12f), Quaternion.identity);
                    b.Steel.Box(new Vector3(0f, .72f * k, .2f), new Vector3(1.385f * k, .055f * k, .2f), Quaternion.identity);
                    b.Steel.Box(new Vector3(0f, .72f * k, 2.3f), new Vector3(1.385f * k, .055f * k, .12f), Quaternion.identity);
                } else {
                    b.Steel.Box(new Vector3(0f, .72f * k, 1.24f), new Vector3(1.5f * k, .06f * k, 2.32f), Quaternion.identity);
                    foreach (float x in new[] { -.5f, .5f }) b.Dark.Box(new Vector3(x * k, (LiftInner - .032f) * k, 1.23f), new Vector3(.008f, .004f, 2.2f), Quaternion.identity);
                    b.Dark.Box(new Vector3(0f, (LiftInner - .032f) * k, .17f), new Vector3(1.4f * k, .004f, .12f), Quaternion.identity);
                    // Full-width mirror above the handrail.
                    b.Black.Box(new Vector3(0f, (LiftInner - .036f) * k, 1.55f), new Vector3(.9f * k, .008f, 1.2f), Quaternion.identity);
                }
            }
            for (int s = -1; s <= (anyBack ? 1 : -1); s += 2)
                b.Steel.Box(new Vector3(0f, s * .625f * k, 2.36f), new Vector3(1.44f * k, .02f * k, .09f), Quaternion.identity);

            // Polished granite floor in a stainless border strip, and the door sills.
            var floorCentre = new Vector3(0f, 0f, CabinFloorSurface);
            float half = .68f * k;
            b.Floor.TriDoc(floorCentre + new Vector3(-half, -half, 0f), floorCentre + new Vector3(half, -half, 0f), floorCentre + new Vector3(half, half, 0f),
                DocUp, new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(1f, 1f), true);
            b.Floor.TriDoc(floorCentre + new Vector3(-half, -half, 0f), floorCentre + new Vector3(half, half, 0f), floorCentre + new Vector3(-half, half, 0f),
                DocUp, new Vector2(0f, 0f), new Vector2(1f, 1f), new Vector2(0f, 1f), true);
            for (int s = -1; s <= 1; s += 2) {
                b.Steel.Box(new Vector3(s * .69f * k, 0f, .103f), new Vector3(.025f * k, 1.405f * k, .006f), Quaternion.identity);
                b.Steel.Box(new Vector3(0f, s * .69f * k, .103f), new Vector3(1.355f * k, .025f * k, .006f), Quaternion.identity);
            }
            for (int s = -1; s <= 1; s += 2) {
                if (s > 0 && !anyBack) continue;
                b.Steel.Box(new Vector3(0f, s * .705f * k, .104f), new Vector3(1.08f * k, .06f * k, .008f), Quaternion.identity);
                b.Black.Box(new Vector3(0f, s * .705f * k, .1085f), new Vector3(1.0f * k, .008f * k, .002f), Quaternion.identity);
            }

            // Suspended ceiling with its lit panel, downlights, speaker and CCTV dome.
            b.Steel.Box(new Vector3(0f, 0f, 2.35f), new Vector3(1.42f * k, 1.42f * k, .02f), Quaternion.identity);
            b.Glow.Box(new Vector3(0f, 0f, 2.337f), new Vector3(.82f * k, .82f * k, .006f), Quaternion.identity);
            for (int s = -1; s <= 1; s += 2) {
                b.Dark.Box(new Vector3(s * .42f * k, 0f, 2.335f), new Vector3(.02f * k, .86f * k, .01f), Quaternion.identity);
                b.Dark.Box(new Vector3(0f, s * .42f * k, 2.335f), new Vector3(.86f * k, .02f * k, .01f), Quaternion.identity);
            }
            for (int sx = -1; sx <= 1; sx += 2) for (int sy = -1; sy <= 1; sy += 2) {
                Rod(b.Dark, new Vector3(sx * .56f * k, sy * .56f * k, 2.336f), new Vector3(sx * .56f * k, sy * .56f * k, 2.34f), .045f, 24);
                Rod(b.Glow, new Vector3(sx * .56f * k, sy * .56f * k, 2.333f), new Vector3(sx * .56f * k, sy * .56f * k, 2.339f), .034f, 24);
            }
            Rod(b.Steel, new Vector3(-.3f * k, .6f * k, 2.33f), new Vector3(-.3f * k, .6f * k, 2.34f), .05f, 24);
            b.Black.HemisphereDoc(new Vector3(-.3f * k, .6f * k, 2.331f), new Vector3(0f, 0f, -1f), .04f, 24, 12);

            // Round handrails on returns, clear of both operating panels.
            for (int s = -1; s <= 1; s += 2) {
                float y0 = s > 0 ? -.34f * k : -.52f * k, y1 = .52f * k;
                Rod(b.Steel, new Vector3(s * .635f * k, y0, .88f), new Vector3(s * .635f * k, y1, .88f), .018f, 16);
                foreach (float y in new[] { y0, y1 })
                    Rod(b.Steel, new Vector3(s * .62f * k, y, .88f), new Vector3(s * .695f * k, y, .88f), .016f, 16);
            }
            if (!anyBack) {
                Rod(b.Steel, new Vector3(-.5f * k, .635f * k, .88f), new Vector3(.5f * k, .635f * k, .88f), .018f, 16);
                foreach (float x in new[] { -.5f * k, .5f * k })
                    Rod(b.Steel, new Vector3(x, .62f * k, .88f), new Vector3(x, .695f * k, .88f), .016f, 16);
            }

            BuildMainOperatingPanel(c, cabin, glass);
            BuildAccessiblePanel(c, cabin, glass);
            BuildCarTop(c);
            c.Cabin.Flush(c.View, cabin, "cabin", c.Kit, c.Context.Material, c.Steel ? PaletteSteel : PaletteLiftSteel);
        }

        /// <summary>The main car operating panel on the +x wall beside the front door.</summary>
        static void BuildMainOperatingPanel(LiftBuild c, Transform cabin, bool glass) {
            float k = c.K, cy = -.51f * k;
            var b = c.Cabin;
            b.Steel.Box(new Vector3(.685f * k, cy, glass ? 1.22f : 1.2f), new Vector3(.03f * k, .22f * k, glass ? 2.24f : 1.3f), Quaternion.identity);
            var p = MainPanel(k);
            FDecal(b.Decal, p, 0f, 1.78f, .0006f, .165f, .055f, LiftArt.Capacity);
            if (glass) FDecal(b.Decal, p, 0f, 2.02f, .0006f, .16f, .08f, LiftArt.Inspection);
            var order = LiftButtonOrder(c);
            Indicator(c, cabin, b, p, c.Labels[order[0]], 0f, 1.62f, 1.4f);
            int shown = Mathf.Min(order.Count, 12), rows = (shown + 1) / 2;
            for (int i = 0; i < shown; i++) {
                var xy = FloorKey(i, shown, false);
                PushButton(b, p, LiftArt.Button(c.Labels[order[i]]), xy.x, xy.y);
            }
            float lowest = 1.46f - (rows - 1) * .065f, doorZ = Mathf.Min(1.08f, lowest - .09f);
            PushButton(b, p, LiftArt.DoorOpen, -.045f, doorZ);
            PushButton(b, p, LiftArt.DoorClose, .045f, doorZ);
            PushButton(b, p, LiftArt.Bell, -.045f, doorZ - .09f, cap: b.Warm);
            // Intercom grille.
            FBox(b.Black, p, .045f, doorZ - .09f, .002f, .05f, .004f, .05f);
            foreach (float dz in new[] { -.014f, 0f, .014f }) FBox(b.Steel, p, .045f, doorZ - .09f + dz, .0042f, .036f, .001f, .004f);
            if (glass) {
                FBox(b.Dark, p, 0f, .5f, .001f, .14f, .002f, .18f);
                FRod(b.Steel, p, 0f, .56f, 0f, .006f, .008f, 16);
            }
        }

        /// <summary>Floor buttons are laid lowest to highest; the indicator names the first.</summary>
        static List<int> LiftButtonOrder(LiftBuild c) {
            var order = new List<int>();
            for (int i = 0; i < c.Levels.Count; i++) order.Add(i);
            order.Sort((a, b) => c.Levels[a].CompareTo(c.Levels[b]));
            return order;
        }

        /// <summary>A tilted accessible panel at hand height on the −x wall.</summary>
        static void BuildAccessiblePanel(LiftBuild c, Transform cabin, bool glass) {
            float k = c.K;
            var b = c.Cabin;
            if (glass) b.Steel.Box(new Vector3(-.69f * k, -.12f * k, 1.04f), new Vector3(.025f * k, .4f * k, .42f), Quaternion.identity);
            var origin = new Vector3(-.645f * k, -.12f * k, 1.06f);
            var tilt = Quaternion.AngleAxis(-.4f * Mathf.Rad2Deg, new Vector3(0f, 1f, 0f));
            b.Steel.Box(origin, new Vector3(.06f, .32f, .17f), tilt);
            var p = AccessiblePanel(k);
            var order = LiftButtonOrder(c);
            Indicator(c, cabin, b, p, c.Labels[order[0]], .1f, .04f, 1f);
            int shown = Mathf.Min(order.Count, 8);
            for (int i = 0; i < shown; i++) {
                var xy = FloorKey(i, shown, true);
                PushButton(b, p, LiftArt.Button(c.Labels[order[i]]), xy.x, xy.y, .014f);
            }
        }

        internal const float CabinFloorSurface = .1015f;

        static LiftPlane MainPanel(float k) => new LiftPlane(new Vector3(.67f * k, -.51f * k, 0), Vector3.left, DocUp);

        static LiftPlane AccessiblePanel(float k) {
            var tilt = Quaternion.AngleAxis(-.4f * Mathf.Rad2Deg, Vector3.up);
            var origin = new Vector3(-.645f * k, -.12f * k, 1.06f);
            return new LiftPlane(origin + tilt * Vector3.right * .0305f, tilt * Vector3.right, tilt * DocUp);
        }

        static Vector2 FloorKey(int index, int shown, bool accessible) {
            int n = (shown + 1) / 2;
            return accessible
                ? new Vector2(-.13f + index % n * .042f, -(index / n) * .045f)
                : new Vector2(index % 2 == 0 ? -.045f : .045f, 1.46f - (n - 1 - index / 2) * .065f);
        }

        // Use the exact same button layout as the cabin mesh. Return the cap face
        // in car-local Unity coordinates, independent of the moving floor.
        public static bool FloorButton(float k, int count, int index, bool accessible, out Vector3 face) {
            face = default;
            int shown = Mathf.Min(count, accessible ? 8 : 12);
            if (index < 0 || index >= shown) return false;
            var p = accessible ? AccessiblePanel(k) : MainPanel(k);
            var xy = FloorKey(index, shown, accessible);
            face = StationCoordinates.Point(p.At(xy.x, xy.y, .0114f));
            return true;
        }

        /// <summary>The car's sling and roof kit.</summary>
        static void BuildCarTop(LiftBuild c) {
            float k = c.K;
            var b = c.Cabin;
            bool anyBack = c.AnyBack;
            for (int s = -1; s <= 1; s += 2) {
                b.Dark.Box(new Vector3(s * .765f * k, 0f, 1.33f), new Vector3(.03f * k, .1f * k, 2.62f), Quaternion.identity);
                foreach (float z in new[] { .16f, 2.56f })
                    b.Black.Box(new Vector3(s * .78f * k, 0f, z), new Vector3(.03f * k, .07f * k, .1f), Quaternion.identity);
            }
            b.Dark.Box(new Vector3(0f, 0f, 2.58f), new Vector3(1.53f * k, .1f * k, .12f), Quaternion.identity);
            b.Dark.Box(new Vector3(-.665f * k, .21f * k, 2.55f), new Vector3(.05f * k, .42f * k, .05f), Quaternion.identity);
            b.Dark.Box(new Vector3(-.665f * k, .42f * k, 2.535f), new Vector3(.06f * k, .08f * k, .05f), Quaternion.identity);
            for (int s = -1; s <= 1; s += 2) {
                if (s > 0 && !anyBack) continue;
                b.Dark.Box(new Vector3(0f, s * .665f * k, 2.55f), new Vector3(1.3f * k, .09f * k, .13f), Quaternion.identity);
                b.Black.Box(new Vector3(0f, s * .713f * k, 2.55f), new Vector3(1.12f * k, .006f, .025f), Quaternion.identity);
                foreach (float x in new[] { -.56f, .56f })
                    Rod(b.Black, new Vector3(x * k, s * .712f * k, 2.55f), new Vector3(x * k, s * .724f * k, 2.55f), .03f, 12);
            }
            b.Black.Box(new Vector3(.35f * k, -.38f * k, 2.52f), new Vector3(.16f, .1f, .08f), Quaternion.identity);
            Rod(b.Red, new Vector3(.35f * k, -.38f * k, 2.56f), new Vector3(.35f * k, -.38f * k, 2.58f), .015f, 10);
            // Yellow low balustrade.
            float t = .7f * k, y1 = anyBack ? .45f * k : t;
            if (!anyBack) {
                foreach (float x in new[] { -.45f * k, .15f * k, t })
                    Rod(b.Warm, new Vector3(x, t, 2.48f), new Vector3(x, t, 2.72f), .012f, 8);
                foreach (float z in new[] { 2.61f, 2.7f })
                    Rod(b.Warm, new Vector3(-.45f * k, t, z), new Vector3(t, t, z), .012f, 8);
            }
            foreach (float y in new[] { -.35f * k, .18f * k, y1 })
                Rod(b.Warm, new Vector3(t, y, 2.48f), new Vector3(t, y, 2.72f), .012f, 8);
            foreach (float z in new[] { 2.61f, 2.7f })
                Rod(b.Warm, new Vector3(t, -.35f * k, z), new Vector3(t, y1, z), .012f, 8);
        }
    }
}
