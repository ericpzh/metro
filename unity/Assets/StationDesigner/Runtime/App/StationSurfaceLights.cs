using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Camera-prioritized publisher of analytical rectangular surface / area lights
    /// (<c>StationSurfaceLight.hlsl</c>) for upright backlit equipment showcases:
    /// compact vending machines, wide snack/drink vending machines, and ATMs.
    ///
    /// Replaces close-range <see cref="LightType.Point"/> hotspots with finite-area
    /// forward-emitting window rectangles whose diffuse spill scales naturally with window
    /// dimensions and whose specular reflection uses peak-normalized Most-Representative-Point
    /// (MRP) area shading on glossy enamel, stone, and stainless steel surfaces.
    /// </summary>
    public sealed class StationSurfaceLights : IDisposable {
        public const int MaxLights = 12;

        const float FadeStartDistance = 20f;
        const float FadeEndDistance = 32f;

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

        readonly List<Emitter> emitters = new List<Emitter>(32);
        readonly List<RankedEmitter> ranked = new List<RankedEmitter>(32);
        readonly Vector4[] centerBuf = new Vector4[MaxLights];
        readonly Vector4[] normalBuf = new Vector4[MaxLights];
        readonly Vector4[] rightBuf = new Vector4[MaxLights];
        readonly Vector4[] colorBuf = new Vector4[MaxLights];

        StationIndex source;
        int sourceBand;
        bool visible;
        bool dirty = true;
        Vector3 lastCamPos = new Vector3(float.PositiveInfinity, float.PositiveInfinity, float.PositiveInfinity);
        Vector3 lastCamFwd = Vector3.forward;
        int activeCount;

        public int EmitterCount => emitters.Count;
        public int ActiveLightCount => activeCount;
        public IReadOnlyList<Emitter> Emitters => emitters;

        public void Sync(StationIndex index, int level, int upper, bool isVisible, Camera overrideCamera = null) {
            if (!isVisible || index?.Document == null) {
                Hide();
                return;
            }

            bool rebuilt = !ReferenceEquals(source, index) || sourceBand != level;
            if (rebuilt) {
                source = index;
                sourceBand = level;
                RebuildEmitters(index, level, upper);
                dirty = true;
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

            if (ranked.Count > MaxLights) {
                ranked.Sort((a, b) => a.Score.CompareTo(b.Score));
            }

            int used = 0;
            int limit = Mathf.Min(MaxLights, ranked.Count);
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

        void RebuildEmitters(StationIndex index, int level, int upper) {
            emitters.Clear();
            var vendings = index.ModulesOfType("vending");
            if (vendings.Count == 0) return;

            var surfaceLift = StationOutdoorSurfaceLift.ForIndex(index);
            var glasses = index.ModulesOfType("glass");

            for (int i = 0; i < vendings.Count; i++) {
                var mod = vendings[i];
                if (mod == null || mod.ExactZ < level || mod.ExactZ >= upper) continue;

                var variant = mod.Config.Text("variant");
                var rot = ModulePlacement.Rotation(mod.Rotation);
                float floorY = (float)mod.ExactZ + 1f + surfaceLift.LiftOf(mod);
                var floorPivot = new Vector3(mod.X + 0.5f, floorY, mod.Y + 0.5f);

                // Match `ModulePlacement.Resolve` glass-curtain clearance (0.15 m).
                Vector3 curtainOffset = Vector3.zero;
                for (int g = 0; g < glasses.Count; g++) {
                    var other = glasses[g];
                    if (other == null || other.Id == mod.Id || !StationModulePlacement.EdgeDecorGlassShare(mod, other)) continue;
                    StationModulePlacement.EdgeDecorClearanceDir(mod.Type, mod.Rotation, out var cx, out var cy);
                    curtainOffset = new Vector3(cx * 0.15f, 0f, cy * 0.15f);
                    break;
                }

                // Local window plane geometry matching `VendingModel.ts` + `runtime-views.json`:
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
        }

        public void Dispose() {
            Hide();
            emitters.Clear();
            ranked.Clear();
            source = null;
        }
    }
}
