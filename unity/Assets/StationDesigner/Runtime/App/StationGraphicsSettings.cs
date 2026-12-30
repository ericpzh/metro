using Newtonsoft.Json.Linq;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    public sealed class StationGraphicsSettings : IStationCommandHandler, IStationStateContributor {
        public const string AutoProfile = "auto";
        const string Preference = "metro.graphics.model-detail";
        const string UpscalingPreference = "metro.graphics.upscaling";
        const string AntiAliasingPreference = "metro.graphics.antialiasing";
        const string AnimeTextureMipmapGroup = "AnimePeople";
        string profile;
        string upscaling;
        string antialiasing;
        readonly StationModelDetailConfiguration config;

        internal static StationGraphicsSettings ActiveInstance { get; private set; }
        public string ProfileSetting => profile;
        public ModelDetailTier ActiveTier => ResolveProfile(profile);
        public string AntiAliasingSetting => antialiasing;
        public string ResolvedAntiAliasing => StationAntiAliasing.ResolveMode(antialiasing);

        StationGraphicsSettings() {
            config = StationModelDetailConfiguration.Load();
            string defaultProfile = config.DefaultProfile.ToString().ToLowerInvariant();
            if (!Valid(defaultProfile)) defaultProfile = AutoProfile;
            profile = PlayerPrefs.GetString(Preference, defaultProfile);
            if (!Valid(profile)) profile = AutoProfile;
            upscaling = PlayerPrefs.GetString(UpscalingPreference, "native");
            if (!StationFsrUpscaler.IsValidMode(upscaling)) upscaling = "native";
            antialiasing = PlayerPrefs.GetString(AntiAliasingPreference, StationAntiAliasing.DefaultMode);
            if (!StationAntiAliasing.IsValidMode(antialiasing)) antialiasing = StationAntiAliasing.DefaultMode;
            ActiveInstance = this;
            Apply();
        }

        public string Capability => "graphics";
        public string Key => Capability;
        public JObject BuildPayload(StationDocument document, StationIndex index) =>
            PopulateReplyPayload(new JObject());
        public bool Handles(string type) => type == "graphics.get" || type == "graphics.set";

        internal static ModelDetailTier ResolveProfile(string value) {
            if (value == AutoProfile) return StationHardwareProfile.RecommendModelDetail();
            return ModelDetailTiers.TryParse(value, out var tier) ? tier : ModelDetailTier.High;
        }

        internal bool TryValidateProfileChange(JObject payload, out string requestedProfile, out ModelDetailTier targetTier, out bool profileChanged) {
            requestedProfile = profile;
            targetTier = ActiveTier;
            profileChanged = false;
            if (payload == null) return false;
            bool hasProfile = payload["profile"] != null;
            bool hasUpscaling = payload["upscaling"] != null;
            bool hasAntiAliasing = payload["antialiasing"] != null;
            if (!hasProfile) return false;
            var profileValue = payload["profile"].Type == JTokenType.String ? (string)payload["profile"] : null;
            if (!Valid(profileValue)) return false;
            requestedProfile = profileValue;
            targetTier = ResolveProfile(profileValue);
            if (hasUpscaling) {
                var upValue = payload["upscaling"].Type == JTokenType.String ? (string)payload["upscaling"] : null;
                if (!StationFsrUpscaler.IsValidMode(upValue)) return false;
            }
            if (hasAntiAliasing) {
                var aaValue = payload["antialiasing"].Type == JTokenType.String ? (string)payload["antialiasing"] : null;
                if (!StationAntiAliasing.IsValidMode(aaValue)) return false;
            }
            profileChanged = targetTier != ActiveTier;
            return true;
        }

        internal void ApplyNonProfilePayload(JObject payload) {
            if (payload == null) return;
            bool changed = false;
            if (payload["upscaling"] != null && payload["upscaling"].Type == JTokenType.String) {
                var value = (string)payload["upscaling"];
                if (StationFsrUpscaler.IsValidMode(value) && value != upscaling) {
                    upscaling = value;
                    PlayerPrefs.SetString(UpscalingPreference, upscaling);
                    changed = true;
                }
            }
            if (payload["antialiasing"] != null && payload["antialiasing"].Type == JTokenType.String) {
                var value = (string)payload["antialiasing"];
                if (StationAntiAliasing.IsValidMode(value) && value != antialiasing) {
                    antialiasing = value;
                    PlayerPrefs.SetString(AntiAliasingPreference, antialiasing);
                    changed = true;
                }
            }
            if (changed) {
                StationAntiAliasing.Apply(antialiasing);
                StationFsrUpscaler.Apply(upscaling);
                PlayerPrefs.Save();
            }
        }

        internal void CommitProfile(ModelDetailTier tier) =>
            CommitProfile(ModelDetailTiers.ProfileName(tier), tier);

        internal void CommitProfile(string requestedProfile, ModelDetailTier tier) {
            profile = Valid(requestedProfile) ? requestedProfile : ModelDetailTiers.ProfileName(tier);
            ModelDetailTiers.Active = tier;
            ApplyAnimeTextureMipmapLimit(tier);
            PlayerPrefs.SetString(Preference, profile);
            PlayerPrefs.Save();
        }

        internal JObject PopulateReplyPayload(JObject payload) {
            payload ??= new JObject();
            string resolvedProfile = ModelDetailTiers.ProfileName(ActiveTier);
            string autoProfile = ModelDetailTiers.ProfileName(StationHardwareProfile.RecommendModelDetail());
            string resolvedAa = StationAntiAliasing.ResolveMode(antialiasing);
            string autoAa = StationHardwareProfile.RecommendAntiAliasing();
            payload["profile"] = profile;
            payload["resolvedProfile"] = resolvedProfile;
            payload["autoProfile"] = autoProfile;
            payload["upscaling"] = upscaling;
            payload["renderScale"] = StationFsrUpscaler.ScaleFor(upscaling);
            payload["upscalingBackend"] = StationFsrUpscaler.BackendFor(upscaling);
            payload["antialiasing"] = antialiasing;
            payload["resolvedAntialiasing"] = resolvedAa;
            payload["autoAntialiasing"] = autoAa;
            payload["msaaSamples"] = StationAntiAliasing.MsaaSamplesFor(resolvedAa);
            return payload;
        }

        public bool TryHandle(StationCommand command, JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = "";
            rejectReason = "";
            if (command.Type == "graphics.set") {
                bool hasProfile = payload["profile"] != null;
                bool hasUpscaling = payload["upscaling"] != null;
                bool hasAntiAliasing = payload["antialiasing"] != null;
                if (!hasProfile && !hasUpscaling && !hasAntiAliasing) {
                    rejectCode = "invalid-graphics-profile";
                    rejectReason = "Specify profile (auto, ultra, high, balanced, or low), upscaling (native, ultra, quality, balanced, or performance), or antialiasing (auto, off, fxaa, smaa, msaa2, or msaa4).";
                    return false;
                }
                string requestedProfile = profile;
                if (hasProfile) {
                    var value = payload["profile"].Type == JTokenType.String ? (string)payload["profile"] : null;
                    if (!Valid(value)) {
                        rejectCode = "invalid-graphics-profile";
                        rejectReason = "Choose auto, ultra, high, balanced, or low.";
                        return false;
                    }
                    requestedProfile = value;
                }
                string requestedUpscaling = upscaling;
                if (hasUpscaling) {
                    var value = payload["upscaling"].Type == JTokenType.String ? (string)payload["upscaling"] : null;
                    if (!StationFsrUpscaler.IsValidMode(value)) {
                        rejectCode = "invalid-upscaling-mode";
                        rejectReason = "Choose native, ultra, quality, balanced, or performance.";
                        return false;
                    }
                    requestedUpscaling = value;
                }
                string requestedAntiAliasing = antialiasing;
                if (hasAntiAliasing) {
                    var value = payload["antialiasing"].Type == JTokenType.String ? (string)payload["antialiasing"] : null;
                    if (!StationAntiAliasing.IsValidMode(value)) {
                        rejectCode = "invalid-antialiasing-mode";
                        rejectReason = "Choose auto, off, fxaa, smaa, msaa2, or msaa4.";
                        return false;
                    }
                    requestedAntiAliasing = value;
                }
                bool changed = false;
                if (requestedProfile != profile) {
                    profile = requestedProfile;
                    PlayerPrefs.SetString(Preference, profile);
                    changed = true;
                }
                if (requestedUpscaling != upscaling) {
                    upscaling = requestedUpscaling;
                    PlayerPrefs.SetString(UpscalingPreference, upscaling);
                    changed = true;
                }
                if (requestedAntiAliasing != antialiasing) {
                    antialiasing = requestedAntiAliasing;
                    PlayerPrefs.SetString(AntiAliasingPreference, antialiasing);
                    changed = true;
                }
                if (changed) {
                    Apply();
                    PlayerPrefs.Save();
                }
            }
            PopulateReplyPayload(payload);
            return true;
        }

        static bool Valid(string value) => value == AutoProfile || value == "ultra" || value == "high" || value == "balanced" || value == "low";

        void Apply() {
            ModelDetailTiers.Active = ActiveTier;
            ApplyAnimeTextureMipmapLimit(ActiveTier);
            StationAntiAliasing.Apply(antialiasing);
            StationFsrUpscaler.Apply(upscaling);
        }

        static void ApplyAnimeTextureMipmapLimit(ModelDetailTier tier) {
            int bias = tier switch {
                ModelDetailTier.Ultra => 0,    // 2048x2048
                ModelDetailTier.High => 0,     // 2048x2048
                ModelDetailTier.Balanced => 1, // 1024x1024
                _ => 2,                        // 512x512
            };
            QualitySettings.SetTextureMipmapLimitSettings(
                AnimeTextureMipmapGroup,
                new TextureMipmapLimitSettings {
                    limitBiasMode = TextureMipmapLimitBiasMode.OverrideGlobalLimit,
                    limitBias = bias,
                });
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() => StationCommandHandlers.Add(new StationGraphicsSettings());
    }
}
