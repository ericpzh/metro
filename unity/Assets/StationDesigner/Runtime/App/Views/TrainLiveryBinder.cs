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
    /// line colour and city cab artwork (<c>lineLivery</c>, <c>bCabAccent</c>,
    /// <c>trainMark</c>, <c>chongqingTrainMark</c>, <c>nanjingTrainMark</c>).
    /// </summary>
    public sealed class TrainLiveryBinding {
        public struct Slot {
            public MeshRenderer Renderer;
            public int MaterialIndex;
            public Material Template;
        }

        public string LineId = "";
        public string LineColour = "";
        public string City = StationCityStyles.DefaultCity;
        public readonly List<Slot> Livery = new List<Slot>();
        public readonly List<Slot> CabAccent = new List<Slot>();
        public readonly List<Slot> CityMark = new List<Slot>();
        public readonly List<Slot> ChongqingMark = new List<Slot>();
        public readonly List<Slot> NanjingMark = new List<Slot>();
        public readonly List<Slot> DoorWarnAmber = new List<Slot>();
        public readonly List<Slot> DoorWarnRed = new List<Slot>();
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

    public struct TrainMarkRequestItem {
        public string Key;
        public string Kind; // "city" | "chongqing" | "nanjing"
        public string City;
        public string LineId;
        public string Colour;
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
                                // Three.js GLTFExporter pre-flips CanvasTexture PNGs while keeping Three.js
                                // v=1-top mesh UVs, and glTFast imports those mesh UVs as v_unity = 1 - v_gltf
                                // (so mesh top samples v_unity = 0 and mesh bottom samples v_unity = 1).
                                // Runtime canvas PNGs decoded by LoadImage have PNG row 0 at v_unity = 1, so
                                // flip vertically once at decode time to match the imported glTFast mark UVs.
                                FlipVertical(tex);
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
        static readonly int BaseMapStId = Shader.PropertyToID("_BaseMap_ST");
        static readonly int MainTexStId = Shader.PropertyToID("_MainTex_ST");
        static readonly int GltfBaseTextureStId = Shader.PropertyToID("baseColorTexture_ST");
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

        public static TrainLiveryBinding Capture(GameObject consistRoot) {
            var binding = new TrainLiveryBinding();
            if (consistRoot == null) return binding;
            var renderers = consistRoot.GetComponentsInChildren<MeshRenderer>(includeInactive: true);
            for (int r = 0; r < renderers.Length; r++) {
                var mr = renderers[r];
                if (mr == null) continue;
                var mats = mr.sharedMaterials;
                if (mats == null) continue;
                for (int m = 0; m < mats.Length; m++) {
                    var mat = mats[m];
                    string name = BaseMaterialName(mat);
                    if (string.Equals(name, "lineLivery", StringComparison.Ordinal)) {
                        binding.Livery.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "bCabAccent", StringComparison.Ordinal)) {
                        binding.CabAccent.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "trainMark", StringComparison.Ordinal)) {
                        binding.CityMark.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "chongqingTrainMark", StringComparison.Ordinal)) {
                        binding.ChongqingMark.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "nanjingTrainMark", StringComparison.Ordinal)) {
                        binding.NanjingMark.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabButtonAmber", StringComparison.Ordinal)) {
                        if (mat.HasProperty("_EmissionColor")) mat.EnableKeyword("_EMISSION");
                        binding.DoorWarnAmber.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    } else if (string.Equals(name, "cabEmergencyRed", StringComparison.Ordinal)) {
                        if (mat.HasProperty("_EmissionColor")) mat.EnableKeyword("_EMISSION");
                        binding.DoorWarnRed.Add(new TrainLiveryBinding.Slot { Renderer = mr, MaterialIndex = m, Template = mat });
                    }
                }
            }
            return binding;
        }

        public static void Apply(
            TrainLiveryBinding binding,
            string lineId,
            string lineColourHex,
            string city,
            Dictionary<string, Material> materialPool,
            List<Material> ownedMaterials,
            bool recaptureVisibility) {
            if (binding == null) return;
            string normCity = StationCityStyles.Normalize(city);
            string normHex = TrainMarkTextureCache.NormalizeHex(lineColourHex);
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
        }

        static void ApplyMarkSlots(
            List<TrainLiveryBinding.Slot> slots,
            string keyPrefix,
            string matName,
            Texture2D tex,
            Dictionary<string, Material> materialPool,
            List<Material> ownedMaterials,
            bool recaptureVisibility) {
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
                    // Keep identity texture transform on cloned mark materials (vertical orientation
                    // for glTFast's v_unity = 1 - v_gltf UVs is applied at PNG decode time).
                    mat.mainTextureScale = Vector2.one;
                    mat.mainTextureOffset = Vector2.zero;
                    if (mat.HasProperty(GltfBaseTextureStId)) mat.SetVector(GltfBaseTextureStId, IdentityTexSt);
                    if (mat.HasProperty(BaseMapStId)) mat.SetVector(BaseMapStId, IdentityTexSt);
                    if (mat.HasProperty(MainTexStId)) mat.SetVector(MainTexStId, IdentityTexSt);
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
