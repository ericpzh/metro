using System.IO;
using System.IO.Compression;
using System.Text;
using UnityEditor;
using UnityEditor.AssetImporters;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.Editor {
    // tools/unity-assets/export-street-fleet.mjs writes one self-contained model per tier.
    [ScriptedImporter(6, "metrovehicle")]
    public sealed class StreetVehicleImporter : ScriptedImporter {
        const string SectionLitShaderPath = "Assets/StationDesigner/Resources/StationSectionLit.shader";
        static Vector3 Vector(BinaryReader reader) {
            float x = reader.ReadSingle(), y = reader.ReadSingle(), z = reader.ReadSingle();
            return new Vector3(x, z, y);
        }

        static Color Colour(BinaryReader reader) =>
            new Color(reader.ReadSingle(), reader.ReadSingle(), reader.ReadSingle()).gamma;

        public override void OnImportAsset(AssetImportContext ctx) {
            using var stream = File.OpenRead(ctx.assetPath);
            using var data = new BinaryReader(new GZipStream(stream, CompressionMode.Decompress));
            int version = data.ReadByte();
            if (version != 1 && version != 2 && version != 3) throw new InvalidDataException(ctx.assetPath);
            bool parked = data.ReadBoolean();
            int count = data.ReadByte();
            var root = new GameObject(Path.GetFileNameWithoutExtension(ctx.assetPath));
            ctx.AddObjectToAsset("root", root);
            ctx.SetMainObject(root);
            if (!parked) {
                foreach (var axis in new[] { "Front", "Up" }) {
                    var anchor = new GameObject(axis).transform;
                    anchor.SetParent(root.transform, false);
                    anchor.localPosition = axis == "Front" ? Vector3.forward : Vector3.up;
                }
            }
            ctx.DependsOnArtifact(SectionLitShaderPath);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(SectionLitShaderPath)
                ?? Shader.Find("Metro/Station Section Lit")
                ?? Shader.Find("Universal Render Pipeline/Lit");
            for (int part = 0; part < count; part++) {
                string slotName = "";
                if (version >= 3) {
                    int nameLen = data.ReadByte();
                    if (nameLen > 0) slotName = Encoding.ASCII.GetString(data.ReadBytes(nameLen));
                }
                float axle = data.ReadSingle(), radius = data.ReadSingle();
                var matName = string.IsNullOrEmpty(slotName) ? root.name + part : root.name + ":" + slotName;
                var material = new Material(shader) { name = matName, enableInstancing = true };
                material.SetColor("_BaseColor", Colour(data));
                material.SetFloat("_Metallic", data.ReadSingle());
                material.SetFloat("_Smoothness", 1 - data.ReadSingle());
                var emission = Colour(data);
                if (emission.maxColorComponent > 0) {
                    material.EnableKeyword("_EMISSION");
                    material.SetColor("_EmissionColor", emission);
                }
                int n = (int)data.ReadSingle(), length = (int)data.ReadSingle();
                var vertices = new Vector3[n];
                var normals = new Vector3[n];
                var indices = new int[length];
                for (int i = 0; i < n; i++) vertices[i] = Vector(data);
                for (int i = 0; i < n; i++) normals[i] = Vector(data);
                // Swapping Y/Z changes handedness.
                for (int i = 0; i < length; i += 3) {
                    indices[i] = data.ReadInt32();
                    indices[i + 2] = data.ReadInt32();
                    indices[i + 1] = data.ReadInt32();
                }
                var mesh = new Mesh { name = root.name + part, indexFormat = n > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16,
                    vertices = vertices, normals = normals, triangles = indices };
                int size = version >= 2 ? data.ReadInt32() : 0;
                if (size > 0) {
                    var uv = new Vector2[n];
                    for (int i = 0; i < n; i++) uv[i] = new Vector2(data.ReadSingle(), 1 - data.ReadSingle());
                    mesh.uv = uv;
                    var texName = slotName == "rider" || (string.IsNullOrEmpty(slotName) && ctx.assetPath.Contains("-rider"))
                        ? "Rider" : "Plate";
                    var atlas = new Texture2D(2, 2, TextureFormat.RGBA32, true) { name = texName };
                    if (!ImageConversion.LoadImage(atlas, data.ReadBytes(size), true)) throw new InvalidDataException(ctx.assetPath);
                    ctx.AddObjectToAsset("tex" + part, atlas);
                    material.SetTexture("_BaseMap", atlas);
                }
                ctx.AddObjectToAsset("mesh" + part, mesh);
                ctx.AddObjectToAsset("paint" + part, material);
                var child = new GameObject(radius > 0 ? "wheel" : "shell");
                child.transform.SetParent(root.transform, false);
                child.transform.localPosition = new Vector3(0, radius, axle);
                if (parked) child.transform.localRotation = Quaternion.Euler(0, 90, 0);
                child.AddComponent<MeshFilter>().sharedMesh = mesh;
                child.AddComponent<MeshRenderer>().sharedMaterial = material;
            }
        }
    }
}
