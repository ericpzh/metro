using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;

namespace Metro.PlayModeTests {
    /// <summary>
    /// End-to-end PlayMode GPU capture and live eye-view test for CCTV-mapped monitors on Zoo.
    /// Exercises real URP <see cref="StationCctvCapture"/>, verifies all 35 Zoo cameras populate
    /// the three adjacent control-room <c>monitor-wall</c> atlases without black/magenta frames,
    /// verifies <c>cctvView</c> eye-view camera placement, and optionally writes visual snapshots
    /// into <c>.preview/unity/cctv-probe/</c> when <c>.dump</c> sentinel exists.
    /// </summary>
    public sealed class StationCctvMonitorPlayTests {
        GameObject hostObject;
        GameObject cameraObject;
        StationGameHost host;
        Camera editorCamera;
        StationViewRig viewRig;

        bool baselineFog;
        FogMode baselineFogMode;
        Color baselineFogColor;
        float baselineFogStart;
        float baselineFogEnd;

        [SetUp]
        public void SetUp() {
            baselineFog = RenderSettings.fog;
            baselineFogMode = RenderSettings.fogMode;
            baselineFogColor = RenderSettings.fogColor;
            baselineFogStart = RenderSettings.fogStartDistance;
            baselineFogEnd = RenderSettings.fogEndDistance;

            StationEditHost.ForgetHost();
            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();

            cameraObject = new GameObject("CctvPlayTestCamera");
            editorCamera = cameraObject.AddComponent<Camera>();
            editorCamera.tag = "MainCamera";
            editorCamera.orthographic = false;
            editorCamera.fieldOfView = 45f;
            editorCamera.nearClipPlane = 0.2f;
            editorCamera.farClipPlane = 240f;
            editorCamera.clearFlags = CameraClearFlags.SolidColor;
            editorCamera.backgroundColor = StationRenderRig.VoidColor;
            StationRenderRig.Apply(editorCamera);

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
            viewRig = StationViewFeature.Attach(host);
        }

        [TearDown]
        public void TearDown() {
            StationEditHost.ResetForTests();
            StationEditHost.ForgetHost();
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            if (cameraObject != null) UnityEngine.Object.DestroyImmediate(cameraObject);
            foreach (var lightName in new[] { StationRenderRig.KeyLightName, StationRenderRig.FillLightName }) {
                var go = GameObject.Find(lightName);
                if (go != null) UnityEngine.Object.DestroyImmediate(go);
            }
            hostObject = null;
            cameraObject = null;
            host = null;
            editorCamera = null;
            viewRig = null;

            RenderSettings.fog = baselineFog;
            RenderSettings.fogMode = baselineFogMode;
            RenderSettings.fogColor = baselineFogColor;
            RenderSettings.fogStartDistance = baselineFogStart;
            RenderSettings.fogEndDistance = baselineFogEnd;

            StationEditSession.Reset();
            StationScenePicker.Reset();
            StationToolSelection.Reset();
        }

        static string ProbeDir() =>
            Path.GetFullPath(Path.Combine(Application.dataPath, "../../.preview/unity/cctv-probe"));

        static bool ShouldDumpVisuals() => File.Exists(Path.Combine(ProbeDir(), ".dump"));

        static void SaveRenderTexturePng(RenderTexture rt, string filePath) {
            if (rt == null || !rt.IsCreated()) return;
            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGBA32, false, false);
            tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            tex.Apply(false, false);
            RenderTexture.active = prev;
            File.WriteAllBytes(filePath, tex.EncodeToPNG());
            UnityEngine.Object.DestroyImmediate(tex);
        }

