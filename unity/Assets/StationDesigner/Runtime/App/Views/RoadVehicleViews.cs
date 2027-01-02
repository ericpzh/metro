using System;
using System.Collections.Generic;
using Metro.App;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App.Views {
    /// <summary>Stable identity of one ambient vehicle instance (simulation serial, not a module).</summary>
    public sealed class RoadVehicleKey : MonoBehaviour {
        public int vehicleId;
        public string kind = "";
        public string variant = "";
    }

    /// <summary>
    /// Renders <see cref="StationRoadTraffic"/> poses from the six promoted vehicle
    /// prefabs (<see cref="RoadVehicleViewKeys"/>: SUV, sedan, both bus liveries,
    /// moped and bicycle). The simulation still owns every pose, variant choice and
    /// signal decision; this view only pools one instance per visible pose.
    ///
    /// The prefabs are authored in the vehicle-local convention of the source kit:
    /// +Z forward, +Y up, origin on the tyre contact plane (measured bounds have
    /// min y = 0). The camera-facing pose math is therefore a yaw only; a prefab
    /// whose own basis differs is corrected once per prefab through
    /// <see cref="PoseCorrection"/>, never per vehicle type.
    ///
    /// The pre-promotion generated box bodies survive only as an explicit,
    /// reported fallback for a missing catalogue entry. <see cref="FallbackVehicleViews"/>
    /// counts the vehicles drawn that way in the last frame, and
    /// <see cref="MissingPrefabs"/> names every unresolved key so a test and the
    /// host diagnostics can see them; the normal path never builds a box.
    /// </summary>
    public sealed class RoadVehicleViews : MonoBehaviour {
        enum Ink { Paint, Pale, Accent, Glass, Rubber, Metal, Lamp, Tail }

        const int PoolSize = 12;

        /// <summary>Generated fallback body bins (only used when a prefab is absent).</summary>
        sealed class VehicleMesh {
            readonly Dictionary<Ink, (List<Vector3> vertices, List<int> triangles)> bins =
                new Dictionary<Ink, (List<Vector3>, List<int>)>();
            public bool Low;

            public void Box(Ink ink, Vector3 centre, Vector3 size) {
                if (!bins.TryGetValue(ink, out var bin)) bins.Add(ink, bin = (new List<Vector3>(), new List<int>()));
                float hx = size.x / 2, hy = size.y / 2, hz = size.z / 2;
                var p = new Vector3[8];
                for (int i = 0; i < 8; i++)
                    p[i] = centre + new Vector3((i & 1) == 0 ? -hx : hx, (i & 2) == 0 ? -hy : hy, (i & 4) == 0 ? -hz : hz);
                void Face(int a, int b, int c, int d) {
                    int start = bin.vertices.Count;
                    bin.vertices.Add(p[a]); bin.vertices.Add(p[b]); bin.vertices.Add(p[c]); bin.vertices.Add(p[d]);
                    bin.triangles.Add(start); bin.triangles.Add(start + 1); bin.triangles.Add(start + 2);
                    bin.triangles.Add(start); bin.triangles.Add(start + 2); bin.triangles.Add(start + 3);
                }
                Face(0, 1, 3, 2); Face(4, 6, 7, 5); Face(0, 4, 5, 1);
                Face(2, 3, 7, 6); Face(0, 2, 6, 4); Face(1, 5, 7, 3);
            }

            public Dictionary<Ink, Mesh> Build(string name) {
                var result = new Dictionary<Ink, Mesh>();
                foreach (var pair in bins) {
                    var mesh = new Mesh { name = name + " " + pair.Key, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                    mesh.SetVertices(pair.Value.vertices);
                    mesh.SetTriangles(pair.Value.triangles, 0);
                    mesh.RecalculateNormals();
                    mesh.RecalculateBounds();
                    result[pair.Key] = mesh;
                }
                return result;
            }
        }

        sealed class Slot {
            public Transform[] Wheels;
            public void Roll(double metres) {
                foreach (var wheel in Wheels)
                    wheel.localRotation = Quaternion.Euler((float)(metres / wheel.localPosition.y * Mathf.Rad2Deg), 0, 0);
            }
            public Transform Instance;
            public StationVisibilityTarget Target;
            public readonly int[] BandSlot = new int[1];
            public int LastBand = int.MinValue;
            public bool Bound;
            public bool ActiveThisSample;
            public bool IsPrefab;
            public string Variant = "";
            public int SlotOrdinal;
            public RoadVehiclePose Pose;
        }

        sealed class Pool {
            public readonly List<Slot> Slots = new List<Slot>();
            public Transform Root;
            public GameObject Prefab;
            public Quaternion PoseCorrection = Quaternion.identity;
        }

        sealed class ComponentPool {
            public int Serial;
            public Transform Root;
            public readonly Dictionary<string, Pool> Pools = new Dictionary<string, Pool>(StringComparer.Ordinal);
            public int SampledCount;
        }

        readonly List<Material> ownedMaterials = new List<Material>();
        readonly List<Mesh> ownedMeshes = new List<Mesh>();
        readonly Dictionary<Material, Material> vehiclePaints = new Dictionary<Material, Material>();
        readonly Dictionary<string, Pool> pools = new Dictionary<string, Pool>(StringComparer.Ordinal);
        readonly Dictionary<int, ComponentPool> componentPools = new Dictionary<int, ComponentPool>();
        readonly Dictionary<string, int> countScratch = new Dictionary<string, int>(StringComparer.Ordinal);
        readonly List<RoadVehiclePose> poses = new List<RoadVehiclePose>();
        readonly List<RoadVehiclePose> sampled = new List<RoadVehiclePose>();
        readonly List<string> missingPrefabs = new List<string>();
        Material[] paints;
        Material vehicleDepth;
        Shader vehicleColourShader;
        Shader shader;
        StationWorldView world;
        bool low;
        bool multiComponent;
        string cityStyle = "guangzhou";
        StreetVehicleStyling.Scope stylingScope;
        int nextSlotOrdinal;

        public string CityStyle => cityStyle;

        public StationRoadTraffic Traffic { get; private set; }
        /// <summary>The catalogue the prefabs were resolved from; null means explicit fallback.</summary>
        public RuntimeCatalogue Catalogue { get; private set; }
        public int VisibleVehicles { get; private set; }
        /// <summary>Sampled this frame before the view predicate (the simulation's own count).</summary>
        public int SampledVehicles { get; private set; }
        /// <summary>Sampled poses the live view refused (a hidden storey or 隐藏地面).</summary>
        public int FilteredVehicles { get; private set; }
        /// <summary>
        /// Visible **road riders** — the people aboard a promoted moped or bicycle. They
        /// are ambient road traffic, not station crowd actors; a report must count them
        /// separately from <c>PassengerCrowdView</c>'s bodies.
        /// </summary>
        public int Riders { get; private set; }
        public int Cars { get; private set; }
        public int Buses { get; private set; }
        /// <summary>Every two-wheeled vehicle (mopeds and bicycles).</summary>
        public int Scooters { get; private set; }
        public int Bicycles { get; private set; }
        public int Mopeds { get; private set; }
        /// <summary>Visible vehicles drawn from a promoted prefab in the last render.</summary>
        public int PrefabVehicleViews { get; private set; }
        /// <summary>Visible vehicles drawn by the generated fallback body in the last render.</summary>
        public int FallbackVehicleViews { get; private set; }
        public int MissingPrefabCount => missingPrefabs.Count;
        public IReadOnlyList<string> MissingPrefabs => missingPrefabs;
        /// <summary>Sim time the current poses were sampled at; NaN before the first render.</summary>
        public double SampledTime { get; private set; } = double.NaN;
        public IReadOnlyList<RoadVehiclePose> Poses => poses;
        public bool LowDetail => low;

        public static RoadVehicleViews Build(Transform parent, StationRoadTraffic traffic, Shader shader, bool lowDetail = false) =>
            Build(parent, traffic, shader, lowDetail, null, null);

        /// <summary>
        /// Build the view and resolve the six vehicle keys up front. A catalogue row
        /// that is absent or has no prefab is reported once by key (and through
        /// <paramref name="reportMissing"/> when the host supplies one); the matching
        /// variant then uses the generated fallback body explicitly.
        /// </summary>
        /// <summary>
        /// Build a persistent multi-component vehicle host whose pools are partitioned per
        /// connected road component so editing one road network retains disconnected vehicle
        /// pools and transforms intact (plan 39 §9).
        /// </summary>
        public static RoadVehicleViews BuildMultiComponent(Transform parent, Shader shader,
            bool lowDetail, RuntimeCatalogue catalogue, Action<string, string> reportMissing) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            var view = parent.gameObject.AddComponent<RoadVehicleViews>();
            view.multiComponent = true;
            view.shader = shader;
            view.low = lowDetail;
            view.Catalogue = catalogue;
            view.ResolveAllPrefabs(catalogue, reportMissing);
            return view;
        }

        public static RoadVehicleViews Build(Transform parent, StationRoadTraffic traffic, Shader shader,
            bool lowDetail, RuntimeCatalogue catalogue, Action<string, string> reportMissing) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            var view = parent.gameObject.AddComponent<RoadVehicleViews>();
            view.Traffic = traffic ?? throw new ArgumentNullException(nameof(traffic));
            view.shader = shader;
            view.low = lowDetail;
            view.Catalogue = catalogue;
            view.ResolveAllPrefabs(catalogue, reportMissing);
            return view;
        }

        void ResolveAllPrefabs(RuntimeCatalogue catalogue, Action<string, string> reportMissing) {
            for (int i = 0; i < RoadVehicleViewKeys.MovingVariants.Length; i++) {
                var variant = RoadVehicleViewKeys.MovingVariants[i];
                var key = RoadVehicleViewKeys.ForVariant(variant);
                if (ResolvePrefab(variant) != null) continue;
                var detail = catalogue == null
                    ? $"{key} ({variant}): no runtime catalogue was supplied"
                    : $"{key} ({variant}): StreetFleet resource missing for {key}";
                missingPrefabs.Add($"{key} ({variant})");
                Debug.LogWarning("RoadVehicleViews: " + detail + "; using the generated fallback body.");
                reportMissing?.Invoke("missing-vehicle-prefab", detail);
            }
        }

        public void SetPrimaryTraffic(StationRoadTraffic traffic) {
            Traffic = traffic;
        }

        public bool TryGetComponentPoolRoot(int componentSerial, out Transform root) {
            if (componentPools.TryGetValue(componentSerial, out var pool) && pool.Root != null) {
                root = pool.Root;
                return true;
            }
            root = null;
            return false;
        }

        ComponentPool EnsureComponentPool(int componentSerial) {
            if (componentPools.TryGetValue(componentSerial, out var existing)) return existing;
            var root = new GameObject("vehicles-net " + componentSerial).transform;
            root.SetParent(transform, false);
            var created = new ComponentPool { Serial = componentSerial, Root = root };
            componentPools.Add(componentSerial, created);
            return created;
        }

        Pool PoolForComponent(ComponentPool comp, string variant) {
            if (comp.Pools.TryGetValue(variant, out var pool)) return pool;
            var root = new GameObject("vehicles " + variant).transform;
            root.SetParent(comp.Root, false);
            var prefab = ResolvePrefab(variant);
            pool = new Pool {
                Root = root,
                Prefab = prefab,
                PoseCorrection = prefab != null ? PoseCorrection(prefab) : Quaternion.identity,
            };
            comp.Pools.Add(variant, pool);
            return pool;
        }

        /// <summary>
        /// Sample and pose a single road component into its isolated <see cref="ComponentPool"/>
        /// without touching any other component's transforms, visibility targets, or pools.
        /// Call <see cref="RefreshWorldCounts"/> once after updating one or more components.
        /// </summary>
        public void RenderComponentForWorld(int componentSerial, StationRoadTraffic traffic, int idOffset,
            double simTimeSeconds, StationWorldView stationWorld) {
            if (traffic == null) return;
            BindWorld(stationWorld);
            var comp = EnsureComponentPool(componentSerial);
            traffic.Sample(simTimeSeconds, sampled);
            SampledTime = simTimeSeconds;
            comp.SampledCount = sampled.Count;
            countScratch.Clear();

            var grid = stationWorld?.Visibility != null
                ? stationWorld.Visibility.State.Grid
                : StationLevelGrid.FromDocument(stationWorld?.Document);

            for (int i = 0; i < sampled.Count; i++) {
                var pose = sampled[i];
                pose.Id += idOffset;
                var variant = string.IsNullOrEmpty(pose.Variant) ? "sedan" : pose.Variant;
                var pool = PoolForComponent(comp, variant);
                int index = countScratch.TryGetValue(variant, out var held) ? held : 0;
                while (pool.Slots.Count <= index) {
                    pool.Slots.Add(CreateSlot(variant, pool.Root, pool.Prefab, pool.PoseCorrection));
                }
                var slot = pool.Slots[index];
                countScratch[variant] = index + 1;

                slot.Pose = pose;
                slot.Variant = variant;
                slot.ActiveThisSample = true;
                slot.Instance.localPosition = new Vector3((float)pose.X, (float)pose.Z, (float)pose.Y);
                slot.Instance.localRotation = Quaternion.Euler(0, (float)(-pose.Heading * 180.0 / Math.PI), 0) * pool.PoseCorrection;
                slot.Roll(pose.Odometer);
                if (!slot.Instance.gameObject.activeSelf) slot.Instance.gameObject.SetActive(true);
                var key = slot.Instance.GetComponent<RoadVehicleKey>();
                if (key) { key.vehicleId = pose.Id; key.variant = variant; }

                int band = StationModuleLevels.Band(grid, pose.RoadZ);
                bool gradeOwned = (int)Math.Round(pose.RoadZ) == StationFootprints.GroundZ;
                bool dirty = !slot.Bound || slot.Target.Parked || slot.LastBand != band || slot.Target.gradeOwned != gradeOwned ||
                    (stationWorld?.Visibility != null && stationWorld.Visibility.SectionClipping);
                slot.BandSlot[0] = band;
                slot.Target.levels = slot.BandSlot;
                slot.Target.gradeOwned = gradeOwned;
                slot.Target.parked = false;
                slot.LastBand = band;

                if (stationWorld != null) {
                    if (!slot.Bound) {
                        slot.Bound = true;
                        stationWorld.BindRuntimeTarget(slot.Target);
                    } else if (dirty) {
                        stationWorld.ApplyRuntimeTarget(slot.Target);
                    }
                } else {
                    slot.Target.Apply(StationDrawMode.Base, null);
                }
            }

            foreach (var pair in comp.Pools) {
                int used = countScratch.TryGetValue(pair.Key, out var u) ? u : 0;
                var slots = pair.Value.Slots;
                for (int i = used; i < slots.Count; i++) {
                    var slot = slots[i];
                    slot.ActiveThisSample = false;
                    slot.LastBand = int.MinValue;
                    if (slot.Bound) {
                        slot.Bound = false;
                        stationWorld?.UnbindRuntimeTarget(slot.Target);
                    } else if (slot.Target != null) {
                        slot.Target.parked = true;
                    }
                    if (slot.Instance != null && slot.Instance.gameObject.activeSelf) {
                        slot.Instance.gameObject.SetActive(false);
                    }
                }
            }
        }

        /// <summary>
        /// Retire one component's vehicle pool cleanly during an affected-component swap.
        /// Disconnected component pools remain live and untouched.
        /// </summary>
        public void RemoveComponentPool(int componentSerial, StationWorldView stationWorld, StationLocalViewCommit commit) {
            if (!componentPools.TryGetValue(componentSerial, out var comp)) return;
            componentPools.Remove(componentSerial);
            foreach (var pool in comp.Pools.Values) {
                var slots = pool.Slots;
                for (int i = 0; i < slots.Count; i++) {
                    var slot = slots[i];
                    slot.ActiveThisSample = false;
                    if (slot.Bound) {
                        slot.Bound = false;
                        stationWorld?.UnbindRuntimeTarget(slot.Target);
                    }
                }
            }
            if (comp.Root != null) {
                if (commit != null) commit.RetiredViews.Add(comp.Root.gameObject);
                else DestroyNow(comp.Root.gameObject);
            }
        }

        public void BindWorld(StationWorldView stationWorld) {
            if (ReferenceEquals(world, stationWorld)) return;
            if (world != null) world.VisibilityApplied -= RefreshWorldCounts;
            world = stationWorld;
            if (world != null) world.VisibilityApplied += RefreshWorldCounts;
            if (world?.Document != null && !string.IsNullOrEmpty(world.Document.City)) {
                SetCityStyle(world.Document.City);
            }
        }

        StreetVehicleStyling.Scope EnsureStylingScope() {
            stylingScope ??= new StreetVehicleStyling.Scope();
            return stylingScope;
        }

        /// <summary>
        /// Switch the city style for all moving traffic vehicles in-place (updating city-researched
        /// transit bus liveries and city-prefixed Chinese license plates without resetting traffic).
        /// </summary>
        public void SetCityStyle(string city) {
            var normalized = StreetVehicleCitySpec.NormalizeCity(city);
            if (string.Equals(cityStyle, normalized, StringComparison.Ordinal)) return;
            cityStyle = normalized;
            var scope = EnsureStylingScope();
            void RestylePool(Pool pool) {
                for (int i = 0; i < pool.Slots.Count; i++) {
                    var slot = pool.Slots[i];
                    if (slot?.Instance == null || !slot.IsPrefab) continue;
                    string seed = "traffic-" + (Math.Abs(slot.SlotOrdinal) % StreetVehicleStyling.TrafficPlatePoolSize);
                    StreetVehicleStyling.Apply(slot.Instance.gameObject, slot.Variant, cityStyle, seed, scope, world);
                }
            }
            foreach (var pool in pools.Values) RestylePool(pool);
            foreach (var comp in componentPools.Values) {
                foreach (var pool in comp.Pools.Values) RestylePool(pool);
            }
        }

        Material[] EnsurePaints() {
            if (paints != null) return paints;
            Shader lit = shader != null ? shader : Shader.Find("Universal Render Pipeline/Lit");
            if (!lit) lit = Shader.Find("Unlit/Color");
            if (!lit) lit = Shader.Find("Sprites/Default");
            if (!lit) throw new InvalidOperationException("RoadVehicleViews needs a shader for the generated fallback bodies");
            var materials = new Material[Enum.GetValues(typeof(Ink)).Length];
            materials[(int)Ink.Paint] = Paint(lit, new Color(0xa5 / 255f, 0xa5 / 255f, 0xa5 / 255f));
            materials[(int)Ink.Pale] = Paint(lit, new Color(0xe2 / 255f, 0xe2 / 255f, 0xe2 / 255f));
            materials[(int)Ink.Accent] = Paint(lit, new Color(0x77 / 255f, 0x77 / 255f, 0x77 / 255f));
            materials[(int)Ink.Glass] = Paint(lit, new Color(0x30 / 255f, 0x30 / 255f, 0x30 / 255f));
            materials[(int)Ink.Rubber] = Paint(lit, new Color(0x20 / 255f, 0x20 / 255f, 0x20 / 255f));
            materials[(int)Ink.Metal] = Paint(lit, new Color(0xbc / 255f, 0xbc / 255f, 0xbc / 255f));
            materials[(int)Ink.Lamp] = Paint(lit, new Color(0xf4 / 255f, 0xf4 / 255f, 0xf4 / 255f));
            materials[(int)Ink.Tail] = Paint(lit, new Color(0x55 / 255f, 0x55 / 255f, 0x55 / 255f));
            paints = materials;
            return paints;
        }

        Material Paint(Shader target, Color color) {
            var material = new Material(target) { color = color };
            material.SetInt("_Cull", 0);
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", color);
            ownedMaterials.Add(material);
            return material;
        }

        GameObject ResolvePrefab(string variant) {
            if (Catalogue == null || !RoadVehicleViewKeys.TryForVariant(variant, out var key)) return null;
            return Catalogue.Prefab(key);
        }

        Pool PoolFor(string variant) {
            if (pools.TryGetValue(variant, out var pool)) return pool;
            var root = new GameObject("vehicles " + variant).transform;
            root.SetParent(transform, false);
            var prefab = ResolvePrefab(variant);
            pool = new Pool {
                Root = root, Prefab = prefab,
                PoseCorrection = prefab != null ? PoseCorrection(prefab) : Quaternion.identity,
            };
            pools.Add(variant, pool);
            for (int i = 0; i < PoolSize; i++) pool.Slots.Add(CreateSlot(variant, root, prefab, pool.PoseCorrection));
            return pool;
        }

        Slot CreateSlot(string variant, Transform parent, GameObject prefab, Quaternion correction) {
            int ordinal = nextSlotOrdinal++;
            var instance = InstantiateVehicle(variant, parent, prefab, correction, ordinal);
            var target = instance.GetComponent<StationVisibilityTarget>() ?? instance.gameObject.AddComponent<StationVisibilityTarget>();
            target.Configure(StationPartRole.Vehicle, Array.Empty<int>(), isParked: true, isGradeOwned: true);
            target.Refresh();
            target.Apply(StationDrawMode.Hidden, null);
            return new Slot {
                Wheels = Array.FindAll(instance.GetComponentsInChildren<Transform>(true),
                    t => t.name == "wheel" && t.localPosition.y > 0),
                Instance = instance,
                Target = target,
                IsPrefab = prefab != null,
                Variant = variant,
                SlotOrdinal = ordinal,
            };
        }

        /// <summary>
        /// Instantiate one vehicle view outside the traffic pools (test/preview seam).
        /// The promoted prefab is used when the catalogue resolves it; otherwise the
        /// explicit generated fallback body. No document state is touched.
        /// </summary>
        public Transform InstantiateVehicle(string variant, Transform parent) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            var prefab = ResolvePrefab(variant);
            var instance = InstantiateVehicle(variant, parent, prefab,
                prefab != null ? PoseCorrection(prefab) : Quaternion.identity, nextSlotOrdinal++);
            instance.gameObject.SetActive(true);
            return instance;
        }

        Transform InstantiateVehicle(string variant, Transform parent, GameObject prefab, Quaternion correction, int slotOrdinal = 0) {
            Transform instance;
            if (prefab != null) {
                var go = UnityEngine.Object.Instantiate(prefab, parent, false);
                StationCommonMaterials.UpgradePrefabHierarchy(go, prefab.name);
                ApplyVehicleMaterials(go);
                string seed = "traffic-" + (Math.Abs(slotOrdinal) % StreetVehicleStyling.TrafficPlatePoolSize);
                StreetVehicleStyling.Apply(go, variant, cityStyle, seed, EnsureStylingScope(), world, recapture: false);
                go.name = "vehicle " + variant;
                // The promoted family is authored in metres; never scale the whole prefab.
                go.transform.localScale = Vector3.one;
                instance = go.transform;
                if (low) DisableShadows(instance);
            } else {
                instance = BuildGeneratedBody(variant, parent);
            }
            var key = instance.GetComponent<RoadVehicleKey>() ?? instance.gameObject.AddComponent<RoadVehicleKey>();
            key.kind = KindOf(variant);
            key.variant = variant;
            AttachVehicleLampRig(instance, variant);
            instance.localRotation = correction;
            instance.gameObject.SetActive(false);
            return instance;
        }

        static readonly int VehicleBeamColorId = Shader.PropertyToID("_BeamColor");
        static readonly int VehicleBeamParamsId = Shader.PropertyToID("_BeamParams");
        static readonly int VehicleFlareColorId = Shader.PropertyToID("_FlareColor");
        static readonly int VehicleFlareParamsId = Shader.PropertyToID("_FlareParams");

        static Material vehicleHeadBeamMat;
        static Material vehicleTailBeamMat;
        static Material vehicleHeadFlareMat;
        static Material vehicleTailFlareMat;
        static Mesh carHeadConeMesh;
        static Mesh busHeadConeMesh;
        static Mesh mopedHeadConeMesh;
        static Mesh vehicleTailConeMesh;
        static float appliedVehicleNight = -1f;

        static bool EnsureVehicleLampMaterials() {
            if (vehicleHeadBeamMat != null && vehicleTailBeamMat != null &&
                vehicleHeadFlareMat != null && vehicleTailFlareMat != null) {
                return true;
            }
            var beamShader = TrainLampRig.FindBeamShader();
            var flareShader = TrainLampRig.FindFlareShader();
            if (beamShader == null || flareShader == null) return false;

            vehicleHeadBeamMat = new Material(beamShader) {
                name = "vehicle-head-beam",
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            vehicleHeadBeamMat.SetVector(VehicleBeamParamsId, new Vector4(3.6f, 2.3f, 0.35f, 0f));

            vehicleTailBeamMat = new Material(beamShader) {
                name = "vehicle-tail-beam",
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            vehicleTailBeamMat.SetVector(VehicleBeamParamsId, new Vector4(4.0f, 2.8f, 0.30f, 0f));

            vehicleHeadFlareMat = new Material(flareShader) {
                name = "vehicle-head-flare",
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            vehicleHeadFlareMat.SetVector(VehicleFlareParamsId, new Vector4(19.0f, 14.0f, 0.34f, 0.045f));

            vehicleTailFlareMat = new Material(flareShader) {
                name = "vehicle-tail-flare",
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            vehicleTailFlareMat.SetVector(VehicleFlareParamsId, new Vector4(23.0f, 15.0f, 0.24f, 0.040f));

            appliedVehicleNight = -1f;
            SyncNightFactor(Shader.GetGlobalFloat("_StationOutdoorNight"));
            return true;
        }

        /// <summary>
        /// Smoothly ramp road-vehicle headlights and taillights on at dusk/night (off in midday daylight).
        /// </summary>
        public static void SyncNightFactor(float outdoorNight) {
            float night = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.20f, 0.80f, Mathf.Clamp01(outdoorNight)));
            if (vehicleHeadBeamMat == null || Mathf.Abs(night - appliedVehicleNight) < 0.005f) return;
            appliedVehicleNight = night;
            vehicleHeadBeamMat.SetColor(VehicleBeamColorId, new Color(1.0f, 0.95f, 0.84f, 0.24f * night));
            vehicleTailBeamMat.SetColor(VehicleBeamColorId, new Color(1.0f, 0.10f, 0.05f, 0.14f * night));
            vehicleHeadFlareMat.SetColor(VehicleFlareColorId, new Color(1.0f, 0.96f, 0.86f, 1.05f * night));
            vehicleTailFlareMat.SetColor(VehicleFlareColorId, new Color(1.0f, 0.12f, 0.06f, 0.82f * night));
        }

        static void AttachVehicleLampRig(Transform vehicleRoot, string variant) {
            if (vehicleRoot == null || string.IsNullOrEmpty(variant) ||
                variant.StartsWith("bicycle", StringComparison.Ordinal)) return;
            if (!EnsureVehicleLampMaterials()) return;

            var rig = new GameObject("VehicleLampRig").transform;
            rig.SetParent(vehicleRoot, false);

            var flareQuad = TrainLampRig.FlareQuadMesh();
            void AddLampPart(string name, Mesh mesh, Material mat, Vector3 pos, Quaternion rot, Vector3 scale) {
                if (mesh == null || mat == null) return;
                var go = new GameObject(name);
                go.transform.SetParent(rig, false);
                go.transform.localPosition = pos;
                go.transform.localRotation = rot;
                go.transform.localScale = scale;
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = mat;
                mr.shadowCastingMode = ShadowCastingMode.Off;
                mr.receiveShadows = false;
                mr.lightProbeUsage = LightProbeUsage.Off;
                mr.reflectionProbeUsage = ReflectionProbeUsage.Off;
                mr.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            }

            var kind = KindOf(variant);
            if (kind == "bus") {
                busHeadConeMesh ??= TrainLampRig.BuildConeMesh("bus-head-beam", 0.10f, 0.76f, 7.0f, 18, 5);
                vehicleTailConeMesh ??= TrainLampRig.BuildConeMesh("vehicle-tail-beam", 0.06f, 0.34f, 1.45f, 14, 3);
                var headRot = Quaternion.LookRotation(new Vector3(0f, -0.08f, 1f).normalized, Vector3.up);
                var tailRot = Quaternion.LookRotation(new Vector3(0f, -0.04f, -1f).normalized, Vector3.up);
                var frontFace = Quaternion.LookRotation(Vector3.forward, Vector3.up);
                var rearFace = Quaternion.LookRotation(Vector3.back, Vector3.up);
                for (int s = -1; s <= 1; s += 2) {
                    string tag = s < 0 ? "L" : "R";
                    var hp = new Vector3(s * 0.88f, 0.65f, 5.02f);
                    var tp = new Vector3(s * 0.92f, 0.88f, -5.02f);
                    AddLampPart("HeadBeam " + tag, busHeadConeMesh, vehicleHeadBeamMat, hp, headRot, Vector3.one);
                    AddLampPart("HeadFlare " + tag, flareQuad, vehicleHeadFlareMat, hp, frontFace, new Vector3(0.72f, 0.50f, 1f));
                    AddLampPart("TailBeam " + tag, vehicleTailConeMesh, vehicleTailBeamMat, tp, tailRot, Vector3.one);
                    AddLampPart("TailFlare " + tag, flareQuad, vehicleTailFlareMat, tp, rearFace, new Vector3(0.54f, 0.34f, 1f));
                }
            } else if (kind == "car") {
                bool heavyTruck = variant == "mixer" || variant.StartsWith("box-truck", StringComparison.Ordinal) ||
                    variant.StartsWith("flatbed", StringComparison.Ordinal);
                var headCone = heavyTruck
                    ? (busHeadConeMesh ??= TrainLampRig.BuildConeMesh("bus-head-beam", 0.10f, 0.76f, 7.0f, 18, 5))
                    : (carHeadConeMesh ??= TrainLampRig.BuildConeMesh("car-head-beam", 0.08f, 0.62f, 5.6f, 18, 5));
                vehicleTailConeMesh ??= TrainLampRig.BuildConeMesh("vehicle-tail-beam", 0.06f, 0.34f, 1.45f, 14, 3);
                var headRot = Quaternion.LookRotation(new Vector3(0f, -0.07f, 1f).normalized, Vector3.up);
                var tailRot = Quaternion.LookRotation(new Vector3(0f, -0.04f, -1f).normalized, Vector3.up);
                var frontFace = Quaternion.LookRotation(Vector3.forward, Vector3.up);
                var rearFace = Quaternion.LookRotation(Vector3.back, Vector3.up);
                float hx = 0.72f, hy = 0.76f, hz = 2.42f, tx = 0.68f, ty = 0.82f, tz = -2.49f;
                if (variant == "mixer") { hx = 0.84f; hy = 0.96f; hz = 4.35f; tx = 0.82f; ty = 0.88f; tz = -3.96f; }
                else if (variant.StartsWith("box-truck", StringComparison.Ordinal)) { hx = 0.72f; hy = 0.72f; hz = 3.00f; tx = 0.84f; ty = 0.84f; tz = -2.88f; }
                else if (variant.StartsWith("flatbed", StringComparison.Ordinal)) { hx = 0.76f; hy = 0.66f; hz = 2.98f; tx = 0.78f; ty = 0.72f; tz = -2.92f; }
                else if (variant.StartsWith("mpv", StringComparison.Ordinal)) { hx = 0.76f; hy = 0.80f; hz = 2.41f; tx = 0.74f; ty = 0.95f; tz = -2.38f; }
                else if (variant.StartsWith("offroad", StringComparison.Ordinal)) { hx = 0.76f; hy = 1.04f; hz = 2.42f; tx = 0.78f; ty = 0.95f; tz = -2.32f; }
                else if (variant.StartsWith("minivan", StringComparison.Ordinal)) { hx = 0.64f; hy = 0.72f; hz = 2.40f; tx = 0.68f; ty = 0.82f; tz = -2.40f; }
                else if (variant.StartsWith("suv", StringComparison.Ordinal)) { hx = 0.72f; hy = 0.90f; hz = 2.42f; tx = 0.70f; ty = 0.95f; tz = -2.49f; }
                else if (variant.StartsWith("taxi", StringComparison.Ordinal)) { hx = 0.70f; hy = 0.74f; hz = 2.36f; tx = 0.68f; ty = 0.80f; tz = -2.40f; }
                for (int s = -1; s <= 1; s += 2) {
                    string tag = s < 0 ? "L" : "R";
                    var hp = new Vector3(s * hx, hy, hz);
                    var tp = new Vector3(s * tx, ty, tz);
                    AddLampPart("HeadBeam " + tag, headCone, vehicleHeadBeamMat, hp, headRot, Vector3.one);
                    AddLampPart("HeadFlare " + tag, flareQuad, vehicleHeadFlareMat, hp, frontFace, new Vector3(0.60f, 0.42f, 1f));
                    AddLampPart("TailBeam " + tag, vehicleTailConeMesh, vehicleTailBeamMat, tp, tailRot, Vector3.one);
                    AddLampPart("TailFlare " + tag, flareQuad, vehicleTailFlareMat, tp, rearFace, new Vector3(0.48f, 0.30f, 1f));
                }
            } else {
                // Moped / e-scooter: single front headlight beam & flare + single rear red taillight flare.
                mopedHeadConeMesh ??= TrainLampRig.BuildConeMesh("moped-head-beam", 0.05f, 0.38f, 3.4f, 14, 4);
                var headRot = Quaternion.LookRotation(new Vector3(0f, -0.09f, 1f).normalized, Vector3.up);
                var hp = new Vector3(0f, 0.82f, 0.62f);
                var tp = new Vector3(0f, 0.78f, -0.94f);
                AddLampPart("HeadBeam", mopedHeadConeMesh, vehicleHeadBeamMat, hp, headRot, Vector3.one);
                AddLampPart("HeadFlare", flareQuad, vehicleHeadFlareMat, hp, Quaternion.LookRotation(Vector3.forward, Vector3.up), new Vector3(0.38f, 0.30f, 1f));
                AddLampPart("TailFlare", flareQuad, vehicleTailFlareMat, tp, Quaternion.LookRotation(Vector3.back, Vector3.up), new Vector3(0.28f, 0.22f, 1f));
            }
        }

        void ApplyVehicleMaterials(GameObject instance) {
            if (vehicleDepth == null) {
                vehicleColourShader = Shader.Find("Metro/Station Section Lit");
                var depthShader = Shader.Find(StationVisibilityPalette.VehicleDepthShader);
                if (depthShader == null || vehicleColourShader == null) return;
                vehicleDepth = new Material(depthShader) { name = "Road vehicle depth", enableInstancing = true };
                ownedMaterials.Add(vehicleDepth);
            }
            foreach (var renderer in instance.GetComponentsInChildren<MeshRenderer>(true)) {
                var source = renderer.sharedMaterial;
                if (!source || !source.HasProperty("baseColorFactor")) continue;
                if (!vehiclePaints.TryGetValue(source, out var paint)) {
                    paint = new Material(vehicleColourShader) {
                        name = source.name,
                        renderQueue = (int)RenderQueue.Transparent,
                        enableInstancing = true
                    };
                    paint.SetColor("_BaseColor", source.GetColor("baseColorFactor"));
                    paint.SetFloat("_Smoothness", 1f - source.GetFloat("roughnessFactor"));
                    paint.SetFloat("_Metallic", source.GetFloat("metallicFactor"));
                    paint.SetFloat("_Surface", 1f);
                    paint.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
                    paint.SetFloat("_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
                    paint.SetFloat("_DstBlendAlpha", (float)BlendMode.OneMinusSrcAlpha);
                    paint.SetFloat("_ZWrite", 0f);
                    paint.SetOverrideTag("RenderType", "Transparent");
                    paint.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
                    vehiclePaints.Add(source, paint);
                    ownedMaterials.Add(paint);
                }
                // Each imported colour bin has one submesh. Its second material
                // writes the same LOD to depth before any vehicle colour blends.
                renderer.sharedMaterials = new[] { paint, vehicleDepth };
            }
        }

        /// <summary>
        /// One basis correction per prefab: map the prefab's own "Front" anchor onto the
        /// renderer's +Z-forward convention. All six promoted vehicles already carry
        /// Front = +Z and Up = +Y, so this is identity for them today; a differently
        /// based prefab is corrected here rather than with a per-type rotation.
        /// </summary>
        public static Quaternion PoseCorrection(GameObject prefab) {
            if (!prefab) return Quaternion.identity;
            Transform front = null;
            foreach (var candidate in prefab.GetComponentsInChildren<Transform>(true)) {
                if (candidate.name != "Front") continue;
                front = candidate;
                break;
            }
            if (front != null) {
                var local = front.position - prefab.transform.position;
                if (local.sqrMagnitude > 1e-6f)
                    return Quaternion.FromToRotation(local.normalized, Vector3.forward);
            }
            var renderers = prefab.GetComponentsInChildren<Renderer>(true);
            if (renderers.Length > 0) {
                var bounds = renderers[0].bounds;
                for (int i = 1; i < renderers.Length; i++) bounds.Encapsulate(renderers[i].bounds);
                if (bounds.size.x > bounds.size.z * 1.2f) return Quaternion.Euler(0, -90, 0);
            }
            return Quaternion.identity;
        }

        static void DisableShadows(Transform instance) {
            foreach (var renderer in instance.GetComponentsInChildren<Renderer>(true))
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }

        Transform BuildGeneratedBody(string variant, Transform parent) {
            var data = new VehicleMesh { Low = low };
            string v = variant ?? "";
            bool bus = v.StartsWith("bus-", StringComparison.Ordinal);
            bool bicycle = v.StartsWith("bicycle", StringComparison.Ordinal);
            bool moped = v.StartsWith("moped", StringComparison.Ordinal);
            bool suv = v.StartsWith("suv", StringComparison.Ordinal) || v.StartsWith("mpv", StringComparison.Ordinal) ||
                v.StartsWith("offroad", StringComparison.Ordinal) || v.StartsWith("minivan", StringComparison.Ordinal) ||
                v.StartsWith("box-truck", StringComparison.Ordinal) || v.StartsWith("flatbed", StringComparison.Ordinal) ||
                v == "mixer";
            if (!bus && !bicycle && !moped) {
                float roof = suv ? 1.64f : 1.43f, belt = suv ? 1.03f : .88f;
                data.Box(Ink.Paint, new Vector3(0, belt * .62f, 0), new Vector3(1.72f, belt * .62f, 4.2f));
                data.Box(Ink.Glass, new Vector3(0, (belt + roof) / 2, -.16f), new Vector3(1.5f, roof - belt, 2.3f));
                data.Box(Ink.Paint, new Vector3(0, roof + .03f, -.25f), new Vector3(1.52f, .08f, 1.9f));
                foreach (float side in new[] { -1f, 1f }) {
                    data.Box(Ink.Rubber, new Vector3(side * .84f, .35f, 1.3f), new Vector3(.2f, .7f, .7f));
                    data.Box(Ink.Rubber, new Vector3(side * .84f, .35f, -1.3f), new Vector3(.2f, .7f, .7f));
                    data.Box(Ink.Accent, new Vector3(side * .883f, .55f, 0), new Vector3(.03f, .1f, 3.6f));
                }
                data.Box(Ink.Lamp, new Vector3(-.55f, .72f, 2.1f), new Vector3(.42f, .12f, .03f));
                data.Box(Ink.Lamp, new Vector3(.55f, .72f, 2.1f), new Vector3(.42f, .12f, .03f));
                data.Box(Ink.Tail, new Vector3(0, .78f, -2.1f), new Vector3(1.1f, .08f, .03f));
                data.Box(Ink.Glass, new Vector3(0, .95f, 2.08f), new Vector3(1.2f, .32f, .04f));
            } else if (bus) {
                bool mosaic = variant == "bus-mosaic";
                var body = mosaic ? Ink.Accent : Ink.Pale;
                var band = mosaic ? Ink.Tail : Ink.Paint;
                data.Box(body, new Vector3(0, 1.6f, 0), new Vector3(2.4f, 2.5f, 10f));
                data.Box(Ink.Glass, new Vector3(0, 2.16f, 0), new Vector3(2.42f, .95f, 9.3f));
                data.Box(band, new Vector3(0, .62f, 0), new Vector3(2.42f, .5f, 9.7f));
                data.Box(Ink.Pale, new Vector3(0, 2.93f, 0), new Vector3(2.3f, .2f, 9.7f));
                data.Box(Ink.Glass, new Vector3(0, 1.9f, 5.01f), new Vector3(2.1f, 1.5f, .04f));
                data.Box(Ink.Glass, new Vector3(0, 2.0f, -5.01f), new Vector3(1.9f, 1.2f, .04f));
                foreach (float side in new[] { -1f, 1f }) {
                    foreach (float z in new[] { 3.05f, -3.1f }) {
                        data.Box(Ink.Rubber, new Vector3(side * 1.08f, .46f, z), new Vector3(.3f, .92f, .92f));
                        data.Box(Ink.Rubber, new Vector3(side * 1.18f, .7f, z), new Vector3(.06f, .4f, 1.1f));
                    }
                    data.Box(Ink.Lamp, new Vector3(side * .72f, .95f, 5.03f), new Vector3(.3f, .2f, .03f));
                    data.Box(Ink.Tail, new Vector3(side * .88f, 1.0f, -5.03f), new Vector3(.22f, .14f, .03f));
                }
            } else {
                float radius = bicycle ? .33f : .26f;
                data.Box(Ink.Rubber, new Vector3(0, radius, .64f), new Vector3(.12f, radius * 2, radius * 2));
                data.Box(Ink.Rubber, new Vector3(0, radius, -.64f), new Vector3(.12f, radius * 2, radius * 2));
                data.Box(Ink.Paint, new Vector3(0, .55f, 0), new Vector3(.18f, .22f, 1.15f));
                data.Box(Ink.Paint, new Vector3(0, .82f, -.3f), new Vector3(.3f, .5f, .18f));
                data.Box(Ink.Accent, new Vector3(0, 1.12f, -.32f), new Vector3(.36f, .5f, .3f));
                data.Box(Ink.Glass, new Vector3(0, 1.5f, -.32f), new Vector3(.2f, .22f, .2f));
                data.Box(Ink.Metal, new Vector3(0, .85f, .52f), new Vector3(.52f, .06f, .06f));
                data.Box(Ink.Lamp, new Vector3(0, .82f, .67f), new Vector3(.16f, .1f, .04f));
            }
            var materials = EnsurePaints();
            var root = new GameObject("vehicle " + variant).transform;
            root.SetParent(parent, false);
            var meshes = data.Build(variant);
            foreach (var pair in meshes) {
                ownedMeshes.Add(pair.Value);
                var part = new GameObject(pair.Key.ToString(), typeof(MeshFilter), typeof(MeshRenderer));
                part.transform.SetParent(root, false);
                part.GetComponent<MeshFilter>().sharedMesh = pair.Value;
                part.GetComponent<MeshRenderer>().sharedMaterial = materials[(int)pair.Key];
            }
            return root;
        }

        static string KindOf(string variant) {
            if (string.IsNullOrEmpty(variant)) return "car";
            if (variant.StartsWith("bus-", StringComparison.Ordinal)) return "bus";
            if (variant.StartsWith("bicycle", StringComparison.Ordinal) || variant.StartsWith("moped", StringComparison.Ordinal)) return "scooter";
            return "car";
        }

        /// <summary>Poses every vehicle for the current station clock; reused transforms only.</summary>
        public void Render(double simTimeSeconds) {
            if (world != null) {
                RenderForWorld(simTimeSeconds, world);
                return;
            }
            Render(simTimeSeconds, null);
        }

        /// <summary>
        /// World-bound presentation pass: routes every active pooled vehicle slot through
        /// <see cref="StationWorldView"/>'s shared <see cref="StationVisibilityRegistry"/>
        /// (`Hidden`, `Base` or `Ghost`, plus grade ownership and live-bounds section clipping).
        /// </summary>
        public void RenderForWorld(double simTimeSeconds, StationWorldView stationWorld) {
            if (Traffic == null) return;
            BindWorld(stationWorld);
            Traffic.Sample(simTimeSeconds, sampled);
            SampledTime = simTimeSeconds;
            SampledVehicles = sampled.Count;
            countScratch.Clear();

            var grid = stationWorld?.Visibility != null
                ? stationWorld.Visibility.State.Grid
                : StationLevelGrid.FromDocument(stationWorld?.Document);

            for (int i = 0; i < sampled.Count; i++) {
                var pose = sampled[i];
                var variant = string.IsNullOrEmpty(pose.Variant) ? "sedan" : pose.Variant;
                var pool = PoolFor(variant);
                int index = countScratch.TryGetValue(variant, out var held) ? held : 0;
                while (pool.Slots.Count <= index) {
                    pool.Slots.Add(CreateSlot(variant, pool.Root, pool.Prefab, pool.PoseCorrection));
                }
                var slot = pool.Slots[index];
                countScratch[variant] = index + 1;

                slot.Pose = pose;
                slot.Variant = variant;
                slot.ActiveThisSample = true;
                slot.Instance.localPosition = new Vector3((float)pose.X, (float)pose.Z, (float)pose.Y);
                slot.Instance.localRotation = Quaternion.Euler(0, (float)(-pose.Heading * 180.0 / Math.PI), 0) * pool.PoseCorrection;
                slot.Roll(pose.Odometer);
                if (!slot.Instance.gameObject.activeSelf) slot.Instance.gameObject.SetActive(true);
                var key = slot.Instance.GetComponent<RoadVehicleKey>();
                if (key) { key.vehicleId = pose.Id; key.variant = variant; }

                int band = StationModuleLevels.Band(grid, pose.RoadZ);
                bool gradeOwned = (int)Math.Round(pose.RoadZ) == StationFootprints.GroundZ;
                bool dirty = !slot.Bound || slot.Target.Parked || slot.LastBand != band || slot.Target.gradeOwned != gradeOwned ||
                    (stationWorld?.Visibility != null && stationWorld.Visibility.SectionClipping);
                slot.BandSlot[0] = band;
                slot.Target.levels = slot.BandSlot;
                slot.Target.gradeOwned = gradeOwned;
                slot.Target.parked = false;
                slot.LastBand = band;

                if (stationWorld != null) {
                    if (!slot.Bound) {
                        slot.Bound = true;
                        stationWorld.BindRuntimeTarget(slot.Target);
                    } else if (dirty) {
                        stationWorld.ApplyRuntimeTarget(slot.Target);
                    }
                } else {
                    slot.Target.Apply(StationDrawMode.Base, null);
                }
            }

            foreach (var pair in pools) {
                int used = countScratch.TryGetValue(pair.Key, out var u) ? u : 0;
                var slots = pair.Value.Slots;
                for (int i = used; i < slots.Count; i++) {
                    var slot = slots[i];
                    slot.ActiveThisSample = false;
                    slot.LastBand = int.MinValue;
                    if (slot.Bound) {
                        slot.Bound = false;
                        stationWorld?.UnbindRuntimeTarget(slot.Target);
                    } else if (slot.Target != null) {
                        slot.Target.parked = true;
                    }
                    if (slot.Instance != null && slot.Instance.gameObject.activeSelf) {
                        slot.Instance.gameObject.SetActive(false);
                    }
                }
            }

            RefreshWorldCounts();
        }

        public void RefreshWorldCounts() {
            if (world == null) return;
            poses.Clear();
            FilteredVehicles = 0;
            Cars = Buses = Scooters = Bicycles = Mopeds = PrefabVehicleViews = FallbackVehicleViews = 0;
            void AccumulatePool(Pool pool) {
                var slots = pool.Slots;
                for (int i = 0; i < slots.Count; i++) {
                    var slot = slots[i];
                    if (!slot.ActiveThisSample || slot.Instance == null || !slot.Instance.gameObject.activeSelf) continue;
                    bool visible = world.Visibility == null || slot.Target == null || slot.Target.LastMode != StationDrawMode.Hidden;
                    if (!visible) {
                        FilteredVehicles++;
                        continue;
                    }
                    var pose = slot.Pose;
                    poses.Add(pose);
                    if (slot.IsPrefab) PrefabVehicleViews++;
                    else FallbackVehicleViews++;
                    switch (pose.Kind) {
                        case RoadVehicleKind.Car: Cars++; break;
                        case RoadVehicleKind.Bus: Buses++; break;
                        default: Scooters++; break;
                    }
                    if (slot.Variant != null && slot.Variant.StartsWith("bicycle", StringComparison.Ordinal)) Bicycles++;
                    else if (slot.Variant != null && slot.Variant.StartsWith("moped", StringComparison.Ordinal)) Mopeds++;
                }
            }
            if (multiComponent) {
                int totalSampled = 0;
                foreach (var comp in componentPools.Values) {
                    totalSampled += comp.SampledCount;
                    foreach (var pool in comp.Pools.Values) AccumulatePool(pool);
                }
                SampledVehicles = totalSampled;
            } else {
                foreach (var pool in pools.Values) AccumulatePool(pool);
            }
            Riders = Mopeds + Bicycles;
            VisibleVehicles = poses.Count;
        }

        /// <summary>
        /// Poses the sampled traffic, but only for poses <paramref name="visible"/> accepts.
        /// Kept as a direct predicate seam for standalone tests without a bound world.
        /// </summary>
        public void Render(double simTimeSeconds, Func<RoadVehiclePose, bool> visible) {
            if (Traffic == null) return;
            Traffic.Sample(simTimeSeconds, sampled);
            SampledTime = simTimeSeconds;
            poses.Clear();
            FilteredVehicles = 0;
            for (int i = 0; i < sampled.Count; i++) {
                var pose = sampled[i];
                if (visible != null && !visible(pose)) { FilteredVehicles++; continue; }
                poses.Add(pose);
            }
            SampledVehicles = sampled.Count;
            countScratch.Clear();
            Cars = Buses = Scooters = Bicycles = Mopeds = PrefabVehicleViews = FallbackVehicleViews = 0;
            foreach (var pose in poses) {
                var variant = string.IsNullOrEmpty(pose.Variant) ? "sedan" : pose.Variant;
                var pool = PoolFor(variant);
                int index = countScratch.TryGetValue(variant, out var held) ? held : 0;
                while (pool.Slots.Count <= index)
                    pool.Slots.Add(CreateSlot(variant, pool.Root, pool.Prefab, pool.PoseCorrection));
                var slot = pool.Slots[index];
                var instance = slot.Instance;
                countScratch[variant] = index + 1;
                slot.ActiveThisSample = true;
                slot.Pose = pose;
                slot.Variant = variant;
                instance.gameObject.SetActive(true);
                if (slot.Target != null) {
                    slot.Target.parked = false;
                    slot.Target.Apply(StationDrawMode.Base, null);
                }
                instance.localPosition = new Vector3((float)pose.X, (float)pose.Z, (float)pose.Y);
                instance.localRotation = Quaternion.Euler(0, (float)(-pose.Heading * 180.0 / Math.PI), 0) * pool.PoseCorrection;
                slot.Roll(pose.Odometer);
                var key = instance.GetComponent<RoadVehicleKey>();
                if (key) { key.vehicleId = pose.Id; key.variant = variant; }
                if (pool.Prefab != null) PrefabVehicleViews++;
                else FallbackVehicleViews++;
                switch (pose.Kind) {
                    case RoadVehicleKind.Car: Cars++; break;
                    case RoadVehicleKind.Bus: Buses++; break;
                    default: Scooters++; break;
                }
                if (variant.StartsWith("bicycle", StringComparison.Ordinal)) Bicycles++;
                else if (variant.StartsWith("moped", StringComparison.Ordinal)) Mopeds++;
            }
            Riders = Mopeds + Bicycles;
            VisibleVehicles = poses.Count;
            foreach (var pair in pools) {
                var slots = pair.Value.Slots;
                for (int i = 0; i < slots.Count; i++) {
                    if (!countScratch.TryGetValue(pair.Key, out var used) || i >= used) {
                        slots[i].ActiveThisSample = false;
                        if (slots[i].Target != null) slots[i].Target.parked = true;
                        slots[i].Instance.gameObject.SetActive(false);
                    }
                }
            }
        }

        /// <summary>The pooled instance currently showing a simulation vehicle id, if any.</summary>
        public bool TryGetRenderedVehicle(int vehicleId, out Transform instance) {
            bool SearchPool(Pool pool, out Transform found) {
                foreach (var slot in pool.Slots) {
                    var candidate = slot.Instance;
                    if (!candidate || !candidate.gameObject.activeSelf) continue;
                    if (world != null && world.Visibility != null && slot.Target != null &&
                        slot.Target.LastMode == StationDrawMode.Hidden) {
                        continue;
                    }
                    var key = candidate.GetComponent<RoadVehicleKey>();
                    if (key && key.vehicleId == vehicleId) { found = candidate; return true; }
                }
                found = null;
                return false;
            }
            if (multiComponent) {
                foreach (var comp in componentPools.Values) {
                    foreach (var pool in comp.Pools.Values) {
                        if (SearchPool(pool, out instance)) return true;
                    }
                }
            } else {
                foreach (var pool in pools.Values) {
                    if (SearchPool(pool, out instance)) return true;
                }
            }
            instance = null;
            return false;
        }

        /// <summary>Camera/view filtering hook; vehicles never carry document state.</summary>
        public void SetVisible(bool visible) {
            if (multiComponent) {
                foreach (var comp in componentPools.Values) {
                    if (comp.Root != null) comp.Root.gameObject.SetActive(visible);
                }
                return;
            }
            foreach (var pool in pools.Values) pool.Root.gameObject.SetActive(visible);
        }

        public bool TryVehicleId(Collider collider, out int id) {
            id = -1;
            if (!collider) return false;
            var key = collider.GetComponentInParent<RoadVehicleKey>();
            if (!key) return false;
            id = key.vehicleId;
            return true;
        }

        void OnDestroy() {
            if (world != null) {
                world.VisibilityApplied -= RefreshWorldCounts;
                foreach (var pool in pools.Values) {
                    for (int i = 0; i < pool.Slots.Count; i++) {
                        if (pool.Slots[i].Bound) {
                            pool.Slots[i].Bound = false;
                            world.UnbindRuntimeTarget(pool.Slots[i].Target);
                        }
                    }
                }
                foreach (var comp in componentPools.Values) {
                    foreach (var pool in comp.Pools.Values) {
                        for (int i = 0; i < pool.Slots.Count; i++) {
                            if (pool.Slots[i].Bound) {
                                pool.Slots[i].Bound = false;
                                world.UnbindRuntimeTarget(pool.Slots[i].Target);
                            }
                        }
                    }
                }
                world = null;
            }
            for (int i = 0; i < ownedMeshes.Count; i++) DestroyNow(ownedMeshes[i]);
            for (int i = 0; i < ownedMaterials.Count; i++) DestroyNow(ownedMaterials[i]);
            ownedMeshes.Clear();
            ownedMaterials.Clear();
            if (stylingScope != null) {
                stylingScope.Dispose();
                stylingScope = null;
            }
        }

        static void DestroyNow(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) Destroy(value); else DestroyImmediate(value);
        }
    }
}
