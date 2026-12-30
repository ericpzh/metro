using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Cached renderer slots on one consist instance whose materials are bound to live
    /// line colour, city body paint and cab artwork (<c>lineLivery</c>, <c>bCabAccent</c>,
    /// <c>trainMark</c>, <c>chongqingTrainMark</c>, <c>nanjingTrainMark</c>).
    /// </summary>
    public sealed class TrainLiveryBinding {
        public struct Slot {
            public MeshRenderer Renderer;
            public int MaterialIndex;
            public Material Template;
        }

        public struct FinishSlot {
            public Slot Slot;
            public string FinishId;
        }

        public string LineId = "";
        public string Stock = "";
        public readonly List<Slot> Body = new List<Slot>();
        public readonly List<Slot> Doors = new List<Slot>();
        public readonly List<Slot> Mask = new List<Slot>();
        public readonly List<MeshRenderer> SideLivery = new List<MeshRenderer>();
        internal readonly Dictionary<Transform, float> CarNoses = new Dictionary<Transform, float>();
        internal bool DoorsProjected;
        public readonly Dictionary<string, List<Slot>> Details = new Dictionary<string, List<Slot>>();
        internal TrainSection Section;
        internal Action<Vector3> FitCrewHinges;
        internal readonly Dictionary<Transform, TrainCityFront> Fronts = new();
        public string LineColour = "";
        public string City = StationCityStyles.DefaultCity;
        public readonly List<Slot> Livery = new List<Slot>();
        public readonly List<Slot> CabAccent = new List<Slot>();
        public readonly List<Slot> CityMark = new List<Slot>();
        public readonly List<Slot> ChongqingMark = new List<Slot>();
        public readonly List<Slot> NanjingMark = new List<Slot>();
        public readonly List<Slot> RouteScreen = new List<Slot>();
        public readonly List<Slot> TvScreen = new List<Slot>();
        public readonly List<Slot> GangwayScreen = new List<Slot>();
        public readonly List<Slot> NetworkMap = new List<Slot>();
        public readonly List<Slot> DoorWarnAmber = new List<Slot>();
        public readonly List<Slot> DoorWarnRed = new List<Slot>();
        public readonly List<FinishSlot> StationFinishes = new List<FinishSlot>();
    }

    public enum DoorWarningMode {
        Off = 0,
        Opening = 1,
        ClosingWarn = 2,
        Closing = 3,
    }

    public readonly struct DoorWarningFlashState {
        public readonly bool Active;
        public readonly bool Urgent;
        public readonly bool On;
        public readonly bool AmberOn;
        public readonly bool RedOn;
        public readonly bool PsdOn;

        public DoorWarningFlashState(bool active, bool urgent, bool on, bool amberOn, bool redOn, bool psdOn) {
            Active = active;
            Urgent = urgent;
            On = on;
            AmberOn = amberOn;
            RedOn = redOn;
            PsdOn = psdOn;
        }
    }

    /// <summary>
    /// Shared door warning light flash logic matching Web (`doorWarningLights.ts`) and
    /// Studio (`trains/sound-events.js`): 2.5 Hz amber pulse while opening, and 3.33 Hz
    /// urgent pulse across the 1.8 s pre-close warning + 3.0 s closing stroke.
    /// </summary>
    public static class DoorWarningLights {
        public const double PreCloseWarningSeconds = 1.8;

        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        static readonly int ColorId = Shader.PropertyToID("_Color");
        static readonly int GltfBaseColorId = Shader.PropertyToID("baseColorFactor");
        static readonly int EmissionColorId = Shader.PropertyToID("_EmissionColor");
        static readonly int GltfEmissiveFactorId = Shader.PropertyToID("emissiveFactor");
        static readonly MaterialPropertyBlock SharedBlock = new MaterialPropertyBlock();

        static readonly Color PsdOffColor = new Color(0x5c / 255f, 0x47 / 255f, 0x14 / 255f, 1f);
        static readonly Color PsdOpenColor = new Color(1f, 0xd6 / 255f, 0x2e / 255f, 1f);
        static readonly Color PsdOpenEmissive = new Color(1f, 0xb8 / 255f, 0f, 1f);
        static readonly Color PsdCloseColor = new Color(1f, 0xe4 / 255f, 0x4d / 255f, 1f);
        static readonly Color PsdCloseEmissive = new Color(1f, 0xa8 / 255f, 0f, 1f);

        static readonly Color AmberOffColor = new Color(0x5c / 255f, 0x43 / 255f, 0x10 / 255f, 1f);
        static readonly Color AmberOnColor = new Color(1f, 0xcb / 255f, 0x2b / 255f, 1f);
        static readonly Color AmberEmissive = new Color(1f, 0xb0 / 255f, 0f, 1f);

        static readonly Color RedOffColor = new Color(0x4f / 255f, 0x11 / 255f, 0x10 / 255f, 1f);
        static readonly Color RedOnColor = new Color(1f, 0x3b / 255f, 0x28 / 255f, 1f);
        static readonly Color RedEmissive = new Color(1f, 0x1e / 255f, 0x0e / 255f, 1f);

        public static DoorWarningMode ResolveMode(TrainPhase phase, double phaseSeconds, float doorFraction) {
            if (phase == TrainPhase.Berth && phaseSeconds >= StationSimConstants.TrainBerthHold * TrainConsistView.CrewOpenWarnProgress) {
                return DoorWarningMode.Opening;
            }
            if (phase == TrainPhase.Opening && doorFraction < 0.995f) return DoorWarningMode.Opening;
            if (phase == TrainPhase.Dwell && phaseSeconds >= StationSimConstants.TrainDwell - PreCloseWarningSeconds) {
                return DoorWarningMode.ClosingWarn;
            }
            if (phase == TrainPhase.Closing && doorFraction > 0.005f) return DoorWarningMode.Closing;
            return DoorWarningMode.Off;
        }

        public static DoorWarningFlashState Evaluate(DoorWarningMode mode, float timeSeconds) {
            float t = float.IsFinite(timeSeconds) && timeSeconds > 0f ? timeSeconds : 0f;
            if (mode == DoorWarningMode.Opening) {
                bool on = (t % 0.40f) < 0.208f;
                return new DoorWarningFlashState(true, false, on, on, false, on);
            }
            if (mode == DoorWarningMode.ClosingWarn || mode == DoorWarningMode.Closing) {
                bool on = (t % 0.30f) < 0.165f;
                return new DoorWarningFlashState(true, true, on, !on, on, on);
            }
            return default;
        }

        public static void ApplyPsdLamp(MeshRenderer renderer, DoorWarningMode mode, float timeSeconds) {
            if (renderer == null) return;
            var flash = Evaluate(mode, timeSeconds);
            ApplySlot(
                renderer,
                0,
                flash.PsdOn,
                flash.Urgent ? PsdCloseColor : PsdOpenColor,
                PsdOffColor,
                flash.Urgent ? PsdCloseEmissive : PsdOpenEmissive,
                flash.Urgent ? 2.4f : 1.6f);
        }

        public static void ApplyTrainDoorLamps(TrainLiveryBinding binding, DoorWarningMode mode, float timeSeconds) {
            if (binding == null) return;
            if (binding.DoorWarnAmber.Count == 0 && binding.DoorWarnRed.Count == 0) return;
            var flash = Evaluate(mode, timeSeconds);
            float amberIntensity = flash.Urgent ? 2.4f : 2.1f;
            for (int i = 0; i < binding.DoorWarnAmber.Count; i++) {
                var slot = binding.DoorWarnAmber[i];
                ApplySlot(slot.Renderer, slot.MaterialIndex, flash.AmberOn, AmberOnColor, AmberOffColor, AmberEmissive, amberIntensity);
            }
            for (int i = 0; i < binding.DoorWarnRed.Count; i++) {
                var slot = binding.DoorWarnRed[i];
                ApplySlot(slot.Renderer, slot.MaterialIndex, flash.RedOn, RedOnColor, RedOffColor, RedEmissive, 3.0f);
            }
        }

        static void ApplySlot(
            MeshRenderer renderer,
            int materialIndex,
            bool lit,
            Color onColor,
            Color offColor,
            Color emissiveColor,
            float intensity) {
            if (renderer == null) return;
            renderer.GetPropertyBlock(SharedBlock, materialIndex);
            var baseColor = lit ? onColor : offColor;
            var linear = baseColor.linear;
            var emissive = lit ? emissiveColor.linear * intensity : Color.black;
            SharedBlock.SetColor(BaseColorId, baseColor);
            SharedBlock.SetColor(ColorId, baseColor);
            SharedBlock.SetColor(GltfBaseColorId, linear);
            SharedBlock.SetColor(EmissionColorId, emissive);
            SharedBlock.SetColor(GltfEmissiveFactorId, emissive);
            renderer.SetPropertyBlock(SharedBlock, materialIndex);
        }
    }

    /// <summary>
    /// Live directional station/endpoint metadata passed to in-train LCD painters.
    /// Empty fields tell the painter to fall back cleanly to its city/line defaults.
    /// </summary>
    public struct TrainScreenRouteInfo {
        public string FromZh;
        public string FromEn;
        public string ToZh;
        public string ToEn;
        public string PrevStationZh;
        public string PrevStationEn;
        public string StationZh;
        public string StationEn;
        public string NextStationZh;
        public string NextStationEn;

        public string Signature() {
            if (string.IsNullOrEmpty(FromZh) && string.IsNullOrEmpty(ToZh) &&
                string.IsNullOrEmpty(PrevStationZh) && string.IsNullOrEmpty(StationZh) &&
                string.IsNullOrEmpty(NextStationZh)) {
                return "";
            }
            return (FromZh ?? "") + "\u001f" + (FromEn ?? "") + "\u001f" +
                   (ToZh ?? "") + "\u001f" + (ToEn ?? "") + "\u001f" +
                   (PrevStationZh ?? "") + "\u001f" + (PrevStationEn ?? "") + "\u001f" +
                   (StationZh ?? "") + "\u001f" + (StationEn ?? "") + "\u001f" +
                   (NextStationZh ?? "") + "\u001f" + (NextStationEn ?? "");
        }

        static string TrimOrEmpty(string value) => string.IsNullOrWhiteSpace(value) ? "" : value.Trim();

        static string ReadJsonString(JObject obj, string key) {
            if (obj == null) return "";
            var tok = obj[key];
            return tok != null && tok.Type == JTokenType.String ? TrimOrEmpty(tok.Value<string>()) : "";
        }

        public static TrainScreenRouteInfo FromDocument(StationDocument document, StationLineRecord line, int directionSign) {
            bool up = directionSign >= 0;
            JObject raw = null;
            if (line != null && !string.IsNullOrEmpty(line.RawJson)) {
                try { raw = JObject.Parse(line.RawJson); } catch { raw = null; }
            }
            string upTermZh = TrimOrEmpty(line?.UpTerminus);
            string downTermZh = TrimOrEmpty(line?.DownTerminus);
            string upTermEn = ReadJsonString(raw, "upTerminusEn");
            string downTermEn = ReadJsonString(raw, "downTerminusEn");
            string upNextZh = ReadJsonString(raw, "upNextStation");
            string upNextEn = ReadJsonString(raw, "upNextStationEn");
            string downNextZh = ReadJsonString(raw, "downNextStation");
            string downNextEn = ReadJsonString(raw, "downNextStationEn");
            string fromZh = up ? downTermZh : upTermZh;
            string toZh = up ? upTermZh : downTermZh;
            string prevZh = up ? downNextZh : upNextZh;
            string stationZh = TrimOrEmpty(document?.Name);
            string nextZh = up ? upNextZh : downNextZh;
            return new TrainScreenRouteInfo {
                FromZh = fromZh,
                FromEn = fromZh.Length > 0 ? (up ? downTermEn : upTermEn) : "",
                ToZh = toZh,
                ToEn = toZh.Length > 0 ? (up ? upTermEn : downTermEn) : "",
                PrevStationZh = prevZh,
                PrevStationEn = prevZh.Length > 0 ? (up ? downNextEn : upNextEn) : "",
                StationZh = stationZh,
                StationEn = stationZh.Length > 0 ? TrimOrEmpty(document?.NameEn) : "",
                NextStationZh = nextZh,
                NextStationEn = nextZh.Length > 0 ? (up ? upNextEn : downNextEn) : "",
            };
        }
    }

    public struct TrainMarkRequestItem {
        public string Key;
        public string Kind; // "city" | "chongqing" | "nanjing" | "cabinRoute" | "cabinTv" | "cabinGangway" | "cabinNetworkMap"
        public string City;
        public string LineId;
        public string Colour;
        public TrainScreenRouteInfo Route;
    }

    /// <summary>Optional test/headless provider for <see cref="TrainMarkTextureCache"/>.</summary>
    public interface ITrainMarkProvider {
        bool TryProvide(TrainMarkRequestItem item, out Texture2D texture);
    }

    /// <summary>
    /// Shared texture cache and Bridge v2 out-of-band provider for train cab/side city marks
    /// (<c>trainMarkRequest</c> → <c>train.markChunk</c> / <c>train.markReady</c>).
    /// Follows the same bounded 48 KiB chunking and session/revision fencing as
    /// <see cref="StationCalligraphyFaceCache"/> and <see cref="PsdHeaderTextureCache"/>.
    /// </summary>
    public static class TrainMarkTextureCache {
        public const int MaxChunkChars = 48 * 1024;

        static readonly Dictionary<string, Texture2D> Textures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
        static readonly HashSet<string> InFlightKeys = new HashSet<string>(StringComparer.Ordinal);
        static readonly Dictionary<string, List<string>> PendingChunks = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        static readonly List<Action> Listeners = new List<Action>();
        static Texture2D clearTexture;
        static int requestSequence;
        static ITrainMarkProvider overrideProvider;

        public static int InFlightCount => InFlightKeys.Count;

        public static event Action TextureUpdated {
            add { if (value != null && !Listeners.Contains(value)) Listeners.Add(value); }
            remove { if (value != null) Listeners.Remove(value); }
        }

        public static void SetProviderForTests(ITrainMarkProvider provider) {
            overrideProvider = provider;
        }

        public static void ClearCacheForTests() {
            foreach (var tex in Textures.Values) {
                if (tex != null) UnityEngine.Object.DestroyImmediate(tex);
            }
            Textures.Clear();
            InFlightKeys.Clear();
            PendingChunks.Clear();
        }

        public static Texture2D ClearTransparentTexture() {
            if (clearTexture != null) return clearTexture;
            clearTexture = new Texture2D(2, 2, TextureFormat.RGBA32, false) {
                name = "train-mark-clear",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.HideAndDontSave,
            };
            var clear = new Color32(0, 0, 0, 0);
            clearTexture.SetPixels32(new[] { clear, clear, clear, clear });
            clearTexture.Apply(false, false);
            return clearTexture;
        }

        public static string CityMarkKey(string city) => "city:" + StationCityStyles.Normalize(city);
        public static string ChongqingMarkKey(string lineId, string hexColour) =>
            "cq:" + (lineId ?? "") + ":" + NormalizeHex(hexColour);
        public static string NanjingMarkKey() => "nj";
        public static string CabinRouteKey(string city, string lineId, string hexColour, TrainScreenRouteInfo route = default) =>
            "route:" + StationCityStyles.Normalize(city) + ":" + (lineId ?? "") + ":" + NormalizeHex(hexColour) + RouteKeySuffix(route);
        public static string CabinTvKey(string city, string lineId, string hexColour, TrainScreenRouteInfo route = default) =>
            "tv:" + StationCityStyles.Normalize(city) + ":" + (lineId ?? "") + ":" + NormalizeHex(hexColour) + RouteKeySuffix(route);
        public static string CabinGangwayKey(string city, string lineId, string hexColour, TrainScreenRouteInfo route = default) =>
            "gw:" + StationCityStyles.Normalize(city) + ":" + (lineId ?? "") + ":" + NormalizeHex(hexColour) + RouteKeySuffix(route);
        public static string CabinNetworkMapKey(string city) =>
            "map:" + StationCityStyles.Normalize(city);

        static string RouteKeySuffix(TrainScreenRouteInfo route) {
            string sig = route.Signature();
            if (string.IsNullOrEmpty(sig)) return "";
            // Stable FNV-1a 32-bit hex digest keeps bridge keys short & deterministic.
            unchecked {
                uint hash = 2166136261u;
                for (int i = 0; i < sig.Length; i++) {
                    hash ^= sig[i];
                    hash *= 16777619u;
                }
                return ":" + hash.ToString("x8");
            }
        }

        public static bool IsUprightScreenKey(string key) =>
            !string.IsNullOrEmpty(key) && (
                key.StartsWith("route:", StringComparison.Ordinal) ||
                key.StartsWith("tv:", StringComparison.Ordinal) ||
                key.StartsWith("gw:", StringComparison.Ordinal) ||
                key.StartsWith("map:", StringComparison.Ordinal));

        public static string NormalizeHex(string hex) {
            if (string.IsNullOrWhiteSpace(hex)) return StationCityStyles.DefaultLineColour;
            string s = hex.Trim();
            if (!s.StartsWith("#", StringComparison.Ordinal)) s = "#" + s;
            return s.ToLowerInvariant();
        }

        public static bool TryGet(string key, out Texture2D texture) {
            if (!string.IsNullOrEmpty(key) && Textures.TryGetValue(key, out texture) && texture != null) {
                return true;
            }
            texture = null;
            return false;
        }

        public static bool RequestIfMissing(TrainMarkRequestItem item) {
            if (string.IsNullOrEmpty(item.Key)) return false;
            if (TryGet(item.Key, out _)) return true;
            if (overrideProvider != null && overrideProvider.TryProvide(item, out var provided) && provided != null) {
                Textures[item.Key] = provided;
                return true;
            }
            if (!InFlightKeys.Add(item.Key)) return false;
            var host = StationGameHost.Active;
            if (host == null) return false;
            string reqId = "tm-" + (++requestSequence);
            var markObj = new JObject {
                ["key"] = item.Key,
                ["kind"] = item.Kind ?? "city",
                ["city"] = StationCityStyles.Normalize(item.City),
            };
            if (!string.IsNullOrEmpty(item.LineId)) markObj["lineId"] = item.LineId;
            if (!string.IsNullOrEmpty(item.Colour)) markObj["colour"] = NormalizeHex(item.Colour);
            if (!string.IsNullOrEmpty(item.Route.FromZh)) markObj["fromZh"] = item.Route.FromZh;
            if (!string.IsNullOrEmpty(item.Route.FromEn)) markObj["fromEn"] = item.Route.FromEn;
            if (!string.IsNullOrEmpty(item.Route.ToZh)) markObj["toZh"] = item.Route.ToZh;
            if (!string.IsNullOrEmpty(item.Route.ToEn)) markObj["toEn"] = item.Route.ToEn;
            if (!string.IsNullOrEmpty(item.Route.PrevStationZh)) markObj["prevStationZh"] = item.Route.PrevStationZh;
            if (!string.IsNullOrEmpty(item.Route.PrevStationEn)) markObj["prevStationEn"] = item.Route.PrevStationEn;
            if (!string.IsNullOrEmpty(item.Route.StationZh)) markObj["stationZh"] = item.Route.StationZh;
            if (!string.IsNullOrEmpty(item.Route.StationEn)) markObj["stationEn"] = item.Route.StationEn;
            if (!string.IsNullOrEmpty(item.Route.NextStationZh)) markObj["nextStationZh"] = item.Route.NextStationZh;
            if (!string.IsNullOrEmpty(item.Route.NextStationEn)) markObj["nextStationEn"] = item.Route.NextStationEn;
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["kind"] = "trainMarkRequest",
                ["id"] = reqId,
                ["sessionId"] = host.ClientSessionId ?? "",
                ["revision"] = host.CurrentRevision,
                ["payload"] = new JObject {
                    ["requestId"] = reqId,
                    ["marks"] = new JArray { markObj },
                },
            };
            host.PublishOutbound(env.ToString(Newtonsoft.Json.Formatting.None));
            return false;
        }

        public static bool IsMarkCommand(string type) =>
            string.Equals(type, "train.markChunk", StringComparison.Ordinal) ||
            string.Equals(type, "train.markReady", StringComparison.Ordinal);

        public static bool HandleCommand(string type, JObject payload) {
            if (payload == null) return false;
            if (string.Equals(type, "train.markChunk", StringComparison.Ordinal)) {
                string key = payload.Value<string>("key") ?? "";
                string data = payload.Value<string>("data") ?? "";
                int index = payload.Value<int?>("index") ?? 0;
                if (string.IsNullOrEmpty(key) || data.Length > MaxChunkChars + 64) return false;
                if (!PendingChunks.TryGetValue(key, out var list)) {
                    PendingChunks[key] = list = new List<string>();
                }
                while (list.Count <= index) list.Add("");
                list[index] = data;
                return true;
            }
            if (string.Equals(type, "train.markReady", StringComparison.Ordinal)) {
                bool changed = false;
                var marks = payload["marks"] as JArray;
                if (marks != null) {
                    for (int i = 0; i < marks.Count; i++) {
                        var item = marks[i] as JObject;
                        string key = item?.Value<string>("key") ?? "";
                        if (string.IsNullOrEmpty(key)) continue;
                        InFlightKeys.Remove(key);
                        if (!PendingChunks.TryGetValue(key, out var parts)) continue;
                        PendingChunks.Remove(key);
                        string base64 = string.Concat(parts);
                        if (string.IsNullOrEmpty(base64)) continue;
                        try {
                            byte[] png = Convert.FromBase64String(base64);
                            var tex = new Texture2D(2, 2, TextureFormat.RGBA32, false) {
                                name = "train-mark:" + key,
                                wrapMode = TextureWrapMode.Clamp,
                                filterMode = FilterMode.Bilinear,
                                hideFlags = HideFlags.HideAndDontSave,
                            };
                            if (ImageConversion.LoadImage(tex, png, markNonReadable: false)) {
                                // Legacy cab mark meshes kept Three.js v=1-top UVs (so glTFast samples
                                // v_unity=0 at physical top) and require a vertical flip on decode.
                                // Blender cabin screens (route:/tv:/gw:) author upright Blender UVs
                                // (v_blender=1 at physical top -> v_gltf=0 -> v_unity=1), matching
                                // LoadImage's top-at-v=1 convention directly with no vertical flip.
                                if (!IsUprightScreenKey(key)) FlipVertical(tex);
                                if (Textures.TryGetValue(key, out var oldTex) && oldTex != null && oldTex != clearTexture) {
                                    UnityEngine.Object.DestroyImmediate(oldTex);
                                }
                                Textures[key] = tex;
                                changed = true;
                            } else {
                                UnityEngine.Object.DestroyImmediate(tex);
                            }
                        } catch (Exception) {
                            // Ignore malformed chunks cleanly.
                        }
                    }
                }
                if (changed) NotifyListeners();
                return true;
            }
            return false;
        }

        static void FlipVertical(Texture2D tex) {
            if (tex == null) return;
            int w = tex.width;
            int h = tex.height;
            if (w <= 0 || h <= 1) return;
            var pixels = tex.GetPixels32();
            int half = h / 2;
            for (int y = 0; y < half; y++) {
                int topRow = y * w;
                int botRow = (h - 1 - y) * w;
                for (int x = 0; x < w; x++) {
                    var tmp = pixels[topRow + x];
                    pixels[topRow + x] = pixels[botRow + x];
                    pixels[botRow + x] = tmp;
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(updateMipmaps: false, makeNoLongerReadable: false);
        }

        static void NotifyListeners() {
            for (int i = Listeners.Count - 1; i >= 0; i--) {
                try { Listeners[i]?.Invoke(); } catch (Exception) { }
            }
        }
    }

    /// <summary>
    /// Binds live line livery colour and city-specific cab/side marks onto any promoted
    /// Unity train consist (retained live consists and exploded-view consists) without
    /// ever mutating imported GLB/prefab shared materials.
    /// </summary>
    public static class TrainLiveryBinder {
        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        static readonly int ColorId = Shader.PropertyToID("_Color");
        static readonly int GltfBaseColorId = Shader.PropertyToID("baseColorFactor");
        static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");
        static readonly int MainTexId = Shader.PropertyToID("_MainTex");
        static readonly int GltfBaseTextureId = Shader.PropertyToID("baseColorTexture");
        static readonly int EmissionMapId = Shader.PropertyToID("_EmissionMap");
        static readonly int GltfEmissiveTextureId = Shader.PropertyToID("emissiveTexture");
        static readonly int BaseMapStId = Shader.PropertyToID("_BaseMap_ST");
        static readonly int MainTexStId = Shader.PropertyToID("_MainTex_ST");
        static readonly int GltfBaseTextureStId = Shader.PropertyToID("baseColorTexture_ST");
        static readonly int EmissionMapStId = Shader.PropertyToID("_EmissionMap_ST");
        static readonly int GltfEmissiveTextureStId = Shader.PropertyToID("emissiveTexture_ST");
        static readonly int VertexColorWeightId = Shader.PropertyToID("_VertexColorWeight");
        static readonly Vector4 IdentityTexSt = new Vector4(1f, 1f, 0f, 0f);
        static readonly Dictionary<string, Texture2D> BakedCityMarks = new Dictionary<string, Texture2D>(StringComparer.Ordinal);

        // Matches PieceBuilder's baked Type B accent (#83b3ce) for Guangzhou Line 2 (#00629b).
        const float CabAccentWhiteMix = 0.514f;

        static string BaseMaterialName(Material mat) {
            if (mat == null || string.IsNullOrEmpty(mat.name)) return "";
            string n = mat.name;
            const string inst = " (Instance)";
            if (n.EndsWith(inst, StringComparison.Ordinal)) n = n.Substring(0, n.Length - inst.Length);
            return n.Trim();
        }

        public static Color DeriveCabAccent(Color lineSrgb) {
            var accent = Color.Lerp(lineSrgb, Color.white, CabAccentWhiteMix);
            accent.a = 1f;
            return accent;
        }

        internal static void SetMaterialColor(Material mat, Color srgb) {
            // Imported train GLBs use Shader Graphs/glTF-pbrMetallicRoughness whose colour
            // property is sRGB `baseColorFactor`, while synthetic/URP materials use `_BaseColor`/`_Color`.
            if (mat.HasProperty(GltfBaseColorId)) mat.SetColor(GltfBaseColorId, srgb);
            if (mat.HasProperty(BaseColorId)) mat.SetColor(BaseColorId, srgb);
            if (mat.HasProperty(ColorId)) mat.SetColor(ColorId, srgb);
        }

        static JObject detailSlots;
        internal static string DetailSlot(string name) {
            const string prefix = "StaticBody city_";
            if (name.StartsWith(prefix, StringComparison.Ordinal)) return name.Substring(prefix.Length);
            detailSlots ??= JObject.Parse(Resources.Load<TextAsset>("TrainDetailSlots").text);
            int suffix = name.IndexOf('.');
            return (string)detailSlots[suffix < 0 ? name : name.Substring(0, suffix)];
        }

        public static TrainLiveryBinding Capture(GameObject consistRoot, string stock = "") {
            var binding = new TrainLiveryBinding { Stock = stock };
            if (consistRoot == null) return binding;
            var renderers = consistRoot.GetComponentsInChildren<MeshRenderer>(includeInactive: true);
            for (int r = 0; r < renderers.Length; r++) {
                var mr = renderers[r];
                if (mr == null) continue;
                var mats = mr.sharedMaterials;
                if (mats == null) continue;
                var detail = DetailSlot(mr.name);
                for (int m = 0; m < mats.Length; m++) {
                    var mat = mats[m];
                    string name = BaseMaterialName(mat);
                    if (stock != "D" && mr.name.StartsWith("StaticBody city_", StringComparison.Ordinal) &&
                        (detail == "front" || detail == "frame" || detail == "lamp")) {
                        var car = mr.transform.parent;
                        if (!binding.Fronts.TryGetValue(car, out var front))
                            binding.Fronts[car] = front = new TrainCityFront(car);
                        front.Capture(mr, name);
                    }
                    if (detail != null && detail != "front") {
                        if (!binding.Details.TryGetValue(detail, out var parts))
                            binding.Details[detail] = parts = new List<TrainLiveryBinding.Slot>();
                        parts.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (name == "trainBody" || name == "bCabGraphite") {
                        // Compaction leaves the passenger and crew door hierarchies independent.
                        var slots = name == "bCabGraphite" ? binding.Mask :
                            mr.name == "StaticBody trainBody" || detail == "front" ? binding.Body : binding.Doors;
                        slots.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                        if (name == "trainBody" && (detail == "front" || mr.name == "cab-shell" || mr.name.StartsWith("cab-shell.", StringComparison.Ordinal))) {
                            var car = mr.transform.parent;
                            var mf = mr.GetComponent<MeshFilter>();
                            if (car != null && mf != null && mf.sharedMesh != null && !binding.CarNoses.ContainsKey(car)) {
                                var b = mf.sharedMesh.bounds;
                                float sign = Mathf.Sign(b.center.x);
                                float depth = 2.0f;
                                binding.CarNoses[car] = b.center.x + sign * (depth - b.extents.x);
                            }
                        }
                    } else if (string.Equals(name, "lineLivery", StringComparison.Ordinal)) {
                        binding.Livery.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                        if (detail != "front" && !binding.SideLivery.Contains(mr)) {
                            binding.SideLivery.Add(mr);
                        }
                    } else if (string.Equals(name, "bCabAccent", StringComparison.Ordinal)) {
                        binding.CabAccent.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "trainMark", StringComparison.Ordinal)) {
                        binding.CityMark.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "chongqingTrainMark", StringComparison.Ordinal)) {
                        binding.ChongqingMark.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "nanjingTrainMark", StringComparison.Ordinal)) {
                        binding.NanjingMark.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabinRouteArtwork", StringComparison.Ordinal)) {
                        binding.RouteScreen.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabinTvArtwork", StringComparison.Ordinal)) {
                        binding.TvScreen.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabinGangwayArtwork", StringComparison.Ordinal)) {
                        binding.GangwayScreen.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabinNetworkMap", StringComparison.Ordinal)) {
                        binding.NetworkMap.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabButtonAmber", StringComparison.Ordinal)) {
                        if (mat.HasProperty("_EmissionColor")) mat.EnableKeyword("_EMISSION");
                        binding.DoorWarnAmber.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabEmergencyRed", StringComparison.Ordinal)) {
                        if (mat.HasProperty("_EmissionColor")) mat.EnableKeyword("_EMISSION");
                        binding.DoorWarnRed.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "floor.hardwood", StringComparison.Ordinal) ||
                               string.Equals(name, "floor.softwood", StringComparison.Ordinal)) {
                        binding.StationFinishes.Add(new TrainLiveryBinding.FinishSlot {
                            Slot = new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat },
                            FinishId = name,
                        });
                    }
                }
            }
            if (!string.IsNullOrEmpty(stock) && stock != "D") EnsureDoorsProjected(binding);
            if (stock == "A" || stock == "L") binding.Section = TrainSection.Capture(consistRoot);
            return binding;
        }

        const float CabSpan = 2.0f, OuterBase = 0.125f, OuterSpan = 0.355f;

        // Same height, lateral and nose-distance projection as game/src/render/trainCityLivery.ts.
        // Separates flat roof-crown triangles (all 3 vertices at y >= 3.149) and roof-mounted
        // equipment triangles rising above the crown (max y > 3.152 on non-cab-front meshes,
        // e.g. train-roof-ac-housing whose skirt is buried to y = 3.13) from adjacent curved
        // shoulder triangles so roof-wrap UVs never interpolate across shoulders or leak onto AC shells.
        internal static void ProjectBody(Mesh mesh, float halfWidth, float? noseX = null, bool isCabFront = false) {
            var vertices = new List<Vector3>();
            mesh.GetVertices(vertices);
            int baseCount = vertices.Count;
            bool hasRoofCrown = false;
            for (int i = 0; i < baseCount; i++) {
                if (vertices[i].y >= 3.149f) { hasRoofCrown = true; break; }
            }

            var roofVert = new bool[baseCount];
            var dupMap = new Dictionary<int, int>();
            if (hasRoofCrown && mesh.subMeshCount == 1) {
                var tris = mesh.GetTriangles(0);
                int triCount = tris.Length / 3;
                var usedByRoof = new bool[baseCount];
                var usedBySide = new bool[baseCount];
                var isRoofTri = new bool[triCount];
                bool anyRoofTri = false;
                for (int t = 0; t < triCount; t++) {
                    int a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2];
                    bool isCrown = vertices[a].y >= 3.149f && vertices[b].y >= 3.149f && vertices[c].y >= 3.149f;
                    bool aboveCrown = !isCabFront && (vertices[a].y > 3.152f || vertices[b].y > 3.152f || vertices[c].y > 3.152f);
                    if (isCrown || aboveCrown) {
                        isRoofTri[t] = true;
                        usedByRoof[a] = usedByRoof[b] = usedByRoof[c] = true;
                        anyRoofTri = true;
                    } else {
                        usedBySide[a] = usedBySide[b] = usedBySide[c] = true;
                    }
                }
                if (anyRoofTri) {
                    int finalCount = baseCount;
                    for (int i = 0; i < baseCount; i++) {
                        if (usedByRoof[i] && usedBySide[i]) dupMap[i] = finalCount++;
                        else if (usedByRoof[i]) roofVert[i] = true;
                    }
                    if (dupMap.Count > 0) {
                        var normals = new List<Vector3>();
                        var tangents = new List<Vector4>();
                        var colors = new List<Color>();
                        mesh.GetNormals(normals);
                        mesh.GetTangents(tangents);
                        mesh.GetColors(colors);
                        var dupOrder = new int[dupMap.Count];
                        foreach (var kv in dupMap) dupOrder[kv.Value - baseCount] = kv.Key;
                        for (int k = 0; k < dupOrder.Length; k++) {
                            int src = dupOrder[k];
                            vertices.Add(vertices[src]);
                            if (normals.Count == baseCount + k) normals.Add(normals[src]);
                            if (tangents.Count == baseCount + k) tangents.Add(tangents[src]);
                            if (colors.Count == baseCount + k) colors.Add(colors[src]);
                        }
                        for (int t = 0; t < triCount; t++) {
                            if (!isRoofTri[t]) continue;
                            for (int k = 0; k < 3; k++) {
                                if (dupMap.TryGetValue(tris[t * 3 + k], out int mapped)) tris[t * 3 + k] = mapped;
                            }
                        }
                        if (vertices.Count >= 65535) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                        mesh.SetVertices(vertices);
                        if (normals.Count == vertices.Count) mesh.SetNormals(normals);
                        if (tangents.Count == vertices.Count) mesh.SetTangents(tangents);
                        if (colors.Count == vertices.Count) mesh.SetColors(colors);
                        mesh.SetTriangles(tris, 0, false);
                    }
                }
            }

            var uv = new Vector2[vertices.Count];
            for (int i = 0; i < baseCount; i++) {
                uv[i] = ProjectVertex(vertices[i], halfWidth, noseX, isCabFront, roofVert[i]);
            }
            foreach (var kv in dupMap) {
                uv[kv.Value] = ProjectVertex(vertices[kv.Key], halfWidth, noseX, isCabFront, true);
            }
            mesh.uv = uv;
        }

        static Vector2 ProjectVertex(Vector3 p, float halfWidth, float? noseX, bool isCabFront = false, bool isRoof = false) {
            float t = noseX.HasValue ? Mathf.Clamp01(1f - Mathf.Abs(p.x - noseX.Value) / CabSpan) : 0f;
            if (isRoof) {
                if (isCabFront) {
                    float roofHalf = Mathf.Max(0.4f, halfWidth - 0.42f);
                    float vRoof = 0.5f + Mathf.Clamp(p.z / roofHalf, -1f, 1f) * 0.43f;
                    return new Vector2(0.986f - 0.18f * t, vRoof);
                }
                return new Vector2(0.995f, 0.5f);
            }
            float sillT = p.y < 0.91f ? (0.91f - Mathf.Max(p.y, 0.49f)) / 0.42f : 0f;
            float roofT = p.y > 2.73f ? Mathf.Min((p.y - 2.73f) / 0.415f, 1f) : 0f;
            float effHalf = halfWidth - 0.34f * sillT * sillT - 0.34f * roofT * roofT;
            float outer = Mathf.Clamp01((Mathf.Abs(p.z) - effHalf + 0.14f) / 0.04f);
            float v = 0.5f + Mathf.Sign(p.z) * outer * (OuterBase + OuterSpan * (1f - t));
            return new Vector2(Mathf.Min(p.y, 3.152f) / 4f, v);
        }

        static readonly Dictionary<(EntityId meshId, int subMesh, Vector4 r0, Vector4 r1, Vector4 r2, float halfWidth, float noseKey), Mesh>
            ProjectedDoorMeshes = new();

        static void EnsureDoorsProjected(TrainLiveryBinding binding) {
            if (binding.DoorsProjected || binding.Doors.Count == 0) return;
            binding.DoorsProjected = true;
            if (!TrainConsist.TryStock(binding.Stock, out var stock)) return;
            float halfWidth = stock.Width * 0.5f;
            for (int i = 0; i < binding.Doors.Count; i++) {
                var slot = binding.Doors[i];
                if (slot.Renderer == null) continue;
                var mf = slot.Renderer.GetComponent<MeshFilter>();
                if (mf == null || mf.sharedMesh == null || !mf.sharedMesh.isReadable) continue;
                var source = mf.sharedMesh;
                if (slot.MaterialIndex < 0 || slot.MaterialIndex >= source.subMeshCount) continue;

                // Resolve enclosing car root so door vertices map to the same car-local
                // frame as StaticBody trainBody / StaticBody city_front.
                Transform car = null;
                float? noseX = null;
                for (var t = slot.Renderer.transform.parent; t != null; t = t.parent) {
                    if (binding.CarNoses.TryGetValue(t, out var nx)) {
                        car = t;
                        noseX = nx;
                        break;
                    }
                    if (t.name.StartsWith("Train", StringComparison.Ordinal) &&
                        !t.name.EndsWith("Part", StringComparison.Ordinal) &&
                        t.Find("StaticBody trainBody") != null) {
                        car = t;
                        break;
                    }
                }
                Matrix4x4 carLocal = car != null
                    ? car.worldToLocalMatrix * slot.Renderer.transform.localToWorldMatrix
                    : Matrix4x4.identity;
                float noseKey = noseX ?? float.PositiveInfinity;
                var key = (source.GetEntityId(), slot.MaterialIndex, carLocal.GetRow(0), carLocal.GetRow(1), carLocal.GetRow(2), halfWidth, noseKey);
                if (!ProjectedDoorMeshes.TryGetValue(key, out var projected) || projected == null) {
                    projected = UnityEngine.Object.Instantiate(source);
                    projected.name = source.name + " (DoorLiveryUV)";
                    projected.hideFlags = HideFlags.HideAndDontSave;
                    var vertices = projected.vertices;
                    var uv = projected.uv;
                    if (uv == null || uv.Length != vertices.Length) uv = new Vector2[vertices.Length];
                    var tris = projected.GetTriangles(slot.MaterialIndex);
                    var visited = new bool[vertices.Length];
                    for (int t = 0; t < tris.Length; t++) {
                        int vi = tris[t];
                        if (vi < 0 || vi >= vertices.Length || visited[vi]) continue;
                        visited[vi] = true;
                        var p = carLocal.MultiplyPoint3x4(vertices[vi]);
                        uv[vi] = ProjectVertex(p, halfWidth, noseX);
                    }
                    projected.uv = uv;
                    ProjectedDoorMeshes[key] = projected;
                }
                mf.sharedMesh = projected;
            }
        }

        static JObject profiles;
        const string BodyPaintPrefix = "trainBody:bands:";

        static void NoseDropAndSlope(float dist, float startDist, float endDist, float maxDrop, out float drop, out float slope) {
            if (dist >= startDist) {
                drop = 0f;
                slope = 0f;
                return;
            }
            float span = Mathf.Max(1e-4f, startDist - endDist);
            float s = (startDist - dist) / span;
            if (s <= 1f) {
                drop = maxDrop * Mathf.Pow(s, 1.6f);
                slope = (1.6f * maxDrop / span) * Mathf.Pow(s, 0.6f);
            } else {
                slope = 1.6f * maxDrop / span;
                drop = maxDrop * (1f + 1.6f * (s - 1f));
            }
        }

        static readonly Vector2[] GzaWrapPoints = BuildGzaWrapPoints();
        static Vector2[] BuildGzaWrapPoints() {
            const int n = 28;
            var pts = new Vector2[n + 1];
            Vector2 p0 = new(0.48f, 1.724f), p1 = new(1.02f, 1.762f), p2 = new(1.38f, 2.36f), p3 = new(1.72f, 3.16f);
            for (int i = 0; i <= n; i++) {
                float t = i / (float)n, u = 1f - t;
                pts[i] = u * u * u * p0 + 3f * u * u * t * p1 + 3f * u * t * t * p2 + t * t * t * p3;
            }
            return pts;
        }

        static float GzaWrapDistAtZ(float z) {
            var pts = GzaWrapPoints;
            if (z <= pts[0].y) return pts[0].x;
            if (z >= pts[pts.Length - 1].y) return pts[pts.Length - 1].x;
            for (int i = 0; i < pts.Length - 1; i++) {
                if (z >= pts[i].y && z <= pts[i + 1].y) {
                    float f = (z - pts[i].y) / Mathf.Max(1e-5f, pts[i + 1].y - pts[i].y);
                    return Mathf.Lerp(pts[i].x, pts[i + 1].x, f);
                }
            }
            return pts[pts.Length - 1].x;
        }

        static float GzaWrapZAtDist(float d) {
            var pts = GzaWrapPoints;
            if (d <= pts[0].x) return pts[0].y;
            if (d >= pts[pts.Length - 1].x) return pts[pts.Length - 1].y;
            for (int i = 0; i < pts.Length - 1; i++) {
                if (d >= pts[i].x && d <= pts[i + 1].x) {
                    float f = (d - pts[i].x) / Mathf.Max(1e-5f, pts[i + 1].x - pts[i].x);
                    return Mathf.Lerp(pts[i].y, pts[i + 1].y, f);
                }
            }
            return pts[pts.Length - 1].y;
        }

        static float DistToPolyline(float d, float z, Vector2[] pts) {
            float bestSq = float.PositiveInfinity;
            for (int i = 0; i < pts.Length - 1; i++) {
                float x0 = pts[i].x, y0 = pts[i].y;
                float dx = pts[i + 1].x - x0, dy = pts[i + 1].y - y0;
                float lenSq = dx * dx + dy * dy;
                float proj = lenSq > 0f ? Mathf.Clamp01(((d - x0) * dx + (z - y0) * dy) / lenSq) : 0f;
                float px = x0 + proj * dx - d, py = y0 + proj * dy - z;
                float sq = px * px + py * py;
                if (sq < bestSq) bestSq = sq;
            }
            return Mathf.Sqrt(bestSq);
        }

        static Color ReadMaterialColor(Material mat) {
            if (mat != null) {
                if (mat.HasProperty(GltfBaseColorId)) return mat.GetColor(GltfBaseColorId);
                if (mat.HasProperty(BaseColorId)) return mat.GetColor(BaseColorId);
                if (mat.HasProperty(ColorId)) return mat.GetColor(ColorId);
            }
            return new Color(0.969f, 0.976f, 0.988f, 1f);
        }

        static List<(float start, float end, string paint)> EffectiveBands(JToken profile, string stock, bool forDoors) {
            var list = new List<(float start, float end, string paint)>();
            bool hideSide = (bool?)profile?["hideSideLivery"] == true;
            if (!hideSide && stock != "D" && stock != "L") {
                list.Add((0.88f, 1.22f, "line"));
            }
            if (profile?["bands"] is JArray bands) {
                for (int i = 0; i < bands.Count; i++) {
                    if (bands[i] is not JArray b || b.Count < 3) continue;
                    float start = (float)b[0], end = (float)b[1];
                    string paint = (string)b[2];
                    bool explicitDoors = b.Count >= 4 && string.Equals((string)b[3], "doors", StringComparison.Ordinal);
                    if (!forDoors || explicitDoors || end <= 1.60f) list.Add((start, end, paint));
                }
            }
            return list.Count > 0 ? list : null;
        }

        static void BlendPixel(Color32[] pixels, int idx, Color32 c, float cov) {
            if (cov <= 0f) return;
            if (cov >= 0.999f) {
                pixels[idx] = c;
            } else {
                var dst = pixels[idx];
                pixels[idx] = new Color32(
                    (byte)Mathf.RoundToInt(dst.r * (1f - cov) + c.r * cov),
                    (byte)Mathf.RoundToInt(dst.g * (1f - cov) + c.g * cov),
                    (byte)Mathf.RoundToInt(dst.b * (1f - cov) + c.b * cov),
                    255);
            }
        }

        static Texture2D PaintBands(
            List<(float start, float end, string paint)> bands,
            Color body,
            string line,
            JArray noseCurve = null,
            string cabStyle = null,
            string maskHex = null,
            bool forDoors = false) {
            bool hasCurve = noseCurve != null && noseCurve.Count >= 3;
            bool isGzA = string.Equals(cabStyle, "gzA", StringComparison.Ordinal);
            bool hiRes = hasCurve || isGzA;
            int width = hiRes ? 1024 : 512;
            int rows = hiRes ? 1024 : 16;
            float startDist = hasCurve ? (float)noseCurve[0] : 0f;
            float endDist = hasCurve ? (float)noseCurve[1] : 0f;
            float maxDrop = hasCurve ? (float)noseCurve[2] : 0f;

            var pixels = new Color32[width * rows];
            Array.Fill(pixels, (Color32)body);

            int bandCount = bands?.Count ?? 0;
            var parsed = new (float start, float end, Color32 colour)[bandCount];
            for (int i = 0; i < bandCount; i++) {
                var (s, e, paint) = bands[i];
                ColorUtility.TryParseHtmlString(paint == "line" ? line : paint, out var colour);
                colour.a = 1f;
                parsed[i] = (s, e, (Color32)colour);
            }
            ColorUtility.TryParseHtmlString(line, out var lineCol); lineCol.a = 1f;
            var line32 = (Color32)lineCol;
            ColorUtility.TryParseHtmlString(string.IsNullOrEmpty(maskHex) ? "#30353e" : maskHex, out var maskCol); maskCol.a = 1f;
            var mask32 = (Color32)maskCol;

            float dzPerPx = 4f / width;
            float dxPerRow = CabSpan / (OuterSpan * rows);
            float pxDiag = 0.5f * Mathf.Sqrt(dzPerPx * dzPerPx + dxPerRow * dxPerRow);
            for (int y = 0; y < rows; y++) {
                float v = (y + 0.5f) / rows;
                float dv = Mathf.Abs(v - 0.5f);
                if (hiRes ? dv < 0.09f : y >= 6 && y < rows - 6) continue;
                float t = hiRes ? Mathf.Clamp01(1f - (dv - OuterBase) / OuterSpan) : 0f;
                float dist = CabSpan * (1f - t);
                float drop = 0f, slope = 0f;
                if (hasCurve) NoseDropAndSlope(dist, startDist, endDist, maxDrop, out drop, out slope);
                int rowOff = y * width;

                if (isGzA) {
                    float wrapMinZ = dist < 1.15f ? GzaWrapZAtDist(dist) : 0f;
                    for (int b = 0; b < parsed.Length; b++) {
                        var (start, end, c) = parsed[b];
                        if (end < 1.55f) continue;
                        float effStart = Mathf.Max(start, wrapMinZ);
                        int x0 = Mathf.Max(0, Mathf.FloorToInt((effStart - dzPerPx) * width / 4f));
                        int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((end + dzPerPx) * width / 4f));
                        for (int x = x0; x <= x1; x++) {
                            float z = (x + 0.5f) * dzPerPx;
                            float cov = Mathf.Min(
                                Mathf.Clamp01((z - effStart) / dzPerPx + 0.5f),
                                Mathf.Clamp01((end - z) / dzPerPx + 0.5f));
                            BlendPixel(pixels, rowOff + x, c, cov);
                        }
                    }

                    const float bendDist = 1.90f, bendSlope = 1.50f, cornerLen = 0.14f;
                    float u = bendDist - dist;
                    float gzaDrop = 0f, gzaSl = 0f;
                    if (u > 0f) {
                        if (u < cornerLen) {
                            gzaDrop = 0.5f * bendSlope * u * u / cornerLen;
                            gzaSl = bendSlope * u / cornerLen;
                        } else {
                            gzaDrop = bendSlope * (u - 0.5f * cornerLen);
                            gzaSl = bendSlope;
                        }
                    }
                    float sec = Mathf.Sqrt(1f + gzaSl * gzaSl);
                    float zMid = 1.23f - gzaDrop;
                    float aaPerp = 0.5f * Mathf.Sqrt(dzPerPx * dzPerPx + gzaSl * dxPerRow * gzaSl * dxPerRow) / sec;
                    for (int b = 0; b < parsed.Length; b++) {
                        var (start, end, c) = parsed[b];
                        if (end >= 1.55f) continue;
                        float pLo = start - 1.23f, pHi = end - 1.23f;
                        float zLo = zMid + pLo * sec, zHi = zMid + pHi * sec;
                        if (zHi + dzPerPx <= 0.505f) continue;
                        int x0 = Mathf.Max(0, Mathf.FloorToInt((Mathf.Max(zLo, 0.505f) - 2f * dzPerPx) * width / 4f));
                        int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((zHi + 2f * dzPerPx) * width / 4f));
                        for (int x = x0; x <= x1; x++) {
                            float z = (x + 0.5f) * dzPerPx;
                            float perp = (z - zMid) / sec;
                            float c0 = Mathf.Clamp01((perp - pLo) / (2f * aaPerp) + 0.5f);
                            float c1 = Mathf.Clamp01((pHi - perp) / (2f * aaPerp) + 0.5f);
                            float cMin = Mathf.Clamp01((z - 0.505f) / dzPerPx + 0.5f);
                            BlendPixel(pixels, rowOff + x, c, Mathf.Min(Mathf.Min(c0, c1), cMin));
                        }
                    }

                    if (!forDoors && dist >= 0.48f && dist <= 1.78f) {
                        int x0 = Mathf.Max(0, Mathf.FloorToInt(2.61f * width / 4f));
                        int x1 = Mathf.Min(width - 1, Mathf.FloorToInt(3.152f * width / 4f));
                        for (int x = x0; x <= x1; x++) {
                            float z = (x + 0.5f) * dzPerPx;
                            float dEdge = GzaWrapDistAtZ(z);
                            float cBack = Mathf.Clamp01((dEdge - dist) / (2f * pxDiag) + 0.5f);
                            float cBot = Mathf.Clamp01((z - 2.625f) / dzPerPx + 0.5f);
                            BlendPixel(pixels, rowOff + x, mask32, Mathf.Min(cBack, cBot));
                        }
                    }

                    if (dist >= 0.54f && dist <= 1.86f) {
                        int x0 = Mathf.Max(0, Mathf.FloorToInt(1.66f * width / 4f));
                        int x1 = Mathf.Min(width - 1, Mathf.FloorToInt(3.152f * width / 4f));
                        for (int x = x0; x <= x1; x++) {
                            float z = (x + 0.5f) * dzPerPx;
                            if (z < 1.6697f && dist < 0.5585f) continue;
                            if (dist < 0.2580f + 0.1800f * z - 0.006f) continue;
                            float halfW = Mathf.Lerp(0.0634f, 0.058f, Mathf.Clamp01((z - 1.74f) / 1.40f));
                            float dCurve = DistToPolyline(dist, z, GzaWrapPoints);
                            float cLine = Mathf.Clamp01((halfW - dCurve) / (2f * pxDiag) + 0.5f);
                            BlendPixel(pixels, rowOff + x, line32, cLine);
                        }
                    }
                    continue;
                }

                for (int b = 0; b < parsed.Length; b++) {
                    var (start, end, c) = parsed[b];
                    bool curved = hasCurve && end < 1.55f;
                    float shift = curved ? drop : 0f;
                    if (hasCurve) {
                        float edgeHalf = 0.5f * Mathf.Sqrt(dzPerPx * dzPerPx + (curved ? slope * dxPerRow * slope * dxPerRow : 0f));
                        float lo = start - shift;
                        float hi = end - shift;
                        float minZ = curved ? 0.505f : 0f;
                        if (hi + edgeHalf <= minZ) continue;
                        int x0 = Mathf.Max(0, Mathf.FloorToInt((Mathf.Max(lo, minZ) - edgeHalf) * width / 4f));
                        int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((hi + edgeHalf) * width / 4f));
                        float inv = 0.5f / edgeHalf;
                        for (int x = x0; x <= x1; x++) {
                            float z = (x + 0.5f) * dzPerPx;
                            float c0 = Mathf.Clamp01((z - lo) * inv + 0.5f);
                            float c1 = Mathf.Clamp01((hi - z) * inv + 0.5f);
                            float cMin = curved ? Mathf.Clamp01((z - minZ) / dzPerPx + 0.5f) : 1f;
                            BlendPixel(pixels, rowOff + x, c, Mathf.Min(Mathf.Min(c0, c1), cMin));
                        }
                    } else {
                        int x0 = Mathf.Max(0, Mathf.RoundToInt(start * width / 4f));
                        int x1 = Mathf.Min(width, Mathf.RoundToInt(end * width / 4f));
                        if (x1 > x0) Array.Fill(pixels, c, rowOff + x0, x1 - x0);
                    }
                }
            }
            if (isGzA && !forDoors) {
                const float uRear = 0.986f, uSpan = 0.18f, archHalfW = 0.058f;
                int xStart = Mathf.CeilToInt(0.800f * width);
                int xEnd = Mathf.Min(width - 1, Mathf.CeilToInt(0.990f * width));
                float dxRoofPx = CabSpan / (uSpan * width);
                for (int y = 0; y < rows; y++) {
                    float v = (y + 0.5f) / rows;
                    float ny = Mathf.Clamp((v - 0.5f) / 0.43f, -1f, 1f);
                    float dArch = 1.72f + 0.18f * (1f - ny * ny);
                    int rowOff = y * width;
                    for (int x = xStart; x <= xEnd; x++) {
                        float u = (x + 0.5f) / width;
                        float dRoof = CabSpan * (1f - (uRear - u) / uSpan);
                        float cFill = Mathf.Clamp01((dArch - dRoof) / (2f * dxRoofPx) + 0.5f);
                        BlendPixel(pixels, rowOff + x, mask32, cFill);
                        float cArch = Mathf.Clamp01((archHalfW - Mathf.Abs(dRoof - dArch)) / (2f * dxRoofPx) + 0.5f);
                        BlendPixel(pixels, rowOff + x, line32, cArch);
                    }
                }
            }
            var map = new Texture2D(width, rows, TextureFormat.RGBA32, true) {
                name = "Train body bands", hideFlags = HideFlags.HideAndDontSave,
                filterMode = FilterMode.Trilinear, wrapMode = TextureWrapMode.Clamp,
                anisoLevel = hiRes ? 8 : 1,
            };
            map.SetPixels32(pixels);
            map.Apply(true, true);
            return map;
        }

        // Each pooled body material owns its paint map. Badge and LCD maps
        // belong to their shared caches and must survive a consist eviction.
        public static void ReleaseMaterial(Material material) {
            if (material == null) return;
            if (material.name.StartsWith(BodyPaintPrefix, StringComparison.Ordinal)) {
                var map = material.GetTexture(material.HasProperty(GltfBaseTextureId) ? GltfBaseTextureId : BaseMapId);
                if (Application.isPlaying) UnityEngine.Object.Destroy(map);
                else UnityEngine.Object.DestroyImmediate(map);
            }
            if (Application.isPlaying) UnityEngine.Object.Destroy(material);
            else UnityEngine.Object.DestroyImmediate(material);
        }

        static void ApplyCityPaint(TrainLiveryBinding binding, string city, string line,
            Dictionary<string, Material> pool, List<Material> owned, bool recapture) {
            if (string.IsNullOrEmpty(binding.Stock)) return;
            profiles ??= JObject.Parse(Resources.Load<TextAsset>("TrainCityLiveries").text);
            var profile = profiles[city]?[binding.Stock];
            var sectionSource = binding.Stock == "L" ? profiles["guangzhou"]["L"] : profile;
            var section = sectionSource?["section"] as JArray;
            binding.Section?.Apply(section);
            binding.FitCrewHinges?.Invoke(section == null ? Vector3.zero :
                new Vector3((float)section[0], (float)section[1], (float)section[2]));
            bool hideSideLivery = (bool?)profile?["hideSideLivery"] == true ||
                (binding.Stock != "D" && binding.Stock != "L");
            for (int i = 0; i < binding.SideLivery.Count; i++) {
                var mr = binding.SideLivery[i];
                if (mr == null) continue;
                if (mr.sharedMaterials != null && mr.sharedMaterials.Length == 1)
                    mr.gameObject.SetActive(!hideSideLivery);
                else
                    mr.enabled = !hideSideLivery;
            }
            var noseCurve = profile?["noseCurve"] as JArray;
            string cabStyle = (string)profile?["cabStyle"];
            string maskHex = (string)profile?["mask"];
            void Paint(
                List<TrainLiveryBinding.Slot> slots,
                string role,
                List<(float start, float end, string paint)> bands = null,
                JArray curve = null,
                string style = null,
                bool forDoors = false) {
                if (slots.Count == 0) return;
                bool hasProfileColour = ColorUtility.TryParseHtmlString((string)profile?[role == "aisle" ? "floor" : role], out var colour);
                if (hasProfileColour && role == "aisle") colour = (colour.linear * .84f).gamma;
                bool textured = bands != null || !string.IsNullOrEmpty(style);
                bool active = hasProfileColour || (textured && (role == "body" || role == "door"));
                string label = (textured ? BodyPaintPrefix + role + ":" + line : "trainBody:" + role) + "|" + city + "|" + binding.Stock;
                foreach (var slot in slots) {
                    if (slot.Renderer == null || slot.Template == null) continue;
                    if (!active) {
                        AssignSlot(slot, slot.Template, recapture);
                        continue;
                    }
                    var baseColour = hasProfileColour ? colour : ReadMaterialColor(slot.Template);
                    baseColour.a = 1;
                    string key = label + "|" + slot.Template.GetEntityId();
                    if (!pool.TryGetValue(key, out var mat) || mat == null) {
                        // Painted passenger fittings must not inherit a brushed
                        // stainless shader from the original bench or lamp bezel.
                        if (binding.Details.ContainsKey(role)) {
                            mat = new Material(StationCommonMaterials.FindSectionLitShader());
                            mat.SetFloat("_Cull", 0);
                            mat.SetFloat("_Metallic", .03f);
                            mat.SetFloat("_Smoothness", role == "seat" ? .56f : role == "floor" || role == "aisle" ? .14f : .42f);
                        } else mat = new Material(slot.Template);
                        mat.name = label;
                        mat.hideFlags = HideFlags.HideAndDontSave;
                        SetMaterialColor(mat, textured ? Color.white : baseColour);
                        if (textured) {
                            int id = mat.HasProperty(GltfBaseTextureId) ? GltfBaseTextureId : BaseMapId;
                            mat.SetTexture(id, PaintBands(bands, baseColour, line, curve, style, maskHex, forDoors));
                        }
                        pool[key] = mat;
                        owned?.Add(mat);
                    }
                    AssignSlot(slot, mat, recapture);
                }
            }
            var bodyBands = EffectiveBands(profile, binding.Stock, forDoors: false);
            var doorBands = EffectiveBands(profile, binding.Stock, forDoors: true);
            Paint(binding.Body, "body", bodyBands, noseCurve, cabStyle, forDoors: false);
            Paint(binding.Doors, "door", doorBands, doorBands != null ? noseCurve : null, cabStyle, forDoors: true);
            Paint(binding.Mask, "mask");
            foreach (var pair in binding.Details) Paint(pair.Value, pair.Key);
            foreach (var front in binding.Fronts.Values)
                front.Apply(city + binding.Stock, profile, pool, owned, recapture);
        }

        public static void Apply(
            TrainLiveryBinding binding,
            string lineId,
            string lineColourHex,
            string city,
            Dictionary<string, Material> materialPool,
            List<Material> ownedMaterials,
            bool recaptureVisibility,
            TrainScreenRouteInfo routeInfo = default) {
            if (binding == null) return;
            string normCity = StationCityStyles.Normalize(city);
            string normHex = TrainMarkTextureCache.NormalizeHex(lineColourHex);
            if (binding.City != normCity || binding.LineColour != normHex)
                ApplyCityPaint(binding, normCity, normHex, materialPool, ownedMaterials, recaptureVisibility);
            binding.LineId = lineId ?? "";
            binding.LineColour = normHex;
            binding.City = normCity;

            // 1. Live line livery colour (opaque) + Type B harmonised lower cab accent band.
            if (binding.Livery.Count > 0 || binding.CabAccent.Count > 0) {
                Color srgb = ColorUtility.TryParseHtmlString(normHex, out var parsed)
                    ? parsed
                    : new Color(0.184f, 0.494f, 0.949f, 1f);
                srgb.a = 1f;
                for (int i = 0; i < binding.Livery.Count; i++) {
                    var slot = binding.Livery[i];
                    if (slot.Renderer == null || slot.Template == null) continue;
                    string poolKey = "livery|" + slot.Template.GetEntityId() + "|" + normHex;
                    if (!materialPool.TryGetValue(poolKey, out var mat) || mat == null) {
                        mat = new Material(slot.Template) {
                            name = "lineLivery:" + normHex,
                            hideFlags = HideFlags.HideAndDontSave,
                        };
                        SetMaterialColor(mat, srgb);
                        materialPool[poolKey] = mat;
                        ownedMaterials?.Add(mat);
                    }
                    AssignSlot(slot, mat, recaptureVisibility);
                }
                if (binding.CabAccent.Count > 0) {
                    Color accent = DeriveCabAccent(srgb);
                    for (int i = 0; i < binding.CabAccent.Count; i++) {
                        var slot = binding.CabAccent[i];
                        if (slot.Renderer == null || slot.Template == null) continue;
                        string poolKey = "cabAccent|" + slot.Template.GetEntityId() + "|" + normHex;
                        if (!materialPool.TryGetValue(poolKey, out var mat) || mat == null) {
                            mat = new Material(slot.Template) {
                                name = "bCabAccent:" + normHex,
                                hideFlags = HideFlags.HideAndDontSave,
                            };
                            SetMaterialColor(mat, accent);
                            materialPool[poolKey] = mat;
                            ownedMaterials?.Add(mat);
                        }
                        AssignSlot(slot, mat, recaptureVisibility);
                    }
                }
            }

            // 2. Shared 3-slot cab trainMark (blank for cities using separate decals).
            if (binding.CityMark.Count > 0) {
                bool blank = normCity == "chongqing" || normCity == "nanjing";
                Texture2D markTex = null;
                if (blank) {
                    markTex = TrainMarkTextureCache.ClearTransparentTexture();
                } else {
                    string key = TrainMarkTextureCache.CityMarkKey(normCity);
                    // These fixed emblems ship with the player so the first visible cab
                    // can display them even before the WebView is available.
                    if (StationCityStyles.HasReferenceWayfinding(normCity)) {
                        if (!BakedCityMarks.TryGetValue(normCity, out markTex) || markTex == null) {
                            markTex = Resources.Load<Texture2D>("CityTrainMarks/" + normCity);
                            BakedCityMarks[normCity] = markTex;
                        }
                    }
                    if (markTex == null && !TrainMarkTextureCache.TryGet(key, out markTex)) {
                        if (!TrainMarkTextureCache.RequestIfMissing(new TrainMarkRequestItem {
                            Key = key, Kind = "city", City = normCity,
                        }) || !TrainMarkTextureCache.TryGet(key, out markTex)) {
                            // Keep baked Guangzhou texture on Guangzhou while request is pending; clear other cities to avoid wrong emblem flash.
                            if (normCity != StationCityStyles.DefaultCity) markTex = TrainMarkTextureCache.ClearTransparentTexture();
                        }
                    }
                }
                ApplyMarkSlots(binding.CityMark, "cityMark|" + normCity + "|" + (markTex != null ? markTex.GetEntityId() : 0),
                    "trainMark:" + normCity, markTex, materialPool, ownedMaterials, recaptureVisibility);
            }

            // 3. Chongqing line-numbered cab badge (only active for city == "chongqing").
            if (binding.ChongqingMark.Count > 0) {
                Texture2D cqTex;
                if (normCity == "chongqing") {
                    string key = TrainMarkTextureCache.ChongqingMarkKey(binding.LineId, normHex);
                    if (!TrainMarkTextureCache.TryGet(key, out cqTex)) {
                        if (!TrainMarkTextureCache.RequestIfMissing(new TrainMarkRequestItem {
                            Key = key, Kind = "chongqing", City = normCity, LineId = binding.LineId, Colour = normHex,
                        }) || !TrainMarkTextureCache.TryGet(key, out cqTex)) {
                            cqTex = TrainMarkTextureCache.ClearTransparentTexture();
                        }
                    }
                } else {
                    cqTex = TrainMarkTextureCache.ClearTransparentTexture();
                }
                ApplyMarkSlots(binding.ChongqingMark, "cqMark|" + binding.LineId + "|" + normHex + "|" + cqTex.GetEntityId(),
                    "chongqingTrainMark:" + binding.LineId, cqTex, materialPool, ownedMaterials, recaptureVisibility);
            }

            // 4. Nanjing side emblem (only active for city == "nanjing").
            if (binding.NanjingMark.Count > 0) {
                Texture2D njTex;
                if (normCity == "nanjing") {
                    string key = TrainMarkTextureCache.NanjingMarkKey();
                    if (!TrainMarkTextureCache.TryGet(key, out njTex)) {
                        if (!TrainMarkTextureCache.RequestIfMissing(new TrainMarkRequestItem {
                            Key = key, Kind = "nanjing", City = normCity,
                        }) || !TrainMarkTextureCache.TryGet(key, out njTex)) {
                            njTex = TrainMarkTextureCache.ClearTransparentTexture();
                        }
                    }
                } else {
                    njTex = TrainMarkTextureCache.ClearTransparentTexture();
                }
                ApplyMarkSlots(binding.NanjingMark, "njMark|" + normCity + "|" + njTex.GetEntityId(),
                    "nanjingTrainMark:" + normCity, njTex, materialPool, ownedMaterials, recaptureVisibility);
            }

            // 5. City- and line-adaptive passenger cabin screens (over-door route LCD, sidewall TV, gangway LED, network map).
            ApplyCabinScreenSlots(
                binding.RouteScreen,
                TrainMarkTextureCache.CabinRouteKey(normCity, binding.LineId, normHex, routeInfo),
                "cabinRoute",
                normCity,
                binding.LineId,
                normHex,
                routeInfo,
                "cabinRouteArtwork:" + normCity + ":" + binding.LineId,
                materialPool,
                ownedMaterials,
                recaptureVisibility);
            ApplyCabinScreenSlots(
                binding.TvScreen,
                TrainMarkTextureCache.CabinTvKey(normCity, binding.LineId, normHex, routeInfo),
                "cabinTv",
                normCity,
                binding.LineId,
                normHex,
                routeInfo,
                "cabinTvArtwork:" + normCity + ":" + binding.LineId,
                materialPool,
                ownedMaterials,
                recaptureVisibility);
            ApplyCabinScreenSlots(
                binding.GangwayScreen,
                TrainMarkTextureCache.CabinGangwayKey(normCity, binding.LineId, normHex, routeInfo),
                "cabinGangway",
                normCity,
                binding.LineId,
                normHex,
                routeInfo,
                "cabinGangwayArtwork:" + normCity + ":" + binding.LineId,
                materialPool,
                ownedMaterials,
                recaptureVisibility);
            ApplyCabinScreenSlots(
                binding.NetworkMap,
                TrainMarkTextureCache.CabinNetworkMapKey(normCity),
                "cabinNetworkMap",
                normCity,
                binding.LineId,
                normHex,
                default,
                "cabinNetworkMap:" + normCity,
                materialPool,
                ownedMaterials,
                recaptureVisibility);

            // 6. Direct in-game station finishes (e.g. Type D hardwood cab end bulkhead).
            if (binding.StationFinishes.Count > 0) {
                var finishes = StationCellRenderer.CurrentFinishes;
                for (int i = 0; i < binding.StationFinishes.Count; i++) {
                    var item = binding.StationFinishes[i];
                    if (item.Slot.Renderer == null) continue;
                    if (finishes == null || !finishes.IsKnown(item.FinishId)) continue;
                    string poolKey = "stationFinish|" + item.FinishId;
                    if (!materialPool.TryGetValue(poolKey, out var mat) || mat == null) {
                        var sourceMat = finishes.For(item.FinishId);
                        if (sourceMat == null) continue;
                        mat = new Material(sourceMat) {
                            name = "trainFinish:" + item.FinishId,
                            hideFlags = HideFlags.HideAndDontSave,
                        };
                        if (mat.HasProperty(VertexColorWeightId)) mat.SetFloat(VertexColorWeightId, 0f);
                        materialPool[poolKey] = mat;
                        ownedMaterials?.Add(mat);
                    }
                    AssignSlot(item.Slot, mat, recaptureVisibility);
                }
            }
        }

        static void ApplyCabinScreenSlots(
            List<TrainLiveryBinding.Slot> slots,
            string cacheKey,
            string kind,
            string normCity,
            string lineId,
            string normHex,
            TrainScreenRouteInfo routeInfo,
            string matName,
            Dictionary<string, Material> materialPool,
            List<Material> ownedMaterials,
            bool recaptureVisibility) {
            if (slots == null || slots.Count == 0) return;
            Texture2D tex = null;
            if (!TrainMarkTextureCache.TryGet(cacheKey, out tex)) {
                if (TrainMarkTextureCache.RequestIfMissing(new TrainMarkRequestItem {
                    Key = cacheKey,
                    Kind = kind,
                    City = normCity,
                    LineId = lineId,
                    Colour = normHex,
                    Route = routeInfo,
                })) {
                    TrainMarkTextureCache.TryGet(cacheKey, out tex);
                }
            }
            // Keep baked Guangzhou texture on slot.Template until the live city/line canvas arrives.
            ApplyMarkSlots(
                slots,
                cacheKey + "|" + (tex != null ? tex.GetEntityId() : 0),
                matName,
                tex,
                materialPool,
                ownedMaterials,
                recaptureVisibility,
                bindEmissive: true);
        }

        static void ApplyMarkSlots(
            List<TrainLiveryBinding.Slot> slots,
            string keyPrefix,
            string matName,
            Texture2D tex,
            Dictionary<string, Material> materialPool,
            List<Material> ownedMaterials,
            bool recaptureVisibility,
            bool bindEmissive = false) {
            for (int i = 0; i < slots.Count; i++) {
                var slot = slots[i];
                if (slot.Renderer == null || slot.Template == null) continue;
                if (tex == null) {
                    AssignSlot(slot, slot.Template, recaptureVisibility);
                    continue;
                }
                string poolKey = keyPrefix + "|" + slot.Template.GetEntityId();
                if (!materialPool.TryGetValue(poolKey, out var mat) || mat == null) {
                    mat = new Material(slot.Template) {
                        name = matName,
                        hideFlags = HideFlags.HideAndDontSave,
                    };
                    if (mat.HasProperty(GltfBaseTextureId)) mat.SetTexture(GltfBaseTextureId, tex);
                    if (mat.HasProperty(BaseMapId)) mat.SetTexture(BaseMapId, tex);
                    if (mat.HasProperty(MainTexId)) mat.SetTexture(MainTexId, tex);
                    if (bindEmissive) {
                        if (mat.HasProperty(GltfEmissiveTextureId)) mat.SetTexture(GltfEmissiveTextureId, tex);
                        if (mat.HasProperty(EmissionMapId)) mat.SetTexture(EmissionMapId, tex);
                    }
                    // Keep identity texture transform on cloned mark/screen materials.
                    mat.mainTextureScale = Vector2.one;
                    mat.mainTextureOffset = Vector2.zero;
                    if (mat.HasProperty(GltfBaseTextureStId)) mat.SetVector(GltfBaseTextureStId, IdentityTexSt);
                    if (mat.HasProperty(BaseMapStId)) mat.SetVector(BaseMapStId, IdentityTexSt);
                    if (mat.HasProperty(MainTexStId)) mat.SetVector(MainTexStId, IdentityTexSt);
                    if (bindEmissive) {
                        if (mat.HasProperty(GltfEmissiveTextureStId)) mat.SetVector(GltfEmissiveTextureStId, IdentityTexSt);
                        if (mat.HasProperty(EmissionMapStId)) mat.SetVector(EmissionMapStId, IdentityTexSt);
                    }
                    materialPool[poolKey] = mat;
                    ownedMaterials?.Add(mat);
                }
                AssignSlot(slot, mat, recaptureVisibility);
            }
        }

        static void AssignSlot(TrainLiveryBinding.Slot slot, Material mat, bool recaptureVisibility) {
            var mats = slot.Renderer.sharedMaterials;
            if (mats == null || slot.MaterialIndex < 0 || slot.MaterialIndex >= mats.Length) return;
            if (ReferenceEquals(mats[slot.MaterialIndex], mat)) return;
            mats[slot.MaterialIndex] = mat;
            slot.Renderer.sharedMaterials = mats;
            if (recaptureVisibility) {
                var visTarget = slot.Renderer.GetComponentInParent<StationVisibilityTarget>();
                if (visTarget != null) visTarget.Recapture(slot.Renderer);
            }
        }
    }

    /// <summary>Routes browser-painted <c>train.markChunk</c> / <c>train.markReady</c> replies into <see cref="TrainMarkTextureCache"/>.</summary>
    public sealed class TrainMarkCommandHandler : IStationCommandHandler {
        public string Capability => "train-marks";

        public bool Handles(string type) => TrainMarkTextureCache.IsMarkCommand(type);

        public bool TryHandle(StationCommand command, JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = null;
            rejectReason = null;
            if (command == null) return true;
            TrainMarkTextureCache.HandleCommand(command.Type, payload);
            return true;
        }
    }

    public static class TrainMarkArtworkPacket {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() {
            StationCommandHandlers.Add(new TrainMarkCommandHandler());
        }
    }
}
