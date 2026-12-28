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
        public readonly Dictionary<string, List<Slot>> Details = new Dictionary<string, List<Slot>>();
        public readonly List<Transform> Dividers = new List<Transform>();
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

        static void SetMaterialColor(Material mat, Color srgb) {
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

        // Type B's screen slopes back 180 mm per metre. Locate the post
        // from the combined seal's sill so both cab ends use the same fit.
        static Transform ScreenPost(MeshRenderer frame) {
            const string label = "b-cab-windscreen-divider";
            var existing = frame.transform.Find(label);
            if (existing != null) return existing;
            var bounds = frame.GetComponent<MeshFilter>().sharedMesh.bounds;
            float sign = Mathf.Sign(bounds.center.x);
            var post = new GameObject(label);
            post.transform.SetParent(frame.transform, false);
            post.transform.localPosition = new Vector3(bounds.center.x + sign * (bounds.extents.x - .084f), 2.163f, 0);
            post.transform.localScale = new Vector3(.024f, 1.058f, .086f);
            post.transform.localRotation = Quaternion.Euler(0, 0, sign * Mathf.Atan(.18f) * Mathf.Rad2Deg);
            post.AddComponent<MeshFilter>().sharedMesh = OpeningBuilder.UnitCube;
            post.AddComponent<MeshRenderer>().sharedMaterial = frame.sharedMaterial;
            post.SetActive(false);
            return post.transform;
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
                    if (detail != null) {
                        if (!binding.Details.TryGetValue(detail, out var parts))
                            binding.Details[detail] = parts = new List<TrainLiveryBinding.Slot>();
                        parts.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                        if (stock == "B" && mr.name == "StaticBody city_frame")
                            binding.Dividers.Add(ScreenPost(mr));
                    } else if (name == "trainBody" || name == "bCabGraphite") {
                        // Compaction leaves the passenger and crew door hierarchies independent.
                        var slots = name == "bCabGraphite" ? binding.Mask :
                            mr.name == "StaticBody trainBody" ? binding.Body : binding.Doors;
                        slots.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "lineLivery", StringComparison.Ordinal)) {
                        binding.Livery.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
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
            return binding;
        }

        // Same height and lateral projection as game/src/render/trainCityLivery.ts.
        // Only the newly combined car mesh receives UVs. Imported assets and
        // moving leaves stay untouched, and all cities share the same mesh.
        internal static void ProjectBody(Mesh mesh, float halfWidth) {
            var vertices = mesh.vertices;
            var uv = new Vector2[vertices.Length];
            for (int i = 0; i < vertices.Length; i++) {
                var p = vertices[i];
                float outer = Mathf.Clamp((Mathf.Abs(p.z) - halfWidth + .15f) * 4, 0, .5f);
                uv[i] = new Vector2(p.y / 4, .5f + Mathf.Sign(p.z) * outer);
            }
            mesh.uv = uv;
        }

        static JObject profiles;
        const string BodyPaintPrefix = "trainBody:bands:";

        static Texture2D PaintBands(JArray bands, Color body, string line) {
            const int width = 512, rows = 16;
            var pixels = new Color32[width * rows];
            Array.Fill(pixels, (Color32)body);
            foreach (var band in bands) {
                int start = Mathf.RoundToInt((float)band[0] * width / 4);
                int end = Mathf.RoundToInt((float)band[1] * width / 4);
                string paint = (string)band[2];
                ColorUtility.TryParseHtmlString(paint == "line" ? line : paint, out var colour);
                for (int y = 0; y < rows; y++) {
                    if (y >= 6 && y < rows - 6) continue;
                    Array.Fill(pixels, (Color32)colour, y * width + start, end - start);
                }
            }
            var map = new Texture2D(width, rows, TextureFormat.RGBA32, true) {
                name = "Train body bands", hideFlags = HideFlags.HideAndDontSave,
                filterMode = FilterMode.Trilinear, wrapMode = TextureWrapMode.Clamp,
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
            void Paint(List<TrainLiveryBinding.Slot> slots, string role, JArray bands = null) {
                if (slots.Count == 0) return;
                bool active = ColorUtility.TryParseHtmlString((string)profile?[role == "aisle" ? "floor" : role], out var colour);
                if (role == "aisle") colour = (colour.linear * .84f).gamma;
                colour.a = 1;
                string label = (bands != null ? BodyPaintPrefix + line : "trainBody:" + role) + "|" + city + "|" + binding.Stock;
                foreach (var slot in slots) {
                    if (slot.Renderer == null || slot.Template == null) continue;
                    if (!active) {
                        AssignSlot(slot, slot.Template, recapture);
                        continue;
                    }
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
                        SetMaterialColor(mat, bands == null ? colour : Color.white);
                        if (bands != null) {
                            int id = mat.HasProperty(GltfBaseTextureId) ? GltfBaseTextureId : BaseMapId;
                            mat.SetTexture(id, PaintBands(bands, colour, line));
                        }
                        pool[key] = mat;
                        owned?.Add(mat);
                    }
                    AssignSlot(slot, mat, recapture);
                }
            }
            var bands = profile?["bands"] as JArray;
            Paint(binding.Body, "body", bands != null && bands.Count > 0 ? bands : null);
            Paint(binding.Doors, "door");
            Paint(binding.Mask, "mask");
            foreach (var pair in binding.Details) Paint(pair.Value, pair.Key);
            float offset = (float?)profile?["divider"] ?? 0;
            foreach (var post in binding.Dividers) {
                var pos = post.localPosition;
                pos.z = Mathf.Sign(pos.x) * offset;
                post.localPosition = pos;
                post.GetComponent<MeshRenderer>().sharedMaterial = post.parent.GetComponent<MeshRenderer>().sharedMaterial;
                post.gameObject.SetActive(offset != 0);
            }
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
                        mat = new Material(finishes.For(item.FinishId)) {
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
