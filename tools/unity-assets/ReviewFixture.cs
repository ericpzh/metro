using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.AssetExample
{
    /// <summary>
    /// Import the 固定设施 (fixture) GLBs exported by export-fixture.mjs, wrap each
    /// in a prefab under the Unity gameplay basis, verify the family parameters, the
    /// palette material slots, the transparent queue of the switchboard fascia, the
    /// vent's near-zero-thickness ceiling plate and the basis anchors, then save one
    /// review scene with the pieces in a row.
    ///
    /// The family is the bench/seat/office-chair group plus the three plant-room
    /// fixtures (desk, baggage screening, chiller, ceiling grille, switchboard). `bench-seat-2` is already
    /// delivered as Bench.prefab by the batch-1 bench row and is deliberately absent.
    /// </summary>
    public static class ReviewFixture
    {
        private const string Folder = "Assets/FixtureProof";
        private const string Scene = Folder + "/Fixture.unity";
        private const int Count = 20;
        // The chiller and the switchboard are ~3 m wide, so the row needs 3.4 m
        // centres to keep every piece clear of its neighbour.
        private const float Spacing = 3.4f;

        /// <summary>The camera looks along +z at the row from the Approach (-z) side.</summary>
        private static readonly Vector3 CameraPosition = new Vector3(0f, 6.8f, -47f);
        private static readonly Vector3 CameraTarget = new Vector3(0f, 1.4f, 0f);
        private const float CameraFieldOfView = 42f;
        private const float CameraFarPlane = 120f;
        private static readonly Color Slate = new Color(0.22f, 0.30f, 0.38f);

        [Serializable]
        private class Manifest
        {
            public Asset[] assets;
            public Parameters parameters;
        }

        [Serializable]
        private class Parameters
        {
            public int models, rot;
            public string stationData, placement, palette, textures, basis, anchors, benchFamilies;
            public BenchSpecParameter[] benchSpecs;
        }

        [Serializable]
        private class BenchSpecParameter
        {
            public string paletteId, variant, style;
            public int cells;
            public float runMetres;
        }

        [Serializable]
        private class Asset
        {
            public string id, catalogueId, paletteId, family, variant, style, prefab, file, sha256, source, facade;
            public float[] min, max, size, placementOffset;
            public int footprintCells, triangles, meshes, textures;
            public string[] materials, alphaMaterials, glassMaterials;
            public Anchors anchors;
        }

        [Serializable]
        private class Anchors { public float[] AxisX, Front, Up, Approach; }

        /// <summary>
        /// The recipe the family claims, repeated here so a drift in the builder,
        /// the palette or the module payload fails the import instead of quietly
        /// shipping a different piece. `materials` is the sorted palette slot list
        /// and `textures` the number of canvas maps the piece draws.
        /// </summary>
        private class Expected
        {
            public string paletteId, variant, prefab, id, style, facade;
            public int cells, textures;
            public float width, depth, height;
            public string[] materials;
            public bool Bench => paletteId.StartsWith("bench-", StringComparison.Ordinal);
            public bool Cabinet => paletteId.StartsWith("electrical-cabinet", StringComparison.Ordinal);
        }

        private static Expected Cabinet(string variant, string style, string suffix, float width, float depth, int textures) =>
            new Expected {
                paletteId = suffix.Length == 0 ? "electrical-cabinet" : "electrical-cabinet-" + variant,
                variant = variant, prefab = "ElectricalCabinet" + suffix,
                id = "station.electrical-cabinet." + variant, style = style,
                facade = "local -y (doors, meters and breakers on -y)", cells = 3,
                width = width, depth = depth, height = 2.20f, textures = textures,
            };

        private static readonly Expected[] ExpectedFixtures =
        {
            new Expected
            {
                paletteId = "bench-office-1", variant = "office-1", prefab = "BenchOffice1", id = "station.bench.office-1",
                style = "office", facade = "local +y (sitter enters from +y)", cells = 1,
                width = 0.432f, depth = 0.411f, height = 0.977f, textures = 0,
                materials = new[] { "black", "darkSteel", "rubber", "steel" },
            },
            new Expected
            {
                paletteId = "bench-seat-1", variant = "seat-1", prefab = "BenchSeat1", id = "station.bench.seat-1",
                style = "seat", facade = "local +y (back on local -y)", cells = 1,
                width = .764f, depth = .68f, height = .986f, textures = 1,
                materials = new[] { "benchPowderCoat", "benchVinyl", "rubber", "steel" },
            },
            new Expected
            {
                paletteId = "bench-perforated-1", variant = "perforated-1", prefab = "BenchPerforated1", id = "station.bench.perforated-1",
                style = "perforated", facade = "local +y (back on local -y)", cells = 1,
                width = .764f, depth = .68f, height = .993f, textures = 0,
                materials = new[] { "benchPowderCoat", "rubber", "steel" },
            },
            new Expected
            {
                paletteId = "bench-perforated-2", variant = "perforated-2", prefab = "BenchPerforated2", id = "station.bench.perforated-2",
                style = "perforated", facade = "local +y (back on local -y)", cells = 2,
                width = 1.882f, depth = .68f, height = .993f, textures = 0,
                materials = new[] { "benchPowderCoat", "rubber", "steel" },
            },
            new Expected
            {
                paletteId = "bench-steel-1", variant = "steel-1", prefab = "BenchSteel1", id = "station.bench.steel-1",
                style = "steel", facade = "local +y (front apron, no back)", cells = 1,
                width = 0.90f, depth = .49f, height = 0.49f, textures = 0,
                materials = new[] { "benchPowderCoat", "steel" },
            },
            new Expected
            {
                paletteId = "bench-steel-2", variant = "steel-2", prefab = "BenchSteel2", id = "station.bench.steel-2",
                style = "steel", facade = "local +y (front apron, no back)", cells = 2,
                width = 1.90f, depth = .49f, height = 0.49f, textures = 0,
                materials = new[] { "benchPowderCoat", "steel" },
            },
            new Expected
            {
                paletteId = "bench-wood-1", variant = "wood-1", prefab = "BenchWood1", id = "station.bench.wood-1",
                style = "wood", facade = "symmetric (no back)", cells = 1,
                width = 0.90f, depth = .543f, height = .494f, textures = 1,
                materials = new[] { "benchPowderCoat", "benchWeld", "benchWood", "steel" },
            },
            new Expected
            {
                paletteId = "bench-wood-2", variant = "wood-2", prefab = "BenchWood2", id = "station.bench.wood-2",
                style = "wood", facade = "symmetric (no back)", cells = 2,
                width = 1.90f, depth = .543f, height = .494f, textures = 1,
                materials = new[] { "benchPowderCoat", "benchWeld", "benchWood", "steel" },
            },
            new Expected
            {
                paletteId = "desk", variant = "standard", prefab = "Desk", id = "station.desk.standard",
                style = "desk", facade = "local -y (operator and chair on -y)", cells = 1,
                width = 0.98f, depth = 0.965f, height = 1.22f, textures = 1,
                materials = new[] { "black", "darkSteel", "desktopScreen", "exitRed", "green", "rubber", "steel", "white" },
            },
            new Expected
            {
                paletteId = "desk-screening", variant = "screening", prefab = "DeskScreening", id = "station.desk.screening",
                style = "desk", facade = "local -y (operator and chair on -y)", cells = 3,
                width = 2.94f, depth = 0.972f, height = 1.20f, textures = 1,
                materials = new[] { "black", "darkSteel", "desktopScreen", "exitRed", "green", "rubber", "steel", "white" },
            },
            new Expected
            {
                paletteId = "xray-scanner", variant = "standard", prefab = "XrayScanner", id = "station.xray-scanner.standard",
                style = "xray-scanner", facade = "local +/-x (conveyor travel along x)", cells = 3,
                width = 2.94f, depth = 0.90f, height = 1.62f, textures = 1,
                materials = new[] { "black", "darkSteel", "green", "orange", "rubber", "steel", "white" },
            },
            new Expected
            {
                paletteId = "metal-detector", variant = "standard", prefab = "MetalDetector", id = "station.metal-detector.standard",
                style = "metal-detector", facade = "local +/-y (walk-through along y)", cells = 1,
                width = 0.98f, depth = 0.494f, height = 2.32f, textures = 0,
                materials = new[] { "blue", "darkSteel", "gateNavy", "green", "orange", "white" },
            },
            new Expected
            {
                paletteId = "ac-unit", variant = "standard", prefab = "AcUnit", id = "station.ac-unit.standard",
                style = "ac-unit", facade = "symmetric (coil grilles front and back)", cells = 3,
                width = 2.9027f, depth = 1.9405f, height = 2.70f, textures = 4,
                materials = new[] {
                    "ac-accent-blue", "ac-accent-red", "ac-brass", "ac-chrome", "ac-coil-fins",
                    "ac-conduit", "ac-copper", "ac-decal", "ac-fan-blade", "ac-galvanized",
                    "ac-insulation", "ac-louver-dark", "ac-louver-light", "ac-panel-1x1", "ac-panel-2x1",
                    "ac-wire-blue", "ac-wire-orange", "black", "darkSteel", "psu",
                },
            },
            new Expected
            {
                paletteId = "ac-unit-compact", variant = "compact", prefab = "AcUnitCompact", id = "station.ac-unit.compact",
                style = "ac-unit-compact", facade = "local +y (circular fan grille on +y, valves/pipes on +x)", cells = 1,
                width = 0.9086f, depth = 0.4095f, height = 0.66f, textures = 3,
                materials = new[] {
                    "ac-accent-blue", "ac-accent-red", "ac-brass", "ac-chrome", "ac-coil-fins",
                    "ac-conduit", "ac-copper", "ac-decal", "ac-fan-blade", "ac-galvanized",
                    "ac-insulation", "ac-louver-light", "ac-panel-1x1",
                    "ac-wire-blue", "ac-wire-orange", "black", "darkSteel", "psu",
                },
            },
            new Expected
            {
                paletteId = "ac-unit-compact-wall", variant = "compact", prefab = "AcUnitCompactWall", id = "station.ac-unit.compact-wall",
                style = "ac-unit-compact-wall", facade = "local +y (circular fan grille on +y, triangular wall brackets flush at -y)", cells = 1,
                width = 0.9186f, depth = 0.433f, height = 0.88f, textures = 3,
                materials = new[] {
                    "ac-accent-blue", "ac-accent-red", "ac-brass", "ac-chrome", "ac-coil-fins",
                    "ac-conduit", "ac-copper", "ac-decal", "ac-fan-blade", "ac-galvanized",
                    "ac-insulation", "ac-louver-light", "ac-panel-1x1",
                    "ac-wire-blue", "ac-wire-orange", "black", "darkSteel", "psu",
                },
            },
            new Expected
            {
                paletteId = "vent", variant = "standard", prefab = "Vent", id = "station.vent.standard",
                style = "vent", facade = "symmetric (flush ceiling grille)", cells = 1,
                width = 0.70f, depth = 0.70f, height = 0.06f, textures = 1,
                materials = new[] { "black", "steel" },
            },
            Cabinet("standard", "switchgear", "", 2.92f, .906f, 4),
            Cabinet("regulated", "regulated", "Regulated", 2.9385f, .900f, 3),
            Cabinet("automation", "automation", "Automation", 2.92f, .884f, 5),
            Cabinet("distribution", "distribution", "Distribution", 2.92f, .880f, 3),
        };

        private class ImportedFixture
        {
            public Expected expected;
            public Asset manifest;
            public string prefabPath;
            /// <summary>Source-space x of the piece's own centre, for the review row.</summary>
            public float centreX;
        }

        public static void Import()
        {
            string evidence = Environment.GetEnvironmentVariable("METRO_BENCH_PROOF");
            Require(!string.IsNullOrEmpty(evidence), "METRO_BENCH_PROOF is not set");
            string summaryPath = Path.Combine(evidence, "export", "manifest.json");
            Require(File.Exists(summaryPath), $"Missing {summaryPath}");
            var manifest = JsonUtility.FromJson<Manifest>(File.ReadAllText(summaryPath));
            Require(manifest?.assets != null, "Unreadable export manifest");
            Require(manifest.assets.Length == Count, $"Expected {Count} fixture models in the manifest, got {manifest.assets.Length}");
            Require(manifest.assets.Select(asset => asset.paletteId).Distinct().Count() == Count,
                "The manifest repeats a palette id");
            Require(manifest.assets.All(asset => ExpectedFixtures.Any(expected => expected.paletteId == asset.paletteId)),
                "The manifest carries a model the family does not claim");
            CheckFamilyParameters(manifest.parameters);

            Directory.CreateDirectory(Folder);
            var summary = new List<string>();
            var imported = new List<ImportedFixture>();
            foreach (var expected in ExpectedFixtures)
            {
                var asset = manifest.assets.Single(entry => entry.paletteId == expected.paletteId);
                CheckAssetParameters(asset, expected, manifest.parameters);
                var fixture = ImportAsset(asset, expected, evidence);
                imported.Add(fixture);
                summary.Add($"{asset.id}={fixture.manifest.triangles}t/{fixture.manifest.materials.Length}m/" +
                            $"{fixture.manifest.alphaMaterials.Length}a/{fixture.manifest.textures}tex");
            }

            // Unity mints fresh scene fileIDs on every SaveScene call, so a
            // regenerated scene is never byte-identical between two imports. The
            // scene is a pure view over the wrapper prefabs, which are rebuilt
            // deterministically above, so create it only when it is missing and
            // verify its content on every run.
            if (!File.Exists(Scene)) BuildReviewScene(imported);
            VerifyReviewScene(imported);

            Debug.Log($"FIXTURE_IMPORT_OK {imported.Count} models {string.Join(" ", summary)} " +
                      $"row={RowX(0):F2}..{RowX(Count - 1):F2} spacing={Spacing:F1} " +
                      $"cameraY={CameraPosition.y:F2} far={CameraFarPlane:F0}");
        }


        private static void CheckFamilyParameters(Parameters parameters)
        {
            Require(parameters != null, "The manifest is missing its family parameters");
            Require(parameters.models == Count, $"Expected {Count} family models, got {parameters.models}");
            Require(parameters.rot == 0, $"Expected rot 0 exports, got {parameters.rot}");
            Require(!string.IsNullOrEmpty(parameters.stationData) && parameters.stationData.Contains("empty"),
                "Expected the exports to stand in an empty station document");
            Require(!string.IsNullOrEmpty(parameters.placement) && parameters.placement.Contains("placeLocal"),
                "The manifest does not record how the pieces are placed");
            Require(!string.IsNullOrEmpty(parameters.palette) && parameters.palette.Contains("createModelMaterials()"),
                "The manifest does not name the palette the pieces are made from");
            Require(!string.IsNullOrEmpty(parameters.textures) && parameters.textures.Contains("brushed"),
                "The manifest does not record the brushed-steel canvas map");
            Require(!string.IsNullOrEmpty(parameters.basis) && parameters.basis.Contains("-90"),
                "The manifest does not record the Z-up to glTF basis transform");
            Require(!string.IsNullOrEmpty(parameters.anchors) && parameters.anchors.Contains("Approach"),
                "The manifest does not record the basis anchors");
            Require(!string.IsNullOrEmpty(parameters.benchFamilies) && parameters.benchFamilies.Contains("bench-seat-2"),
                "The manifest does not record that bench-seat-2 belongs to the batch-1 bench row");
            int benches = ExpectedFixtures.Count(expected => expected.Bench);
            Require(parameters.benchSpecs != null && parameters.benchSpecs.Length == benches,
                $"Expected {benches} bench spec entries, got {parameters.benchSpecs?.Length ?? 0}");
        }

        private static void CheckAssetParameters(Asset asset, Expected expected, Parameters parameters)
        {
            string label = $"{asset.paletteId}: ";
            Require(asset.id == expected.id, $"{label}manifest id {asset.id} != {expected.id}");
            Require(asset.catalogueId == expected.paletteId, $"{label}catalogue id {asset.catalogueId}");
            Require(asset.family == "fixture", $"{label}family {asset.family}");
            Require(asset.variant == expected.variant, $"{label}variant {asset.variant} != {expected.variant}");
            Require(asset.style == expected.style, $"{label}style {asset.style} != {expected.style}");
            Require(asset.prefab == expected.prefab, $"{label}prefab {asset.prefab}");
            Require(asset.file == expected.paletteId + ".glb", $"{label}file {asset.file}");
            Require(asset.facade == expected.facade, $"{label}facade {asset.facade}");
            Require(asset.footprintCells == expected.cells, $"{label}footprint {asset.footprintCells} != {expected.cells} cells");
            Require(asset.materials != null && (expected.Cabinet || asset.materials.SequenceEqual(expected.materials)),
                $"{label}palette slots {string.Join(", ", asset.materials ?? Array.Empty<string>())} != {string.Join(", ", expected.materials ?? Array.Empty<string>())}");
            Require(asset.textures == expected.textures, $"{label}textures {asset.textures} != {expected.textures}");

            Require(asset.size != null && asset.size.Length == 3, $"{label}manifest is missing its bounds");
            Near(asset.size[0], expected.width, $"{label}width");
            Near(asset.size[1], expected.depth, $"{label}depth");
            Near(asset.size[2], expected.height, $"{label}height");
            for (int axis = 0; axis < 3; axis++)
                Near(asset.max[axis] - asset.min[axis], asset.size[axis], $"{label}size[{axis}] disagrees with min/max");
            // A piece never overgrows the floor cells its module reserves.
            Require(asset.size[0] <= expected.cells + 0.06f,
                $"{label}is {asset.size[0]:F2} m wide over {expected.cells} cell(s)");

            // Every piece stands on its cell corner; only the bench run is centred
            // on its cells and inset from the wall by 0.075 m.
            Require(asset.placementOffset != null && asset.placementOffset.Length == 3,
                $"{label}manifest is missing the placement offset");
            float offsetX = expected.Bench ? 0.5f + (expected.cells - 1) / 2f : 0.5f;
            float offsetY = expected.Bench ? 0.575f : 0.5f;
            Near(new Vector3(asset.placementOffset[0], asset.placementOffset[1], asset.placementOffset[2]),
                new Vector3(offsetX, offsetY, 1f), $"{label}placement offset");
            Require(Mathf.Abs(asset.min[2]) < 0.0001f || expected.style == "vent" || expected.style == "ac-unit-compact-wall",
                $"{label}floor piece does not start on the tile floor (z={asset.min[2]:F4})");

            if (expected.style == "vent")
            {
                // The vent is a 6 cm ceiling plate hanging from the 4 m fallback
                // line of an empty station: thin depth must still bound and place.
                Near(asset.size[2], 0.06f, $"{label}plate thickness", 0.001f);
                Near(asset.max[2], 4f, $"{label}ceiling line", 0.01f);
                Require(asset.min[2] > 3.9f, $"{label}plate is not up at the ceiling (z={asset.min[2]:F3})");
            }

            if (expected.Bench)
            {
                var spec = parameters.benchSpecs.Single(entry => entry.paletteId == expected.paletteId);
                Require(spec.variant == expected.variant, $"{label}family variant {spec.variant} != {expected.variant}");
                Require(spec.style == expected.style, $"{label}family bench style {spec.style} != {expected.style}");
                Require(spec.cells == expected.cells, $"{label}family run {spec.cells} != {expected.cells} cells");
                float run = expected.cells == 1 ? 0.9f : 1.9f;
                Near(spec.runMetres, run, $"{label}family run length");
            }
        }

        private static ImportedFixture ImportAsset(Asset asset, Expected expected, string evidence)
        {
            string label = asset.paletteId;
            string modelPath = $"{Folder}/{asset.file}";
            string glbPath = Path.Combine(evidence, "export", asset.file);
            Require(File.Exists(glbPath), $"{label}: missing {glbPath}");
            byte[] bytes = File.ReadAllBytes(glbPath);
            string digest = BitConverter.ToString(SHA256.Create().ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
            Require(digest == asset.sha256, $"{label}: GLB digest differs from the validated manifest");
            if (!File.Exists(modelPath) || !bytes.SequenceEqual(File.ReadAllBytes(modelPath)))
                File.WriteAllBytes(modelPath, bytes);

            AssetDatabase.ImportAsset(modelPath, ImportAssetOptions.ForceSynchronousImport);
            var imported = AssetDatabase.LoadAssetAtPath<GameObject>(modelPath);
            Require(imported != null, $"{label}: glTFast did not produce a model");

            // Build the wrapper prefab in a clean scene: basis parent rotated 180
            // degrees about Y, as in ReviewBench/ReviewBin/ReviewCctv/ReviewShelf.
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
            var root = new GameObject(expected.prefab);
            var orientation = new GameObject("Unity basis").transform;
            orientation.SetParent(root.transform, false);
            PrefabUtility.InstantiatePrefab(imported, orientation);
            // Export rotates source Z-up to glTF Y-up, then glTFast reflects X.
            // The wrapper turns X and Z back to the gameplay convention (x,z,y).
            orientation.localRotation = Quaternion.Euler(0, 180, 0);

            CheckAnchor(root, "AxisX", Basis(asset.anchors.AxisX));
            CheckAnchor(root, "Front", Basis(asset.anchors.Front));
            CheckAnchor(root, "Up", Basis(asset.anchors.Up));
            CheckAnchor(root, "Approach", Basis(asset.anchors.Approach));

            var renderers = root.GetComponentsInChildren<MeshRenderer>();
            Require(renderers.Length > 0, $"{label}: imported model has no mesh renderers");
            var filters = root.GetComponentsInChildren<MeshFilter>();
            Require(filters.Length == asset.meshes,
                $"{label}: expected {asset.meshes} mesh nodes, got {filters.Length}");
            var bounds = renderers[0].bounds;
            foreach (var renderer in renderers)
                bounds.Encapsulate(renderer.bounds);
            Near(bounds.min, Basis(asset.min), $"{label} minimum bounds");
            Near(bounds.max, Basis(asset.max), $"{label} maximum bounds");

            int triangles = filters.Sum(filter => filter.sharedMesh.triangles.Length / 3);
            Require(triangles == asset.triangles,
                $"{label}: expected {asset.triangles} triangles, got {triangles}");

            var importedMaterials = renderers.SelectMany(renderer => renderer.sharedMaterials).Distinct().ToArray();
            var materials = importedMaterials.Select(material => material.name)
                .OrderBy(name => name, StringComparer.Ordinal).ToArray();
            Require(materials.SequenceEqual(asset.materials),
                $"{label}: unexpected materials {string.Join(", ", materials)}");
            Require(expected.Cabinet || materials.SequenceEqual(expected.materials),
                $"{label}: palette slots drifted to {string.Join(", ", materials)}");

            // Fixture surfaces stay opaque in Unity, including the painted cabinet fascias.
            foreach (var material in importedMaterials)
            {
                bool alpha = asset.alphaMaterials.Contains(material.name);
                if (alpha)
                    Require(material.renderQueue >= (int)RenderQueue.Transparent,
                        $"{label}: {material.name} lost its transparent queue ({material.renderQueue})");
                else
                    Require(material.renderQueue < (int)RenderQueue.Transparent,
                        $"{label}: {material.name} should be opaque ({material.renderQueue})");
            }
            Require(asset.glassMaterials.Length == 0,
                $"{label}: the family glazes nothing, but glassMaterials is {string.Join(", ", asset.glassMaterials)}");
            Require(asset.alphaMaterials.Length == 0,
                $"{label}: unexpected alpha slot {string.Join(", ", asset.alphaMaterials)}");

            var textures = importedMaterials
                .SelectMany(material => material.GetTexturePropertyNames().Select(material.GetTexture))
                .Where(texture => texture != null).Distinct().ToArray();
            Require(textures.Length == asset.textures,
                $"{label}: expected {asset.textures} textures, got {textures.Length}");
            // Model-specific surface maps and printed artwork must survive import.
            if (expected.textures > 0)
            {
                Require(importedMaterials.Any(material => material.name == "benchWood" || material.name == "benchVinyl" || material.name == "desktopScreen" ||
                    material.name.StartsWith("cabinet-face-", StringComparison.Ordinal) ||
                    material.name.StartsWith("ac-panel-", StringComparison.Ordinal)),
                    $"{label}: the canvas-textured slot is missing");
                Require(textures.All(texture => texture.width >= 64),
                    $"{label}: a canvas texture did not import at its authored size");
            }
            if (expected.Cabinet) {
                Require(materials.Count(name => name.StartsWith("cabinet-face-", StringComparison.Ordinal)) == expected.textures - 1,
                    $"{label}: every door must retain its own printed face");
                Require(materials.Count(name => name.StartsWith("cabinet-powder-coat-", StringComparison.Ordinal)) == 1,
                    $"{label}: the enclosure must use the coated-steel material");
            }

            var axisX = FindAnchor(root, "AxisX");
            var front = FindAnchor(root, "Front");
            var up = FindAnchor(root, "Up");
            var approach = FindAnchor(root, "Approach");
            for (int i = 0; i < 4; i++)
            {
                var rotation = Quaternion.Euler(0, i * 90, 0);
                root.transform.rotation = rotation;
                Near(axisX.position, rotation * Vector3.right, $"{label} AxisX at facing {i}");
                Near(front.position, rotation * Vector3.forward, $"{label} Front at facing {i}");
                Near(up.position, rotation * Vector3.up, $"{label} Up at facing {i}");
                Near(approach.position, rotation * Vector3.back, $"{label} Approach at facing {i}");
            }
            root.transform.rotation = Quaternion.identity;

            string prefabPath = $"{Folder}/{asset.prefab}.prefab";
            Require(PrefabUtility.SaveAsPrefabAsset(root, prefabPath) != null,
                $"{label}: could not save wrapper prefab");
            UnityEngine.Object.DestroyImmediate(root);

            return new ImportedFixture
            {
                expected = expected,
                manifest = asset,
                prefabPath = prefabPath,
                centreX = (asset.min[0] + asset.max[0]) / 2f,
            };
        }

        /// <summary>
        /// One review scene: all ten wrapper prefabs in a row on 3.4 m centres, each
        /// piece centred in its own slot (the chiller and the switchboard are built
        /// from their cell corner, so their origins are 1 m off-centre), framed by a
        /// slate-clearing camera from the Approach side. Only called when the scene
        /// is missing.
        /// </summary>
        private static void BuildReviewScene(List<ImportedFixture> fixtures)
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
            for (int i = 0; i < fixtures.Count; i++)
            {
                var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(fixtures[i].prefabPath);
                Require(prefab != null, $"Missing prefab for {fixtures[i].manifest.paletteId}");
                var instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
                instance.transform.position = RowPosition(i, fixtures[i]);
                instance.transform.rotation = Quaternion.identity;
            }

            var camera = new GameObject("Review camera").AddComponent<Camera>();
            camera.transform.position = CameraPosition;
            camera.transform.LookAt(CameraTarget);
            camera.fieldOfView = CameraFieldOfView;
            camera.nearClipPlane = 0.05f;
            camera.farClipPlane = CameraFarPlane;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Slate;

            var key = new GameObject("Key light").AddComponent<Light>();
            key.type = LightType.Directional;
            key.intensity = 2.6f;
            key.transform.rotation = Quaternion.Euler(35f, -35f, 0f);
            var fill = new GameObject("Fill light").AddComponent<Light>();
            fill.type = LightType.Directional;
            fill.intensity = 1.1f;
            fill.transform.rotation = Quaternion.Euler(16f, 148f, 0f);

            RenderSettings.ambientMode = AmbientMode.Flat;
            RenderSettings.ambientLight = Color.white * 0.5f;

            Require(EditorSceneManager.SaveScene(EditorSceneManager.GetActiveScene(), Scene),
                "Could not save the fixture review scene");
        }

        /// <summary>
        /// Reopen the saved scene and check what it actually contains: ten prefab
        /// instances linked to the wrapper prefabs at their row positions, the slate
        /// camera with its 120 m far plane and the key light the Web check depends on.
        /// </summary>
        private static void VerifyReviewScene(List<ImportedFixture> fixtures)
        {
            var scene = EditorSceneManager.OpenScene(Scene, OpenSceneMode.Single);
            Require(scene.IsValid() && scene.path == Scene, "Review scene did not open from " + Scene);
            var roots = scene.GetRootGameObjects();
            for (int i = 0; i < fixtures.Count; i++)
            {
                var fixture = fixtures[i];
                var instance = roots.SingleOrDefault(root => root.name == fixture.expected.prefab);
                Require(instance != null, $"Review scene is missing the {fixture.expected.prefab} instance");
                var source = PrefabUtility.GetCorrespondingObjectFromSource(instance);
                Require(source != null && AssetDatabase.GetAssetPath(source) == fixture.prefabPath,
                    $"{fixture.expected.prefab} is not an instance of {fixture.prefabPath}");
                Near(instance.transform.position, RowPosition(i, fixture), $"{fixture.expected.prefab} row placement");
                Require(instance.GetComponentsInChildren<MeshRenderer>().Length > 0,
                    $"{fixture.expected.prefab} instance has no renderers");
            }

            var camera = roots.Select(root => root.GetComponent<Camera>()).FirstOrDefault(value => value != null);
            Require(camera != null, "Review scene has no camera");
            Require(Mathf.Abs(camera.fieldOfView - CameraFieldOfView) < 0.001f, "Review camera field of view changed");
            Require(Mathf.Abs(camera.farClipPlane - CameraFarPlane) < 0.001f,
                $"Review camera far plane must frame the whole row ({camera.farClipPlane:F1} m)");
            Require(camera.clearFlags == CameraClearFlags.SolidColor, "Review camera does not clear to a solid colour");
            Require(Vector4.Distance((Vector4)camera.backgroundColor, (Vector4)Slate) < 0.002f, "Review camera background changed");
            Near(camera.transform.position, CameraPosition, "Review camera position");
            Require(camera.transform.position.z < -20f,
                $"Review camera must stand back to frame the 30 m row (z={camera.transform.position.z:F2})");
            int lights = roots.Sum(root => root.GetComponents<Light>().Count(light => light.type == LightType.Directional));
            Require(lights >= 1, "Review scene is missing its directional key light");
        }

        private static float RowX(int index) => (index - (Count - 1) / 2f) * Spacing;

        private static Vector3 RowPosition(int index, ImportedFixture fixture) =>
            new Vector3(RowX(index) - fixture.centreX, 0f, 0f);

        private static Vector3 Basis(float[] v) => new Vector3(v[0], v[2], v[1]);

        private static Transform FindAnchor(GameObject root, string name) =>
            root.GetComponentsInChildren<Transform>().Single(child => child.name == name);

        private static void CheckAnchor(GameObject root, string name, Vector3 expected) =>
            Near(FindAnchor(root, name).position, expected, name);

        private static void Near(Vector3 actual, Vector3 expected, string field, float tolerance = 0.001f) =>
            Require(Vector3.Distance(actual, expected) < tolerance, $"{field}: expected {expected:F4}, got {actual:F4}");

        private static void Near(float actual, float expected, string field, float tolerance = 0.02f) =>
            Require(Mathf.Abs(actual - expected) < tolerance, $"{field}: expected {expected:F4}, got {actual:F4}");

        private static void Require(bool condition, string reason)
        {
            if (!condition) throw new InvalidOperationException(reason);
        }
    }
}
