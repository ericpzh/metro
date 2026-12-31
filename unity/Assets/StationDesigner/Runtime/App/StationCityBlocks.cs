using System;
using System.Collections.Generic;
using System.Text;
using Metro.Build;
using Metro.View;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App {
    // Mirrors CityBlocks.ts. Geometry is presentation-only and shared by all
    // instances of a design. No colliders, simulation objects or shadow passes.
    internal sealed class StationCityBlocks : IDisposable {
        [Serializable] sealed class Kit { public int size = 0, variants = 0; public Block edge = null; public Block[] blocks = null, districts = null; }
        [Serializable] sealed class Plant {
            public string kind = null;
            public float x=0, y=0, z=0, angle=0, scale=0, depth=0;
            public int start=0, end=0;
            public StationFrontage.Prop ToProp(List<int> offsets, int[] partMap = null) {
                string name = kind switch {
                    "ash" => "Tree", "oak" => "TreeOak", "camphor" => "TreeCamphor",
                    "grass" => "Grass", "bush" => "TreeBush",
                    _ => throw new ArgumentException("Unknown street plant "+kind)
                };
                int s = partMap != null ? partMap[start] : start;
                int e = partMap != null ? partMap[end] : end;
                return new StationFrontage.Prop(name,new Vector3(x,z,y),angle,scale,
                    offsets?[s] ?? 0,offsets?[e] ?? 0,depth);
            }
        }
        [Serializable] sealed class Block {
            public float width = 0;
            public string variant = null;
            public Plant[] plants = null, balancedPlants = null, lowPlants = null;
            public Plant[] Plants(ModelDetailTier tier) => ModelDetailTiers.Select(plants,balancedPlants,lowPlants,tier);
            public float[] lots = null;
            public int[] parts = null, balanced = null, low = null;
            public int[] Parts(ModelDetailTier tier) => tier switch {
                ModelDetailTier.Balanced => balanced ?? parts,
                ModelDetailTier.Low => low ?? parts,
                _ => parts
            };
        }
        readonly struct SideTrack {
            public readonly StationFrontage.TrackExtension Source;
            public readonly int MastSign;
            public readonly double LocalLo, LocalHi, CLo, CHi;
            public SideTrack(StationFrontage.TrackExtension source, int mastSign, double localLo, double localHi, double cLo, double cHi) {
                Source=source; MastSign=mastSign; LocalLo=localLo; LocalHi=localHi; CLo=cLo; CHi=cHi;
            }
        }
        readonly Dictionary<int, Mesh> models = new Dictionary<int, Mesh>();
        readonly GameObject[] rows = new GameObject[4];
        readonly GameObject[] streets = new GameObject[4];
        readonly GameObject[] shops = new GameObject[4];
        Material facade;
        Kit kit;
        Vector4 window;
        string style;
        string tracksSignature = "";
        ModelDetailTier tier;
        public StationDocument Document { get; set; }
        StationDocument source;
        object sourceCellPages;
        object sourceModulePages;
        Vector4 frontageWindow;
        List<StationFrontage.TrackExtension> frontageTracks = new();
        GameObject apron;
        Mesh apronMesh;
        StationFrontageProps props;
        readonly List<StationFrontageProps> verges = new();
        readonly StationVisibilityPalette backdropPalette = new();

        static bool OverlapsSpans(double a, double b, List<(double lo, double hi)> spans, double pad = 0) {
            for (int i = 0; i < spans.Count; i++) {
                if (b > spans[i].lo - pad && a < spans[i].hi + pad) return true;
            }
            return false;
        }

        static (int[] parts, int[] partMap) FilterDistrictParts(
            int[] parts,
            double cx,
            double scale,
            List<(double lo, double hi)> allCorridors,
            List<(double lo, double hi)> groundCorridors) {
            int partCount = parts.Length / 8;
            var outList = new List<int>(parts.Length);
            var partMap = new int[partCount + 1];
            List<(double c0, double c1)> LocalCutouts(List<(double lo, double hi)> spans, double pad) {
                var list = new List<(double c0, double c1)>(spans.Count);
                for (int i = 0; i < spans.Count; i++) {
                    list.Add(((spans[i].lo - pad - cx) / scale, (spans[i].hi + pad - cx) / scale));
                }
                return list;
            }
            var groundCut = LocalCutouts(groundCorridors, 0.2);
            var planterCut = LocalCutouts(allCorridors, 1.0);
            bool inBuildings = false, dropBuilding = false, dropTree = false, dropLamp = false;

            void EmitRaw(int px, int py, int pz, int pw, int pd, int ph, int rgb, int paint) {
                outList.Add(px); outList.Add(py); outList.Add(pz); outList.Add(pw);
                outList.Add(pd); outList.Add(ph); outList.Add(rgb); outList.Add(paint);
            }

            for (int p = 0; p < partCount; p++) {
                partMap[p] = outList.Count / 8;
                int idx = p * 8;
                int px = parts[idx], py = parts[idx + 1], pz = parts[idx + 2];
                int pw = parts[idx + 3], pd = parts[idx + 4], ph = parts[idx + 5];
                int rgb = parts[idx + 6], paint = parts[idx + 7];

                if (paint == 5) {
                    inBuildings = true;
                    double bx0 = cx + ((px - Math.Abs(pw) * 0.5) / 100.0) * scale;
                    double bx1 = cx + ((px + Math.Abs(pw) * 0.5) / 100.0) * scale;
                    dropBuilding = OverlapsSpans(bx0, bx1, allCorridors, 1.5);
                    if (!dropBuilding) EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }
                if (inBuildings) {
                    if (!dropBuilding) EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }

                if (rgb == 0x554737) {
                    double tx = cx + (px / 100.0) * scale;
                    dropTree = OverlapsSpans(tx, tx, allCorridors, 2.2);
                    if (!dropTree) EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }
                if (ph < 0) {
                    if (!dropTree) EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }
                dropTree = false;

                if (rgb == 0x596168) {
                    double lx = cx + (px / 100.0) * scale;
                    dropLamp = OverlapsSpans(lx, lx, allCorridors, 1.5);
                    if (!dropLamp) EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }
                if (dropLamp && (rgb == 0x677079 || rgb == 0xdedcd2)) continue;
                dropLamp = false;

                if (px == 0 && py == 0 && pw == 7200 && pd == 7200 && ph == 0) {
                    EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }

                bool isHorizontalSidewalk = px == 0 && pw >= 6000 && pd >= 6000;
                bool isHorizontalEdgeLine = px == 0 && pw >= 6000 && pd <= 20 && ph == 0;
                bool isHorizontalPlanter = px == 0 && pw >= 4500 && rgb == 0x516740;
                if (isHorizontalSidewalk || isHorizontalEdgeLine || isHorizontalPlanter) {
                    var cuts = isHorizontalPlanter ? planterCut : groundCut;
                    if (cuts.Count == 0) {
                        EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    } else {
                        double half = Math.Abs(pw) / 200.0;
                        foreach (var (s0, s1) in StationFrontage.SplitInterval(-half, half, cuts, 0.1)) {
                            EmitRaw((int)Math.Floor(((s0 + s1) * 0.5) * 100 + 0.5), py, pz,
                                (int)Math.Floor((s1 - s0) * 100 + 0.5), pd, ph, rgb, paint);
                        }
                    }
                    continue;
                }

                double wx0 = cx + ((px - Math.Abs(pw) * 0.5) / 100.0) * scale;
                double wx1 = cx + ((px + Math.Abs(pw) * 0.5) / 100.0) * scale;

                if (rgb == 0x506239 || rgb == 0x475c35) {
                    if (OverlapsSpans(wx0, wx1, allCorridors, 1.0)) continue;
                    EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }

                if (ph == 0 && (rgb == 0xe3d5ab || rgb == 0xd7d4bb)) {
                    if (groundCorridors.Count > 0 && OverlapsSpans(wx0, wx1, groundCorridors, 0.4)) continue;
                    EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
                    continue;
                }

                EmitRaw(px, py, pz, pw, pd, ph, rgb, paint);
            }
            partMap[partCount] = outList.Count / 8;
            return (outList.ToArray(), partMap);
        }

        int[] BuildSideTrackParts(List<SideTrack> sideTracks, double reach) {
            var parts = new List<int>();
            int size = kit.size;
            var localRoads = new List<(double r0, double r1)> { (-5, 5) };
            if (style != StationSkyStyles.Trees) {
                for (double y = size; y - 5 < reach; y += size) localRoads.Add((y - 5, Math.Min(reach, y + 5)));
            }
            static int Cm(double v) => (int)Math.Floor(v * 100 + 0.5);
            void EmitLocal(double uCenter, double localYStart, double localYLen, double widthU,
                double zBottom, double heightZ, int rgb, int paint = 0) {
                parts.Add(Cm(uCenter)); parts.Add(Cm(localYStart)); parts.Add(Cm(zBottom));
                parts.Add(Cm(widthU)); parts.Add(Cm(localYLen)); parts.Add(Cm(heightZ));
                parts.Add(rgb); parts.Add(paint);
            }

            var groundTracks = new List<SideTrack>();
            foreach (var t in sideTracks) if (t.Source.Z <= StationBridgePillars.GroundTrackMaxZ) groundTracks.Add(t);
            groundTracks.Sort((a, b) => a.CLo.CompareTo(b.CLo));
            var groundGroups = new List<(double lo, double hi, bool ballast)>();
            foreach (var gt in groundTracks) {
                if (groundGroups.Count > 0 && gt.CLo <= groundGroups[groundGroups.Count - 1].hi + 4.0) {
                    var prev = groundGroups[groundGroups.Count - 1];
                    groundGroups[groundGroups.Count - 1] = (prev.lo, Math.Max(prev.hi, gt.CHi), prev.ballast || gt.Source.Ballast);
                } else {
                    groundGroups.Add((gt.CLo, gt.CHi, gt.Source.Ballast));
                }
            }
            var nonRoadSegs = StationFrontage.SplitInterval(-5, reach, localRoads, 0.1);
            foreach (var g in groundGroups) {
                double gc = (g.lo + g.hi) * 0.5;
                double gw = g.hi - g.lo;
                foreach (var (y0, y1) in nonRoadSegs) {
                    if (y1 <= 5) continue;
                    EmitLocal(gc, y0, y1 - y0, gw, 0.02, 0.02, g.ballast ? 0x6b6d6a : 0x8e908b, g.ballast ? 8 : 6);
                    for (int ei = 0; ei < 2; ei++) {
                        double edgeX = ei == 0 ? g.lo - 0.10 : g.hi + 0.10;
                        EmitLocal(edgeX, y0, y1 - y0, 0.16, 0.03, 0.18, 0x9ea09a, 6);
                        if (tier != ModelDetailTier.Low) {
                            EmitLocal(edgeX, y0, y1 - y0, 0.06, 1.05, 0.06, 0x4c535a, 0);
                            EmitLocal(edgeX, y0, y1 - y0, 0.05, 0.62, 0.05, 0x4c535a, 0);
                            double postPitch = tier == ModelDetailTier.Balanced ? 8 : 4;
                            double postMax = Math.Min(y1 - 0.5, 140);
                            for (double py = Math.Ceiling((y0 + 0.5) / postPitch) * postPitch; py <= postMax; py += postPitch) {
                                EmitLocal(edgeX, py - 0.04, 0.08, 0.08, 0.21, 0.92, 0x464d54, 0);
                            }
                        }
                    }
                }
            }

            foreach (var st in sideTracks) {
                var t = st.Source;
                double uc = (st.LocalLo + st.LocalHi) * 0.5;
                double distBase = t.Length;
                double distEnd = distBase + reach + 5;
                var crossings = new List<(double r0, double r1)>(localRoads.Count);
                foreach (var (r0, r1) in localRoads) crossings.Add((distBase + r0 + 5, distBase + r1 + 5));
                bool IsRoad(double dist) {
                    double ly = dist - distBase - 5;
                    for (int i = 0; i < localRoads.Count; i++) {
                        if (ly >= localRoads[i].r0 - 0.5 && ly <= localRoads[i].r1 + 0.5) return true;
                    }
                    return false;
                }
                StationFrontage.EmitTrackExtensionParts(
                    (uCenter, distStart, distLen, widthU, zBottom, heightZ, rgb, paint) =>
                        EmitLocal(uCenter, -5 + (distStart - distBase), distLen, widthU, zBottom, heightZ, rgb, paint),
                    uc, t, st.MastSign, distBase, distEnd, tier, crossings, IsRoad);
            }
            return parts.ToArray();
        }

        static string BuildTracksSignature(List<StationFrontage.TrackExtension> list) {
            if (list == null || list.Count == 0) return "";
            var sb = new StringBuilder(list.Count * 48);
            for (int i = 0; i < list.Count; i++) {
                var t = list[i];
                if (i > 0) sb.Append(';');
                sb.Append(t.Vertical ? '1' : '0').Append(',').Append(t.High ? '1' : '0').Append(',')
                  .Append(t.Lo).Append(',').Append(t.Hi).Append(',').Append(t.Cap).Append(',')
                  .Append(t.Z).Append(',').Append(t.D).Append(',').Append((int)Math.Round(t.Span * 100)).Append(',')
                  .Append(t.Ballast ? '1' : '0').Append(',').Append(t.Power).Append(',')
                  .Append(t.CatenaryStyle).Append(',').Append(t.Railing).Append(',').Append(t.MastSign);
            }
            return sb.ToString();
        }

        void SyncTier() {
            if (tier == ModelDetailTiers.Active) return;
            tier = ModelDetailTiers.Active;
            ClearApron();
            ClearRows();
            ClearModels();
            style = null;
            tracksSignature = "";
            frontageTracks = new List<StationFrontage.TrackExtension>();
            source = null;
            sourceCellPages = null;
            sourceModulePages = null;
        }

        public void Hide() {
            SyncTier();
            HideObjects();
        }

        void HideObjects() {
            if (apron && apron.activeSelf) apron.SetActive(false);
            foreach (var row in rows) if (row && row.activeSelf) row.SetActive(false);
            foreach (var street in streets) if (street && street.activeSelf) street.SetActive(false);
            foreach (var shop in shops) if (shop && shop.activeSelf) shop.SetActive(false);
        }

        public void Update(string next, Vector4 bounds, Camera camera, Material sky, float depth) {
            if (next != StationSkyStyles.Cbd && next != StationSkyStyles.Apartments && next != StationSkyStyles.Trees) { Hide(); return; }
            if (!facade) {
                facade = new Material(Resources.Load<Shader>("StationCityBlocks")) { hideFlags = HideFlags.HideAndDontSave };
                kit = JsonUtility.FromJson<Kit>(Resources.Load<TextAsset>("SkyPanoramas/CityBlocks").text);
                facade.SetFloat("_DepthLimit", depth);
            }
            var fog = sky.GetVector("_PanoramaFog");
            facade.SetFloat("_DepthLimit", depth);
            facade.SetVector("_PanoramaLighting", sky.GetVector("_PanoramaLighting"));
            facade.SetVector("_PanoramaFog", fog);
            Shader.SetGlobalVector("_StationBackdropFog", fog);
            Shader.SetGlobalFloat("_StationBackdropDepthLimit", depth);
            SyncTier();
            var doc = Document;
            var cellPages = doc?.CellPages;
            var modulePages = doc?.ModulePages;
            if (!ReferenceEquals(source, doc) &&
                (!ReferenceEquals(sourceCellPages, cellPages) || !ReferenceEquals(sourceModulePages, modulePages))) {
                source = doc;
                sourceCellPages = cellPages;
                sourceModulePages = modulePages;
                ClearApron();
                frontageWindow = bounds;
                frontageTracks = new List<StationFrontage.TrackExtension>();
                var plan = new StationFrontage();
                var parts = source == null ? null : plan.Build(source,ref frontageWindow);
                if (parts != null) {
                    frontageTracks = plan.Tracks;
                    apron = new GameObject("Station frontage") { hideFlags = HideFlags.HideAndDontSave };
                    apron.transform.position = Vector3.up;
                    var offsets = new List<int>();
                    apronMesh = Model(parts, offsets, true);
                    props = new StationFrontageProps(apron.transform,apronMesh,plan.Props,offsets,tier,backdropPalette);
                    apron.AddComponent<MeshFilter>().sharedMesh = apronMesh;
                    var renderer = apron.AddComponent<MeshRenderer>();
                    renderer.sharedMaterial = facade;
                    renderer.shadowCastingMode = ShadowCastingMode.Off;
                    renderer.receiveShadows = false;
                }
            } else {
                source = doc;
            }
            if (apron) bounds = frontageWindow;
            var inner = apron
                ? new Vector4(frontageWindow.x + 14f, frontageWindow.y + 14f, frontageWindow.z - 14f, frontageWindow.w - 14f)
                : bounds;
            facade.SetVector("_StationBackdropInner", inner);
            Shader.SetGlobalVector("_StationBackdropInner", inner);
            string nextSig = BuildTracksSignature(frontageTracks);
            if (style != next || window != bounds || tracksSignature != nextSig) {
                ClearRows();
                ClearPerTileModels();
                style = next;
                window = bounds;
                tracksSignature = nextSig;
                var bySide = new List<SideTrack>[4] { new(), new(), new(), new() };
                for (int i = 0; i < frontageTracks.Count; i++) {
                    var t = frontageTracks[i];
                    int sideIdx, mastSign;
                    double localLo, localHi;
                    if (t.Vertical && t.High) {
                        sideIdx = 0; localLo = t.Lo - (bounds.x - 5); localHi = t.Hi - (bounds.x - 5); mastSign = t.MastSign;
                    } else if (!t.Vertical && !t.High) {
                        sideIdx = 1; localLo = t.Lo - (bounds.y - 5); localHi = t.Hi - (bounds.y - 5); mastSign = t.MastSign;
                    } else if (t.Vertical && !t.High) {
                        sideIdx = 2; localLo = (bounds.z + 5) - t.Hi; localHi = (bounds.z + 5) - t.Lo; mastSign = -t.MastSign;
                    } else {
                        sideIdx = 3; localLo = (bounds.w + 5) - t.Hi; localHi = (bounds.w + 5) - t.Lo; mastSign = -t.MastSign;
                    }
                    var (cLo, cHi) = StationFrontage.TrackCorridorBounds(localLo, localHi, t.Span);
                    bySide[sideIdx].Add(new SideTrack(t, mastSign, localLo, localHi, cLo, cHi));
                }
                Row(bounds.x-5,bounds.w+5,bounds.z-bounds.x+10,0,depth,bySide[0]);
                Row(bounds.x-5,bounds.y-5,bounds.w-bounds.y+10,1,depth,bySide[1]);
                Row(bounds.z+5,bounds.y-5,bounds.z-bounds.x+10,2,depth,bySide[2]);
                Row(bounds.z+5,bounds.w+5,bounds.w-bounds.y+10,3,depth,bySide[3]);
            }
            var forward = camera.transform.forward;
            if (apron && !apron.activeSelf) apron.SetActive(true);
            var eye = camera.transform.position;
            bool perspective = !camera.orthographic;
            bool overhead = forward.y < -.86f;
            rows[0].SetActive(overhead || forward.z > .001f || (perspective && eye.z <= bounds.w));
            rows[1].SetActive(overhead || forward.x < -.001f || (perspective && eye.x >= bounds.x));
            rows[2].SetActive(overhead || forward.z < -.001f || (perspective && eye.z >= bounds.y));
            rows[3].SetActive(overhead || forward.x > .001f || (perspective && eye.x <= bounds.z));
            for (int i=0; i<4; i++) {
                streets[i].SetActive(true);
                shops[i].SetActive(rows[i].activeSelf || forward.y < -.53f);
            }
        }

        void Row(float x, float y, float length, int side, float depth, List<SideTrack> sideTracks) {
            GameObject Group(string name) {
                var group = new GameObject(name) { hideFlags = HideFlags.HideAndDontSave };
                group.transform.SetPositionAndRotation(new Vector3(x,1,y), Quaternion.Euler(0,-90*side,0));
                return group;
            }
            var row = rows[side] = Group("Panorama buildings");
            var street = streets[side] = Group("Panorama street");
            var shop = shops[side] = Group("Panorama shops");
            int size = kit.size;
            int columns = Mathf.Max(1, Mathf.FloorToInt(length/size+.5f));
            var allInput = new List<(double lo, double hi)>(sideTracks.Count);
            var groundInput = new List<(double lo, double hi)>();
            for (int i = 0; i < sideTracks.Count; i++) {
                allInput.Add((sideTracks[i].CLo, sideTracks[i].CHi));
                if (sideTracks[i].Source.Z <= StationBridgePillars.GroundTrackMaxZ)
                    groundInput.Add((sideTracks[i].CLo, sideTracks[i].CHi));
            }
            var allCorridors = StationFrontage.MergeSpans(allInput);
            var groundCorridors = StationFrontage.MergeSpans(groundInput, 4.0);
            void Place(int id, Block block, float cx, float cy, float scale, GameObject parent) {
                if (!models.TryGetValue(id, out var mesh)) models[id] = mesh = Model(block.Parts(tier),variant:block.variant);
                var root = Attach(mesh,cx,cy,scale,parent);
                if (parent==shop) AddPlants(block,root,mesh,null);
            }
            void AddPlants(Block block, Transform root, Mesh mesh, List<int> offsets) {
                var plants = block.Plants(tier);
                if (plants==null || plants.Length==0) return;
                var verge = new List<StationFrontage.Prop>(plants.Length);
                foreach (var plant in plants) verge.Add(plant.ToProp(offsets));
                verges.Add(new StationFrontageProps(root,mesh,verge,null,tier,backdropPalette));
            }
            Transform Attach(Mesh mesh, float cx, float cy, float scale, GameObject parent, string goName = "Backdrop block") {
                var go = new GameObject(goName) { hideFlags = HideFlags.HideAndDontSave };
                go.transform.SetParent(parent.transform,false);
                go.transform.localPosition = new Vector3(cx,0,cy);
                go.transform.localScale = new Vector3(scale,1,1);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var renderer = go.AddComponent<MeshRenderer>();
                renderer.sharedMaterial = facade;
                renderer.shadowCastingMode = ShadowCastingMode.Off;
                renderer.receiveShadows = false;
                return go.transform;
            }
            Place(-1,kit.edge,(length-5)/2,-5,(length-5)/size,street);
            for (int layer=0; layer*size<depth; layer++) {
                int tier = Math.Min(2,layer) + (style == StationSkyStyles.Cbd ? 3 : 0);
                for (int col=-layer; col<=columns+layer; col++) {
                    float scale = col<0 || col>=columns ? 1 : length/(columns*size);
                    float cx = col>=columns ? length+(col-columns+.5f)*size : (col+.5f)*size*scale;
                    float cy = layer*size;
                    if (style == StationSkyStyles.Trees) {
                        var verge = new List<StationFrontage.Prop>();
                        var tile = StationForest.Tile(cx,cy,scale,side,layer,col,columns,x,y,window,this.tier,verge,allCorridors);
                        models.Add(-2-models.Count,tile);
                        var parent = Attach(tile,cx,cy,scale,street);
                        if (verge.Count>0) verges.Add(new StationFrontageProps(parent,tile,verge,null,this.tier,backdropPalette));
                        continue;
                    }
                    int variant = (side*7+layer*11+(col+layer)*5+(col+layer)/4)%kit.variants;
                    int index = tier*kit.variants+variant;
                    var district = kit.districts[index];
                    bool tileHitsCorridor = allCorridors.Count > 0 && OverlapsSpans(cx - 36.0 * scale, cx + 36.0 * scale, allCorridors, 3.0);
                    if (tileHitsCorridor) {
                        var (filteredParts, partMap) = FilterDistrictParts(district.Parts(this.tier), cx, scale, allCorridors, groundCorridors);
                        if (layer == 0) {
                            var offsets = new List<int>();
                            var tile = Model(filteredParts, offsets);
                            tile.name = "City verge";
                            models.Add(-2 - models.Count, tile);
                            var parent = Attach(tile, cx, cy, scale, street);
                            var plants = district.Plants(this.tier);
                            if (plants != null && plants.Length > 0) {
                                var verge = new List<StationFrontage.Prop>(plants.Length);
                                foreach (var plant in plants) {
                                    double wx = cx + plant.x * scale;
                                    double halfW = plant.kind == "grass"
                                        ? (Math.Abs(plant.angle) < 0.5 ? plant.scale * 0.5 * scale : (plant.depth > 0 ? plant.depth : 1.9) * 0.5 * scale) + 0.8
                                        : 2.2;
                                    if (OverlapsSpans(wx - halfW, wx + halfW, allCorridors)) continue;
                                    verge.Add(plant.ToProp(offsets, partMap));
                                }
                                if (verge.Count > 0) verges.Add(new StationFrontageProps(parent, tile, verge, null, this.tier, backdropPalette));
                            }
                        } else {
                            var tile = Model(filteredParts);
                            models.Add(-2 - models.Count, tile);
                            Attach(tile, cx, cy, scale, row);
                        }
                    } else if (layer==0) {
                        var offsets = new List<int>();
                        var tile = Model(district.Parts(this.tier),offsets);
                        tile.name = "City verge";
                        models.Add(-2-models.Count,tile);
                        AddPlants(district,Attach(tile,cx,cy,scale,street),tile,offsets);
                    } else Place(kit.blocks.Length+index,district,cx,cy,scale,row);
                    var lots = district.lots;
                    for (int i=0; i<lots.Length; i+=4) {
                        int id = (int)lots[i];
                        float lotCx = cx + lots[i+1]*scale;
                        float lotScale = scale * lots[i+3];
                        if (allCorridors.Count > 0) {
                            double rawW = kit.blocks[id].width;
                            double halfW = (rawW + 1.4) * 0.5 * lotScale;
                            if (OverlapsSpans(lotCx - halfW, lotCx + halfW, allCorridors, 1.5)) continue;
                        }
                        Place(id,kit.blocks[id],lotCx,cy+lots[i+2],lotScale,i<8 ? shop : row);
                    }
                }
            }
            if (sideTracks.Count > 0) {
                double reach = Math.Ceiling(depth / size) * size;
                var trackParts = BuildSideTrackParts(sideTracks, reach);
                if (trackParts.Length > 0) {
                    var mesh = Model(trackParts);
                    mesh.name = "Backdrop tracks";
                    models.Add(-2 - models.Count, mesh);
                    Attach(mesh, 0, 0, 1, street, "Backdrop tracks");
                }
            }
        }

        Mesh Model(int[] parts, List<int> offsets = null, bool frontage = false, string variant = null) {
            int sides = tier == ModelDetailTier.Low ? (frontage ? 5 : 4) : tier == ModelDetailTier.Balanced ? 5 : 6;
            var positions = new List<Vector3>();
            var colors = new List<Color>();
            var triangles = new List<int>();
            Color paint = default;
            void Face(Vector3 a, Vector3 b, Vector3 c, Vector3? d = null) {
                int start = positions.Count;
                positions.Add(a); positions.Add(b); positions.Add(c);
                for (int j=0; j<3; j++) colors.Add(paint);
                // Document Z-up to Unity Y-up reverses triangle winding.
                triangles.Add(start); triangles.Add(start+2); triangles.Add(start+1);
                if (!d.HasValue) return;
                positions.Add(d.Value);
                colors.Add(paint);
                triangles.Add(start); triangles.Add(start+3); triangles.Add(start+2);
            }
            // Named lots store millimetre quads. Legacy lots and street props use centimetre boxes.
            bool quads = !string.IsNullOrEmpty(variant);
            int stride = quads ? 14 : 8;
            Vector3 Corner(int j) => new(parts[j]/1000f,parts[j+2]/1000f,parts[j+1]/1000f);
            for (int i=0; i<parts.Length; i+=stride) {
                offsets?.Add(triangles.Count);
                int rgb = parts[i+stride-2];
                paint = new Color((rgb>>16)/255f, ((rgb>>8)&255)/255f, (rgb&255)/255f, parts[i+stride-1]).linear;
                if (quads) {
                    Face(Corner(i),Corner(i+3),Corner(i+6),Corner(i+9));
                    continue;
                }
                float x=parts[i]/100f, y=parts[i+1]/100f, z=parts[i+2]/100f;
                float w=parts[i+3]/100f, d=parts[i+4]/100f, h=parts[i+5]/100f;
                float a=x-w/2, b=x+w/2;
                if (h<0) {
                    Vector3 Point(int j, int level) {
                        float angle = j*2*Mathf.PI/sides+x;
                        float radius = level==1 ? 1 : .38f;
                        return new Vector3(x+w*radius*Mathf.Cos(angle),z-h*(level-1),y+d*radius*Mathf.Sin(angle));
                    }
                    for (int j=0; j<sides; j++) {
                        if (tier==ModelDetailTier.Low) {
                            Vector3 Ring(int index, int sign) {
                                if (!frontage) return Point(index,1);
                                float angle = index*2*Mathf.PI/sides+x+sign*.18f;
                                return new(x+w*Mathf.Cos(angle)*.88f,z-sign*h*.46f,y+d*Mathf.Sin(angle)*.88f);
                            }
                            if (frontage) Face(Ring(j,-1),Ring(j+1,-1),Ring(j+1,1),Ring(j,1));
                            Face(Ring(j,1),Ring(j+1,1),new(x,z-h,y));
                            Face(Ring(j+1,-1),Ring(j,-1),new(x,z+h,y));
                            continue;
                        }
                        for (int k=0; k<2; k++) Face(Point(j,k),Point(j+1,k),Point(j+1,k+1),Point(j,k+1));
                        Face(new(x,z-h,y),Point(j,2),Point(j+1,2),new(x,z-h,y));
                        Face(new(x,z+h,y),Point(j+1,0),Point(j,0),new(x,z+h,y));
                    }
                    continue;
                }
                if (h==0) {
                    Face(new(a,z,y),new(b,z,y),new(b,z,y+d),new(a,z,y+d));
                    continue;
                }
                if (w!=0) Face(new(a,z,y),new(b,z,y),new(b,z+h,y),new(a,z+h,y));
                if (d!=0) {
                    float start=d<0 ? y-d : y, end=d<0 ? y : y+d;
                    Face(new(b,z,start),new(b,z,end),new(b,z+h,end),new(b,z+h,start));
                }
                if (d==0 || w==0) continue;
                Face(new(b,z,y+d),new(a,z,y+d),new(a,z+h,y+d),new(b,z+h,y+d));
                Face(new(a,z,y+d),new(a,z,y),new(a,z+h,y),new(a,z+h,y+d));
                Face(new(a,z+h,y),new(b,z+h,y),new(b,z+h,y+d),new(a,z+h,y+d));
                if (ModelDetailTiers.IsHigh(tier) || parts[i+7]!=5) Face(new(a,z,y+d),new(b,z,y+d),new(b,z,y),new(a,z,y));
            }
            offsets?.Add(triangles.Count);
            var mesh = new Mesh { name=quads ? "building-"+variant : "Panorama building", hideFlags=HideFlags.HideAndDontSave };
            if (positions.Count > 65535) mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(positions);
            mesh.SetColors(colors);
            mesh.SetTriangles(triangles,0);
            mesh.RecalculateNormals();
            if (offsets==null) mesh.UploadMeshData(true);
            return mesh;
        }

        void ClearApron() {
            props?.Dispose();
            props = null;
            if (apron) { apron.SetActive(false); Release(apron); }
            if (apronMesh) Release(apronMesh);
            apron = null;
            apronMesh = null;
        }
        void ClearRows() {
            foreach (var verge in verges) verge.Dispose();
            verges.Clear();
            HideObjects();
            foreach (var row in rows) if (row) Release(row);
            foreach (var street in streets) if (street) Release(street);
            foreach (var shop in shops) if (shop) Release(shop);
            Array.Clear(rows,0,rows.Length);
            Array.Clear(streets,0,streets.Length);
            Array.Clear(shops,0,shops.Length);
        }
        static void Release(UnityEngine.Object item) {
            if (Application.isPlaying) UnityEngine.Object.Destroy(item);
            else UnityEngine.Object.DestroyImmediate(item);
        }
        void ClearPerTileModels() {
            List<int> drop = null;
            foreach (var kv in models) {
                if (kv.Key <= -2) {
                    Release(kv.Value);
                    (drop ??= new List<int>()).Add(kv.Key);
                }
            }
            if (drop != null) {
                for (int i = 0; i < drop.Count; i++) models.Remove(drop[i]);
            }
        }
        void ClearModels() {
            foreach (var mesh in models.Values) Release(mesh);
            models.Clear();
        }
        public void Dispose() {
            ClearApron();
            source = Document = null;
            sourceCellPages = null;
            sourceModulePages = null;
            ClearRows();
            ClearModels();
            backdropPalette.Dispose();
            if (facade) Release(facade);
        }
    }
}
