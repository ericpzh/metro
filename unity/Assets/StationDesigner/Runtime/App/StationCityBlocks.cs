using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App {
    // Mirrors CityBlocks.ts. Geometry is presentation-only and shared by all
    // instances of a design. No colliders, simulation objects or shadow passes.
    internal sealed class StationCityBlocks : IDisposable {
        [Serializable] sealed class Kit { public int size = 0, variants = 0; public Block edge = null; public Block[] blocks = null, districts = null; }
        [Serializable] sealed class Block { public float[] lots = null; public int[] parts = null; }
        readonly Dictionary<int, Mesh> models = new Dictionary<int, Mesh>();
        readonly GameObject[] rows = new GameObject[4];
        readonly GameObject[] streets = new GameObject[4];
        readonly GameObject[] shops = new GameObject[4];
        Material facade;
        Kit kit;
        Vector4 window;
        string style;
        public StationDocument Document { get; set; }
        StationDocument source;
        Vector4 frontageWindow;
        GameObject apron;
        Mesh apronMesh;

        public void Hide() {
            if (apron && apron.activeSelf) apron.SetActive(false);
            foreach (var row in rows) if (row && row.activeSelf) row.SetActive(false);
            foreach (var street in streets) if (street && street.activeSelf) street.SetActive(false);
            foreach (var shop in shops) if (shop && shop.activeSelf) shop.SetActive(false);
        }

        public void Update(string next, Vector4 bounds, Camera camera, Material sky, float depth) {
            if (next != StationSkyStyles.Cbd && next != StationSkyStyles.Apartments) { Hide(); return; }
            if (!facade) {
                facade = new Material(Resources.Load<Shader>("StationCityBlocks")) { hideFlags = HideFlags.HideAndDontSave };
                kit = JsonUtility.FromJson<Kit>(Resources.Load<TextAsset>("SkyPanoramas/CityBlocks").text);
                facade.SetFloat("_DepthLimit", depth);
            }
            facade.SetVector("_PanoramaLighting", sky.GetVector("_PanoramaLighting"));
            facade.SetVector("_PanoramaFog", sky.GetVector("_PanoramaFog"));
            if (!ReferenceEquals(source,Document)) {
                source = Document;
                ClearApron();
                frontageWindow = bounds;
                var parts = source == null ? null : new StationFrontage().Build(source,ref frontageWindow);
                if (parts != null) {
                    apron = new GameObject("Station frontage") { hideFlags = HideFlags.HideAndDontSave };
                    apron.transform.position = Vector3.up;
                    apronMesh = Model(parts);
                    apron.AddComponent<MeshFilter>().sharedMesh = apronMesh;
                    var renderer = apron.AddComponent<MeshRenderer>();
                    renderer.sharedMaterial = facade;
                    renderer.shadowCastingMode = ShadowCastingMode.Off;
                    renderer.receiveShadows = false;
                }
            }
            if (apron) bounds = frontageWindow;
            if (style != next || window != bounds) {
                ClearRows();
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
                if (!models.TryGetValue(id, out var mesh)) models[id] = mesh = Model(block.parts);
                var go = new GameObject("Backdrop block") { hideFlags = HideFlags.HideAndDontSave };
                go.transform.SetParent(parent.transform,false);
                go.transform.localPosition = new Vector3(cx,0,cy);
                go.transform.localScale = new Vector3(scale,1,1);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var renderer = go.AddComponent<MeshRenderer>();
                renderer.sharedMaterial = facade;
                renderer.shadowCastingMode = ShadowCastingMode.Off;
                renderer.receiveShadows = false;
            }
            Place(-1,kit.edge,(length-5)/2,-5,(length-5)/size,street);
            for (int layer=0; layer*size<depth; layer++) {
                int tier = Math.Min(2,layer) + (style == StationSkyStyles.Cbd ? 3 : 0);
                for (int col=-layer; col<=columns+layer; col++) {
                    float scale = col<0 || col>=columns ? 1 : length/(columns*size);
                    float cx = col>=columns ? length+(col-columns+.5f)*size : (col+.5f)*size*scale;
                    float cy = layer*size;
                    int variant = (side*7+layer*11+(col+layer)*5+(col+layer)/4)%kit.variants;
                    int index = tier*kit.variants+variant;
                    var district = kit.districts[index];
                    Place(kit.blocks.Length+index,district,cx,cy,scale,layer==0 ? street : row);
                    var lots = district.lots;
                    for (int i=0; i<lots.Length; i+=4) {
                        int id = (int)lots[i];
                        Place(id,kit.blocks[id],cx+lots[i+1]*scale,cy+lots[i+2],scale*lots[i+3],i<8 ? shop : row);
                    }
                }
            }
        }

        static Mesh Model(int[] parts) {
            var positions = new List<Vector3>();
            var colors = new List<Color>();
            var triangles = new List<int>();
            Color paint = default;
            void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d) {
                int start = positions.Count;
                positions.Add(a); positions.Add(b); positions.Add(c); positions.Add(d);
                for (int j=0; j<4; j++) colors.Add(paint);
                // Document Z-up to Unity Y-up reverses triangle winding.
                triangles.Add(start); triangles.Add(start+2); triangles.Add(start+1);
                triangles.Add(start); triangles.Add(start+3); triangles.Add(start+2);
            }
            for (int i=0; i<parts.Length; i+=8) {
                float x=parts[i]/100f, y=parts[i+1]/100f, z=parts[i+2]/100f;
                float w=parts[i+3]/100f, d=parts[i+4]/100f, h=parts[i+5]/100f;
                int rgb = parts[i+6];
                paint = new Color((rgb>>16)/255f, ((rgb>>8)&255)/255f, (rgb&255)/255f, parts[i+7]).linear;
                float a=x-w/2, b=x+w/2;
                if (h<0) {
                    Vector3 Point(int j, int level) {
                        float angle = j*Mathf.PI/3+x;
                        float radius = level==1 ? 1 : .38f;
                        return new Vector3(x+w*radius*Mathf.Cos(angle),z-h*(level-1),y+d*radius*Mathf.Sin(angle));
                    }
                    for (int j=0; j<6; j++) {
                        for (int k=0; k<2; k++) Quad(Point(j,k),Point(j+1,k),Point(j+1,k+1),Point(j,k+1));
                        Quad(new(x,z-h,y),Point(j,2),Point(j+1,2),new(x,z-h,y));
                        Quad(new(x,z+h,y),Point(j+1,0),Point(j,0),new(x,z+h,y));
                    }
                    continue;
                }
                if (h==0) {
                    Quad(new(a,z,y),new(b,z,y),new(b,z,y+d),new(a,z,y+d));
                    continue;
                }
                if (w!=0) Quad(new(a,z,y),new(b,z,y),new(b,z+h,y),new(a,z+h,y));
                if (d!=0) {
                    float start=d<0 ? y-d : y, end=d<0 ? y : y+d;
                    Quad(new(b,z,start),new(b,z,end),new(b,z+h,end),new(b,z+h,start));
                }
                if (d==0 || w==0) continue;
                Quad(new(b,z,y+d),new(a,z,y+d),new(a,z+h,y+d),new(b,z+h,y+d));
                Quad(new(a,z,y+d),new(a,z,y),new(a,z+h,y),new(a,z+h,y+d));
                Quad(new(a,z+h,y),new(b,z+h,y),new(b,z+h,y+d),new(a,z+h,y+d));
                Quad(new(a,z,y+d),new(b,z,y+d),new(b,z,y),new(a,z,y));
            }
            var mesh = new Mesh { name="Panorama building", hideFlags=HideFlags.HideAndDontSave };
            if (positions.Count > 65535) mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(positions);
            mesh.SetColors(colors);
            mesh.SetTriangles(triangles,0);
            mesh.RecalculateNormals();
            mesh.UploadMeshData(true);
            return mesh;
        }

        void ClearApron() {
            if (apron) { apron.SetActive(false); Release(apron); }
            if (apronMesh) Release(apronMesh);
            apron = null;
            apronMesh = null;
        }
        void ClearRows() {
            Hide();
            foreach (var row in rows) if (row) Release(row);
            foreach (var street in streets) if (street) Release(street);
            foreach (var shop in shops) if (shop) Release(shop);
        }
        static void Release(UnityEngine.Object item) {
            if (Application.isPlaying) UnityEngine.Object.Destroy(item);
            else UnityEngine.Object.DestroyImmediate(item);
        }
        public void Dispose() {
            ClearApron();
            source = Document = null;
            ClearRows();
            foreach (var mesh in models.Values) Release(mesh);
            if (facade) Release(facade);
        }
    }
}
