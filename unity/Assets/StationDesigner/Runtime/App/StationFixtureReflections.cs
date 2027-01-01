using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>A top-down atlas and light field of mounted ceiling diffusers and illuminated signs on the active storey.</summary>
    public sealed class StationFixtureReflections : IDisposable {
        const int PlaneCount = 4;
        const float DiffuserDrop = .08f;
        const float SamplesPerMetre = 16f;
        const int MaxTileEdge = 1024;
        const float LightReach = 7f;
        const float SignLightReachDark = 4.6f;
        const float SignLightReachLight = 5.4f;
        const float SignGlowReachDark = 2.6f;
        const float SignGlowReachLight = 3.1f;

        static readonly int AtlasId = Shader.PropertyToID("_StationFixtureAtlas");
        static readonly int AreaId = Shader.PropertyToID("_StationFixtureArea");
        static readonly int PlanesId = Shader.PropertyToID("_StationFixturePlanes");
        static readonly int BandId = Shader.PropertyToID("_StationFixtureBand");
        static readonly int LightFieldId = Shader.PropertyToID("_StationFixtureLightField");
        static readonly int LightAreaId = Shader.PropertyToID("_StationFixtureLightArea");
        static readonly int IndoorNightFieldId = Shader.PropertyToID("_StationIndoorNightField");
        static readonly int IndoorNightAreaId = Shader.PropertyToID("_StationIndoorNightArea");
        static readonly int IndoorNightCeilingsId = Shader.PropertyToID("_StationIndoorNightCeilings");
        static readonly int IndoorNightFloorsId = Shader.PropertyToID("_StationIndoorNightFloors");
        static readonly int IndoorNightParamsId = Shader.PropertyToID("_StationIndoorNightParams");
        static readonly int AllAtlasId = Shader.PropertyToID("_StationAllFixtureAtlas");
        static readonly int AllAreaId = Shader.PropertyToID("_StationAllFixtureArea");
        static readonly int AllPlanesId = Shader.PropertyToID("_StationAllFixturePlanes");
        static readonly int AllFloorsId = Shader.PropertyToID("_StationAllFixtureFloors");
        static readonly int AllParamsId = Shader.PropertyToID("_StationAllFixtureParams");
        const int AllPlaneCapacity = 16;

        internal readonly struct Diffuser : IEquatable<Diffuser> {
            public readonly Vector2 Centre;
            public readonly Vector2 Radius;
            public readonly Vector2 Right;
            public readonly bool Round;
            public readonly byte Peak;

            public Diffuser(ModuleFacts light) {
                var plan = StationFootprints.LightPlan(light.Rotation, light.Config);
                double pox = plan.OffsetX, poy = plan.OffsetY;
                if (light.Axis != 0 && (pox != 0d || poy != 0d)) {
                    StationBlockAxis.RotateLocal(light.Axis / 90.0, pox, poy, out pox, out poy);
                }
                float ox = light.HasRailOffset ? (float)light.RailOffsetX : 0f;
                float oy = light.HasRailOffset ? (float)light.RailOffsetY : 0f;
                Centre = new Vector2(light.X + .5f + ox + (float)pox, light.Y + .5f + oy + (float)poy);
                Round = light.Config.Text("variant") != "rectangular";
                Radius = Round ? new Vector2(.23f, .23f)
                    : plan.Width > plan.Depth ? new Vector2(.38f, .05f) : new Vector2(.05f, .38f);
                if (!Round && light.Axis != 0) {
                    float a = light.Axis * Mathf.Deg2Rad;
                    Right = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                } else {
                    Right = Vector2.right;
                }
                Peak = 255;
            }

            public Diffuser(Vector2 centre, Vector2 radius, bool round, byte peak)
                : this(centre, radius, Vector2.right, round, peak) { }

            public Diffuser(Vector2 centre, Vector2 radius, Vector2 right, bool round, byte peak) {
                Centre = centre;
                Radius = radius;
                Right = right.sqrMagnitude > 1e-6f ? right.normalized : Vector2.right;
                Round = round;
                Peak = peak;
            }

            public Vector2 BoundingRadius =>
                Round || (Mathf.Abs(Right.y) < 1e-4f)
                    ? Radius
                    : new Vector2(
                        Mathf.Abs(Right.x) * Radius.x + Mathf.Abs(Right.y) * Radius.y,
                        Mathf.Abs(Right.y) * Radius.x + Mathf.Abs(Right.x) * Radius.y);

            public bool Equals(Diffuser other) =>
                Centre.Equals(other.Centre) && Radius.Equals(other.Radius) &&
                Right.Equals(other.Right) && Round == other.Round && Peak == other.Peak;
        }

        internal readonly struct SignLight : IEquatable<SignLight> {
            public readonly Vector2 Centre;
            public readonly Vector2 Axis;
            public readonly float Width;
            public readonly float Height;
            public readonly float Elevation;
            public readonly bool Hung;
            public readonly bool LightGround;
            public readonly bool DoubleSided;

            public SignLight(Vector2 centre, Vector2 axis, float width, float height, float elevation,
                bool hung, bool lightGround, bool doubleSided) {
                Centre = centre;
                Axis = axis;
                Width = width;
                Height = height;
                Elevation = elevation;
                Hung = hung;
                LightGround = lightGround;
                DoubleSided = doubleSided;
            }

            public float LightReach => LightGround ? SignLightReachLight : SignLightReachDark;
            public float GlowReach => LightGround ? SignGlowReachLight : SignGlowReachDark;

            public bool Equals(SignLight other) =>
                Centre.Equals(other.Centre) && Axis.Equals(other.Axis) &&
                Mathf.Approximately(Width, other.Width) && Mathf.Approximately(Height, other.Height) &&
                Mathf.Approximately(Elevation, other.Elevation) && Hung == other.Hung &&
                LightGround == other.LightGround && DoubleSided == other.DoubleSided;
        }

        readonly struct ParsedSign {
            public readonly bool Valid;
            public readonly bool Hung;
            public readonly bool DoubleSided;
            public readonly bool LightGround;
            public readonly float Width;
            public readonly float Height;
            public readonly Vector2 CentreOffset;

            public ParsedSign(bool valid, bool hung, bool doubleSided, bool lightGround,
                float width, float height, Vector2 centreOffset) {
                Valid = valid;
                Hung = hung;
                DoubleSided = doubleSided;
                LightGround = lightGround;
                Width = width;
                Height = height;
                CentreOffset = centreOffset;
            }
        }

        sealed class ReferenceComparer : IEqualityComparer<StationModuleRecord> {
            public static readonly ReferenceComparer Instance = new ReferenceComparer();
            public bool Equals(StationModuleRecord x, StationModuleRecord y) => ReferenceEquals(x, y);
            public int GetHashCode(StationModuleRecord obj) =>
                obj == null ? 0 : System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(obj);
        }

        readonly Dictionary<StationModuleRecord, ParsedSign> parsedSigns =
            new Dictionary<StationModuleRecord, ParsedSign>(ReferenceComparer.Instance);
        string parsedSignCity = "";
        readonly StationBulbLights bulbLights = new StationBulbLights();
        readonly StationSurfaceLights surfaceLights = new StationSurfaceLights();

        StationIndex source;
        object sourceCells;
        string sourceCity;
        IReadOnlyList<StationModuleRecord> sourceLights;
        IReadOnlyList<StationModuleRecord> sourceSigns;
        IReadOnlyList<StationModuleRecord> sourceTracks;
        int sourceBand;
        int sourceUpper;
        StationCeilingMounts cachedMounts;
        Dictionary<int, List<Diffuser>> publishedGroups;
        List<SignLight> publishedSigns;
        IReadOnlyList<StationModuleRecord> publishedTracks;
        HashSet<Vector2Int> trenchCells;
        int publishedBand;
        int publishedUpper;
        Texture2D atlas;
        Texture2D lightField;
        Texture2D indoorNightField;
        object indoorNightCells;
        IReadOnlyList<StationModuleRecord> indoorNightLights;
        Vector4 indoorNightArea;
        readonly Vector4[] indoorNightCeilings = new Vector4[4];
        readonly Vector4[] indoorNightFloors = new Vector4[4];
        Vector4 indoorNightParams;
        Texture2D allAtlas;
        object allAtlasCells;
        string allAtlasCity;
        IReadOnlyList<StationModuleRecord> allAtlasLights;
        IReadOnlyList<StationModuleRecord> allAtlasSigns;
        Vector4 allFixtureArea;
        readonly Vector4[] allFixturePlanes = new Vector4[4];
        readonly Vector4[] allFixtureFloors = new Vector4[4];
        Vector4 allFixtureParams;
        Color32[] allAtlasScratch;
        bool publishedAllStoreys;
        byte[] atlasScratch;
        Color32[] lightFieldScratch;
        Color32[] indoorNightScratch;
        Vector4 bandState;
        bool published;

        public int LastDiffuserPlaneCount => (int)bandState.z;
        public int LastAllStoreyPlaneCount => publishedAllStoreys ? (int)allFixtureParams.x : 0;
        public bool LastAllStoreysActive => publishedAllStoreys;
        public int LastSignLightCount => publishedSigns?.Count ?? 0;
        public int LastBulbEmitterCount => bulbLights.EmitterCount;
        public int LastBulbActiveLightCount => bulbLights.ActiveLightCount;
        public int LastSurfaceLightEmitterCount => surfaceLights.EmitterCount;
        public int LastSurfaceLightActiveCount => surfaceLights.ActiveLightCount;
        public StationSurfaceLights SurfaceLights => surfaceLights;
        public Vector4 LastBandState => bandState;

        public void Sync(StationIndex index, int activeLevel, bool visible, Camera overrideCamera = null, bool allStoreys = false) {
            if (!visible || index?.Document == null) {
                Hide();
                return;
            }
            int storeyHeight = index.Document.StoreyHeight > 0 ? index.Document.StoreyHeight : StationLevelGrid.LadderStep;
            int level = StationFloors.Band(activeLevel, index.Document.Floors, index.Document.LevelBase, storeyHeight);
            int bandHeight = StationFloors.BandHeight(level, index.Document.Floors, index.Document.LevelBase, storeyHeight);
            int upper = level + bandHeight;
            var lights = index.ModulesOfType("light");
            var signRecords = index.ModulesOfType("sign");
            var tracks = index.ModulesOfType("track");
            var docCells = index.Document.Cells;
            string docCity = index.Document.City ?? "";
            bool inputsSame = source != null && sourceBand == level && sourceUpper == upper &&
                ReferenceEquals(sourceCells, docCells) &&
                ReferenceEquals(sourceLights, lights) &&
                ReferenceEquals(sourceSigns, signRecords) &&
                ReferenceEquals(sourceTracks, tracks) &&
                string.Equals(sourceCity, docCity, StringComparison.Ordinal);
            if (!inputsSame) {
                source = index;
                sourceCells = docCells;
                sourceCity = docCity;
                sourceLights = lights;
                sourceSigns = signRecords;
                sourceTracks = tracks;
                sourceBand = level;
                sourceUpper = upper;
                cachedMounts = null;
                Build(index, level, bandHeight);
                published = false;
            } else if (!ReferenceEquals(source, index)) {
                source = index;
                cachedMounts = null;
            }
            if (!ReferenceEquals(indoorNightCells, docCells) || !ReferenceEquals(indoorNightLights, lights)) {
                indoorNightCells = docCells;
                indoorNightLights = lights;
                BuildIndoorNightField(index, lights, storeyHeight);
                published = false;
            }
            if (allStoreys && (!ReferenceEquals(allAtlasCells, docCells) ||
                !ReferenceEquals(allAtlasLights, lights) ||
                !ReferenceEquals(allAtlasSigns, signRecords) ||
                !string.Equals(allAtlasCity, docCity, StringComparison.Ordinal))) {
                allAtlasCells = docCells;
                allAtlasLights = lights;
                allAtlasSigns = signRecords;
                allAtlasCity = docCity;
                BuildAllStoreyAtlas(index, lights, signRecords, docCity, storeyHeight);
                published = false;
            }
            if (allStoreys != publishedAllStoreys) {
                publishedAllStoreys = allStoreys;
                published = false;
            }
            if (!published) {
                Shader.SetGlobalVector(BandId, bandState);
                PublishIndoorNightGlobals();
                PublishAllStoreyGlobals();
                published = true;
            }
            bulbLights.Sync(index, level, upper, bandHeight, cachedMounts, isVisible: true, overrideCamera: overrideCamera, allStoreys: allStoreys);
            surfaceLights.Sync(index, level, upper, bandHeight, cachedMounts, isVisible: true, overrideCamera: overrideCamera, allStoreys: allStoreys);
        }

        public void Hide() {
            bulbLights.Hide();
            surfaceLights.Hide();
            if (!published) return;
            Shader.SetGlobalVector(BandId, Vector4.zero);
            Shader.SetGlobalVector(IndoorNightParamsId, Vector4.zero);
            Shader.SetGlobalVector(AllParamsId, Vector4.zero);
            publishedAllStoreys = false;
            published = false;
        }

        void Build(StationIndex index, int level, int bandHeight) {
            int storeyHeight = bandHeight > 0 ? bandHeight : StationLevelGrid.LadderStep;
            int upper = level + storeyHeight;
            var lightGroups = new Dictionary<int, List<Diffuser>>();
            var lights = index.ModulesOfType("light");
            var signRecords = index.ModulesOfType("sign");
            var mounts = (lights.Count > 0 || signRecords.Count > 0) ? StationCeilingMounts.ForIndex(index) : null;
            cachedMounts = mounts;
            for (int i = 0; i < lights.Count; i++) {
                var light = lights[i]?.Facts;
                if (light != null && StationFootprints.IsWallLight(light.Type, light.Config)) continue;
                if (light == null || light.ExactZ >= upper || light.ExactZ < level - storeyHeight) continue;
                float y = (float)mounts.Resolve(light, StationCeilingMounts.FallbackFor(light, storeyHeight)).Underside - DiffuserDrop;
                if (y < level || y >= upper) continue;
                int height = Mathf.RoundToInt(y * 100f);
                if (!lightGroups.TryGetValue(height, out var row)) lightGroups.Add(height, row = new List<Diffuser>());
                row.Add(new Diffuser(light));
            }

            string city = index.Document.City ?? "";
            if (!string.Equals(parsedSignCity, city, StringComparison.Ordinal)) {
                parsedSigns.Clear();
                parsedSignCity = city;
            }
            var signs = new List<SignLight>();
            var signGroups = new Dictionary<int, List<Diffuser>>();
            for (int i = 0; i < signRecords.Count; i++) {
                var record = signRecords[i];
                var facts = record?.Facts;
                if (facts == null || facts.ExactZ >= upper || facts.ExactZ < level - storeyHeight) continue;
                var parsed = ParseSign(record, city);
                if (!parsed.Valid) continue;
                float centreY;
                if (parsed.Hung) {
                    float underside = (float)mounts.Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                    centreY = underside - StationSignMounts.HangDrop;
                } else {
                    bool booth = !string.IsNullOrEmpty(record.Config.Text("boothId"));
                    centreY = (float)(facts.ExactZ + 1d) + StationSignMounts.PanelCentre(StationSignMount.Wall, 0f, booth);
                }
                if (centreY < level || centreY >= upper) continue;
                var rotation = ModulePlacement.Rotation(facts);
                var right = rotation * Vector3.right;
                var axis = new Vector2(right.x, right.z);
                if (axis.sqrMagnitude < 1e-4f) axis = Vector2.right;
                else axis.Normalize();
                var frontDir = rotation * Vector3.forward;
                float rox = facts.HasRailOffset ? (float)facts.RailOffsetX : 0f;
                float roy = facts.HasRailOffset ? (float)facts.RailOffsetY : 0f;
                var centre = new Vector2((float)facts.X + .5f + rox + parsed.CentreOffset.x, (float)facts.Y + .5f + roy + parsed.CentreOffset.y);
                if (!parsed.Hung) centre += new Vector2(frontDir.x, frontDir.z) * (-.18f);
                var signLight = new SignLight(centre, axis, parsed.Width, parsed.Height, centreY,
                    parsed.Hung, parsed.LightGround, parsed.DoubleSided);
                signs.Add(signLight);

                if (parsed.Hung) {
                    float bottomY = Mathf.Max(level + .1f, centreY - parsed.Height * .5f);
                    int height = Mathf.RoundToInt(bottomY * 100f);
                    float halfLength = Mathf.Max(.18f, (parsed.Width - .08f) * .5f);
                    var radius = new Vector2(halfLength, .07f);
                    byte peak = parsed.LightGround ? (byte)148 : (byte)88;
                    if (!signGroups.TryGetValue(height, out var row)) signGroups.Add(height, row = new List<Diffuser>());
                    row.Add(new Diffuser(centre, radius, axis, round: false, peak));
                }
            }

            // Combine ceiling lights and hanging signs into the atlas candidate map,
            // prioritizing ceiling light heights whenever more than four planes exist.
            var combinedGroups = new Dictionary<int, List<Diffuser>>(lightGroups.Count + signGroups.Count);
            foreach (var pair in lightGroups) combinedGroups[pair.Key] = new List<Diffuser>(pair.Value);
            foreach (var pair in signGroups) {
                if (!combinedGroups.TryGetValue(pair.Key, out var row)) combinedGroups[pair.Key] = row = new List<Diffuser>(pair.Value.Count);
                row.AddRange(pair.Value);
            }

            var tracks = index.ModulesOfType("track");
            bool sameTracks = publishedBand == level && publishedUpper == upper && ReferenceEquals(publishedTracks, tracks);
            var trenches = sameTracks ? trenchCells : UndergroundTrackCells(tracks, level, upper);
            bool unchanged = publishedBand == level &&
                publishedUpper == upper &&
                SameFixtures(publishedGroups, combinedGroups) &&
                SameSigns(publishedSigns, signs) &&
                (sameTracks || (trenchCells != null && trenchCells.SetEquals(trenches)));
            publishedGroups = combinedGroups;
            publishedSigns = signs;
            publishedTracks = tracks;
            trenchCells = trenches;
            publishedBand = level;
            publishedUpper = upper;
            if (unchanged) return;
            bool hasField = lightGroups.Count > 0 || signs.Count > 0 || trenches.Count > 0;
            bandState = new Vector4(level, upper, 0f, hasField ? 2f : 1f);
            if (!hasField) {
                ReleaseTextures();
                return;
            }
            BuildLightField(lightGroups, signs, trenches);
            if (combinedGroups.Count == 0) {
                if (atlas != null) {
                    if (Application.isPlaying) UnityEngine.Object.Destroy(atlas);
                    else UnityEngine.Object.DestroyImmediate(atlas);
                    atlas = null;
                }
                return;
            }

            // Use ceiling diffuser planes first (most common heights first), then hanging sign planes.
            var heights = new List<int>(combinedGroups.Keys);
            heights.Sort((a, b) => {
                int aLight = lightGroups.TryGetValue(a, out var al) ? al.Count : 0;
                int bLight = lightGroups.TryGetValue(b, out var bl) ? bl.Count : 0;
                if ((aLight > 0) != (bLight > 0)) return bLight.CompareTo(aLight);
                int primary = aLight > 0 ? bLight.CompareTo(aLight) : combinedGroups[b].Count.CompareTo(combinedGroups[a].Count);
                return primary != 0 ? primary : b.CompareTo(a);
            });
            int count = Mathf.Min(PlaneCount, heights.Count);
            var min = new Vector2(float.PositiveInfinity, float.PositiveInfinity);
            var max = new Vector2(float.NegativeInfinity, float.NegativeInfinity);
            var planes = Vector4.zero;
            for (int i = 0; i < count; i++) {
                planes[i] = heights[i] * .01f;
                foreach (var fixture in combinedGroups[heights[i]]) {
                    var br = fixture.BoundingRadius;
                    min = Vector2.Min(min, fixture.Centre - br);
                    max = Vector2.Max(max, fixture.Centre + br);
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
            int atlasTexHeight = heightPixels * 2;
            int pixelCount = stride * atlasTexHeight;
            if (atlasScratch == null || atlasScratch.Length != pixelCount) atlasScratch = new byte[pixelCount];
            else Array.Clear(atlasScratch, 0, pixelCount);
            var pixels = atlasScratch;
            var texel = new Vector2(span.x / width, span.y / heightPixels);
            for (int i = 0; i < count; i++) {
                int start = (i % 2) * width + (i / 2) * heightPixels * stride;
                foreach (var fixture in combinedGroups[heights[i]])
                    Stamp(fixture, min, texel, width, heightPixels, pixels, start, stride);
            }

            if (atlas == null || atlas.width != stride || atlas.height != atlasTexHeight) {
                if (atlas != null) {
                    if (Application.isPlaying) UnityEngine.Object.Destroy(atlas);
                    else UnityEngine.Object.DestroyImmediate(atlas);
                }
                atlas = new Texture2D(stride, atlasTexHeight, TextureFormat.R8, true, true) {
                    name = "Station ceiling diffuser atlas", filterMode = FilterMode.Trilinear, wrapMode = TextureWrapMode.Clamp,
                };
            }
            atlas.SetPixelData(pixels, 0);
            atlas.Apply(true, false);
            Shader.SetGlobalTexture(AtlasId, atlas);
            Shader.SetGlobalVector(AreaId, new Vector4(min.x, min.y, 1f / span.x, 1f / span.y));
            Shader.SetGlobalVector(PlanesId, planes);
            bandState.z = count;
        }

        ParsedSign ParseSign(StationModuleRecord record, string city) {
            if (parsedSigns.TryGetValue(record, out var cached)) return cached;
            var config = record.Config;
            var mount = StationSignMounts.Of(config.Text("mount"));
            bool hung = StationSignMounts.Hung(mount);
            var boards = StationSignBoards.FromConfig(config.Json("front"), config.Json("back"), config.Json("components"));
            if (!boards.Supported) {
                var invalid = default(ParsedSign);
                parsedSigns[record] = invalid;
                return invalid;
            }
            var mounted = boards.Mounted(mount);
            bool hasFront = StationSignBoards.HasInk(mounted.Front, StationSignFaceName.Front);
            bool hasBack = StationSignMounts.DoubleSided(mount) && StationSignBoards.HasInk(mounted.Back, StationSignFaceName.Back);
            if (!hasFront && !hasBack) {
                var empty = default(ParsedSign);
                parsedSigns[record] = empty;
                return empty;
            }
            var panel = StationSignBoards.Panel(mounted);
            bool lightGround = IsLightFaceGround(config.Text("frontBg"), city) ||
                (hasBack && IsLightFaceGround(config.Text("backBg"), city));
            Vector2 offset = Vector2.zero;
            if (!hung && !string.IsNullOrEmpty(config.Text("boothId"))) {
                offset = StationSignViews.BoothOffset(record);
            }
            var parsed = new ParsedSign(true, hung, hasFront && hasBack, lightGround, panel.x, panel.y, offset);
            parsedSigns[record] = parsed;
            return parsed;
        }

        static bool IsLightFaceGround(string authoredBg, string city) {
            string hex = StationSignEdits.NormalizeBg(authoredBg);
            if (string.IsNullOrEmpty(hex)) hex = StationSignView.DefaultBgHexForCity(city);
            return ColorUtility.TryParseHtmlString(hex, out var parsed) && !StationSignView.IsDarkSignGround(parsed);
        }

        static HashSet<Vector2Int> UndergroundTrackCells(IReadOnlyList<StationModuleRecord> tracks, int level, int upper) {
            var cells = new HashSet<Vector2Int>();
            foreach (var track in tracks) {
                if (track.Z < level || track.Z >= upper || track.Z >= -1 || track.Config.Bool("bridge")) continue;
                foreach (var cell in StationFootprints.TrackCells(track)) cells.Add(new Vector2Int((int)cell.X, (int)cell.Y));
            }
            return cells;
        }

        void BuildLightField(Dictionary<int, List<Diffuser>> groups, List<SignLight> signs, HashSet<Vector2Int> trenches) {
            var origin = new Vector2(float.PositiveInfinity, float.PositiveInfinity);
            var max = new Vector2(float.NegativeInfinity, float.NegativeInfinity);
            foreach (var row in groups.Values) foreach (var fixture in row) {
                origin = Vector2.Min(origin, fixture.Centre - Vector2.one * LightReach);
                max = Vector2.Max(max, fixture.Centre + Vector2.one * LightReach);
            }
            for (int i = 0; i < signs.Count; i++) {
                var sign = signs[i];
                var reach = Vector2.one * sign.LightReach + new Vector2(Mathf.Abs(sign.Axis.x), Mathf.Abs(sign.Axis.y)) * (sign.Width * .5f);
                origin = Vector2.Min(origin, sign.Centre - reach);
                max = Vector2.Max(max, sign.Centre + reach);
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
            int lfCount = width * height;
            if (lightFieldScratch == null || lightFieldScratch.Length != lfCount) lightFieldScratch = new Color32[lfCount];
            else Array.Clear(lightFieldScratch, 0, lfCount);
            var values = lightFieldScratch;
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
            for (int i = 0; i < signs.Count; i++) {
                StampSignLight(signs[i], origin, texel, width, height, trenches, values);
            }
            if (lightField == null || lightField.width != width || lightField.height != height) {
                if (lightField != null) {
                    if (Application.isPlaying) UnityEngine.Object.Destroy(lightField);
                    else UnityEngine.Object.DestroyImmediate(lightField);
                }
                lightField = new Texture2D(width, height, TextureFormat.RGBA32, false, true) {
                    name = "Station ceiling light falloff", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp,
                };
            }
            lightField.SetPixelData(values, 0);
            lightField.Apply(false, false);
            Shader.SetGlobalTexture(LightFieldId, lightField);
            Shader.SetGlobalVector(LightAreaId, new Vector4(origin.x, origin.y, 1f / span.x, 1f / span.y));
        }

        static void StampSignLight(SignLight sign, Vector2 origin, Vector2 texel, int width, int height,
            HashSet<Vector2Int> trenches, Color32[] values) {
            float reach = sign.LightReach;
            float reachSq = reach * reach;
            float glowReach = sign.GlowReach;
            float glowReachSq = glowReach * glowReach;
            float halfLength = Mathf.Max(0f, (sign.Width - .2f) * .5f);
            float baseFill = (sign.LightGround ? 155f : 112f) * (sign.DoubleSided ? 1.15f : 1f);
            float baseGlow = (sign.LightGround ? 235f : 175f) * (sign.DoubleSided ? 1.1f : 1f);
            bool overTracks = trenches.Contains(Vector2Int.FloorToInt(sign.Centre));

            var centre = sign.Centre - origin;
            float extX = Mathf.Abs(sign.Axis.x) * halfLength + reach;
            float extY = Mathf.Abs(sign.Axis.y) * halfLength + reach;
            int x0 = Mathf.Max(0, Mathf.FloorToInt((centre.x - extX) / texel.x));
            int y0 = Mathf.Max(0, Mathf.FloorToInt((centre.y - extY) / texel.y));
            int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((centre.x + extX) / texel.x));
            int y1 = Mathf.Min(height - 1, Mathf.CeilToInt((centre.y + extY) / texel.y));
            for (int y = y0; y <= y1; y++) {
                float py = (y + .5f) * texel.y - centre.y;
                for (int x = x0; x <= x1; x++) {
                    float px = (x + .5f) * texel.x - centre.x;
                    // Closest distance to the sign's illuminated horizontal segment.
                    float along = Mathf.Clamp(px * sign.Axis.x + py * sign.Axis.y, -halfLength, halfLength);
                    float dx = px - sign.Axis.x * along;
                    float dy = py - sign.Axis.y * along;
                    float distSq = dx * dx + dy * dy;
                    if (distSq >= reachSq) continue;
                    int at = y * width + x;
                    float spill = overTracks == (values[at].g != 0) ? 1f : .08f;
                    float falloff = 1f - distSq / reachSq;
                    int fill = Mathf.RoundToInt(baseFill * falloff * falloff * falloff * spill);
                    values[at].r = (byte)Mathf.Min(255, values[at].r + fill);
                    if (distSq < glowReachSq) {
                        float glowFalloff = 1f - distSq / glowReachSq;
                        int glow = Mathf.RoundToInt(baseGlow * glowFalloff * glowFalloff * spill);
                        if (glow > values[at].b) values[at].b = (byte)Mathf.Min(255, glow);
                    }
                }
            }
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

        static bool SameSigns(List<SignLight> previous, List<SignLight> next) {
            if (previous == null || previous.Count != next.Count) return false;
            for (int i = 0; i < next.Count; i++) {
                if (!previous[i].Equals(next[i])) return false;
            }
            return true;
        }

        static void Stamp(Diffuser fixture, Vector2 origin, Vector2 texel, int width, int height,
            byte[] pixels, int start, int stride) {
            var centre = fixture.Centre - origin;
            float filter = Mathf.Max(texel.x, texel.y);
            var radius = fixture.BoundingRadius + Vector2.one * filter;
            int x0 = Mathf.Max(0, Mathf.FloorToInt((centre.x - radius.x) / texel.x));
            int y0 = Mathf.Max(0, Mathf.FloorToInt((centre.y - radius.y) / texel.y));
            int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((centre.x + radius.x) / texel.x));
            int y1 = Mathf.Min(height - 1, Mathf.CeilToInt((centre.y + radius.y) / texel.y));
            float peak = fixture.Peak;
            float rx = fixture.Right.x, ry = fixture.Right.y;
            for (int y = y0; y <= y1; y++) {
                float py = (y + .5f) * texel.y - centre.y;
                for (int x = x0; x <= x1; x++) {
                    float px = (x + .5f) * texel.x - centre.x;
                    float distance;
                    if (fixture.Round) {
                        distance = Mathf.Sqrt(px * px + py * py) - fixture.Radius.x;
                    } else {
                        float dx = Mathf.Abs(px * rx + py * ry);
                        float dy = Mathf.Abs(-px * ry + py * rx);
                        distance = Mathf.Max(dx - fixture.Radius.x, dy - fixture.Radius.y);
                    }
                    byte coverage = (byte)Mathf.RoundToInt(peak * Mathf.Clamp01(.5f - distance / filter));
                    int at = start + y * stride + x;
                    if (coverage > pixels[at]) pixels[at] = coverage;
                }
            }
        }

        /// <summary>
        /// Bake a floor-agnostic, camera-independent 4-plane indoor night light field covering up
        /// to four ceiling-light elevation bands across the entire station simultaneously (packed
        /// into RGBA channels) so every lit room shines downward from its physical ceiling height
        /// regardless of which ActiveLevel is selected.
        /// </summary>
        void BuildIndoorNightField(StationIndex index, IReadOnlyList<StationModuleRecord> lights, int storeyHeight) {
            if (lights == null || lights.Count == 0) {
                ReleaseIndoorNightField();
                return;
            }
            var mounts = cachedMounts ?? StationCeilingMounts.ForIndex(index);
            cachedMounts = mounts;

            var doc = index.Document;
            var byPlane = new Dictionary<long, (float maxUnderside, float minFloor, List<Diffuser> fixtures)>();
            for (int i = 0; i < lights.Count; i++) {
                var facts = lights[i]?.Facts;
                if (facts != null && StationFootprints.IsWallLight(facts.Type, facts.Config)) continue;
                if (facts == null) continue;
                float underside = (float)mounts.Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                int lightBand = StationFloors.Band(facts.Z, doc.Floors, doc.LevelBase, storeyHeight);
                float lightFloor = ResolveFloorBelow(index, facts.X, facts.Y, underside, lightBand, storeyHeight);
                long key = PackPlaneKey(Mathf.RoundToInt(underside), Mathf.RoundToInt(lightFloor * 10f));
                if (!byPlane.TryGetValue(key, out var group)) {
                    group = (underside, lightFloor, new List<Diffuser>());
                } else {
                    if (underside > group.maxUnderside) group.maxUnderside = underside;
                    if (lightFloor < group.minFloor) group.minFloor = lightFloor;
                }
                group.fixtures.Add(new Diffuser(facts));
                byPlane[key] = group;
            }
            if (byPlane.Count == 0) {
                ReleaseIndoorNightField();
                return;
            }

            var keys = new List<long>(byPlane.Keys);
            // Pack up to 16 distinct ceiling height planes into a 2x2 tiled RGBA32 texture
            // (4 tiles x 4 channels) so multi-storey stations never drop a floor plane.
            if (keys.Count > 16) {
                keys.Sort((a, b) => byPlane[b].fixtures.Count.CompareTo(byPlane[a].fixtures.Count));
                keys.RemoveRange(16, keys.Count - 16);
            }
            keys.Sort();

            const float reach = 12.0f;
            float reachSq = reach * reach;
            var origin = new Vector2(float.PositiveInfinity, float.PositiveInfinity);
            var max = new Vector2(float.NegativeInfinity, float.NegativeInfinity);
            for (int t = 0; t < 4; t++) {
                indoorNightCeilings[t] = new Vector4(-1e5f, -1e5f, -1e5f, -1e5f);
                indoorNightFloors[t] = new Vector4(1e5f, 1e5f, 1e5f, 1e5f);
            }
            int planeCount = keys.Count;
            for (int p = 0; p < planeCount; p++) {
                var group = byPlane[keys[p]];
                float ceilY = group.maxUnderside;
                float floorY = group.minFloor;
                var cVec = indoorNightCeilings[p >> 2];
                var fVec = indoorNightFloors[p >> 2];
                cVec[p & 3] = ceilY;
                fVec[p & 3] = floorY;
                indoorNightCeilings[p >> 2] = cVec;
                indoorNightFloors[p >> 2] = fVec;
                var list = group.fixtures;
                for (int i = 0; i < list.Count; i++) {
                    var c = list[i].Centre;
                    origin = Vector2.Min(origin, c - Vector2.one * reach);
                    max = Vector2.Max(max, c + Vector2.one * reach);
                }
            }

            var span = max - origin;
            if (span.x <= 0.01f || span.y <= 0.01f) {
                ReleaseIndoorNightField();
                return;
            }
            int tileW = Mathf.Clamp(Mathf.CeilToInt(span.x * 2f), 1, 384);
            int tileH = Mathf.Clamp(Mathf.CeilToInt(span.y * 2f), 1, 384);
            int texW = tileW * 2;
            int texH = tileH * 2;
            var texel = new Vector2(span.x / tileW, span.y / tileH);
            int count = texW * texH;
            if (indoorNightScratch == null || indoorNightScratch.Length != count) indoorNightScratch = new Color32[count];
            else Array.Clear(indoorNightScratch, 0, count);
            var values = indoorNightScratch;

            for (int p = 0; p < planeCount; p++) {
                int tile = p >> 2;
                int channel = p & 3;
                int tileOffX = (tile & 1) * tileW;
                int tileOffY = (tile >> 1) * tileH;
                var list = byPlane[keys[p]].fixtures;
                for (int i = 0; i < list.Count; i++) {
                    var fixture = list[i];
                    var centre = fixture.Centre - origin;
                    int x0 = Mathf.Max(0, Mathf.FloorToInt((centre.x - reach) / texel.x));
                    int y0 = Mathf.Max(0, Mathf.FloorToInt((centre.y - reach) / texel.y));
                    int x1 = Mathf.Min(tileW - 1, Mathf.CeilToInt((centre.x + reach) / texel.x));
                    int y1 = Mathf.Min(tileH - 1, Mathf.CeilToInt((centre.y + reach) / texel.y));
                    float strength = fixture.Round ? 195f : 240f;
                    for (int y = y0; y <= y1; y++) {
                        float dy = (y + 0.5f) * texel.y - centre.y;
                        float dySq = dy * dy;
                        int row = (tileOffY + y) * texW + tileOffX;
                        for (int x = x0; x <= x1; x++) {
                            float dx = (x + 0.5f) * texel.x - centre.x;
                            float dSq = dx * dx + dySq;
                            if (dSq >= reachSq) continue;
                            float falloff = 1f - dSq / reachSq;
                            int add = Mathf.RoundToInt(strength * falloff * falloff * (0.35f + 0.65f * falloff));
                            int at = row + x;
                            var px = values[at];
                            switch (channel) {
                                case 0: px.r = (byte)Mathf.Min(255, px.r + add); break;
                                case 1: px.g = (byte)Mathf.Min(255, px.g + add); break;
                                case 2: px.b = (byte)Mathf.Min(255, px.b + add); break;
                                default: px.a = (byte)Mathf.Min(255, px.a + add); break;
                            }
                            values[at] = px;
                        }
                    }
                }
            }

            if (indoorNightField == null || indoorNightField.width != texW || indoorNightField.height != texH) {
                OpeningModuleViews.SafeDestroy(indoorNightField);
                indoorNightField = new Texture2D(texW, texH, TextureFormat.RGBA32, false, true) {
                    name = "Station indoor night light field",
                    filterMode = FilterMode.Bilinear,
                    wrapMode = TextureWrapMode.Clamp,
                    hideFlags = HideFlags.HideAndDontSave,
                };
            }
            indoorNightField.SetPixelData(values, 0);
            indoorNightField.Apply(false, false);
            indoorNightArea = new Vector4(origin.x, origin.y, 1f / span.x, 1f / span.y);
            indoorNightParams = new Vector4(planeCount, 0f, 0f, 1f);
        }

        static long PackPlaneKey(int primary, int floorDeciM) =>
            ((long)primary << 32) | (uint)floorDeciM;

        /// <summary>
        /// Find the physical floor slab directly beneath a ceiling fixture so multi-storey atriums
        /// reach all the way down to their true floor while separate stacked rooms stop cleanly inside
        /// the solid concrete slab separating them (z + 0.5 m).
        /// </summary>
        static float ResolveFloorBelow(StationIndex index, int x, int y, float emitterY, int fallbackBand, int storeyHeight) {
            int startZ = Mathf.FloorToInt(emitterY - 0.05f);
            int stopZ = fallbackBand - Mathf.Max(1, storeyHeight) * 6;
            for (int z = startZ; z >= stopZ; z--) {
                var cell = index.GetCell(x, y, z);
                if (cell != null) {
                    if (cell.IsSolid) return z + 0.5f;
                } else if (z == StationCeilingMounts.GroundZ) {
                    return z + 0.5f;
                }
            }
            return fallbackBand + 0.5f;
        }

        /// <summary>
        /// Bake a station-wide, ActiveLevel-independent 16-plane RGBA32 diffuser reflection atlas
        /// for Photo mode (HideUi), grouping emitters by (plane height, physical floor below) so
        /// reflections stay continuous across multi-storey atriums without leaking through solid slabs.
        /// </summary>
        void BuildAllStoreyAtlas(StationIndex index, IReadOnlyList<StationModuleRecord> lights,
            IReadOnlyList<StationModuleRecord> signRecords, string city, int storeyHeight) {
            var doc = index.Document;
            var mounts = cachedMounts ?? ((lights.Count > 0 || signRecords.Count > 0) ? StationCeilingMounts.ForIndex(index) : null);
            cachedMounts = mounts;

            var lightGroups = new Dictionary<long, (float planeY, float floorY, List<Diffuser> fixtures)>();
            for (int i = 0; i < lights.Count; i++) {
                var light = lights[i]?.Facts;
                if (light == null || StationFootprints.IsWallLight(light.Type, light.Config)) continue;
                float planeY = (float)mounts.Resolve(light, StationCeilingMounts.FallbackFor(light, storeyHeight)).Underside - DiffuserDrop;
                int lightBand = StationFloors.Band(light.Z, doc.Floors, doc.LevelBase, storeyHeight);
                float floorY = ResolveFloorBelow(index, light.X, light.Y, planeY, lightBand, storeyHeight);
                long key = PackPlaneKey(Mathf.RoundToInt(planeY * 100f), Mathf.RoundToInt(floorY * 10f));
                if (!lightGroups.TryGetValue(key, out var group)) {
                    group = (planeY, floorY, new List<Diffuser>());
                }
                group.fixtures.Add(new Diffuser(light));
                lightGroups[key] = group;
            }

            if (!string.Equals(parsedSignCity, city, StringComparison.Ordinal)) {
                parsedSigns.Clear();
                parsedSignCity = city;
            }
            var signGroups = new Dictionary<long, (float planeY, float floorY, List<Diffuser> fixtures)>();
            for (int i = 0; i < signRecords.Count; i++) {
                var record = signRecords[i];
                var facts = record?.Facts;
                if (facts == null) continue;
                var parsed = ParseSign(record, city);
                if (!parsed.Valid || !parsed.Hung) continue;
                float underside = (float)mounts.Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside;
                float centreY = underside - StationSignMounts.HangDrop;
                float bottomY = centreY - parsed.Height * .5f;
                int signBand = StationFloors.Band(facts.Z, doc.Floors, doc.LevelBase, storeyHeight);
                float floorY = ResolveFloorBelow(index, facts.X, facts.Y, bottomY, signBand, storeyHeight);
                var rotation = ModulePlacement.Rotation(facts);
                var right = rotation * Vector3.right;
                var axis = new Vector2(right.x, right.z);
                if (axis.sqrMagnitude < 1e-4f) axis = Vector2.right;
                else axis.Normalize();
                float rox = facts.HasRailOffset ? (float)facts.RailOffsetX : 0f;
                float roy = facts.HasRailOffset ? (float)facts.RailOffsetY : 0f;
                var centre = new Vector2((float)facts.X + .5f + rox + parsed.CentreOffset.x, (float)facts.Y + .5f + roy + parsed.CentreOffset.y);
                float halfLength = Mathf.Max(.18f, (parsed.Width - .08f) * .5f);
                var radius = new Vector2(halfLength, .07f);
                byte peak = parsed.LightGround ? (byte)148 : (byte)88;
                long key = PackPlaneKey(Mathf.RoundToInt(bottomY * 100f), Mathf.RoundToInt(floorY * 10f));
                if (!signGroups.TryGetValue(key, out var group)) {
                    group = (bottomY, floorY, new List<Diffuser>());
                }
                group.fixtures.Add(new Diffuser(centre, radius, axis, round: false, peak));
                signGroups[key] = group;
            }

            var combined = new Dictionary<long, (float planeY, float floorY, List<Diffuser> fixtures)>(lightGroups.Count + signGroups.Count);
            foreach (var pair in lightGroups) {
                combined[pair.Key] = (pair.Value.planeY, pair.Value.floorY, new List<Diffuser>(pair.Value.fixtures));
            }
            foreach (var pair in signGroups) {
                if (combined.TryGetValue(pair.Key, out var existing)) {
                    existing.fixtures.AddRange(pair.Value.fixtures);
                } else {
                    combined[pair.Key] = (pair.Value.planeY, pair.Value.floorY, new List<Diffuser>(pair.Value.fixtures));
                }
            }

            if (combined.Count == 0) {
                ReleaseAllStoreyAtlas();
                return;
            }

            var keys = new List<long>(combined.Keys);
            keys.Sort((a, b) => {
                int aLight = lightGroups.TryGetValue(a, out var al) ? al.fixtures.Count : 0;
                int bLight = lightGroups.TryGetValue(b, out var bl) ? bl.fixtures.Count : 0;
                if ((aLight > 0) != (bLight > 0)) return bLight.CompareTo(aLight);
                int primary = aLight > 0 ? bLight.CompareTo(aLight) : combined[b].fixtures.Count.CompareTo(combined[a].fixtures.Count);
                return primary != 0 ? primary : combined[b].planeY.CompareTo(combined[a].planeY);
            });

            int count = Mathf.Min(AllPlaneCapacity, keys.Count);
            var min = new Vector2(float.PositiveInfinity, float.PositiveInfinity);
            var max = new Vector2(float.NegativeInfinity, float.NegativeInfinity);
            for (int t = 0; t < 4; t++) {
                allFixturePlanes[t] = new Vector4(-1e5f, -1e5f, -1e5f, -1e5f);
                allFixtureFloors[t] = new Vector4(1e5f, 1e5f, 1e5f, 1e5f);
            }
            for (int p = 0; p < count; p++) {
                var group = combined[keys[p]];
                var pVec = allFixturePlanes[p >> 2];
                var fVec = allFixtureFloors[p >> 2];
                pVec[p & 3] = group.planeY;
                fVec[p & 3] = group.floorY;
                allFixturePlanes[p >> 2] = pVec;
                allFixtureFloors[p >> 2] = fVec;
                foreach (var fixture in group.fixtures) {
                    var br = fixture.BoundingRadius;
                    min = Vector2.Min(min, fixture.Centre - br);
                    max = Vector2.Max(max, fixture.Centre + br);
                }
            }
            min -= Vector2.one * 2f;
            max += Vector2.one * 2f;
            var span = max - min;
            if (span.x <= 0.01f || span.y <= 0.01f) {
                ReleaseAllStoreyAtlas();
                return;
            }

            int maxEdge = Mathf.Max(1, Mathf.Min(MaxTileEdge, SystemInfo.maxTextureSize / 2));
            float density = Mathf.Min(SamplesPerMetre, maxEdge / Mathf.Max(span.x, span.y));
            int tileW = Mathf.Clamp(Mathf.CeilToInt(span.x * density), 1, maxEdge);
            int tileH = Mathf.Clamp(Mathf.CeilToInt(span.y * density), 1, maxEdge);
            int texW = tileW * 2;
            int texH = tileH * 2;
            int pixelCount = texW * texH;
            if (allAtlasScratch == null || allAtlasScratch.Length != pixelCount) allAtlasScratch = new Color32[pixelCount];
            else Array.Clear(allAtlasScratch, 0, pixelCount);
            var texel = new Vector2(span.x / tileW, span.y / tileH);

            for (int p = 0; p < count; p++) {
                int tile = p >> 2;
                int channel = p & 3;
                int start = (tile & 1) * tileW + (tile >> 1) * tileH * texW;
                foreach (var fixture in combined[keys[p]].fixtures) {
                    StampChannel(fixture, min, texel, tileW, tileH, allAtlasScratch, start, texW, channel);
                }
            }

            if (allAtlas == null || allAtlas.width != texW || allAtlas.height != texH) {
                OpeningModuleViews.SafeDestroy(allAtlas);
                allAtlas = new Texture2D(texW, texH, TextureFormat.RGBA32, true, true) {
                    name = "Station all-storey ceiling diffuser atlas",
                    filterMode = FilterMode.Trilinear,
                    wrapMode = TextureWrapMode.Clamp,
                    hideFlags = HideFlags.HideAndDontSave,
                };
            }
            allAtlas.SetPixelData(allAtlasScratch, 0);
            allAtlas.Apply(true, false);
            allFixtureArea = new Vector4(min.x, min.y, 1f / span.x, 1f / span.y);
            allFixtureParams = new Vector4(count, 0f, 0f, 1f);
        }

        static void StampChannel(Diffuser fixture, Vector2 origin, Vector2 texel, int width, int height,
            Color32[] pixels, int start, int stride, int channel) {
            var centre = fixture.Centre - origin;
            float filter = Mathf.Max(texel.x, texel.y);
            var radius = fixture.BoundingRadius + Vector2.one * filter;
            int x0 = Mathf.Max(0, Mathf.FloorToInt((centre.x - radius.x) / texel.x));
            int y0 = Mathf.Max(0, Mathf.FloorToInt((centre.y - radius.y) / texel.y));
            int x1 = Mathf.Min(width - 1, Mathf.CeilToInt((centre.x + radius.x) / texel.x));
            int y1 = Mathf.Min(height - 1, Mathf.CeilToInt((centre.y + radius.y) / texel.y));
            float peak = fixture.Peak;
            float rx = fixture.Right.x, ry = fixture.Right.y;
            for (int y = y0; y <= y1; y++) {
                float py = (y + .5f) * texel.y - centre.y;
                for (int x = x0; x <= x1; x++) {
                    float px = (x + .5f) * texel.x - centre.x;
                    float distance;
                    if (fixture.Round) {
                        distance = Mathf.Sqrt(px * px + py * py) - fixture.Radius.x;
                    } else {
                        float dx = Mathf.Abs(px * rx + py * ry);
                        float dy = Mathf.Abs(-px * ry + py * rx);
                        distance = Mathf.Max(dx - fixture.Radius.x, dy - fixture.Radius.y);
                    }
                    byte coverage = (byte)Mathf.RoundToInt(peak * Mathf.Clamp01(.5f - distance / filter));
                    if (coverage == 0) continue;
                    int at = start + y * stride + x;
                    var pixel = pixels[at];
                    switch (channel) {
                        case 0: if (coverage > pixel.r) pixel.r = coverage; break;
                        case 1: if (coverage > pixel.g) pixel.g = coverage; break;
                        case 2: if (coverage > pixel.b) pixel.b = coverage; break;
                        default: if (coverage > pixel.a) pixel.a = coverage; break;
                    }
                    pixels[at] = pixel;
                }
            }
        }

        void PublishAllStoreyGlobals() {
            if (publishedAllStoreys && allAtlas != null && allFixtureParams.w > 0.5f) {
                Shader.SetGlobalTexture(AllAtlasId, allAtlas);
                Shader.SetGlobalVector(AllAreaId, allFixtureArea);
                Shader.SetGlobalVectorArray(AllPlanesId, allFixturePlanes);
                Shader.SetGlobalVectorArray(AllFloorsId, allFixtureFloors);
                Shader.SetGlobalVector(AllParamsId, allFixtureParams);
            } else if (publishedAllStoreys) {
                Shader.SetGlobalVector(AllParamsId, new Vector4(0f, 0f, 0f, 1f));
            } else {
                Shader.SetGlobalVector(AllParamsId, Vector4.zero);
            }
        }

        void ReleaseAllStoreyAtlas() {
            Shader.SetGlobalTexture(AllAtlasId, null);
            Shader.SetGlobalVector(AllParamsId, Vector4.zero);
            OpeningModuleViews.SafeDestroy(allAtlas);
            allAtlas = null;
            allFixtureParams = Vector4.zero;
        }

        void PublishIndoorNightGlobals() {
            if (indoorNightField != null && indoorNightParams.w > 0.5f) {
                Shader.SetGlobalTexture(IndoorNightFieldId, indoorNightField);
                Shader.SetGlobalVector(IndoorNightAreaId, indoorNightArea);
                Shader.SetGlobalVectorArray(IndoorNightCeilingsId, indoorNightCeilings);
                Shader.SetGlobalVectorArray(IndoorNightFloorsId, indoorNightFloors);
                Shader.SetGlobalVector(IndoorNightParamsId, indoorNightParams);
            } else {
                Shader.SetGlobalVector(IndoorNightParamsId, Vector4.zero);
            }
        }

        void ReleaseIndoorNightField() {
            Shader.SetGlobalTexture(IndoorNightFieldId, null);
            Shader.SetGlobalVector(IndoorNightParamsId, Vector4.zero);
            OpeningModuleViews.SafeDestroy(indoorNightField);
            indoorNightField = null;
            indoorNightParams = Vector4.zero;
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
            bulbLights.Dispose();
            surfaceLights.Dispose();
            ReleaseTextures();
            ReleaseIndoorNightField();
            ReleaseAllStoreyAtlas();
            parsedSigns.Clear();
            parsedSignCity = "";
            cachedMounts = null;
            source = null;
            indoorNightCells = null;
            indoorNightLights = null;
            allAtlasCells = null;
            allAtlasCity = null;
            allAtlasLights = null;
            allAtlasSigns = null;
            publishedGroups = null;
            publishedSigns = null;
            publishedTracks = null;
            trenchCells = null;
        }
    }
}
