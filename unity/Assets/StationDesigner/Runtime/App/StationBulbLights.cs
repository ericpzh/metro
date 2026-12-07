using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Upgrades dead matte-painted pilot bulbs and signal lenses on promoted equipment prefabs
    /// into crisp self-illuminated materials without mutating source prefab assets or adding
    /// cloudy halos. Works identically for GPU-instanced batches and individual prefab instances.
    /// </summary>
    public static class StationBulbMaterials {
        const string SectionUnlitShaderName = "Metro/Station Section Unlit";
        const string SectionUnlitResource = "StationSectionUnlit";
        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");
        static readonly int MetallicId = Shader.PropertyToID("_Metallic");
        static readonly int SmoothnessId = Shader.PropertyToID("_Smoothness");
        static readonly int VertexColorWeightId = Shader.PropertyToID("_VertexColorWeight");
        static readonly int ShowcaseLightId = Shader.PropertyToID("_ShowcaseLight");
        static readonly int FixtureReflectionId = Shader.PropertyToID("_FixtureReflection");

        static Material pilotGreen;
        static Material pilotAmber;
        static Material pilotRed;
        static Material signalRed;
        static Material signalGreen;
        static Material tunnelLamp;
        static Material vendingCaseLight;
        static Material vendingBacklight;
        static Material vendingShowcaseGlass;
        static readonly Dictionary<Material, Material> vendingStockCache = new Dictionary<Material, Material>();

        static Shader FindBulbShader() =>
            Resources.Load<Shader>(SectionUnlitResource)
            ?? Shader.Find(SectionUnlitShaderName)
            ?? Shader.Find("Universal Render Pipeline/Unlit")
            ?? Shader.Find("Unlit/Color");

        static Material EnsureBulb(ref Material slot, string name, Color color) {
            if (slot != null) return slot;
            var shader = FindBulbShader();
            if (shader == null) return null;
            slot = new Material(shader) {
                name = name,
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            slot.SetColor(BaseColorId, color);
            return slot;
        }

        public static Material PilotGreen => EnsureBulb(ref pilotGreen, "bulb-pilot-green", new Color(0.24f, 1.0f, 0.50f, 1f));
        public static Material PilotAmber => EnsureBulb(ref pilotAmber, "bulb-pilot-amber", new Color(1.0f, 0.78f, 0.16f, 1f));
        public static Material PilotRed => EnsureBulb(ref pilotRed, "bulb-pilot-red", new Color(1.0f, 0.24f, 0.16f, 1f));
        public static Material SignalRed => EnsureBulb(ref signalRed, "bulb-signal-red", new Color(1.0f, 0.15f, 0.08f, 1f));
        public static Material SignalGreen => EnsureBulb(ref signalGreen, "bulb-signal-green", new Color(0.18f, 0.98f, 0.50f, 1f));
        public static Material TunnelLamp => EnsureBulb(ref tunnelLamp, "tunnel light", new Color(1f, .96f, .86f));
        public static Material VendingCaseLight => EnsureBulb(ref vendingCaseLight, "vending-case-light", new Color(0.94f, 0.98f, 1.0f, 1f));

        public static Material VendingBacklight {
            get {
                if (vendingBacklight != null) return vendingBacklight;
                var shader = StationFinishLibrary.FindShader();
                if (shader == null) return null;
                vendingBacklight = new Material(shader) {
                    name = "vending-showcase-backlight",
                    hideFlags = HideFlags.HideAndDontSave,
                    enableInstancing = true,
                };
                vendingBacklight.SetColor(BaseColorId, new Color(0.76f, 0.83f, 0.88f, 1f));
                if (vendingBacklight.HasProperty(MetallicId)) vendingBacklight.SetFloat(MetallicId, 0.04f);
                if (vendingBacklight.HasProperty(SmoothnessId)) vendingBacklight.SetFloat(SmoothnessId, 0.28f);
                if (vendingBacklight.HasProperty(VertexColorWeightId)) vendingBacklight.SetFloat(VertexColorWeightId, 0f);
                if (vendingBacklight.HasProperty(FixtureReflectionId)) vendingBacklight.SetVector(FixtureReflectionId, Vector4.zero);
                if (vendingBacklight.HasProperty(ShowcaseLightId))
                    vendingBacklight.SetVector(ShowcaseLightId, new Vector4(0.36f, 0.42f, 0.47f, 0.25f));
                vendingBacklight.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
                return vendingBacklight;
            }
        }

        public static Material VendingShowcaseGlass {
            get {
                if (vendingShowcaseGlass != null) return vendingShowcaseGlass;
                var fallback = Shader.Find("Universal Render Pipeline/Lit");
                var glass = StationGlazing.ShowcasePane(fallback, "vending-showcase-glass");
                if (glass != null) {
                    glass.hideFlags = HideFlags.HideAndDontSave;
                    vendingShowcaseGlass = glass;
                }
                return vendingShowcaseGlass;
            }
        }

        static Material ResolveVendingStockMaterial(Material source) {
            if (source == null) return null;
            if (vendingStockCache.TryGetValue(source, out var cached) && cached != null) return cached;
            var shader = StationFinishLibrary.FindShader();
            if (shader == null) return source;

            var mat = new Material(shader) {
                name = CleanName(source) + " (vending-lit)",
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            if (source.HasProperty("baseColorFactor")) mat.SetColor(BaseColorId, source.GetColor("baseColorFactor"));
            else if (source.HasProperty(BaseColorId)) mat.SetColor(BaseColorId, source.GetColor(BaseColorId));
            else mat.SetColor(BaseColorId, Color.white);

            if (source.HasProperty("baseColorTexture")) {
                var tex = source.GetTexture("baseColorTexture");
                if (tex != null) mat.SetTexture(BaseMapId, tex);
            } else if (source.HasProperty(BaseMapId)) {
                var tex = source.GetTexture(BaseMapId);
                if (tex != null) mat.SetTexture(BaseMapId, tex);
            }

            if (mat.HasProperty(MetallicId))
                mat.SetFloat(MetallicId, source.HasProperty("metallicFactor") ? source.GetFloat("metallicFactor") : 0.05f);
            if (mat.HasProperty(SmoothnessId)) {
                float rough = source.HasProperty("roughnessFactor") ? source.GetFloat("roughnessFactor") : 0.65f;
                mat.SetFloat(SmoothnessId, Mathf.Clamp01(1f - rough));
            }
            if (mat.HasProperty(VertexColorWeightId)) mat.SetFloat(VertexColorWeightId, 0f);
            if (mat.HasProperty(FixtureReflectionId)) mat.SetVector(FixtureReflectionId, Vector4.zero);
            if (mat.HasProperty(ShowcaseLightId))
                mat.SetVector(ShowcaseLightId, new Vector4(0.36f, 0.40f, 0.44f, 1.0f));
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            vendingStockCache[source] = mat;
            return mat;
        }

        static bool IsVendingShowcasePrefab(string prefabName) =>
            IsPrefab(prefabName, "Vending") || IsPrefab(prefabName, "VendingWide");

        static string CleanName(Material mat) {
            if (mat == null || string.IsNullOrEmpty(mat.name)) return "";
            string n = mat.name;
            const string inst = " (Instance)";
            if (n.EndsWith(inst, StringComparison.Ordinal)) n = n.Substring(0, n.Length - inst.Length);
            return n.Trim();
        }

        static bool IsPrefab(string prefabName, string expected) =>
            !string.IsNullOrEmpty(prefabName) &&
            (string.Equals(prefabName, expected, StringComparison.OrdinalIgnoreCase) ||
             prefabName.StartsWith(expected + "(", StringComparison.OrdinalIgnoreCase));

        /// <summary>
        /// Return an emissive bulb replacement material for a prefab sub-mesh part, or the
        /// original <paramref name="source"/> material unchanged when it is not an indicator bulb.
        /// </summary>
        public static Material ResolvePartMaterial(string prefabName, string nodeName, Vector3 localBoundsSize, Material source) {
            if (source == null || string.IsNullOrEmpty(prefabName)) return source;
            string matName = CleanName(source);
            float maxAxis = Mathf.Max(localBoundsSize.x, Mathf.Max(localBoundsSize.y, localBoundsSize.z));

            if (IsPrefab(prefabName, "ElectricalCabinet")) {
                if (nodeName != null && nodeName.StartsWith("pilot-lamp", StringComparison.Ordinal)) {
                    if (string.Equals(matName, "green", StringComparison.OrdinalIgnoreCase)) return PilotGreen ?? source;
                    if (string.Equals(matName, "orange", StringComparison.OrdinalIgnoreCase)) return PilotAmber ?? source;
                    if (string.Equals(matName, "cabinet-control-red", StringComparison.OrdinalIgnoreCase)) return PilotRed ?? source;
                }
                return source;
            }

            if (IsPrefab(prefabName, "XrayScanner")) {
                bool named = !string.IsNullOrEmpty(nodeName) &&
                    (nodeName.IndexOf("ready-light", StringComparison.OrdinalIgnoreCase) >= 0 ||
                     nodeName.IndexOf("warning-light", StringComparison.OrdinalIgnoreCase) >= 0);
                if (named || maxAxis <= 0.09f) {
                    if (string.Equals(matName, "green", StringComparison.OrdinalIgnoreCase)) return PilotGreen ?? source;
                    if (string.Equals(matName, "orange", StringComparison.OrdinalIgnoreCase)) return PilotAmber ?? source;
                }
                return source;
            }

            if (IsPrefab(prefabName, "MetalDetector")) {
                if (maxAxis <= 0.08f) {
                    if (string.Equals(matName, "green", StringComparison.OrdinalIgnoreCase)) return PilotGreen ?? source;
                    if (string.Equals(matName, "orange", StringComparison.OrdinalIgnoreCase)) return PilotAmber ?? source;
                }
                return source;
            }

            if (IsPrefab(prefabName, "RailSignal") || prefabName.StartsWith("TrafficLight", StringComparison.OrdinalIgnoreCase)) {
                if (string.Equals(matName, "ledRed", StringComparison.OrdinalIgnoreCase)) return SignalRed ?? source;
                if (string.Equals(matName, "ledGreen", StringComparison.OrdinalIgnoreCase)) return SignalGreen ?? source;
                return source;
            }

            if (IsVendingShowcasePrefab(prefabName)) {
                if (string.Equals(nodeName, "showcase-glass", StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(matName, "glass", StringComparison.OrdinalIgnoreCase)) {
                    return VendingShowcaseGlass ?? source;
                }
                if (string.Equals(nodeName, "stock-bay-back", StringComparison.OrdinalIgnoreCase)) {
                    return VendingBacklight ?? source;
                }
                if ((nodeName != null && nodeName.StartsWith("case-light", StringComparison.OrdinalIgnoreCase)) ||
                    string.Equals(matName, "cabinetLight", StringComparison.OrdinalIgnoreCase)) {
                    return VendingCaseLight ?? source;
                }
                if (matName.StartsWith("shelfGoods_", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matName, "retailPrint", StringComparison.OrdinalIgnoreCase)) {
                    return ResolveVendingStockMaterial(source);
                }
                return source;
            }

            return source;
        }

        /// <summary>Upgrade indicator bulbs in an instantiated prefab hierarchy without mutating shared prefab assets.</summary>
        public static void UpgradeHierarchy(string prefabName, GameObject instance) {
            if (instance == null || string.IsNullOrEmpty(prefabName)) return;
            if (!IsPrefab(prefabName, "ElectricalCabinet") &&
                !IsPrefab(prefabName, "XrayScanner") &&
                !IsPrefab(prefabName, "MetalDetector") &&
                !IsPrefab(prefabName, "RailSignal") &&
                !IsVendingShowcasePrefab(prefabName) &&
                !prefabName.StartsWith("TrafficLight", StringComparison.OrdinalIgnoreCase)) {
                return;
            }

            var rootInv = instance.transform.worldToLocalMatrix;
            var filters = instance.GetComponentsInChildren<MeshFilter>(includeInactive: true);
            for (int i = 0; i < filters.Length; i++) {
                var mf = filters[i];
                if (mf == null || mf.sharedMesh == null) continue;
                var mr = mf.GetComponent<MeshRenderer>();
                if (mr == null) continue;
                var mats = mr.sharedMaterials;
                if (mats == null || mats.Length == 0) continue;

                var localBounds = StationPrefabMeshTemplate.TransformBounds(mf.sharedMesh.bounds, rootInv * mf.transform.localToWorldMatrix);
                bool changed = false;
                for (int s = 0; s < mats.Length; s++) {
                    var replaced = ResolvePartMaterial(prefabName, mf.gameObject.name, localBounds.size, mats[s]);
                    if (!ReferenceEquals(replaced, mats[s])) {
                        mats[s] = replaced;
                        changed = true;
                    }
                }
                if (changed) mr.sharedMaterials = mats;
            }
        }
    }

    /// <summary>
    /// Camera-prioritized pool of real URP local <see cref="LightType.Point"/> sources driven by
    /// active-storey station equipment bearing light bulbs, signal lenses, pilot LEDs, or backlit
    /// displays (rail signals, electrical cabinets, monitors, TVs, TVMs, digital clocks, traffic
    /// lights, security scanners, escalator/lift/gate indicators, ticket booths, vending,
    /// tunnel wall lights).
    /// </summary>
    public sealed class StationBulbLights : IDisposable {
        const float RailSignalScale = 1f / 2.59f;
        const float FadeStartDistance = 24f;
        const float FadeEndDistance = 38f;

        internal readonly struct Emitter {
            public readonly string ModuleId;
            public readonly Vector3 Position;
            public readonly Vector3 AltPosition;
            public readonly Color Color;
            public readonly Color AltColor;
            public readonly float Range;
            public readonly float Intensity;
            public readonly float PriorityBias;
            public readonly bool DaylightScaled;
            public readonly bool IsRailSignal;
            public readonly Vector3 Forward;
            public readonly float SpotAngle;

            public Emitter(Vector3 position, Color color, float range, float intensity,
                float priorityBias = 1f, bool daylightScaled = false,
                string moduleId = null, bool isRailSignal = false,
                Vector3 altPosition = default, Color altColor = default,
                Vector3 forward = default, float spotAngle = 0f) {
                ModuleId = moduleId;
                Position = position;
                AltPosition = altPosition;
                Color = color;
                AltColor = altColor;
                Range = range;
                Intensity = intensity;
                PriorityBias = priorityBias;
                DaylightScaled = daylightScaled;
                IsRailSignal = isRailSignal;
                Forward = forward;
                SpotAngle = spotAngle;
            }
        }

        struct RankedEmitter {
            public int Index;
            public float Score;
            public float Distance;
        }

        static int PoolCapacity => Application.platform == RuntimePlatform.WebGLPlayer ? 4 : 24;

        readonly List<Emitter> emitters = new List<Emitter>(64);
        readonly List<RankedEmitter> ranked = new List<RankedEmitter>(64);
        readonly List<Light> pool = new List<Light>(24);
        readonly Dictionary<string, bool> signalGreenLookup = new Dictionary<string, bool>(8, StringComparer.Ordinal);

        GameObject poolRoot;
        StationIndex source;
        int sourceBand;
        bool visible;
        bool dirtyPool = true;
        Vector3 lastCamPos = new Vector3(float.PositiveInfinity, float.PositiveInfinity, float.PositiveInfinity);
        Vector3 lastCamFwd = Vector3.forward;
        float lastNightFactor = -1f;
        int lastSignalHash;
        int activeCount;

        public int EmitterCount => emitters.Count;
        public int ActiveLightCount => activeCount;

        public void Sync(StationIndex index, int level, int upper, int storeyHeight, StationCeilingMounts mounts,
            bool isVisible, Camera overrideCamera = null) {
            if (!isVisible || index?.Document == null) {
                Hide();
                return;
            }

            bool rebuilt = !ReferenceEquals(source, index) || sourceBand != level;
            if (rebuilt) {
                source = index;
                sourceBand = level;
                RebuildEmitters(index, level, upper, storeyHeight, mounts);
                dirtyPool = true;
            }

            if (!visible) {
                visible = true;
                dirtyPool = true;
            }

            if (emitters.Count == 0) {
                DisablePoolLights();
                return;
            }

            var cam = overrideCamera != null
                ? overrideCamera
                : (StationViewFeature.Active != null && StationViewFeature.Active.viewCamera != null
                    ? StationViewFeature.Active.viewCamera
                    : Camera.main);
            if (cam == null) {
                DisablePoolLights();
                return;
            }

            float sunIntensity = RenderSettings.sun != null ? RenderSettings.sun.intensity : (1.5f / Mathf.PI);
            float nightFactor = Mathf.Clamp01(1f - sunIntensity / (1.5f / Mathf.PI));
            var camPos = cam.transform.position;
            var camFwd = cam.transform.forward;
            int sigHash = RefreshRailSignalAspects();

            if (!dirtyPool &&
                sigHash == lastSignalHash &&
                (camPos - lastCamPos).sqrMagnitude < 0.0225f &&
                Vector3.Dot(camFwd, lastCamFwd) > 0.996f &&
                Mathf.Abs(nightFactor - lastNightFactor) < 0.02f) {
                return;
            }

            lastCamPos = camPos;
            lastCamFwd = camFwd;
            lastNightFactor = nightFactor;
            lastSignalHash = sigHash;
            dirtyPool = false;

            UpdatePool(camPos, camFwd, nightFactor);
        }

        int RefreshRailSignalAspects() {
            signalGreenLookup.Clear();
            var scope = StationStreetModuleRenderer.Active?.Current?.RailSignals;
            if (scope == null || scope.Entries == null || scope.Entries.Count == 0) return 0;
            int hash = 17;
            var entries = scope.Entries;
            for (int i = 0; i < entries.Count; i++) {
                var e = entries[i];
                if (e == null || string.IsNullOrEmpty(e.ModuleId)) continue;
                signalGreenLookup[e.ModuleId] = e.IsGreen;
                unchecked { hash = hash * 31 + (e.IsGreen ? 2 : 1); }
            }
            return hash;
        }

        public void Hide() {
            visible = false;
            DisablePoolLights();
        }

        void DisablePoolLights() {
            activeCount = 0;
            for (int i = 0; i < pool.Count; i++) {
                var light = pool[i];
                if (light != null && light.enabled) light.enabled = false;
            }
        }

        void EnsurePool(int count) {
            if (poolRoot == null) {
                poolRoot = new GameObject("StationBulbLightPool") {
                    hideFlags = HideFlags.HideAndDontSave,
                };
            }
            while (pool.Count < count) {
                var go = new GameObject("BulbLight " + pool.Count) {
                    hideFlags = HideFlags.HideAndDontSave,
                };
                go.transform.SetParent(poolRoot.transform, false);
                var light = go.AddComponent<Light>();
                light.type = LightType.Point;
                light.shadows = LightShadows.None;
                light.renderMode = LightRenderMode.ForcePixel;
                light.enabled = false;
                pool.Add(light);
            }
        }

        void UpdatePool(Vector3 camPos, Vector3 camFwd, float nightFactor) {
            ranked.Clear();
            for (int i = 0; i < emitters.Count; i++) {
                var e = emitters[i];
                var delta = e.Position - camPos;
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
                DisablePoolLights();
                return;
            }

            int cap = PoolCapacity;
            if (ranked.Count > cap) {
                ranked.Sort((a, b) => a.Score.CompareTo(b.Score));
            }
            int count = Mathf.Min(cap, ranked.Count);
            EnsurePool(count);

            int used = 0;
            for (int i = 0; i < count; i++) {
                var entry = ranked[i];
                var e = emitters[entry.Index];
                float distFade = entry.Distance <= FadeStartDistance
                    ? 1f
                    : Mathf.Clamp01((FadeEndDistance - entry.Distance) / (FadeEndDistance - FadeStartDistance));
                distFade *= distFade;
                float dayScale = e.DaylightScaled ? Mathf.Lerp(0.32f, 1f, nightFactor) : 1f;
                float intensity = e.Intensity * distFade * dayScale;
                if (intensity <= 0.01f) continue;

                var light = pool[used++];
                bool useAlt = e.IsRailSignal && !string.IsNullOrEmpty(e.ModuleId) &&
                    signalGreenLookup.TryGetValue(e.ModuleId, out bool isGreen) && isGreen;
                light.transform.position = useAlt ? e.AltPosition : e.Position;
                if (e.SpotAngle > 0f && e.Forward.sqrMagnitude > 0.001f) {
                    light.type = LightType.Spot;
                    light.transform.rotation = Quaternion.LookRotation(e.Forward, Vector3.up);
                    light.spotAngle = e.SpotAngle;
                    light.innerSpotAngle = e.SpotAngle * 0.35f;
                } else {
                    light.type = LightType.Point;
                }
                light.color = useAlt ? e.AltColor : e.Color;
                light.range = e.Range;
                light.intensity = intensity;
                if (!light.enabled) light.enabled = true;
            }

            activeCount = used;
            for (int i = used; i < pool.Count; i++) {
                var light = pool[i];
                if (light != null && light.enabled) light.enabled = false;
            }
        }

        void RebuildEmitters(StationIndex index, int level, int upper, int storeyHeight, StationCeilingMounts mounts) {
            emitters.Clear();
            var surfaceLift = StationOutdoorSurfaceLift.ForIndex(index);

            bool InBand(double exactZ) => exactZ >= level && exactZ < upper;
            bool CeilingCandidate(double exactZ) => exactZ < upper && exactZ >= level - storeyHeight;

            StationCeilingMounts EnsureMounts() => mounts ??= StationCeilingMounts.ForIndex(index);

            Vector3 FloorPivot(StationModuleRecord mod) =>
                new Vector3(mod.X + 0.5f, (float)mod.ExactZ + 1f + surfaceLift.LiftOf(mod), mod.Y + 0.5f);

            void AddTunnelLamp(Vector3 position) => emitters.Add(new Emitter(position,
                new Color(1f, .91f, .76f), range: 3.8f, intensity: 3.2f, priorityBias: .60f));

            // Use each tunnel view's anchor band and local fixture mounts for the light pool.
            var tracks = index.ModulesOfType("track");
            var roundTracks = new List<ModuleFacts>();
            foreach (var track in tracks) {
                if (InBand(track.Z) && StationTunnelRules.IsRound(track.Config)) roundTracks.Add(track.Facts);
            }
            if (roundTracks.Count > 0) {
                var neighbors = new List<ModuleFacts>(tracks.Count);
                foreach (var track in tracks) neighbors.Add(track.Facts);
                foreach (var track in roundTracks) {
                    var casing = StationTunnelRules.Casing(track, neighbors);
                    var pivot = new Vector3(track.X + .5f, track.Z, track.Y + .5f);
                    var rot = ModulePlacement.Rotation(track.Rotation);
                    foreach (var (origin, inward, _) in StationTunnelMeshes.LiningLampMounts(Math.Max(1, track.Width), Math.Max(1, track.Depth), casing))
                        AddTunnelLamp(pivot + rot * (origin + inward * StationTunnelMeshes.LampSpillOffset));
                }
            }
            foreach (var fixture in index.ModulesOfType("tunnel-fixture")) {
                if (!InBand(fixture.Z) || fixture.Config.Text("variant") != "wall-light") continue;
                var pivot = StationCoordinates.FloorTop(fixture.X, fixture.Y, fixture.ExactZ);
                AddTunnelLamp(pivot + ModulePlacement.Rotation(fixture.Rotation) * StationTunnelMeshes.WallLampSpill);
            }

            // 1. Trackside rail signals (live red/green aspect lamp right in front of the hood).
            var railSignals = index.ModulesOfType("rail-signal");
            for (int i = 0; i < railSignals.Count; i++) {
                var mod = railSignals[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Rotation);
                var pivot = FloorPivot(mod);
                var redPos = pivot + rot * new Vector3(0f, 1.20f * RailSignalScale, -0.22f);
                var greenPos = pivot + rot * new Vector3(0f, 1.75f * RailSignalScale, -0.22f);
                emitters.Add(new Emitter(redPos, new Color(1.0f, 0.16f, 0.10f), range: 3.6f, intensity: 1.55f,
                    priorityBias: 0.20f, moduleId: mod.Id, isRailSignal: true,
                    altPosition: greenPos, altColor: new Color(0.22f, 0.98f, 0.50f)));
            }

            // 2. Switchgear pilot lamps. Other cabinet styles have passive controls.
            var cabinets = index.ModulesOfType("electrical-cabinet");
            for (int i = 0; i < cabinets.Count; i++) {
                var mod = cabinets[i];
                if (mod == null || !InBand(mod.ExactZ) ||
                    StationFootprints.ElectricalCabinetPaletteId(mod.Config.Text("variant")) != "electrical-cabinet") continue;
                var rot = ModulePlacement.Rotation(mod.Rotation);
                var pivot = FloorPivot(mod);
                for (int bay = 0; bay < 3; bay++) {
                    float x = bay == 0 ? .334f : bay == 1 ? 1f : 2.286f;
                    var pos = pivot + rot * new Vector3(x, 1.915f, -0.60f);
                    emitters.Add(new Emitter(pos, new Color(1.0f, 0.78f, 0.45f), range: 1.25f, intensity: 0.042f, priorityBias: 0.36f));
                }
            }

            // 3. Ceiling & wall platform/operations monitors (backlit cyan-white LCD screens).
            var monitors = index.ModulesOfType("monitor");
            for (int i = 0; i < monitors.Count; i++) {
                var mod = monitors[i];
                var facts = mod?.Facts;
                if (facts == null) continue;
                bool wall = string.Equals(mod.Config.Text("mount"), "wall", StringComparison.Ordinal);
                var rot = ModulePlacement.Rotation(facts.Rotation);
                if (wall) {
                    if (!InBand(facts.ExactZ)) continue;
                    var pivot = FloorPivot(mod) + StationCoordinates.Point(ModulePlacement.RunCentre(facts));
                    var pos = pivot + rot * new Vector3(0f, 1.50f, -0.02f);
                    emitters.Add(new Emitter(pos, new Color(0.68f, 0.90f, 0.98f), range: 4.8f, intensity: 1.05f, priorityBias: 0.30f));
                } else {
                    if (!CeilingCandidate(facts.ExactZ)) continue;
                    float underside = (float)EnsureMounts().Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                    float centreY = underside - 0.90f;
                    if (centreY < level || centreY >= upper) continue;
                    var pos = new Vector3(facts.X + 0.5f, centreY, facts.Y + 0.5f) + rot * new Vector3(0f, 0f, -0.38f);
                    emitters.Add(new Emitter(pos, new Color(0.74f, 0.94f, 0.96f), range: 3.6f, intensity: 0.82f, priorityBias: 0.28f));
                }
            }

            // 4. Street traffic lights (active signal head lens, scaling brighter at dusk/night).
            var trafficLights = index.ModulesOfType("traffic-light");
            for (int i = 0; i < trafficLights.Count; i++) {
                var mod = trafficLights[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Rotation);
                var variant = StationFootprints.TrafficLightVariant(mod.Config.Text("variant"));
                float arm = (float)StationFootprints.TrafficLightArmLength(variant);
                float yOffset = variant == "pedestrian" ? 2.12f : arm > 0f ? (float)StationFootprints.TrafficLightHeight(variant) - 0.55f : 2.15f;
                float xOffset = arm > 0f ? -arm * 0.5f : 0f;
                var pos = FloorPivot(mod) + rot * new Vector3(xOffset, yOffset, -0.35f);
                emitters.Add(new Emitter(pos, new Color(0.24f, 0.98f, 0.52f), range: arm > 0f ? 6.2f : 4.6f, intensity: 1.45f,
                    priorityBias: 0.35f, daylightScaled: true));
            }

            // 5. Hanging PIDS arrival televisions (backlit screen + green power LED).
            var tvs = index.ModulesOfType("tv");
            for (int i = 0; i < tvs.Count; i++) {
                var mod = tvs[i];
                var facts = mod?.Facts;
                if (facts == null || !CeilingCandidate(facts.ExactZ)) continue;
                float underside = (float)EnsureMounts().Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                float centreY = underside - 0.85f;
                if (centreY < level || centreY >= upper) continue;
                var rot = ModulePlacement.Rotation(facts.Rotation);
                var pos = new Vector3(facts.X + 0.5f, centreY - 0.04f, facts.Y + 0.5f) + rot * new Vector3(0f, 0f, -0.34f);
                emitters.Add(new Emitter(pos, new Color(0.84f, 0.92f, 1.0f), range: 3.2f, intensity: 0.52f, priorityBias: 0.65f));
            }

            // 6. Digital red LED hanging station clocks.
            var clocks = index.ModulesOfType("clock");
            for (int i = 0; i < clocks.Count; i++) {
                var mod = clocks[i];
                var facts = mod?.Facts;
                if (facts == null || !CeilingCandidate(facts.ExactZ)) continue;
                if (StationFootprints.ClockPaletteId(mod.Config) == "clock") continue;
                float underside = (float)EnsureMounts().Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                float centreY = underside - 0.53f;
                if (centreY < level || centreY >= upper) continue;
                var pos = new Vector3(facts.X + 0.5f, centreY - 0.08f, facts.Y + 0.5f);
                emitters.Add(new Emitter(pos, new Color(1.0f, 0.24f, 0.16f), range: 2.5f, intensity: 0.45f, priorityBias: 0.55f));
            }

            // 7. Ticket vending machines (illuminated touchscreen + backlit marquee).
            var tvms = index.ModulesOfType("tvm");
            for (int i = 0; i < tvms.Count; i++) {
                var mod = tvms[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Rotation);
                var screen = mod.Config.Text("variant") switch {
                    "recharge" => new Vector3(0f, 1.53f, 0.09f),
                    "recharge-wall" => new Vector3(0f, 1.45f, -0.2f),
                    _ => new Vector3(0f, 1.24f, -0.28f),
                };
                var pos = FloorPivot(mod) + rot * screen;
                emitters.Add(new Emitter(pos, new Color(0.78f, 0.90f, 1.0f), range: 2.4f, intensity: 0.36f, priorityBias: 0.72f));
            }

            // 8. X-ray baggage scanners (ready green & warning amber portal indicators).
            var scanners = index.ModulesOfType("xray-scanner");
            for (int i = 0; i < scanners.Count; i++) {
                var mod = scanners[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Rotation);
                var pivot = FloorPivot(mod);
                for (int side = -1; side <= 1; side += 2) {
                    var pos = pivot + rot * new Vector3(1f + side * 0.74f, 1.48f, -0.28f);
                    emitters.Add(new Emitter(pos, new Color(0.55f, 0.96f, 0.55f), range: 1.35f, intensity: 0.14f, priorityBias: 0.68f));
                }
            }

            // 9. Security walk-through metal detectors (header ready/warning LEDs).
            var detectors = index.ModulesOfType("metal-detector");
            for (int i = 0; i < detectors.Count; i++) {
                var mod = detectors[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Rotation);
                var pos = FloorPivot(mod) + rot * new Vector3(0f, 2.24f, -0.36f);
                emitters.Add(new Emitter(pos, new Color(0.52f, 0.95f, 0.62f), range: 1.40f, intensity: 0.14f, priorityBias: 0.75f));
            }

            // 10. Escalator newel entry (green) and exit (red) indicator lamps.
            var escalators = index.ModulesOfType("escalator");
            for (int i = 0; i < escalators.Count; i++) {
                var mod = escalators[i];
                if (mod == null || !mod.HasFrom || !mod.HasTo) continue;
                var from = mod.From.Value;
                var to = mod.To.Value;
                bool down = string.Equals(mod.Config.Text("dir"), "down", StringComparison.Ordinal);
                var entryPt = down ? to : from;
                var exitPt = down ? from : to;
                if (InBand(entryPt.Z)) {
                    var pos = new Vector3((float)entryPt.X + 0.5f, (float)entryPt.Z + 1.55f, (float)entryPt.Y + 0.5f);
                    emitters.Add(new Emitter(pos, new Color(0.26f, 0.96f, 0.54f), range: 1.45f, intensity: 0.18f, priorityBias: 0.80f));
                }
                if (InBand(exitPt.Z)) {
                    var pos = new Vector3((float)exitPt.X + 0.5f, (float)exitPt.Z + 1.55f, (float)exitPt.Y + 0.5f);
                    emitters.Add(new Emitter(pos, new Color(1.0f, 0.24f, 0.16f), range: 1.45f, intensity: 0.16f, priorityBias: 0.80f));
                }
            }

            // 11. Elevator cabins (warm overhead light).
            var lifts = index.ModulesOfType("lift");
            for (int i = 0; i < lifts.Count; i++) {
                var mod = lifts[i];
                if (mod == null || !mod.HasFrom || !mod.HasTo) continue;
                double loZ = Math.Min(mod.From.Value.Z, mod.To.Value.Z);
                double hiZ = Math.Max(mod.From.Value.Z, mod.To.Value.Z);
                if (hiZ < level || loZ >= upper) continue;
                float size = string.Equals(mod.Config.Text("size"), "large", StringComparison.Ordinal) ? 3f : 2f;
                float k = size * 0.5f;
                var centre = new Vector3(mod.X + k, level + 1f, mod.Y + k);
                emitters.Add(new Emitter(centre + new Vector3(0f, 2.15f, 0f), new Color(1.0f, 0.95f, 0.84f),
                    range: 2.5f, intensity: 0.42f, priorityBias: 0.75f));
            }

            // 12. Fare gate lane indicator LEDs (recessed forward-facing LED matrix: gentle directional spot
            //     pointing strictly outward so it never blasts a hotspot onto the cabinet face or surrounding floor).
            var gates = index.ModulesOfType("gate");
            for (int i = 0; i < gates.Count; i++) {
                var mod = gates[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                if (!OpeningModuleViews.GateHasLane(mod.Config.Text("door"))) continue;
                var rot = ModulePlacement.Rotation(mod.Rotation);
                string dir = mod.Config.Text("dir");
                bool entryAllowed = string.IsNullOrEmpty(dir) ||
                    string.Equals(dir, "both", StringComparison.Ordinal) ||
                    string.Equals(dir, "in", StringComparison.Ordinal);
                var color = entryAllowed ? new Color(0.28f, 0.96f, 0.56f) : new Color(1.0f, 0.28f, 0.24f);
                var pos = FloorPivot(mod) + rot * new Vector3(-0.35f, 0.34f, -0.76f);
                var forward = rot * Vector3.back;
                emitters.Add(new Emitter(pos, color, range: 0.65f, intensity: 0.024f, priorityBias: 0.95f,
                    forward: forward, spotAngle: 64f));
            }

            // 13. Ticket & customer service booths (under-header fluorescent light strips).
            var booths = index.ModulesOfType("booth");
            for (int i = 0; i < booths.Count; i++) {
                var mod = booths[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                float w = Mathf.Max(1, mod.Width);
                float h = Mathf.Max(1, mod.Depth);
                var pos = new Vector3(mod.X + w * 0.5f, (float)mod.ExactZ + 3.18f, mod.Y + h * 0.5f);
                emitters.Add(new Emitter(pos, new Color(1.0f, 0.95f, 0.84f), range: 3.2f, intensity: 0.48f, priorityBias: 0.60f));
            }
            // Vending machines & ATMs use analytical rectangular surface lights (`StationSurfaceLights`)
            // + full-window showcase backlighting rather than close-range point lights.
        }

        public void Dispose() {
            Hide();
            emitters.Clear();
            ranked.Clear();
            signalGreenLookup.Clear();
            pool.Clear();
            source = null;
            if (poolRoot != null) {
                OpeningModuleViews.SafeDestroy(poolRoot);
                poolRoot = null;
            }
        }
    }
}
