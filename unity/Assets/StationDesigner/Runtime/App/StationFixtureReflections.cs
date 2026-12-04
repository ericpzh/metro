using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>A top-down atlas and light field of mounted ceiling diffusers on the active storey.</summary>
    public sealed class StationFixtureReflections : IDisposable {
        const int PlaneCount = 4;
        const float DiffuserDrop = .08f;
        const float SamplesPerMetre = 16f;
        const int MaxTileEdge = 1024;
        const float LightReach = 7f;

        static readonly int AtlasId = Shader.PropertyToID("_StationFixtureAtlas");
        static readonly int AreaId = Shader.PropertyToID("_StationFixtureArea");
        static readonly int PlanesId = Shader.PropertyToID("_StationFixturePlanes");
        static readonly int BandId = Shader.PropertyToID("_StationFixtureBand");
        static readonly int LightFieldId = Shader.PropertyToID("_StationFixtureLightField");
        static readonly int LightAreaId = Shader.PropertyToID("_StationFixtureLightArea");

        internal readonly struct Diffuser : IEquatable<Diffuser> {
            public readonly Vector2 Centre;
            public readonly Vector2 Radius;
            public readonly bool Round;
            public readonly byte Peak;

            public Diffuser(ModuleFacts light) {
                var plan = StationFootprints.LightPlan(light.Rotation, light.Config);
                Centre = new Vector2(light.X + .5f + (float)plan.OffsetX, light.Y + .5f + (float)plan.OffsetY);
                Round = light.Config.Text("variant") != "rectangular";
                Radius = Round ? new Vector2(.23f, .23f)
                    : plan.Width > plan.Depth ? new Vector2(.38f, .05f) : new Vector2(.05f, .38f);
                Peak = 255;
            }

            public Diffuser(Vector2 centre, Vector2 radius, bool round, byte peak) {
                Centre = centre;
                Radius = radius;
                Round = round;
                Peak = peak;
            }

            public bool Equals(Diffuser other) =>
                Centre.Equals(other.Centre) && Radius.Equals(other.Radius) &&
                Round == other.Round && Peak == other.Peak;
        }

        StationIndex source;
        int sourceBand;
        Dictionary<int, List<Diffuser>> publishedGroups;
        IReadOnlyList<StationModuleRecord> publishedTracks;
        HashSet<Vector2Int> trenchCells;
        int publishedBand;
        Texture2D atlas;
        Texture2D lightField;
        Vector4 bandState;
        bool published;

        public int LastDiffuserPlaneCount => (int)bandState.z;
        public Vector4 LastBandState => bandState;

        public void Sync(StationIndex index, int activeLevel, bool visible) {
            if (!visible || index?.Document == null) {
                Hide();
                return;
            }
            int level = StationCoordinates.StoreyBand(activeLevel, index.Document.LevelBase);
            int storeyHeight = index.Document.StoreyHeight > 0 ? index.Document.StoreyHeight : StationLevelGrid.LadderStep;
            int upper = level + StationLevelGrid.LadderStep;
            if (!ReferenceEquals(source, index) || sourceBand != level) {
                source = index;
                sourceBand = level;
                Build(index, level);
                published = false;
            }
            if (!published) {
                Shader.SetGlobalVector(BandId, bandState);
                published = true;
            }
        }

        public void Hide() {
            if (!published) return;
            Shader.SetGlobalVector(BandId, Vector4.zero);
            published = false;
        }

        void Build(StationIndex index, int level) {
            int storeyHeight = index.Document.StoreyHeight > 0 ? index.Document.StoreyHeight : StationLevelGrid.LadderStep;
            int upper = level + StationLevelGrid.LadderStep;
            var lightGroups = new Dictionary<int, List<Diffuser>>();
            var lights = index.ModulesOfType("light");
            var mounts = lights.Count > 0 ? StationCeilingMounts.ForIndex(index) : null;
            for (int i = 0; i < lights.Count; i++) {
                var light = lights[i]?.Facts;
                if (light == null || light.ExactZ >= upper || light.ExactZ < level - storeyHeight) continue;
                float y = (float)mounts.Resolve(light, StationCeilingMounts.FallbackFor(light, storeyHeight)).Underside - DiffuserDrop;
                if (y < level || y >= upper) continue;
                int height = Mathf.RoundToInt(y * 100f);
                if (!lightGroups.TryGetValue(height, out var row)) lightGroups.Add(height, row = new List<Diffuser>());
                row.Add(new Diffuser(light));
            }

            var tracks = index.ModulesOfType("track");
            bool sameTracks = publishedBand == level && ReferenceEquals(publishedTracks, tracks);
            var trenches = sameTracks ? trenchCells : UndergroundTrackCells(tracks, level, upper);
            bool unchanged = publishedBand == level &&
                SameFixtures(publishedGroups, lightGroups) &&
                (sameTracks || (trenchCells != null && trenchCells.SetEquals(trenches)));
            publishedGroups = lightGroups;
            publishedTracks = tracks;
            trenchCells = trenches;
            publishedBand = level;
            if (unchanged) return;
            ReleaseTextures();
            bool hasField = lightGroups.Count > 0 || trenches.Count > 0;
            bandState = new Vector4(level, upper, 0f, hasField ? 2f : 1f);
            if (!hasField) return;
            BuildLightField(lightGroups, trenches);
            if (lightGroups.Count == 0) return;

            var heights = new List<int>(lightGroups.Keys);
            heights.Sort((a, b) => {
                int countOrder = lightGroups[b].Count.CompareTo(lightGroups[a].Count);
                return countOrder != 0 ? countOrder : b.CompareTo(a);
            });
            int count = Mathf.Min(PlaneCount, heights.Count);
            var min = new Vector2(float.PositiveInfinity, float.PositiveInfinity);
            var max = new Vector2(float.NegativeInfinity, float.NegativeInfinity);
            var planes = Vector4.zero;
            for (int i = 0; i < count; i++) {
                planes[i] = heights[i] * .01f;
                foreach (var fixture in lightGroups[heights[i]]) {
                    min = Vector2.Min(min, fixture.Centre - fixture.Radius);
                    max = Vector2.Max(max, fixture.Centre + fixture.Radius);
                }
            }
            // Keep a dark border around every height layer for the blurred reflection taps.
            min -= Vector2.one * 2f;
            max += Vector2.one * 2f;
            var span = max - min;
            int maxEdge = Mathf.Max(1, Mathf.Min(MaxTileEdge, SystemInfo.maxTextureSize / 2));
            float density = Mathf.Min(SamplesPerMetre, maxEdge / Mathf.Max(span.x, span.y));
            int width = Mathf.Clamp(Mathf.CeilToInt(span.x * density), 1, maxEdge);
            int heightPixels = Mathf.Clamp(Mathf.CeilToInt(span.y * density), 1, maxEdge);
            int stride = width * 2;
            var pixels = new byte[stride * heightPixels * 2];
            var texel = new Vector2(span.x / width, span.y / heightPixels);
            for (int i = 0; i < count; i++) {
                int start = (i % 2) * width + (i / 2) * heightPixels * stride;
                foreach (var fixture in lightGroups[heights[i]])
                    Stamp(fixture, min, texel, width, heightPixels, pixels, start, stride);
            }

            atlas = new Texture2D(stride, heightPixels * 2, TextureFormat.R8, true, true) {
                name = "Station ceiling diffuser atlas", filterMode = FilterMode.Trilinear, wrapMode = TextureWrapMode.Clamp,
            };
            atlas.SetPixelData(pixels, 0);
            atlas.Apply(true, true);
            Shader.SetGlobalTexture(AtlasId, atlas);
            Shader.SetGlobalVector(AreaId, new Vector4(min.x, min.y, 1f / span.x, 1f / span.y));
            Shader.SetGlobalVector(PlanesId, planes);
            bandState.z = count;
        }

        static HashSet<Vector2Int> UndergroundTrackCells(IReadOnlyList<StationModuleRecord> tracks, int level, int upper) {
            var cells = new HashSet<Vector2Int>();
            foreach (var track in tracks) {
                if (track.Z < level || track.Z >= upper || track.Z >= -1 || track.Config.Bool("bridge")) continue;
                foreach (var cell in StationFootprints.TrackCells(track)) cells.Add(new Vector2Int((int)cell.X, (int)cell.Y));
            }
            return cells;
        }

        void BuildLightField(Dictionary<int, List<Diffuser>> groups, HashSet<Vector2Int> trenches) {
            var origin = new Vector2(float.PositiveInfinity, float.PositiveInfinity);
            var max = new Vector2(float.NegativeInfinity, float.NegativeInfinity);
            foreach (var row in groups.Values) foreach (var fixture in row) {
                origin = Vector2.Min(origin, fixture.Centre - Vector2.one * LightReach);
                max = Vector2.Max(max, fixture.Centre + Vector2.one * LightReach);
            }
            foreach (var cell in trenches) {
                var position = new Vector2(cell.x, cell.y);
                origin = Vector2.Min(origin, position - Vector2.one);
                max = Vector2.Max(max, position + Vector2.one * 2f);
            }
            var span = max - origin;
            int width = Mathf.Clamp(Mathf.CeilToInt(span.x * 2f), 1, 512);
            int height = Mathf.Clamp(Mathf.CeilToInt(span.y * 2f), 1, 512);
            var texel = new Vector2(span.x / width, span.y / height);
            var values = new Color32[width * height];
            if (trenches.Count > 0) {
                for (int y = 0; y < height; y++) {
                    for (int x = 0; x < width; x++) {
                        var point = origin + Vector2.Scale(new Vector2(x + .5f, y + .5f), texel);
                        if (trenches.Contains(Vector2Int.FloorToInt(point))) values[y * width + x].g = 255;
                    }
                }
            }
            foreach (var row in groups.Values) {
                foreach (var fixture in row) {
                    bool overTracks = trenches.Contains(Vector2Int.FloorToInt(fixture.Centre));
                    var centre = fixture.Centre - origin;
                    int x0 = Mathf.Max(0, Mathf.FloorToInt((centre.x - LightReach) / texel.x));
                    int y0 = Mathf.Max(0, Mathf.FloorToInt((centre.y - LightReach) / texel.y));
                    int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((centre.x + LightReach) / texel.x));
                    int y1 = Mathf.Min(height - 1, Mathf.CeilToInt((centre.y + LightReach) / texel.y));
                    float strength = fixture.Round ? 175f : 228f;
                    for (int y = y0; y <= y1; y++) {
                        for (int x = x0; x <= x1; x++) {
                            float dx = (x + .5f) * texel.x - centre.x;
                            float dy = (y + .5f) * texel.y - centre.y;
                            float falloff = Mathf.Clamp01(1f - (dx * dx + dy * dy) / (LightReach * LightReach));
                            int at = y * width + x;
                            // A downward platform fixture mostly lights its own side of the screen.
                            // Retain a little indirect spill and full light from fixtures over the trench.
                            float spill = overTracks == (values[at].g != 0) ? 1f : .08f;
                            int light = Mathf.RoundToInt(strength * falloff * falloff * falloff * spill);
                            values[at].r = (byte)Mathf.Min(255, values[at].r + light);
                        }
                    }
                }
            }
            lightField = new Texture2D(width, height, TextureFormat.RGBA32, false, true) {
                name = "Station ceiling light falloff", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp,
            };
            lightField.SetPixelData(values, 0);
            lightField.Apply(false, true);
            Shader.SetGlobalTexture(LightFieldId, lightField);
            Shader.SetGlobalVector(LightAreaId, new Vector4(origin.x, origin.y, 1f / span.x, 1f / span.y));
        }

        static bool SameFixtures(Dictionary<int, List<Diffuser>> previous, Dictionary<int, List<Diffuser>> next) {
            if (previous == null || previous.Count != next.Count) return false;
            foreach (var pair in next) {
                if (!previous.TryGetValue(pair.Key, out var before) || before.Count != pair.Value.Count) return false;
                for (int i = 0; i < before.Count; i++) {
                    if (!before[i].Equals(pair.Value[i])) return false;
                }
            }
            return true;
        }

        static void Stamp(Diffuser fixture, Vector2 origin, Vector2 texel, int width, int height,
            byte[] pixels, int start, int stride) {
            var centre = fixture.Centre - origin;
            float filter = Mathf.Max(texel.x, texel.y);
            var radius = fixture.Radius + Vector2.one * filter;
            int x0 = Mathf.Max(0, Mathf.FloorToInt((centre.x - radius.x) / texel.x));
            int y0 = Mathf.Max(0, Mathf.FloorToInt((centre.y - radius.y) / texel.y));
            int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((centre.x + radius.x) / texel.x));
            int y1 = Mathf.Min(height - 1, Mathf.CeilToInt((centre.y + radius.y) / texel.y));
            float peak = fixture.Peak;
            for (int y = y0; y <= y1; y++) {
                for (int x = x0; x <= x1; x++) {
                    float dx = Mathf.Abs((x + .5f) * texel.x - centre.x);
                    float dy = Mathf.Abs((y + .5f) * texel.y - centre.y);
                    float distance = fixture.Round ? Mathf.Sqrt(dx * dx + dy * dy) - fixture.Radius.x
                        : Mathf.Max(dx - fixture.Radius.x, dy - fixture.Radius.y);
                    byte coverage = (byte)Mathf.RoundToInt(peak * Mathf.Clamp01(.5f - distance / filter));
                    int at = start + y * stride + x;
                    if (coverage > pixels[at]) pixels[at] = coverage;
                }
            }
        }

        void ReleaseTextures() {
            Shader.SetGlobalTexture(AtlasId, null);
            Shader.SetGlobalTexture(LightFieldId, null);
            OpeningModuleViews.SafeDestroy(atlas);
            OpeningModuleViews.SafeDestroy(lightField);
            atlas = null;
            lightField = null;
        }

        public void Dispose() {
            Hide();
            ReleaseTextures();
            source = null;
            publishedGroups = null;
            publishedTracks = null;
            trenchCells = null;
        }
    }
}
