using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Camera-prioritized publisher of analytical rectangular surface / area lights
    /// (<c>StationSurfaceLight.hlsl</c>) for all screen-based and backlit showcase equipment:
    /// vending machines &amp; ATMs, ticket vending &amp; recharge machines (TVM / recharge /
    /// recharge-wall), wall &amp; ceiling monitors, hanging PIDS arrival TVs, and digital /
    /// countdown red LED station clocks.
    ///
    /// Replaces close-range <see cref="LightType.Point"/> hotspots with finite-area
    /// forward-emitting flat screen rectangles (vertical or tilted) whose diffuse spill
    /// scales naturally with screen dimensions and whose specular reflection uses
    /// peak-normalized Most-Representative-Point (MRP) area shading on glossy enamel,
    /// stone, and stainless steel surfaces.
    /// </summary>
    public sealed class StationSurfaceLights : IDisposable {
        public const int MaxLights = 20;

        const float FadeStartDistance = 55f;
        const float FadeEndDistance = 95f;

        static int ActiveCapacity => MaxLights;

        static readonly int CountId = Shader.PropertyToID("_StationSurfaceLightCount");
        static readonly int CenterId = Shader.PropertyToID("_StationSurfaceLightCenter");
        static readonly int NormalId = Shader.PropertyToID("_StationSurfaceLightNormal");
        static readonly int RightId = Shader.PropertyToID("_StationSurfaceLightRight");
        static readonly int ColorId = Shader.PropertyToID("_StationSurfaceLightColor");

        public readonly struct Emitter {
            public readonly string ModuleId;
            public readonly string Variant;
            public readonly Vector3 Center;
            public readonly Vector3 Normal;
            public readonly Vector3 Right;
            public readonly float HalfWidth;
            public readonly float HalfHeight;
            public readonly float Range;
            public readonly Color Color;
            public readonly float Intensity;
            public readonly float StoreyFloorY;
            public readonly float PriorityBias;

            public Emitter(
                string moduleId,
                string variant,
                Vector3 center,
                Vector3 normal,
                Vector3 right,
                float halfWidth,
                float halfHeight,
                float range,
                Color color,
                float intensity,
                float storeyFloorY,
                float priorityBias = 1f) {
                ModuleId = moduleId;
                Variant = variant ?? "";
                Center = center;
                Normal = normal;
                Right = right;
                HalfWidth = halfWidth;
                HalfHeight = halfHeight;
                Range = range;
                Color = color;
                Intensity = intensity;
                StoreyFloorY = storeyFloorY;
                PriorityBias = priorityBias;
            }
        }

        struct RankedEmitter {
            public int Index;
            public float Score;
            public float Distance;
        }

        readonly List<Emitter> emitters = new List<Emitter>(64);
        readonly List<RankedEmitter> ranked = new List<RankedEmitter>(64);
        readonly Vector4[] centerBuf = new Vector4[MaxLights];
        readonly Vector4[] normalBuf = new Vector4[MaxLights];
        readonly Vector4[] rightBuf = new Vector4[MaxLights];
        readonly Vector4[] colorBuf = new Vector4[MaxLights];

        StationIndex source;
        object sourceCells;
        IReadOnlyList<StationModuleRecord> sourceGlass;
        IReadOnlyList<StationModuleRecord> sourceVending;
        IReadOnlyList<StationModuleRecord> sourceTvm;
        IReadOnlyList<StationModuleRecord> sourceMonitor;
        IReadOnlyList<StationModuleRecord> sourceTv;
        IReadOnlyList<StationModuleRecord> sourceClock;
        IReadOnlyList<StationModuleRecord> sourceShelf;
        int sourceBand;
        int sourceUpper;
        bool sourceAllStoreys;
        bool visible;
        bool dirty = true;
        Vector3 lastCamPos = new Vector3(float.PositiveInfinity, float.PositiveInfinity, float.PositiveInfinity);
        Vector3 lastCamFwd = Vector3.forward;
        int activeCount;

        public int EmitterCount => emitters.Count;
        public int ActiveLightCount => activeCount;
        public IReadOnlyList<Emitter> Emitters => emitters;

        public void Sync(StationIndex index, int level, int upper, bool isVisible, Camera overrideCamera = null) {
            int storeyHeight = index?.Document != null && index.Document.StoreyHeight > 0
                ? index.Document.StoreyHeight
                : StationLevelGrid.LadderStep;
            Sync(index, level, upper, storeyHeight, null, isVisible, overrideCamera);
        }

        public void Sync(StationIndex index, int level, int upper, int storeyHeight, StationCeilingMounts mounts,
            bool isVisible, Camera overrideCamera = null, bool allStoreys = false) {
            if (!isVisible || index?.Document == null) {
                Hide();
                return;
            }

            var docCells = index.Document.Cells;
            var glass = index.ModulesOfType("glass");
            var vending = index.ModulesOfType("vending");
            var tvm = index.ModulesOfType("tvm");
            var monitor = index.ModulesOfType("monitor");
            var tv = index.ModulesOfType("tv");
            var clock = index.ModulesOfType("clock");
            var shelf = index.ModulesOfType("shelf");
            bool bandChanged = allStoreys ? !sourceAllStoreys : (sourceAllStoreys || sourceBand != level || sourceUpper != upper);
            bool rebuilt = source == null || bandChanged ||
                !ReferenceEquals(sourceCells, docCells) ||
                !ReferenceEquals(sourceGlass, glass) ||
                !ReferenceEquals(sourceVending, vending) ||
                !ReferenceEquals(sourceTvm, tvm) ||
                !ReferenceEquals(sourceMonitor, monitor) ||
                !ReferenceEquals(sourceTv, tv) ||
                !ReferenceEquals(sourceClock, clock) ||
                !ReferenceEquals(sourceShelf, shelf);
            if (rebuilt) {
                source = index;
                sourceCells = docCells;
                sourceGlass = glass;
                sourceVending = vending;
                sourceTvm = tvm;
                sourceMonitor = monitor;
                sourceTv = tv;
                sourceClock = clock;
                sourceShelf = shelf;
                sourceBand = level;
                sourceUpper = upper;
                sourceAllStoreys = allStoreys;
                RebuildEmitters(index, level, upper, storeyHeight, mounts, allStoreys);
                dirty = true;
            } else if (!ReferenceEquals(source, index)) {
                source = index;
            }

            if (!visible) {
                visible = true;
                dirty = true;
            }

            if (emitters.Count == 0) {
                ClearGlobals();
                return;
            }

            var cam = overrideCamera != null
                ? overrideCamera
                : (StationViewFeature.Active != null && StationViewFeature.Active.viewCamera != null
                    ? StationViewFeature.Active.viewCamera
                    : Camera.main);
            if (cam == null) {
                ClearGlobals();
                return;
            }

            var camPos = cam.transform.position;
            var camFwd = cam.transform.forward;
            if (!dirty &&
                (camPos - lastCamPos).sqrMagnitude < 0.0225f &&
                Vector3.Dot(camFwd, lastCamFwd) > 0.996f) {
                return;
            }

            lastCamPos = camPos;
            lastCamFwd = camFwd;
            dirty = false;
            Publish(camPos, camFwd);
        }

        public void Hide() {
            visible = false;
            ClearGlobals();
        }

        void ClearGlobals() {
            activeCount = 0;
            Shader.SetGlobalFloat(CountId, 0f);
        }

        void Publish(Vector3 camPos, Vector3 camFwd) {
            ranked.Clear();
            for (int i = 0; i < emitters.Count; i++) {
                var e = emitters[i];
                var delta = e.Center - camPos;
                float distSq = delta.sqrMagnitude;
                if (distSq >= FadeEndDistance * FadeEndDistance) continue;
                float dist = Mathf.Sqrt(distSq);
                float facing = dist > 0.05f ? Vector3.Dot(delta / dist, camFwd) : 1f;
                float frustumBias = facing > -0.15f ? 0.52f : 1.65f;
                ranked.Add(new RankedEmitter {
                    Index = i,
                    Score = distSq * e.PriorityBias * frustumBias,
                    Distance = dist,
                });
            }

            if (ranked.Count == 0) {
                ClearGlobals();
                return;
            }

            int cap = ActiveCapacity;
            if (ranked.Count > cap) {
                ranked.Sort((a, b) => a.Score.CompareTo(b.Score));
            }

            int used = 0;
            int limit = Mathf.Min(cap, ranked.Count);
            for (int i = 0; i < limit; i++) {
                var entry = ranked[i];
                var e = emitters[entry.Index];
                float distFade = entry.Distance <= FadeStartDistance
                    ? 1f
                    : Mathf.Clamp01((FadeEndDistance - entry.Distance) / (FadeEndDistance - FadeStartDistance));
                distFade *= distFade;
                float strength = e.Intensity * distFade;
                if (strength <= 0.005f) continue;

                var linearCol = e.Color.linear * strength;
                centerBuf[used] = new Vector4(e.Center.x, e.Center.y, e.Center.z, e.Range);
                normalBuf[used] = new Vector4(e.Normal.x, e.Normal.y, e.Normal.z, e.HalfWidth);
                rightBuf[used] = new Vector4(e.Right.x, e.Right.y, e.Right.z, e.HalfHeight);
                colorBuf[used] = new Vector4(linearCol.r, linearCol.g, linearCol.b, e.StoreyFloorY);
                used++;
            }

            for (int i = used; i < MaxLights; i++) {
                centerBuf[i] = Vector4.zero;
                normalBuf[i] = Vector4.zero;
                rightBuf[i] = Vector4.zero;
                colorBuf[i] = Vector4.zero;
            }

            activeCount = used;
            if (used > 0) {
                Shader.SetGlobalVectorArray(CenterId, centerBuf);
                Shader.SetGlobalVectorArray(NormalId, normalBuf);
                Shader.SetGlobalVectorArray(RightId, rightBuf);
                Shader.SetGlobalVectorArray(ColorId, colorBuf);
            }
            Shader.SetGlobalFloat(CountId, used);
        }

        static Vector3 CurtainClearance(StationModuleRecord mod, IReadOnlyList<StationModuleRecord> glasses) {
            if (mod == null || glasses == null || glasses.Count == 0) return Vector3.zero;
            if (!StationModulePlacement.IsEdgeDecor(mod.Type) || StationFootprints.IsWallMounted(mod)) return Vector3.zero;
            for (int g = 0; g < glasses.Count; g++) {
                var other = glasses[g];
                if (other == null || other.Id == mod.Id || !StationModulePlacement.EdgeDecorGlassShare(mod, other)) continue;
                StationModulePlacement.EdgeDecorClearanceDir(mod.Type, mod.Rotation, out var cx, out var cy);
                if (mod.Axis != 0) {
                    StationBlockAxis.RotateLocal(mod.Axis / 90.0, cx, cy, out double rx, out double ry);
                    return new Vector3((float)(rx * 0.15), 0f, (float)(ry * 0.15));
                }
                return new Vector3(cx * 0.15f, 0f, cy * 0.15f);
            }
            return Vector3.zero;
        }

        static bool HasBackToBackTvMate(StationModuleRecord mod, IReadOnlyList<StationModuleRecord> tvs) {
            int rot = StationFootprints.NormRot(mod.Rotation);
            for (int i = 0; i < tvs.Count; i++) {
                var other = tvs[i];
                if (other == null || ReferenceEquals(other, mod) || other.Id == mod.Id) continue;
                if (other.X == mod.X && other.Y == mod.Y && other.Z == mod.Z &&
                    other.Axis == mod.Axis &&
                    StationFootprints.NormRot(other.Rotation - rot) == 2) {
                    return true;
                }
            }
            return false;
        }

        void RebuildEmitters(StationIndex index, int level, int upper, int storeyHeight, StationCeilingMounts mounts, bool allStoreys) {
            emitters.Clear();
            var doc = index.Document;
            var surfaceLift = StationOutdoorSurfaceLift.ForIndex(index);
            var glasses = index.ModulesOfType("glass");
            float storeyFloorY = level + 1f;

            bool InBand(double exactZ) => allStoreys || (exactZ >= level && exactZ < upper);
            bool CeilingCandidate(double exactZ) => allStoreys || (exactZ < upper && exactZ >= level - storeyHeight);
            float CeilingFloorY(ModuleFacts facts) => allStoreys
                ? StationFloors.Band(facts.Z, doc.Floors, doc.LevelBase, storeyHeight) + 1f
                : storeyFloorY;
            StationCeilingMounts EnsureMounts() => mounts ??= StationCeilingMounts.ForIndex(index);

            // 1. Vending machines & ATMs (`VendingModel.ts` + `runtime-views.json`).
            var vendings = index.ModulesOfType("vending");
            for (int i = 0; i < vendings.Count; i++) {
                var mod = vendings[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;

                var variant = mod.Config.Text("variant");
                var rot = ModulePlacement.Rotation(mod.Facts);
                float floorY = (float)mod.ExactZ + 1f + surfaceLift.LiftOf(mod);
                var floorPivot = new Vector3(mod.X + 0.5f, floorY, mod.Y + 0.5f) + ModulePlacement.AnchorOffset(mod.Facts);
                var curtainOffset = CurtainClearance(mod, glasses);

                //   vending:      offsetZ = +0.134, glass at (-0.138, 1.125, -0.344), 0.459 x 1.261 m
                //   vending-wide: offsetZ = +0.100, glass at (+0.292, 1.225, -0.378), 1.499 x 1.461 m
                //   atm:          offsetZ = +0.100, screen at (0.000, 1.525, -0.276), recessed fascia
                Vector3 localCenter;
                float halfW;
                float halfH;
                float range;
                float intensity;
                float priorityBias;
                Color color;

                if (variant == "wide") {
                    localCenter = new Vector3(0.292f, 1.225f, 0.100f - 0.378f - 0.014f);
                    halfW = 0.750f;
                    halfH = 0.730f;
                    range = 4.2f;
                    intensity = 0.62f;
                    priorityBias = 0.78f;
                    color = new Color(0.88f, 0.95f, 1.0f);
                } else if (variant == "atm") {
                    localCenter = new Vector3(0f, 1.56f, 0.100f - 0.330f);
                    halfW = 0.30f;
                    halfH = 0.25f;
                    range = 2.6f;
                    intensity = 0.42f;
                    priorityBias = 0.95f;
                    color = new Color(0.80f, 0.92f, 1.0f);
                } else {
                    localCenter = new Vector3(-0.138f, 1.125f, 0.134f - 0.344f - 0.014f);
                    halfW = 0.230f;
                    halfH = 0.630f;
                    range = 3.4f;
                    intensity = 0.68f;
                    priorityBias = 0.85f;
                    color = new Color(0.88f, 0.95f, 1.0f);
                }

                var worldCenter = floorPivot + curtainOffset + rot * localCenter;
                var worldNormal = (rot * Vector3.back).normalized;
                var worldRight = (rot * Vector3.right).normalized;

                emitters.Add(new Emitter(
                    mod.Id,
                    variant,
                    worldCenter,
                    worldNormal,
                    worldRight,
                    halfW,
                    halfH,
                    range,
                    color,
                    intensity,
                    floorY,
                    priorityBias));
            }

            // 2. Ticket vending & recharge machines (`TvmModel.ts` / `RechargeMachineModel.ts` + `runtime-views.json`).
            //    standard:      offsetZ = +0.200, sloped console screen at (-0.101, 1.113, -0.219), 0.326 x 0.296 m, tilted +17.7 deg up
            //    recharge:      offsetZ = +0.220, screen at (0.000, 1.528, -0.072), 0.543 x 0.798 m, tilted +2.0 deg up
            //    recharge-wall: offsetZ =  0.000, wall-mounted at z = -0.250 facing +Z (outward into room), 0.543 x 0.344 m
            var tvms = index.ModulesOfType("tvm");
            for (int i = 0; i < tvms.Count; i++) {
                var mod = tvms[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;

                var variant = mod.Config.Text("variant");
                Vector3 wfPivot = default;
                Quaternion wfRot = default;
                var hasWf = variant == "recharge-wall" && ModulePlacement.TryWallFacePose(mod.Facts, out wfPivot, out wfRot);
                var rot = hasWf ? wfRot : ModulePlacement.Rotation(mod.Facts);
                float floorY = (float)mod.ExactZ + 1f + surfaceLift.LiftOf(mod);
                var floorPivot = hasWf ? wfPivot : new Vector3(mod.X + 0.5f, floorY, mod.Y + 0.5f) + ModulePlacement.AnchorOffset(mod.Facts);
                var curtainOffset = CurtainClearance(mod, glasses);

                Vector3 localCenter;
                Vector3 localNormal;
                Vector3 localRight;
                float halfW;
                float halfH;
                float range;
                float intensity;
                float priorityBias;
                Color color;

                if (variant == "recharge") {
                    localNormal = new Vector3(0f, 0.0355f, -0.9994f).normalized;
                    localRight = Vector3.right;
                    localCenter = new Vector3(0f, 1.528f, 0.220f - 0.072f) + localNormal * 0.012f;
                    halfW = 0.272f;
                    halfH = 0.399f;
                    range = 3.0f;
                    intensity = 0.52f;
                    priorityBias = 0.80f;
                    color = new Color(0.72f, 0.92f, 1.0f);
                } else if (variant == "recharge-wall") {
                    localNormal = Vector3.forward;
                    localRight = Vector3.left;
                    localCenter = new Vector3(0f, 1.443f, -0.250f + 0.012f);
                    halfW = 0.272f;
                    halfH = 0.172f;
                    range = 2.6f;
                    intensity = 0.50f;
                    priorityBias = 0.82f;
                    color = new Color(0.72f, 0.92f, 1.0f);
                } else {
                    // Console slope runs from (y=0.86, z=-0.30) to (y=1.36, z=-0.14): outward normal (0, 0.16, -0.50) normalized.
                    localNormal = new Vector3(0f, 0.3048f, -0.9524f).normalized;
                    localRight = Vector3.right;
                    localCenter = new Vector3(-0.101f, 1.113f, 0.200f - 0.219f) + localNormal * 0.014f;
                    halfW = 0.185f;
                    halfH = 0.165f;
                    range = 2.6f;
                    intensity = 0.52f;
                    priorityBias = 0.78f;
                    color = new Color(0.74f, 0.88f, 1.0f);
                }

                emitters.Add(new Emitter(
                    mod.Id,
                    string.IsNullOrEmpty(variant) ? "tvm" : "tvm-" + variant,
                    floorPivot + curtainOffset + rot * localCenter,
                    (rot * localNormal).normalized,
                    (rot * localRight).normalized,
                    halfW,
                    halfH,
                    range,
                    color,
                    intensity,
                    floorY,
                    priorityBias));
            }

            // 3. Wall & ceiling security/operations monitors (`MonitorModel.ts` + `StationMonitorCctvArtwork.cs`).
            //    wall:    2.96 x 1.96 m screen at local (0, 1.50, -0.280) facing +Z (into room)
            //    ceiling: 0.80 x 0.54 m screen at underside - 0.90, local z = -0.118 facing -Z
            var monitors = index.ModulesOfType("monitor");
            for (int i = 0; i < monitors.Count; i++) {
                var mod = monitors[i];
                var facts = mod?.Facts;
                if (facts == null) continue;
                bool wall = string.Equals(mod.Config.Text("mount"), "wall", StringComparison.Ordinal);
                Vector3 wfPivot = default;
                Quaternion wfRot = default;
                var hasWf = wall && ModulePlacement.TryWallFacePose(facts, out wfPivot, out wfRot);
                var rot = hasWf ? wfRot : ModulePlacement.Rotation(facts);
                if (wall) {
                    if (!InBand(facts.ExactZ)) continue;
                    float floorY = (float)facts.ExactZ + 1f + surfaceLift.LiftOf(mod);
                    var pivot = hasWf ? wfPivot : new Vector3(facts.X + 0.5f, floorY, facts.Y + 0.5f) +
                                ModulePlacement.AnchorOffset(facts) +
                                StationCoordinates.Point(ModulePlacement.RunCentre(facts));
                    var worldCenter = pivot + rot * new Vector3(0f, 1.50f, -0.280f);
                    emitters.Add(new Emitter(
                        mod.Id,
                        "monitor-wall",
                        worldCenter,
                        (rot * Vector3.forward).normalized,
                        (rot * Vector3.left).normalized,
                        halfWidth: 1.48f,
                        halfHeight: 0.98f,
                        range: 4.8f,
                        color: new Color(0.68f, 0.90f, 0.98f),
                        intensity: 0.42f,
                        storeyFloorY: floorY,
                        priorityBias: 0.40f));
                } else {
                    if (!CeilingCandidate(facts.ExactZ)) continue;
                    float underside = (float)EnsureMounts().Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                    float centreY = underside - 0.90f;
                    if (!allStoreys && (centreY < level || centreY >= upper)) continue;
                    var worldCenter = new Vector3(facts.X + 0.5f, centreY, facts.Y + 0.5f) + ModulePlacement.AnchorOffset(facts) + rot * new Vector3(0f, 0f, -0.118f);
                    emitters.Add(new Emitter(
                        mod.Id,
                        "monitor-ceiling",
                        worldCenter,
                        (rot * Vector3.back).normalized,
                        (rot * Vector3.right).normalized,
                        halfWidth: 0.40f,
                        halfHeight: 0.27f,
                        range: 3.8f,
                        color: new Color(0.74f, 0.94f, 0.96f),
                        intensity: 0.68f,
                        storeyFloorY: CeilingFloorY(facts),
                        priorityBias: 0.42f));
                }
            }

            // 4. Hanging PIDS arrival televisions (`TvModel.ts` — 1.42 x 0.80 m backlit screen facing -Z).
            //    Double-sided TVs are two opposing records in `tvs`, so each record emits its own viewing face.
            var tvs = index.ModulesOfType("tv");
            for (int i = 0; i < tvs.Count; i++) {
                var mod = tvs[i];
                var facts = mod?.Facts;
                if (facts == null || !CeilingCandidate(facts.ExactZ)) continue;
                float underside = (float)EnsureMounts().Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                float centreY = underside - 0.85f;
                if (!allStoreys && (centreY < level || centreY >= upper)) continue;
                var rot = ModulePlacement.Rotation(facts);
                float faceZ = HasBackToBackTvMate(mod, tvs) ? -0.120f : -0.070f;
                var worldCenter = new Vector3(facts.X + 0.5f, centreY, facts.Y + 0.5f) + ModulePlacement.AnchorOffset(facts) + rot * new Vector3(0f, 0f, faceZ);
                emitters.Add(new Emitter(
                    mod.Id,
                    "tv",
                    worldCenter,
                    (rot * Vector3.back).normalized,
                    (rot * Vector3.right).normalized,
                    halfWidth: 0.71f,
                    halfHeight: 0.40f,
                    range: 3.6f,
                    color: new Color(0.84f, 0.92f, 1.0f),
                    intensity: 0.50f,
                    storeyFloorY: CeilingFloorY(facts),
                    priorityBias: 0.68f));
            }

            // 5. Digital & countdown red LED hanging station clocks (`ClockModel.ts` — double-sided 0.91 x 0.36 m LED faces).
            var clocks = index.ModulesOfType("clock");
            for (int i = 0; i < clocks.Count; i++) {
                var mod = clocks[i];
                var facts = mod?.Facts;
                if (facts == null || !CeilingCandidate(facts.ExactZ)) continue;
                if (StationFootprints.ClockPaletteId(mod.Config) == "clock") continue;
                float underside = (float)EnsureMounts().Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                float centreY = underside - 0.53f;
                if (!allStoreys && (centreY < level || centreY >= upper)) continue;
                var rot = ModulePlacement.Rotation(facts);
                var pivot = new Vector3(facts.X + 0.5f, centreY, facts.Y + 0.5f) + ModulePlacement.AnchorOffset(facts);
                var clockVariant = string.IsNullOrEmpty(mod.Config.Text("variant")) ? "digital" : mod.Config.Text("variant");
                var clockColor = new Color(1.0f, 0.24f, 0.16f);
                float clockFloorY = CeilingFloorY(facts);

                // Front face (-Z)
                emitters.Add(new Emitter(
                    mod.Id,
                    "clock-" + clockVariant + "-front",
                    pivot + rot * new Vector3(0f, 0f, -0.094f),
                    (rot * Vector3.back).normalized,
                    (rot * Vector3.right).normalized,
                    halfWidth: 0.455f,
                    halfHeight: 0.18f,
                    range: 2.8f,
                    color: clockColor,
                    intensity: 0.56f,
                    storeyFloorY: clockFloorY,
                    priorityBias: 0.65f));

                // Back face (+Z)
                emitters.Add(new Emitter(
                    mod.Id,
                    "clock-" + clockVariant + "-back",
                    pivot + rot * new Vector3(0f, 0f, 0.094f),
                    (rot * Vector3.forward).normalized,
                    (rot * Vector3.left).normalized,
                    halfWidth: 0.455f,
                    halfHeight: 0.18f,
                    range: 2.8f,
                    color: clockColor,
                    intensity: 0.56f,
                    storeyFloorY: clockFloorY,
                    priorityBias: 0.65f));
            }

            // 6. Powered retail shelves & refrigerated coolers (`ShelfModel.ts`, `IceCreamFreezer.ts`,
            //    `HotFoodCounter.ts`, `DisplayShelves.ts`, `ClothingFixtures.ts`, `ProduceDisplay.ts`, `WideBackbar.ts`).
            var shelves = index.ModulesOfType("shelf");
            for (int i = 0; i < shelves.Count; i++) {
                var mod = shelves[i];
                var facts = mod?.Facts;
                if (facts == null || !InBand(facts.ExactZ)) continue;

                var variant = mod.Config.Text("variant");
                if (string.IsNullOrEmpty(variant)) continue;

                Vector3 localCenter;
                Vector3 localNormal = Vector3.back;
                Vector3 localRight = Vector3.right;
                float halfW;
                float halfH;
                float range;
                float intensity;
                float priorityBias;
                Color color;

                if (variant == "cooler" || variant == "cooler-dark" || variant == "cooler-open") {
                    localCenter = new Vector3(0f, 1.10f, -0.22f);
                    halfW = 0.42f;
                    halfH = 0.78f;
                    range = 3.2f;
                    intensity = 0.54f;
                    priorityBias = 0.88f;
                    color = new Color(0.86f, 0.95f, 1.0f);
                } else if (variant == "ice-cream") {
                    localNormal = new Vector3(0f, 0.92f, -0.39f).normalized;
                    localCenter = new Vector3(0f, 0.92f, 0f);
                    halfW = 0.42f;
                    halfH = 0.24f;
                    range = 2.4f;
                    intensity = 0.36f;
                    priorityBias = 0.95f;
                    color = new Color(0.86f, 0.95f, 1.0f);
                } else if (variant == "oven-counter") {
                    localCenter = new Vector3(0f, 1.38f, -0.28f);
                    halfW = 0.40f;
                    halfH = 0.34f;
                    range = 2.8f;
                    intensity = 0.48f;
                    priorityBias = 0.90f;
                    color = new Color(1.0f, 0.85f, 0.60f);
                } else if (variant == "books" || variant == "bags" ||
                           variant == "clothing-wall" || variant == "clothing-shoes" ||
                           variant == "fruit-tiered" ||
                           variant == "cafe-backbar" || variant == "cafe-backbar-2" || variant == "cafe-backbar-4") {
                    localCenter = new Vector3(0f, 1.25f, -0.20f);
                    halfW = variant == "cafe-backbar-4" ? 1.85f : variant == "cafe-backbar-2" ? 0.90f : 0.42f;
                    halfH = 0.65f;
                    range = variant == "cafe-backbar-4" ? 3.4f : 2.8f;
                    intensity = 0.40f;
                    priorityBias = 0.96f;
                    color = new Color(1.0f, 0.88f, 0.68f);
                } else {
                    continue;
                }

                var rot = ModulePlacement.Rotation(facts);
                float floorY = (float)facts.ExactZ + 1f + surfaceLift.LiftOf(mod);
                var pivot = new Vector3(facts.X + 0.5f, floorY, facts.Y + 0.5f) +
                            ModulePlacement.AnchorOffset(facts) +
                            StationCoordinates.Point(ModulePlacement.RunCentre(facts));
                var curtainOffset = CurtainClearance(mod, glasses);

                emitters.Add(new Emitter(
                    mod.Id,
                    "shelf-" + variant,
                    pivot + curtainOffset + rot * localCenter,
                    (rot * localNormal).normalized,
                    (rot * localRight).normalized,
                    halfW,
                    halfH,
                    range,
                    color,
                    intensity,
                    floorY,
                    priorityBias));
            }
        }

        public void Dispose() {
            Hide();
            emitters.Clear();
            ranked.Clear();
            source = null;
        }
    }
}
