using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;

namespace Metro.App {
    /// <summary>
    /// Runtime anti-aliasing controller for Station Designer (Unity 6 URP).
    ///
    /// Supported modes:
    /// - <c>auto</c>: selects a concrete mode from <see cref="StationHardwareProfile"/>.
    /// - <c>off</c>: disables MSAA and camera post-process AA.
    /// - <c>fxaa</c>: URP built-in Fast Approximate Anti-aliasing on game cameras.
    /// - <c>smaa</c>: URP built-in Subpixel Morphological Anti-aliasing (High) on game cameras.
    /// - <c>msaa2</c>: 2x hardware MSAA on the active URP asset.
    /// - <c>msaa4</c>: 4x hardware MSAA on the active URP asset.
    ///
    /// Offscreen reflection and CCTV capture cameras explicitly opt out of MSAA and
    /// post-processing and are never modified by this controller.
    /// </summary>
    public static class StationAntiAliasing {
        public const string AutoMode = "auto";
        public const string DefaultMode = AutoMode;

        static string configuredMode = DefaultMode;
        static string activeMode = "smaa";
        static int activeMsaaSamples = 1;
        static bool sceneHookInstalled;

        public static string ConfiguredMode => configuredMode;
        public static string ActiveMode => activeMode;
        public static int ActiveMsaaSamples => activeMsaaSamples;

        public static bool IsValidMode(string value) =>
            value == AutoMode || value == "off" || value == "fxaa" || value == "smaa" || value == "msaa2" || value == "msaa4";

        public static string ResolveMode(string mode) {
            if (mode == AutoMode) return StationHardwareProfile.RecommendAntiAliasing();
            return IsValidMode(mode) ? mode : DefaultMode;
        }

        public static int MsaaSamplesFor(string mode) {
            string effective = mode == AutoMode ? StationHardwareProfile.RecommendAntiAliasing() : mode;
            switch (effective) {
                case "msaa2": return 2;
                case "msaa4": return 4;
                default: return 1;
            }
        }

        public static int ClampSupportedMsaa(int requested) {
            if (requested <= 1) return 1;
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) return requested;
            var desc = new RenderTextureDescriptor(64, 64, RenderTextureFormat.Default, 24) {
                msaaSamples = requested,
            };
            int supported = SystemInfo.GetRenderTextureSupportedMSAASampleCount(desc);
            if (supported >= requested) return requested;
            if (requested >= 4 && supported >= 2) return 2;
            return 1;
        }

        public static int EffectiveMsaaSamplesFor(string mode) =>
            ClampSupportedMsaa(MsaaSamplesFor(ResolveMode(mode)));

        public static void Apply(string mode) {
            configuredMode = IsValidMode(mode) ? mode : DefaultMode;
            activeMode = ResolveMode(configuredMode);
            activeMsaaSamples = EffectiveMsaaSamplesFor(activeMode);

            EnsureSceneHook();
            ConfigureUrpAsset(activeMsaaSamples);
            ApplyToAllGameCameras();
        }

        public static void ApplyToCamera(Camera camera) {
            if (!IsEligibleGameCamera(camera)) return;

            bool needsPostAa = activeMode == "fxaa" || activeMode == "smaa";
            if (!needsPostAa) {
                if (camera.TryGetComponent<UniversalAdditionalCameraData>(out var existing)) {
                    existing.antialiasing = AntialiasingMode.None;
                    existing.renderPostProcessing = false;
                }
                return;
            }

            var data = camera.GetUniversalAdditionalCameraData();
            data.renderPostProcessing = true;
            if (activeMode == "fxaa") {
                data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
            } else {
                data.antialiasing = AntialiasingMode.SubpixelMorphologicalAntiAliasing;
                data.antialiasingQuality = AntialiasingQuality.High;
            }
        }

        public static void ReadCameraPostAaState(Camera camera, out bool postProcessing, out string mode, out string quality) {
            postProcessing = false;
            mode = "None";
            quality = "None";
            if (camera == null) return;
            if (!camera.TryGetComponent<UniversalAdditionalCameraData>(out var data)) return;
            postProcessing = data.renderPostProcessing;
            mode = data.antialiasing.ToString();
            quality = data.antialiasingQuality.ToString();
        }

        static void ApplyToAllGameCameras() {
            var cameras = Object.FindObjectsByType<Camera>(FindObjectsInactive.Include);
            for (int i = 0; i < cameras.Length; i++) {
                ApplyToCamera(cameras[i]);
            }
        }

        static bool IsEligibleGameCamera(Camera camera) {
            if (camera == null) return false;
            if (camera.cameraType != CameraType.Game) return false;
            if (camera.cullingMask == 0) return false;
            if (camera.targetTexture != null) return false;
            return true;
        }

        static void ConfigureUrpAsset(int msaaSamples) {
            ApplyToPipelineAsset(QualitySettings.renderPipeline, msaaSamples);
            var current = GraphicsSettings.currentRenderPipeline;
            if (current != null && current != QualitySettings.renderPipeline) {
                ApplyToPipelineAsset(current, msaaSamples);
            }
        }

        static void ApplyToPipelineAsset(RenderPipelineAsset asset, int msaaSamples) {
            if (asset is UniversalRenderPipelineAsset urp) {
                urp.msaaSampleCount = msaaSamples;
            }
        }

        static void EnsureSceneHook() {
            if (sceneHookInstalled) return;
            sceneHookInstalled = true;
            SceneManager.sceneLoaded += OnSceneLoaded;
        }

        static void OnSceneLoaded(Scene scene, LoadSceneMode mode) {
            ConfigureUrpAsset(activeMsaaSamples);
            ApplyToAllGameCameras();
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void ReapplyAfterSceneLoad() {
            ConfigureUrpAsset(activeMsaaSamples);
            ApplyToAllGameCameras();
        }
    }
}
