using System;
using System.Collections.Generic;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

public class StationTrafficLightTests {
    static readonly string[] AllVariants = { "pole", "arm-3", "arm-6", "arm-9", "arm-12", "pedestrian" };

    [Test]
    public void ChineseVehicleAndPedestrianSignalDisplayMatchesCountdownAndGreenFlashRules() {
        var junction = new RoadJunction {
            Id = "j-test",
            X0 = 0, Y0 = 0, X1 = 12, Y1 = 6, Z = 0,
            VerticalGreen = 20,
            HorizontalGreen = 8,
            Uncontrolled = false,
        };
        int offset = (int)(RoadTrafficSignals.Hash(junction.Id) % 28u);

        RoadTrafficSignalDisplay Sample(bool axis, double localSec, bool pedestrian) =>
            StationRoadLayout.SignalDisplay(junction, axis, localSec - offset, pedestrian, useHashOffset: true);

        var v0 = Sample(true, 0.2, false);
        Assert.AreEqual(RoadTrafficSignalPhase.Green, v0.Phase);
        Assert.AreEqual(20, v0.Countdown);
        Assert.IsFalse(v0.Flashing);
        Assert.IsTrue(v0.Lit);

        var v16 = Sample(true, 16.8, false);
        Assert.AreEqual(RoadTrafficSignalPhase.Green, v16.Phase);
        Assert.AreEqual(4, v16.Countdown);
        Assert.IsFalse(v16.Flashing);

        // Final 3 s of vehicle green flashes at 1 Hz (绿闪).
        var vFlashOn = Sample(true, 17.2, false);
        Assert.AreEqual(RoadTrafficSignalPhase.Green, vFlashOn.Phase);
        Assert.AreEqual(3, vFlashOn.Countdown);
        Assert.IsTrue(vFlashOn.Flashing);
        Assert.IsTrue(vFlashOn.Lit);

        var vFlashOff = Sample(true, 17.7, false);
        Assert.AreEqual(RoadTrafficSignalPhase.Green, vFlashOff.Phase);
        Assert.AreEqual(3, vFlashOff.Countdown);
        Assert.IsTrue(vFlashOff.Flashing);
        Assert.IsFalse(vFlashOff.Lit);

        // 3 s amber counts 3..1, then 21 s red counts 21..1.
        var vAmber = Sample(true, 20.2, false);
        Assert.AreEqual(RoadTrafficSignalPhase.Amber, vAmber.Phase);
        Assert.AreEqual(3, vAmber.Countdown);
        Assert.IsTrue(vAmber.Lit);

        var vRedStart = Sample(true, 23.2, false);
        Assert.AreEqual(RoadTrafficSignalPhase.Red, vRedStart.Phase);
        Assert.AreEqual(21, vRedStart.Countdown);
        Assert.IsTrue(vRedStart.Lit);

        // Pedestrian flashes for final 4 s, never shows amber, and enters red immediately when vehicle amber starts.
        var pSteady = Sample(true, 15.2, true);
        Assert.AreEqual(RoadTrafficSignalPhase.Green, pSteady.Phase);
        Assert.AreEqual(5, pSteady.Countdown);
        Assert.IsFalse(pSteady.Flashing);

        var pFlashOn = Sample(true, 16.2, true);
        Assert.AreEqual(RoadTrafficSignalPhase.Green, pFlashOn.Phase);
        Assert.AreEqual(4, pFlashOn.Countdown);
        Assert.IsTrue(pFlashOn.Flashing);
        Assert.IsTrue(pFlashOn.Lit);

        var pFlashOff = Sample(true, 16.7, true);
        Assert.IsTrue(pFlashOff.Flashing);
        Assert.IsFalse(pFlashOff.Lit);

        var pRedClear = Sample(true, 20.2, true);
        Assert.AreEqual(RoadTrafficSignalPhase.Red, pRedClear.Phase);
        Assert.AreEqual(24, pRedClear.Countdown);
        Assert.IsTrue(pRedClear.Lit);

        for (int sec = 0; sec < 44; sec++) {
            Assert.AreNotEqual(RoadTrafficSignalPhase.Amber, Sample(true, sec + 0.2, true).Phase);
        }

        Assert.AreEqual("arm-3", RoadTrafficSignals.ApproachVariant(3));
        Assert.AreEqual("arm-6", RoadTrafficSignals.ApproachVariant(6));
        Assert.AreEqual("arm-9", RoadTrafficSignals.ApproachVariant(9));
        Assert.AreEqual("arm-12", RoadTrafficSignals.ApproachVariant(12));
        Assert.AreEqual("arm-12", RoadTrafficSignals.ApproachVariant(15));
    }

