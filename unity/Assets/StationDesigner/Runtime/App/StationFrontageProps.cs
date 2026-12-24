using System;
using System.Collections.Generic;
using Metro.View;
using Metro.App.Views;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App {
    // Build the entire planted frontage once per layout and quality tier.
    // Only remove a proxy after its replacement has loaded successfully.
    internal sealed class StationFrontageProps {
        readonly Transform parent;
        readonly ModelDetailTier tier;
        readonly StationVisibilityPalette palette;
        Mesh grass;

        public StationFrontageProps(Transform parent, Mesh mesh, List<StationFrontage.Prop> props, List<int> offsets, ModelDetailTier tier, StationVisibilityPalette palette) {
            this.parent = parent;
            this.tier = tier;
            this.palette = palette;
            var prefabs = new Dictionary<string, GameObject>();
            int[] indices = null;
            foreach (var p in props) {
                if (!prefabs.TryGetValue(p.Name,out var prefab)) {
                    prefab = p.Name=="Grass" ? GrassPatch() : Resources.Load<GameObject>(ModelDetailTiers.ResourcePath(p.Name,tier));
                    prefabs.Add(p.Name,prefab);
                }
                if (!prefab) continue;
                var instance = Create(prefab,p.Name);
                instance.transform.localPosition = p.Point;
                instance.transform.localRotation = Quaternion.Euler(0,-p.Angle*Mathf.Rad2Deg,0)*prefab.transform.localRotation;
                instance.transform.localScale = p.Name=="Grass"
                    ? new Vector3(p.Scale/7,1.35f,p.Depth/3) : prefab.transform.localScale*p.Scale;
                instance.SetActive(true);

                // Planters only add foliage and share a non-readable building mesh.
                if (p.End<=p.Start) continue;
                int first = offsets==null ? p.Start : offsets[p.Start];
                int end = offsets==null ? p.End : offsets[p.End];
                indices ??= mesh.triangles;
                Array.Clear(indices,first,end-first);
            }
            if (indices!=null) mesh.SetTriangles(indices,0,false);
        }

        // One shared patch of 7 x 3 station lawn tiles per frontage.
        GameObject GrassPatch() {
            var tile = StationLawnGrass.GetMesh("standard",tier);
            var material = StationLawnGrass.SharedMaterial();
            if (!tile || !material) return null;
            var tiles = new CombineInstance[21];
            for (int x=0;x<7;x++) for (int z=0;z<3;z++)
                tiles[x*3+z] = new CombineInstance { mesh=tile, transform=Matrix4x4.Translate(new Vector3(x-3,0,z-1)) };
            grass = new Mesh {name="Frontage grass",hideFlags=HideFlags.HideAndDontSave};
            grass.CombineMeshes(tiles);
            var patch = new GameObject("Grass template") {hideFlags=HideFlags.HideAndDontSave};
            patch.transform.SetParent(parent,false);
            patch.SetActive(false);
            patch.AddComponent<MeshFilter>().sharedMesh = grass;
            patch.AddComponent<MeshRenderer>().sharedMaterial = palette != null ? palette.Backdrop(material) : material;
            return patch;
        }

        public void Dispose() {
            if (!grass) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(grass);
            else UnityEngine.Object.DestroyImmediate(grass);
        }

        GameObject Create(GameObject prefab, string name) {
            var instance = UnityEngine.Object.Instantiate(prefab,parent,false);
            instance.name = "Frontage "+name;
            foreach (var t in instance.GetComponentsInChildren<Transform>(true))
                t.gameObject.hideFlags = HideFlags.HideAndDontSave;
            foreach (var renderer in instance.GetComponentsInChildren<Renderer>(true)) {
                renderer.shadowCastingMode = ShadowCastingMode.Off;
                if (palette == null) continue;
                var shared = renderer.sharedMaterials;
                bool changed = false;
                for (int i = 0; i < shared.Length; i++) {
                    var next = palette.Backdrop(shared[i]);
                    if (!ReferenceEquals(next, shared[i])) {
                        shared[i] = next;
                        changed = true;
                    }
                }
                if (changed) renderer.sharedMaterials = shared;
            }
            foreach (var collider in instance.GetComponentsInChildren<Collider>(true))
                collider.enabled = false;
            return instance;
        }
    }
}
