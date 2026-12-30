using System.Collections.Generic;
using System.Reflection;
using Metro.App;
using Metro.App.Views;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.Tests {
    public sealed class StationModelLodTests {
        static long CountTriangles(GameObject prefab) {
            if (prefab == null) return 0;
            long total = 0;
            foreach (var filter in prefab.GetComponentsInChildren<MeshFilter>(true)) {
                var mesh = filter.sharedMesh;
                if (mesh == null) continue;
                for (int s = 0; s < mesh.subMeshCount; s++) {
                    if (mesh.GetTopology(s) == MeshTopology.Triangles) total += mesh.GetIndexCount(s) / 3;
                }
            }
            return total;
        }

        [Test]
        public void IndependentRigidTierPrefabsExistAndUseSingleLodMeshes() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.That(catalogue, Is.Not.Null);
            var checkedResources = new HashSet<string>();
            int reduced = 0;
            foreach (var entry in catalogue.Entries) {
                if (entry == null || string.IsNullOrEmpty(entry.resourceName)) continue;
                if (!checkedResources.Add(entry.resourceName)) continue;

                var high = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(entry.resourceName, ModelDetailTier.High));
                var balanced = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(entry.resourceName, ModelDetailTier.Balanced));
                var low = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(entry.resourceName, ModelDetailTier.Low));
                Assert.That(high, Is.Not.Null, "Missing High tier prefab: " + entry.resourceName);
                Assert.That(balanced, Is.Not.Null, "Missing Balanced tier prefab: " + entry.resourceName);
                Assert.That(low, Is.Not.Null, "Missing Low tier prefab: " + entry.resourceName);

                long t0 = CountTriangles(high);
                long t1 = CountTriangles(balanced);
                long t2 = CountTriangles(low);
                Assert.That(t1, Is.LessThanOrEqualTo(t0), $"{entry.resourceName}: Balanced ({t1}) <= High ({t0})");
                Assert.That(t2, Is.LessThanOrEqualTo(t1), $"{entry.resourceName}: Low ({t2}) <= Balanced ({t1})");
                if (t2 < t0) reduced++;

                foreach (var prefab in new[] { high, balanced, low }) {
                    foreach (var filter in prefab.GetComponentsInChildren<MeshFilter>(true)) {
                        if (filter.sharedMesh != null)
                            Assert.That(filter.sharedMesh.lodCount, Is.EqualTo(1), $"{prefab.name}/{filter.name}: single-tier mesh");
                    }
                }
            }
            Assert.That(checkedResources.Count, Is.GreaterThanOrEqualTo(200));
            Assert.That(reduced, Is.GreaterThan(0));
            catalogue.ReleaseLoadedPrefabs();
            Assert.That(catalogue.LoadedPrefabCount, Is.EqualTo(0));
        }

        [Test]
        public void TreeTierPrefabsStepDownIndependentlyAcrossHighBalancedLow() {
            var high = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath("Tree", ModelDetailTier.High));
            var balanced = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath("Tree", ModelDetailTier.Balanced));
            var low = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath("Tree", ModelDetailTier.Low));
            Assert.That(high, Is.Not.Null);
            Assert.That(balanced, Is.Not.Null);
            Assert.That(low, Is.Not.Null);

            long t0 = CountTriangles(high);
            long t1 = CountTriangles(balanced);
            long t2 = CountTriangles(low);
            Assert.That(t2, Is.GreaterThan(0));
            Assert.That(t1, Is.LessThan(t0));
            Assert.That(t2, Is.LessThan(t1));
            Assert.That(t2 * 2, Is.LessThanOrEqualTo(t0));
        }

        [Test]
        public void GeneratedTrackBuildsOnlyActiveTierGeometryWithFewerVerticesInBalancedAndLow() {
            var prev = ModelDetailTiers.Active;
            try {
                ModelDetailTiers.Active = ModelDetailTier.High;
                var highRun = RailRunGeometry.Build(24, 3, 1f, 0, catenary: true);
                ModelDetailTiers.Active = ModelDetailTier.Balanced;
                var balRun = RailRunGeometry.Build(24, 3, 1f, 0, catenary: true);
                ModelDetailTiers.Active = ModelDetailTier.Low;
                var lowRun = RailRunGeometry.Build(24, 3, 1f, 0, catenary: true);

                var highMesh = highRun.Dark.ToMesh("dark-high");
                var balMesh = balRun.Dark.ToMesh("dark-bal");
                var lowMesh = lowRun.Dark.ToMesh("dark-low");
                try {
                    Assert.That(highMesh.lodCount, Is.EqualTo(1));
                    Assert.That(balMesh.lodCount, Is.EqualTo(1));
                    Assert.That(lowMesh.lodCount, Is.EqualTo(1));
                    Assert.That(balMesh.vertexCount, Is.LessThan(highMesh.vertexCount), "Balanced allocates fewer vertices than High");
                    Assert.That(lowMesh.vertexCount, Is.LessThan(balMesh.vertexCount), "Low allocates fewer vertices than Balanced");
                    Assert.That(balRun.Dark.TriangleCount, Is.LessThan(highRun.Dark.TriangleCount));
                    Assert.That(lowRun.Dark.TriangleCount, Is.LessThan(balRun.Dark.TriangleCount));
                } finally {
                    Object.DestroyImmediate(highMesh);
                    Object.DestroyImmediate(balMesh);
                    Object.DestroyImmediate(lowMesh);
                }
            } finally {
                ModelDetailTiers.Active = prev;
            }
        }

        [Test]
        public void RoundPillarBuildsSingleTierMeshDirectlyForEachTier() {
            var prev = ModelDetailTiers.Active;
            var root = new GameObject("pillar");
            var material = new Material(Shader.Find("Hidden/InternalErrorShader"));
            var meshes = new List<Mesh>();
            try {
                Mesh BuildFor(ModelDetailTier tier) {
                    ModelDetailTiers.Active = tier;
                    var parts = new StructureParts();
                    parts.Cylinder(material, Vector3.zero, 1f, 3f, 32);
                    int before = meshes.Count;
                    parts.Emit(root.transform, meshes, "pillar-" + tier);
                    return meshes[before];
                }
                var high = BuildFor(ModelDetailTier.High);
                var balanced = BuildFor(ModelDetailTier.Balanced);
                var low = BuildFor(ModelDetailTier.Low);

                Assert.That(high.lodCount, Is.EqualTo(1));
                Assert.That(balanced.lodCount, Is.EqualTo(1));
                Assert.That(low.lodCount, Is.EqualTo(1));
                Assert.That(high.vertexCount, Is.EqualTo(66));
                Assert.That(balanced.vertexCount, Is.EqualTo(34));
                Assert.That(low.vertexCount, Is.EqualTo(18));
                Assert.That(high.GetIndexCount(0), Is.EqualTo(384));
                Assert.That(balanced.GetIndexCount(0), Is.EqualTo(192));
                Assert.That(low.GetIndexCount(0), Is.EqualTo(96));
            } finally {
                ModelDetailTiers.Active = prev;
                foreach (var mesh in meshes) Object.DestroyImmediate(mesh);
                Object.DestroyImmediate(root);
                Object.DestroyImmediate(material);
            }
        }

        [Test]
        public void EveryTrainFormationHasIndependentHighBalancedLowPrefabsWithWorkingDoors() {
            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.That(catalogue, Is.Not.Null);
            var compact = typeof(TrainConsistViews).GetMethod("CompactConsistInstance",
                BindingFlags.Static | BindingFlags.NonPublic);
            Assert.That(compact, Is.Not.Null);

            var seen = new HashSet<string>();
            foreach (var entry in catalogue.Entries) {
                Assert.That(entry.resourceName, Is.Not.Empty, entry.key);
                if (!seen.Add(entry.resourceName)) continue;

                var highPrefab = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(entry.resourceName, ModelDetailTier.High));
                var balPrefab = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(entry.resourceName, ModelDetailTier.Balanced));
                var lowPrefab = Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(entry.resourceName, ModelDetailTier.Low));
                Assert.That(highPrefab, Is.Not.Null, entry.key + " High");
                Assert.That(balPrefab, Is.Not.Null, entry.key + " Balanced");
                Assert.That(lowPrefab, Is.Not.Null, entry.key + " Low");

                long highTris = CountTriangles(highPrefab);
                long balTris = CountTriangles(balPrefab);
                long lowTris = CountTriangles(lowPrefab);
                Assert.That(highTris, Is.Positive, entry.key);
                Assert.That(lowTris, Is.Positive, entry.key);
                Assert.That(balTris, Is.LessThanOrEqualTo(highTris), $"{entry.key}: Balanced <= High");
                Assert.That(2 * lowTris, Is.LessThanOrEqualTo(highTris), $"{entry.key}: Low {lowTris} / High {highTris}");

                var instance = Object.Instantiate(lowPrefab);
                var owned = new List<Mesh>();
                try {
                    var doorSpec = TrainDoorRig.ForLine(entry.stock, entry.cars, entry.bakedScale);
                    int originalLeaves = new TrainDoorRig(instance, doorSpec).Leaves;
                    var cache = System.Activator.CreateInstance(compact.GetParameters()[2].ParameterType);
                    compact.Invoke(null, new object[] { instance, entry.key + "|low", cache, owned, null });
                    var rig = new TrainDoorRig(instance, doorSpec);
                    Assert.That(rig.Leaves, Is.EqualTo(originalLeaves).And.Positive, entry.key);
                    rig.SetPlatformBank(1);
                    rig.SetBank(1, 1f);
                    Assert.That(rig.Movement, Is.Positive, entry.key);
                } finally {
                    Object.DestroyImmediate(instance);
                    foreach (var mesh in owned) Object.DestroyImmediate(mesh);
                }
            }
            Assert.That(seen.Count, Is.EqualTo(50));
            catalogue.ReleaseLoadedPrefabs();
            Assert.That(catalogue.LoadedPrefabCount, Is.EqualTo(0));
        }

        static StationGraphicsSettings CreateGraphicsSettings(out string originalProfile, out string originalUpscaling) {
            var ctor = typeof(StationGraphicsSettings).GetConstructor(
                BindingFlags.Instance | BindingFlags.NonPublic, null, System.Type.EmptyTypes, null);
            Assert.That(ctor, Is.Not.Null);
            var settings = (StationGraphicsSettings)ctor.Invoke(null);
            var initial = settings.BuildPayload(null, null);
            originalProfile = (string)initial["profile"];
            originalUpscaling = (string)initial["upscaling"];
            return settings;
        }

        [Test]
        public void GraphicsSettingsSwitchesModelDetailTiersCleanlyAcrossUltraHighBalancedLowAndAutoNeverSelectsUltra() {
            var settings = CreateGraphicsSettings(out var origProfile, out var origUpscaling);
            try {
                foreach (var (profile, expected) in new[] {
                    ("ultra", ModelDetailTier.Ultra),
                    ("high", ModelDetailTier.High),
                    ("balanced", ModelDetailTier.Balanced),
                    ("low", ModelDetailTier.Low),
                    ("ultra", ModelDetailTier.Ultra),
                    ("high", ModelDetailTier.High),
                }) {
                    var payload = new JObject { ["profile"] = profile };
                    Assert.That(settings.TryHandle(
                        new StationCommand { Type = "graphics.set", Payload = payload },
                        payload, out var code, out _), Is.True, code);
                    Assert.That((string)payload["profile"], Is.EqualTo(profile));
                    Assert.That((string)payload["resolvedProfile"], Is.EqualTo(profile));
                    Assert.That((string)payload["autoProfile"], Is.Not.EqualTo("ultra"));
                    Assert.That(ModelDetailTiers.Active, Is.EqualTo(expected));
                }

                var autoPayload = new JObject { ["profile"] = StationGraphicsSettings.AutoProfile };
                Assert.That(settings.TryHandle(
                    new StationCommand { Type = "graphics.set", Payload = autoPayload },
                    autoPayload, out var autoCode, out _), Is.True, autoCode);
                Assert.That((string)autoPayload["profile"], Is.EqualTo("auto"));
                Assert.That((string)autoPayload["resolvedProfile"], Is.Not.EqualTo("ultra"));
                Assert.That(ModelDetailTiers.Active, Is.Not.EqualTo(ModelDetailTier.Ultra));
            } finally {
                var restore = new JObject { ["profile"] = origProfile, ["upscaling"] = origUpscaling };
                settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = restore }, restore, out _, out _);
            }
        }

        [Test]
        public void UltraTierPreservesFullProceduralDetailHumanLosslessPolicyAndLoadsPrefabs() {
            Assert.That(ModelDetailTiers.TryParse("ultra", out var parsed), Is.True);
            Assert.That(parsed, Is.EqualTo(ModelDetailTier.Ultra));
            Assert.That(ModelDetailTiers.ProfileName(ModelDetailTier.Ultra), Is.EqualTo("ultra"));
            Assert.That(ModelDetailTiers.FolderName(ModelDetailTier.Ultra), Is.EqualTo("Ultra"));
            Assert.That(ModelDetailTiers.Rank(ModelDetailTier.Ultra), Is.EqualTo(0));
            Assert.That(ModelDetailTiers.IsUltra(ModelDetailTier.Ultra), Is.True);
            Assert.That(ModelDetailTiers.IsHigh(ModelDetailTier.Ultra), Is.True);
            Assert.That(ModelDetailTiers.LoadPrefab("Tree", ModelDetailTier.Ultra), Is.Not.Null);

            var camPos = Vector3.zero;
            float fovScale = 2f * Mathf.Tan(45f * Mathf.Deg2Rad * 0.5f);
            Assert.That(HumanLodPolicy.UseFarLod(ModelDetailTier.Ultra, true, in camPos, false, fovScale, new Vector3(0f, 0f, 120f), false, true), Is.False);
            Assert.That(HumanLodPolicy.SkinQualityFor(ModelDetailTier.Ultra), Is.EqualTo(SkinQuality.Bone4));

            var prev = ModelDetailTiers.Active;
            try {
                ModelDetailTiers.Active = ModelDetailTier.High;
                var highRun = RailRunGeometry.Build(24, 3, 1f, 0, catenary: true);
                ModelDetailTiers.Active = ModelDetailTier.Ultra;
                var ultraRun = RailRunGeometry.Build(24, 3, 1f, 0, catenary: true);
                Assert.That(ultraRun.Dark.TriangleCount, Is.GreaterThanOrEqualTo(highRun.Dark.TriangleCount));
                Assert.That(StationLawnGrass.GetMesh("meadow", ModelDetailTier.Ultra), Is.Not.Null);
            } finally {
                ModelDetailTiers.Active = prev;
            }
        }
    }
}
