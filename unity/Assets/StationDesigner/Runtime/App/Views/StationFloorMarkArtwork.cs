using System;
using System.Collections.Generic;
using Metro.Build;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>Resolved line identity printed on one direction floor-mark arrow.</summary>
    public struct FloorMarkLineInfo {
        public string LineId;
        public string LineName;
        public string Colour;
        public string ContentKey;
    }

    /// <summary>Optional test/headless provider for <see cref="StationFloorMarkArtwork"/>.</summary>
    public interface IFloorMarkProvider {
        bool TryProvide(FloorMarkLineInfo info, out Texture2D texture);
    }

    /// <summary>
    /// Shared texture/material cache and Bridge v2 out-of-band provider for direction
    /// floor-mark arrows (<c>floor-mark</c> with <c>variant: "direction"</c>).
    ///
    /// Mirrors Web's <c>floorMarkLine</c> + <c>drawFloorMark</c> (<c>floorMarkArt.ts</c>):
    /// - Resolves the module's bound <c>cfg.line</c> against <see cref="StationDocument.Lines"/>
    ///   (falling back to Line 5, then the first line, then the default red Line 5).
    /// - Synthesizes an immediate arrow texture in the resolved line's colour so previews and
    ///   newly placed arrows show the right colour on frame 0 (and in headless EditMode).
    /// - Requests the exact 768×512 browser-painted PNG (<c>floorMarkRequest</c> →
    ///   <c>floorMark.chunk</c> / <c>floorMark.ready</c>) and upgrades the cached
    ///   <see cref="Texture2D"/> in-place so every placed chunk, preview ghost, visibility
    ///   clone, and exploded-view tray updates without re-batching.
    /// </summary>
    public static class StationFloorMarkArtwork {
        public const int MaxChunkChars = 48 * 1024;
        public const string DefaultLineId = "5";
        public const string DefaultLineName = "5\u53f7\u7ebf"; // 5号线
        public const string DefaultColour = "#c8102e";

        const int FallbackWidth = 192;
        const int FallbackHeight = 128;

        static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");
        static readonly int MainTexId = Shader.PropertyToID("_MainTex");
        static readonly int GltfBaseTextureId = Shader.PropertyToID("baseColorTexture");
        static readonly int BaseMapStId = Shader.PropertyToID("_BaseMap_ST");
        static readonly int MainTexStId = Shader.PropertyToID("_MainTex_ST");
        static readonly int GltfBaseTextureStId = Shader.PropertyToID("baseColorTexture_ST");
        static readonly Vector4 IdentityTexSt = new Vector4(1f, 1f, 0f, 0f);
        static readonly Color32 BorderColor = new Color32(0x28, 0x36, 0x3d, 0xff);

        static readonly Dictionary<string, Texture2D> Textures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
        static readonly Dictionary<string, Material> Materials = new Dictionary<string, Material>(StringComparer.Ordinal);
        static readonly HashSet<string> PaintedKeys = new HashSet<string>(StringComparer.Ordinal);
        static readonly HashSet<string> InFlightKeys = new HashSet<string>(StringComparer.Ordinal);
        static readonly Dictionary<string, List<string>> PendingChunks = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        static readonly List<Action> Listeners = new List<Action>();

        static int requestSequence;
        static string lastHostSessionId = "";
        static IFloorMarkProvider overrideProvider;

        public static int InFlightCount => InFlightKeys.Count;

        public static event Action TextureUpdated {
            add { if (value != null && !Listeners.Contains(value)) Listeners.Add(value); }
            remove { if (value != null) Listeners.Remove(value); }
        }

        public static void SetProviderForTests(IFloorMarkProvider provider) {
            overrideProvider = provider;
        }

        public static void ClearCacheForTests() {
            foreach (var mat in Materials.Values) {
                if (mat != null) UnityEngine.Object.DestroyImmediate(mat);
            }
            Materials.Clear();
            foreach (var tex in Textures.Values) {
                if (tex != null) UnityEngine.Object.DestroyImmediate(tex);
            }
            Textures.Clear();
            PaintedKeys.Clear();
            InFlightKeys.Clear();
            PendingChunks.Clear();
            lastHostSessionId = "";
        }

        public static bool IsDirectionMark(ModuleFacts module) =>
            module != null &&
            string.Equals(module.Type, "floor-mark", StringComparison.Ordinal) &&
            string.Equals(module.Config.Text("variant"), "direction", StringComparison.Ordinal);

        public static string NormalizeHex(string hex) {
            if (string.IsNullOrWhiteSpace(hex)) return DefaultColour;
            string s = hex.Trim();
            if (!s.StartsWith("#", StringComparison.Ordinal)) s = "#" + s;
            if (s.Length != 4 && s.Length != 7) return DefaultColour;
            for (int i = 1; i < s.Length; i++) {
                char c = s[i];
                bool ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
                if (!ok) return DefaultColour;
            }
            return s.ToLowerInvariant();
        }

        /// <summary>
        /// Mirrors Web's <c>floorMarkLine(m, lines)</c> in <c>game/src/sim/floorDecor.ts</c>.
        /// </summary>
        public static FloorMarkLineInfo ResolveLine(ModuleFacts module, StationDocument document) =>
            ResolveLine(module?.Config.Text("line"), document?.Lines);

        public static FloorMarkLineInfo ResolveLine(string requestedLineId, IReadOnlyList<StationLineRecord> lines) {
            string req = requestedLineId ?? "";
            StationLineRecord resolved = null;
            if (lines != null && lines.Count > 0) {
                if (req.Length == 0) {
                    resolved = FindLine(lines, DefaultLineId);
                } else {
                    resolved = FindLine(lines, req) ?? FindLine(lines, DefaultLineId) ?? lines[0];
                }
            }
            string id = resolved != null && !string.IsNullOrEmpty(resolved.Id) ? resolved.Id : DefaultLineId;
            string name = resolved != null && !string.IsNullOrWhiteSpace(resolved.Name)
                ? resolved.Name.Trim()
                : (resolved == null ? DefaultLineName : "Line " + id);
            string colour = resolved != null ? NormalizeHex(resolved.Colour) : DefaultColour;
            return new FloorMarkLineInfo {
                LineId = id,
                LineName = name,
                Colour = colour,
                ContentKey = "fm-dir|" + id + "|" + name + "|" + colour,
            };
        }

        public static string ContentKey(ModuleFacts module, StationDocument document) =>
            ResolveLine(module, document).ContentKey;

        static StationLineRecord FindLine(IReadOnlyList<StationLineRecord> lines, string id) {
            for (int i = 0; i < lines.Count; i++) {
                var line = lines[i];
                if (line != null && string.Equals(line.Id, id, StringComparison.Ordinal)) return line;
            }
            return null;
        }

        public static bool TryGetTexture(string contentKey, out Texture2D texture) {
            if (!string.IsNullOrEmpty(contentKey) && Textures.TryGetValue(contentKey, out texture) && texture != null) {
                return true;
            }
            texture = null;
            return false;
        }

        public static bool IsPainted(string contentKey) =>
            !string.IsNullOrEmpty(contentKey) && PaintedKeys.Contains(contentKey);

        public static Texture2D TextureFor(FloorMarkLineInfo info) {
            if (string.IsNullOrEmpty(info.ContentKey)) return null;
            if (!Textures.TryGetValue(info.ContentKey, out var tex) || tex == null) {
                tex = BuildFallbackArrowTexture(info.Colour, info.ContentKey);
                Textures[info.ContentKey] = tex;
            }
            if (!PaintedKeys.Contains(info.ContentKey)) {
                if (overrideProvider != null && overrideProvider.TryProvide(info, out var provided) && provided != null) {
                    if (provided != tex) {
                        UnityEngine.Object.DestroyImmediate(tex);
                        tex = provided;
                        Textures[info.ContentKey] = tex;
                    }
                    PaintedKeys.Add(info.ContentKey);
                } else {
                    RequestIfMissing(info);
                }
            }
            return tex;
        }

        /// <summary>
        /// Returns a cached clone of <paramref name="source"/> bound to the resolved line's
        /// floor-mark texture (with a unique <see cref="UnityEngine.Object.name"/> so surface
        /// chunk batching groups arrows by line).
        /// </summary>
        public static Material MaterialFor(Material source, ModuleFacts module, StationDocument document) {
            if (source == null) return null;
            var info = ResolveLine(module, document);
            var tex = TextureFor(info);
            if (tex == null) return source;
            string poolKey = source.GetEntityId() + "|" + info.ContentKey;
            if (Materials.TryGetValue(poolKey, out var cached) && cached != null) {
                BindTexture(cached, tex);
                return cached;
            }
            var clone = new Material(source) {
                name = "floor-mark-direction|" + info.ContentKey,
                hideFlags = HideFlags.HideAndDontSave,
            };
            BindTexture(clone, tex);
            Materials[poolKey] = clone;
            return clone;
        }

        static void BindTexture(Material mat, Texture2D tex) {
            if (mat == null || tex == null) return;
            if (mat.HasProperty(GltfBaseTextureId)) mat.SetTexture(GltfBaseTextureId, tex);
            if (mat.HasProperty(BaseMapId)) mat.SetTexture(BaseMapId, tex);
            if (mat.HasProperty(MainTexId)) mat.SetTexture(MainTexId, tex);
            mat.mainTextureScale = Vector2.one;
            mat.mainTextureOffset = Vector2.zero;
            if (mat.HasProperty(GltfBaseTextureStId)) mat.SetVector(GltfBaseTextureStId, IdentityTexSt);
            if (mat.HasProperty(BaseMapStId)) mat.SetVector(BaseMapStId, IdentityTexSt);
            if (mat.HasProperty(MainTexStId)) mat.SetVector(MainTexStId, IdentityTexSt);
        }

        public static bool RequestIfMissing(FloorMarkLineInfo info) {
            if (string.IsNullOrEmpty(info.ContentKey)) return false;
            if (PaintedKeys.Contains(info.ContentKey)) return true;
            var host = StationGameHost.Active;
            if (host == null) return false;
            string sessionId = host.ClientSessionId ?? "";
            if (!string.Equals(sessionId, lastHostSessionId, StringComparison.Ordinal)) {
                lastHostSessionId = sessionId;
                InFlightKeys.Clear();
                PendingChunks.Clear();
            }
            if (!InFlightKeys.Add(info.ContentKey)) return false;
            string reqId = "fm-" + (++requestSequence);
            var markObj = new JObject {
                ["key"] = info.ContentKey,
                ["lineId"] = info.LineId ?? DefaultLineId,
                ["lineName"] = info.LineName ?? DefaultLineName,
                ["colour"] = NormalizeHex(info.Colour),
            };
            var env = new JObject {
                ["schemaVersion"] = 2,
                ["kind"] = "floorMarkRequest",
                ["id"] = reqId,
                ["sessionId"] = sessionId,
                ["revision"] = host.CurrentRevision,
                ["payload"] = new JObject {
                    ["requestId"] = reqId,
                    ["marks"] = new JArray { markObj },
                },
            };
            host.PublishOutbound(env.ToString(Newtonsoft.Json.Formatting.None));
            return false;
        }

        public static bool IsFloorMarkCommand(string type) =>
            string.Equals(type, "floorMark.chunk", StringComparison.Ordinal) ||
            string.Equals(type, "floorMark.ready", StringComparison.Ordinal);

        public static bool HandleCommand(string type, JObject payload) {
            if (payload == null) return false;
            if (string.Equals(type, "floorMark.chunk", StringComparison.Ordinal)) {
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
            if (string.Equals(type, "floorMark.ready", StringComparison.Ordinal)) {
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
                            bool existed = Textures.TryGetValue(key, out var tex) && tex != null;
                            if (!existed) {
                                tex = new Texture2D(2, 2, TextureFormat.RGBA32, true) {
                                    name = "floor-mark:" + key,
                                    wrapMode = TextureWrapMode.Clamp,
                                    filterMode = FilterMode.Trilinear,
                                    anisoLevel = 8,
                                    hideFlags = HideFlags.HideAndDontSave,
                                };
                            }
                            if (ImageConversion.LoadImage(tex, png, markNonReadable: false)) {
                                // Match glTFast's v_unity = 1 - v_gltf UVs on FloorMarkDirection.prefab.
                                FlipVertical(tex);
                                tex.wrapMode = TextureWrapMode.Clamp;
                                tex.filterMode = FilterMode.Trilinear;
                                tex.anisoLevel = 8;
                                if (!existed) Textures[key] = tex;
                                PaintedKeys.Add(key);
                                changed = true;
                            } else if (!existed) {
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

        /// <summary>
        /// Instant native C# arrow silhouette in the resolved line's colour while waiting for
        /// the browser canvas PNG (or in headless EditMode). Canvas row 0 (arrow tip) is written
        /// to <c>pixels[0]</c> (<c>v_unity = 0</c>) to match glTFast's imported mesh UVs.
        /// </summary>
        static Texture2D BuildFallbackArrowTexture(string hexColour, string contentKey) {
            var fill = ColorUtility.TryParseHtmlString(NormalizeHex(hexColour), out var parsed)
                ? (Color32)parsed
                : new Color32(0xc8, 0x10, 0x2e, 0xff);
            fill.a = 0xff;
            var clear = new Color32(0, 0, 0, 0);
            var tex = new Texture2D(FallbackWidth, FallbackHeight, TextureFormat.RGBA32, true) {
                name = "floor-mark:" + contentKey,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Trilinear,
                anisoLevel = 8,
                hideFlags = HideFlags.HideAndDontSave,
            };
            var pixels = new Color32[FallbackWidth * FallbackHeight];
            float sx = 768f / FallbackWidth;
            float sy = 512f / FallbackHeight;
            for (int cy = 0; cy < FallbackHeight; cy++) {
                float py = (cy + 0.5f) * sy;
                int row = cy * FallbackWidth;
                for (int cx = 0; cx < FallbackWidth; cx++) {
                    float px = (cx + 0.5f) * sx;
                    if (InsideArrow(px, py, 8f)) {
                        pixels[row + cx] = fill;
                    } else if (InsideArrow(px, py, 0f)) {
                        pixels[row + cx] = BorderColor;
                    } else {
                        pixels[row + cx] = clear;
                    }
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(updateMipmaps: true, makeNoLongerReadable: false);
            return tex;
        }

        static bool InsideArrow(float px, float py, float inset) {
            if (py < inset || py > 512f - inset) return false;
            if (py <= 210f) {
                float t = (py - inset) / (210f - inset);
                float halfW = t * (384f - inset);
                return Mathf.Abs(px - 384f) <= halfW;
            }
            return px >= 188f + inset && px <= 580f - inset;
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
            tex.Apply(updateMipmaps: true, makeNoLongerReadable: false);
        }

        static void NotifyListeners() {
            for (int i = Listeners.Count - 1; i >= 0; i--) {
                try { Listeners[i]?.Invoke(); } catch (Exception) { }
            }
        }
    }

    /// <summary>Routes browser-painted <c>floorMark.chunk</c> / <c>floorMark.ready</c> replies into <see cref="StationFloorMarkArtwork"/>.</summary>
    public sealed class FloorMarkCommandHandler : IStationCommandHandler {
        public string Capability => "floor-marks";

        public bool Handles(string type) => StationFloorMarkArtwork.IsFloorMarkCommand(type);

        public bool TryHandle(StationCommand command, JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = null;
            rejectReason = null;
            if (command == null) return true;
            StationFloorMarkArtwork.HandleCommand(command.Type, payload);
            return true;
        }
    }

    public static class FloorMarkArtworkPacket {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() {
            StationCommandHandlers.Add(new FloorMarkCommandHandler());
        }
    }
}
