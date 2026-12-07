using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Live Chinese GB 14886 / GA/T 508 aspect, 1 Hz flashing green (绿闪), pedestrian icon,
    /// and 2-digit LED countdown driver for both standalone placed <c>traffic-light</c> modules
    /// and automatic intersection signals in <see cref="StationRoadView"/>.
    ///
    /// Mirrors Web's <c>TrafficLightFace.ts</c> + <c>RoadTrafficSystem.ts</c>:
    /// - Vehicle signals switch <c>traffic-lens-0*</c> (Red), <c>traffic-lens-1*</c> (Amber),
    ///   and <c>traffic-lens-2*</c> (Green, flashing 1 Hz during the final 3 s) plus
    ///   <c>traffic-countdown*</c> displaying colour-matched 2-digit 7-segment seconds.
    /// - Pedestrian signals switch <c>traffic-ped-red</c> (red standing person) and
    ///   <c>traffic-ped-green</c> (green walking person, flashing 1 Hz during the final 4 s)
    ///   plus <c>traffic-countdown*</c>.
    /// </summary>
    public static class StationTrafficLightArtwork {
        public const int FaceSize = 128;

        public static readonly Color SignalRedSrgb = new Color32(0xff, 0x35, 0x35, 255);
        public static readonly Color SignalAmberSrgb = new Color32(0xff, 0xbd, 0x35, 255);
        public static readonly Color SignalGreenSrgb = new Color32(0x40, 0xe5, 0x8a, 255);
        public static readonly Color UnlitSrgb = new Color32(0x20, 0x25, 0x22, 255);

        static readonly Color32 PanelBg = new Color32(14, 17, 21, 255);
        static readonly Color32 PanelRim = new Color32(32, 38, 46, 255);
        static readonly Color32 GhostSeg = new Color32(26, 31, 37, 255);
        static readonly Color32 LensMaskBg = new Color32(21, 25, 31, 255);
        static readonly Color32 LensMaskRim = new Color32(37, 43, 52, 255);
        static readonly Color32 PedDimInk = new Color32(35, 40, 48, 255);
        static readonly Color32 LedRed = new Color32(255, 56, 56, 255);
        static readonly Color32 LedAmber = new Color32(255, 190, 46, 255);
        static readonly Color32 LedGreen = new Color32(57, 232, 133, 255);

        static readonly int[] SegmentMasks = { 0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f };

        public readonly struct LensSlot {
            public readonly Renderer Renderer;
            public readonly int Slot; // 0 = red, 1 = amber, 2 = green

            public LensSlot(Renderer renderer, int slot) {
                Renderer = renderer;
                Slot = slot;
            }
        }

        /// <summary>One bound signal head (vehicle or pedestrian) whose renderers update live.</summary>
        public sealed class SignalBinding {
            public string ModuleId = "";
            public GameObject Root;
            public bool Pedestrian;
            public bool Axis;
            public double WorldX, WorldY, WorldZ;
            public LensSlot[] Lenses = Array.Empty<LensSlot>();
            public Renderer[] Countdowns = Array.Empty<Renderer>();
            public Renderer PedRed;
            public Renderer PedGreen;
            public int AppliedStateKey = int.MinValue;
            public RoadTrafficSignalPhase AppliedPhase = (RoadTrafficSignalPhase)(-1);
            public bool AppliedLit;
            public int? AppliedCountdown;
        }

        /// <summary>Per-world owned signal materials, cached countdown textures, and bound entries.</summary>
        public sealed class Scope : IDisposable {
            public readonly List<SignalBinding> Entries = new List<SignalBinding>();
            StationDisplayArtwork.Scope displayScope;

            /// <summary>
            /// Lazily created <see cref="StationDisplayArtwork.Scope"/> component. Because
            /// <see cref="StationDisplayArtwork.Scope"/> is a <see cref="MonoBehaviour"/>, constructing it with
            /// <c>new</c> yields an unbacked Unity object (<c>== null</c>) that caused
            /// <see cref="StationDisplayArtwork.BindUprightArtwork"/> to bail out and leave glTFast V-flipped
            /// traffic-light faces upside down.
            /// </summary>
            public StationDisplayArtwork.Scope DisplayScope {
                get {
                    if (displayScope == null) {
                        displayScope = StationDisplayArtwork.CreateScope(null);
                        if (displayScope != null && displayScope.gameObject != null) {
                            displayScope.gameObject.name = "traffic-light-display-artwork";
                            displayScope.gameObject.hideFlags = HideFlags.HideAndDontSave;
                        }
                    }
                    return displayScope;
                }
            }
            public Material SignalRed;
            public Material SignalAmber;
            public Material SignalGreen;
            public Material Unlit;
            public Material CountdownTemplate;
            public Material PedTemplate;
            public Material PedRedLit;
            public Material PedRedDim;
            public Material PedGreenLit;
            public Material PedGreenDim;
            readonly Dictionary<string, Material> countdownMaterials = new Dictionary<string, Material>(StringComparer.Ordinal);
            readonly List<Material> ownedMaterials = new List<Material>();
            readonly List<Texture2D> ownedTextures = new List<Texture2D>();
            internal long LastHalfSecond = long.MinValue;
            internal int BindVersion;
            internal int LastAppliedBindVersion = -1;

            internal void Own(Material mat) {
                if (mat != null) ownedMaterials.Add(mat);
            }

            internal void Own(Texture2D tex) {
                if (tex != null) ownedTextures.Add(tex);
            }

            internal bool TryGetCountdownMaterial(string key, out Material mat) =>
                countdownMaterials.TryGetValue(key, out mat);

            internal void PutCountdownMaterial(string key, Material mat) {
                countdownMaterials[key] = mat;
                Own(mat);
            }

            public void Dispose() {
                if (displayScope != null) {
                    StationDisplayArtwork.ReleaseScope(displayScope);
                    displayScope = null;
                }
                for (int i = 0; i < ownedMaterials.Count; i++) DestroyObj(ownedMaterials[i]);
                for (int i = 0; i < ownedTextures.Count; i++) DestroyObj(ownedTextures[i]);
                ownedMaterials.Clear();
                ownedTextures.Clear();
                countdownMaterials.Clear();
                Entries.Clear();
                SignalRed = SignalAmber = SignalGreen = Unlit = null;
                CountdownTemplate = PedTemplate = null;
                PedRedLit = PedRedDim = PedGreenLit = PedGreenDim = null;
                LastHalfSecond = long.MinValue;
                BindVersion++;
                LastAppliedBindVersion = -1;
            }
        }

        static Sink sinkInstance;

        /// <summary>Bind a standalone placed <c>traffic-light</c> module into the world's scope.</summary>
        public static SignalBinding Bind(Scope scope, ModuleFacts module, GameObject root) {
            if (scope == null || module == null || root == null) return null;
            bool pedestrian = string.Equals(
                StationFootprints.TrafficLightVariant(module.Config?.Text("variant")),
                "pedestrian",
                StringComparison.Ordinal);
            var binding = CreateBinding(scope, root, module.Id ?? "", pedestrian,
                ((module.Rotation % 2) + 2) % 2 == 0,
                module.X + 0.5, module.Y + 0.5, module.Z,
                bindUprightFaces: true);
            if (binding == null) return null;
            scope.Entries.Add(binding);
            scope.BindVersion++;
            return binding;
        }

        /// <summary>Extract bindable lenses, countdown plates, and pedestrian icon plates from any signal GameObject.</summary>
        public static SignalBinding CreateBinding(Scope scope, GameObject root, string moduleId, bool pedestrian,
            bool axis, double worldX, double worldY, double worldZ, bool bindUprightFaces = true) {
            if (scope == null || root == null) return null;
            var lenses = new List<LensSlot>();
            var countdowns = new List<Renderer>();
            Renderer pedRed = null;
            Renderer pedGreen = null;

            var renderers = root.GetComponentsInChildren<Renderer>(true);
            for (int i = 0; i < renderers.Length; i++) {
                var r = renderers[i];
                if (!r) continue;
                var name = r.gameObject.name;
                if (name.StartsWith("traffic-lens-", StringComparison.OrdinalIgnoreCase)) {
                    int slot = ParseLensSlot(name, lenses.Count);
                    lenses.Add(new LensSlot(r, slot));
                } else if (name.StartsWith("traffic-countdown", StringComparison.OrdinalIgnoreCase)) {
                    if (scope.CountdownTemplate == null && r.sharedMaterial != null) {
                        scope.CountdownTemplate = r.sharedMaterial;
                    }
                    if (bindUprightFaces && r is MeshRenderer mr) {
                        StationDisplayArtwork.BindUprightArtwork(scope.DisplayScope, mr);
                    }
                    countdowns.Add(r);
                } else if (string.Equals(name, "traffic-ped-red", StringComparison.OrdinalIgnoreCase)) {
                    if (scope.PedTemplate == null && r.sharedMaterial != null) {
                        scope.PedTemplate = r.sharedMaterial;
                    }
                    if (bindUprightFaces && r is MeshRenderer mr) {
                        StationDisplayArtwork.BindUprightArtwork(scope.DisplayScope, mr);
                    }
                    pedRed = r;
                } else if (string.Equals(name, "traffic-ped-green", StringComparison.OrdinalIgnoreCase)) {
                    if (scope.PedTemplate == null && r.sharedMaterial != null) {
                        scope.PedTemplate = r.sharedMaterial;
                    }
                    if (bindUprightFaces && r is MeshRenderer mr) {
                        StationDisplayArtwork.BindUprightArtwork(scope.DisplayScope, mr);
                    }
                    pedGreen = r;
                }
            }
            if (lenses.Count == 0 && countdowns.Count == 0 && pedRed == null && pedGreen == null) return null;
            return new SignalBinding {
                ModuleId = moduleId ?? "",
                Root = root,
                Pedestrian = pedestrian,
                Axis = axis,
                WorldX = worldX,
                WorldY = worldY,
                WorldZ = worldZ,
                Lenses = lenses.ToArray(),
                Countdowns = countdowns.ToArray(),
                PedRed = pedRed,
                PedGreen = pedGreen,
            };
        }

        /// <summary>Remove retired standalone traffic lights from the scope after delete/replace.</summary>
        public static void Unbind(Scope scope, HashSet<string> retiredIds) {
            if (scope == null || scope.Entries.Count == 0) return;
            bool removed = false;
            for (int i = scope.Entries.Count - 1; i >= 0; i--) {
                var e = scope.Entries[i];
                if (e == null || e.Root == null ||
                    (retiredIds != null && !string.IsNullOrEmpty(e.ModuleId) && retiredIds.Contains(e.ModuleId))) {
                    scope.Entries.RemoveAt(i);
                    removed = true;
                }
            }
            if (removed) scope.BindVersion++;
        }

        /// <summary>Update all standalone bound traffic lights for the given sim time and active road network.</summary>
        public static int Apply(Scope scope, StationWorldView world, RoadNetwork roadNetwork, double simTimeSeconds) {
            if (scope == null || scope.Entries.Count == 0) return 0;
            for (int i = scope.Entries.Count - 1; i >= 0; i--) {
                var e = scope.Entries[i];
                if (e == null || e.Root == null) {
                    scope.Entries.RemoveAt(i);
                    scope.BindVersion++;
                }
            }
            if (scope.Entries.Count == 0) return 0;

            long halfSec = (long)Math.Floor(simTimeSeconds * 2.0);
            if (halfSec == scope.LastHalfSecond && scope.BindVersion == scope.LastAppliedBindVersion) {
                return 0;
            }
            scope.LastHalfSecond = halfSec;
            scope.LastAppliedBindVersion = scope.BindVersion;

            int changed = 0;
            for (int i = 0; i < scope.Entries.Count; i++) {
                var entry = scope.Entries[i];
                var junction = StationRoadLayout.NearestControlledJunction(
                    roadNetwork, entry.WorldX, entry.WorldY, entry.WorldZ);
                bool useHash = junction != null;
                if (junction == null) junction = StationRoadLayout.StandaloneSignalJunction;
                var display = StationRoadLayout.SignalDisplay(
                    junction, entry.Axis, simTimeSeconds, entry.Pedestrian, useHash);
                if (ApplyBinding(scope, world, entry, display)) changed++;
            }
            return changed;
        }

        /// <summary>Apply one computed <see cref="RoadTrafficSignalDisplay"/> to a bound vehicle or pedestrian signal.</summary>
        public static bool ApplyBinding(Scope scope, StationWorldView world, SignalBinding binding,
            RoadTrafficSignalDisplay display) {
            if (scope == null || binding == null) return false;
            int cdKey = display.Countdown.HasValue ? display.Countdown.Value : -1;
            int stateKey = ((int)display.Phase << 10) | ((display.Lit ? 1 : 0) << 9) | (cdKey + 1);
            if (binding.AppliedStateKey == stateKey) return false;

            EnsureLensMaterials(scope);

            if (binding.Lenses.Length > 0) {
                int active = display.Phase == RoadTrafficSignalPhase.Red ? 0
                    : display.Phase == RoadTrafficSignalPhase.Amber ? 1 : 2;
                for (int i = 0; i < binding.Lenses.Length; i++) {
                    var slot = binding.Lenses[i];
                    if (!slot.Renderer) continue;
                    Material mat = (slot.Slot == active && display.Lit)
                        ? (slot.Slot == 0 ? scope.SignalRed : slot.Slot == 1 ? scope.SignalAmber : scope.SignalGreen)
                        : scope.Unlit;
                    SetRendererMaterial(world, slot.Renderer, mat);
                }
            }

            if (binding.PedRed != null || binding.PedGreen != null) {
                EnsurePedestrianMaterials(scope);
                if (binding.PedRed != null) {
                    bool redOn = display.Phase == RoadTrafficSignalPhase.Red && display.Lit;
                    SetRendererMaterial(world, binding.PedRed, redOn ? scope.PedRedLit : scope.PedRedDim);
                }
                if (binding.PedGreen != null) {
                    bool greenOn = display.Phase == RoadTrafficSignalPhase.Green && display.Lit;
                    SetRendererMaterial(world, binding.PedGreen, greenOn ? scope.PedGreenLit : scope.PedGreenDim);
                }
            }

            if (binding.Countdowns.Length > 0) {
                var cdMat = GetOrCreateCountdownMaterial(scope, display.Phase, display.Countdown);
                for (int i = 0; i < binding.Countdowns.Length; i++) {
                    var r = binding.Countdowns[i];
                    if (!r) continue;
                    SetRendererMaterial(world, r, cdMat);
                }
            }

            binding.AppliedStateKey = stateKey;
            binding.AppliedPhase = display.Phase;
            binding.AppliedLit = display.Lit;
            binding.AppliedCountdown = display.Countdown;
            return true;
        }

        static void SetRendererMaterial(StationWorldView world, Renderer renderer, Material material) {
            if (!renderer || !material) return;
            if (ReferenceEquals(renderer.sharedMaterial, material)) return;
            renderer.sharedMaterial = material;
            if (world != null) {
                world.RecaptureArtwork(renderer);
            } else {
                var target = renderer.GetComponentInParent<StationVisibilityTarget>(true);
                if (target != null) target.Recapture(renderer);
            }
        }

        static int ParseLensSlot(string name, int fallbackIndex) {
            if (name.Length >= 14) {
                int digit = name[13] - '0';
                if (digit >= 0 && digit <= 2) return digit;
            }
            return fallbackIndex % 3;
        }

        static void EnsureLensMaterials(Scope scope) {
            if (scope.SignalRed == null) {
                scope.SignalRed = CreateUnlitColor("traffic-signal-red", SignalRedSrgb);
                scope.Own(scope.SignalRed);
            }
            if (scope.SignalAmber == null) {
                scope.SignalAmber = CreateUnlitColor("traffic-signal-amber", SignalAmberSrgb);
                scope.Own(scope.SignalAmber);
            }
            if (scope.SignalGreen == null) {
                scope.SignalGreen = CreateUnlitColor("traffic-signal-green", SignalGreenSrgb);
                scope.Own(scope.SignalGreen);
            }
            if (scope.Unlit == null) {
                scope.Unlit = CreateUnlitColor("traffic-signal-unlit", UnlitSrgb);
                scope.Own(scope.Unlit);
            }
        }

        static void EnsurePedestrianMaterials(Scope scope) {
            if (scope.PedRedLit != null) return;
            var template = scope.PedTemplate != null ? scope.PedTemplate : scope.CountdownTemplate;
            scope.PedRedLit = CreateTexturedFaceMaterial(scope, template, "traffic-ped-red-lit", PaintPedestrianTexture(false, true));
            scope.PedRedDim = CreateTexturedFaceMaterial(scope, template, "traffic-ped-red-dim", PaintPedestrianTexture(false, false));
            scope.PedGreenLit = CreateTexturedFaceMaterial(scope, template, "traffic-ped-green-lit", PaintPedestrianTexture(true, true));
            scope.PedGreenDim = CreateTexturedFaceMaterial(scope, template, "traffic-ped-green-dim", PaintPedestrianTexture(true, false));
            scope.Own(scope.PedRedLit);
            scope.Own(scope.PedRedDim);
            scope.Own(scope.PedGreenLit);
            scope.Own(scope.PedGreenDim);
        }

        static Material GetOrCreateCountdownMaterial(Scope scope, RoadTrafficSignalPhase phase, int? countdown) {
            string key = countdown.HasValue ? ((int)phase) + ":" + countdown.Value : "blank";
            if (scope.TryGetCountdownMaterial(key, out var existing) && existing != null) return existing;
            var tex = PaintCountdownTexture(countdown, phase);
            var template = scope.CountdownTemplate != null ? scope.CountdownTemplate : scope.PedTemplate;
            var mat = CreateTexturedFaceMaterial(scope, template, "traffic-countdown-" + key, tex);
            scope.PutCountdownMaterial(key, mat);
            return mat;
        }

        static Material CreateTexturedFaceMaterial(Scope scope, Material template, string name, Texture2D tex) {
            scope.Own(tex);
            Material mat;
            if (template != null) {
                mat = new Material(template) { name = name };
                StationDisplayArtwork.SetTexture(mat, tex);
                StationDisplayArtwork.ResetTextureTransform(mat);
                if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", Color.white);
                else if (mat.HasProperty("baseColorFactor")) mat.SetColor("baseColorFactor", Color.white);
            } else {
                var shader = Shader.Find("Universal Render Pipeline/Unlit")
                    ?? Shader.Find("Unlit/Texture")
                    ?? Shader.Find("Sprites/Default");
                mat = new Material(shader) { name = name };
                StationDisplayArtwork.SetTexture(mat, tex);
                if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", Color.white);
            }
            return mat;
        }

        static Material CreateUnlitColor(string name, Color srgb) {
            var shader = Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Color")
                ?? Shader.Find("Sprites/Default");
            var mat = new Material(shader) { name = name, color = srgb };
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", srgb);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", srgb);
            return mat;
        }

        /* --------------------------------------------- CPU 128x128 LED painters */

        public static Texture2D PaintCountdownTexture(int? countdown, RoadTrafficSignalPhase phase) {
            var buf = new Color32[FaceSize * FaceSize];
            Array.Fill(buf, PanelBg);
            DrawRectBorder(buf, 2, 2, FaceSize - 4, FaceSize - 4, 3, PanelRim);
            DrawDigit(buf, 37f, 64f, 0x7f, 0.94f, GhostSeg);
            DrawDigit(buf, 91f, 64f, 0x7f, 0.94f, GhostSeg);

            if (countdown.HasValue) {
                int clamped = Math.Max(0, Math.Min(99, countdown.Value));
                int tens = clamped / 10;
                int ones = clamped % 10;
                Color32 ink = phase == RoadTrafficSignalPhase.Red ? LedRed
                    : phase == RoadTrafficSignalPhase.Amber ? LedAmber : LedGreen;
                BlendDisc(buf, 64f, 64f, 46f, ink, 0.24f);
                DrawDigit(buf, 37f, 64f, SegmentMasks[tens], 0.94f, ink);
                DrawDigit(buf, 91f, 64f, SegmentMasks[ones], 0.94f, ink);
            }
            return ToTexture(buf, countdown.HasValue ? $"traffic-cd-{phase}-{countdown.Value}" : "traffic-cd-blank");
        }

        public static Texture2D PaintPedestrianTexture(bool isGreen, bool lit) {
            var buf = new Color32[FaceSize * FaceSize];
            Array.Fill(buf, PanelBg);
            FillDisc(buf, 64f, 64f, 56f, LensMaskBg);
            DrawCircleRing(buf, 64f, 64f, 56f, 3f, LensMaskRim);

            Color32 ink = lit ? (isGreen ? LedGreen : LedRed) : PedDimInk;
            if (lit) BlendDisc(buf, 64f, 64f, 50f, ink, 0.20f);

            if (!isGreen) {
                // Standing pedestrian silhouette (红灯站立行人)
                FillDisc(buf, 64f, 30f, 9.5f, ink);
                FillRoundedRect(buf, 53f, 43f, 22f, 30f, 6f, ink);
                DrawCapsule(buf, 52f, 48f, 44f, 72f, 3.8f, ink);
                DrawCapsule(buf, 76f, 48f, 84f, 72f, 3.8f, ink);
                DrawCapsule(buf, 58f, 72f, 57f, 102f, 4.3f, ink);
                DrawCapsule(buf, 70f, 72f, 71f, 102f, 4.3f, ink);
            } else {
                // Walking pedestrian silhouette (绿灯行走行人)
                FillDisc(buf, 67f, 29f, 9.5f, ink);
                DrawCapsule(buf, 65f, 45f, 61f, 69f, 7.5f, ink);
                DrawCapsule(buf, 65f, 48f, 80f, 58f, 3.8f, ink);
                DrawCapsule(buf, 80f, 58f, 88f, 52f, 3.8f, ink);
                DrawCapsule(buf, 62f, 48f, 47f, 60f, 3.8f, ink);
                DrawCapsule(buf, 47f, 60f, 42f, 72f, 3.8f, ink);
                DrawCapsule(buf, 62f, 69f, 75f, 84f, 4.3f, ink);
                DrawCapsule(buf, 75f, 84f, 84f, 102f, 4.3f, ink);
                DrawCapsule(buf, 60f, 70f, 50f, 86f, 4.3f, ink);
                DrawCapsule(buf, 50f, 86f, 41f, 101f, 4.3f, ink);
            }
            return ToTexture(buf, $"traffic-ped-{(isGreen ? "green" : "red")}-{(lit ? "lit" : "dim")}");
        }

        static Texture2D ToTexture(Color32[] buf, string name) {
            var tex = new Texture2D(FaceSize, FaceSize, TextureFormat.RGBA32, false) {
                name = name,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };
            tex.SetPixels32(buf);
            tex.Apply(false, false);
            return tex;
        }

        static void SetTopLeft(Color32[] buf, int x, int y, Color32 c) {
            if ((uint)x >= FaceSize || (uint)y >= FaceSize) return;
            buf[(FaceSize - 1 - y) * FaceSize + x] = c;
        }

        static void BlendTopLeft(Color32[] buf, int x, int y, Color32 c, float alpha) {
            if ((uint)x >= FaceSize || (uint)y >= FaceSize) return;
            int idx = (FaceSize - 1 - y) * FaceSize + x;
            var dst = buf[idx];
            float inv = 1f - alpha;
            buf[idx] = new Color32(
                (byte)Mathf.Clamp(Mathf.RoundToInt(dst.r * inv + c.r * alpha), 0, 255),
                (byte)Mathf.Clamp(Mathf.RoundToInt(dst.g * inv + c.g * alpha), 0, 255),
                (byte)Mathf.Clamp(Mathf.RoundToInt(dst.b * inv + c.b * alpha), 0, 255),
                255);
        }

        static void DrawRectBorder(Color32[] buf, int x0, int y0, int w, int h, int t, Color32 c) {
            for (int y = y0; y < y0 + h; y++) {
                for (int x = x0; x < x0 + w; x++) {
                    if (x < x0 + t || x >= x0 + w - t || y < y0 + t || y >= y0 + h - t) {
                        SetTopLeft(buf, x, y, c);
                    }
                }
            }
        }

        static void FillDisc(Color32[] buf, float cx, float cy, float r, Color32 c) {
            int x0 = Mathf.Max(0, Mathf.FloorToInt(cx - r));
            int x1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cx + r));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(cy - r));
            int y1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cy + r));
            float r2 = r * r;
            for (int y = y0; y <= y1; y++) {
                float dy = y - cy;
                for (int x = x0; x <= x1; x++) {
                    float dx = x - cx;
                    if (dx * dx + dy * dy <= r2) SetTopLeft(buf, x, y, c);
                }
            }
        }

        static void BlendDisc(Color32[] buf, float cx, float cy, float r, Color32 c, float alpha) {
            int x0 = Mathf.Max(0, Mathf.FloorToInt(cx - r));
            int x1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cx + r));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(cy - r));
            int y1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cy + r));
            float r2 = r * r;
            for (int y = y0; y <= y1; y++) {
                float dy = y - cy;
                for (int x = x0; x <= x1; x++) {
                    float dx = x - cx;
                    if (dx * dx + dy * dy <= r2) BlendTopLeft(buf, x, y, c, alpha);
                }
            }
        }

        static void DrawCircleRing(Color32[] buf, float cx, float cy, float r, float thickness, Color32 c) {
            float rOut = r + thickness * 0.5f;
            float rIn = Mathf.Max(0f, r - thickness * 0.5f);
            float rOut2 = rOut * rOut;
            float rIn2 = rIn * rIn;
            int x0 = Mathf.Max(0, Mathf.FloorToInt(cx - rOut));
            int x1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cx + rOut));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(cy - rOut));
            int y1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cy + rOut));
            for (int y = y0; y <= y1; y++) {
                float dy = y - cy;
                for (int x = x0; x <= x1; x++) {
                    float dx = x - cx;
                    float d2 = dx * dx + dy * dy;
                    if (d2 >= rIn2 && d2 <= rOut2) SetTopLeft(buf, x, y, c);
                }
            }
        }

        static void FillRoundedRect(Color32[] buf, float x, float y, float w, float h, float r, Color32 c) {
            int x0 = Mathf.Max(0, Mathf.FloorToInt(x));
            int x1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(x + w));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(y));
            int y1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(y + h));
            float r2 = r * r;
            for (int py = y0; py <= y1; py++) {
                for (int px = x0; px <= x1; px++) {
                    float cx = Mathf.Clamp(px, x + r, x + w - r);
                    float cy = Mathf.Clamp(py, y + r, y + h - r);
                    float dx = px - cx, dy = py - cy;
                    if (dx * dx + dy * dy <= r2) SetTopLeft(buf, px, py, c);
                }
            }
        }

        static void DrawCapsule(Color32[] buf, float ax, float ay, float bx, float by, float radius, Color32 c) {
            float minX = Mathf.Min(ax, bx) - radius;
            float maxX = Mathf.Max(ax, bx) + radius;
            float minY = Mathf.Min(ay, by) - radius;
            float maxY = Mathf.Max(ay, by) + radius;
            int x0 = Mathf.Max(0, Mathf.FloorToInt(minX));
            int x1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(maxX));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(minY));
            int y1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(maxY));
            float vx = bx - ax, vy = by - ay;
            float len2 = vx * vx + vy * vy;
            float r2 = radius * radius;
            for (int py = y0; py <= y1; py++) {
                for (int px = x0; px <= x1; px++) {
                    float t = len2 > 1e-6f ? Mathf.Clamp01(((px - ax) * vx + (py - ay) * vy) / len2) : 0f;
                    float dx = px - (ax + vx * t);
                    float dy = py - (ay + vy * t);
                    if (dx * dx + dy * dy <= r2) SetTopLeft(buf, px, py, c);
                }
            }
        }

        static void DrawDigit(Color32[] buf, float cx, float cy, int mask, float scale, Color32 c) {
            float hw = 18f * scale;
            float hh = 21f * scale;
            float hLen = 28f * scale;
            float vLen = 30f * scale;
            float thick = 8.4f * scale;
            if ((mask & (1 << 0)) != 0) DrawHexSegment(buf, cx, cy - hh * 2f, hLen, thick, true, c);
            if ((mask & (1 << 1)) != 0) DrawHexSegment(buf, cx + hw, cy - hh, vLen, thick, false, c);
            if ((mask & (1 << 2)) != 0) DrawHexSegment(buf, cx + hw, cy + hh, vLen, thick, false, c);
            if ((mask & (1 << 3)) != 0) DrawHexSegment(buf, cx, cy + hh * 2f, hLen, thick, true, c);
            if ((mask & (1 << 4)) != 0) DrawHexSegment(buf, cx - hw, cy + hh, vLen, thick, false, c);
            if ((mask & (1 << 5)) != 0) DrawHexSegment(buf, cx - hw, cy - hh, vLen, thick, false, c);
            if ((mask & (1 << 6)) != 0) DrawHexSegment(buf, cx, cy, hLen, thick, true, c);
        }

        static void DrawHexSegment(Color32[] buf, float cx, float cy, float length, float thickness, bool horizontal, Color32 c) {
            float halfL = length * 0.5f;
            float halfT = thickness * 0.5f;
            float bodyHalf = Mathf.Max(0f, halfL - halfT * 0.85f);
            float rx = horizontal ? halfL : halfT;
            float ry = horizontal ? halfT : halfL;
            int x0 = Mathf.Max(0, Mathf.FloorToInt(cx - rx));
            int x1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cx + rx));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(cy - ry));
            int y1 = Mathf.Min(FaceSize - 1, Mathf.CeilToInt(cy + ry));
            for (int y = y0; y <= y1; y++) {
                float dy = Mathf.Abs(y - cy);
                for (int x = x0; x <= x1; x++) {
                    float dx = Mathf.Abs(x - cx);
                    float along = horizontal ? dx : dy;
                    float across = horizontal ? dy : dx;
                    if (across > halfT) continue;
                    float bevel = across * 0.85f;
                    if (along <= halfL - bevel || (along <= bodyHalf && across <= halfT)) {
                        SetTopLeft(buf, x, y, c);
                    }
                }
            }
        }

        static void DestroyObj(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }

        sealed class Sink : IStationFrameSink {
            public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) {
                var current = StationStreetModuleRenderer.Active != null
                    ? StationStreetModuleRenderer.Active.Current
                    : null;
                var scope = current?.TrafficLights;
                if (scope == null || scope.Entries.Count == 0) return;
                double simTime = clock.Playing ? clock.PresentationSeconds : clock.SimSeconds;
                var network = StationRoadRenderer.Current?.View?.Network;
                Apply(scope, current.World, network, simTime);
            }
        }

        /// <summary>Idempotent registration seam (self-registration and tests call the same one).</summary>
        public static void RegisterSink() {
            sinkInstance ??= new Sink();
            var existing = StationFrameSinks.Snapshot();
            for (int i = 0; i < existing.Count; i++) {
                if (ReferenceEquals(existing[i], sinkInstance)) return;
            }
            StationFrameSinks.Add(sinkInstance);
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() => RegisterSink();
    }
}
