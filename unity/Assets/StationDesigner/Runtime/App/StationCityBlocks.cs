using System;
using System.Collections.Generic;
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
            public StationFrontage.Prop ToProp(List<int> offsets) {
                string name = kind switch {
                    "ash" => "Tree", "oak" => "TreeOak", "camphor" => "TreeCamphor",
                    "grass" => "Grass", "bush" => "TreeBush",
                    _ => throw new ArgumentException("Unknown street plant "+kind)
                };
                return new StationFrontage.Prop(name,new Vector3(x,z,y),angle,scale,
                    offsets?[start] ?? 0,offsets?[end] ?? 0,depth);
            }
        }
        [Serializable] sealed class Block {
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
        readonly Dictionary<int, Mesh> models = new Dictionary<int, Mesh>();
        readonly GameObject[] rows = new GameObject[4];
        readonly GameObject[] streets = new GameObject[4];
        readonly GameObject[] shops = new GameObject[4];
        Material facade;
        Kit kit;
        Vector4 window;
        string style;
        ModelDetailTier tier;
        public StationDocument Document { get; set; }
        StationDocument source;
        object sourceCellPages;
        object sourceModulePages;
        Vector4 frontageWindow;
        GameObject apron;
        Mesh apronMesh;
        StationFrontageProps props;
        readonly List<StationFrontageProps> verges = new();
        readonly StationVisibilityPalette backdropPalette = new();

        void SyncTier() {
            if (tier == ModelDetailTiers.Active) return;
            tier = ModelDetailTiers.Active;
            ClearApron();
            ClearRows();
            ClearModels();
            style = null;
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
                var plan = new StationFrontage();
                var parts = source == null ? null : plan.Build(source,ref frontageWindow);
                if (parts != null) {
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
            if (style != next || window != bounds) {
                ClearRows();
                ClearPerTileModels();
                style = next;
                window = bounds;
                Row(bounds.x-5,bounds.w+5,bounds.z-bounds.x+10,0,depth);
                Row(bounds.x-5,bounds.y-5,bounds.w-bounds.y+10,1,depth);
                Row(bounds.z+5,bounds.y-5,bounds.z-bounds.x+10,2,depth);
                Row(bounds.z+5,bounds.w+5,bounds.w-bounds.y+10,3,depth);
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

        void Row(float x, float y, float length, int side, float depth) {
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
            void Place(int id, Block block, float cx, float cy, float scale, GameObject parent) {
                if (!models.TryGetValue(id, out var mesh)) models[id] = mesh = Model(block.Parts(tier));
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
            Transform Attach(Mesh mesh, float cx, float cy, float scale, GameObject parent) {
                var go = new GameObject("Backdrop block") { hideFlags = HideFlags.HideAndDontSave };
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
                        var tile = StationForest.Tile(cx,cy,scale,side,layer,col,columns,x,y,window,this.tier,verge);
                        models.Add(-2-models.Count,tile);
                        var parent = Attach(tile,cx,cy,scale,street);
                        if (verge.Count>0) verges.Add(new StationFrontageProps(parent,tile,verge,null,this.tier,backdropPalette));
                        continue;
                    }
                    int variant = (side*7+layer*11+(col+layer)*5+(col+layer)/4)%kit.variants;
                    int index = tier*kit.variants+variant;
                    var district = kit.districts[index];
                    if (layer==0) {
                        var offsets = new List<int>();
                        var tile = Model(district.Parts(this.tier),offsets);
                        tile.name = "City verge";
                        models.Add(-2-models.Count,tile);
                        AddPlants(district,Attach(tile,cx,cy,scale,street),tile,offsets);
                    } else Place(kit.blocks.Length+index,district,cx,cy,scale,row);
                    var lots = district.lots;
                    for (int i=0; i<lots.Length; i+=4) {
                        int id = (int)lots[i];
                        Place(id,kit.blocks[id],cx+lots[i+1]*scale,cy+lots[i+2],scale*lots[i+3],i<8 ? shop : row);
                    }
                }
            }
        }

        Mesh Model(int[] parts, List<int> offsets = null, bool frontage = false) {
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
            for (int i=0; i<parts.Length; i+=8) {
                offsets?.Add(triangles.Count);
                float x=parts[i]/100f, y=parts[i+1]/100f, z=parts[i+2]/100f;
                float w=parts[i+3]/100f, d=parts[i+4]/100f, h=parts[i+5]/100f;
                int rgb = parts[i+6];
                paint = new Color((rgb>>16)/255f, ((rgb>>8)&255)/255f, (rgb&255)/255f, parts[i+7]).linear;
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
                if (tier==ModelDetailTier.High || parts[i+7]!=5) Face(new(a,z,y+d),new(b,z,y+d),new(b,z,y),new(a,z,y));
            }
            offsets?.Add(triangles.Count);
            var mesh = new Mesh { name="Panorama building", hideFlags=HideFlags.HideAndDontSave };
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
