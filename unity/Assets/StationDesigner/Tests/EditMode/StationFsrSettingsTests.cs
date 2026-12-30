using System.Reflection;
using Metro.App;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.Rendering;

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
            Assert.That(StationFsrUpscaler.BackendFor("quality"), Is.EqualTo("urp-fsr1"));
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
                Assert.That((string)setAll["resolvedProfile"], Is.EqualTo("low"));
                Assert.That(ModelDetailTiers.TryParse((string)setAll["autoProfile"], out _), Is.True);
                Assert.That((string)setAll["upscaling"], Is.EqualTo("performance"));
                Assert.That((string)setAll["antialiasing"], Is.EqualTo("msaa2"));
                Assert.That((string)setAll["resolvedAntialiasing"], Is.EqualTo("msaa2"));
                Assert.That(StationAntiAliasing.IsValidMode((string)setAll["autoAntialiasing"]), Is.True);
                Assert.That((string)setAll["autoAntialiasing"], Is.Not.EqualTo("auto"));
                Assert.That((int)setAll["msaaSamples"], Is.EqualTo(2));
                Assert.That((float)setAll["renderScale"], Is.EqualTo(0.5f).Within(1e-5f));

                var setAuto = new JObject { ["profile"] = "auto", ["antialiasing"] = "auto" };
                Assert.That(settings.TryHandle(new StationCommand { Type = "graphics.set", Payload = setAuto }, setAuto, out code, out _), Is.True, code);
                Assert.That((string)setAuto["profile"], Is.EqualTo("auto"));
                Assert.That(ModelDetailTiers.TryParse((string)setAuto["resolvedProfile"], out _), Is.True);
                Assert.That((string)setAuto["antialiasing"], Is.EqualTo("auto"));
                Assert.That(StationAntiAliasing.IsValidMode((string)setAuto["resolvedAntialiasing"]), Is.True);
                Assert.That((string)setAuto["resolvedAntialiasing"], Is.Not.EqualTo("auto"));

                // CommitProfile preserves "auto" when reloading a concrete resolved tier.
                var commitProfile = typeof(StationGraphicsSettings).GetMethod(
                    "CommitProfile",
                    BindingFlags.Instance | BindingFlags.NonPublic,
                    null,
                    new[] { typeof(string), typeof(ModelDetailTier) },
                    null);
                Assert.That(commitProfile, Is.Not.Null);
                commitProfile.Invoke(settings, new object[] { "auto", ModelDetailTier.Balanced });
                Assert.That(settings.ProfileSetting, Is.EqualTo("auto"));
                Assert.That(ModelDetailTiers.Active, Is.EqualTo(ModelDetailTier.Balanced));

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

        [Test]
        public void HardwareProfileClassifiesCommonDesktopTiersAndAutoModeIsValid() {
            Assert.That(StationAntiAliasing.DefaultMode, Is.EqualTo("auto"));
            Assert.That(StationAntiAliasing.IsValidMode("auto"), Is.True);
            Assert.That(ScriptableObject.CreateInstance<StationModelDetailConfiguration>().DefaultProfile,
                Is.EqualTo(StationModelDetailConfiguration.Profile.Auto));

            var rtx4070 = new StationHardwareSignals("NVIDIA GeForce RTX 4070", "NVIDIA", GraphicsDeviceType.Direct3D12, 12288, 32768, 16, 2560, 1440);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in rtx4070), Is.EqualTo(ModelDetailTier.High));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in rtx4070), Is.EqualTo("msaa4"));

            var rtx3070_4k = new StationHardwareSignals("NVIDIA GeForce RTX 3070", "NVIDIA", GraphicsDeviceType.Direct3D12, 8192, 16384, 12, 3840, 2160);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in rtx3070_4k), Is.EqualTo(ModelDetailTier.High));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in rtx3070_4k), Is.EqualTo("msaa2"));

            var rtx3050_4g = new StationHardwareSignals("NVIDIA GeForce RTX 3050 Laptop GPU", "NVIDIA", GraphicsDeviceType.Direct3D12, 4096, 16384, 12, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in rtx3050_4g), Is.EqualTo(ModelDetailTier.Balanced));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in rtx3050_4g), Is.EqualTo("smaa"));

            // Windows iGPUs often report a small 128-512 MB BIOS carve-out on 16+ GB laptops.
            var irisXeCarveOut = new StationHardwareSignals("Intel(R) Iris(R) Xe Graphics", "Intel", GraphicsDeviceType.Direct3D11, 128, 16384, 8, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in irisXeCarveOut), Is.EqualTo(ModelDetailTier.Balanced));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in irisXeCarveOut), Is.EqualTo("smaa"));

            var radeon780m = new StationHardwareSignals("AMD Radeon 780M Graphics", "AMD", GraphicsDeviceType.Direct3D12, 512, 32768, 16, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in radeon780m), Is.EqualTo(ModelDetailTier.Balanced));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in radeon780m), Is.EqualTo("smaa"));

            var arcIgpu = new StationHardwareSignals("Intel(R) Arc(TM) Graphics", "Intel", GraphicsDeviceType.Direct3D12, 512, 16384, 14, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in arcIgpu), Is.EqualTo(ModelDetailTier.Balanced));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in arcIgpu), Is.EqualTo("smaa"));

            var arcB580 = new StationHardwareSignals("Intel(R) Arc(TM) B580 Graphics", "Intel", GraphicsDeviceType.Direct3D12, 12288, 32768, 16, 2560, 1440);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in arcB580), Is.EqualTo(ModelDetailTier.High));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in arcB580), Is.EqualTo("msaa4"));

            var lowRamIgpu = new StationHardwareSignals("Intel(R) UHD Graphics", "Intel", GraphicsDeviceType.Direct3D11, 128, 8192, 8, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in lowRamIgpu), Is.EqualTo(ModelDetailTier.Low));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in lowRamIgpu), Is.EqualTo("fxaa"));

            var lowMem = new StationHardwareSignals("Unknown GPU", "", GraphicsDeviceType.Direct3D11, 2048, 4096, 4, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in lowMem), Is.EqualTo(ModelDetailTier.Low));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in lowMem), Is.EqualTo("fxaa"));

            var futureDiscrete = new StationHardwareSignals("Future Unlisted GPU 9000", "Other", GraphicsDeviceType.Direct3D12, 0, 16384, 8, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in futureDiscrete), Is.EqualTo(ModelDetailTier.High));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in futureDiscrete), Is.EqualTo("msaa4"));

            // Auto caps at High and never auto-selects the lossless Ultra tier, even on flagship hardware.
            var flagship = new StationHardwareSignals("NVIDIA GeForce RTX 5090", "NVIDIA", GraphicsDeviceType.Direct3D12, 32768, 131072, 32, 3840, 2160);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in flagship), Is.EqualTo(ModelDetailTier.High));
            Assert.That(StationHardwareProfile.RecommendModelDetail(in flagship), Is.Not.EqualTo(ModelDetailTier.Ultra));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in flagship), Is.EqualTo("msaa4"));

            var warp = new StationHardwareSignals("Microsoft Basic Render Driver", "Microsoft", GraphicsDeviceType.Direct3D11, 0, 16384, 8, 1920, 1080);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in warp), Is.EqualTo(ModelDetailTier.Low));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in warp), Is.EqualTo("off"));

            var headless = new StationHardwareSignals("", "", GraphicsDeviceType.Null, 0, 0, 0, 0, 0);
            Assert.That(StationHardwareProfile.RecommendModelDetail(in headless), Is.EqualTo(ModelDetailTier.Balanced));
            Assert.That(StationHardwareProfile.RecommendAntiAliasing(in headless), Is.EqualTo("smaa"));
        }
    }
}