        static void CaptureCameraPng(Camera cam, int width, int height, string filePath) {
            var rt = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32);
            rt.Create();
            var prevTarget = cam.targetTexture;
            cam.targetTexture = rt;
            cam.Render();
            cam.targetTexture = prevTarget;
            SaveRenderTexturePng(rt, filePath);
            rt.Release();
            UnityEngine.Object.DestroyImmediate(rt);
        }

        [UnityTest]
        public IEnumerator ZooMonitorWallsCaptureRealCctvFeedsAndSupportLiveCctvEyeView() {
            string path = Path.Combine(Application.dataPath, "StationDesigner", "Zoo", "ZooSave.json");
            Assert.IsTrue(File.Exists(path), "missing ZooSave.json at " + path);
            var opened = host.OpenDocument(File.ReadAllText(path), "demo:zoo");
            Assert.IsTrue(opened.Accepted, opened.ToString());
            yield return null;

            // Configure clean full-opaque control-room view facing Zoo's 3 adjacent monitor walls at x=83, y=20..28, z=-15.
            viewRig.Visibility.State.ActiveLevel = -15;
            viewRig.Visibility.State.Cutaway = false;
            viewRig.Visibility.State.HideWalls = false;
            viewRig.Visibility.State.AutoCeiling = false;
            viewRig.Visibility.State.HideRoof = false;
            viewRig.Visibility.State.HideGround = false;
            viewRig.Visibility.State.HideUi = true;
            viewRig.Visibility.Apply();

            viewRig.CameraController.State.Projection = StationProjection.Perspective;
            viewRig.CameraController.State.Fov = 58f;
            viewRig.CameraController.State.Target = new Vector3(83.2f, 24.5f, -13.5f);
            viewRig.CameraController.State.Position = new Vector3(79.4f, 24.5f, -13.2f);
            viewRig.Commands.ApplyCamera();

            // Step frames so StationCctvCapture finishes its bounded 12-tile bursts for all 3 walls (35 cameras = 3 frames).
            for (int f = 0; f < 6; f++) {
                yield return new WaitForEndOfFrame();
            }

            var scopeData = StationMonitorCctvArtwork.ActiveScopeData();
            Assert.IsNotNull(scopeData, "active CCTV monitor scope data missing");
            Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("monitor-wall-732", out var w732));
            Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("monitor-wall-733", out var w733));
            Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("monitor-wall-739", out var w739));

            Assert.AreEqual(0xFFF, w732.PopulatedMask, "monitor-wall-732 must capture all 12 CCTV tiles");
            Assert.AreEqual(0xFFF, w733.PopulatedMask, "monitor-wall-733 must capture all 12 CCTV tiles");
            Assert.AreEqual(0x7FF, w739.PopulatedMask, "monitor-wall-739 must capture 11 CCTV tiles + 1 standby");

            Assert.IsNotNull(w732.AtlasTarget);
            Assert.IsTrue(w732.AtlasTarget.IsCreated());

            // Read back wall-732 atlas pixels and verify real non-black, non-magenta scene content in top & bottom rows.
            var prevRt = RenderTexture.active;
            RenderTexture.active = w732.AtlasTarget;
            var atlasTex = new Texture2D(w732.AtlasTarget.width, w732.AtlasTarget.height, TextureFormat.RGBA32, false, false);
            atlasTex.ReadPixels(new Rect(0, 0, atlasTex.width, atlasTex.height), 0, 0);
            atlasTex.Apply(false, false);
            RenderTexture.active = prevRt;

            try {
                var pixels = atlasTex.GetPixels32();
                double sumLuma = 0;
                double sumSq = 0;
                int magentaCount = 0;
                int topNonBlack = 0;
                int bottomNonBlack = 0;
                int w = atlasTex.width;
                int h = atlasTex.height;
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        var p = pixels[y * w + x];
                        double luma = (0.299 * p.r + 0.587 * p.g + 0.114 * p.b) / 255.0;
                        sumLuma += luma;
                        sumSq += luma * luma;
                        if (p.r > 235 && p.g < 25 && p.b > 235) magentaCount++;
                        if (luma > 0.04) {
                            if (y >= h - 128) topNonBlack++;
                            if (y < 128) bottomNonBlack++;
                        }
                    }
                }
                double meanLuma = sumLuma / pixels.Length;
                double variance = sumSq / pixels.Length - meanLuma * meanLuma;
                Assert.Greater(meanLuma, 0.05, "captured CCTV atlas is unexpectedly dark");
                Assert.Greater(variance, 0.001, "captured CCTV atlas has no scene contrast");
                Assert.Less(magentaCount, pixels.Length / 100, "captured CCTV atlas contains magenta shader errors");
                Assert.Greater(topNonBlack, 1000, "top row of atlas was not populated");
                Assert.Greater(bottomNonBlack, 1000, "bottom row of atlas was not populated");
            } finally {
                UnityEngine.Object.DestroyImmediate(atlasTex);
            }

            bool dump = ShouldDumpVisuals();
            string dumpDir = ProbeDir();
            if (dump) {
                Directory.CreateDirectory(dumpDir);
                CaptureCameraPng(editorCamera, 1280, 720, Path.Combine(dumpDir, "wall-view.png"));
                SaveRenderTexturePng(w732.AtlasTarget, Path.Combine(dumpDir, "wall-732-atlas.png"));
                if (w732.HudOverlay != null) {
                    File.WriteAllBytes(Path.Combine(dumpDir, "wall-732-hud.png"), w732.HudOverlay.EncodeToPNG());
                }
            }

            // Also verify ceiling monitor captures when in view.
            Assert.IsTrue(scopeData.ByMonitorId.TryGetValue("monitor-ceiling-730", out var ceil730));
            Assert.IsNotNull(ceil730.ScreenRenderer);
            var ceilDocCenter = StationCoordinates.WorldToDocument(ceil730.ScreenRenderer.bounds.center);
            viewRig.Visibility.State.ActiveLevel = -20;
            viewRig.Visibility.Apply();
            viewRig.CameraController.State.Fov = 48f;
            viewRig.CameraController.State.Target = ceilDocCenter;
            viewRig.CameraController.State.Position = ceilDocCenter + new Vector3(0f, -2.2f, -0.35f);
            viewRig.Commands.ApplyCamera();
            for (int f = 0; f < 4; f++) {
                yield return new WaitForEndOfFrame();
            }
            Assert.AreEqual(1, ceil730.PopulatedMask & 1, "monitor-ceiling-730 must capture its paired platform CCTV");
            if (dump) {
                CaptureCameraPng(editorCamera, 960, 540, Path.Combine(dumpDir, "ceiling-view.png"));
                SaveRenderTexturePng(ceil730.AtlasTarget, Path.Combine(dumpDir, "ceiling-730-atlas.png"));
            }

            // Test live CCTV eye-view command through view.set.
            var firstCam = w732.Assignment.Slots[0];
            Assert.IsNotNull(firstCam);
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["id"] = "cctv-eye-on",
                ["sessionId"] = "cctv-play-test",
                ["type"] = "view.set",
                ["payload"] = new JObject { ["key"] = "cctvView", ["value"] = firstCam.ModuleId },
            };
            host.BrowserCommand(env.ToString(Formatting.None));
            yield return new WaitForEndOfFrame();

            Assert.AreEqual(firstCam.ModuleId, viewRig.Visibility.State.CctvView);
            Assert.IsFalse(editorCamera.orthographic);
            Assert.That(editorCamera.fieldOfView, Is.EqualTo(62f).Within(0.1f));
            Assert.That(Vector3.Distance(editorCamera.transform.position, firstCam.WorldEye), Is.LessThan(0.05f));
            Assert.Greater(Vector3.Dot(editorCamera.transform.forward.normalized, firstCam.WorldForward.normalized), 0.99f);

            if (dump) {
                CaptureCameraPng(editorCamera, 960, 540, Path.Combine(dumpDir, "cctv-eye-view.png"));
            }

            // Exit CCTV eye-view cleanly.
            var exitEnv = new JObject {
                ["schemaVersion"] = 2,
                ["id"] = "cctv-eye-off",
                ["sessionId"] = "cctv-play-test",
                ["type"] = "view.set",
                ["payload"] = new JObject { ["key"] = "cctvView", ["value"] = "" },
            };
            host.BrowserCommand(exitEnv.ToString(Formatting.None));
            yield return new WaitForEndOfFrame();
            Assert.AreEqual("", viewRig.Visibility.State.CctvView);
        }
    }
}
