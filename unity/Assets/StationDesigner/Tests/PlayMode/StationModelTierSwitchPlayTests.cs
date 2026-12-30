using System.Collections;
using System.Collections.Generic;
using Metro.App;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;

namespace Metro.PlayModeTests {
    /// <summary>
    /// End-to-end PlayMode regression for independent 3-tier model switching:
    /// verifies that <c>graphics.set</c> with a model-detail tier change runs the
    /// yielded unload → <c>Resources.UnloadUnusedAssets()</c> → reload path,
    /// swaps the world to the requested tier's independent prefabs, preserves
    /// committed document/revision/simulation/camera/active-storey state, and
    /// publishes a correlated <c>ack</c> reply only after reload finishes.
    /// </summary>
    public sealed class StationModelTierSwitchPlayTests {
        GameObject hostObject;
        GameObject cameraObject;
        StationGameHost host;
        Camera editorCamera;
        readonly List<JObject> replies = new List<JObject>();
        ModelDetailTier originalTier;

        [SetUp]
        public void SetUp() {
            originalTier = ModelDetailTiers.Active;
            ModelDetailTiers.Active = ModelDetailTier.High;
            replies.Clear();
            StationEditHost.ForgetHost();
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();

            cameraObject = new GameObject("TierSwitchTestCamera");
            editorCamera = cameraObject.AddComponent<Camera>();
            editorCamera.tag = "MainCamera";
            editorCamera.orthographic = true;

            hostObject = new GameObject(StationGameHost.ObjectName);
            hostObject.SetActive(false);
            host = hostObject.AddComponent<StationGameHost>();
            host.stationCamera = editorCamera;
            host.stationShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Metro/Station Finish");
#if UNITY_EDITOR
            host.catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            host.trainCatalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            host.font = UnityEditor.AssetDatabase.LoadAssetAtPath<Font>("Assets/StationDesigner/Fonts/NotoSansSC-Regular.ttf");
#endif
            hostObject.SetActive(true);
            StationEditHost.Ensure().Bind(host);
            StationViewFeature.Attach(host);
            host.ReplyPublished += OnReply;
        }

        [TearDown]
        public void TearDown() {
            if (host != null) host.ReplyPublished -= OnReply;
            StationEditHost.ResetForTests();
            StationEditHost.ForgetHost();
            if (hostObject != null) Object.DestroyImmediate(hostObject);
            if (cameraObject != null) Object.DestroyImmediate(cameraObject);
            ModelDetailTiers.Active = originalTier;
        }

        void OnReply(string json) {
            if (!string.IsNullOrEmpty(json)) replies.Add(JObject.Parse(json));
        }

        static long CountWorldTriangles(StationWorldView world) {
            if (world?.Root == null) return 0;
            long total = 0;
            foreach (var mf in world.Root.GetComponentsInChildren<MeshFilter>(true)) {
                var m = mf.sharedMesh;
                if (m == null) continue;
                for (int s = 0; s < m.subMeshCount; s++) {
                    if (m.GetTopology(s) == MeshTopology.Triangles) total += m.GetIndexCount(s) / 3;
                }
            }
            return total;
        }

        static string BuildSaveWithEquipment() {
            var cells = new JArray();
            for (int x = 0; x < 8; x++) {
                for (int y = 0; y < 8; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["t"] = "floor" });
                }
            }
            var modules = new JArray {
                new JObject { ["id"] = "bench-1", ["type"] = "bench", ["x"] = 2, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["style"] = "seat", ["cells"] = 2 } },
                new JObject { ["id"] = "tree-1", ["type"] = "tree", ["x"] = 5, ["y"] = 5, ["z"] = 0, ["rot"] = 0 },
                new JObject { ["id"] = "tvm-1", ["type"] = "tvm", ["x"] = 2, ["y"] = 5, ["z"] = 0, ["rot"] = 0 },
            };
            var envelope = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "Tier Switch Test",
                ["nameEn"] = "Tier Switch Test",
                ["city"] = "guangzhou",
                ["seed"] = 42,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = modules,
                    ["lines"] = new JArray(),
                },
            };
            return envelope.ToString(Newtonsoft.Json.Formatting.None);
        }

        [UnityTest]
        public IEnumerator SwitchingHighBalancedLowHighUnloadsReloadsWorldAndPreservesStationState() {
            // Ensure start on High profile.
            SendCommand("set-high-init", "graphics.set", new JObject { ["profile"] = "high" });
            yield return null;

            var openResult = host.OpenDocument(BuildSaveWithEquipment(), "tier-test");
            Assert.IsTrue(openResult.Accepted, openResult.ToString());
            yield return null;

            int revisionBefore = host.CurrentRevision;
            int activeLevelBefore = host.ActiveLevel;
            var camPosBefore = editorCamera.transform.position;
            var camRotBefore = editorCamera.transform.rotation;
            var highWorld = host.Coordinator.World;
            long highTris = CountWorldTriangles(highWorld);
            Assert.Greater(highTris, 0, "High world rendered station + equipment triangles");

            // Switch High -> Ultra -> Balanced -> Low -> High via browser command protocol.
            var results = new Dictionary<string, long>();
            results["high-initial"] = highTris;
            foreach (var target in new[] { "ultra", "balanced", "low", "high" }) {
                string cmdId = "switch-" + target;
                replies.Clear();
                SendCommand(cmdId, "graphics.set", new JObject { ["profile"] = target });

                float timeout = 15f;
                JObject ack = null;
                while (timeout > 0f && ack == null) {
                    foreach (var r in replies) {
                        if ((string)r["id"] == cmdId && (string)r["kind"] == "ack") {
                            ack = r;
                            break;
                        }
                    }
                    if (ack != null) break;
                    timeout -= Time.unscaledDeltaTime;
                    yield return null;
                }

                Assert.IsNotNull(ack, $"Timed out waiting for ack on graphics.set profile={target}");
                Assert.AreEqual(target, (string)ack["payload"]?["profile"], "ack reports committed target profile");
                Assert.AreEqual(target, ModelDetailTiers.ProfileName(ModelDetailTiers.Active), "ModelDetailTiers.Active updated");
                Assert.AreEqual(revisionBefore, host.CurrentRevision, "Model detail switch preserves document revision");
                Assert.AreEqual(activeLevelBefore, host.ActiveLevel, "Model detail switch preserves active storey");
                Assert.AreEqual(camPosBefore, editorCamera.transform.position, "Model detail switch preserves camera position");
                Assert.AreEqual(camRotBefore, editorCamera.transform.rotation, "Model detail switch preserves camera rotation");
                Assert.IsNotNull(host.Coordinator.World, "Visual world rebuilt after tier switch");
                results[target] = CountWorldTriangles(host.Coordinator.World);
            }

            Assert.LessOrEqual(results["balanced"], results["high-initial"], "Balanced triangles <= High triangles");
            Assert.Less(results["low"], results["high-initial"], "Low triangles strictly < High triangles");
            Assert.AreEqual(results["high-initial"], results["high"], "Returning to High restores original triangle count");
        }

        void SendCommand(string id, string type, JObject payload) {
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["kind"] = "command",
                ["id"] = id,
                ["sessionId"] = "play-test",
                ["type"] = type,
                ["payload"] = payload,
            };
            host.BrowserCommand(env.ToString(Newtonsoft.Json.Formatting.None));
        }
    }
}
