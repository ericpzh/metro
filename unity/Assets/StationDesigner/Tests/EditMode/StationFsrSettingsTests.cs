using System.Reflection;
using Metro.App;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.Tests {
    public sealed class StationFsrSettingsTests {
        [Test]
        public void FsrPresetsMatchPublishedScaleRatiosAndValidateModes() {
            Assert.That(StationFsrUpscaler.ScaleFor("native"), Is.EqualTo(1f).Within(1e-6f));
            Assert.That(StationFsrUpscaler.ScaleFor("ultra"), Is.EqualTo(1f / 1.3f).Within(1e-6f));
            Assert.That(StationFsrUpscaler.ScaleFor("quality"), Is.EqualTo(1f / 1.5f).Within(1e-6f));
            Assert.That(StationFsrUpscaler.ScaleFor("balanced"), Is.EqualTo(1f / 1.7f).Within(1e-6f));
            Assert.That(StationFsrUpscaler.ScaleFor("performance"), Is.EqualTo(0.5f).Within(1e-6f));

            foreach (var valid in new[] { "native", "ultra", "quality", "balanced", "performance" }) {
                Assert.That(StationFsrUpscaler.IsValidMode(valid), Is.True, valid);
            }
            Assert.That(StationFsrUpscaler.IsValidMode("invalid"), Is.False);
            Assert.That(StationFsrUpscaler.IsValidMode(null), Is.False);
            Assert.That(StationFsrUpscaler.BackendFor("native"), Is.EqualTo("off"));
            Assert.That(StationFsrUpscaler.BackendFor("quality"), Is.EqualTo(StationFsrUpscaler.UsesNativeUrpFsr ? "urp-fsr1" : "webgl-fsr1"));
        }

        [Test]
        public void WebGlFsrShaderLoadsFromResourcesWithBothPasses() {
            var shader = Resources.Load<Shader>(StationFsrUpscaler.ShaderResourceName);
            Assert.That(shader, Is.Not.Null, "Resources/StationFsr1.shader must be present for WebGL 2 FSR 1.0");
            Assert.That(shader.passCount, Is.EqualTo(2), "StationFsr1 needs EASU and RCAS passes");
        }

        [Test]
        public void AntiAliasingPresetsValidateModesAndConfigureCameraAndPipeline() {
            foreach (var valid in new[] { "off", "fxaa", "smaa", "msaa2", "msaa4" }) {
                Assert.That(StationAntiAliasing.IsValidMode(valid), Is.True, valid);
            }
            Assert.That(StationAntiAliasing.IsValidMode("msaa16"), Is.False);
            Assert.That(StationAntiAliasing.IsValidMode(null), Is.False);
            Assert.That(StationAntiAliasing.MsaaSamplesFor("off"), Is.EqualTo(1));
            Assert.That(StationAntiAliasing.MsaaSamplesFor("fxaa"), Is.EqualTo(1));
            Assert.That(StationAntiAliasing.MsaaSamplesFor("smaa"), Is.EqualTo(1));
            Assert.That(StationAntiAliasing.MsaaSamplesFor("msaa2"), Is.EqualTo(2));
            Assert.That(StationAntiAliasing.MsaaSamplesFor("msaa4"), Is.EqualTo(4));

            string prevMode = StationAntiAliasing.ActiveMode;
            var camGo = new GameObject("AaTestCam");
            var cam = camGo.AddComponent<Camera>();
            try {
                StationAntiAliasing.Apply("fxaa");
                StationAntiAliasing.ApplyToCamera(cam);
                StationAntiAliasing.ReadCameraPostAaState(cam, out bool pp, out string mode, out _);
                Assert.That(pp, Is.True);
                Assert.That(mode, Is.EqualTo("FastApproximateAntialiasing"));

                StationAntiAliasing.Apply("smaa");
                StationAntiAliasing.ApplyToCamera(cam);
                StationAntiAliasing.ReadCameraPostAaState(cam, out pp, out mode, out string quality);
                Assert.That(pp, Is.True);
                Assert.That(mode, Is.EqualTo("SubpixelMorphologicalAntiAliasing"));
                Assert.That(quality, Is.EqualTo("High"));

                StationAntiAliasing.Apply("msaa4");
                StationAntiAliasing.ApplyToCamera(cam);
                StationAntiAliasing.ReadCameraPostAaState(cam, out pp, out mode, out _);
                Assert.That(pp, Is.False);
                Assert.That(mode, Is.EqualTo("None"));

                StationAntiAliasing.Apply("off");
                StationAntiAliasing.ApplyToCamera(cam);
                StationAntiAliasing.ReadCameraPostAaState(cam, out pp, out mode, out _);
                Assert.That(pp, Is.False);
                Assert.That(mode, Is.EqualTo("None"));
            } finally {
                Object.DestroyImmediate(camGo);
                StationAntiAliasing.Apply(prevMode);
            }
        }

        [Test]
        public void GraphicsCommandsUpdateProfileUpscalingAndAntiAliasingIndependentlyAndTogether() {
            var ctor = typeof(StationGraphicsSettings).GetConstructor(BindingFlags.Instance | BindingFlags.NonPublic, null, System.Type.EmptyTypes, null);
            Assert.That(ctor, Is.Not.Null);
            var settings = (StationGraphicsSettings)ctor.Invoke(null);
            var initial = settings.BuildPayload(null, null);
            string origProfile = (string)initial["profile"];
            string origUpscaling = (string)initial["upscaling"];
            string origAa = (string)initial["antialiasing"];
            try {
                var setUpscaling = new JObject { ["upscaling"] = "quality" };
                Assert.That(settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = setUpscaling }, setUpscaling, out var code, out _), Is.True, code);
                Assert.That((string)setUpscaling["upscaling"], Is.EqualTo("quality"));
                Assert.That((string)setUpscaling["profile"], Is.EqualTo(origProfile));
                Assert.That((string)setUpscaling["antialiasing"], Is.EqualTo(origAa));
                Assert.That((float)setUpscaling["renderScale"], Is.EqualTo(1f / 1.5f).Within(1e-5f));

                var setAa = new JObject { ["antialiasing"] = "smaa" };
                Assert.That(settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = setAa }, setAa, out code, out _), Is.True, code);
                Assert.That((string)setAa["antialiasing"], Is.EqualTo("smaa"));
                Assert.That((int)setAa["msaaSamples"], Is.EqualTo(1));
                Assert.That((string)setAa["upscaling"], Is.EqualTo("quality"));

                var setAll = new JObject { ["profile"] = "low", ["upscaling"] = "performance", ["antialiasing"] = "msaa2" };
                Assert.That(settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = setAll }, setAll, out code, out _), Is.True, code);
                Assert.That((string)setAll["profile"], Is.EqualTo("low"));
                Assert.That((string)setAll["upscaling"], Is.EqualTo("performance"));
                Assert.That((string)setAll["antialiasing"], Is.EqualTo("msaa2"));
                Assert.That((int)setAll["msaaSamples"], Is.EqualTo(2));
                Assert.That((float)setAll["renderScale"], Is.EqualTo(0.5f).Within(1e-5f));

                var invalid = new JObject { ["upscaling"] = "turbo" };
                Assert.That(settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = invalid }, invalid, out code, out _), Is.False);
                Assert.That(code, Is.EqualTo("invalid-upscaling-mode"));

                var invalidAa = new JObject { ["antialiasing"] = "taa" };
                Assert.That(settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = invalidAa }, invalidAa, out code, out _), Is.False);
                Assert.That(code, Is.EqualTo("invalid-antialiasing-mode"));
            } finally {
                var restore = new JObject { ["profile"] = origProfile, ["upscaling"] = origUpscaling, ["antialiasing"] = origAa };
                settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = restore }, restore, out _, out _);
                StationFsrUpscaler.ReleaseResources();
            }
        }
    }
}
