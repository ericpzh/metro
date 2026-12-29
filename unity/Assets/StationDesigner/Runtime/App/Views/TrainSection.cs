using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App.Views {
    // Same piecewise affine section as game/src/render/trainSection.ts.
    // The city nose is baked separately and is added after Capture.
    public sealed class TrainSection : MonoBehaviour {
        const float Inner = .60f, Foot = .40f, Ramp = .30f, Return = 2.2f, Eps = .000001f;
        readonly List<(MeshFilter filter, Mesh source, Matrix4x4 local)> parts = new();
        readonly List<(Mesh, Vector4, Vector4, Vector3)> leases = new();
        static readonly Dictionary<(Mesh, Vector4, Vector4, Vector3), (Mesh mesh, int count)> cache = new();
        Vector3 active;

        internal static TrainSection Capture(GameObject root) {
            if (root.TryGetComponent<TrainSection>(out var existing)) return existing;
            var section = root.AddComponent<TrainSection>();
            var basis = root.transform.Find("Unity basis/Consist") ?? root.transform;
            foreach (var filter in basis.GetComponentsInChildren<MeshFilter>(true)) {
                if (filter.name.StartsWith("CrewHinge", System.StringComparison.Ordinal)) continue;
                var mesh = filter.sharedMesh;
                if (!mesh || !mesh.isReadable || mesh.vertexCount == 0) continue;
                // Accumulate local matrices before door motion. World placement,
                // consist scale and longitudinal car offset don't affect the cut.
                var local = Matrix4x4.identity;
                for (var t = filter.transform; t != basis; t = t.parent)
                    local = Matrix4x4.TRS(t.localPosition, t.localRotation, t.localScale) * local;
                local.m03 = 0;
                var bounds = mesh.bounds;
                var center = local.MultiplyPoint3x4(bounds.center);
                var e = bounds.extents;
                float Extent(Vector4 row) => Mathf.Abs(row.x)*e.x + Mathf.Abs(row.y)*e.y + Mathf.Abs(row.z)*e.z;
                if (center.y + Extent(local.GetRow(1)) <= Foot || Mathf.Abs(center.z) + Extent(local.GetRow(2)) <= Inner) continue;
                section.parts.Add((filter, mesh, local));
            }
            return section;
        }

        internal void Apply(JArray profile) {
            var value = profile == null ? Vector3.zero : new Vector3((float)profile[0], (float)profile[1], (float)profile[2]);
            if (value == active) return;
            foreach (var part in parts) if (part.filter) part.filter.sharedMesh = part.source;
            Release();
            active = value;
            if (profile == null) return;
            foreach (var (filter, source, local) in parts) {
                if (!filter || !source) continue;
                var key = (source, local.GetRow(1), local.GetRow(2), value);
                if (!cache.TryGetValue(key, out var item)) item = (Shape(source, local, value), 0);
                filter.sharedMesh = item.mesh;
                cache[key] = (item.mesh, item.count + 1);
                leases.Add(key);
            }
        }

        void OnDestroy() => Release();
        void Release() {
            foreach (var key in leases) {
                var item = cache[key];
                if (item.count > 1) cache[key] = (item.mesh, item.count - 1);
                else {
                    cache.Remove(key);
                    if (Application.isPlaying) Destroy(item.mesh);
                    else DestroyImmediate(item.mesh);
                }
            }
            leases.Clear();
        }

        static Mesh Shape(Mesh source, Matrix4x4 local, Vector3 section) {
            float waist = section.x, upper = section.y, lower = section.z;
            var points = new List<Vector3>();
            var normals = new List<Vector3>();
            var tangent = new List<Vector4>();
            var uv = new List<Vector2>();
            var uv2 = new List<Vector2>();
            var colors = new List<Color>();
            source.GetVertices(points);
            source.GetNormals(normals);
            source.GetTangents(tangent);
            source.GetUVs(0, uv);
            source.GetUVs(1, uv2);
            source.GetColors(colors);
            var inverse = local.inverse;
            for (int i = 0; i < points.Count; i++) points[i] = local.MultiplyPoint3x4(points[i]);
            int Cut(int a, int b, float t) {
                points.Add(Vector3.Lerp(points[a],points[b],t));
                if (normals.Count != 0) normals.Add(Vector3.Lerp(normals[a],normals[b],t));
                if (tangent.Count != 0) tangent.Add(Vector4.Lerp(tangent[a],tangent[b],t));
                if (uv.Count != 0) uv.Add(Vector2.Lerp(uv[a],uv[b],t));
                if (uv2.Count != 0) uv2.Add(Vector2.Lerp(uv2[a],uv2[b],t));
                if (colors.Count != 0) colors.Add(Color.Lerp(colors[a],colors[b],t));
                return points.Count - 1;
            }
            var triangles = new List<int>();
            void Fold(int a, int b, int c, int start) {
                var min = Vector3.Min(points[a],Vector3.Min(points[b],points[c]));
                var max = Vector3.Max(points[a],Vector3.Max(points[b],points[c]));
                if (max.y > Foot && (min.z < -Inner || max.z > Inner)) {
                    float sign = max.z > Inner + Eps ? 1 : -1;
                    float slope = max.y > waist + Eps ? upper : -lower;
                    bool returning = slope < 0 && (waist-min.y)*lower > (min.y-Foot)*Return + Eps;
                    for (int i = start; i < 6; i++) {
                        float x = 0, y = 0, k = 0;
                        switch (i) {
                            case 0: x = 1; k = -Inner; break;
                            case 1: x = 1; k = Inner; break;
                            case 2: y = 1; k = -Foot; break;
                            case 3: y = 1; k = -waist; break;
                            case 4: y = lower+Return; k = -waist*lower-Foot*Return; break;
                            case 5: x = sign*Ramp; y = returning ? -Return : -slope; k = -Inner*Ramp-y*(returning ? Foot : waist); break;
                        }
                        float u = x*points[a].z + y*points[a].y + k;
                        float v = x*points[b].z + y*points[b].y + k;
                        float w = x*points[c].z + y*points[c].y + k;
                        if (Mathf.Min(u,Mathf.Min(v,w)) >= -Eps || Mathf.Max(u,Mathf.Max(v,w)) <= Eps) continue;
                        var left = new List<int>(4);
                        var right = new List<int>(4);
                        void Edge(int m, int n, float f, float g) {
                            if (f <= Eps) left.Add(m);
                            if (f >= -Eps) right.Add(m);
                            if ((f > Eps && g < -Eps) || (g > Eps && f < -Eps)) {
                                int j = Cut(m,n,f/(f-g));
                                left.Add(j);
                                right.Add(j);
                            }
                        }
                        Edge(a,b,u,v); Edge(b,c,v,w); Edge(c,a,w,u);
                        for (int j = 2; j < left.Count; j++) Fold(left[0],left[j-1],left[j],i+1);
                        for (int j = 2; j < right.Count; j++) Fold(right[0],right[j-1],right[j],i+1);
                        return;
                    }
                }
                triangles.Add(a); triangles.Add(b); triangles.Add(c);
            }
            var groups = new List<int[]>();
            for (int i = 0; i < source.subMeshCount; i++) {
                var src = source.GetTriangles(i);
                triangles.Clear();
                for (int j = 0; j < src.Length; j += 3) Fold(src[j],src[j+1],src[j+2],0);
                groups.Add(triangles.ToArray());
            }
            var toNormal = inverse.transpose;
            var fromNormal = local.transpose;
            for (int i = 0; i < points.Count; i++) {
                var p = points[i];
                float sign = Mathf.Sign(p.z);
                float ramp = Ramp*(Mathf.Abs(p.z)-Inner);
                float drop = Mathf.Min(Mathf.Max((p.y-waist)*upper,(waist-p.y)*lower),(p.y-Foot)*Return);
                float inset = Mathf.Min(ramp,drop);
                if (inset > 0) {
                    p.z -= sign*inset;
                    if (normals.Count != 0) {
                        var n = toNormal.MultiplyVector(normals[i]);
                        if (ramp < drop) n.z /= 1-Ramp;
                        else n.y += n.z*sign*(p.y > waist ? upper : drop == (p.y-Foot)*Return ? Return : -lower);
                        normals[i] = fromNormal.MultiplyVector(n).normalized;
                    }
                }
                points[i] = inverse.MultiplyPoint3x4(p);
            }
            var mesh = new Mesh {name = source.name + " city section", subMeshCount = groups.Count};
            if (points.Count >= 65535) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(points);
            if (normals.Count != 0) mesh.SetNormals(normals);
            if (tangent.Count != 0) mesh.SetTangents(tangent);
            if (uv.Count != 0) mesh.SetUVs(0,uv);
            if (uv2.Count != 0) mesh.SetUVs(1,uv2);
            if (colors.Count != 0) mesh.SetColors(colors);
            mesh.subMeshCount = groups.Count;
            for (int i = 0; i < groups.Count; i++) mesh.SetTriangles(groups[i],i,false);
            mesh.RecalculateBounds();
            return mesh;
        }
    }
}
