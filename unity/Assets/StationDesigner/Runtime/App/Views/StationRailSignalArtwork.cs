using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Live aspect driver for placed <c>rail-signal</c> (信号机) modules, matching Web's
    /// <c>RailSignalModel.ts:setRailSignal</c> and <c>PlateSystem.ts:updateRailSignals</c>.
    ///
    /// Each signal samples the nearest service track in 3D from its cell centre
    /// <c>(x + 0.5, y + 0.5, z)</c> via <see cref="StationTvSchedule.TryNearestTrain"/>.
    /// It lights red (<c>signal-lamp-0</c> = <c>ledRed</c>, <c>signal-lamp-1</c> = <c>darkSteel</c>)
    /// when no train is active or the train is approaching, and lights green
    /// (<c>signal-lamp-0</c> = <c>darkSteel</c>, <c>signal-lamp-1</c> = <c>ledGreen</c>)
    /// from berth through departure. <c>signal-lamp-2</c> stays unlit (<c>darkSteel</c>).
    /// </summary>
    public static class StationRailSignalArtwork {
        /// <summary>Web <c>PieceBuilder.ts</c> <c>mats.ledRed</c> (<c>0xff5d47</c>).</summary>
        public static readonly Color LedRedSrgb = new Color32(0xff, 0x5d, 0x47, 255);
        /// <summary>Web <c>PieceBuilder.ts</c> <c>mats.ledGreen</c> (<c>0x48e08a</c>).</summary>
        public static readonly Color LedGreenSrgb = new Color32(0x48, 0xe0, 0x8a, 255);
        /// <summary>Web <c>PieceBuilder.ts</c> <c>mats.darkSteel</c> (<c>0x3c434c</c>).</summary>
        public static readonly Color DarkSteelSrgb = new Color32(0x3c, 0x43, 0x4c, 255);

        public const string RedLampName = "signal-lamp-0";
        public const string GreenLampName = "signal-lamp-1";

        public sealed class SignalEntry {
            public string ModuleId = "";
            public GameObject Root;
            /// <summary>Document-space sample point: <c>(x + 0.5, y + 0.5, z)</c>.</summary>
            public Vector3 Sample;
            public Renderer RedLamp;
            public Renderer GreenLamp;
            public bool IsGreen;
            public bool Applied;
            public string TrackId = "";
            public TrainPhase Phase;
        }

        /// <summary>
        /// Per-world rail-signal scope owned by <see cref="StationModuleGroupRenderer.WorldState"/>.
        /// Keeps cloned green-aspect materials isolated per world so staged candidate worlds never
        /// share material lifetime with an outgoing world.
        /// </summary>
        public sealed class Scope : IDisposable {
            public readonly List<SignalEntry> Entries = new List<SignalEntry>();
            public Material LedRed;
            public Material LedGreen;
            public Material DarkSteel;
            readonly List<Material> ownedMaterials = new List<Material>();

            internal StationDocument LastDocument;
            internal StationTrainFrame[] LastTrains;
            internal bool LastHaveFrame;
            internal int BindVersion;
            internal int LastAppliedBindVersion = -1;

            internal void Own(Material material) {
                if (material != null) ownedMaterials.Add(material);
            }

            public void Dispose() {
                for (int i = 0; i < ownedMaterials.Count; i++) Destroy(ownedMaterials[i]);
                ownedMaterials.Clear();
                Entries.Clear();
                LedRed = null;
                LedGreen = null;
                DarkSteel = null;
                LastDocument = null;
                LastTrains = null;
                LastHaveFrame = false;
                BindVersion++;
                LastAppliedBindVersion = -1;
            }
        }

        static Sink sinkInstance;

        /// <summary>Web <c>PlateSystem.ts</c>: <c>state !== undefined &amp;&amp; state !== 'approach'</c>.</summary>
        public static bool IsGreen(TrainPhase phase) =>
            phase != TrainPhase.None && phase != TrainPhase.Approach;

        /// <summary>Bind one placed <c>rail-signal</c> instance to the world's signal scope.</summary>
        public static SignalEntry Bind(Scope scope, ModuleFacts module, GameObject root) {
            if (scope == null || module == null || root == null) return null;
            var redLamp = FindRenderer(root.transform, RedLampName);
            var greenLamp = FindRenderer(root.transform, GreenLampName);
            if (redLamp == null && greenLamp == null) return null;

            if (scope.LedRed == null && redLamp != null && redLamp.sharedMaterial != null) {
                scope.LedRed = redLamp.sharedMaterial;
            }
            if (scope.DarkSteel == null && greenLamp != null && greenLamp.sharedMaterial != null) {
                scope.DarkSteel = greenLamp.sharedMaterial;
            }
            EnsureMaterials(scope);

            var entry = new SignalEntry {
                ModuleId = module.Id ?? "",
                Root = root,
                Sample = new Vector3((float)(module.X + 0.5), (float)(module.Y + 0.5), (float)module.Z),
                RedLamp = redLamp,
                GreenLamp = greenLamp,
                IsGreen = false,
                Applied = false,
                Phase = TrainPhase.None,
            };
            scope.Entries.Add(entry);
            scope.BindVersion++;
            return entry;
        }

        /// <summary>Remove retired rail-signal bindings after a local edit or delete.</summary>
        public static void Unbind(Scope scope, HashSet<string> retiredIds) {
            if (scope == null || scope.Entries.Count == 0) return;
            bool removed = false;
            for (int i = scope.Entries.Count - 1; i >= 0; i--) {
                var entry = scope.Entries[i];
                if (entry == null || entry.Root == null ||
                    (retiredIds != null && !string.IsNullOrEmpty(entry.ModuleId) && retiredIds.Contains(entry.ModuleId))) {
                    scope.Entries.RemoveAt(i);
                    removed = true;
                }
            }
            if (removed) scope.BindVersion++;
        }

        /// <summary>
        /// Update every bound signal's red/green lenses from the nearest service track's current
        /// <see cref="TrainPhase"/>. Returns the number of signals whose aspect changed.
        /// </summary>
        public static int Apply(Scope scope, StationWorldView world, StationDocument document,
            StationMotionFrame frame, bool haveFrame) {
            if (scope == null || scope.Entries.Count == 0) return 0;

            for (int i = scope.Entries.Count - 1; i >= 0; i--) {
                var e = scope.Entries[i];
                if (e == null || e.Root == null) {
                    scope.Entries.RemoveAt(i);
                    scope.BindVersion++;
                }
            }
            if (scope.Entries.Count == 0) return 0;

            if (ReferenceEquals(document, scope.LastDocument) &&
                ReferenceEquals(frame.Trains, scope.LastTrains) &&
                haveFrame == scope.LastHaveFrame &&
                scope.BindVersion == scope.LastAppliedBindVersion) {
                return 0;
            }
            scope.LastDocument = document;
            scope.LastTrains = frame.Trains;
            scope.LastHaveFrame = haveFrame;
            scope.LastAppliedBindVersion = scope.BindVersion;

            EnsureMaterials(scope);

            var index = world?.Index;
            int changes = 0;
            for (int i = 0; i < scope.Entries.Count; i++) {
                var entry = scope.Entries[i];
                bool hasNearest = StationTvSchedule.TryNearestTrain(
                    document, frame, haveFrame, entry.Sample, out var nearest, out _, index);
                var phase = hasNearest ? nearest.Phase : TrainPhase.None;
                bool green = hasNearest && IsGreen(phase);
                entry.TrackId = hasNearest ? (nearest.TrackId ?? "") : "";
                entry.Phase = phase;

                if (entry.Applied && entry.IsGreen == green) continue;
                if (!entry.Applied && !green && MatchesAspect(entry, false, scope)) {
                    entry.IsGreen = false;
                    entry.Applied = true;
                    continue;
                }

                entry.IsGreen = green;
                entry.Applied = true;
                SetLensMaterial(world, entry.RedLamp, green ? scope.DarkSteel : scope.LedRed);
                SetLensMaterial(world, entry.GreenLamp, green ? scope.LedGreen : scope.DarkSteel);
                changes++;
            }
            return changes;
        }

        static bool MatchesAspect(SignalEntry entry, bool green, Scope scope) {
            var expectedRed = green ? scope.DarkSteel : scope.LedRed;
            var expectedGreen = green ? scope.LedGreen : scope.DarkSteel;
            if (entry.RedLamp != null && !ReferenceEquals(entry.RedLamp.sharedMaterial, expectedRed)) return false;
            if (entry.GreenLamp != null && !ReferenceEquals(entry.GreenLamp.sharedMaterial, expectedGreen)) return false;
            return true;
        }

        static void SetLensMaterial(StationWorldView world, Renderer lens, Material material) {
            if (!lens || !material) return;
            lens.sharedMaterial = material;
            if (world != null) {
                world.RecaptureArtwork(lens);
            } else {
                var target = lens.GetComponentInParent<StationVisibilityTarget>(true);
                if (target != null) target.Recapture(lens);
            }
        }

        static void EnsureMaterials(Scope scope) {
            if (scope.LedRed == null) {
                scope.LedRed = CreateUnlitFallback("ledRed (rail-signal)", LedRedSrgb);
                scope.Own(scope.LedRed);
            }
            if (scope.DarkSteel == null) {
                scope.DarkSteel = CreateLitFallback("darkSteel (rail-signal)", DarkSteelSrgb);
                scope.Own(scope.DarkSteel);
            }
            if (scope.LedGreen == null) {
                if (scope.LedRed != null) {
                    var clone = new Material(scope.LedRed) { name = "ledGreen (rail-signal)" };
                    SetLedColor(clone, scope.LedRed, LedGreenSrgb);
                    scope.LedGreen = clone;
                } else {
                    scope.LedGreen = CreateUnlitFallback("ledGreen (rail-signal)", LedGreenSrgb);
                }
                scope.Own(scope.LedGreen);
            }
        }

        static void SetLedColor(Material clone, Material template, Color srgb) {
            if (clone.HasProperty("baseColorFactor")) {
                bool linearSlot = false;
                if (template != null && template.HasProperty("baseColorFactor")) {
                    // `ledRed` (#ff5d47) has sRGB green ~0.365 vs linear green ~0.109.
                    float templateG = template.GetColor("baseColorFactor").g;
                    linearSlot = templateG > 0.01f && templateG < 0.2f;
                }
                clone.SetColor("baseColorFactor", linearSlot ? srgb.linear : srgb);
            }
            if (clone.HasProperty("_BaseColor")) clone.SetColor("_BaseColor", srgb);
            if (clone.HasProperty("_Color")) clone.SetColor("_Color", srgb);
        }

        static Material CreateUnlitFallback(string name, Color srgb) {
            var shader = Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Color")
                ?? Shader.Find("Sprites/Default");
            var mat = new Material(shader) { name = name };
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", srgb);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", srgb);
            return mat;
        }

        static Material CreateLitFallback(string name, Color srgb) {
            var shader = Shader.Find("Universal Render Pipeline/Lit")
                ?? Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Color")
                ?? Shader.Find("Sprites/Default");
            var mat = new Material(shader) { name = name };
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", srgb);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", srgb);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", 0.45f);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", 0.4f);
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return mat;
        }

        static Renderer FindRenderer(Transform root, string name) {
            if (root == null) return null;
            if (string.Equals(root.name, name, StringComparison.OrdinalIgnoreCase)) {
                var r = root.GetComponent<Renderer>();
                if (r != null) return r;
            }
            for (int i = 0; i < root.childCount; i++) {
                var found = FindRenderer(root.GetChild(i), name);
                if (found != null) return found;
            }
            return null;
        }

        static void Destroy(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }

        sealed class Sink : IStationFrameSink {
            public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) {
                var current = StationStreetModuleRenderer.Active != null
                    ? StationStreetModuleRenderer.Active.Current
                    : null;
                var scope = current?.RailSignals;
                if (scope == null || scope.Entries.Count == 0) return;
                var host = StationGameHost.ResolveActive();
                var published = (host?.Simulation as StationSimulationHost)?.PublishedFrame;
                if (published != null) {
                    Apply(scope, current.World, document, published.Motion, true);
                } else {
                    Apply(scope, current.World, document, default, false);
                }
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
