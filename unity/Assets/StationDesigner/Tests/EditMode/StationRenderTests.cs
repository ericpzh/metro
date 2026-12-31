using System.Collections;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.TestTools;

// Plan 13 §2 — the light rig, the finish shader and generated glass.
//
// These three are the inputs that made the Unity frame read ~1.8× brighter and flatter
// than Three: the scene lit by one directional + flat ambient instead of the source's
// key/fill/hemisphere/ambient rig, finish materials drawn by URP/Lit (which ignores the
// mesher's vertex AO), and generated glass built as opaque Lit materials. Each test pins
// the number or the URP surface setting the fix depends on, so a regression is named.
public class StationRenderTests {
    /* ------------------------------------------------------------- the light rig */

    [Test]
    public void TheRigMatchesTheSourceKeyAndFill() {
        var camera = new GameObject("rig camera", typeof(Camera)).GetComponent<Camera>();
        var saved = Snapshot();
        try {
            StationRenderRig.Apply(camera);

            Assert.AreEqual(CameraClearFlags.SolidColor, camera.clearFlags, "the station clears to the void colour");
            Assert.AreEqual(StationRenderRig.VoidColor.r, camera.backgroundColor.r, 1e-4f);
            Assert.AreEqual(StationRenderRig.VoidColor.g, camera.backgroundColor.g, 1e-4f);

            var key = Find(StationRenderRig.KeyLightName);
            var fill = Find(StationRenderRig.FillLightName);
            Assert.IsNotNull(key, "the source's key light must exist");
            Assert.IsNotNull(fill, "the source's fill light must exist");
            // Three divides diffuse by pi and URP does not, so the intensities are /pi.
            Assert.AreEqual(1.5f / Mathf.PI, key.intensity, 1e-4f, "key intensity is the source 1.5 / pi");
            Assert.AreEqual(0.45f / Mathf.PI, fill.intensity, 1e-4f, "fill intensity is the source 0.45 / pi");
            Assert.AreEqual(255f / 255f, key.color.r, 1e-3f, "key color stays sRGB so Unity does not double-linearize it");
            Assert.AreEqual(243f / 255f, key.color.g, 1e-3f);
            Assert.AreEqual(224f / 255f, key.color.b, 1e-3f);
            Assert.AreEqual(188f / 255f, fill.color.r, 1e-3f, "fill color stays sRGB so Unity does not double-linearize it");
            Assert.AreEqual(210f / 255f, fill.color.g, 1e-3f);
            Assert.AreEqual(255f / 255f, fill.color.b, 1e-3f);
            Assert.AreEqual(LightShadows.None, key.shadows, "the source renders no shadow maps");
            Assert.AreEqual(LightShadows.None, fill.shadows);
            AssertVector(new Vector3(-0.3841f, -0.7682f, 0.5122f), key.transform.forward, "key direction");
            AssertVector(new Vector3(0.6965f, -0.3980f, -0.5970f), fill.transform.forward, "fill direction");
            Assert.AreSame(key, RenderSettings.sun, "the key is the pipeline's main light");

            // No environment map in the source.
            Assert.AreEqual(0f, RenderSettings.reflectionIntensity, 1e-4f, "no environment reflections");
            // Linear fog 120…320 m in the void colour.
            Assert.IsTrue(RenderSettings.fog, "the source's linear fog must be on");
            Assert.AreEqual(FogMode.Linear, RenderSettings.fogMode);
            Assert.AreEqual(StationRenderRig.FogStart, RenderSettings.fogStartDistance, 1e-3f);
            Assert.AreEqual(StationRenderRig.FogEnd, RenderSettings.fogEndDistance, 1e-3f);
            Assert.AreEqual(StationRenderRig.VoidColor.linear.g, RenderSettings.fogColor.g, 1e-4f);

            StationRenderRig.SetOutdoorDaylight(StationSkySystem.OutdoorDaylight(0));
            Assert.AreEqual(0f, key.intensity);
            Assert.Less(fill.intensity, StationRenderRig.FillIntensity / 10f);
            Assert.Less(RenderSettings.ambientSkyColor.linear.b, StationRenderRig.AmbientSky.linear.b / 10f);
            Assert.Less(Shader.GetGlobalColor("_StationAmbient").b, StationRenderRig.AmbientFlat.b / 10f);

            StationRenderRig.SetOutdoorDaylight(StationSkySystem.OutdoorDaylight(12 * 3600));
            Assert.AreEqual(StationRenderRig.KeyIntensity, key.intensity);
            Assert.AreEqual(StationRenderRig.FillIntensity, fill.intensity);
            Assert.AreEqual(StationRenderRig.AmbientSky, RenderSettings.ambientSkyColor);
        } finally {
            Restore(saved);
            Object.DestroyImmediate(camera.gameObject);
            foreach (var light in new[] { Find(StationRenderRig.KeyLightName), Find(StationRenderRig.FillLightName) }) {
                if (light) Object.DestroyImmediate(light.gameObject);
            }
        }
    }

    [Test]
    public void TheRigUsesHemisphereAmbientAndTheStudioVoidForTheLightTheme() {
        var camera = new GameObject("rig camera", typeof(Camera)).GetComponent<Camera>();
        var saved = Snapshot();
        try {
            StationRenderRig.Apply(camera);
            Assert.AreEqual(AmbientMode.Trilight, RenderSettings.ambientMode, "sky/equator/ground ambient, not a flat colour");
            Assert.AreEqual(StationRenderRig.AmbientSky.r, RenderSettings.ambientSkyColor.r, 1e-4f);
            Assert.AreEqual(StationRenderRig.AmbientGround.b, RenderSettings.ambientGroundColor.b, 1e-4f);
            Assert.Greater(RenderSettings.ambientSkyColor.g, RenderSettings.ambientGroundColor.g, "the sky is brighter than the ground");
            Assert.AreEqual(1f, RenderSettings.ambientIntensity, 1e-4f);

            // The finish shader reads these globals: flat ambient + hemisphere, divided by
            // pi because URP's diffuse BRDF has no 1/pi and Three's does.
            var flat = Shader.GetGlobalColor("_StationAmbient");
            var sky = Shader.GetGlobalColor("_StationHemiSky");
            var ground = Shader.GetGlobalColor("_StationHemiGround");
            Assert.AreEqual(0.8f / Mathf.PI, flat.g, 1e-4f, "flat ambient is the source 0.8 / pi");
            Assert.AreEqual(1.15f / Mathf.PI * 0.8072f, sky.g, 2e-3f, "hemisphere sky is the source sky colour * 1.15 / pi");
            Assert.Greater(sky.g, ground.g, "the hemisphere's sky is brighter than its ground");

            StationRenderRig.Apply(camera, "studio");
            Assert.AreEqual(StationRenderRig.StudioVoidColor.r, camera.backgroundColor.r, 1e-4f, "the studio theme clears to paper");
        } finally {
            Restore(saved);
            Object.DestroyImmediate(camera.gameObject);
            foreach (var light in new[] { Find(StationRenderRig.KeyLightName), Find(StationRenderRig.FillLightName) }) {
                if (light) Object.DestroyImmediate(light.gameObject);
            }
        }
    }

