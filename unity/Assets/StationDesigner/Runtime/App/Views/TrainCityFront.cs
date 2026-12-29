using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App.Views {
    // A complete nose in car space. The original compacted parts stay available
    // for a live switch back to a stock face or a city with no matching photo.
    internal sealed class TrainCityFront {
        static readonly Dictionary<string, Dictionary<string, Mesh>> Faces = new();
        readonly List<MeshRenderer> originals = new();
        readonly Dictionary<string, MeshRenderer> fittings = new();
        readonly Transform car;
        Material glass;
        bool lead;
        Transform nose;

        internal TrainCityFront(Transform car) { this.car = car; }

        internal void Capture(MeshRenderer renderer, string material) {
            originals.Add(renderer);
            if (material == "headlight") lead = true;
            if (material == "glass") glass = renderer.sharedMaterial;
            if (material != "trainBody" || nose != null) return;
            // The exterior cab-shell rear seam sits 2.0 m from the cab datum at either end.
            var bounds = renderer.GetComponent<MeshFilter>().sharedMesh.bounds;
            float sign = Mathf.Sign(bounds.center.x);
            nose = new GameObject("City cab").transform;
            nose.SetParent(car, false);
            nose.localPosition = Vector3.right * (bounds.center.x + sign * (2.0f - bounds.extents.x));
            nose.localRotation = Quaternion.Euler(0, sign > 0 ? 0 : 180, 0);
            nose.gameObject.SetActive(false);
        }

        // Baked by tools/blender-trains/bake-city-fronts.mjs from the same
        // indexed meshes used in Studio. Decode only the requested city's mesh.
        static Dictionary<string, Mesh> Load(string key) {
            // Unity can unload native meshes between scenes or EditMode runs
            // even while the managed dictionary survives in the same domain.
            if (Faces.TryGetValue(key, out var cached)) {
                if (cached == null) return null;
                bool valid = true;
                foreach (var mesh in cached.Values) {
                    if (mesh == null) { valid = false; break; }
                }
                if (valid) return cached;
            }
            using var stream = new MemoryStream(Resources.Load<TextAsset>("TrainCabFaces").bytes);
            using var reader = new BinaryReader(new GZipStream(stream, CompressionMode.Decompress));
            if (reader.ReadString() != "CAB1") throw new InvalidDataException("Invalid city cab mesh version");
            Vector3[] Vectors(int count) {
                var values = new Vector3[count];
                for (int i = 0; i < count; i++)
                    values[i] = new Vector3(reader.ReadSingle(), reader.ReadSingle(), reader.ReadSingle());
                return values;
            }
            int cities = reader.ReadUInt16();
            for (int i = 0; i < cities; i++) {
                bool selected = reader.ReadString() == key;
                var parts = selected ? new Dictionary<string, Mesh>() : null;
                int groups = reader.ReadUInt16();
                for (int j = 0; j < groups; j++) {
                    string role = reader.ReadString();
                    int n = reader.ReadUInt16();
                    if (!selected) {
                        reader.ReadBytes(n * 24);
                        reader.ReadBytes(reader.ReadUInt16() * 2);
                        continue;
                    }
                    var mesh = new Mesh { name = key + " " + role, vertices = Vectors(n), normals = Vectors(n) };
                    var indices = new int[reader.ReadUInt16()];
                    for (int k = 0; k < indices.Length; k++) indices[k] = reader.ReadUInt16();
                    mesh.triangles = indices;
                    mesh.RecalculateBounds();
                    parts.Add(role, mesh);
                }
                if (selected) return Faces[key] = parts;
            }
            return Faces[key] = null;
        }

        internal void Apply(string key, JToken profile, Dictionary<string, Material> pool,
            List<Material> owned, bool recapture) {
            if (nose == null) return;
            var parts = profile == null || key.StartsWith("guangzhou", StringComparison.Ordinal) ? null : Load(key);
            foreach (var original in originals) original.gameObject.SetActive(parts == null);
            nose.gameObject.SetActive(parts != null);
            if (parts == null) return;
            foreach (var pair in fittings) pair.Value.gameObject.SetActive(parts.ContainsKey(pair.Key));
            var target = recapture ? car.GetComponentInParent<StationVisibilityTarget>(true) : null;
            bool added = false;
            foreach (var pair in parts) {
                string role = pair.Key;
                if (!fittings.TryGetValue(role, out var renderer)) {
                    var go = new GameObject("City cab " + role);
                    go.transform.SetParent(nose, false);
                    go.layer = car.gameObject.layer;
                    added = true;
                    go.AddComponent<MeshFilter>();
                    fittings.Add(role, renderer = go.AddComponent<MeshRenderer>());
                }
                renderer.GetComponent<MeshFilter>().sharedMesh = pair.Value;
                string hex = role switch {
                    "body" => (string)profile["body"],
                    "accent" => (string)profile["frontAccent"] ?? (string)profile["body"],
                    "insert" => (string)profile["frontPanel"] ?? (string)profile["body"],
                    "lining" => "#edf0f4",
                    "seam" => "#060a10",
                    "housing" => "#47505c",
                    "mask" => (string)profile["mask"] ?? "#202731",
                    "rim" => (string)profile["lamp"] ?? "#c5c8cc",
                    "glass" => "#1c394a",
                    "chrome" => "#c3ced5",
                    "panel" => "#34282b",
                    "head" => lead ? "#fff7df" : "#35424d",
                    "tail" => lead ? "#982633" : "#ff283b",
                    "marker" => lead ? "#edf6ff" : "#ff283b",
                    "amber" => "#ff981e",
                    _ => "#111720",
                };
                string id = "cab:" + role + hex;
                if (!pool.TryGetValue(id, out var mat) || mat == null) {
                    ColorUtility.TryParseHtmlString(hex, out var color);
                    if (role == "glass" && glass != null) {
                        mat = new Material(glass);
                        color.a = .76f;
                    } else {
                        mat = new Material(StationCommonMaterials.FindSectionLitShader());
                        mat.SetFloat("_Cull", role == "lining" ? 2 : 0);
                        mat.SetFloat("_Smoothness", role == "rubber" ? .3f : role == "lining" ? .38f : .64f);
                        mat.SetFloat("_Metallic", role == "chrome" ? .38f : role == "lining" ? .02f : .04f);
                        if (role == "marker" || role == "amber" || role == (lead ? "head" : "tail")) {
                            mat.EnableKeyword("_EMISSION");
                            mat.SetColor("_EmissionColor", color.linear * 1.3f);
                        }
                    }
                    TrainLiveryBinder.SetMaterialColor(mat, color);
                    mat.name = id;
                    mat.hideFlags = HideFlags.HideAndDontSave;
                    pool[id] = mat;
                    owned?.Add(mat);
                }
                renderer.sharedMaterial = mat;
                if (target != null) target.Recapture(renderer);
            }
            if (added && target != null) target.Refresh();
        }

        internal void Measure(Transform root, TrainLampLayout layout) {
            if (nose == null || !nose.gameObject.activeSelf) return;
            var local = root.worldToLocalMatrix * nose.localToWorldMatrix;
            float sign = Mathf.Sign(local.MultiplyVector(Vector3.right).x);
            TrainLampLayout.Cluster Cluster(string role, bool left) {
                if (!fittings.TryGetValue(role, out var part) || !part.gameObject.activeSelf) return default;
                var bounds = new Bounds();
                bool found = false;
                foreach (var v in part.GetComponent<MeshFilter>().sharedMesh.vertices) {
                    var p = local.MultiplyPoint3x4(v);
                    if ((p.z >= 0) != left) continue;
                    if (!found) bounds = new Bounds(p, Vector3.zero);
                    else bounds.Encapsulate(p);
                    found = true;
                }
                return new TrainLampLayout.Cluster {
                    Present = found, Center = bounds.center, SpanY = bounds.size.y, SpanZ = bounds.size.z,
                    OuterX = bounds.center.x + sign * bounds.extents.x,
                };
            }
            if (lead) {
                layout.HeadDirX = sign;
                layout.HeadLowerLeft = Cluster("head",true);
                layout.HeadLowerRight = Cluster("head",false);
                layout.HeadUpperLeft = Cluster("marker",true);
                layout.HeadUpperRight = Cluster("marker",false);
            } else {
                layout.TailDirX = sign;
                layout.TailLowerLeft = Cluster("tail",true);
                layout.TailLowerRight = Cluster("tail",false);
                layout.TailUpperLeft = Cluster("marker",true);
                layout.TailUpperRight = Cluster("marker",false);
            }
        }

        internal static TrainLampLayout Layout(TrainLiveryBinding binding, Transform root, TrainLampLayout stock) {
            foreach (var front in binding.Fronts.Values) {
                if (front.nose == null || !front.nose.gameObject.activeSelf) continue;
                var result = new TrainLampLayout();
                result.Cabins.AddRange(stock.Cabins);
                foreach (var cab in binding.Fronts.Values) cab.Measure(root,result);
                return result;
            }
            return stock;
        }
    }
}
