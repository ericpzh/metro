using System;
using System.IO;
using System.Text;
using Metro.Build;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Persists user-selected language in a dedicated local JSON cache file under
    /// <see cref="Application.persistentDataPath"/> (<c>preferences.json</c>) so the Unity
    /// start screen can reliably distinguish first-run launches (no saved language in cache)
    /// from returning launches, independently of transient browser or route defaults.
    /// </summary>
    public static class StationPreferencesStore {
        public const string FileName = "preferences.json";
        public const string UiLanguagePlayerPref = "metro.ui.lang";
        public const int CurrentSchemaVersion = 1;

        /// <summary>Test seam allowing EditMode tests to isolate cache reads/writes.</summary>
        public static string CachePathOverride { get; set; }

        public static string CacheFilePath() {
            if (!string.IsNullOrWhiteSpace(CachePathOverride)) return CachePathOverride;
            return Path.Combine(Application.persistentDataPath, FileName);
        }

        public static string NormalizeLanguage(string raw) {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string clean = raw.Trim();
            if (string.Equals(clean, "en", StringComparison.OrdinalIgnoreCase) ||
                clean.StartsWith("en-", StringComparison.OrdinalIgnoreCase)) {
                return "en";
            }
            if (string.Equals(clean, "zh", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(clean, "zh-CN", StringComparison.OrdinalIgnoreCase) ||
                clean.StartsWith("zh-", StringComparison.OrdinalIgnoreCase)) {
                return "zh-CN";
            }
            return "";
        }

        public static bool HasSavedLanguage => TryReadSavedLanguage(out _);

        public static bool TryReadSavedLanguage(out string language) {
            language = "";
            try {
                string path = CacheFilePath();
                if (string.IsNullOrEmpty(path) || !File.Exists(path)) return false;
                string raw = File.ReadAllText(path, Encoding.UTF8);
                if (string.IsNullOrWhiteSpace(raw)) return false;
                var obj = JObject.Parse(raw);
                string normalized = NormalizeLanguage((string)obj["language"]);
                if (string.IsNullOrEmpty(normalized)) return false;
                language = normalized;
                return true;
            } catch {
                return false;
            }
        }

        public static bool SaveLanguage(string language, bool syncPlayerPrefs = true) {
            string normalized = NormalizeLanguage(language);
            if (string.IsNullOrEmpty(normalized)) return false;
            try {
                string path = CacheFilePath();
                string dir = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                var payload = new JObject {
                    ["schemaVersion"] = CurrentSchemaVersion,
                    ["language"] = normalized,
                };
                string json = payload.ToString(Formatting.Indented);
                string tmp = path + ".tmp";
                File.WriteAllText(tmp, json, new UTF8Encoding(false));
                File.Copy(tmp, path, overwrite: true);
                try { File.Delete(tmp); } catch { }
            } catch (Exception ex) {
                Debug.LogWarning("[Prefs] Could not write preferences cache file: " + ex.Message);
                return false;
            }

            if (syncPlayerPrefs && string.IsNullOrWhiteSpace(CachePathOverride) && !Application.isBatchMode) {
                try {
                    if (!string.Equals(PlayerPrefs.GetString(UiLanguagePlayerPref, ""), normalized, StringComparison.Ordinal)) {
                        PlayerPrefs.SetString(UiLanguagePlayerPref, normalized);
                        PlayerPrefs.Save();
                    }
                } catch { }
            }
            return true;
        }
    }

    /// <summary>
    /// Bridge v2 command handler for <c>prefs.get</c> and <c>prefs.setLanguage</c>.
    /// Self-registers so the start screen can inspect the local language cache file and
    /// standalone autosave availability before entering the editor.
    /// </summary>
    public sealed class StationPreferencesCommandHandler : IStationCommandHandler {
        public string Capability => "prefs";
        public bool Handles(string type) =>
            string.Equals(type, "prefs.get", StringComparison.Ordinal) ||
            string.Equals(type, "prefs.setLanguage", StringComparison.Ordinal);

        public bool TryHandle(StationCommand command, JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = "";
            rejectReason = "";
            if (string.Equals(command.Type, "prefs.setLanguage", StringComparison.Ordinal)) {
                string raw = payload["language"]?.Type == JTokenType.String ? (string)payload["language"] : null;
                string normalized = StationPreferencesStore.NormalizeLanguage(raw);
                if (string.IsNullOrEmpty(normalized)) {
                    rejectCode = "invalid-language";
                    rejectReason = "Language must be 'zh-CN' or 'en'.";
                    return false;
                }
                if (!StationPreferencesStore.SaveLanguage(normalized)) {
                    rejectCode = "prefs-write-failed";
                    rejectReason = "Could not persist language to the local preferences cache file.";
                    return false;
                }
                StationDesktopUiPresenter.Active?.RefreshStartupLoadingLanguage(normalized);
                FillPreferencesPayload(payload, hasSaved: true, language: normalized);
                return true;
            }

            bool hasSaved = StationPreferencesStore.TryReadSavedLanguage(out string savedLang);
            FillPreferencesPayload(payload, hasSaved, savedLang);
            return true;
        }

        static void FillPreferencesPayload(JObject payload, bool hasSaved, string language) {
            payload["hasSavedLanguage"] = hasSaved;
            payload["language"] = hasSaved ? language : "";
            payload["cachePath"] = StationPreferencesStore.CacheFilePath();
            if (StationSteamHost.TryResolveStartupLanguage(out string steamLocale)) {
                payload["steamLanguage"] = steamLocale;
            } else {
                payload["steamLanguage"] = "";
            }
            if (StationDesktopUiPresenter.TryPeekStandaloneAutosaveSummary(out string autoName, out string autoNameEn)) {
                payload["hasAutosave"] = true;
                payload["autosaveName"] = autoName ?? "";
                payload["autosaveNameEn"] = autoNameEn ?? "";
            } else {
                payload["hasAutosave"] = false;
                payload["autosaveName"] = "";
                payload["autosaveNameEn"] = "";
            }
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() => StationCommandHandlers.Add(new StationPreferencesCommandHandler());
    }
}