    [Test]
    public void TrafficLightVariantsPlanResolveFootprintAndFamilyRoundTrip() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        double[] expectedHeights = { 3.5, 6.3, 6.4, 6.6, 6.9, 3.1 };
        double[] expectedArms = { 0, 3, 6, 9, 12, 0 };

        for (int i = 0; i < AllVariants.Length; i++) {
            string variant = AllVariants[i];
            string paletteId = StationFootprints.TrafficLightPaletteId(variant);
            Assert.AreEqual(variant, StationFootprints.TrafficLightVariant(variant));
            Assert.AreEqual(expectedHeights[i], StationFootprints.TrafficLightHeight(variant), 1e-6);
            Assert.AreEqual(expectedArms[i], StationFootprints.TrafficLightArmLength(variant), 1e-6);

            var request = new StationPlacementRequest {
                ToolType = paletteId,
                Rotation = 1,
                Id = "tl-" + variant,
                Hit = new StationPlacementHit(4, 6, 0, 4, 6, 1, true, new StationPoint(4.5, 6.5, 1.0), 1.0),
            };
            Assert.IsTrue(StationModuleFamilies.TryCreate(request, out var draft, out var reason),
                "TryCreate failed for " + paletteId + ": " + reason);
            Assert.AreEqual("traffic-light", draft.Type);
            string cfgVariant = draft.Text("variant");
            Assert.AreEqual(variant == "pole" ? "" : variant, cfgVariant);

            var facts = new ModuleFacts {
                Id = draft.Id, Type = draft.Type, X = draft.X, Y = draft.Y, Z = draft.Z, Rotation = draft.Rotation,
                Config = new ModuleConfig(draft.Config),
            };
            var record = new StationModuleRecord(
                facts.Id, facts.Type, facts.X, facts.Y, facts.Z, facts.Rotation, 1, 1, 1,
                false, null, null, Array.Empty<string>(), "{}", facts);
            Assert.AreEqual(paletteId, StationSweep.FamilyOf(record));
            Assert.IsTrue(StationFootprints.TryClearance(record, out var box, out var unsupported), unsupported);
            Assert.AreEqual(expectedHeights[i], box.Z1 - box.Z0, 1e-6);

            if (catalogue != null) {
                var resolved = ModuleViews.Resolve(facts, Array.Empty<ModuleFacts>(), catalogue);
                Assert.AreEqual(paletteId, resolved.Key, "ModuleViews key for " + paletteId);
                Assert.IsTrue(catalogue.TryGet(paletteId, out var entry) && entry.prefab != null,
                    "RuntimeCatalogue must hold promoted prefab for " + paletteId);
            }
        }
    }

    [Test]
    public void TrafficLightArtworkDrivesVehicleAndPedestrianPromotedPrefabsLive() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue, "RuntimeCatalogue asset must exist");

        var root = new GameObject("traffic-light-artwork-test");
        var scope = new StationTrafficLightArtwork.Scope();
        try {
            var armPrefab = catalogue.Prefab("traffic-light-arm-6");
            var pedPrefab = catalogue.Prefab("traffic-light-pedestrian");
            Assert.IsNotNull(armPrefab, "TrafficLightArm6 prefab must exist in RuntimeCatalogue");
            Assert.IsNotNull(pedPrefab, "TrafficLightPedestrian prefab must exist in RuntimeCatalogue");

            var armGo = UnityEngine.Object.Instantiate(armPrefab, root.transform);
            var pedGo = UnityEngine.Object.Instantiate(pedPrefab, root.transform);

            var armFacts = new ModuleFacts {
                Id = "tl-arm6", Type = "traffic-light", X = 2, Y = 2, Z = 0, Rotation = 0,
                Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "arm-6" }),
            };
            var pedFacts = new ModuleFacts {
                Id = "tl-ped", Type = "traffic-light", X = 3, Y = 2, Z = 0, Rotation = 1,
                Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "pedestrian" }),
            };

            var armBinding = StationTrafficLightArtwork.Bind(scope, armFacts, armGo);
            var pedBinding = StationTrafficLightArtwork.Bind(scope, pedFacts, pedGo);
            Assert.IsNotNull(armBinding);
            Assert.IsNotNull(pedBinding);
            Assert.AreEqual(6, armBinding.Lenses.Length, "arm-6 has 2 horizontal R/Y/G heads (6 lenses)");
            Assert.AreEqual(1, armBinding.Countdowns.Length, "arm-6 has 1 central countdown panel");
            Assert.IsTrue(pedBinding.Pedestrian);
            Assert.IsNotNull(pedBinding.PedRed);
            Assert.IsNotNull(pedBinding.PedGreen);
            Assert.AreEqual(1, pedBinding.Countdowns.Length);

            // Standalone 40 s cycle (12 s green, 3 s amber, 5 s clear, 20 s opposite):
            // t=0.2 -> N-S arm-6 green (12), E-W ped red (20)
            StationTrafficLightArtwork.Apply(scope, null, null, 0.2);
            Assert.AreEqual(RoadTrafficSignalPhase.Green, armBinding.AppliedPhase);
            Assert.AreEqual(12, armBinding.AppliedCountdown);
            Assert.IsTrue(armBinding.AppliedLit);
            Assert.AreEqual(RoadTrafficSignalPhase.Red, pedBinding.AppliedPhase);
            Assert.AreSame(scope.SignalGreen, armBinding.Lenses.First(l => l.Slot == 2).Renderer.sharedMaterial);
            Assert.AreSame(scope.Unlit, armBinding.Lenses.First(l => l.Slot == 0).Renderer.sharedMaterial);
            Assert.AreSame(scope.PedRedLit, pedBinding.PedRed.sharedMaterial);
            Assert.AreSame(scope.PedGreenDim, pedBinding.PedGreen.sharedMaterial);

            // t=10.7 -> vehicle flashing green OFF half-second
            StationTrafficLightArtwork.Apply(scope, null, null, 10.7);
            Assert.AreEqual(RoadTrafficSignalPhase.Green, armBinding.AppliedPhase);
            Assert.IsFalse(armBinding.AppliedLit);
            Assert.AreSame(scope.Unlit, armBinding.Lenses.First(l => l.Slot == 2).Renderer.sharedMaterial);

            // t=13.2 -> vehicle amber (2 s remaining)
            StationTrafficLightArtwork.Apply(scope, null, null, 13.2);
            Assert.AreEqual(RoadTrafficSignalPhase.Amber, armBinding.AppliedPhase);
            Assert.AreEqual(2, armBinding.AppliedCountdown);
            Assert.AreSame(scope.SignalAmber, armBinding.Lenses.First(l => l.Slot == 1).Renderer.sharedMaterial);

            // t=28.2 -> E-W pedestrian green flashing ON (4 s left of 12 s E-W green starting at t=20)
            StationTrafficLightArtwork.Apply(scope, null, null, 28.2);
            Assert.AreEqual(RoadTrafficSignalPhase.Green, pedBinding.AppliedPhase);
            Assert.AreEqual(4, pedBinding.AppliedCountdown);
            Assert.IsTrue(pedBinding.AppliedLit);
            Assert.AreSame(scope.PedGreenLit, pedBinding.PedGreen.sharedMaterial);
            Assert.AreSame(scope.PedRedDim, pedBinding.PedRed.sharedMaterial);
        } finally {
            scope.Dispose();
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void RoadViewBuildsCantileverSignalsAndPairedPedestrianSignalsWithoutChangingSignalsBuilt() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        var records = new[] {
            new StationRoadRecord { Id = "ns12", X = 0, Y = -30, Z = 0, W = 12, D = 66, Rotation = 0, Direction = "two-way" },
            new StationRoadRecord { Id = "ew6", X = -30, Y = 0, Z = 0, W = 72, D = 6, Rotation = 1, Direction = "two-way" },
        };
        var root = new GameObject("road-cantilever-ped-test");
        try {
            var view = StationRoadView.BuildRecords(root.transform, records,
                Shader.Find("Universal Render Pipeline/Lit"), null, catalogue);
            Assert.AreEqual(4, view.SignalsBuilt, "SignalsBuilt counts vehicle approaches only");
            Assert.AreEqual(8, view.PedestrianSignalsBuilt, "two paired pedestrian lights per controlled crosswalk side (4 x 2)");
            Assert.AreEqual(2, view.Signals.Count(s => s.Variant == "arm-6"), "12 m two-way approaches get 6 m cantilevers");
            Assert.AreEqual(2, view.Signals.Count(s => s.Variant == "arm-3"), "6 m two-way approaches get 3 m cantilevers");

            view.SetSimTime(0.2);
            foreach (var sig in view.Signals) {
                Assert.IsNotNull(sig.Binding);
                Assert.IsNotNull(sig.Binding.AppliedCountdown);
                Assert.GreaterOrEqual(sig.Lenses.Length, 3);
            }
            foreach (var ped in view.PedestrianSignals) {
                Assert.IsTrue(ped.Pedestrian);
                Assert.IsNotNull(ped.Binding);
                Assert.IsNotNull(ped.Binding.PedRed);
                Assert.IsNotNull(ped.Binding.PedGreen);
                Assert.IsNotNull(ped.Binding.AppliedCountdown);
                Assert.AreNotEqual(RoadTrafficSignalPhase.Amber, ped.Binding.AppliedPhase);
            }
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void TrafficLightFacesAreCanonicalUprightAndPaintLiveCountdownDigits() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue, "RuntimeCatalogue asset must exist");

        var root = new GameObject("traffic-light-upright-test");
        var scope = new StationTrafficLightArtwork.Scope();
        try {
            foreach (string variant in AllVariants) {
                string paletteId = StationFootprints.TrafficLightPaletteId(variant);
                var prefab = catalogue.Prefab(paletteId);
                Assert.IsNotNull(prefab, "Missing prefab for " + paletteId);

                var go = UnityEngine.Object.Instantiate(prefab, root.transform);
                var facts = new ModuleFacts {
                    Id = "tl-upright-" + variant,
                    Type = "traffic-light",
                    X = 2, Y = 2, Z = 0, Rotation = 0,
                    Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = variant }),
                };
                var binding = StationTrafficLightArtwork.Bind(scope, facts, go);
                Assert.IsNotNull(binding, "Bind failed for " + paletteId);
                Assert.IsTrue(scope.DisplayScope != null, "DisplayScope must be a live Unity component, not new MonoBehaviour()");
                Assert.GreaterOrEqual(binding.Countdowns.Length, 1, paletteId + " must bind countdown face(s)");

                foreach (var cd in binding.Countdowns) {
                    AssertFaceUpright(cd as MeshRenderer, paletteId + "/" + cd.gameObject.name);
                }
                if (binding.PedRed != null) AssertFaceUpright(binding.PedRed as MeshRenderer, paletteId + "/traffic-ped-red");
                if (binding.PedGreen != null) AssertFaceUpright(binding.PedGreen as MeshRenderer, paletteId + "/traffic-ped-green");
            }

            // Apply at t=0.2 (countdown 12, green) and t=1.2 (countdown 11, green): textures must have lit green digits and change.
            StationTrafficLightArtwork.Apply(scope, null, null, 0.2);
            var pedEntry = scope.Entries.First(e => e.Pedestrian);
            Assert.AreEqual(RoadTrafficSignalPhase.Green, pedEntry.AppliedPhase);
            Assert.AreEqual(12, pedEntry.AppliedCountdown);
            var mat12 = pedEntry.Countdowns[0].sharedMaterial;
            var tex12 = StationDisplayArtwork.BoundTexture(mat12) as Texture2D;
            Assert.IsNotNull(tex12, "Countdown material must carry a live Texture2D");
            Assert.Greater(CountBrightGreenPixels(tex12), 250, "Countdown 12 must paint bright green digit segments (not blank 88)");

            // Walking pedestrian texture must place head near top (high Unity V / row y) and feet near bottom (low row y).
            var pedGreenTex = StationDisplayArtwork.BoundTexture(pedEntry.PedGreen.sharedMaterial) as Texture2D;
            Assert.IsNotNull(pedGreenTex);
            var headPx = pedGreenTex.GetPixel(67, StationTrafficLightArtwork.FaceSize - 1 - 29);
            Assert.Greater(headPx.g, 0.7f, "Walking pedestrian head must be near top of Unity texture (V≈1)");

            StationTrafficLightArtwork.Apply(scope, null, null, 1.2);
            Assert.AreEqual(11, pedEntry.AppliedCountdown);
            var mat11 = pedEntry.Countdowns[0].sharedMaterial;
            Assert.AreNotSame(mat12, mat11, "Countdown material must advance when seconds tick from 12 to 11");
            var tex11 = StationDisplayArtwork.BoundTexture(mat11) as Texture2D;
            Assert.IsNotNull(tex11);
            Assert.Greater(CountBrightGreenPixels(tex11), 200, "Countdown 11 must paint bright green digit segments");
        } finally {
            scope.Dispose();
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    static void AssertFaceUpright(MeshRenderer mr, string label) {
        Assert.IsNotNull(mr, label + " must be a MeshRenderer");
        var mf = mr.GetComponent<MeshFilter>();
        Assert.IsNotNull(mf?.sharedMesh, label + " must have a mesh");
        var mesh = mf.sharedMesh;
        var verts = mesh.vertices;
        var uvs = mesh.uv;
        Assert.AreEqual(verts.Length, uvs.Length, label + " vertex/UV count mismatch");
        int topIdx = 0, botIdx = 0;
        float topY = float.MinValue, botY = float.MaxValue;
        for (int i = 0; i < verts.Length; i++) {
            float wy = mr.transform.TransformPoint(verts[i]).y;
            if (wy > topY) { topY = wy; topIdx = i; }
            if (wy < botY) { botY = wy; botIdx = i; }
        }
        Assert.Greater(uvs[topIdx].y, 0.9f, label + " top vertex must have UV.y ≈ 1 (upright)");
        Assert.Less(uvs[botIdx].y, 0.1f, label + " bottom vertex must have UV.y ≈ 0 (upright)");
    }

    [Test]
    public void TrafficLightPedestrianRendersUprightAndShowsLitCountdownPixelsOnGpu() {
        if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) {
            Assert.Ignore("GPU render test requires -Graphics");
        }
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue, "RuntimeCatalogue asset must exist");
        var pedPrefab = catalogue.Prefab("traffic-light-pedestrian");
        Assert.IsNotNull(pedPrefab, "TrafficLightPedestrian prefab must exist");

        var root = new GameObject("traffic-light-gpu-test");
        var scope = new StationTrafficLightArtwork.Scope();
        var camGo = new GameObject("traffic-light-gpu-cam");
        var cam = camGo.AddComponent<Camera>();
        var rt = new RenderTexture(512, 512, 24, RenderTextureFormat.ARGB32);
        var readback = new Texture2D(512, 512, TextureFormat.RGBA32, false);
        try {
            // Left: bound live pedestrian signal (via StationTrafficLightArtwork.Bind + Apply).
            var pedGo = UnityEngine.Object.Instantiate(pedPrefab, root.transform);
            pedGo.transform.position = new Vector3(-0.35f, 0f, 0f);
            pedGo.transform.rotation = Quaternion.identity;
            StationRigidModelLods.Apply(pedGo, pedPrefab.name);
            StationCommonMaterials.UpgradePrefabHierarchy(pedGo, pedPrefab.name);

            var pedFacts = new ModuleFacts {
                Id = "tl-ped-gpu", Type = "traffic-light", X = 0, Y = 0, Z = 0, Rotation = 0,
                Config = new ModuleConfig(new Dictionary<string, string> { ["variant"] = "pedestrian" }),
            };
            var binding = StationTrafficLightArtwork.Bind(scope, pedFacts, pedGo);
            Assert.IsNotNull(binding);
            StationTrafficLightArtwork.Apply(scope, null, null, 0.2);

            // Right: raw unbound prefab (placement preview ghost).
            var rawGo = UnityEngine.Object.Instantiate(pedPrefab, root.transform);
            rawGo.transform.position = new Vector3(0.35f, 0f, 0f);
            rawGo.transform.rotation = Quaternion.identity;

            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.1f, 0.1f, 0.15f, 1f);
            cam.orthographic = true;
            cam.orthographicSize = 0.65f;
            cam.nearClipPlane = 0.05f;
            cam.farClipPlane = 10f;
            cam.transform.position = new Vector3(0f, 2.48f, -2.0f);
            cam.transform.LookAt(new Vector3(0f, 2.48f, 0f), Vector3.up);
            cam.targetTexture = rt;
            cam.Render();

            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            readback.Apply();
            RenderTexture.active = prev;

            string dump = Environment.GetEnvironmentVariable("METRO_TRAFFIC_LIGHT_CAPTURE");
            if (!string.IsNullOrEmpty(dump)) {
                System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(dump));
                System.IO.File.WriteAllBytes(dump, readback.EncodeToPNG());
            }

            // Left half (bound live signal): top countdown box must show bright green digits.
            int topGreen = 0;
            for (int y = 300; y < 440; y++) {
                for (int x = 30; x < 230; x++) {
                    var c = readback.GetPixel(x, y);
                    if (c.g > 0.65f && c.r < 0.45f) topGreen++;
                }
            }
            Assert.Greater(topGreen, 150, "Rendered bound top countdown box must show bright green digits");

            AssertWalkingManUpright(readback, 30, 230, "Bound live TrafficLightPedestrian");
            AssertWalkingManUpright(readback, 280, 480, "Raw preview TrafficLightPedestrian");
        } finally {
            if (cam != null) cam.targetTexture = null;
            scope.Dispose();
            UnityEngine.Object.DestroyImmediate(readback);
            rt.Release();
            UnityEngine.Object.DestroyImmediate(rt);
            UnityEngine.Object.DestroyImmediate(camGo);
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    static void AssertWalkingManUpright(Texture2D readback, int xMin, int xMax, string label) {
        int minY = readback.height, maxY = -1;
        for (int y = 60; y < 220; y++) {
            for (int x = xMin; x < xMax; x++) {
                var c = readback.GetPixel(x, y);
                if (c.g > 0.65f && c.r < 0.45f) {
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        Assert.Greater(maxY - minY, 25, label + ": rendered green walking icon must be visible");
        int span = maxY - minY;
        int topSpread = MaxHorizontalSpread(readback, xMin, xMax, maxY - (int)(span * 0.20f), maxY);
        int botSpread = MaxHorizontalSpread(readback, xMin, xMax, minY, minY + (int)(span * 0.25f));
        Assert.Greater(botSpread, topSpread + 6,
            $"{label}: walking man must be upright (legs wider at bottom={botSpread}px than head at top={topSpread}px)");
    }

    static int MaxHorizontalSpread(Texture2D tex, int xMin, int xMax, int y0, int y1) {
        int maxSpread = 0;
        for (int y = Math.Max(0, y0); y <= Math.Min(tex.height - 1, y1); y++) {
            int left = tex.width, right = -1;
            for (int x = xMin; x < xMax; x++) {
                var c = tex.GetPixel(x, y);
                if (c.g > 0.65f && c.r < 0.45f) {
                    if (x < left) left = x;
                    if (x > right) right = x;
                }
            }
            if (right >= left && right - left > maxSpread) maxSpread = right - left;
        }
        return maxSpread;
    }

    static int CountBrightGreenPixels(Texture2D tex) {
        var pixels = tex.GetPixels32();
        int count = 0;
        for (int i = 0; i < pixels.Length; i++) {
            if (pixels[i].g >= 180 && pixels[i].r <= 120) count++;
        }
        return count;
    }
}