    [Test]
    public void SectionLitWhiteMatchesStationFinishWithoutReddishShift() {
        var sectionShader = StationCommonMaterials.FindSectionLitShader();
        var finishShader = StationFinishLibrary.FindShader();
        Assert.IsNotNull(sectionShader, "Metro/Station Section Lit must resolve");
        Assert.IsNotNull(finishShader, "Metro/Station Finish must resolve");

        var camGo = new GameObject("lit parity camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        camera.orthographic = true;
        camera.orthographicSize = 1f;
        camera.nearClipPlane = 0.1f;
        camera.farClipPlane = 20f;
        camera.transform.position = new Vector3(0f, 5f, 0f);
        camera.transform.rotation = Quaternion.Euler(90f, 0f, 0f);

        var quad = GameObject.CreatePrimitive(PrimitiveType.Quad);
        quad.transform.position = Vector3.zero;
        quad.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
        quad.transform.localScale = new Vector3(4f, 4f, 1f);
        var renderer = quad.GetComponent<MeshRenderer>();

        var sectionMat = new Material(sectionShader) { hideFlags = HideFlags.HideAndDontSave };
        sectionMat.SetColor("_BaseColor", Color.white);
        sectionMat.SetFloat("_Metallic", 0f);
        sectionMat.SetFloat("_Smoothness", 0.5f);
        sectionMat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");

        var finishMat = new Material(finishShader) { hideFlags = HideFlags.HideAndDontSave };
        finishMat.SetColor("_BaseColor", Color.white);
        finishMat.SetFloat("_Metallic", 0f);
        finishMat.SetFloat("_Smoothness", 0.5f);
        finishMat.SetFloat("_VertexColorWeight", 0f);
        finishMat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");

        var rt = new RenderTexture(33, 33, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(33, 33, TextureFormat.RGBA32, false);
        var saved = Snapshot();
        try {
            StationRenderRig.Apply(camera);
            camera.targetTexture = rt;
            var prevRt = RenderTexture.active;

            renderer.sharedMaterial = sectionMat;
            camera.Render();
            RenderTexture.active = rt;
            readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            readback.Apply(false, false);
            var sectionPx = readback.GetPixel(16, 16);

            renderer.sharedMaterial = finishMat;
            camera.Render();
            RenderTexture.active = rt;
            readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            readback.Apply(false, false);
            var finishPx = readback.GetPixel(16, 16);

            RenderTexture.active = prevRt;
            camera.targetTexture = null;

            // A white upward-facing roof under StationRenderRig must stay bright neutral white
            // (not dark reddish-beige) and closely match StationFinish's ambient+direct shading.
            Assert.Greater(sectionPx.r, 0.78f, "white SectionLit surface should stay bright white, got " + sectionPx + " (finish=" + finishPx + ")");
            Assert.Greater(sectionPx.b, 0.78f, "white SectionLit blue channel must not collapse into peach/red, got " + sectionPx + " (finish=" + finishPx + ")");
            Assert.Less(Mathf.Abs(sectionPx.r - sectionPx.b), 0.04f,
                "white SectionLit surface must not carry a strong warm/red tint, got " + sectionPx + " (finish=" + finishPx + ")");
            Assert.AreEqual(finishPx.r, sectionPx.r, 0.06f, "SectionLit and StationFinish red must agree: " + sectionPx + " vs " + finishPx);
            Assert.AreEqual(finishPx.g, sectionPx.g, 0.06f, "SectionLit and StationFinish green must agree: " + sectionPx + " vs " + finishPx);
            Assert.AreEqual(finishPx.b, sectionPx.b, 0.06f, "SectionLit and StationFinish blue must agree: " + sectionPx + " vs " + finishPx);
        } finally {
            Restore(saved);
            camera.targetTexture = null;
            rt.Release();
            Object.DestroyImmediate(rt);
            Object.DestroyImmediate(readback);
            Object.DestroyImmediate(sectionMat);
            Object.DestroyImmediate(finishMat);
            Object.DestroyImmediate(quad);
            Object.DestroyImmediate(camGo);
            foreach (var light in new[] { Find(StationRenderRig.KeyLightName), Find(StationRenderRig.FillLightName) }) {
                if (light) Object.DestroyImmediate(light.gameObject);
            }
        }
    }

    /* ------------------------------------------------------------ the finish shader */

    [Test]
    public void TheFinishLibraryDrawsWithTheStationShaderAndKeepsTheAlbedo() {
        var shader = StationFinishLibrary.FindShader();
        Assert.IsNotNull(shader, "the station finish shader must resolve");
        Assert.AreEqual(StationFinishLibrary.StationShaderName, shader.name,
            "finishes draw with the vertex-AO shader, not URP/Lit (which ignores mesh colours)");
        var library = StationFinishLibrary.LoadFromResources("StationFinishes", shader);
        try {
            var material = library.For("floor.concrete");
            Assert.AreSame(shader, material.shader);
            Assert.IsNotNull(material.GetTexture("_BaseMap"), "the albedo map is bound");
            Assert.IsTrue(material.IsKeywordEnabled("_ENVIRONMENTREFLECTIONS_OFF"),
                "the source has no environment map");
            Assert.AreEqual(1f - library.Facts("floor.concrete").Roughness,
                material.GetFloat("_Smoothness"), 1e-3f, "roughness maps to 1 - smoothness");
        } finally {
            library.Dispose();
        }
    }

    /* ------------------------------------------------------------------- the glass */

    [Test]
    public void GeneratedGlassIsATransparentSurfaceNotAnOpaquePanel() {
        var shader = Shader.Find(StationFinishLibrary.DefaultShaderName);
        Assert.IsNotNull(shader);
        var glass = StationGlass.Create(shader, "test glass", new Color32(168, 216, 230, 255), .26f);
        try {
            Assert.AreEqual(1f, glass.GetFloat("_Surface"), "URP surface type must be Transparent");
            Assert.AreEqual((float)BlendMode.SrcAlpha, glass.GetFloat("_SrcBlend"));
            Assert.AreEqual((float)BlendMode.OneMinusSrcAlpha, glass.GetFloat("_DstBlend"));
            Assert.AreEqual(0f, glass.GetFloat("_ZWrite"), "glass must not write depth");
            Assert.AreEqual(StationGlass.TransparentQueue, glass.renderQueue);
            Assert.IsTrue(glass.IsKeywordEnabled("_SURFACE_TYPE_TRANSPARENT"),
                "without the keyword URP forces output alpha 1 and the pane is opaque again");
            Assert.IsFalse(glass.IsKeywordEnabled("_ALPHAPREMULTIPLY_ON"),
                "straight-alpha SrcAlpha/OneMinusSrcAlpha glass must keep _ALPHAPREMULTIPLY_ON disabled");
            var expected = (Color)StationGlass.DefaultTint;
            var actual = glass.GetColor("_BaseColor");
            Assert.AreEqual(expected.r, actual.r, 1e-3f, "URP SetColor converts sRGB->linear automatically; do not pre-linearize");
            Assert.AreEqual(expected.g, actual.g, 1e-3f);
            Assert.AreEqual(expected.b, actual.b, 1e-3f);
            Assert.AreEqual(.26f, actual.a, 1e-4f);
            Assert.AreEqual("Transparent", glass.GetTag("RenderType", false));
        } finally {
            Object.DestroyImmediate(glass);
        }
    }

    [Test]
    public void SerializedGlassReferenceKeepsUrpTransparentVariantAndLiftGlassUsesNeutralTint() {
        var refMat = Resources.Load<Material>(StationGlass.RefResourcePath);
        Assert.IsNotNull(refMat, "Resources/" + StationGlass.RefResourcePath + ".mat must exist so player builds keep _SURFACE_TYPE_TRANSPARENT");
        Assert.AreEqual("Universal Render Pipeline/Lit", refMat.shader.name);
        Assert.IsTrue(refMat.IsKeywordEnabled("_SURFACE_TYPE_TRANSPARENT"),
            "serialized reference material must enable _SURFACE_TYPE_TRANSPARENT");
        Assert.IsFalse(refMat.IsKeywordEnabled("_ALPHAPREMULTIPLY_ON"),
            "serialized reference material must match runtime straight-alpha keyword set so player builds do not strip it");
        Assert.AreEqual(1f, refMat.GetFloat("_Surface"));
        Assert.AreEqual((float)BlendMode.SrcAlpha, refMat.GetFloat("_SrcBlend"));
        Assert.AreEqual((float)BlendMode.OneMinusSrcAlpha, refMat.GetFloat("_DstBlend"));
        Assert.AreEqual(StationGlass.TransparentQueue, refMat.renderQueue);

        var liftGlass = Metro.App.Views.VerticalModuleViews.DefaultMaterial(Metro.App.Views.VerticalModuleViews.PaletteLiftGlass);
        Assert.IsTrue(StationGlass.IsTransparent(liftGlass), "lift shaft glass must use the transparent surface");
        Assert.AreEqual(1f, liftGlass.GetVector("_GlassOptics").w, "lift glazing has the shared optics and scene reflections");
        Assert.IsFalse(liftGlass.IsKeywordEnabled("_ALPHAPREMULTIPLY_ON"));
        var baseColor = liftGlass.GetColor("_BaseColor");
        Assert.Less(Mathf.Abs(baseColor.b - baseColor.r), 0.04f, "architectural glass uses a near-neutral tint");
        Assert.Greater(baseColor.r, .75f);
        Assert.AreEqual(Metro.App.Views.VerticalModuleViews.LiftGlassOpacity, baseColor.a, 1e-4f);

        var liftSteel = Metro.App.Views.VerticalModuleViews.DefaultMaterial(Metro.App.Views.VerticalModuleViews.PaletteLiftSteel);
        Assert.Greater(liftSteel.GetVector("_StainlessParams").x, 0.5f,
            "glazed lift stainless uses the shared physically-based brushed 304 stainless shader");
        Assert.GreaterOrEqual(liftSteel.GetFloat("_Metallic"), .85f);
        Assert.AreSame(StationCommonMaterials.StainlessSurfaceMap(), liftSteel.GetTexture("_FinishSurface"));

        // Verify glazed vs steel lift part material assignment (caps, frame, glass).
        var host = new GameObject("lift-material-parity-probe");
        try {
            var glazedReq = new Metro.App.Views.VerticalModuleRequest {
                ModuleId = "lift-glazed", Type = "lift", ConfigJson = "{\"rises\":[5]}",
                X = 0, Y = 0, Z = 0, Width = 2, Depth = 2,
                HasEndpoints = true, FromX = 0, FromY = 0, FromZ = 0, ToX = 0, ToY = 0, ToZ = 5,
            };
            Assert.IsTrue(Metro.App.Views.VerticalModuleViews.TryBuild(glazedReq, host.transform, out var glazedView));
            try {
                var shaftRenderer = glazedView.Root.GetComponentsInChildren<MeshRenderer>(true)
                    .First(r => r.name == "shaft");
                var capsRenderer = glazedView.Root.GetComponentsInChildren<MeshRenderer>(true)
                    .First(r => r.name == "caps");
                var glassRenderer = glazedView.Root.GetComponentsInChildren<MeshRenderer>(true)
                    .First(r => r.name == "shaft-glass");
                Assert.AreSame(liftSteel, shaftRenderer.sharedMaterial, "glazed lift frame uses bright stainless");
                Assert.AreSame(liftSteel, capsRenderer.sharedMaterial, "glazed lift caps use bright stainless, not dark steel");
                Assert.AreSame(liftGlass, glassRenderer.sharedMaterial, "glazed lift shaft uses 0.20 neutral lift glass");
            } finally {
                glazedView.Dispose();
            }

            var steelReq = new Metro.App.Views.VerticalModuleRequest {
                ModuleId = "lift-steel", Type = "lift", ConfigJson = "{\"style\":\"steel\",\"rises\":[5]}",
                X = 4, Y = 0, Z = 0, Width = 2, Depth = 2,
                HasEndpoints = true, FromX = 4, FromY = 0, FromZ = 0, ToX = 4, ToY = 0, ToZ = 5,
            };
            Assert.IsTrue(Metro.App.Views.VerticalModuleViews.TryBuild(steelReq, host.transform, out var steelView));
            try {
                var capsRenderer = steelView.Root.GetComponentsInChildren<MeshRenderer>(true)
                    .First(r => r.name == "caps");
                Assert.AreSame(
                    Metro.App.Views.VerticalModuleViews.DefaultMaterial(Metro.App.Views.VerticalModuleViews.PaletteDark),
                    capsRenderer.sharedMaterial,
                    "steel lift caps use darkSteel matching LiftModel.ts");
            } finally {
                steelView.Dispose();
            }
        } finally {
            Object.DestroyImmediate(host);
        }
    }

    [Test]
    public void TheGhostOfGlassFadesFromItsOwnOpacityAndKeepsAlphaCutout() {
        var shader = Shader.Find(StationFinishLibrary.DefaultShaderName);
        Assert.IsNotNull(shader);
        var palette = new StationVisibilityPalette(shader);
        var glass = StationGlass.Create(shader, "test glass", new Color32(168, 216, 230, 255), .4f);
        var foliage = new Material(shader) { name = "test foliage" };
        foliage.EnableKeyword("_ALPHATEST_ON");
        foliage.SetFloat("_Cutoff", .5f);
        try {
            var ghost = palette.Ghost(glass);
            Assert.Less(ghost.GetColor("_BaseColor").a, .4f,
                "a ghost of a .4 pane must be fainter, never more opaque than the solid one");
            Assert.AreEqual(1f, ghost.GetFloat("_Surface"));

            var cutout = palette.Ghost(foliage);
            Assert.IsTrue(cutout.IsKeywordEnabled("_ALPHATEST_ON"),
                "ghosting must not turn an alpha-cutout leaf into a solid transparent card");
            Assert.AreEqual(.5f, cutout.GetFloat("_Cutoff"), 1e-4f);
        } finally {
            palette.Dispose();
            Object.DestroyImmediate(glass);
            Object.DestroyImmediate(foliage);
        }
    }

    /* ---------------------------------------------------------- the Hide UI skybox */

    [Test]
    public void SkyIntensityFollowsSimulationTimeOfDayAndRepeatsDaily() {
        const double h = 3600.0;
        const double day = StationSkySystem.SimDaySeconds;

        Assert.AreEqual(StationSkySystem.MinSkyIntensity, StationSkySystem.SkyIntensity(2 * h), 1e-6f);
        Assert.AreEqual(StationSkySystem.MinSkyIntensity, StationSkySystem.SkyIntensity(23 * h), 1e-6f);

        Assert.AreEqual(StationSkySystem.MinSkyIntensity, StationSkySystem.SkyIntensity(5 * h), 1e-6f);
        Assert.Less(StationSkySystem.SkyIntensity(5 * h), StationSkySystem.SkyIntensity(6 * h));
        Assert.Less(StationSkySystem.SkyIntensity(6 * h), StationSkySystem.SkyIntensity(7 * h));
        Assert.AreEqual(StationSkySystem.MaxSkyIntensity, StationSkySystem.SkyIntensity(7 * h), 1e-6f);
        Assert.AreEqual(StationSkySystem.MaxSkyIntensity, StationSkySystem.SkyIntensity(12 * h), 1e-6f);
        Assert.AreEqual(StationSkySystem.MaxSkyIntensity, StationSkySystem.SkyIntensity(17 * h), 1e-6f);
        Assert.Greater(StationSkySystem.SkyIntensity(17 * h), StationSkySystem.SkyIntensity(18 * h));
        Assert.Greater(StationSkySystem.SkyIntensity(18 * h), StationSkySystem.SkyIntensity(19 * h));
        Assert.AreEqual(StationSkySystem.MinSkyIntensity, StationSkySystem.SkyIntensity(19 * h), 1e-6f);

        // Repeats with the simulation's day, across multi-day and negative seeks, with no midnight jump.
        Assert.AreEqual(StationSkySystem.SkyIntensity(6.5 * h), StationSkySystem.SkyIntensity(6.5 * h + day), 1e-6f);
        Assert.AreEqual(StationSkySystem.SkyIntensity(18 * h), StationSkySystem.SkyIntensity(18 * h + 8 * day), 1e-6f);
        Assert.AreEqual(StationSkySystem.SkyIntensity(12 * h), StationSkySystem.SkyIntensity(12 * h - 3 * day), 1e-6f);
        Assert.AreEqual(StationSkySystem.SkyIntensity(day - 1), StationSkySystem.SkyIntensity(day), 1e-6f);
    }

    [Test]
    public void HideUiSwitchesBetweenVoidClearAndCloudSkyboxWithMatchingHorizonFog() {
        var camGo = new GameObject("sky test camera", typeof(Camera));
        var camera = camGo.GetComponent<Camera>();
        var rigGo = new GameObject("sky test rig");
        var rig = rigGo.AddComponent<StationViewRig>();
        // Odd dimensions place pixel (32, 32) at exact optical-axis NDC (0, 0).
        var rt = new RenderTexture(65, 65, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(65, 65, TextureFormat.RGBA32, false);
        var saved = Snapshot();
        try {
            StationRenderRig.Apply(camera);
            rig.SetSimTime(12 * 3600.0);
            rig.Configure(camera, new Bounds(Vector3.zero, new Vector3(40f, 40f, 15f)),
                StationLevelGrid.FromDocument(0, 5, new[] { -10, -5, 0 }), -10);

            // Normal editor mode: solid void clear and void linear fog.
            Assert.AreEqual(CameraClearFlags.SolidColor, camera.clearFlags);
            Assert.AreEqual(StationRenderRig.VoidColor.r, camera.backgroundColor.r, 1e-4f);
            Assert.AreEqual(StationRenderRig.VoidColor.linear.g, RenderSettings.fogColor.g, 1e-4f);
            Assert.IsFalse(rig.Sky.Shown);

            // Enable Hide UI at noon (intensity = 1.0).
            Assert.IsTrue(rig.Execute("{\"type\":\"view.set\",\"payload\":{\"key\":\"hideUi\",\"value\":true}}", out _));
            Assert.IsTrue(rig.Sky.Shown);
            Assert.AreEqual(1f, rig.Sky.AppliedIntensity, 1e-5f);
            Assert.AreEqual(CameraClearFlags.Skybox, camera.clearFlags);
            var skybox = camera.GetComponent<Skybox>();
            Assert.IsNotNull(skybox);
            Assert.IsTrue(skybox.enabled);
            Assert.IsNotNull(skybox.material);
            Assert.AreEqual(StationSkySystem.ShaderName, skybox.material.shader.name);
            Assert.IsTrue(skybox.material.shader.isSupported);
            Assert.AreEqual(0f, RenderSettings.reflectionIntensity, 1e-4f, "skybox must never leak reflections");

            // Linear fog colour at noon equals HorizonLinear * 1.0.
            var fogLinearNoon = QualitySettings.activeColorSpace == ColorSpace.Linear
                ? RenderSettings.fogColor.linear
                : RenderSettings.fogColor;
            Assert.AreEqual(StationSkySystem.HorizonLinear.r, fogLinearNoon.r, 2e-3f);
            Assert.AreEqual(StationSkySystem.HorizonLinear.g, fogLinearNoon.g, 2e-3f);
            Assert.AreEqual(StationSkySystem.HorizonLinear.b, fogLinearNoon.b, 2e-3f);

            // Render actual GPU frames looking at zenith, nadir, and horizon (perspective + orthographic).
            camera.cullingMask = 0;
            var zenithNoon = RenderCenterPixel(camera, rt, readback, Vector3.up, Vector3.forward, orthographic: false);
            AssertColor32Near(StationSkySystem.ZenithSrgb, zenithNoon, 3, "noon zenith skybox");

            var nadirNoon = RenderCenterPixel(camera, rt, readback, Vector3.down, Vector3.forward, orthographic: false);
            AssertColor32Near(StationSkySystem.BelowSrgb, nadirNoon, 3, "noon nadir skybox");

            var horizonNoon = RenderCenterPixel(camera, rt, readback, Vector3.right, Vector3.up, orthographic: false);
            AssertColor32Near(StationSkySystem.HorizonSrgb, horizonNoon, 4, "noon horizon skybox");

            var orthoHorizon = RenderCenterPixel(camera, rt, readback, Vector3.forward, Vector3.up, orthographic: true);
            AssertColor32Near(StationSkySystem.HorizonSrgb, orthoHorizon, 4, "orthographic horizon skybox");

            // Verify upper-hemisphere cloud field & GPU cubemap face alignment across azimuths.
            int minUpperRed = 255;
            int maxUpperRed = 0;
            for (int i = 0; i < 24; i++) {
                float angle = (Mathf.PI * 2f * i) / 24f;
                var upperDir = new Vector3(Mathf.Cos(angle) * 0.92f, 0.39f, Mathf.Sin(angle) * 0.92f).normalized;
                var expectedUpper = StationSkySystem.EvaluateWorldDirectionSrgb(upperDir);
                var renderedUpper = RenderCenterPixel(camera, rt, readback, upperDir, Vector3.up, orthographic: false);
                AssertColor32Near(expectedUpper, renderedUpper, 4, "upper hemisphere azimuth " + i);
                if (renderedUpper.r < minUpperRed) minUpperRed = renderedUpper.r;
                if (renderedUpper.r > maxUpperRed) maxUpperRed = renderedUpper.r;
            }
            Assert.Greater(maxUpperRed - minUpperRed, 25, "upper hemisphere must contain procedural white clouds over blue sky");

            // Seek to night (02:00 -> intensity = 0.015): sky and horizon fog dim together.
            rig.SetSimTime(2 * 3600.0);
            Assert.AreEqual(StationSkySystem.MinSkyIntensity, rig.Sky.AppliedIntensity, 1e-5f);
            var fogLinearNight = QualitySettings.activeColorSpace == ColorSpace.Linear
                ? RenderSettings.fogColor.linear
                : RenderSettings.fogColor;
            Assert.AreEqual(StationSkySystem.HorizonLinear.g * StationSkySystem.MinSkyIntensity, fogLinearNight.g, 2e-3f);
            var horizonNight = RenderCenterPixel(camera, rt, readback, Vector3.right, Vector3.up, orthographic: false);
            Assert.Less(horizonNight.g, 45, "night skybox must dim to 0.015 linear intensity");

            // Turning Hide UI off restores the solid void background and void fog.
            Assert.IsTrue(rig.Execute("{\"type\":\"view.set\",\"payload\":{\"key\":\"hideUi\",\"value\":false}}", out _));
            Assert.IsFalse(rig.Sky.Shown);
            Assert.AreEqual(CameraClearFlags.SolidColor, camera.clearFlags);
            Assert.IsFalse(skybox.enabled);
            Assert.AreEqual(StationRenderRig.VoidColor.r, camera.backgroundColor.r, 1e-4f);
            Assert.AreEqual(StationRenderRig.VoidColor.linear.g, RenderSettings.fogColor.g, 1e-4f);
        } finally {
            Restore(saved);
            rt.Release();
            Object.DestroyImmediate(rt);
            Object.DestroyImmediate(readback);
            Object.DestroyImmediate(rigGo);
            Object.DestroyImmediate(camGo);
            foreach (var light in new[] { Find(StationRenderRig.KeyLightName), Find(StationRenderRig.FillLightName) }) {
                if (light) Object.DestroyImmediate(light.gameObject);
            }
        }
    }

    [TestCase("cbd")]
    [TestCase("apartments")]
    [TestCase("trees")]
    public void HideUiPanoramaRendersWithContinuousDayAndNightGrade(string style) {
        var go = new GameObject("panorama test camera", typeof(Camera));
        var camera = go.GetComponent<Camera>();
        camera.cullingMask = 0;
        var rt = new RenderTexture(33, 33, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var readback = new Texture2D(33, 33, TextureFormat.RGBA32, false);
        var saved = Snapshot();
        try {
            using var sky = new StationSkySystem();
            sky.SetStyle(style);
            sky.SetSimTime(12 * 3600);
            sky.Update(camera, true);
            var material = go.GetComponent<Skybox>().material;
            Assert.IsTrue(material.shader.isSupported);
            Assert.IsFalse(material.HasProperty("_Panorama"));
            Assert.IsNotNull(material.GetTexture("_SkyMap"));
            Assert.AreEqual(440f, RenderSettings.fogEndDistance);

            var direction = new Vector3(1f, 0.22f, 0.2f);
            var day = RenderCenterPixel(camera, rt, readback, direction, Vector3.up, orthographic: false);
            // A ray that reaches the 440 m backdrop below 0 m must see only haze,
            // whether the edited view is above or below street level.
            var belowA = RenderCenterPixel(camera, rt, readback, new Vector3(1, -0.26f, 0), Vector3.up, false, 100, sky);
            AssertColor32Near(belowA, readback.GetPixel(2, rt.height / 2), 3, "grade stays straight on the left");
            AssertColor32Near(belowA, readback.GetPixel(rt.width - 3, rt.height / 2), 3, "grade stays straight on the right");
            var belowB = RenderCenterPixel(camera, rt, readback, new Vector3(1, 0.088f, 0), Vector3.up, false, -100, sky);
            AssertColor32Near(belowA, belowB, 3, "world grade is independent of camera height");
            var orthoBelow = RenderCenterPixel(camera, rt, readback, Vector3.right, Vector3.up, true, -100, sky);
            Assert.AreEqual(CameraClearFlags.SolidColor, camera.clearFlags, "an orthographic view wholly below grade skips the panorama pass");
            AssertColor32Near(belowA, orthoBelow, 6, "separate render paths clear to the same haze");
            var empty = new StationDocument("ground", "", "guangzhou", 1, 0, 5, default,
                null, null, null, 0, 0, StationSource.None, "", "");
            sky.SetGroundWindow(new StationIndex(empty));
            sky.ExtendGround = true;
            var streetView = new Vector3(.22f, style=="trees" ? .045f : .23f, 1);
            var backdrop = RenderCenterPixel(camera, rt, readback, streetView, Vector3.up, false, 3, sky);
            camera.cullingMask = 1;
            var street = RenderCenterPixel(camera, rt, readback, streetView, Vector3.up, false, 3, sky);
            if (style == "trees") {
                Assert.Greater(Mathf.Abs(street.b - backdrop.b),10,"forest occludes the sky");
                Assert.IsTrue(Resources.FindObjectsOfTypeAll<MeshFilter>().Any(f =>
                    f.name=="Backdrop block" && f.sharedMesh.name=="Forest tile"));
            }
            else {
                Assert.IsTrue(Resources.Load<Shader>("StationCityBlocks").isSupported);
                Assert.Greater(Mathf.Abs(street.b - backdrop.b), 10, "shop houses occlude the skyline");
                Assert.Less(street.r, 250, "the building shader rendered without an error material");
            }
            camera.cullingMask = 0;
            var outside = RenderCenterPixel(camera, rt, readback, new Vector3(1, -0.8f, 0), Vector3.up, false, 30, sky);
            Assert.Greater(belowA.b, outside.b + 15, "the extension fills the exposed plane outside the built window");
            var inside = RenderCenterPixel(camera, rt, readback, new Vector3(1, -1, 0), Vector3.up, false, 6, sky);
            AssertColor32Near(belowA, inside, 3, "openings inside the ground window still see the backdrop");
            var far = RenderCenterPixel(camera, rt, readback, new Vector3(Mathf.Sqrt(440f * 440f - 29f * 29f), -29f, 0), Vector3.up, false, 30, sky);
            AssertColor32Near(belowA, far, 3, "the distant extension meets the panorama haze");
            sky.ExtendGround = false;
            var aboveA = RenderCenterPixel(camera, rt, readback, new Vector3(1, -0.010f, 0), Vector3.up, false, 100, sky);
            var aboveB = RenderCenterPixel(camera, rt, readback, new Vector3(1, 0.47f, 0), Vector3.up, false, -100, sky);
            AssertColor32Near(aboveA, aboveB, 8, "the same world elevation samples the same artwork");
            Assert.AreEqual(CameraClearFlags.Skybox, camera.clearFlags, "above grade keeps the panoramic pass active");
            sky.SetSimTime(17.75 * 3600);
            sky.Update(camera, true);
            Assert.Greater(material.GetVector("_PanoramaLighting").y, 0.9f);
            Assert.AreEqual(-1f, material.GetVector("_PanoramaLighting").z);

            sky.SetSimTime(2 * 3600);
            sky.Update(camera, true);
            var night = RenderCenterPixel(camera, rt, readback, direction, Vector3.up, orthographic: false);
            Assert.IsNotNull(material.GetTexture("_SkyMap"));
            Assert.Greater(day.g, night.g + 30);
            Assert.AreEqual(1f, material.GetVector("_PanoramaLighting").w);
        } finally {
            Restore(saved);
            rt.Release();
            Object.DestroyImmediate(rt);
            Object.DestroyImmediate(readback);
            Object.DestroyImmediate(go);
        }
    }

    // Same single-cell fixture and triangle totals as game/test/sky.test.mjs.
    [TestCase("cbd",334522,159868,30274)]
    [TestCase("apartments",295404,152008,28634)]
    [TestCase("trees",312536,214760,90344)]
    public void HideUiPanoramaSwitchesDetailWithoutMovingTheCity(string style,int highCount,int balancedCount,int lowCount) {
        var go = new GameObject("city tier test", typeof(Camera));
        var camera = go.GetComponent<Camera>();
        var saved = Snapshot();
        var original = ModelDetailTiers.Active;
        try {
            using var sky = new StationSkySystem { ExtendGround = true };
            sky.SetStyle(style);
            sky.SetGroundWindow(new StationIndex(new StationDocument("test","","guangzhou",1,0,5,default,
                new[] {new StationCellRecord(14,7,0,"block","void",null,null,null,null,"{}")},
                new StationModuleRecord[0],null,0,0,StationSource.None,"","")));
            camera.transform.position = new Vector3(0,180,0);
            (long indices, int count, int apron) Measure(ModelDetailTier tier) {
                ModelDetailTiers.Active = tier;
                sky.Update(camera,true);
                var all = Resources.FindObjectsOfTypeAll<MeshFilter>();
                var blocks = all.Where(f => f.name == "Backdrop block").ToArray();
                var buildings = blocks.Select(f => f.sharedMesh.name).Where(n=>n.StartsWith("building-")).Distinct();
                var expected = style=="trees" ? new string[0] : style=="cbd"
                    ? new[] {"apartments","qilou","village","store","shopfront","mall","office","residence"}
                    : new[] {"apartments","qilou","village","store","shopfront"};
                CollectionAssert.AreEquivalent(expected.Select(v=>"building-"+v),buildings,style);
                return (blocks.Sum(f => (long)f.sharedMesh.GetIndexCount(0)), blocks.Length,
                    all.Single(f => f.name == "Station frontage").sharedMesh.vertexCount);
            }
            var high = Measure(ModelDetailTier.High);
            var medium = Measure(ModelDetailTier.Balanced);
            var low = Measure(ModelDetailTier.Low);
            Assert.AreEqual(highCount*3,high.indices);
            Assert.AreEqual(balancedCount*3,medium.indices);
            Assert.AreEqual(lowCount*3,low.indices);
            Assert.Greater(high.apron, medium.apron);
            Assert.Greater(medium.apron, low.apron);
            Assert.AreEqual(high.count,medium.count);
            Assert.AreEqual(high.count,low.count);
            Assert.AreEqual(high,Measure(ModelDetailTier.High));
            var apron = Resources.FindObjectsOfTypeAll<MeshFilter>().Single(m=>m.name=="Station frontage");
            camera.transform.position = new Vector3(0,180,0);
            sky.Update(camera,true);
            var distant = apron.sharedMesh.triangles;
            camera.transform.position = new Vector3(14,3,7);
            sky.Update(camera,true);
            var children = apron.GetComponentsInChildren<Transform>();
            Assert.IsTrue(children.Any(t=>t.name=="Frontage BenchWood2"));
            Assert.IsTrue(children.Any(t=>t.name=="Frontage Grass"));
            Assert.IsTrue(children.Any(t=>t.name=="Frontage TreeBush"));
            var vergeName = style=="trees" ? "Forest tile" : "City verge";
            var verge = Resources.FindObjectsOfTypeAll<MeshFilter>().Where(f =>
                f.name=="Backdrop block" && f.sharedMesh.name==vergeName)
                .SelectMany(f=>f.GetComponentsInChildren<Transform>()).ToArray();
            Assert.IsTrue(verge.Any(t=>t.name.StartsWith("Frontage Tree")),style);
            if (style!="trees") Assert.IsTrue(verge.Any(t=>t.name=="Frontage Grass"),style);
            Assert.IsTrue(children.Any(t=>t.name.StartsWith("Frontage Tree")));
            Assert.IsFalse(apron.GetComponentsInChildren<Collider>().Any(c=>c.enabled));
            var propRenderers = apron.GetComponentsInChildren<Renderer>(true)
                .Where(r => r.gameObject != apron.gameObject).ToArray();
            Assert.IsNotEmpty(propRenderers);
            foreach (var r in propRenderers) {
                foreach (var mat in r.sharedMaterials) {
                    Assert.IsNotNull(mat, r.name);
                    Assert.IsTrue(mat.HasProperty("_BackdropHaze"), r.name + " uses backdrop-haze shader");
                    Assert.AreEqual(1f, mat.GetFloat("_BackdropHaze"), 1e-4f, r.name + " enables backdrop haze");
                }
            }
            CollectionAssert.AreEqual(distant,apron.sharedMesh.triangles);
            foreach (bool ortho in new[] {false,true}) {
                camera.orthographic = ortho;
                camera.transform.position = new Vector3(0,180,0);
                sky.Update(camera,true);
                Assert.IsTrue(children.Concat(verge).All(t=>t.gameObject.activeInHierarchy),style);
                camera.transform.position = new Vector3(0,-14,0);
                sky.Update(camera,true);
                Assert.IsFalse(apron.gameObject.activeInHierarchy);
                Assert.IsFalse(Resources.FindObjectsOfTypeAll<MeshFilter>().Any(f=>
                    f.name=="Backdrop block" && f.gameObject.activeInHierarchy),style);
                camera.transform.position = new Vector3(14,3,7);
                sky.Update(camera,true);
                Assert.IsTrue(apron.gameObject.activeInHierarchy);
                Assert.IsTrue(verge.All(t=>t.gameObject.activeInHierarchy),style);
            }
        } finally {
            ModelDetailTiers.Active = original;
            Restore(saved);
            Object.DestroyImmediate(go);
        }
    }

    [Test]
    public void HideUiPanoramaFrontageRebuildsForConstructionInsideTheSameWindow() {
        var go = new GameObject("street test", typeof(Camera));
        var camera = go.GetComponent<Camera>();
        var saved = Snapshot();
        var road = new StationModuleRecord("r","road",-10,-3,0,3,20,6,1,false,null,null,null,"{}",null);
        StationIndex Index(int y) => new StationIndex(new StationDocument("test","","guangzhou",1,0,5,default,
            new[] {
                new StationCellRecord(14,y,0,"block","void",null,null,null,null,"{}"),
                new StationCellRecord(14,7,0,"block","void",null,null,null,null,"{}"),
                new StationCellRecord(120,0,-12,"block","solid",null,null,null,null,"{}")
            },new[]{road},null,0,0,StationSource.None,"",""));
        MeshFilter Frontage() => Resources.FindObjectsOfTypeAll<MeshFilter>()
            .Single(f => f.name == "Station frontage" && f.gameObject.activeSelf);
        try {
            using var sky = new StationSkySystem { ExtendGround = true };
            sky.SetStyle("apartments");
            camera.transform.position = Vector3.up*3;
            sky.SetGroundWindow(Index(5));
            sky.Update(camera,true);
            var mesh = Frontage().sharedMesh;
            int count = mesh.vertexCount;
            Assert.Less(mesh.bounds.max.x,32, "underground works do not push the city away");
            sky.Update(camera,true);
            Assert.AreSame(mesh,Frontage().sharedMesh);
            sky.SetGroundWindow(Index(0));
            sky.Update(camera,true);
            Assert.AreNotEqual(count,Frontage().sharedMesh.vertexCount,"the hole interrupts the east road");
            sky.SetGroundWindow(Index(5));
            sky.Update(camera,true);
            Assert.AreEqual(count,Frontage().sharedMesh.vertexCount);
            var frontage = Frontage();
            Assert.IsNull(frontage.GetComponent<Collider>());
            sky.Update(camera,false);
            Assert.IsFalse(frontage.gameObject.activeSelf);
        } finally {
            Restore(saved);
            Object.DestroyImmediate(go);
        }
    }

    [TestCase("cbd")]
    [TestCase("apartments")]
    [TestCase("trees")]
    public void HideUiPanoramaExtendsGroundAndBridgeTracksAndClearsCorridorBuildings(string style) {
        var go = new GameObject("track backdrop test", typeof(Camera));
        var camera = go.GetComponent<Camera>();
        var saved = Snapshot();
        var original = ModelDetailTiers.Active;
        static StationModuleRecord Track(string id, int x, int y, int z, int rot, int w, int d,
            string power, string catStyle, string bed, string railing, string stopper) {
            var cfg = new ModuleConfig(new System.Collections.Generic.Dictionary<string, string> {
                ["line"] = "1",
                ["power"] = power,
                ["catenaryStyle"] = catStyle,
                ["bridge"] = "true",
                ["trackBed"] = bed,
                ["bridgeRailing"] = railing,
                ["bridgeStopper"] = stopper,
            });
            var facts = new ModuleFacts {
                Id = id, Type = "track", X = x, Y = y, Z = z, Rotation = rot, Width = w, Depth = d, Config = cfg,
            };
            return new StationModuleRecord(id, "track", x, y, z, rot, w, d, 1, false, null, null, null, "{}", facts);
        }
        var groundTrack = Track("gt", 0, 0, 1, 1, 20, 3, "catenary", "gantry", "ballast", "none", "start");
        var bridgeTrack = Track("bt", 12, 6, 11, 0, 16, 3, "third-rail", "gantry", "concrete", "sound-barrier-half", "start");
        var underRoad = new StationModuleRecord("ur", "road", 29, 4, 0, 2, 6, 10, 1, false, null, null, null, "{}", null);
        var cells = new[] {
            new StationCellRecord(0, 20, 0, "block", "solid", null, new[] { "painted-ground" }, null, null, "{}"),
            new StationCellRecord(0, 21, 0, "block", "solid", null, new[] { "painted-ground" }, null, null, "{}"),
        };
        StationIndex MakeIndex(params StationModuleRecord[] mods) => new StationIndex(new StationDocument(
            "test", "", "guangzhou", 1, 0, 5, default, cells, mods, null, 0, 0, StationSource.None, "", ""));
        try {
            ModelDetailTiers.Active = ModelDetailTier.High;
            using var sky = new StationSkySystem { ExtendGround = true };
            sky.SetStyle(style);
            camera.transform.SetPositionAndRotation(new Vector3(0, 18, -40), Quaternion.LookRotation(new Vector3(0.2f, -0.3f, 1f), Vector3.up));
            sky.SetGroundWindow(MakeIndex(groundTrack, bridgeTrack, underRoad));
            sky.Update(camera, true);

            var tracks = Resources.FindObjectsOfTypeAll<MeshFilter>()
                .Where(f => f.name == "Backdrop tracks" && f.gameObject.activeInHierarchy).ToArray();
            Assert.AreEqual(2, tracks.Length, style + ": north ground track and east bridge track both extend");
            foreach (var tf in tracks) {
                Assert.IsNull(tf.GetComponent<Collider>(), style + ": backdrop tracks are non-pickable");
                Assert.Greater(tf.sharedMesh.bounds.max.z, 400f, style + ": extended track reaches the horizon");
            }
            Assert.IsTrue(tracks.Any(tf => tf.sharedMesh.bounds.max.y > 11f && tf.transform.forward.x > .99f),
                style + ": elevated bridge extends east at viaduct height");

            if (style != "trees") {
                foreach (var shopGroup in Resources.FindObjectsOfTypeAll<Transform>().Where(t => t.name == "Panorama shops" && t.gameObject.activeInHierarchy)) {
                    foreach (var mr in shopGroup.GetComponentsInChildren<MeshRenderer>()) {
                        var b = mr.bounds;
                        if (b.min.z > 20f) {
                            Assert.IsTrue(b.max.x <= -2f || b.min.x >= 1f, style + ": north shop clears ground track corridor");
                        }
                        if (b.min.x > 35f) {
                            Assert.IsTrue(b.max.z <= 5.5f || b.min.z >= 9.5f, style + ": east shop clears bridge track corridor");
                        }
                    }
                }
            }

            // Track meshes run along local +Z. Switching the cap moves the clearance corridor west.
            var cappedBridge = Track("bt", 12, 6, 11, 0, 16, 3, "third-rail", "gantry", "concrete", "sound-barrier-half", "end");
            sky.SetGroundWindow(MakeIndex(groundTrack, cappedBridge, underRoad));
            sky.Update(camera, true);
            var afterCap = Resources.FindObjectsOfTypeAll<MeshFilter>()
                .Where(f => f.name == "Backdrop tracks" && f.gameObject.activeInHierarchy).ToArray();
            Assert.IsFalse(afterCap.Any(tf => tf.transform.forward.x > .99f),
                style + ": capping east bridge end stops east extension");
            Assert.IsTrue(afterCap.Any(tf => tf.sharedMesh.bounds.max.y > 11f && tf.transform.forward.x < -.99f),
                style + ": uncapped west bridge end opens a west extension");
        } finally {
            ModelDetailTiers.Active = original;
            Restore(saved);
            Object.DestroyImmediate(go);
        }
    }

    static Color32 RenderCenterPixel(Camera camera, RenderTexture rt, Texture2D readback,
        Vector3 forward, Vector3 up, bool orthographic, float cameraHeight = 0f, StationSkySystem sky = null) {
        camera.orthographic = orthographic;
        camera.fieldOfView = 30f;
        camera.orthographicSize = 10f;
        camera.transform.SetPositionAndRotation(new Vector3(0f, cameraHeight, 0f), Quaternion.LookRotation(forward, up));
        var prevTarget = camera.targetTexture;
        var prevActive = RenderTexture.active;
        try {
            camera.targetTexture = rt;
            sky?.Update(camera, true);
            camera.Render();
            RenderTexture.active = rt;
            readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0, false);
            readback.Apply(false, false);
            return readback.GetPixel(rt.width / 2, rt.height / 2);
        } finally {
            camera.targetTexture = prevTarget;
            RenderTexture.active = prevActive;
        }
    }

    static void AssertColor32Near(Color32 expected, Color32 actual, int tolerance, string label) {
        Assert.LessOrEqual(Mathf.Abs(expected.r - actual.r), tolerance, label + " R (" + actual + " vs " + expected + ")");
        Assert.LessOrEqual(Mathf.Abs(expected.g - actual.g), tolerance, label + " G (" + actual + " vs " + expected + ")");
        Assert.LessOrEqual(Mathf.Abs(expected.b - actual.b), tolerance, label + " B (" + actual + " vs " + expected + ")");
    }

    /* ----------------------------------------------------------------- utilities */

    static Light Find(string name) {
        foreach (var light in Object.FindObjectsByType<Light>(FindObjectsInactive.Include)) {
            if (light.name == name) return light;
        }
        return null;
    }

    static void AssertVector(Vector3 expected, Vector3 actual, string message) {
        expected.Normalize();
        Assert.AreEqual(expected.x, actual.x, 2e-3f, message + " x");
        Assert.AreEqual(expected.y, actual.y, 2e-3f, message + " y");
        Assert.AreEqual(expected.z, actual.z, 2e-3f, message + " z");
    }

    struct RenderState {
        public AmbientMode AmbientMode;
        public Color AmbientLight, AmbientSky, AmbientEquator, AmbientGround;
        public float AmbientIntensity;
        public bool Fog;
        public FogMode FogMode;
        public Color FogColor;
        public float FogStart, FogEnd, ReflectionIntensity;
        public Light Sun;
    }

    static RenderState Snapshot() => new RenderState {
        AmbientMode = RenderSettings.ambientMode,
        AmbientLight = RenderSettings.ambientLight,
        AmbientSky = RenderSettings.ambientSkyColor,
        AmbientEquator = RenderSettings.ambientEquatorColor,
        AmbientGround = RenderSettings.ambientGroundColor,
        AmbientIntensity = RenderSettings.ambientIntensity,
        Fog = RenderSettings.fog,
        FogMode = RenderSettings.fogMode,
        FogColor = RenderSettings.fogColor,
        FogStart = RenderSettings.fogStartDistance,
        FogEnd = RenderSettings.fogEndDistance,
        ReflectionIntensity = RenderSettings.reflectionIntensity,
        Sun = RenderSettings.sun,
    };

    static void Restore(RenderState state) {
        RenderSettings.ambientMode = state.AmbientMode;
        RenderSettings.ambientLight = state.AmbientLight;
        RenderSettings.ambientSkyColor = state.AmbientSky;
        RenderSettings.ambientEquatorColor = state.AmbientEquator;
        RenderSettings.ambientGroundColor = state.AmbientGround;
        RenderSettings.ambientIntensity = state.AmbientIntensity;
        RenderSettings.fog = state.Fog;
        RenderSettings.fogMode = state.FogMode;
        RenderSettings.fogColor = state.FogColor;
        RenderSettings.fogStartDistance = state.FogStart;
        RenderSettings.fogEndDistance = state.FogEnd;
        RenderSettings.reflectionIntensity = state.ReflectionIntensity;
        RenderSettings.sun = state.Sun;
    }
}
